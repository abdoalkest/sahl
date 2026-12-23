import type { PrismaClient } from '@prisma/client';
import type { NextFunction, RequestHandler } from 'express';
import rateLimit, { ipKeyGenerator, type Options, type Store, type IncrementResponse } from 'express-rate-limit';
import { getPrisma } from '../db/prisma.js';
import { logger } from './logger.js';

/**
 * The hit counter for the sensitive routes lives in Postgres, not in the
 * process (audit 1.3). On Vercel every request can land on another instance,
 * so a Map would let one person get N times the limit. The table is additive:
 * `scripts/drop-rate-limit.sql` removes it again.
 */
const TABLE = 'rate_limit_counters';

/**
 * One row per key, counted in one statement.
 *
 * The counter used to be an append plus a `count(*)` on every request: two
 * statements and a scan of every hit this key ever made, on the path of every
 * request that touches a limited route. The row carries its own window: the
 * window starts at the first hit and lasts from there, which is what the limiter
 * has always reported to a caller. When it has run out, the same statement
 * starts it again, so the table holds one row per key and not a row per request.
 */
const ENSURE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    key          text        NOT NULL,
    window_start timestamptz NOT NULL DEFAULT now(),
    count        integer     NOT NULL DEFAULT 0,
    PRIMARY KEY (key)
  );
`;

type Prisma = NonNullable<ReturnType<typeof getPrisma>>;

export class PgRateLimitStore implements Store {
  windowMs = 60_000;
  private ready: Promise<void> | null = null;
  private memory = new Map<string, { count: number; resetTime: number }>();
  private degraded = false;
  private hitsSinceCleanup = 0;

  constructor(private readonly prisma: Prisma) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
    /* The table is made once for the whole process, not once per limiter: nine
       limiters used to send nine CREATE TABLE IF NOT EXISTS at boot. */
    this.ready = ensureTable(this.prisma);
  }

  /** Anything at or before this instant is outside the window. */
  private cutoff(): Date {
    return new Date(Date.now() - this.windowMs);
  }

  async increment(key: string): Promise<IncrementResponse> {
    try {
      await this.ready;
      const rows = await this.prisma.$queryRawUnsafe<Array<{ count: number; window_start: Date }>>(
        `INSERT INTO ${TABLE} (key, window_start, count) VALUES ($1, now(), 1)
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN ${TABLE}.window_start <= now() - ($2::int * interval '1 millisecond')
                        THEN 1 ELSE ${TABLE}.count + 1 END,
           window_start = CASE WHEN ${TABLE}.window_start <= now() - ($2::int * interval '1 millisecond')
                               THEN now() ELSE ${TABLE}.window_start END
         RETURNING count, window_start`,
        key,
        this.windowMs,
      );
      const count = Number(rows[0]?.count ?? 1);
      const started = rows[0]?.window_start ? new Date(rows[0].window_start) : new Date();
      this.hitsSinceCleanup += 1;
      if (this.hitsSinceCleanup >= 500) {
        this.hitsSinceCleanup = 0;
        void this.cleanup();
      }
      /* The window start comes from the database clock, the response is timed by
         this process. When the database is a second ahead, the reset lands at
         901 seconds for a 900-second window, and a client that waits it out is
         refused again. Never report more than the window itself. */
      const resetTime = new Date(Math.min(started.getTime() + this.windowMs, Date.now() + this.windowMs));
      return { totalHits: count, resetTime };
    } catch (error) {
      if (!this.degraded) {
        this.degraded = true;
        logger.warn('rate limit table unavailable; counting in memory for this instance', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return this.memoryIncrement(key);
    }
  }

  async decrement(key: string): Promise<void> {
    try {
      await this.ready;
      await this.prisma.$executeRawUnsafe(
        `UPDATE ${TABLE} SET count = count - 1 WHERE key = $1 AND count > 0`,
        key,
      );
    } catch {
      const row = this.memory.get(key);
      if (row && row.count > 0) row.count -= 1;
    }
  }

  async resetKey(key: string): Promise<void> {
    try {
      await this.ready;
      await this.prisma.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE key = $1`, key);
    } catch {
      this.memory.delete(key);
    }
  }

  /** Rows older than the window are dead weight; drop them now and then. */
  async cleanup(): Promise<void> {
    try {
      await this.ready;
      await this.prisma.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE window_start <= $1`, this.cutoff());
    } catch {
      /* nothing to do: the next hit retries */
    }
  }

  private memoryIncrement(key: string): IncrementResponse {
    const now = Date.now();
    const row = this.memory.get(key);
    if (!row || row.resetTime <= now) {
      this.memory.set(key, { count: 1, resetTime: now + this.windowMs });
      return { totalHits: 1, resetTime: new Date(now + this.windowMs) };
    }
    row.count += 1;
    return { totalHits: row.count, resetTime: new Date(row.resetTime) };
  }
}

/* One store per limiter. A store keeps the window it was initialised with, so a
   single shared instance answered every limiter with the first window it saw:
   the login limit said 20 requests but counted a 60-second window. */
const stores = new Map<string, PgRateLimitStore>();

/** The table and its index, made once per process. */
let tableReady: Promise<void> | null = null;
function ensureTable(prisma: Prisma): Promise<void> {
  if (!tableReady) {
    tableReady = (async () => {
      for (const statement of ENSURE_SQL.split(';')) {
        const sql = statement.trim();
        if (sql.length > 0) await prisma.$executeRawUnsafe(sql);
      }
    })();
  }
  return tableReady;
}

/**
 * A limiter for a route that must not be hammered: login, register, password
 * reset, verification codes, complaints and the contact form. The key is the
 * address, the route and the signed-in user, so one person cannot spend
 * another person's allowance.
 */
/**
 * The draft-7 header carries everything in one line (`RateLimit: limit=20,
 * remaining=19, reset=900`). Clients and proxies still read the three separate
 * ones, and they were coming back empty, so the same numbers are copied into
 * `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`.
 */
function mirrorStandardHeaders(
  _req: Parameters<RequestHandler>[0],
  res: Parameters<RequestHandler>[1],
  next: NextFunction,
): void {
  const combined = res.getHeader('RateLimit');
  if (typeof combined === 'string') {
    const read = (name: string) => new RegExp(`${name}=([^,]+)`).exec(combined)?.[1]?.trim();
    const limit = read('limit');
    const remaining = read('remaining');
    const reset = read('reset');
    /* The draft-7 line carries the window itself as `w=900`. Rounding the two
       sides of the subtraction separately can report 901 for a 900-second
       window, and a client that waits it out is refused again; never report
       more than the window. */
    const window = Number(/w=(\d+)/.exec(combined)?.[1]);
    const clamped = reset && Number.isFinite(window) ? String(Math.min(Number(reset), window)) : reset;
    if (limit) res.setHeader('RateLimit-Limit', limit);
    if (remaining) res.setHeader('RateLimit-Remaining', remaining);
    if (clamped) res.setHeader('RateLimit-Reset', clamped);
  }
  next();
}

export function sensitiveLimit(options: { windowMs: number; limit: number; name: string }) {
  const limiter = rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const user = (req as { auth?: { userId?: string } }).auth?.userId ?? 'anon';
      /* An IPv6 address is a /64 block per subscriber: counted raw, one person
         has 2^64 keys and the limit means nothing. */
      const ip = ipKeyGenerator(req.ip ?? 'unknown');
      return `${options.name}:${ip}:${user}`;
    },
    store: storeFor(options.name),
  });
  /* Both middlewares are returned as one so every route that already applies the
     limit gets the classic headers too, without touching each route. */
  return [limiter, mirrorStandardHeaders] as unknown as RequestHandler;
}

/** The store the general limit uses; the memory fallback when there is no database. */
export function generalStore(): Store {
  return storeFor('general');
}

function storeFor(name: string): Store {
  const prisma = getPrisma();
  if (!prisma) {
    /* No database: the memory store inside express-rate-limit takes over. */
    return undefined as unknown as Store;
  }
  if (process.env.RATE_LIMIT_MEMORY === '1') return undefined as unknown as Store;
  const existing = stores.get(name);
  if (existing) return existing;
  const store = new PgRateLimitStore(prisma as Prisma);
  stores.set(name, store);
  return store;
}

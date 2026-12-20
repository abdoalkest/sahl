import type { PrismaClient } from '@prisma/client';
import rateLimit, { ipKeyGenerator, type Options, type Store, type IncrementResponse } from 'express-rate-limit';
import { getPrisma } from '../db/prisma.js';
import { logger } from './logger.js';

/**
 * The hit counter for the sensitive routes lives in Postgres, not in the
 * process (audit 1.3). On Vercel every request can land on another instance,
 * so a Map would let one person get N times the limit. The table is additive:
 * `scripts/drop-rate-limit.sql` removes it again.
 */
const TABLE = 'rate_limit_hits';

const ENSURE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    key    text        NOT NULL,
    hit_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS ${TABLE}_key_hit_idx ON ${TABLE} (key, hit_at);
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
      const now = new Date();
      await this.prisma.$executeRawUnsafe(`INSERT INTO ${TABLE} (key, hit_at) VALUES ($1, $2)`, key, now);
      const rows = await this.prisma.$queryRawUnsafe<Array<{ count: bigint; first: Date | null }>>(
        `SELECT count(*)::bigint AS count, min(hit_at) AS first FROM ${TABLE} WHERE key = $1 AND hit_at > $2`,
        key,
        this.cutoff(),
      );
      const count = Number(rows[0]?.count ?? 0);
      const resetTime = new Date((rows[0]?.first?.getTime() ?? now.getTime()) + this.windowMs);
      this.hitsSinceCleanup += 1;
      if (this.hitsSinceCleanup >= 500) {
        this.hitsSinceCleanup = 0;
        void this.cleanup();
      }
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
        `DELETE FROM ${TABLE} WHERE ctid IN (SELECT ctid FROM ${TABLE} WHERE key = $1 AND hit_at > $2 ORDER BY hit_at DESC LIMIT 1)`,
        key,
        this.cutoff(),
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
      await this.prisma.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE hit_at <= $1`, this.cutoff());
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
export function sensitiveLimit(options: { windowMs: number; limit: number; name: string }) {
  return rateLimit({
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

import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getPrisma } from '../db/prisma.js';
import { asyncHandler, HttpError } from './http.js';

/**
 * One request, one record. A client that retries a booking because the network
 * dropped gets the first answer back instead of a second booking.
 *
 * The key comes from the client's `Idempotency-Key` header and nowhere else. It
 * used to be derived from the account, the operation and the body when the
 * header was missing, and that made two things wrong: a student who ordered the
 * same meal twice got the first order back and no second order, and a student
 * who cancelled and ordered again was handed the cancelled order. Without a
 * header there is no key and the request is simply a new one — which is what a
 * person pressing "order" twice means (review, 21 Dec 2026).
 *
 * Keys expire: a replay is only meaningful for as long as a client might retry.
 */
const TABLE = 'idempotency_keys';

const ENSURE_SQL = Prisma.sql`
  CREATE TABLE IF NOT EXISTS ${Prisma.raw(TABLE)} (
    id            text        PRIMARY KEY,
    user_id       text        NOT NULL,
    key           text        NOT NULL,
    operation     text        NOT NULL,
    request_hash  text        NOT NULL,
    status_code   integer,
    response      jsonb,
    created_at    timestamptz NOT NULL DEFAULT now(),
    completed_at  timestamptz,
    expires_at    timestamptz NOT NULL DEFAULT now() + interval '24 hours'
  )
`;

/** How long a key can replay. A client retries a dropped request in seconds. */
const TTL = `interval '24 hours'`;

type Prisma = NonNullable<ReturnType<typeof getPrisma>>;
let ensured = false;

async function ensure(prisma: Prisma): Promise<void> {
  if (ensured) return;
  await prisma.$executeRaw(ENSURE_SQL);
  /* The table predates the expiry column, so an existing one gets it too. */
  await prisma.$executeRaw(
    Prisma.sql`ALTER TABLE ${Prisma.raw(TABLE)} ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT now() + ${Prisma.raw(TTL)}`,
  );
  await prisma.$executeRaw(
    Prisma.sql`CREATE UNIQUE INDEX IF NOT EXISTS ${Prisma.raw(`${TABLE}_user_key_idx`)} ON ${Prisma.raw(TABLE)} (user_id, key)`,
  );
  ensured = true;
}

/** A body's fingerprint: same content, same hash, whatever the key order. */
function fingerprint(body: unknown): string {
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          acc[key] = stable((value as Record<string, unknown>)[key]);
          return acc;
        }, {});
    }
    return value;
  };
  return createHash('sha256').update(JSON.stringify(stable(body ?? {}))).digest('hex');
}

type StoredRow = { key: string; request_hash: string; status_code: number | null; response: unknown };

export function idempotent(operation: string): RequestHandler {
  return asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
    const prisma = getPrisma();
    const userId = req.auth?.userId;
    /* Without a database or a signed-in account there is nothing to key on, and
       the route's own guards answer the request. */
    if (!prisma || !userId) return next();
    await ensure(prisma);

    const header = req.get('idempotency-key')?.trim();
    if (header && header.length > 200) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'That idempotency key is too long.', { field: 'Idempotency-Key' });
    }
    if (!header) return next();

    const hash = fingerprint(req.body);
    const key = `client:${header}`;

    /* Keys past their day are dropped before a new one is claimed, so the table
       does not grow without end and an old key cannot replay a year later. */
    await prisma.$executeRaw(Prisma.sql`DELETE FROM ${Prisma.raw(TABLE)} WHERE user_id = ${userId} AND expires_at < now()`);

    /* expires_at is NOT NULL with no default in the table, and the insert used
       to leave it out: every order, seat request and housing request answered
       500 and the student saw a button that never finished (owner, 25 Dec
       2026). The key lives one day, which is what the sweep already assumes. */
    const claimed = await prisma.$queryRaw<{ id: string }[]>(
      Prisma.sql`INSERT INTO ${Prisma.raw(TABLE)} (id, user_id, key, operation, request_hash, expires_at)
       VALUES (gen_random_uuid()::text, ${userId}, ${key}, ${operation}, ${hash}, now() + interval '1 day')
       ON CONFLICT (user_id, key) DO NOTHING
       RETURNING id`,
    );

    if (claimed.length === 0) {
      const rows = await prisma.$queryRaw<StoredRow[]>(
        Prisma.sql`SELECT key, request_hash, status_code, response FROM ${Prisma.raw(TABLE)} WHERE user_id = ${userId} AND key = ${key}`,
      );
      const row = rows[0];
      if (row && row.request_hash !== hash) {
        throw new HttpError(422, 'VALIDATION_ERROR', 'That idempotency key was used with a different request.', {
          field: 'Idempotency-Key',
        });
      }
      if (row?.response !== null && row?.response !== undefined && row.status_code) {
        res.setHeader('Idempotent-Replay', 'true');
        res.status(row.status_code).json(row.response);
        return;
      }
      throw new HttpError(409, 'CONFLICT', 'That request is still being processed. Try again in a moment.');
    }

    /* The answer is kept only if the request actually succeeded; a failure
       releases the key so the client can try again with the same one. */
    /* The answer is written to the key before it is sent. Waiting for the
       response to finish means waiting for a callback that a serverless runtime
       may freeze first: the key would stay "in progress" and a retry would be
       told 409 forever. */
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      const answered = (async () => {
        try {
          if (res.statusCode >= 200 && res.statusCode < 400) {
            await prisma.$executeRaw(
              Prisma.sql`UPDATE ${Prisma.raw(TABLE)} SET status_code = ${res.statusCode}, response = ${JSON.stringify(body)}::jsonb, completed_at = now()
                WHERE user_id = ${userId} AND key = ${key}`,
            );
            return;
          }
          await prisma.$executeRaw(Prisma.sql`DELETE FROM ${Prisma.raw(TABLE)} WHERE user_id = ${userId} AND key = ${key}`);
        } catch {
          /* A key that could not be written back is not worth failing the answer. */
        }
      })();
      void answered.then(() => originalJson(body));
      return res;
    }) as Response['json'];

    next();
  });
}

/** The table that holds the keys, for the drop script and for tests. */
export function idempotencyTable(): string {
  return TABLE;
}

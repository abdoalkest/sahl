import { createHash } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getPrisma } from '../db/prisma.js';
import { asyncHandler, HttpError } from './http.js';

/**
 * One request, one record. A client that retries a booking because the network
 * dropped gets the first answer back instead of a second booking. The key comes
 * from the client when it sends `Idempotency-Key`; otherwise it is derived from
 * the account, the operation and the body, which is the same guarantee for a
 * client that does not know about keys.
 */
const TABLE = 'idempotency_keys';

const ENSURE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TABLE} (
    id            text        PRIMARY KEY,
    user_id       text        NOT NULL,
    key           text        NOT NULL,
    operation     text        NOT NULL,
    request_hash  text        NOT NULL,
    status_code   integer,
    response      jsonb,
    created_at    timestamptz NOT NULL DEFAULT now(),
    completed_at  timestamptz
  )
`;

type Prisma = NonNullable<ReturnType<typeof getPrisma>>;
let ensured = false;

async function ensure(prisma: Prisma): Promise<void> {
  if (ensured) return;
  await prisma.$executeRawUnsafe(ENSURE_SQL);
  await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS ${TABLE}_user_key_idx ON ${TABLE} (user_id, key)`);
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
    const hash = fingerprint(req.body);
    const key = header
      ? `client:${header}`
      : `body:${createHash('sha256').update(`${userId}:${operation}:${hash}`).digest('hex')}`;

    const claimed = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `INSERT INTO ${TABLE} (id, user_id, key, operation, request_hash)
       VALUES (gen_random_uuid()::text, $1, $2, $3, $4)
       ON CONFLICT (user_id, key) DO NOTHING
       RETURNING id`,
      userId,
      key,
      operation,
      hash,
    );

    if (claimed.length === 0) {
      const rows = await prisma.$queryRawUnsafe<StoredRow[]>(
        `SELECT key, request_hash, status_code, response FROM ${TABLE} WHERE user_id = $1 AND key = $2`,
        userId,
        key,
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
            await prisma.$executeRawUnsafe(
              `UPDATE ${TABLE} SET status_code = $3, response = $4::jsonb, completed_at = now() WHERE user_id = $1 AND key = $2`,
              userId,
              key,
              res.statusCode,
              JSON.stringify(body),
            );
            return;
          }
          await prisma.$executeRawUnsafe(`DELETE FROM ${TABLE} WHERE user_id = $1 AND key = $2`, userId, key);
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

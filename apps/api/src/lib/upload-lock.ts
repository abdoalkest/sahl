/**
 * Upload accounting that cannot be beaten by two requests at once.
 *
 * A cap checked with "read the total, then write the row" is a race: ten
 * parallel uploads all read the same total, all decide they fit, and all write.
 * The row lock below serialises the accounting per account, so the tenth one
 * sees the nine before it.
 *
 * The lock is the account's own row in `users`, which every upload already
 * depends on, so no extra table is needed and the lock is released when the
 * transaction ends.
 */

import { HttpError } from './http.js';

type Tx = {
  $queryRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
};

type Transactional<T> = {
  $transaction: (fn: (tx: Tx) => Promise<T>, options?: { timeout?: number }) => Promise<T>;
};

export async function withAccountLock<T>(
  prisma: Transactional<T>,
  userId: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
        return work(tx);
      },
      /* A queue of uploads from one account waits here rather than failing. */
      { timeout: 15_000 },
    );
  } catch (error) {
    /* Twenty-five uploads at once is a person clicking fast or a script. The
       cap still holds, but the ones that lost the race used to come back as
       "something went wrong on our side" — a 500 for what is really "slow
       down". Prisma reports a write conflict or a transaction timeout as
       P2034/P2028. */
    const code = (error as { code?: string }).code;
    if (code === 'P2034' || code === 'P2028') {
      throw new HttpError(429, 'RATE_LIMITED', 'Too many uploads at once. Try again in a moment.', {
        reason: 'upload_contention',
      });
    }
    throw error;
  }
}

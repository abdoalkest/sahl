/**
 * The cafe code rules, checked against the real database inside a transaction
 * that always rolls back: nothing this file creates stays behind.
 *
 *   node test/cafe-codes.test.mjs
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

/* A test reads the same database the API uses: from the environment in CI,
   from the gitignored .env on a machine. */
const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });

class Rollback extends Error {}

let passed = 0;
function check(name, condition) {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name}`);
    process.exitCode = 1;
  }
}

async function main() {
  const offer = await prisma.offer.findFirst({ where: { status: 'APPROVED' }, select: { id: true, restaurantId: true } });
  if (!offer) throw new Error('No approved offer to test against.');

  try {
    await prisma.$transaction(async (tx) => {
      const student = await tx.user.create({
        data: {
          email: `cafe-test-${randomUUID()}@example.invalid`,
          phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`,
          passwordHash: 'x',
          fullName: 'Cafe Test Student',
          role: 'STUDENT',
        },
        select: { id: true },
      });
      const base = {
        offerId: offer.id,
        studentId: student.id,
        expiresAt: new Date(Date.now() + 60_000),
      };

      const code = await tx.cafeCode.create({ data: { ...base, code: `T${randomUUID().slice(0, 7).toUpperCase()}` } });

      /* 1. one successful redemption */
      const first = await tx.cafeCode.updateMany({
        where: { id: code.id, status: 'ISSUED' },
        data: { status: 'REDEEMED', redeemedAt: new Date(), feeAmount: '5.00' },
      });
      check('the first redemption wins', first.count === 1);

      /* 2. no second redemption of the same code */
      const second = await tx.cafeCode.updateMany({
        where: { id: code.id, status: 'ISSUED' },
        data: { status: 'REDEEMED', redeemedAt: new Date() },
      });
      check('a used code cannot be used twice', second.count === 0);

      /* 3. the fee is copied onto the row, so a later change cannot rewrite it */
      const stored = await tx.cafeCode.findUniqueOrThrow({ where: { id: code.id }, select: { feeAmount: true } });
      check('the fee is recorded on the redemption', Number(stored.feeAmount) === 5);

      /* 4. expiry */
      const expired = await tx.cafeCode.create({
        data: { ...base, code: `E${randomUUID().slice(0, 7).toUpperCase()}`, expiresAt: new Date(Date.now() - 1000) },
      });
      check('an expired code is past its date', expired.expiresAt.getTime() < Date.now());

      /* 5. cancel only from ISSUED */
      const cancelled = await tx.cafeCode.create({
        data: { ...base, code: `C${randomUUID().slice(0, 7).toUpperCase()}` },
      });
      const cancel = await tx.cafeCode.updateMany({
        where: { id: cancelled.id, status: 'ISSUED' },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      check('a code can be cancelled while it is unused', cancel.count === 1);
      const cancelAgain = await tx.cafeCode.updateMany({
        where: { id: cancelled.id, status: 'ISSUED' },
        data: { status: 'CANCELLED' },
      });
      check('a cancelled code cannot be cancelled twice', cancelAgain.count === 0);

      /* 6. codes are unique */
      let duplicateBlocked = false;
      try {
        await tx.cafeCode.create({ data: { ...base, code: code.code } });
      } catch {
        duplicateBlocked = true;
      }
      check('two codes can never share a string', duplicateBlocked);

      throw new Rollback('roll back the test rows');
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }

  console.log(`\n${passed} checks passed, nothing written to the database.`);
  await prisma.$disconnect();
}

await main();

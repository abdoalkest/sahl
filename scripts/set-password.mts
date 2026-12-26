/**
 * Set a real password on an account that was created as a fixture.
 *
 * The demo accounts in `scripts/seed-demo-catalog.mjs`, `scripts/ci-seed.mjs`
 * and `apps/api/prisma/seed-fixtures.mjs` are written with a placeholder hash
 * on purpose: they exist so the catalogue has an owner to point at, and they
 * cannot log in. Running one of those seeds against a live database therefore
 * leaves an account nobody can open, and any password kept elsewhere is stale.
 *
 * The password is read from the environment so it never lands in shell history
 * or a process list, and it is stored the same way the API stores one.
 *
 *   SAHL_PASSWORD='…' npx tsx scripts/set-password.mts ahmed.fathy@sahl.eg
 */
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../apps/api/src/lib/password.js';

const email = process.argv[2];
const password = process.env.SAHL_PASSWORD;

if (!email || !password) {
  console.error("Usage: SAHL_PASSWORD='…' npx tsx scripts/set-password.mts <email>");
  process.exit(1);
}
if (password.length < 10) {
  console.error('Use a password of at least 10 characters.');
  process.exit(1);
}

const prisma = new PrismaClient();
const user = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
if (!user) {
  console.error(`No account with the email ${email}.`);
  process.exit(1);
}
await prisma.user.update({
  where: { id: user.id },
  data: {
    passwordHash: await hashPassword(password),
    /* A changed password ends the sessions that were open on the old one. */
    sessionVersion: { increment: 1 },
  },
});
console.log(`Password set for ${email}. Old sessions are signed out.`);
await prisma.$disconnect();

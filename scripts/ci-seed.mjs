/**
 * The tests sign in as one admin account. On a fresh database that account has
 * to exist, so CI makes it here rather than every test file guessing.
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
/* CI seeds its own admin; a real address never belongs in the repository. */
const email = process.env.ADMIN_EMAIL ?? 'admin@example.invalid';

await prisma.user.upsert({
  where: { email },
  update: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
  create: {
    email,
    phone: process.env.ADMIN_PHONE ?? '+201000000000',
    passwordHash: 'ci-placeholder-not-a-login',
    fullName: 'CI Admin',
    role: 'ADMIN',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    phoneVerifiedAt: new Date(),
  },
});

console.log(`seeded ${email}`);
await prisma.$disconnect();

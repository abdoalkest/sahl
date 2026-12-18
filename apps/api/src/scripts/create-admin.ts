import { randomBytes } from 'node:crypto';
import { getPrisma, disconnectPrisma } from '../db/prisma.js';
import { hashPassword } from '../lib/password.js';
import { normaliseEmail, normalisePhone } from '../lib/identity.js';

/**
 * Admin accounts are never self-registered. This script provisions one from the
 * environment, generating a password when none is supplied and printing it once.
 * Re-running it for an existing email only resets that admin's password.
 */
async function main(): Promise<void> {
  const email = normaliseEmail(process.env.ADMIN_EMAIL ?? '');
  const phone = normalisePhone(process.env.ADMIN_PHONE ?? '');
  const fullName = process.env.ADMIN_NAME ?? 'SAHL administrator';
  const password = process.env.ADMIN_PASSWORD ?? `${randomBytes(12).toString('base64url')}9a`;

  if (!email.includes('@')) throw new Error('ADMIN_EMAIL is required.');
  if (!phone) throw new Error('ADMIN_PHONE is required, for example 01012345678.');

  const prisma = getPrisma();
  if (!prisma) throw new Error('DATABASE_URL is not configured.');

  const existing = await prisma.user.findUnique({ where: { email } });
  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash: await hashPassword(password), role: 'ADMIN', status: 'ACTIVE' },
      })
    : await prisma.user.create({
        data: {
          email,
          phone,
          fullName,
          role: 'ADMIN',
          passwordHash: await hashPassword(password),
          emailVerifiedAt: new Date(),
          phoneVerifiedAt: new Date(),
        },
      });

  process.stdout.write(
    `${existing ? 'updated' : 'created'} admin ${user.email}\npassword (shown once): ${password}\n`,
  );
  await disconnectPrisma();
}

main().catch(async (error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  await disconnectPrisma();
  process.exit(1);
});

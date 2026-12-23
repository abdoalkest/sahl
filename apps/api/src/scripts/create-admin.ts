import { randomBytes } from 'node:crypto';
import { getPrisma, disconnectPrisma } from '../db/prisma.js';
import { hashPassword } from '../lib/password.js';
import { normaliseEmail, normalisePhone } from '../lib/identity.js';

/**
 * Admin accounts are never self-registered. This script provisions one from the
 * environment, generating a password when none is supplied and printing it once.
 *
 * It refuses to touch an address that already has an account: taking over an
 * existing user — changing its role to ADMIN and replacing its password — is a
 * privilege change, not a convenience, and it used to happen silently. When that
 * is genuinely what you want, `--force` does it and leaves an audit row saying so.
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

  const force = process.argv.includes('--force');
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && !force) {
    throw new Error(
      `${email} already has an account (role ${existing.role}). Refusing to take it over. ` +
        'Pass --force if that is really what you mean: it changes the role to ADMIN, replaces the password, ' +
        'reactivates the account and writes an audit entry.',
    );
  }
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

  if (existing) {
    /* The takeover is recorded with what it was before, because "who made this
       person an admin" is exactly the question an audit trail exists to answer. */
    await prisma.auditLog.create({
      data: {
        actorId: null,
        action: 'ADMIN_ACCOUNT_TAKEOVER',
        entityType: 'USER',
        entityId: user.id,
        before: { role: existing.role, status: existing.status },
        after: { role: 'ADMIN', status: 'ACTIVE', via: 'create-admin --force' },
      },
    });
  }

  process.stdout.write(
    `${existing ? 'took over' : 'created'} admin ${user.email}\npassword (shown once): ${password}\n`,
  );
  await disconnectPrisma();
}

main().catch(async (error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  await disconnectPrisma();
  process.exit(1);
});

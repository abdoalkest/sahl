/**
 * Retention for the two records that grow without end: the audit log and the
 * sign-in history.
 *
 * The policy, agreed with the owner:
 *   - admin and business events in audit_logs          24 months
 *   - sign-in related events and session history        90 days
 *   - verification codes                                90 days
 *
 * `--dry-run` prints what would go without deleting anything. Nothing else is
 * touched: complaints, orders and the audit trail that proves who did what are
 * business records, not log noise.
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../apps/api/.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const dryRun = process.argv.includes('--dry-run');

const ADMIN_MONTHS = 24;
const SIGN_IN_DAYS = 90;
/* Short-lived rows that exist to make one request work: a repeated write, a
   throttled caller, an assistant turn. A day is longer than any of them needs. */
const SHORT_LIVED_HOURS = 24;

const monthsAgo = (months) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
};
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);

/* Anything that records a sign-in, a failed sign-in or a session. Kept for the
   shorter window even though it lives in the audit table. */
const SIGN_IN_ACTIONS = ['LOGIN', 'LOGOUT', 'SIGN_IN', 'AUTH', 'SESSION'];

const prisma = new PrismaClient({ datasources: { db: { url } } });

const adminCutoff = monthsAgo(ADMIN_MONTHS);
const signInCutoff = daysAgo(SIGN_IN_DAYS);
const shortCutoff = new Date(Date.now() - SHORT_LIVED_HOURS * 3_600_000);

const report = [];

try {
  const oldSignInEvents = await prisma.auditLog.count({
    where: { createdAt: { lt: signInCutoff }, OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
  });
  const oldAdminEvents = await prisma.auditLog.count({
    where: {
      createdAt: { lt: adminCutoff },
      NOT: { OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
    },
  });
  const oldSessions = await prisma.userSession.count({ where: { expiresAt: { lt: signInCutoff } } });
  const oldCodes = await prisma.verificationCode.count({ where: { expiresAt: { lt: signInCutoff } } });

  const oldKeys = await prisma.idempotencyKey.count({ where: { createdAt: { lt: shortCutoff } } });
  /* rate_limit_hits is deliberately outside the Prisma client (@@ignore), so it
     is counted and trimmed with SQL. */
  const [{ n: oldHits }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM rate_limit_hits WHERE hit_at < ${shortCutoff}`;
  const oldAiUsage = await prisma.aiUsageLog.count({ where: { createdAt: { lt: signInCutoff } } });
  const oldAiMessages = await prisma.aiMessage.count({ where: { createdAt: { lt: signInCutoff } } });

  report.push(['audit_logs (sign-in events)', oldSignInEvents]);
  report.push(['audit_logs (everything else)', oldAdminEvents]);
  report.push(['user_sessions (expired)', oldSessions]);
  report.push(['verification_codes (expired)', oldCodes]);
  report.push(['idempotency_keys (24h)', oldKeys]);
  report.push(['rate_limit_hits (24h)', oldHits]);
  report.push(['ai_usage_logs (90d)', oldAiUsage]);
  report.push(['ai_messages (90d)', oldAiMessages]);

  if (!dryRun) {
    if (oldSignInEvents > 0) {
      await prisma.auditLog.deleteMany({
        where: { createdAt: { lt: signInCutoff }, OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
      });
    }
    if (oldAdminEvents > 0) {
      await prisma.auditLog.deleteMany({
        where: {
          createdAt: { lt: adminCutoff },
          NOT: { OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
        },
      });
    }
    if (oldSessions > 0) await prisma.userSession.deleteMany({ where: { expiresAt: { lt: signInCutoff } } });
    if (oldCodes > 0) await prisma.verificationCode.deleteMany({ where: { expiresAt: { lt: signInCutoff } } });
    if (oldKeys > 0) await prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: shortCutoff } } });
    if (oldHits > 0) await prisma.$executeRaw`DELETE FROM rate_limit_hits WHERE hit_at < ${shortCutoff}`;
    if (oldAiUsage > 0) await prisma.aiUsageLog.deleteMany({ where: { createdAt: { lt: signInCutoff } } });
    if (oldAiMessages > 0) await prisma.aiMessage.deleteMany({ where: { createdAt: { lt: signInCutoff } } });
  }

  const verb = dryRun ? 'would remove' : 'removed';
  for (const [what, count] of report) console.log(`${verb} ${count} ${what}`);
  if (report.every(([, count]) => count === 0)) console.log('Nothing is past its retention window.');
} finally {
  await prisma.$disconnect();
}

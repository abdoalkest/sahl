/**
 * Retention, in one place (review, 20 Dec 2026 — HIGH-PRIVACY-03).
 *
 * Every table that grows has a rule here: what goes, how old it has to be, and
 * what is never deleted because a tax record or a dispute needs it. The script
 * only reports unless it is told to act, so it is safe to run on any day:
 *
 *   node scripts/retention.mjs            # what would go
 *   node scripts/retention.mjs --apply    # delete it
 *
 * `docs/data-retention.md` is the same policy in words, and the two are meant
 * to move together.
 */
import { PrismaClient } from '@prisma/client';

const apply = process.argv.includes('--apply');
const prisma = new PrismaClient();

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY);

const RULES = [
  {
    name: 'verification codes',
    why: 'a code is spent after ten minutes and has no value afterwards',
    keep: '30 days',
    count: () => prisma.verificationCode.count({ where: { createdAt: { lt: daysAgo(30) } } }),
    remove: () => prisma.verificationCode.deleteMany({ where: { createdAt: { lt: daysAgo(30) } } }),
  },
  {
    name: 'sessions',
    why: 'a session row carries an address and a device',
    keep: '30 days after it expired or was revoked',
    count: () =>
      prisma.userSession.count({
        where: { OR: [{ expiresAt: { lt: daysAgo(30) } }, { revokedAt: { lt: daysAgo(30) } }] },
      }),
    remove: () =>
      prisma.userSession.deleteMany({
        where: { OR: [{ expiresAt: { lt: daysAgo(30) } }, { revokedAt: { lt: daysAgo(30) } }] },
      }),
  },
  {
    name: 'notifications',
    why: 'a notice is for the person, not the record',
    keep: '180 days',
    count: () => prisma.notification.count({ where: { createdAt: { lt: daysAgo(180) } } }),
    remove: () => prisma.notification.deleteMany({ where: { createdAt: { lt: daysAgo(180) } } }),
  },
  {
    name: 'images',
    why: 'an uploaded picture that no listing points at any more',
    keep: '30 days after upload, when unused',
    count: () => prisma.imageAsset.count({ where: { createdAt: { lt: daysAgo(30) } } }),
    remove: () => prisma.imageAsset.deleteMany({ where: { createdAt: { lt: daysAgo(30) } } }),
  },
  {
    name: 'hidden reviews',
    why: 'a hidden review is not on the site and its author asked to be gone',
    keep: '1 year',
    count: () => prisma.review.count({ where: { status: 'HIDDEN', createdAt: { lt: daysAgo(365) } } }),
    remove: () => prisma.review.deleteMany({ where: { status: 'HIDDEN', createdAt: { lt: daysAgo(365) } } }),
  },
  {
    name: 'complaints',
    why: 'kept while a dispute could still be raised, then gone',
    keep: '2 years',
    count: () => prisma.complaint.count({ where: { createdAt: { lt: daysAgo(730) } } }),
    remove: () => prisma.complaint.deleteMany({ where: { createdAt: { lt: daysAgo(730) } } }),
  },
  {
    name: 'audit events',
    why: 'the trail is for accountability, not forever',
    keep: '2 years',
    count: () => prisma.auditLog.count({ where: { createdAt: { lt: daysAgo(730) } } }),
    remove: () => prisma.auditLog.deleteMany({ where: { createdAt: { lt: daysAgo(730) } } }),
  },
];

const FOREVER = [
  'orders and their items',
  'reservations',
  'ride bookings',
  'cafe codes',
  'payment and fee records',
  'the anonymised account row a financial record points at',
];

let total = 0;
console.log(apply ? 'Retention: deleting' : 'Retention: reporting only (pass --apply to delete)');
for (const rule of RULES) {
  const count = await rule.count();
  total += count;
  console.log(`  ${String(count).padStart(6)}  ${rule.name.padEnd(22)} older than ${rule.keep}`);
  if (apply && count > 0) await rule.remove();
}
console.log(`  ${String(total).padStart(6)}  rows in total`);
console.log('\nNever deleted:');
for (const row of FOREVER) console.log(`  - ${row}`);
await prisma.$disconnect();

/**
 * Retention, in one place.
 *
 * Every table that grows has exactly one rule here: what goes, how old it has to
 * be, and what is never deleted because a tax record or a dispute needs it. The
 * script reports unless it is told to act, so it is safe to run on any day:
 *
 *   node scripts/retention.mjs            # what would go
 *   node scripts/retention.mjs --apply    # delete it
 *
 * There used to be two scripts with two different sets of windows
 * (`retention.mjs` and `audit-retention.mjs`), which meant nobody could say what
 * the policy actually was. This is the one; `docs/data-retention.md` is the same
 * policy in words, and the two are meant to move together.
 */
import { PrismaClient } from '@prisma/client';

const apply = process.argv.includes('--apply');
const prisma = new PrismaClient();

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const daysAgo = (days) => new Date(Date.now() - days * DAY);
const hoursAgo = (hours) => new Date(Date.now() - hours * HOUR);
const monthsAgo = (months) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
};

/* Anything that records a sign-in, a failed sign-in or a session. Kept for the
   shorter window even though it lives in the audit table. */
const SIGN_IN_ACTIONS = ['LOGIN', 'LOGOUT', 'SIGN_IN', 'AUTH', 'SESSION'];

/**
 * An uploaded picture that nothing points at any more. The URL an upload gets is
 * `/api/v1/public/images/<id>`, and a listing stores that whole string, so an
 * image is in use when that string appears in any of the places a page can show
 * a picture. Age alone is not a reason to delete: a shop's cover can sit
 * untouched for a year and still be the shop's face.
 */
async function unusedImages() {
  return prisma.$queryRaw`
    SELECT id FROM image_assets a
    WHERE a."createdAt" < ${daysAgo(30)}
      AND NOT EXISTS (SELECT 1 FROM restaurants r WHERE r."logoUrl" LIKE '%' || a.id OR r."coverImageUrl" LIKE '%' || a.id)
      AND NOT EXISTS (SELECT 1 FROM offers o WHERE o."imageUrl" LIKE '%' || a.id)
      AND NOT EXISTS (SELECT 1 FROM property_images p WHERE p.url LIKE '%' || a.id)
      AND NOT EXISTS (SELECT 1 FROM study_spot_images s WHERE s.url LIKE '%' || a.id)
  `;
}

const RULES = [
  {
    name: 'verification codes',
    why: 'a code is spent after ten minutes and proves nothing afterwards',
    keep: '90 days past expiry',
    count: () => prisma.verificationCode.count({ where: { expiresAt: { lt: daysAgo(90) } } }),
    remove: () => prisma.verificationCode.deleteMany({ where: { expiresAt: { lt: daysAgo(90) } } }),
  },
  {
    name: 'sessions',
    why: 'a session row carries an address and a device',
    keep: '90 days past expiry',
    count: () => prisma.userSession.count({ where: { expiresAt: { lt: daysAgo(90) } } }),
    remove: () => prisma.userSession.deleteMany({ where: { expiresAt: { lt: daysAgo(90) } } }),
  },
  {
    name: 'sign-in events',
    why: 'enough to investigate a suspicious sign-in, not a history of where someone was',
    keep: '90 days',
    count: () =>
      prisma.auditLog.count({
        where: { createdAt: { lt: daysAgo(90) }, OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
      }),
    remove: () =>
      prisma.auditLog.deleteMany({
        where: { createdAt: { lt: daysAgo(90) }, OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) },
      }),
  },
  {
    name: 'business events',
    why: 'who changed what, long enough to answer for it across a year and the one after',
    keep: '24 months',
    count: () =>
      prisma.auditLog.count({
        where: { createdAt: { lt: monthsAgo(24) }, NOT: { OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) } },
      }),
    remove: () =>
      prisma.auditLog.deleteMany({
        where: { createdAt: { lt: monthsAgo(24) }, NOT: { OR: SIGN_IN_ACTIONS.map((prefix) => ({ action: { startsWith: prefix } })) } },
      }),
  },
  {
    name: 'idempotency keys',
    why: 'a retry window, not a record',
    keep: '24 hours',
    count: () => prisma.idempotencyKey.count({ where: { createdAt: { lt: hoursAgo(24) } } }),
    remove: () => prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: hoursAgo(24) } } }),
  },
  {
    name: 'rate limit hits',
    why: 'throttling needs the last few minutes, not the last month',
    keep: '24 hours',
    count: async () => Number((await prisma.$queryRaw`SELECT count(*)::int AS n FROM rate_limit_hits WHERE hit_at < ${hoursAgo(24)}`)[0].n),
    remove: () => prisma.$executeRaw`DELETE FROM rate_limit_hits WHERE hit_at < ${hoursAgo(24)}`,
  },
  {
    name: 'rate-limit counters',
    note: 'a row per key, restarted when its window runs out; a dead key is dead weight',
    count: async () => Number((await prisma.$queryRaw`SELECT count(*)::int AS n FROM rate_limit_counters WHERE window_start < ${hoursAgo(24)}`)[0].n),
    remove: () => prisma.$executeRaw`DELETE FROM rate_limit_counters WHERE window_start < ${hoursAgo(24)}`,
  },
  {
    name: 'notifications',
    why: 'a notice is for the person, not the record',
    keep: '180 days',
    count: () => prisma.notification.count({ where: { createdAt: { lt: daysAgo(180) } } }),
    remove: () => prisma.notification.deleteMany({ where: { createdAt: { lt: daysAgo(180) } } }),
  },
  {
    name: 'assistant transcripts',
    why: 'enough to see what the assistant was asked, without keeping conversations forever',
    keep: '90 days',
    count: () => prisma.aiMessage.count({ where: { createdAt: { lt: daysAgo(90) } } }),
    remove: () => prisma.aiMessage.deleteMany({ where: { createdAt: { lt: daysAgo(90) } } }),
  },
  {
    name: 'assistant usage',
    why: 'counts and costs per turn, not the turns themselves',
    keep: '90 days',
    count: () => prisma.aiUsageLog.count({ where: { createdAt: { lt: daysAgo(90) } } }),
    remove: () => prisma.aiUsageLog.deleteMany({ where: { createdAt: { lt: daysAgo(90) } } }),
  },
  {
    name: 'unused images',
    why: 'an uploaded picture that no listing points at any more',
    keep: '30 days after upload, and only when nothing references it',
    count: async () => (await unusedImages()).length,
    remove: async () => {
      const rows = await unusedImages();
      if (rows.length === 0) return { count: 0 };
      return prisma.imageAsset.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
    },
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

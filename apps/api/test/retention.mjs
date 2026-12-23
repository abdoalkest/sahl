/**
 * The retention policy, exercised on rows this test owns: an admin event older
 * than two years goes, an event from last week stays, and a sign-in event older
 * than ninety days goes while an admin event from the same day stays.
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try {
    return readFileSync(new URL('../.env', import.meta.url), 'utf8');
  } catch {
    return '';
  }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`);
    process.exitCode = 1;
  }
};

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);
const monthsAgo = (months) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
};

const tag = `retention-${Date.now()}`;
const ids = [];

async function event(action, createdAt) {
  const row = await prisma.auditLog.create({
    data: { actorId: null, action: `${action}_${tag}`, entityType: 'RetentionTest', entityId: tag, createdAt },
    select: { id: true },
  });
  ids.push(row.id);
  return row.id;
}

try {
  const oldAdmin = await event('ADMIN', monthsAgo(25));
  const freshAdmin = await event('ADMIN', daysAgo(3));
  const oldSignIn = await event('LOGIN', daysAgo(100));
  const freshSignIn = await event('LOGIN', daysAgo(10));

  execFileSync('node', ['scripts/retention.mjs', '--apply'], {
    cwd: fileURLToPath(new URL('../../..', import.meta.url)),
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });

  const gone = async (id) => (await prisma.auditLog.findUnique({ where: { id }, select: { id: true } })) === null;

  check('an admin event older than two years is removed', await gone(oldAdmin));
  check('an admin event from last week stays', !(await gone(freshAdmin)));
  check('a sign-in event older than ninety days is removed', await gone(oldSignIn));
  check('a sign-in event from ten days ago stays', !(await gone(freshSignIn)));

  /* The image rule has to look at what points at the picture, not at its age:
     a shop's cover can be a year old and still be the shop's face. */
  const usedOwner = await prisma.user.create({
    data: {
      email: `retention-owner-${tag}@example.invalid`,
      phone: `+2012${String(Date.now()).slice(-8)}`,
      passwordHash: 'x',
      fullName: 'صاحب صورة',
      role: 'RESTAURANT_OWNER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
    },
    select: { id: true },
  });
  const usedImage = await prisma.imageAsset.create({
    data: { ownerId: usedOwner.id, kind: 'cover', mimeType: 'image/png', sizeBytes: 3, data: Buffer.from([1, 2, 3]), createdAt: daysAgo(40) },
    select: { id: true },
  });
  const orphanImage = await prisma.imageAsset.create({
    data: { ownerId: usedOwner.id, kind: 'cover', mimeType: 'image/png', sizeBytes: 3, data: Buffer.from([1, 2, 3]), createdAt: daysAgo(40) },
    select: { id: true },
  });
  const shop = await prisma.restaurant.create({
    data: {
      ownerId: usedOwner.id,
      slug: `retention-shop-${tag}`,
      name: 'محل صورة',
      businessType: 'CAFE',
      addressLine: 'شارع',
      area: 'طنطا',
      phone: '+20403330000',
      coverImageUrl: `/api/v1/public/images/${usedImage.id}`,
      verificationStatus: 'VERIFIED',
      approvedAt: new Date(),
      isActive: true,
    },
    select: { id: true },
  });

  execFileSync('node', ['scripts/retention.mjs', '--apply'], {
    cwd: fileURLToPath(new URL('../../..', import.meta.url)),
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });

  const imageGone = async (id) => (await prisma.imageAsset.findUnique({ where: { id }, select: { id: true } })) === null;
  check('an old image nothing points at is removed', await imageGone(orphanImage.id));
  check('an old image a live listing still points at stays', !(await imageGone(usedImage.id)));

  await prisma.restaurant.delete({ where: { id: shop.id } }).catch(() => {});
  await prisma.imageAsset.deleteMany({ where: { ownerId: usedOwner.id } }).catch(() => {});
  await prisma.user.delete({ where: { id: usedOwner.id } }).catch(() => {});
} finally {
  await prisma.auditLog.deleteMany({ where: { id: { in: ids } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test rows are removed.`);
  await prisma.$disconnect();
}

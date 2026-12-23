/**
 * Nothing a provider offers reaches a student until the desk has approved them.
 *
 * A shop, a flat or a ride needs a profile photo and an approved verification
 * request. Before this gate the only checks were a confirmed email and mobile, so
 * a listing could go live from somebody nobody had looked at.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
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
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 240)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`,
      origin: ORIGIN,
      'content-type': 'application/json',
      'x-forwarded-for': '198.51.100.77',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const made = { users: [], requests: [] };

const offer = (name) => ({
  title: name, description: 'عرض للاختبار: التحقق قبل النشر.', price: '40.00',
  discountType: 'NONE', startsAt: new Date(Date.now() + 3600_000).toISOString(),
  endsAt: new Date(Date.now() + 86400_000).toISOString(),
  quantityAvailable: 10, preparationMinutes: 15, pickupEnabled: true, deliveryEnabled: false,
});

try {
  const owner = (await prisma.user.create({
    data: {
      email: `gate-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب محل',
      role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(),
    },
    select: { id: true },
  })).id;
  made.users.push(owner);

  await prisma.restaurant.create({
    data: {
      ownerId: owner, name: `مطعم بوابة ${tag}`, slug: `gate-${tag}`, businessType: 'RESTAURANT',
      addressLine: 'شارع البحر', area: 'El Bahr', phone: '+20403333345', isActive: true,
      verificationStatus: 'VERIFIED', approvedAt: new Date(),
    },
  });

  const token = await sessionFor(owner);

  const noPhoto = await call(token, '/provider/offers', 'POST', offer(`عرض بلا صورة ${tag}`));
  check('without a profile photo the offer is refused', noPhoto.status === 403, String(noPhoto.status));
  check('and the answer names the photo', noPhoto.body?.error?.code === 'PROFILE_PHOTO_MISSING', String(noPhoto.body?.error?.code));

  await prisma.user.update({ where: { id: owner }, data: { avatarUrl: 'https://example.invalid/photo.jpg' } });

  const noRequest = await call(token, '/provider/offers', 'POST', offer(`عرض بلا توثيق ${tag}`));
  check('with a photo but no verification it is still refused', noRequest.status === 403, String(noRequest.status));
  check('and the answer asks for the documents', noRequest.body?.error?.code === 'VERIFICATION_REQUIRED', String(noRequest.body?.error?.code));

  const pending = await prisma.verificationRequest.create({
    data: {
      userId: owner, role: 'RESTAURANT_OWNER', status: 'PENDING_REVIEW',
      submittedAt: new Date(),
    },
    select: { id: true },
  });
  made.requests.push(pending.id);

  const stillPending = await call(token, '/provider/offers', 'POST', offer(`عرض قيد المراجعة ${tag}`));
  check('a request still with the desk keeps it closed', stillPending.status === 403, String(stillPending.status));
  check('and the answer says it is pending', stillPending.body?.error?.code === 'VERIFICATION_PENDING', String(stillPending.body?.error?.code));

  await prisma.verificationRequest.update({
    where: { id: pending.id },
    data: { status: 'REJECTED', decidedAt: new Date(), decisionReason: 'صورة الرخصة مش واضحة' },
  });
  const rejected = await call(token, '/provider/offers', 'POST', offer(`عرض مرفوض ${tag}`));
  check('a rejected request keeps it closed', rejected.status === 403, String(rejected.status));
  check('and the desk reason is passed on', String(rejected.body?.error?.message ?? '').includes('صورة الرخصة مش واضحة'), String(rejected.body?.error?.message));

  await prisma.verificationRequest.update({
    where: { id: pending.id },
    data: { status: 'VERIFIED', decidedAt: new Date(), decisionReason: null },
  });
  const approved = await call(token, '/provider/offers', 'POST', offer(`عرض مقبول ${tag}`));
  check('an approved provider publishes', approved.status === 201 || approved.status === 200, JSON.stringify(approved.body).slice(0, 200));
  const created = approved.body?.data?.offer?.id;
  if (created) made.offers = [created];

  const dashboard = await call(token, '/provider/dashboard/restaurant');
  check('the desk still opens for an approved provider', dashboard.status === 200, String(dashboard.status));
} finally {
  if (made.offers?.length) await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { ownerId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nverification gate: ${passed} checks passed; the test rows are removed.`);
}

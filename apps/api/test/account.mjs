/**
 * What a person is owed (audit 12.3): a copy of their own data, and a way to
 * close the account that hides them at once, keeps the financial record, and
 * says honestly what it did.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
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
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.1', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null), headers: response.headers };
}

const tag = randomUUID().slice(0, 8);
const phone = () => `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const made = { users: [], restaurants: [], offers: [], reviews: [] };

try {
  const owner = (await prisma.user.create({ data: { email: `acc-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const student = (await prisma.user.create({ data: { email: `acc-st-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب تجربة', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(owner, student);
  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, name: `مطعم حساب ${tag}`, slug: `acc-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع البحر', area: 'El Bahr', phone: '+20403333343', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  const offer = await prisma.offer.create({
    data: {
      restaurantId: restaurant.id, businessType: 'RESTAURANT', kind: 'FOOD', title: `عرض حساب ${tag}`,
      description: 'عرض للاختبار مع سعر وكمية.', price: '40.00', discountType: 'NONE',
      startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      status: 'APPROVED', approvedAt: new Date(), approvedById: owner, quantityAvailable: 10,
      preparationMinutes: 10, pickupEnabled: true, deliveryEnabled: false,
    },
    select: { id: true },
  });
  made.offers.push(offer.id);
  const review = await prisma.review.create({
    data: { authorId: student, targetType: 'OFFER', targetId: offer.id, rating: 4, comment: 'تجربة كويسة والخدمة سريعة.', status: 'PUBLISHED' },
    select: { id: true },
  });
  made.reviews.push(review.id);

  const tokenStudent = await sessionFor(student);

  const exported = await call(tokenStudent, '/me/data-export');
  check('the export answers', exported.status === 200, exported.status);
  check('it is offered as a file', (exported.headers.get('content-disposition') ?? '').includes('attachment'), exported.headers.get('content-disposition'));
  const data = exported.body?.data ?? {};
  check('it carries the account itself', data.account?.email === `acc-st-${tag}@example.invalid`, JSON.stringify(data.account).slice(0, 120));
  check('it carries the reviews this person wrote', (data.reviews ?? []).some((row) => row.id === review.id), JSON.stringify(data.reviews).slice(0, 120));
  check('it carries the sessions', Array.isArray(data.sessions) && data.sessions.length > 0, JSON.stringify(data.sessions).slice(0, 80));
  check('it does not carry anyone else', !JSON.stringify(data).includes('acc-own-' + tag), 'another account leaked');

  const refused = await call(tokenStudent, '/me/delete', 'POST', { confirm: 'yes' });
  check('closing needs the word DELETE', refused.status === 422, refused.status);

  const closed = await call(tokenStudent, '/me/delete', 'POST', { confirm: 'DELETE' });
  check('the account closes', closed.status === 200 && closed.body?.data?.account?.status === 'DEACTIVATED', JSON.stringify(closed.body).slice(0, 160));

  const row = await prisma.user.findUniqueOrThrow({ where: { id: student }, select: { status: true, deletedAt: true } });
  check('the account is marked closed in the database', row.status === 'DEACTIVATED' && row.deletedAt !== null, JSON.stringify(row));

  const hiddenReview = await prisma.review.findUniqueOrThrow({ where: { id: review.id }, select: { status: true } });
  check('the review leaves the public side', hiddenReview.status === 'HIDDEN', hiddenReview.status);

  const sessions = await prisma.userSession.count({ where: { userId: student, revokedAt: null } });
  check('every session is revoked', sessions === 0, sessions);

  const afterClose = await call(tokenStudent, '/me/data-export');
  check('a closed account cannot read its data any more', afterClose.status === 401, afterClose.status);

  const audited = await prisma.auditLog.count({ where: { action: 'ACCOUNT_CLOSED', entityId: student } });
  check('closing is in the audit log', audited === 1, audited);

  const again = await prisma.user.update({ where: { id: student }, data: { status: 'ACTIVE', deletedAt: null } });
  const tokenAgain = await sessionFor(again.id);
  const twice = await call(tokenAgain, '/me/delete', 'POST', { confirm: 'DELETE' });
  check('closing twice is answered, not repeated', twice.status === 200, twice.status);
} finally {
  await prisma.auditLog.deleteMany({ where: { action: 'ACCOUNT_CLOSED', entityId: { in: made.users } } }).catch(() => {});
  await prisma.review.deleteMany({ where: { id: { in: made.reviews } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}

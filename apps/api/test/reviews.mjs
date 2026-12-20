/**
 * Reviews (audit 9): only after a finished order, once per person, readable by
 * the public, and hideable by an admin.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 180)}`); process.exitCode = 1; }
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.25', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], orders: [], restaurants: [], offers: [] };
const tag = randomUUID().slice(0, 8);

try {
  const student = (await prisma.user.create({ data: { email: `rev-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب مراجعة', role: 'STUDENT' }, select: { id: true } })).id;
  const owner = (await prisma.user.create({ data: { email: `rev-owner-${tag}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER' }, select: { id: true } })).id;
  made.users.push(student, owner);
  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, slug: `rev-${tag}`, name: `مطعم ${tag}`, businessType: 'RESTAURANT', isActive: true, city: 'Tanta', area: 'البحر', addressLine: 'شارع 3', phone: '+20403333337', description: 'مطعم' },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  const offer = await prisma.offer.create({
    data: { restaurant: { connect: { id: restaurant.id } }, businessType: 'RESTAURANT', kind: 'FOOD', title: 'عرض', description: 'عرض', price: '30.00', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 24 * 3600_000), status: 'APPROVED', approvedAt: new Date(), quantityAvailable: 5, preparationMinutes: 10, pickupEnabled: true },
    select: { id: true },
  });
  made.offers.push(offer.id);

  const studentToken = await sessionFor(student);
  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const adminToken = await sessionFor(admin.id);

  /* nothing finished yet: no review */
  const early = await call(studentToken, '/me/reviews', 'POST', { targetType: 'OFFER', targetId: offer.id, rating: 5, comment: 'حلو' });
  check('a review before the order is finished is refused', early.status === 403, early.status);

  const order = await prisma.order.create({
    data: { reference: `RV-${tag}`, restaurantId: restaurant.id, studentId: student, fulfillmentType: 'PICKUP', subtotal: '30.00', total: '30.00', status: 'COMPLETED', completedAt: new Date() },
    select: { id: true },
  });
  made.orders.push(order.id);
  await prisma.orderItem.create({
    data: { orderId: order.id, offerId: offer.id, titleSnapshot: 'عرض', unitPrice: '30.00', quantity: 1, lineTotal: '30.00' },
  });

  const written = await call(studentToken, '/me/reviews', 'POST', { targetType: 'OFFER', targetId: offer.id, rating: 4, comment: 'الأكل حلو والسعر مناسب' });
  check('a finished order earns a review', written.status === 201, JSON.stringify(written.body).slice(0, 140));
  const reviewId = written.body?.data?.review?.id;

  const again = await call(studentToken, '/me/reviews', 'POST', { targetType: 'OFFER', targetId: offer.id, rating: 5 });
  check('a second review of the same thing is refused', again.status === 409, again.status);

  const publicList = await call(studentToken, `/public/reviews?targetType=OFFER&targetId=${offer.id}`);
  check('the public reads it with an average', publicList.body?.data?.count === 1 && publicList.body?.data?.average === 4, JSON.stringify(publicList.body?.data).slice(0, 140));

  const hidden = await call(adminToken, `/admin/reviews/${reviewId}/status`, 'POST', { status: 'HIDDEN' });
  check('an admin can hide a review', hidden.status === 200 && hidden.body?.data?.review?.status === 'HIDDEN', JSON.stringify(hidden.body).slice(0, 120));

  const afterHide = await call(studentToken, `/public/reviews?targetType=OFFER&targetId=${offer.id}`);
  check('a hidden review leaves the public list', afterHide.body?.data?.count === 0, JSON.stringify(afterHide.body?.data).slice(0, 120));
} finally {
  await prisma.review.deleteMany({ where: { authorId: { in: made.users } } }).catch(() => {});
  await prisma.orderItem.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test rows are removed.`);
  await prisma.$disconnect();
}

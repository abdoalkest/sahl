/**
 * A kitchen that cancels an order gives the stock back. The student's own cancel
 * always did; the provider's did not, so every order the restaurant cancelled
 * lost its units for good (review, 21 Dec 2026). Five on the shelf, one ordered
 * leaves four, and a provider cancel has to put it back to five.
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
const made = { users: [], restaurants: [], offers: [], orders: [] };

try {
  const owner = (await prisma.user.create({
    data: { email: `pc-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const student = (await prisma.user.create({
    data: { email: `pc-st-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(owner, student);

  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, name: `مطعم إلغاء ${tag}`, slug: `pc-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع البحر', area: 'El Bahr', phone: '+20403333343', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);

  const offer = await prisma.offer.create({
    data: {
      restaurantId: restaurant.id, businessType: 'RESTAURANT', kind: 'FOOD', title: `عرض إلغاء ${tag}`,
      description: 'عرض للاختبار: كمية محدودة وإلغاء من المطعم.',
      price: '60.00', discountType: 'NONE', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      status: 'APPROVED', approvedAt: new Date(), approvedById: owner, quantityAvailable: 5,
      preparationMinutes: 15, pickupEnabled: true, deliveryEnabled: false,
    },
    select: { id: true },
  });
  made.offers.push(offer.id);

  const studentToken = await sessionFor(student);
  const ownerToken = await sessionFor(owner);

  const order = await call(studentToken, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' });
  check('the order is accepted', order.status === 201, JSON.stringify(order.body).slice(0, 160));
  const orderId = order.body?.data?.order?.id;
  if (orderId) made.orders.push(orderId);

  const afterOrder = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('ordering takes one off the shelf', afterOrder.quantityAvailable === 4, String(afterOrder.quantityAvailable));

  const cancelled = await call(ownerToken, `/provider/orders/${orderId}/status`, 'POST', { status: 'CANCELLED', reason: 'خلص الصنف' });
  check('the kitchen can cancel the order', cancelled.status === 200, JSON.stringify(cancelled.body).slice(0, 160));

  const afterCancel = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('the kitchen cancel puts the unit back', afterCancel.quantityAvailable === 5, String(afterCancel.quantityAvailable));

  const again = await call(ownerToken, `/provider/orders/${orderId}/status`, 'POST', { status: 'CANCELLED', reason: 'خلص الصنف' });
  const afterAgain = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('a second cancel is refused', again.status === 409, String(again.status));
  check('and the unit is not given back twice', afterAgain.quantityAvailable === 5, String(afterAgain.quantityAvailable));
} finally {
  await prisma.orderItem.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.orderStatusEvent.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.payment.deleteMany({ where: { orderId: { in: made.orders } } }).catch(() => {});
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nprovider cancel: ${passed} checks passed; the test rows are removed.`);
}

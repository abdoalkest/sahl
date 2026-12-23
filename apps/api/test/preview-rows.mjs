/**
 * A rehearsal leaves a mark.
 *
 * An admin can take the student journey from his profile, and that journey writes
 * real rows: a real order, a real seat. Nothing on the row said it was a
 * rehearsal, so a kitchen could not tell a test from a customer's order.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';
const ORIGIN = 'http://localhost:5173';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

async function sessionFor(userId, previewRole = null) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId, tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1', previewRole,
    },
  });
  return token;
}
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN,
      'content-type': 'application/json', 'x-forwarded-for': '198.51.100.88', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], restaurants: [], offers: [], orders: [] };

try {
  const owner = (await prisma.user.create({
    data: { email: `pv-own-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'صاحب', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const admin = (await prisma.user.create({
    data: { email: `pv-adm-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'أدمن', role: 'ADMIN', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const student = (await prisma.user.create({
    data: { email: `pv-st-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(owner, admin, student);

  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, name: `مطعم معاينة ${tag}`, slug: `pv-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع', area: 'El Geish', phone: '+20403333346', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  const offer = await prisma.offer.create({
    data: {
      restaurantId: restaurant.id, businessType: 'RESTAURANT', kind: 'FOOD', title: `عرض معاينة ${tag}`,
      description: 'عرض للاختبار: صفوف المعاينة.', price: '55.00', discountType: 'NONE',
      startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      status: 'APPROVED', approvedAt: new Date(), approvedById: owner, quantityAvailable: 10,
      preparationMinutes: 15, pickupEnabled: true, deliveryEnabled: false,
    },
    select: { id: true },
  });
  made.offers.push(offer.id);

  const previewToken = await sessionFor(admin, 'STUDENT');
  const realToken = await sessionFor(student);

  const rehearsal = await call(previewToken, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' });
  check('the admin can take the student journey', rehearsal.status === 201, JSON.stringify(rehearsal.body).slice(0, 160));
  if (rehearsal.body?.data?.order?.id) made.orders.push(rehearsal.body.data.order.id);

  const customer = await call(realToken, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' });
  check('a student can order too', customer.status === 201, JSON.stringify(customer.body).slice(0, 160));
  if (customer.body?.data?.order?.id) made.orders.push(customer.body.data.order.id);

  const rows = await prisma.order.findMany({ where: { id: { in: made.orders } }, select: { id: true, preview: true } });
  const rehearsalRow = rows.find((row) => row.id === rehearsal.body?.data?.order?.id);
  const customerRow = rows.find((row) => row.id === customer.body?.data?.order?.id);
  check('the rehearsal is marked', rehearsalRow?.preview === true, JSON.stringify(rehearsalRow));
  check('and the customer\'s order is not', customerRow?.preview === false, JSON.stringify(customerRow));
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
  console.log(`\npreview rows: ${passed} checks passed; the test rows are removed.`);
}

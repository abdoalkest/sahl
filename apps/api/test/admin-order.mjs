/**
 * The desk walks the whole flow (owner, 22 Dec 2026).
 *
 * Whoever runs the platform could not place a single order: the screen asked
 * for a confirmed email, the API asked for the student role, and a provider
 * gate asked for documents the desk does not have. An administrator is not a
 * student and never becomes a provider, so the answer is a pass at every gate
 * for ADMIN only, and nothing else changes: an ordinary unverified account is
 * still stopped exactly where it was.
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

const phone = () => `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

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
      'x-forwarded-for': '198.51.100.71',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/* Any kitchen that already exists: this test is about who may order, not about
   building a restaurant. */
const kitchen = await prisma.restaurant.findFirstOrThrow({
  where: { businessType: 'RESTAURANT', verificationStatus: 'VERIFIED', isActive: true },
  select: { id: true },
});
const tag = randomUUID().slice(0, 8);
const made = { users: [], offers: [], orders: [] };

async function person(role, verified) {
  const user = await prisma.user.create({
    data: {
      email: `desk-${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص بوابة',
      role,
      status: 'ACTIVE',
      /* The desk's account in the wild is made by a script and has never been
         through a code: that is exactly the account that was being stopped. */
      emailVerifiedAt: verified ? new Date() : null,
      phoneVerifiedAt: verified ? new Date() : null,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return { id: user.id, token: await sessionFor(user.id) };
}

const desk = await person('ADMIN', false);
const student = await person('STUDENT', false);

const offer = await prisma.offer.create({
  data: {
    restaurantId: kitchen.id,
    businessType: 'RESTAURANT',
    kind: 'FOOD',
    title: `عرض بوابة المكتب ${tag}`,
    description: 'عرض لفحص بوابة التوثيق فقط',
    price: '35',
    discountType: 'NONE',
    quantityAvailable: 5,
    preparationMinutes: 10,
    pickupEnabled: true,
    deliveryEnabled: false,
    status: 'APPROVED',
    startsAt: new Date(Date.now() - 3600_000),
    endsAt: new Date(Date.now() + 86400_000),
    approvedAt: new Date(),
    approvedById: desk.id,
    submittedAt: new Date(),
  },
  select: { id: true },
});
made.offers.push(offer.id);

try {
  /* 1. The desk orders like anybody else, on an account that never confirmed a
     code and carries no documents. */
  const order = await call(desk.token, '/me/orders', 'POST', {
    offerId: offer.id,
    quantity: 1,
    fulfillmentType: 'PICKUP',
  });
  check('the desk places a normal order', order.status === 201, `${order.status} ${JSON.stringify(order.body)}`);
  const orderId = order.body?.data?.order?.id ?? order.body?.order?.id ?? null;
  if (orderId) made.orders.push(orderId);
  check('the order comes back with a reference', Boolean(order.body?.data?.order?.reference ?? order.body?.order?.reference), JSON.stringify(order.body).slice(0, 200));

  /* 2. It is the desk's own order: it appears in the activity list it reads. */
  const activity = await call(desk.token, '/me/activity');
  check('the order shows in the desk activity', activity.status === 200, String(activity.status));
  const listed = (activity.body?.data?.orders ?? activity.body?.orders ?? []).some((row) => row.id === orderId);
  check('the order is listed for the desk', listed, JSON.stringify(activity.body).slice(0, 200));

  /* 3. Nothing was loosened for anyone else: an unverified student is still
     stopped at the same door. */
  const blocked = await call(student.token, '/me/orders', 'POST', {
    offerId: offer.id,
    quantity: 1,
    fulfillmentType: 'PICKUP',
  });
  check('an unverified account is still stopped', blocked.status === 403, `${blocked.status} ${JSON.stringify(blocked.body)}`);

  /* 4. Saving a place to come back to is the same gate, and the desk passes it. */
  const favourite = await call(desk.token, '/me/favorites', 'POST', { targetType: 'OFFER', targetId: offer.id });
  check('the desk saves a place', favourite.status === 200 || favourite.status === 201, `${favourite.status} ${JSON.stringify(favourite.body)}`);

  console.log(`admin-order: ${passed} checks`);
} finally {
  await prisma.favorite.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.payment.deleteMany({ where: { orderId: { in: made.orders } } });
  await prisma.orderItem.deleteMany({ where: { orderId: { in: made.orders } } });
  await prisma.orderStatusEvent.deleteMany({ where: { orderId: { in: made.orders } } });
  await prisma.order.deleteMany({ where: { id: { in: made.orders } } });
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } });
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  await prisma.$disconnect();
}

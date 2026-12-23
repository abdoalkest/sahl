/**
 * Two rules about stock that a static audit cannot prove and only a running
 * database can: a last unit cannot be sold twice, and cancelling an order puts
 * its units back exactly once.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}
async function call(token, path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.27', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const owner = await prisma.restaurant.findFirstOrThrow({ where: { slug: 'kishari-el-nil' }, select: { id: true } }).catch(() => prisma.restaurant.findFirstOrThrow({ where: { businessType: 'RESTAURANT' }, select: { id: true } }));
const admin = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
const students = [];
const offerIds = [];
const orderIds = [];

try {
  /* An offer with exactly one unit left. */
  const offer = await prisma.offer.create({
    data: {
      restaurantId: owner.id, businessType: 'RESTAURANT', kind: 'FOOD',
      title: `عرض مخزون ${randomUUID().slice(0, 6)}`, description: 'عرض لاختبار المخزون فقط',
      price: '20', discountType: 'NONE', quantityAvailable: 1, preparationMinutes: 10,
      pickupEnabled: true, deliveryEnabled: false, status: 'APPROVED',
      startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      approvedAt: new Date(), approvedById: admin.id, submittedAt: new Date(),
    },
    select: { id: true },
  });
  offerIds.push(offer.id);

  for (let i = 0; i < 2; i += 1) {
    const user = await prisma.user.create({
      data: {
        email: `stock-${randomUUID()}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`,
        passwordHash: 'x', fullName: `طالب مخزون ${i}`, role: 'STUDENT',
        emailVerifiedAt: new Date(), phoneVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    students.push({ id: user.id, token: await sessionFor(user.id) });
  }

  /* Both students order the same last unit at the same moment. */
  const results = await Promise.all(
    students.map((student) =>
      call(student.token, '/me/orders', {
        method: 'POST',
        body: JSON.stringify({ offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' }),
      }),
    ),
  );
  const accepted = results.filter((r) => r.status === 201 || r.status === 200);
  const refused = results.filter((r) => r.status === 409);
  check('only one order gets the last unit', accepted.length === 1 && refused.length === 1, JSON.stringify(results.map((r) => r.status)));

  const left = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('the stock never goes below zero', left.quantityAvailable === 0, String(left.quantityAvailable));

  const winner = students[results.findIndex((r) => r.status === 201 || r.status === 200)];
  const created = accepted[0]?.body?.data?.order?.id;
  if (created) orderIds.push(created);

  const cancel = await call(winner.token, `/me/orders/${created}/cancel`, { method: 'POST', body: JSON.stringify({}) });
  check('the order can be cancelled', cancel.status === 200, JSON.stringify(cancel.body));
  const afterCancel = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('cancelling gives the unit back', afterCancel.quantityAvailable === 1, String(afterCancel.quantityAvailable));

  const cancelAgain = await call(winner.token, `/me/orders/${created}/cancel`, { method: 'POST', body: JSON.stringify({}) });
  const afterSecond = await prisma.offer.findUniqueOrThrow({ where: { id: offer.id }, select: { quantityAvailable: true } });
  check('a second cancel is refused', cancelAgain.status === 409, String(cancelAgain.status));
  check('the unit is not given back twice', afterSecond.quantityAvailable === 1, String(afterSecond.quantityAvailable));
} finally {
  await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.orderStatusEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.offer.deleteMany({ where: { id: { in: offerIds } } });
  for (const student of students) {
    await prisma.notification.deleteMany({ where: { userId: student.id } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: student.id } });
    await prisma.user.delete({ where: { id: student.id } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test offer and students are removed.`);
  await prisma.$disconnect();
}

/**
 * Idempotency (audit 2.6): the same request twice with the same key is one
 * record and the same answer, a key reused with a different body is refused,
 * and a key that failed can be used again.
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
async function call(token, path, method = 'GET', body, headers = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.11', 'x-csrf-token': 'test-csrf', ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null), replay: response.headers.get('idempotent-replay') };
}

const tag = randomUUID().slice(0, 8);
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const made = { users: [], restaurants: [], offers: [] };

try {
  const owner = (await prisma.user.create({ data: { email: `idem-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const student = (await prisma.user.create({ data: { email: `idem-st-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(owner, student);
  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, name: `مطعم تكرار ${tag}`, slug: `idem-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع البحر', area: 'El Bahr', phone: '+20403333342', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  const offer = await prisma.offer.create({
    data: {
      restaurantId: restaurant.id, businessType: 'RESTAURANT', kind: 'FOOD', title: `عرض تكرار ${tag}`,
      description: 'عرض للاختبار، سعر ثابت وكمية محدودة.',
      price: '50.00', discountType: 'NONE', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      status: 'APPROVED', approvedAt: new Date(), approvedById: owner, quantityAvailable: 20,
      preparationMinutes: 15, pickupEnabled: true, deliveryEnabled: false,
    },
    select: { id: true },
  });
  made.offers.push(offer.id);

  const tokenStudent = await sessionFor(student);
  const key = `test-${tag}`;
  const order = { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' };

  const first = await call(tokenStudent, '/me/orders', 'POST', order, { 'idempotency-key': key });
  check('the first order goes through', first.status === 201, JSON.stringify(first.body).slice(0, 160));
  const second = await call(tokenStudent, '/me/orders', 'POST', order, { 'idempotency-key': key });
  check('the same key returns the same answer', second.status === 201 && second.replay === 'true', `${second.status} ${second.replay}`);
  const sameReference = first.body?.data?.order?.reference && first.body.data.order.reference === second.body?.data?.order?.reference;
  check('and the same order, not a second one', Boolean(sameReference), JSON.stringify(second.body).slice(0, 140));
  const orders = await prisma.order.count({ where: { studentId: student } });
  check('only one order exists', orders === 1, orders);

  const different = await call(tokenStudent, '/me/orders', 'POST', { ...order, quantity: 2 }, { 'idempotency-key': key });
  check('the same key with a different body is refused', different.status === 422, different.status);

  /* No header at all: two identical orders are two orders. Keying on the body
     meant a student who ordered the same meal twice got the first one back and
     no second meal, and one who cancelled and re-ordered was handed the
     cancelled order (review, 21 Dec 2026). */
  const plain = { offerId: offer.id, quantity: 3, fulfillmentType: 'PICKUP' };
  const firstPlain = await call(tokenStudent, '/me/orders', 'POST', plain);
  check('an order with no key goes through', firstPlain.status === 201, JSON.stringify(firstPlain.body).slice(0, 160));
  const secondPlain = await call(tokenStudent, '/me/orders', 'POST', plain);
  check('the same order again is a second order', secondPlain.status === 201 && secondPlain.replay !== 'true', `${secondPlain.status} ${secondPlain.replay}`);
  const refFirst = firstPlain.body?.data?.order?.reference;
  const refSecond = secondPlain.body?.data?.order?.reference;
  check('the two orders have different references', Boolean(refFirst) && refFirst !== refSecond, `${refFirst} / ${refSecond}`);
  const after = await prisma.order.count({ where: { studentId: student } });
  check('three orders exist: one keyed and two plain', after === 3, after);

  /* A key that is past its day is not a replay any more. */
  const staleKey = `stale-${tag}`;
  await prisma.$executeRawUnsafe(
    `INSERT INTO idempotency_keys (id, user_id, key, operation, request_hash, status_code, response, completed_at, expires_at)
     VALUES (gen_random_uuid()::text, $1, $2, 'orders.create', 'stale', 201, '{"ok":true,"data":{"stale":true}}'::jsonb, now() - interval '2 days', now() - interval '1 day')`,
    student,
    `client:${staleKey}`,
  );
  const afterExpiry = await call(tokenStudent, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' }, { 'idempotency-key': staleKey });
  check('an expired key is a new request, not a replay', afterExpiry.status === 201 && afterExpiry.replay !== 'true', `${afterExpiry.status} ${afterExpiry.replay}`);
  const staleGone = await prisma.$queryRawUnsafe('SELECT count(*)::int AS n FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND expires_at < now()', student, `client:${staleKey}`);
  check('and the expired row is gone', (staleGone[0]?.n ?? 0) === 0, JSON.stringify(staleGone));

  /* A failed request releases its key, so the client can fix it and retry. */
  const failingKey = `fail-${tag}`;
  const failing = await call(tokenStudent, '/me/orders', 'POST', { offerId: offer.id, quantity: 999, fulfillmentType: 'PICKUP' }, { 'idempotency-key': failingKey });
  check('a request that fails is refused', failing.status === 409 || failing.status === 422, failing.status);
  const retry = await call(tokenStudent, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' }, { 'idempotency-key': failingKey });
  check('the same key works again after a failure', retry.status === 201, JSON.stringify(retry.body).slice(0, 160));

  const stored = await prisma.$queryRawUnsafe('SELECT count(*)::int AS n FROM idempotency_keys WHERE user_id = $1', student);
  check('the keys are kept per account', (stored[0]?.n ?? 0) >= 3, JSON.stringify(stored));
  const leaked = await prisma.$queryRawUnsafe("SELECT count(*)::int AS n FROM idempotency_keys WHERE response::text ILIKE '%password%' OR response::text ILIKE '%token%'");
  check('no secret is stored with a key', (leaked[0]?.n ?? 0) === 0, JSON.stringify(leaked));
} finally {
  await prisma.orderStatusEvent.deleteMany({ where: { order: { studentId: { in: made.users } } } }).catch(() => {});
  await prisma.orderItem.deleteMany({ where: { order: { studentId: { in: made.users } } } }).catch(() => {});
  await prisma.order.deleteMany({ where: { studentId: { in: made.users } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.$executeRawUnsafe('DELETE FROM idempotency_keys WHERE user_id = ANY($1)', made.users).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}

/**
 * Cafe code guards (audit 6.3 / 6.4): a code is only issued for a live cafe
 * offer that has something left, it never outlives the offer, two taps cannot
 * leave two live codes, and it cannot be spent after the offer stopped.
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
async function call(token, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.4', 'x-csrf-token': 'test-csrf' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], offers: [], restaurants: [], codes: [] };
const tag = randomUUID().slice(0, 8);

async function person(role, name) {
  const user = await prisma.user.create({
    data: { email: `${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: name, role },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

async function offerFor(restaurantId, businessType, overrides = {}) {
  const row = await prisma.offer.create({
    data: {
      restaurantId,
      businessType,
      kind: 'STUDENT_DISCOUNT',
      title: `عرض ${tag} ${made.offers.length}`,
      description: 'عرض اختبار',
      price: '25.00',
      startsAt: new Date(Date.now() - 3600_000),
      endsAt: new Date(Date.now() + 5 * 24 * 3600_000),
      status: 'APPROVED',
      approvedAt: new Date(),
      ...overrides,
    },
    select: { id: true, endsAt: true },
  });
  made.offers.push(row.id);
  return row;
}

try {
  const ownerId = await person('RESTAURANT_OWNER', 'صاحب كافيه اختبار');
  const studentId = await person('STUDENT', 'طالب اختبار الأكواد');
  const restaurant = await prisma.restaurant.create({
    data: { ownerId, slug: `cafe-${tag}`, name: `كافيه ${tag}`, businessType: 'CAFE', isActive: true, city: 'Tanta', area: 'البحر', addressLine: 'شارع البحر 12', phone: '+20403333333', description: 'كافيه اختبار' },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);

  const studentToken = await sessionFor(studentId);
  const ownerToken = await sessionFor(ownerId);

  const notStarted = await offerFor(restaurant.id, 'CAFE', { startsAt: new Date(Date.now() + 3600_000) });
  const soldOut = await offerFor(restaurant.id, 'CAFE', { quantityAvailable: 0 });
  /* an offer at a place that is not a cafe */
  const diner = await prisma.restaurant.create({
    data: { ownerId, slug: `diner-${tag}`, name: `مطعم ${tag}`, businessType: 'RESTAURANT', isActive: true, city: 'Tanta', area: 'البحر', addressLine: 'شارع البحر 14', phone: '+20403333334', description: 'مطعم اختبار' },
    select: { id: true },
  });
  made.restaurants.push(diner.id);
  const wrongType = await offerFor(diner.id, 'RESTAURANT');
  const live = await offerFor(restaurant.id, 'CAFE', { quantityAvailable: 5 });

  const beforeStart = await call(studentToken, '/student/cafe-codes', { offerId: notStarted.id });
  check('an offer that has not started gives no code', beforeStart.status === 409, beforeStart.status);
  const empty = await call(studentToken, '/student/cafe-codes', { offerId: soldOut.id });
  check('a sold out offer gives no code', empty.status === 409, empty.status);
  const wrong = await call(studentToken, '/student/cafe-codes', { offerId: wrongType.id });
  check('a non-cafe offer gives no code', wrong.status === 409, wrong.status);

  const issued = await call(studentToken, '/student/cafe-codes', { offerId: live.id });
  check('a live cafe offer gives a code', issued.status === 201 || issued.status === 200, `${issued.status} ${JSON.stringify(issued.body?.error?.code)}`);
  const code = issued.body?.data?.code;
  if (code) made.codes.push(code.id);
  check('the code does not outlive the offer', code ? new Date(code.expiresAt).getTime() <= live.endsAt.getTime() + 1000 : false, code?.expiresAt);

  const [a, b] = await Promise.all([
    call(studentToken, '/student/cafe-codes', { offerId: live.id }),
    call(studentToken, '/student/cafe-codes', { offerId: live.id }),
  ]);
  const live1 = a.body?.data?.code?.id;
  const live2 = b.body?.data?.code?.id;
  check('two taps at once leave one code', Boolean(live1) && live1 === live2, `${live1} vs ${live2}`);
  const count = await prisma.cafeCode.count({ where: { studentId, offerId: live.id, status: 'ISSUED' } });
  check('only one live code exists for that student and offer', count === 1, count);

  /* the offer ends while the code is still unspent */
  await prisma.offer.update({ where: { id: live.id }, data: { endsAt: new Date(Date.now() - 60_000) } });
  const spent = await call(ownerToken, '/provider/cafe-codes/redeem', { code: code?.code });
  check('a code cannot be spent after the offer ended', spent.status === 409, `${spent.status} ${JSON.stringify(spent.body?.error?.code)}`);
} finally {
  await prisma.cafeCode.deleteMany({ where: { offerId: { in: made.offers } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test cafe is removed.`);
  await prisma.$disconnect();
}

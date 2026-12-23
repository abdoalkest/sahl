/**
 * An owner with two shops works on the one the screen names.
 *
 * Every provider route used to take the owner's first shop, ordered by
 * `createdAt asc`, so a second shop was invisible: its offers, its orders and its
 * dashboard could not be reached at all, and an owner who opened shop two saw
 * shop one's numbers.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 220)}`); process.exitCode = 1; }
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
      'x-forwarded-for': '198.51.100.91',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const made = { users: [], restaurants: [], offers: [] };

try {
  const owner = (await prisma.user.create({
    data: { email: `two-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب محلين', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const other = (await prisma.user.create({
    data: { email: `two-oth-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب تاني', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(owner, other);

  const shop = (ownerId, slug, name, minutesAgo) => prisma.restaurant.create({
    data: {
      ownerId, name, slug: `${slug}-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع الجيش', area: 'El Geish',
      phone: '+20403333344', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date(),
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
    },
    select: { id: true },
  });
  /* The first shop is the older one on purpose: that is the row the old code
     always answered with. */
  const first = (await shop(owner, 'first', 'المحل الأول', 60)).id;
  const second = (await shop(owner, 'second', 'المحل التاني', 5)).id;
  const foreign = (await shop(other, 'foreign', 'محل حد تاني', 5)).id;
  made.restaurants.push(first, second, foreign);

  const offer = (restaurantId, title) => prisma.offer.create({
    data: {
      restaurantId, businessType: 'RESTAURANT', kind: 'FOOD', title,
      description: 'عرض للاختبار: صاحب المحل عنده أكتر من محل.',
      price: '50.00', discountType: 'NONE', startsAt: new Date(Date.now() - 3600_000), endsAt: new Date(Date.now() + 86400_000),
      status: 'APPROVED', approvedAt: new Date(), approvedById: owner, quantityAvailable: 10,
      preparationMinutes: 15, pickupEnabled: true, deliveryEnabled: false,
    },
    select: { id: true },
  });
  const firstOffer = (await offer(first, `عرض الأول ${tag}`)).id;
  const secondOffer = (await offer(second, `عرض التاني ${tag}`)).id;
  made.offers.push(firstOffer, secondOffer);

  const token = await sessionFor(owner);

  const anonymous = await fetch(`${BASE}/provider/restaurants`).then((r) => r.json().then((body) => ({ status: r.status, body })));
  check('the shops list refuses a request with no session', anonymous.status === 401, String(anonymous.status));

  const shops = await call(token, '/provider/restaurants');
  check('the owner can list his shops', shops.status === 200, JSON.stringify(shops.body).slice(0, 160));
  const listed = shops.body?.data?.restaurants ?? [];
  check('both of his shops are there', listed.length === 2, String(listed.length));
  check('and nobody else\'s', !listed.some((row) => row.id === foreign), JSON.stringify(listed.map((r) => r.id)));

  const defaultOffers = await call(token, '/provider/offers');
  const defaultTitles = (defaultOffers.body?.data?.offers ?? []).map((row) => row.title);
  check('with no shop named, the first shop answers', defaultTitles.includes(`عرض الأول ${tag}`), JSON.stringify(defaultTitles));

  const secondOffers = await call(token, `/provider/offers?restaurantId=${second}`);
  const secondTitles = (secondOffers.body?.data?.offers ?? []).map((row) => row.title);
  check('naming the second shop answers with its own offers', secondTitles.includes(`عرض التاني ${tag}`), JSON.stringify(secondTitles));
  check('and not the first shop\'s', !secondTitles.includes(`عرض الأول ${tag}`), JSON.stringify(secondTitles));

  const foreignShop = await call(token, `/provider/offers?restaurantId=${foreign}`);
  check('another owner\'s shop is not reachable', foreignShop.status === 404, String(foreignShop.status));

  const unknown = await call(token, '/provider/offers?restaurantId=does-not-exist-000');
  check('an id that is nobody\'s shop is a 404', unknown.status === 404, String(unknown.status));

  const dashboardFirst = await call(token, '/provider/dashboard/restaurant');
  check('the dashboard answers', dashboardFirst.status === 200, JSON.stringify(dashboardFirst.body).slice(0, 160));
  const dashboardSecond = await call(token, `/provider/dashboard/restaurant?restaurantId=${second}`);
  check('and it answers for the second shop too', dashboardSecond.status === 200, JSON.stringify(dashboardSecond.body).slice(0, 160));
  check('another owner\'s shop is refused there as well', (await call(token, `/provider/dashboard/restaurant?restaurantId=${foreign}`)).status === 404);
} finally {
  await prisma.offer.deleteMany({ where: { id: { in: made.offers } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nprovider two shops: ${passed} checks passed; the test rows are removed.`);
}

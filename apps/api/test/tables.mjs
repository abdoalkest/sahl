/**
 * A restaurant's tables (open work item 5): the owner says how many there are
 * and how big each one is, the booking check reads those rows, and two students
 * asking for the last table at once cannot both get it.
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.29', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], restaurants: [] };
const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`;

try {
  const owner = (await prisma.user.create({ data: { email: `tbl-owner-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const otherOwner = (await prisma.user.create({ data: { email: `tbl-other-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب تاني', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const studentA = (await prisma.user.create({ data: { email: `tbl-sa-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب أ', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const studentB = (await prisma.user.create({ data: { email: `tbl-sb-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب ب', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(owner, otherOwner, studentA, studentB);

  const restaurant = await prisma.restaurant.create({
    data: {
      ownerId: owner,
      name: `مطعم طاولات ${tag}`,
      slug: `tables-${tag}`,
      businessType: 'RESTAURANT',
      addressLine: 'شارع البحر',
      area: 'El Bahr',
      phone: '+20403333338',
      description: 'مطعم للاختبار',
      isActive: true,
      verificationStatus: 'VERIFIED',
      approvedAt: new Date(),
    },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  await prisma.restaurant.create({
    data: { ownerId: otherOwner, name: `مطعم تاني ${tag}`, slug: `tables-other-${tag}`, businessType: 'CAFE', addressLine: 'شارع الجيش', area: 'El Geish', phone: '+20403333339', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  const otherRestaurant = await prisma.restaurant.findFirstOrThrow({ where: { ownerId: otherOwner }, select: { id: true } });
  made.restaurants.push(otherRestaurant.id);

  const tokenOwner = await sessionFor(owner);
  const tokenOther = await sessionFor(otherOwner);
  const tokenA = await sessionFor(studentA);
  const tokenB = await sessionFor(studentB);

  const empty = await call(tokenOwner, '/provider/restaurant/tables');
  check('a shop with no tables says so', empty.status === 200 && empty.body?.data?.tables?.length === 0, JSON.stringify(empty.body).slice(0, 120));

  const soon = new Date(Date.now() + 3 * 60 * 60 * 1000);
  soon.setSeconds(0, 0);
  const when = soon.toISOString();
  const noTables = await call(tokenA, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 2, contactPhone: phone() });
  check('a shop without tables takes no bookings', noTables.status === 409, noTables.status);

  const set = await call(tokenOwner, '/provider/restaurant/tables', 'PUT', {
    tables: [{ label: 'T1', seats: 2 }, { label: 'T2', seats: 2 }],
  });
  check('the owner sets the tables', set.status === 200 && set.body?.data?.tables?.length === 2 && set.body.data.seats === 4, JSON.stringify(set.body).slice(0, 160));

  const tooBig = await call(tokenA, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 5, contactPhone: phone() });
  check('a party bigger than the room is refused', tooBig.status === 409, tooBig.status);

  const first = await call(tokenA, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 2, contactPhone: phone() });
  check('the first booking takes a table', first.status === 201 && Boolean(first.body?.data?.reservation?.table), JSON.stringify(first.body).slice(0, 160));

  const second = await call(tokenB, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 2, contactPhone: phone() });
  check('the second booking takes the other table', second.status === 201, second.status);

  /* Both tables are taken at that sitting, so the next party has nowhere to sit. */
  const studentC = (await prisma.user.create({ data: { email: `tbl-sc-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب ج', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(studentC);
  const tokenC = await sessionFor(studentC);
  const full = await call(tokenC, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 2, contactPhone: phone() });
  check('a full sitting is refused', full.status === 409, full.status);

  /* One more table, and the same party now fits: capacity is the real rows. */
  await call(tokenOwner, '/provider/restaurant/tables', 'PUT', {
    tables: [{ label: 'T1', seats: 2 }, { label: 'T2', seats: 2 }, { label: 'T3', seats: 2 }],
  });
  const nowFits = await call(tokenC, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: when, partySize: 2, contactPhone: phone() });
  check('a new table makes room at once', nowFits.status === 201, nowFits.status);

  /* The last table, asked for by two students at the same instant. */
  const later = new Date(Date.now() + 6 * 60 * 60 * 1000);
  later.setSeconds(0, 0);
  await call(tokenOwner, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'ONLY', seats: 2 }] });
  const studentD = (await prisma.user.create({ data: { email: `tbl-sd-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب د', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const studentE = (await prisma.user.create({ data: { email: `tbl-se-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب هـ', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(studentD, studentE);
  const tokenD = await sessionFor(studentD);
  const tokenE = await sessionFor(studentE);
  const [raceOne, raceTwo] = await Promise.all([
    call(tokenD, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: later.toISOString(), partySize: 2, contactPhone: phone() }),
    call(tokenE, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: later.toISOString(), partySize: 2, contactPhone: phone() }),
  ]);
  const codes = [raceOne.status, raceTwo.status].sort();
  check('two bookings for the last table: one gets it', codes[0] === 201 && codes[1] === 409, codes.join(','));
  const seated = await prisma.reservation.count({
    where: { restaurantId: restaurant.id, status: { in: ['REQUESTED', 'CONFIRMED'] }, startsAt: { gte: new Date(later.getTime() - 60_000), lte: new Date(later.getTime() + 60_000) } },
  });
  check('and only one row exists', seated === 1, seated);

  /* One big table and two parties: the seats add up to the table's size, but the
     table itself cannot be promised twice. Before the fix the second booking was
     created with `tableId: null` and the same table went to both (review,
     21 Dec 2026). */
  const solo = new Date(Date.now() + 9 * 60 * 60 * 1000);
  solo.setSeconds(0, 0);
  await call(tokenOwner, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'BIG', seats: 6 }] });
  const bigOne = await call(tokenD, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: solo.toISOString(), partySize: 4, contactPhone: phone() });
  check('a party of four takes the big table', bigOne.status === 201 && bigOne.body?.data?.reservation?.table === 'BIG', JSON.stringify(bigOne.body).slice(0, 140));
  const bigTwo = await call(tokenE, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: solo.toISOString(), partySize: 2, contactPhone: phone() });
  check('the same table is not promised twice', bigTwo.status === 409, `${bigTwo.status} ${JSON.stringify(bigTwo.body).slice(0, 120)}`);

  const stranger = await call(tokenOther, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'X', seats: 4 }] });
  const otherTables = await prisma.restaurantTable.findMany({ where: { restaurantId: restaurant.id }, select: { label: true } });
  check('another shop cannot rewrite these tables', !otherTables.some((table) => table.label === 'X'), JSON.stringify(otherTables));

  const duplicate = await call(tokenOwner, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'A', seats: 2 }, { label: 'A', seats: 4 }] });
  check('two tables cannot share a name', duplicate.status === 409, duplicate.status);

  const badSeats = await call(tokenOwner, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'A', seats: 0 }] });
  check('a table needs at least one seat', badSeats.status === 422, badSeats.status);

  const kept = await call(tokenOwner, '/provider/restaurant/tables', 'PUT', { tables: [{ label: 'ONLY', seats: 4 }] });
  const onlyRow = await prisma.restaurantTable.findFirst({ where: { restaurantId: restaurant.id, label: 'ONLY' }, select: { seats: true } });
  check('changing a table keeps it, with its new size', kept.status === 200 && onlyRow?.seats === 4, JSON.stringify(onlyRow));
} finally {
  await prisma.reservationStatusEvent.deleteMany({ where: { reservation: { restaurantId: { in: made.restaurants } } } }).catch(() => {});
  await prisma.reservation.deleteMany({ where: { restaurantId: { in: made.restaurants } } }).catch(() => {});
  await prisma.restaurantTable.deleteMany({ where: { restaurantId: { in: made.restaurants } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test shop and its bookings are removed.`);
}

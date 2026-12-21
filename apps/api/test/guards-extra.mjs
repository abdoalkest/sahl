/**
 * Four audit items that were open: one verification code used once even under
 * two requests at the same instant, a trip that cannot sell more seats than the
 * car has, a table booking outside the shop's opening hours, and a reference
 * long enough that two of them never collide.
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.9', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
const publicPost = async (path, body) => {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};

const tag = randomUUID().slice(0, 8);
const phone = () => `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;
const made = { users: [], restaurants: [] };

try {
  /* ---------------------------------------------------------- 11.1 one code */
  const student = (await prisma.user.create({ data: { email: `gx-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب كود', role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } })).id;
  made.users.push(student);
  const tokenStudent = await sessionFor(student);
  const issued = await call(tokenStudent, '/auth/verification/resend', 'POST', { purpose: 'EMAIL_VERIFICATION' });
  const code = issued.body?.data?.devCode ?? null;
  check('a code is issued for the test account', typeof code === 'string' && /^\d{6}$/.test(code), JSON.stringify(issued.body).slice(0, 140));

  const [first, second] = await Promise.all([
    call(tokenStudent, '/auth/verification/confirm', 'POST', { purpose: 'EMAIL_VERIFICATION', code }),
    call(tokenStudent, '/auth/verification/confirm', 'POST', { purpose: 'EMAIL_VERIFICATION', code }),
  ]);
  const outcomes = [first.status, second.status].sort();
  check('the same code used twice at once: one passes', outcomes[0] === 200 && outcomes[1] === 422, outcomes.join(','));
  const third = await call(tokenStudent, '/auth/verification/confirm', 'POST', { purpose: 'EMAIL_VERIFICATION', code });
  check('and it never works again', third.status === 422, third.status);

  /* ------------------------------------------------ 3.1 seats vs the car */
  /* The gate before publishing asks for a photo and a verified driver, so the
     driver in this test carries both: the seat-limit rule is what is under test. */
  const driver = (await prisma.user.create({ data: { email: `gx-drv-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'سواق', role: 'DRIVER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), avatarUrl: 'https://example.invalid/driver.png' }, select: { id: true } })).id;
  made.users.push(driver);
  await prisma.verificationRequest.create({
    data: { userId: driver, role: 'DRIVER', status: 'VERIFIED', reviewedAt: new Date(), decidedAt: new Date() },
  });
  const tokenDriver = await sessionFor(driver);
  const soon = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
  const car = { make: 'تويوتا', model: 'كورولا', plateNumber: `ط ص ${Math.floor(Math.random() * 9000) + 1000}`, seats: 4 };
  const tooMany = await call(tokenDriver, '/provider/trips', 'POST', {
    originLabel: 'طنطا', destinationLabel: 'المحلة', departAt: soon, seatsTotal: 6, seatPrice: '40', vehicle: car,
  });
  check('a trip cannot sell more seats than the car has', tooMany.status === 422, JSON.stringify(tooMany.body).slice(0, 160));

  const fits = await call(tokenDriver, '/provider/trips', 'POST', {
    originLabel: 'طنطا', destinationLabel: 'المحلة', departAt: soon, seatsTotal: 4, seatPrice: '40', vehicle: car,
  });
  check('a trip that fits the car is accepted', fits.status === 201, JSON.stringify(fits.body).slice(0, 160));

  /* -------------------------------------------------- 4.2 opening hours */
  const owner = (await prisma.user.create({ data: { email: `gx-own-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'صاحب مطعم', role: 'RESTAURANT_OWNER', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  const guest = (await prisma.user.create({ data: { email: `gx-guest-${tag}@example.invalid`, phone: phone(), passwordHash: 'x', fullName: 'طالب تاني', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() }, select: { id: true } })).id;
  made.users.push(owner, guest);
  const restaurant = await prisma.restaurant.create({
    data: { ownerId: owner, name: `مطعم مواعيد ${tag}`, slug: `hours-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع البحر', area: 'El Bahr', phone: '+20403333341', isActive: true, verificationStatus: 'VERIFIED', approvedAt: new Date() },
    select: { id: true },
  });
  made.restaurants.push(restaurant.id);
  await prisma.restaurantTable.create({ data: { restaurantId: restaurant.id, label: 'T1', seats: 4 } });

  const tokenOwner = await sessionFor(owner);
  const tokenGuest = await sessionFor(guest);

  /* Open every day from 10:00 to 14:00 only. */
  const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  await prisma.openingHours.createMany({
    data: days.map((day) => ({ restaurantId: restaurant.id, day, opensMinute: 600, closesMinute: 840 })),
  });

  /* Pick a moment that is 20:00 in Cairo, whatever the machine's timezone. */
  const cairoHour = (hoursAhead) => {
    const now = new Date(Date.now() + hoursAhead * 3600_000);
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
    return Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  };
  let evening = null;
  for (let ahead = 1; ahead <= 30; ahead += 1) {
    const hour = cairoHour(ahead);
    if (hour >= 20 || hour < 4) { evening = new Date(Date.now() + ahead * 3600_000); break; }
  }
  if (evening) {
    evening.setSeconds(0, 0);
    const closed = await call(tokenGuest, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: evening.toISOString(), partySize: 2, contactPhone: phone() });
    check('a booking outside opening hours is refused', closed.status === 409, JSON.stringify(closed.body).slice(0, 160));
  } else {
    check('a booking outside opening hours is refused', false, 'could not find an evening slot in the next 30 hours');
  }

  let midday = null;
  for (let ahead = 1; ahead <= 30; ahead += 1) {
    const hour = cairoHour(ahead);
    if (hour >= 11 && hour < 13) { midday = new Date(Date.now() + ahead * 3600_000); break; }
  }
  if (midday) {
    midday.setSeconds(0, 0);
    const open = await call(tokenGuest, '/me/reservations', 'POST', { restaurantId: restaurant.id, startsAt: midday.toISOString(), partySize: 2, contactPhone: phone() });
    check('a booking inside opening hours goes through', open.status === 201, JSON.stringify(open.body).slice(0, 160));
  } else {
    check('a booking inside opening hours goes through', false, 'could not find a midday slot in the next 30 hours');
  }

  /* --------------------------------------------------- 7.3 the reference */
  const ref = (await prisma.reservation.findFirst({ where: { restaurantId: restaurant.id }, select: { reference: true } }))?.reference ?? '';
  const hex = ref.split('-').pop() ?? '';
  check('the reference is twelve hex characters', /^[0-9A-F]{12}$/.test(hex), ref);
  check('the reference carries a prefix a person can read', ref.startsWith('SAHL-T-'), ref);
} finally {
  await prisma.openingHours.deleteMany({ where: { restaurantId: { in: made.restaurants } } }).catch(() => {});
  await prisma.reservationStatusEvent.deleteMany({ where: { reservation: { restaurantId: { in: made.restaurants } } } }).catch(() => {});
  await prisma.reservation.deleteMany({ where: { restaurantId: { in: made.restaurants } } }).catch(() => {});
  await prisma.restaurantTable.deleteMany({ where: { restaurantId: { in: made.restaurants } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.verificationCode.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  const profiles = await prisma.driverProfile.findMany({ where: { userId: { in: made.users } }, select: { id: true } });
  await prisma.rideBooking.deleteMany({ where: { trip: { driverProfileId: { in: profiles.map((p) => p.id) } } } }).catch(() => {});
  await prisma.rideTrip.deleteMany({ where: { driverProfileId: { in: profiles.map((p) => p.id) } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { driverProfileId: { in: profiles.map((p) => p.id) } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}

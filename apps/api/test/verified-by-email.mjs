/**
 * A student books with a confirmed email and no mobile (independent review,
 * 20 Dec 2026). There is no free SMS route in Egypt, so a rule that made the
 * mobile mandatory for everyone meant every new student needed an admin before
 * they could do anything.
 *
 * The email is the account's proof for students. The mobile stays required for
 * the people who take bookings, and it is confirmed at the admin desk.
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
const ADDRESS = '198.51.100.61';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const phone = () => `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      ipAddress: '127.0.0.1',
      csrfToken: 'test-csrf',
    },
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
      'x-forwarded-for': ADDRESS,
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], trips: [] };

/** A student: email confirmed, mobile not. */
const emailOnly = (role = 'STUDENT', extra = {}) => prisma.user.create({
  data: {
    email: `emailonly-${role.toLowerCase()}-${tag}-${Math.random().toString(36).slice(2, 7)}@example.invalid`,
    phone: phone(),
    passwordHash: 'x',
    fullName: 'طالب بالإيميل',
    role,
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    phoneVerifiedAt: null,
    ...extra,
  },
  select: { id: true },
});

try {
  /* -------------------------------------------- a student books on the email */
  const student = (await emailOnly()).id;
  made.users.push(student);
  const token = await sessionFor(student);

  const driver = (await prisma.user.create({
    data: {
      email: `emailonly-driver-${tag}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'سواق موثّق',
      role: 'DRIVER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
    },
    select: { id: true },
  })).id;
  made.users.push(driver);
  await prisma.verificationRequest.create({
    data: { userId: driver, role: 'DRIVER', status: 'VERIFIED', decidedAt: new Date() },
  });
  const profile = await prisma.driverProfile.create({ data: { userId: driver }, select: { id: true } });
  const car = await prisma.vehicle.create({
    data: { driverProfileId: profile.id, make: 'تويوتا', model: 'ياريس', plateNumber: `E${tag}`, photoUrl: 'https://example.invalid/car.png', seats: 4, status: 'VERIFIED' },
    select: { id: true },
  });
  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: profile.id,
      vehicleId: car.id,
      originLabel: 'طنطا',
      destinationLabel: 'القاهرة',
      departAt: new Date(Date.now() + 4 * 60 * 60 * 1000),
      seatsTotal: 3,
      seatPrice: '45.00',
      status: 'PUBLISHED',
      publishedAt: new Date(),
    },
    select: { id: true },
  });
  made.trips.push(trip.id);

  const seat = await call(token, '/me/ride-bookings', 'POST', { tripId: trip.id, seats: 1, contactPhone: phone() });
  check('a student with a confirmed email books a seat', seat.status === 201, JSON.stringify(seat.body).slice(0, 160));

  /* ------------------------------------------------- and orders a meal */
  const owner = (await prisma.user.create({
    data: {
      email: `emailonly-owner-${tag}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'صاحب مطبخ',
      role: 'RESTAURANT_OWNER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      phoneVerifiedAt: new Date(),
    },
    select: { id: true },
  })).id;
  made.users.push(owner);
  const kitchen = await prisma.restaurant.create({
    data: {
      ownerId: owner,
      name: `مطبخ الإيميل ${tag}`,
      slug: `emailonly-${tag}`,
      businessType: 'RESTAURANT',
      addressLine: 'شارع الجيش',
      area: 'طنطا',
      phone: phone(),
      verificationStatus: 'VERIFIED',
      approvedAt: new Date(),
      isActive: true,
    },
    select: { id: true },
  });
  const offer = await prisma.offer.create({
    data: {
      restaurantId: kitchen.id,
      title: `طبق ${tag}`,
      description: 'طبق للفحص',
      kind: 'FOOD',
      businessType: 'RESTAURANT',
      area: 'طنطا',
      price: '55.00',
      quantityAvailable: 5,
      preparationMinutes: 20,
      status: 'APPROVED',
      approvedAt: new Date(),
      approvedById: owner,
      startsAt: new Date(Date.now() - 60_000),
      endsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      pickupEnabled: true,
      deliveryEnabled: false,
    },
    select: { id: true },
  });
  const order = await call(token, '/me/orders', 'POST', { offerId: offer.id, quantity: 1, fulfillmentType: 'PICKUP' });
  check('a student with a confirmed email orders', order.status === 201, JSON.stringify(order.body).slice(0, 160));

  /* -------------------------------- a driver without a confirmed mobile cannot publish */
  const unconfirmed = (await emailOnly('DRIVER')).id;
  made.users.push(unconfirmed);
  await prisma.verificationRequest.create({
    data: { userId: unconfirmed, role: 'DRIVER', status: 'VERIFIED', decidedAt: new Date() },
  });
  const unconfirmedProfile = await prisma.driverProfile.create({ data: { userId: unconfirmed }, select: { id: true } });
  const unconfirmedCar = await prisma.vehicle.create({
    data: { driverProfileId: unconfirmedProfile.id, make: 'فيات', model: 'تيبو', plateNumber: `U${tag}`, photoUrl: 'https://example.invalid/car.png', seats: 4, status: 'VERIFIED' },
    select: { id: true },
  });
  const tokenUnconfirmed = await sessionFor(unconfirmed);
  const publish = await call(tokenUnconfirmed, '/provider/trips', 'POST', {
    vehicleId: unconfirmedCar.id,
    originLabel: 'طنطا',
    destinationLabel: 'الإسكندرية',
    departAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
    seatsTotal: 3,
    seatPrice: 40,
  }).catch(() => ({ status: 0, body: null }));
  check(
    'a driver without a confirmed mobile cannot publish',
    publish.status === 403 || publish.status === 404 || publish.status === 422,
    `${publish.status} ${JSON.stringify(publish.body?.error?.code ?? '')}`,
  );
} finally {
  await prisma.payment.deleteMany({ where: { rideBooking: { tripId: { in: made.trips } } } });
  await prisma.rideBookingStatusEvent.deleteMany({ where: { booking: { tripId: { in: made.trips } } } });
  await prisma.rideBooking.deleteMany({ where: { tripId: { in: made.trips } } });
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } });
  await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: { in: made.users } } } });
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.orderItem.deleteMany({ where: { order: { restaurant: { ownerId: { in: made.users } } } } });
  await prisma.payment.deleteMany({ where: { order: { restaurant: { ownerId: { in: made.users } } } } });
  await prisma.order.deleteMany({ where: { restaurant: { ownerId: { in: made.users } } } });
  await prisma.offer.deleteMany({ where: { restaurant: { ownerId: { in: made.users } } } });
  await prisma.restaurant.deleteMany({ where: { ownerId: { in: made.users } } });
  await prisma.verificationRequest.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } });
  await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test rows are removed.`);
}

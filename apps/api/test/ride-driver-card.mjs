/**
 * A ride page tells the student who is driving: his face, the car, and its plate.
 * The licence document itself stays with the desk and is never on a public page.
 */
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => {
  try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; }
})();
const url = process.env.DATABASE_URL ?? /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
const prisma = new PrismaClient({ datasources: { db: { url } } });
const BASE = process.env.API_BASE ?? 'http://localhost:4000/api/v1';

let passed = 0;
const check = (name, ok, extra = '') => {
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 240)}`); process.exitCode = 1; }
};

const tag = randomUUID().slice(0, 8);
const made = { users: [], trips: [], vehicles: [], requests: [] };

try {
  const driver = (await prisma.user.create({
    data: {
      email: `ride-card-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`,
      passwordHash: 'x', fullName: 'سواق التجربة', role: 'DRIVER', status: 'ACTIVE',
      phoneVerifiedAt: new Date(), emailVerifiedAt: new Date(), avatarUrl: 'https://example.invalid/driver.jpg',
    },
    select: { id: true },
  })).id;
  made.users.push(driver);

  const profile = await prisma.driverProfile.create({
    data: { userId: driver, city: 'طنطا' },
    select: { id: true },
  });
  const request = await prisma.verificationRequest.create({
    data: { userId: driver, role: 'DRIVER', status: 'VERIFIED', submittedAt: new Date(), decidedAt: new Date() },
    select: { id: true },
  });
  made.requests.push(request.id);

  const vehicle = await prisma.vehicle.create({
    data: {
      driverProfileId: profile.id, make: 'تويوتا', model: 'كورولا', year: 2019,
      plateNumber: `ط ن ع ${tag.slice(0, 4)}`, color: 'أبيض', seats: 4, status: 'VERIFIED',
    },
    select: { id: true },
  });
  made.vehicles.push(vehicle.id);

  const trip = await prisma.rideTrip.create({
    data: {
      driverProfileId: profile.id, vehicleId: vehicle.id,
      originLabel: 'طنطا', destinationLabel: 'المحلة', departAt: new Date(Date.now() + 7200_000),
      seatsTotal: 4, seatsBooked: 0, seatPrice: '25.00', status: 'PUBLISHED', publishedAt: new Date(Date.now() - 60_000),
    },
    select: { id: true },
  });
  made.trips.push(trip.id);

  const detail = await fetch(`${BASE}/public/catalog/transport/${trip.id}`).then((r) => r.json());
  const record = detail?.data;
  check('the ride page opens', Boolean(record), JSON.stringify(detail).slice(0, 200));
  check('it carries the driver photo', record?.extras?.driverPhoto === 'https://example.invalid/driver.jpg', String(record?.extras?.driverPhoto));
  check('it carries the plate number', typeof record?.extras?.plate === 'string' && record.extras.plate.length > 0, String(record?.extras?.plate));
  check('and the car', String(record?.extras?.vehicle ?? '').includes('تويوتا'), String(record?.extras?.vehicle));
  const raw = JSON.stringify(record ?? {});
  check('no licence document leaks onto the public page', !/licence|license|DRIVING_LICENSE/i.test(raw), raw.slice(0, 160));
} finally {
  await prisma.rideTrip.deleteMany({ where: { id: { in: made.trips } } }).catch(() => {});
  await prisma.vehicle.deleteMany({ where: { id: { in: made.vehicles } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.driverProfile.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nride driver card: ${passed} checks passed; the test rows are removed.`);
}

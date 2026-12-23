/**
 * A driver's cars. Adding a second car must not touch the first, an edit that
 * changes which car it is sends that car back for review, a colour change does
 * not, another driver's car is not reachable, and a plate that is taken is
 * refused. The test cleans every row it writes.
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
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`);
    process.exitCode = 1;
  }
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.30', 'x-csrf-token': 'test-csrf', ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const plate = (tag) => `ت س ${tag}${Math.floor(Math.random() * 900 + 100)}`;
const driverIds = [];

async function makeDriver(label) {
  const user = await prisma.user.create({
    data: {
      email: `vehicles-${label}-${randomUUID()}@example.invalid`,
      phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`,
      passwordHash: 'x',
      fullName: `سواق ${label}`,
      role: 'DRIVER',
    },
    select: { id: true },
  });
  driverIds.push(user.id);
  await prisma.driverProfile.create({ data: { userId: user.id, city: 'Tanta' } });
  return { id: user.id, token: await sessionFor(user.id) };
}

try {
  const driver = await makeDriver('first');
  const other = await makeDriver('second');

  const empty = await call(driver.token, '/provider/vehicles');
  check('a new driver starts with no cars', empty.status === 200 && empty.body?.data?.vehicles?.length === 0, JSON.stringify(empty.body).slice(0, 120));

  const firstPlate = plate('A');
  const added = await call(driver.token, '/provider/vehicles', {
    method: 'POST',
    body: JSON.stringify({ make: 'Toyota', model: 'Hiace', year: 2019, plateNumber: firstPlate, photoUrl: 'https://example.invalid/car.png', color: 'WHITE', seats: 14 }),
  });
  check('a car is added', added.status === 201, JSON.stringify(added.body).slice(0, 160));
  const firstId = added.body?.data?.vehicle?.id;
  check('a new car waits for review', added.body?.data?.vehicle?.status === 'PENDING_REVIEW', added.body?.data?.vehicle?.status);

  const second = await call(driver.token, '/provider/vehicles', {
    method: 'POST',
    body: JSON.stringify({ make: 'Hyundai', model: 'Starex', year: 2021, plateNumber: plate('B'), photoUrl: 'https://example.invalid/car.png', seats: 7 }),
  });
  check('a second car is added', second.status === 201, JSON.stringify(second.body).slice(0, 160));

  const listed = await call(driver.token, '/provider/vehicles');
  check('both cars are listed', listed.body?.data?.vehicles?.length === 2, listed.body?.data?.vehicles?.length);

  const duplicate = await call(driver.token, '/provider/vehicles', {
    method: 'POST',
    body: JSON.stringify({ make: 'Kia', model: 'Carnival', plateNumber: firstPlate, photoUrl: 'https://example.invalid/car.png', seats: 7 }),
  });
  check('a plate already in use is refused', duplicate.status === 409, `${duplicate.status} ${JSON.stringify(duplicate.body).slice(0, 100)}`);

  const recolour = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ color: 'SILVER' }) });
  check('a colour change is saved', recolour.status === 200 && recolour.body?.data?.vehicle?.color === 'SILVER', JSON.stringify(recolour.body).slice(0, 120));
  check('a colour change keeps the car as it was', recolour.body?.data?.vehicle?.status === 'PENDING_REVIEW', recolour.body?.data?.vehicle?.status);

  await prisma.vehicle.update({ where: { id: firstId }, data: { status: 'VERIFIED' } });
  const reidentified = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ plateNumber: plate('C') }) });
  check('a new plate sends the car back for review', reidentified.body?.data?.vehicle?.status === 'PENDING_REVIEW', reidentified.body?.data?.vehicle?.status);
  const audit = await prisma.auditLog.findFirst({ where: { entityId: firstId, action: 'VEHICLE_UPDATED' }, orderBy: { createdAt: 'desc' } });
  check('the change is in the audit log', Boolean(audit), audit ? '' : 'no audit row');

  const foreign = await call(other.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ color: 'BLACK' }) });
  check("another driver cannot touch the car", foreign.status === 404, `${foreign.status} ${JSON.stringify(foreign.body).slice(0, 100)}`);
  const stillSilver = await prisma.vehicle.findUnique({ where: { id: firstId }, select: { color: true } });
  check('and the car is untouched', stillSilver?.color === 'SILVER', stillSilver?.color);

  /* A colour is a code. A typed word would read in one language only. */
  const typedColour = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ color: 'أبيض' }) });
  check('a typed colour is refused', typedColour.status === 422, `${typedColour.status} ${JSON.stringify(typedColour.body).slice(0, 120)}`);
  const madeUpColour = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ color: 'BANANA' }) });
  check('a colour outside the list is refused', madeUpColour.status === 422, madeUpColour.status);
  const cleared = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ color: null }) });
  check('a colour can be cleared', cleared.status === 200 && cleared.body?.data?.vehicle?.color === null, JSON.stringify(cleared.body).slice(0, 120));

  const shortPlate = await call(driver.token, `/provider/vehicles/${firstId}`, { method: 'PATCH', body: JSON.stringify({ plateNumber: 'x' }) });
  check('a plate that is too short is refused', shortPlate.status === 422, shortPlate.status);
} finally {
  for (const id of driverIds) {
    await prisma.vehicle.deleteMany({ where: { driverProfile: { userId: id } } }).catch(() => {});
    await prisma.auditLog.deleteMany({ where: { actorId: id } }).catch(() => {});
    await prisma.driverProfile.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.userSession.deleteMany({ where: { userId: id } }).catch(() => {});
    await prisma.user.delete({ where: { id } }).catch(() => {});
  }
  console.log(`\n${passed} checks passed; the test drivers and their cars are removed.`);
  await prisma.$disconnect();
}

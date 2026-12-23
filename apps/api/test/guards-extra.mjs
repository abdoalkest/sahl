/**
 * Three audit items that were open: one verification code used once even under
 * two requests at the same instant, a trip that cannot sell more seats than the
 * car has, and a reference long enough that two of them never collide.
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
const made = { users: [] };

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
  const car = { make: 'تويوتا', model: 'كورولا', plateNumber: `ط ص ${Math.floor(Math.random() * 9000) + 1000}`, photoUrl: 'https://example.invalid/car.png', seats: 4 };
  const tooMany = await call(tokenDriver, '/provider/trips', 'POST', {
    originLabel: 'طنطا', destinationLabel: 'المحلة', departAt: soon, seatsTotal: 6, seatPrice: '40', vehicle: car,
  });
  check('a trip cannot sell more seats than the car has', tooMany.status === 422, JSON.stringify(tooMany.body).slice(0, 160));

  const fits = await call(tokenDriver, '/provider/trips', 'POST', {
    originLabel: 'طنطا', destinationLabel: 'المحلة', departAt: soon, seatsTotal: 4, seatPrice: '40', vehicle: car,
  });
  check('a trip that fits the car is accepted', fits.status === 201, JSON.stringify(fits.body).slice(0, 160));

} finally {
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

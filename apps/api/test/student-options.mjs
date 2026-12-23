/**
 * The three choices a student makes after signing in are requests, not switches.
 *
 * "I have a car", "I am looking for a flat" and "I saw a good place" each go to
 * the desk, which answers with a reason. Nobody becomes a driver or a landlord by
 * pressing a button.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = (() => { try { return readFileSync(new URL('../.env', import.meta.url), 'utf8'); } catch { return ''; } })();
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
    headers: {
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN,
      'content-type': 'application/json', 'x-forwarded-for': '198.51.100.61', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [] };

try {
  const student = (await prisma.user.create({
    data: { email: `so-st-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'طالب اختيارات', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const admin = (await prisma.user.create({
    data: { email: `so-ad-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'إدارة', role: 'ADMIN', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(student, admin);

  const token = await sessionFor(student);
  const adminToken = await sessionFor(admin);

  const car = await call(token, '/me/options', 'POST', { kind: 'CAR', note: 'عندي عربية وأقدر أوصّل زمايلي كل يوم.' });
  check('a student can say he has a car', car.status === 201, JSON.stringify(car.body).slice(0, 180));
  const carId = car.body?.data?.request?.id;

  const twice = await call(token, '/me/options', 'POST', { kind: 'CAR', note: 'عندي عربية تاني وبنفس التفاصيل.' });
  check('a second identical request is refused while one waits', twice.status === 409, String(twice.status));

  const housing = await call(token, '/me/options', 'POST', { kind: 'HOUSING', note: 'بدوّر على سكن قريب من الجامعة أنا وصاحبي.' });
  check('he can say he is looking for a flat', housing.status === 201, String(housing.status));

  const placeNoName = await call(token, '/me/options', 'POST', { kind: 'PLACE', note: 'شفت مكان حلو وفاضي ومحتاج أقولكم عليه.' });
  check('a suggested place without a name is refused', placeNoName.status === 422, String(placeNoName.status));
  const place = await call(token, '/me/options', 'POST', { kind: 'PLACE', note: 'شفت مكان حلو وفاضي ومحتاج أقولكم عليه.', placeName: 'قهوة النيل', area: 'El Geish' });
  check('with a name it goes through', place.status === 201, String(place.status));

  const mine = await call(token, '/me/options');
  check('he sees his own requests', (mine.body?.data?.requests ?? []).length === 3, String((mine.body?.data?.requests ?? []).length));

  const studentQueue = await call(token, '/admin/options');
  check('a student cannot open the desk queue', studentQueue.status === 403, String(studentQueue.status));

  const queue = await call(adminToken, '/admin/options');
  check('the desk sees them waiting', (queue.body?.data?.requests ?? []).some((row) => row.id === carId), JSON.stringify(queue.body).slice(0, 200));

  const decided = await call(adminToken, `/admin/options/${carId}/decision`, 'POST', { decision: 'APPROVED', reason: 'رخصة سارية وصورة العربية واضحة.' });
  check('the desk approves with a reason', decided.status === 200 && decided.body?.data?.request?.status === 'APPROVED', JSON.stringify(decided.body).slice(0, 160));

  const again = await call(adminToken, `/admin/options/${carId}/decision`, 'POST', { decision: 'REJECTED', reason: 'مكرر.' });
  check('and cannot answer the same request twice', again.status === 409, String(again.status));

  const after = await call(token, '/me/options');
  const row = (after.body?.data?.requests ?? []).find((entry) => entry.id === carId);
  check('the student sees the answer and the reason', row?.status === 'APPROVED' && row?.decisionReason?.includes('رخصة'), JSON.stringify(row));

  /* The approval opens the provider side without taking the student side away:
     a driver who cannot order food is not a driver, he is a locked-out student. */
  const account = await prisma.user.findUnique({ where: { id: student }, select: { role: true } });
  check('the account is still a student after the approval', account?.role === 'STUDENT', String(account?.role));
  const profile = await prisma.driverProfile.findUnique({ where: { userId: student }, select: { id: true } });
  check('and it now holds a driver profile', profile !== null, 'no profile');

  const notifications = await prisma.notification.count({ where: { userId: student } });
  check('and is told about it', notifications > 0, String(notifications));
} finally {
  await prisma.studentOptionRequest.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.notification.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nstudent options: ${passed} checks passed; the test rows are removed.`);
}

/**
 * Every status change is conditional on the state it was read in (audit 7.2):
 * two identical decisions arriving together cannot both win.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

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
async function post(token, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.6', 'x-csrf-token': 'test-csrf' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], restaurants: [], reservations: [], complaints: [] };
const tag = randomUUID().slice(0, 8);

try {
  const ownerId = (await prisma.user.create({
    data: { email: `owner-${tag}@example.invalid`, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب مكان اختبار', role: 'RESTAURANT_OWNER' },
    select: { id: true },
  })).id;
  made.users.push(ownerId);
  const studentId = (await prisma.user.create({
    data: { email: `student-${tag}@example.invalid`, phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب اختبار', role: 'STUDENT' },
    select: { id: true },
  })).id;
  made.users.push(studentId);
  const restaurantId = (await prisma.restaurant.create({
    data: { ownerId, slug: `place-${tag}`, name: `مكان ${tag}`, businessType: 'RESTAURANT', isActive: true, city: 'Tanta', area: 'البحر', addressLine: 'شارع البحر 20', phone: '+20403333335', description: 'مكان اختبار' },
    select: { id: true },
  })).id;
  made.restaurants.push(restaurantId);

  const reservation = await prisma.reservation.create({
    data: { reference: `CR-${tag}`, restaurantId, studentId, partySize: 2, startsAt: new Date(Date.now() + 3 * 3600_000), contactPhone: '+201000000000', status: 'REQUESTED' },
    select: { id: true },
  });
  made.reservations.push(reservation.id);

  const ownerToken = await sessionFor(ownerId);
  const [a, b] = await Promise.all([
    post(ownerToken, `/provider/reservations/${reservation.id}/decision`, { decision: 'ACCEPT' }),
    post(ownerToken, `/provider/reservations/${reservation.id}/decision`, { decision: 'ACCEPT' }),
  ]);
  const codes = [a.status, b.status].sort();
  check('two decisions at once: one wins, one is refused', codes[0] === 200 && codes[1] === 409, codes.join('/'));

  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const complaint = await prisma.complaint.create({
    data: { reference: `CC-${tag}`, reporterId: studentId, targetType: 'OTHER', category: 'OTHER', description: 'اختبار القرار المتزامن', status: 'OPEN' },
    select: { id: true },
  });
  made.complaints.push(complaint.id);
  const adminToken = await sessionFor(admin.id);
  const [c, d] = await Promise.all([
    post(adminToken, `/admin/complaints/${complaint.id}/decision`, { decision: 'RESOLVED', resolution: 'اتحلت' }),
    post(adminToken, `/admin/complaints/${complaint.id}/decision`, { decision: 'REJECTED', resolution: 'مرفوضة' }),
  ]);
  const complaintCodes = [c.status, d.status].sort();
  check(
    'two complaint decisions at once: one wins, one is refused',
    complaintCodes[0] === 200 && complaintCodes[1] === 409,
    `${complaintCodes.join('/')} ${JSON.stringify(c.body?.error?.message ?? d.body?.error?.message ?? '')}`,
  );
} finally {
  await prisma.reservationStatusEvent.deleteMany({ where: { reservationId: { in: made.reservations } } }).catch(() => {});
  await prisma.reservation.deleteMany({ where: { id: { in: made.reservations } } }).catch(() => {});
  await prisma.complaint.deleteMany({ where: { id: { in: made.complaints } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test rows are removed.`);
  await prisma.$disconnect();
}

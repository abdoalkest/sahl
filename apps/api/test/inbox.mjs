/**
 * The contact inbox (audit 9): a message starts NEW, an admin can answer it or
 * close it, the answer is kept, and a non-admin cannot open the inbox.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 180)}`); process.exitCode = 1; }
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.14', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], messages: [], restaurants: [] };
const tag = randomUUID().slice(0, 8);

try {
  const message = await prisma.contactMessage.create({
    data: { fullName: 'سائل اختبار', email: `asker-${tag}@example.invalid`, phone: '+201000000000', topic: 'SUPPORT', message: 'محتاج مساعدة في حسابي من فضلكم' },
    select: { id: true },
  });
  made.messages.push(message.id);

  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const student = (await prisma.user.create({ data: { email: `inbox-${tag}@example.invalid`, phone: `+2013${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT' }, select: { id: true } })).id;
  made.users.push(student);
  const adminToken = await sessionFor(admin.id);
  const studentToken = await sessionFor(student);

  const denied = await call(studentToken, '/admin/contact-messages');
  check('a student cannot open the inbox', denied.status === 403, denied.status);

  const list = await call(adminToken, '/admin/contact-messages');
  const mine = (list.body?.data?.messages ?? []).find((row) => row.id === message.id);
  check('a new message reads as new', mine?.status === 'NEW', mine?.status);

  const answered = await call(adminToken, `/admin/contact-messages/${message.id}/status`, 'POST', { status: 'REPLIED', reply: 'تم إصلاح الحساب، جرّب تدخل تاني.' });
  check('an answer goes through', answered.status === 200 && answered.body?.data?.message?.status === 'REPLIED', JSON.stringify(answered.body).slice(0, 140));

  const emptyAnswer = await call(adminToken, `/admin/contact-messages/${message.id}/status`, 'POST', { status: 'REPLIED' });
  check('an answer without words is refused', emptyAnswer.status === 422, emptyAnswer.status);

  const after = await call(adminToken, '/admin/contact-messages');
  const row = (after.body?.data?.messages ?? []).find((item) => item.id === message.id);
  check('the answer is kept on the message', row?.reply === 'تم إصلاح الحساب، جرّب تدخل تاني.' && Boolean(row?.handledAt), JSON.stringify(row).slice(0, 160));

  const closed = await call(adminToken, `/admin/contact-messages/${message.id}/status`, 'POST', { status: 'CLOSED' });
  check('a message can be closed', closed.status === 200 && closed.body?.data?.message?.status === 'CLOSED', closed.status);

  const filtered = await call(adminToken, '/admin/contact-messages?status=CLOSED');
  check('the list filters by status', (filtered.body?.data?.messages ?? []).some((item) => item.id === message.id), filtered.status);

  /* A message about a place belongs to that place's owner; a general message
     belongs to the admin alone. */
  const ownerA = (await prisma.user.create({ data: { email: `ownera-${tag}@example.invalid`, phone: `+2013${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب أ', role: 'RESTAURANT_OWNER' }, select: { id: true } })).id;
  const ownerB = (await prisma.user.create({ data: { email: `ownerb-${tag}@example.invalid`, phone: `+2013${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'صاحب ب', role: 'RESTAURANT_OWNER' }, select: { id: true } })).id;
  made.users.push(ownerA, ownerB);
  const placeA = (await prisma.restaurant.create({ data: { ownerId: ownerA, name: `مكان أ ${tag}`, slug: `place-a-${tag}`, businessType: 'CAFE', addressLine: 'شارع الجيش', area: 'CENTER', phone: '+20400000000' }, select: { id: true } })).id;
  const placeB = (await prisma.restaurant.create({ data: { ownerId: ownerB, name: `مكان ب ${tag}`, slug: `place-b-${tag}`, businessType: 'RESTAURANT', addressLine: 'شارع البحر', area: 'CENTER', phone: '+20400000001' }, select: { id: true } })).id;
  made.restaurants.push(placeA, placeB);

  const aboutA = await fetch(`${BASE}/public/contact`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${141 + Math.floor(Math.random() * 50)}` }, body: JSON.stringify({ fullName: 'طالب سائل', email: `about-${tag}@example.invalid`, topic: 'SUPPORT', message: 'الطلب وصل بارد من فضلكم راجعوه', restaurantId: placeA }) });
  check('a message from a place page is accepted', aboutA.status === 201 || aboutA.status === 200, aboutA.status);
  const general = await fetch(`${BASE}/public/contact`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${191 + Math.floor(Math.random() * 50)}` }, body: JSON.stringify({ fullName: 'طالب سائل', email: `general-${tag}@example.invalid`, topic: 'GENERAL', message: 'سؤال عام عن المنصة من غير مكان' }) });
  check('a general message is accepted', general.status === 201 || general.status === 200, general.status);

  const stored = await prisma.contactMessage.findMany({ where: { email: { in: [`about-${tag}@example.invalid`, `general-${tag}@example.invalid`] } }, select: { id: true, email: true, restaurantId: true } });
  made.messages.push(...stored.map((row) => row.id));
  check('the place is kept on the message', stored.find((row) => row.email.startsWith('about-'))?.restaurantId === placeA, JSON.stringify(stored));
  check('a general message carries no place', stored.find((row) => row.email.startsWith('general-'))?.restaurantId === null, JSON.stringify(stored));

  const tokenA = await sessionFor(ownerA);
  const tokenB = await sessionFor(ownerB);
  const mineA = await call(tokenA, '/provider/contact-messages');
  const idsA = (mineA.body?.data?.messages ?? []).map((row) => row.email);
  check('a place owner sees what was written about the place', idsA.includes(`about-${tag}@example.invalid`), JSON.stringify(idsA));
  check('a place owner does not see a general message', !idsA.includes(`general-${tag}@example.invalid`), JSON.stringify(idsA));
  const mineB = await call(tokenB, '/provider/contact-messages');
  const idsB = (mineB.body?.data?.messages ?? []).map((row) => row.email);
  check('another owner sees none of it', !idsB.includes(`about-${tag}@example.invalid`), JSON.stringify(idsB));
  const ownerAdmin = await call(tokenA, '/admin/contact-messages');
  check('a place owner cannot open the admin inbox', ownerAdmin.status === 403, ownerAdmin.status);
  const adminAll = await call(adminToken, '/admin/contact-messages');
  const allEmails = (adminAll.body?.data?.messages ?? []).map((row) => row.email);
  check('the admin sees every message', allEmails.includes(`about-${tag}@example.invalid`) && allEmails.includes(`general-${tag}@example.invalid`), JSON.stringify(allEmails).slice(0, 120));
} finally {
  await prisma.$executeRawUnsafe('DELETE FROM contact_message_events WHERE message_id = ANY($1)', made.messages).catch(() => {});
  await prisma.contactMessage.deleteMany({ where: { id: { in: made.messages } } }).catch(() => {});
  await prisma.contactMessage.deleteMany({ where: { email: { contains: tag } } }).catch(() => {});
  await prisma.restaurant.deleteMany({ where: { id: { in: made.restaurants } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test message is removed.`);
  await prisma.$disconnect();
}

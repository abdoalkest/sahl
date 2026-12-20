/**
 * The contact inbox (audit 9): a message starts NEW, an admin can answer it or
 * close it, the answer is kept, and a non-admin cannot open the inbox.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const env = readFileSync(new URL('../.env', import.meta.url), 'utf8');
const url = /^DATABASE_URL=(.*)$/m.exec(env)?.[1]?.trim().replace(/^"|"$/g, '');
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
    headers: { cookie: `sahl_session=${token}`, origin: ORIGIN, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [], messages: [] };
const tag = randomUUID().slice(0, 8);

try {
  const message = await prisma.contactMessage.create({
    data: { fullName: 'سائل اختبار', email: `asker-${tag}@example.invalid`, phone: '+201000000000', topic: 'SUPPORT', message: 'محتاج مساعدة في حسابي من فضلكم' },
    select: { id: true },
  });
  made.messages.push(message.id);

  const admin = await prisma.user.findFirstOrThrow({ where: { email: 'abdoalkest1@gmail.com' }, select: { id: true } });
  const student = (await prisma.user.create({ data: { email: `inbox-${tag}@example.invalid`, phone: `+2013${Math.floor(Math.random() * 100000000)}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT' }, select: { id: true } })).id;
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
} finally {
  await prisma.$executeRawUnsafe('DELETE FROM contact_message_events WHERE message_id = ANY($1)', made.messages).catch(() => {});
  await prisma.contactMessage.deleteMany({ where: { id: { in: made.messages } } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test message is removed.`);
  await prisma.$disconnect();
}

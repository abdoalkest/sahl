/**
 * The assistant hands a conversation to a person, in the same thread.
 *
 * It answers from the catalogue and never invents a listing, so it sometimes has
 * nothing to say. Before this there was no way for the student to reach anybody:
 * the conversation just ended. Now the thread is marked for the desk, the desk
 * answers inside it, and the student keeps writing where they were.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 220)}`); process.exitCode = 1; }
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
      'content-type': 'application/json', 'x-forwarded-for': '198.51.100.95', 'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], conversations: [] };

try {
  const student = (await prisma.user.create({
    data: { email: `ai-st-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'طالب دعم', role: 'STUDENT', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  const admin = (await prisma.user.create({
    data: { email: `ai-ad-${tag}@example.invalid`, phone: `+2015${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`, passwordHash: 'x', fullName: 'موظف دعم', role: 'ADMIN', status: 'ACTIVE', phoneVerifiedAt: new Date(), emailVerifiedAt: new Date() },
    select: { id: true },
  })).id;
  made.users.push(student, admin);

  const studentToken = await sessionFor(student);
  const adminToken = await sessionFor(admin);

  const asked = await call(studentToken, '/ai/ask', 'POST', { message: 'عايز أعرف حاجة مش موجودة', locale: 'ar' });
  check('the assistant answers', asked.status === 200, JSON.stringify(asked.body).slice(0, 160));
  const conversationId = asked.body?.data?.conversationId;
  check('and the answer carries its conversation', typeof conversationId === 'string', String(conversationId));
  made.conversations.push(conversationId);

  const escalated = await call(studentToken, '/ai/escalate', 'POST', { conversationId, reason: 'محتاج أكلم حد' });
  check('the student can ask for a person', escalated.status === 200, JSON.stringify(escalated.body).slice(0, 160));
  const stored = await prisma.aiConversation.findUnique({ where: { id: conversationId }, select: { needsHuman: true } }).catch(() => null);
  check('the conversation is marked for the desk', stored?.needsHuman === true, JSON.stringify(stored));

  const studentQueue = await call(studentToken, '/admin/ai/escalations');
  check('a student cannot open the desk queue', studentQueue.status === 403, String(studentQueue.status));

  const queue = await call(adminToken, '/admin/ai/escalations');
  check('the desk sees it waiting', queue.status === 200 && (queue.body?.data?.conversations ?? []).some((row) => row.id === conversationId), JSON.stringify(queue.body).slice(0, 200));

  const replied = await call(adminToken, `/admin/ai/escalations/${conversationId}/reply`, 'POST', { body: 'أنا معاك، قول لي المشكلة.', close: false });
  check('the desk answers in the same thread', replied.status === 200, JSON.stringify(replied.body).slice(0, 160));

  const history = await call(studentToken, '/ai/history');
  const thread = (history.body?.data?.conversations ?? []).find((row) => row.id === conversationId);
  check('the student reads the answer where they were', Boolean(thread?.messages?.some((m) => m.content.includes('أنا معاك'))), JSON.stringify(thread?.messages?.map((m) => m.role)));

  const closed = await call(adminToken, `/admin/ai/escalations/${conversationId}/reply`, 'POST', { body: 'اتظبط كده؟', close: true });
  check('the desk can close it', closed.status === 200, String(closed.status));
  const after = await prisma.aiConversation.findUnique({ where: { id: conversationId }, select: { needsHuman: true, handledBy: true } });
  check('and it leaves the queue', after?.needsHuman === false && after?.handledBy === admin, JSON.stringify(after));
} finally {
  await prisma.aiMessage.deleteMany({ where: { conversationId: { in: made.conversations.filter(Boolean) } } }).catch(() => {});
  await prisma.aiUsageLog.deleteMany({ where: { conversationId: { in: made.conversations.filter(Boolean) } } }).catch(() => {});
  await prisma.aiConversation.deleteMany({ where: { id: { in: made.conversations.filter(Boolean) } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\nai escalation: ${passed} checks passed; the test rows are removed.`);
}

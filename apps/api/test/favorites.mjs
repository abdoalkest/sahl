/**
 * The saved list (audit 9): saving is idempotent, removing works, an id that
 * does not exist is refused, and one student never sees another's list.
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
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 160)}`); process.exitCode = 1; }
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
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.7', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const made = { users: [] };
const tag = randomUUID().slice(0, 8);

try {
  const studentA = (await prisma.user.create({ data: { email: `fav-a-${tag}@example.invalid`, phone: `+2011${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب أ', role: 'STUDENT' }, select: { id: true } })).id;
  const studentB = (await prisma.user.create({ data: { email: `fav-b-${tag}@example.invalid`, phone: `+2012${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب ب', role: 'STUDENT' }, select: { id: true } })).id;
  made.users.push(studentA, studentB);
  const offer = await prisma.offer.findFirstOrThrow({ where: { status: 'APPROVED' }, select: { id: true, title: true } });

  const tokenA = await sessionFor(studentA);
  const tokenB = await sessionFor(studentB);

  const saved = await call(tokenA, '/me/favorites', 'POST', { targetType: 'OFFER', targetId: offer.id });
  check('a student saves an offer', saved.status === 200, JSON.stringify(saved.body).slice(0, 120));

  const twice = await call(tokenA, '/me/favorites', 'POST', { targetType: 'OFFER', targetId: offer.id });
  const rows = await prisma.favorite.count({ where: { userId: studentA } });
  check('saving twice leaves one row', twice.status === 200 && rows === 1, rows);

  const list = await call(tokenA, '/me/favorites');
  const item = list.body?.data?.favorites?.[0];
  check('the list reads back the live record', item?.title === offer.title && item?.available === true, JSON.stringify(item).slice(0, 140));

  const ghost = await call(tokenA, '/me/favorites', 'POST', { targetType: 'OFFER', targetId: 'nothing-here' });
  check('saving something that does not exist is refused', ghost.status === 404, ghost.status);

  const other = await call(tokenB, '/me/favorites');
  check("another student's list is empty", (other.body?.data?.favorites ?? []).length === 0, JSON.stringify(other.body).slice(0, 120));

  const removed = await call(tokenA, `/me/favorites/OFFER/${offer.id}`, 'DELETE');
  const after = await prisma.favorite.count({ where: { userId: studentA } });
  check('removing takes it off the list', removed.status === 200 && after === 0, `${removed.status} left=${after}`);
} finally {
  await prisma.favorite.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test students are removed.`);
  await prisma.$disconnect();
}

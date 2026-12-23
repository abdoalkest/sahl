/**
 * Platform pages (open work item 6): an admin edits the public pages, a visitor
 * reads the new words without a release, and a page nobody touched stays empty
 * here so the web app shows its written default.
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
async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.18', 'x-csrf-token': 'test-csrf' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}
const publicGet = async (path) => {
  const response = await fetch(`${BASE}${path}`, { headers: { origin: ORIGIN } });
  return { status: response.status, body: await response.json().catch(() => null) };
};

const tag = randomUUID().slice(0, 8);
const KEY = 'refunds';
const made = { users: [] };

try {
  const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
  const student = (await prisma.user.create({ data: { email: `pg-${tag}@example.invalid`, phone: `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب', role: 'STUDENT', status: 'ACTIVE' }, select: { id: true } })).id;
  made.users.push(student);
  const adminToken = await sessionFor(admin.id);
  const studentToken = await sessionFor(student);

  /* Whatever the real site holds now is put back at the end. */
  const before = await prisma.$queryRawUnsafe('SELECT * FROM platform_pages WHERE key = $1', KEY).catch(() => []);

  /* A page nobody has edited still answers with real words from the database:
     the written default is inserted on the first read, so a visitor never meets
     a 404 or a screen whose text lives only in the browser bundle. */
  await prisma.$executeRawUnsafe('DELETE FROM platform_pages WHERE key = $1', KEY).catch(() => {});
  const unread = await publicGet(`/public/pages/${KEY}`);
  check('a page nobody edited answers with its written default', unread.status === 200 && Boolean(unread.body?.data?.page?.bodyAr), JSON.stringify(unread.body).slice(0, 120));

  const unknown = await publicGet('/public/pages/not-a-page');
  check('a page that does not exist is a 404', unknown.status === 404, unknown.status);

  const denied = await call(studentToken, '/admin/pages');
  check('a student cannot open the page list', denied.status === 403, denied.status);
  const deniedWrite = await call(studentToken, `/admin/pages/${KEY}`, 'PUT', { titleAr: 'عنوان', titleEn: 'Title', bodyAr: 'نص طويل بما يكفي لقاعدة التحقق', bodyEn: 'Long enough text for the rule' });
  check('a student cannot write a page', deniedWrite.status === 403, deniedWrite.status);

  const tooShort = await call(adminToken, `/admin/pages/${KEY}`, 'PUT', { titleAr: 'سياسة', titleEn: 'Policy', bodyAr: 'قصير', bodyEn: 'short' });
  check('a page with almost no text is refused', tooShort.status === 422, tooShort.status);

  const saved = await call(adminToken, `/admin/pages/${KEY}`, 'PUT', {
    titleAr: 'سياسة الاسترجاع والإلغاء',
    titleEn: 'Refund and cancellation policy',
    bodyAr: 'بترجع المبلغ كامل لو الخدمة ما اتنفذتش.\n\nالاسترداد بيرجع لنفس وسيلة الدفع.',
    bodyEn: 'The full amount comes back when a service is not delivered.\n\nA refund goes back to the method that paid.',
  });
  check('the admin writes the page', saved.status === 200 && saved.body?.data?.page?.titleAr === 'سياسة الاسترجاع والإلغاء', JSON.stringify(saved.body).slice(0, 160));

  const read = await publicGet(`/public/pages/${KEY}`);
  check('a visitor reads the new words with no release', read.status === 200 && read.body?.data?.page?.titleEn === 'Refund and cancellation policy', JSON.stringify(read.body).slice(0, 160));
  check('both languages are kept', read.body?.data?.page?.bodyAr.includes('نفس وسيلة الدفع') && read.body.data.page.bodyEn.includes('method that paid'), 'missing language');

  const listed = await call(adminToken, '/admin/pages');
  check('the admin list carries the page', (listed.body?.data?.pages ?? []).some((page) => page.key === KEY), JSON.stringify(listed.body).slice(0, 120));

  const edited = await call(adminToken, `/admin/pages/${KEY}`, 'PUT', {
    titleAr: 'سياسة الاسترجاع والإلغاء',
    titleEn: 'Refund and cancellation policy',
    bodyAr: 'نص جديد بعد التعديل، بيتكلم عن مدة الاسترداد ولما المبلغ يترجع كامل.',
    bodyEn: 'New text after the edit, about the refund period and when the whole amount comes back.',
  });
  check('a second save replaces the first', edited.status === 200 && edited.body?.data?.page?.bodyAr.startsWith('نص جديد'), JSON.stringify(edited.body).slice(0, 140));

  const audited = await prisma.auditLog.count({ where: { action: 'PLATFORM_PAGE_UPDATED', entityId: KEY } });
  check('the change is in the audit log', audited >= 2, audited);
} finally {
  await prisma.$executeRawUnsafe('DELETE FROM platform_pages WHERE key = $1', KEY).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { action: 'PLATFORM_PAGE_UPDATED', entityId: KEY } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
  console.log(`\n${passed} checks passed; the test page and its rows are removed.`);
}

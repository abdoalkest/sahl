/**
 * The admin's student preview, over HTTP: a real session that answers as a
 * student, refuses the admin desks, and hands the admin session back.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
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
  else { console.log(`  FAIL ${name} ${extra}`); process.exitCode = 1; }
};

const admin = await prisma.user.findUniqueOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
const token = randomBytes(32).toString('base64url');
const session = await prisma.userSession.create({
  data: { userId: admin.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  select: { id: true },
});

const jar = new Map([['sahl_session', token], ['sahl_csrf', 'test-csrf']]);
const cookie = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
/* A browser reads the CSRF cookie and copies it into the header, so the test
   does the same: the preview hands back a token of its own and every write
   during the preview has to carry it. */
const csrf = () => jar.get('sahl_csrf') ?? 'test-csrf';
async function call(path, init = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { cookie: cookie(), origin: ORIGIN, 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.19', 'x-csrf-token': csrf(), ...(init.headers ?? {}) },
  });
  for (const raw of response.headers.getSetCookie?.() ?? []) {
    const [pair] = raw.split(';');
    const index = pair.indexOf('=');
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!value) jar.delete(name); else jar.set(name, value);
  }
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

try {
  const before = await call('/auth/me');
  check('the admin starts as an admin', before.body?.data?.user?.role === 'ADMIN' && !before.body?.data?.preview);

  const start = await call('/admin/preview/start', { method: 'POST' });
  check('the preview starts', start.status === 200 && jar.get('sahl_session') !== token);
  check('the admin session is parked for the way back', Boolean(jar.get('sahl_preview_return')));

  const during = await call('/auth/me');
  check('the same account now answers as a student', during.body?.data?.user?.role === 'STUDENT');
  check('the client is told it is in a preview', during.body?.data?.preview === 'STUDENT');

  const desk = await call('/admin/cafe-fee');
  check('the admin desk is shut during the preview', desk.status === 403 || desk.status === 401, String(desk.status));
  const deskWrite = await call('/admin/cafe-fee', { method: 'PATCH', body: JSON.stringify({ fee: '9.99' }) });
  check('no admin write gets through', deskWrite.status === 403 || deskWrite.status === 401, String(deskWrite.status));

  const studentPage = await call('/student/cafe-codes');
  check('the student routes answer normally', studentPage.status === 200);

  const end = await call('/admin/preview/end', { method: 'POST' });
  check('the preview ends', end.status === 200, JSON.stringify(end.body).slice(0,160));
  check('the admin session is handed back', jar.get('sahl_session') === token);
  check('the parked cookie is cleared', !jar.get('sahl_preview_return'));

  const after = await call('/auth/me');
  check('the account answers as an admin again', after.body?.data?.user?.role === 'ADMIN' && !after.body?.data?.preview);

  const previewSession = await prisma.userSession.findUnique({ where: { id: session.id } });
  check('the original admin session was never touched', previewSession?.revokedAt === null);

  const retired = await prisma.userSession.findFirst({ where: { userId: admin.id, previewRole: 'STUDENT', revokedAt: { not: null } }, orderBy: { createdAt: 'desc' } });
  check('the preview session was retired on the way out', Boolean(retired));

  const audit = await prisma.auditLog.findMany({ where: { action: { in: ['PREVIEW_STARTED', 'PREVIEW_ENDED'] }, actorId: admin.id }, orderBy: { createdAt: 'desc' }, take: 2 });
  check('both ends of the preview are in the audit log', audit.length === 2);

  /* An owner preview looks and does not write: a write there would be a real
     listing published in the admin's own name (owner's limit, 21 Dec 2026). */
  const ownerStart = await call('/admin/preview/start', { method: 'POST', body: JSON.stringify({ role: 'PROPERTY_OWNER' }) });
  check('the admin can preview as an owner', ownerStart.status === 200 && ownerStart.body?.data?.role === 'PROPERTY_OWNER', JSON.stringify(ownerStart.body).slice(0, 160));
  check('and is told the preview is read only', ownerStart.body?.data?.readOnly === true);
  const ownerMe = await call('/auth/me');
  check('the account answers as an owner', ownerMe.body?.data?.user?.role === 'PROPERTY_OWNER', JSON.stringify(ownerMe.body).slice(0, 140));
  const ownerWrite = await call('/me/profile', { method: 'PATCH', body: JSON.stringify({ fullName: 'اسم من المعاينة' }) });
  check('a write in an owner preview is refused', ownerWrite.status === 403, `${ownerWrite.status} ${JSON.stringify(ownerWrite.body).slice(0, 120)}`);
  const ownerRead = await call('/auth/me');
  check('reading still works in the preview', ownerRead.status === 200);
  const ownerEnd = await call('/admin/preview/end', { method: 'POST' });
  check('a read-only preview can still be left', ownerEnd.status === 200, JSON.stringify(ownerEnd.body).slice(0, 140));

  const badRole = await call('/admin/preview/start', { method: 'POST', body: JSON.stringify({ role: 'WIZARD' }) });
  check('an unknown role is refused', badRole.status === 422, String(badRole.status));
} finally {
  await prisma.auditLog.deleteMany({ where: { actorId: admin.id, action: { in: ['PREVIEW_STARTED', 'PREVIEW_ENDED'] } } });
  await prisma.userSession.deleteMany({ where: { userId: admin.id, OR: [{ id: session.id }, { previewRole: { not: null }, createdAt: { gte: new Date(Date.now() - 600_000) } }] } });
  console.log(`\n${passed} checks passed; the preview rows are removed.`);
  await prisma.$disconnect();
}

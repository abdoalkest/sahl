/**
 * One audit trail for admin decisions (review, 20 Dec 2026 — ADMIN-01/02).
 *
 * A verification decision used to leave only a role-specific event — a car
 * verified, a shop activated — so an approval for a landlord left nothing
 * behind at all, and nothing recorded the decision, the reason or the request.
 * A platform page edit already wrote its own event; both are checked here, so
 * the shape cannot drift apart again.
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
  if (ok) { passed += 1; console.log(`  ok   ${name}`); }
  else { console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`); process.exitCode = 1; }
};

const phone = () => `+2010${String(Math.floor(Math.random() * 100000000)).padStart(8, '0')}`;

async function sessionFor(userId, csrf = 'test-csrf') {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600_000),
      ipAddress: '127.0.0.1',
      csrfToken: csrf,
    },
  });
  return token;
}

async function call(token, path, method = 'GET', body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      cookie: `sahl_session=${token}; sahl_csrf=test-csrf`,
      origin: ORIGIN,
      'content-type': 'application/json',
      'x-forwarded-for': '198.51.100.88',
      'x-csrf-token': 'test-csrf',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const tag = randomUUID().slice(0, 8);
const made = { users: [], requests: [] };

async function person(role, extra = {}) {
  const user = await prisma.user.create({
    data: {
      email: `audit-${role.toLowerCase()}-${tag}-${made.users.length}@example.invalid`,
      phone: phone(),
      passwordHash: 'x',
      fullName: 'فحص التدقيق',
      role,
      status: 'ACTIVE',
      phoneVerifiedAt: new Date(),
      emailVerifiedAt: new Date(),
      ...extra,
    },
    select: { id: true },
  });
  made.users.push(user.id);
  return user.id;
}

try {
  const admin = await person('ADMIN');
  const adminToken = await sessionFor(admin);

  /* ------------------------------------- a decision leaves one event, for any role */
  for (const [role, decision, reason] of [
    ['PROPERTY_OWNER', 'APPROVE', null],
    ['DRIVER', 'REJECT', 'The licence photo is unreadable.'],
    ['RESTAURANT_OWNER', 'REQUEST_DOCUMENTS', 'The tax card is missing.'],
  ]) {
    const applicant = await person(role);
    const request = await prisma.verificationRequest.create({
      data: { userId: applicant, role, status: 'PENDING_REVIEW', submittedAt: new Date() },
      select: { id: true },
    });
    made.requests.push(request.id);

    /* The API takes `reason` as an optional string, not as null: omit it. */
    const decided = await call(
      adminToken,
      `/admin/verifications/${request.id}/decision`,
      'POST',
      reason ? { decision, reason } : { decision },
    );
    check(`${role}: the decision is accepted`, decided.status === 200, `${decided.status} ${JSON.stringify(decided.body).slice(0, 120)}`);

    const event = await prisma.auditLog.findFirst({
      where: { action: 'VERIFICATION_DECIDED', entityId: request.id },
      orderBy: { createdAt: 'desc' },
    });
    check(`${role}: one VERIFICATION_DECIDED event is written`, !!event, 'missing');
    const after = event?.after ?? {};
    check(`${role}: the event names the decision`, after.decision === decision, JSON.stringify(after));
    check(`${role}: the event names the role`, after.role === role, JSON.stringify(after));
    check(`${role}: the event carries the reason when there is one`, (after.reason ?? null) === reason, JSON.stringify(after.reason));
    check(`${role}: the actor is the admin who decided`, event?.actorId === admin, String(event?.actorId));
    check(`${role}: the event keeps the previous status`, event?.before?.status === 'PENDING_REVIEW', JSON.stringify(event?.before));
  }

  /* ------------------------------------------ a platform page edit is audited too */
  {
    /* A scratch page, never the public «about»: this test used to save its own
       body over the page visitors read. */
    const key = 'audit-scratch-page';
    const before = await call(adminToken, `/admin/pages`);
    check('the admin can read the platform pages', before.status === 200, String(before.status));
    const original = (before.body?.data?.pages ?? []).find((page) => page.key === key) ?? null;

    const saved = await call(adminToken, `/admin/pages/${key}`, 'PUT', {
      titleAr: original?.titleAr ?? 'عن سهل',
      titleEn: original?.titleEn ?? 'About SAHL',
      bodyAr: (`${original?.bodyAr ?? ''}`.trim() || 'نص تجريبي للتدقيق في صفحات المنصة').slice(0, 8000),
      bodyEn: (`${original?.bodyEn ?? ''}`.trim() || 'An audit test body for the platform pages').slice(0, 8000),
    });
    check('the page saves', saved.status === 200, `${saved.status} ${JSON.stringify(saved.body).slice(0, 120)}`);

    const event = await prisma.auditLog.findFirst({
      where: { action: 'PLATFORM_PAGE_UPDATED', entityId: key },
      orderBy: { createdAt: 'desc' },
    });
    check('a page edit writes PLATFORM_PAGE_UPDATED', !!event, 'missing');
    check('the page event names the admin', event?.actorId === admin, String(event?.actorId));
    check('the page event carries the new title', Boolean(event?.after?.titleAr), JSON.stringify(event?.after));
  }
} finally {
  await prisma.platformPage.deleteMany({ where: { key: 'audit-scratch-page' } }).catch(() => {});
  await prisma.auditLog.deleteMany({ where: { actorId: { in: made.users } } }).catch(() => {});
  await prisma.verificationRequest.deleteMany({ where: { id: { in: made.requests } } }).catch(() => {});
  await prisma.userSession.deleteMany({ where: { userId: { in: made.users } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { id: { in: made.users } } }).catch(() => {});
  await prisma.$disconnect();
}

console.log(`\n${passed} checks passed`);

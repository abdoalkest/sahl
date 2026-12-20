/**
 * The finance report. It must be the admin's alone, it must agree with the rows
 * in the database for the same window, and the CSV must be the same numbers in
 * a file. A window with no data in it reports zeros rather than the last figure
 * it happened to see.
 */
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { ADMIN_EMAIL } from './admin-email.mjs';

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
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    console.log(`  FAIL ${name} ${String(extra).slice(0, 200)}`);
    process.exitCode = 1;
  }
};

async function sessionFor(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.userSession.create({
    data: { userId, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3600_000), ipAddress: '127.0.0.1' },
  });
  return token;
}

const call = (token, path) =>
  fetch(`${BASE}${path}`, { headers: { cookie: `sahl_session=${token}; sahl_csrf=test-csrf`, origin: ORIGIN, 'x-forwarded-for': '198.51.100.8', 'x-csrf-token': 'test-csrf' } });

const admin = await prisma.user.findFirstOrThrow({ where: { email: ADMIN_EMAIL }, select: { id: true } });
const adminToken = await sessionFor(admin.id);
let studentId = null;

try {
  const student = await prisma.user.create({
    data: { email: `finance-${Date.now()}@example.invalid`, phone: `+2016${String(Math.floor(Math.random() * 100000000)).padStart(8, "0")}`, passwordHash: 'x', fullName: 'طالب تقرير', role: 'STUDENT' },
    select: { id: true },
  });
  studentId = student.id;
  const studentToken = await sessionFor(student.id);

  const forbidden = await call(studentToken, '/admin/reports/finance');
  check('a student cannot read the finance report', forbidden.status === 403, forbidden.status);

  const from = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const to = new Date().toISOString().slice(0, 10);
  const response = await call(adminToken, `/admin/reports/finance?from=${from}&to=${to}`);
  const body = await response.json();
  check('the admin gets a report', response.status === 200 && Boolean(body?.data?.report), response.status);

  const report = body?.data?.report;
  const expected = await prisma.order.aggregate({
    where: { createdAt: { gte: new Date(`${from}T00:00:00.000Z`), lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) }, status: { notIn: ['CANCELLED'] } },
    _sum: { total: true },
    _count: { _all: true },
  });
  check('the order count matches the rows', report?.orders?.counted === expected._count._all, `${report?.orders?.counted} vs ${expected._count._all}`);
  check(
    'the order value matches the rows',
    Number(report?.orders?.value) === Number(expected._sum.total ?? 0),
    `${report?.orders?.value} vs ${expected._sum.total}`,
  );

  const fees = await prisma.cafeCode.aggregate({
    where: { status: 'REDEEMED', redeemedAt: { gte: new Date(`${from}T00:00:00.000Z`), lt: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000) } },
    _sum: { feeAmount: true },
    _count: { _all: true },
  });
  check('the platform revenue is the fees of the redeemed codes', Number(report?.platform?.feesOwed) === Number(fees._sum.feeAmount ?? 0), `${report?.platform?.feesOwed} vs ${fees._sum.feeAmount}`);

  const empty = await (await call(adminToken, '/admin/reports/finance?from=2001-01-01&to=2001-01-31')).json();
  check('a window with no data reports zeros', empty?.data?.report?.orders?.counted === 0 && empty?.data?.report?.orders?.value === '0.00', JSON.stringify(empty?.data?.report?.orders).slice(0, 120));

  const bad = await call(adminToken, '/admin/reports/finance?from=2026-05-01&to=2026-01-01');
  check('a backwards period is refused', bad.status === 422, bad.status);

  const csvResponse = await call(adminToken, `/admin/reports/finance?from=${from}&to=${to}&format=csv`);
  const csv = await csvResponse.text();
  check('the csv is offered as a file', csvResponse.headers.get('content-type')?.startsWith('text/csv') === true, csvResponse.headers.get('content-type'));
  check('the csv is an attachment with a dated name', /attachment; filename="sahl-finance-\d{4}-\d{2}-\d{2}/.test(csvResponse.headers.get('content-disposition') ?? ''), csvResponse.headers.get('content-disposition'));
  check('the csv carries the same counted orders', csv.includes(`"orders","all counted","${report?.orders?.counted}"`), csv.split('\n')[1]);
  check('the csv carries the platform revenue', csv.includes(`"platform","redeemed codes (fee owed, estimated)","${report?.platform?.redeemedCodes}","${report?.platform?.feesOwed}"`), csv.split('\n').slice(-2).join(' | '));
} finally {
  if (studentId) {
    await prisma.userSession.deleteMany({ where: { userId: studentId } }).catch(() => {});
    await prisma.user.delete({ where: { id: studentId } }).catch(() => {});
  }
  await prisma.userSession.deleteMany({ where: { userId: admin.id } }).catch(() => {});
  console.log(`\n${passed} checks passed; the test account is removed.`);
  await prisma.$disconnect();
}

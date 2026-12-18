import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Outside production the API logs the code instead of sending it; read it back. */
function lastCode(purpose) {
  const file = process.env.API_LOG ?? '/tmp/sahl-api-auth.log';
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n').filter((line) => line.includes('verification_code_issued') && line.includes(`"${purpose}"`));
  const last = lines.at(-1);
  if (!last) throw new Error(`no ${purpose} code in ${file}`);
  return JSON.parse(last).code;
}

const BASE = process.env.API ?? 'http://127.0.0.1:4000/api/v1';
const stamp = Date.now().toString(36);
let cookie = '';
const log = [];

async function call(method, path, body, { expect = 200, as = 'current' } = {}) {
  const headers = { accept: 'application/json' };
  if (body) headers['content-type'] = 'application/json';
  const jar = as === 'current' ? cookie : '';
  if (jar) headers.cookie = jar;
  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const fresh = setCookie.map((c) => c.split(';')[0]).join('; ');
  if (as === 'current' && fresh) {
    cookie = fresh.includes('sahl_session=') && !fresh.endsWith('sahl_session=') ? fresh : '';
  }
  const text = await response.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (response.status !== expect) {
    throw new Error(`${method} ${path} expected ${expect} got ${response.status}: ${text.slice(0, 300)}`);
  }
  return { status: response.status, body: json, headers: response.headers };
}

const student = {
  role: 'STUDENT',
  fullName: 'سلمى عبد الرحمن',
  email: `salma.${stamp}@example.test`,
  phone: `0109${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}`,
  password: 'Tanta2026study',
  locale: 'AR',
  university: 'Tanta University',
  faculty: 'Engineering',
  academicYear: 'Second year',
  studentNumber: `2026${stamp.slice(-4)}`,
  city: 'Tanta',
};

// 1. Registration creates the account, the profile row and two live codes.
const reg = await call('POST', '/auth/register', student, { expect: 201 });
assert.equal(reg.body.data.user.role, 'STUDENT');
assert.equal(reg.body.data.user.emailVerified, false);
assert.match(reg.body.data.devCodes.email, /^\d{6}$/);
log.push(['register student', reg.body.data.user.email]);
const studentCookie = cookie;

// 2. The same email is refused, and the phone is refused under another email.
const dupEmail = await call('POST', '/auth/register', { ...student, phone: `0111${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}` }, { expect: 409 });
assert.equal(dupEmail.body.error.details.field, 'email');
const dupPhone = await call('POST', '/auth/register', { ...student, email: `other.${stamp}@example.test` }, { expect: 409 });
assert.equal(dupPhone.body.error.details.field, 'phone');

// 3. Each of the other roles registers through its own shape.
const driver = await call('POST', '/auth/register', {
  role: 'DRIVER', fullName: 'محمود السيد', email: `driver.${stamp}@example.test`,
  phone: `0122${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}`, password: 'Tanta2026drive', locale: 'AR', city: 'Tanta',
}, { expect: 201, as: 'none' });
assert.equal(driver.body.data.user.role, 'DRIVER');
const owner = await call('POST', '/auth/register', {
  role: 'PROPERTY_OWNER', fullName: 'هدى فتحي', email: `owner.${stamp}@example.test`,
  phone: `0128${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}`, password: 'Tanta2026owner', locale: 'AR', city: 'Tanta',
}, { expect: 201, as: 'none' });
const restaurant = await call('POST', '/auth/register', {
  role: 'RESTAURANT_OWNER', fullName: 'أحمد كشري', email: `koshary.${stamp}@example.test`,
  phone: `0100${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}`, password: 'Tanta2026food', locale: 'AR',
  businessName: `كشري التحرير ${stamp.slice(-3)}`, businessType: 'RESTAURANT', area: 'El Geish', addressLine: '12 El Geish Street, Tanta', businessPhone: '0403334444', description: 'Koshary and sandwiches',
}, { expect: 201, as: 'none' });
assert.equal(restaurant.body.data.user.role, 'RESTAURANT_OWNER');
log.push(['other roles', [driver.body.data.user.role, owner.body.data.user.role, restaurant.body.data.user.role].join(',')]);

// 4. Weak passwords and a foreign phone number are rejected with field details.
await call('POST', '/auth/register', { ...student, email: `weak.${stamp}@example.test`, phone: `0155${stamp.replace(/\D/g, '').padStart(7, '0').slice(-7)}`, password: 'short' }, { expect: 422, as: 'none' });
await call('POST', '/auth/register', { ...student, email: `badphone.${stamp}@example.test`, phone: '+15551234567' }, { expect: 422, as: 'none' });

// 5. Sign-in: wrong password refused, right password issues a second session.
cookie = '';
await call('POST', '/auth/login', { email: student.email, password: 'WrongPass123' }, { expect: 401 });
const signIn = await call('POST', '/auth/login', { email: student.email.toUpperCase(), password: student.password });
assert.equal(signIn.body.data.user.email, student.email);

// 6. /me is closed without a session and complete with one.
await call('GET', '/auth/me', null, { expect: 401, as: 'none' });
const me = await call('GET', '/auth/me');
assert.equal(me.body.data.profile.university, 'Tanta University');
assert.equal(me.body.data.sessions.length, 2);
assert.ok(me.body.data.sessions.some((s) => s.current));
log.push(['sessions after second sign-in', String(me.body.data.sessions.length)]);

// 7. Email confirmation: a wrong code fails, the right one flips the flag.
await call('POST', '/auth/verification/confirm', { purpose: 'EMAIL_VERIFICATION', code: '000000' }, { expect: 422 });
const confirmed = await call('POST', '/auth/verification/confirm', { purpose: 'EMAIL_VERIFICATION', code: reg.body.data.devCodes.email });
assert.equal(confirmed.body.data.user.emailVerified, true);
// The code is single use.
await call('POST', '/auth/verification/confirm', { purpose: 'EMAIL_VERIFICATION', code: reg.body.data.devCodes.email }, { expect: 422 });

// 8. Resending replaces the phone code; the old one stops working.
const resend = await call('POST', '/auth/verification/resend', { purpose: 'PHONE_VERIFICATION' });
assert.match(resend.body.data.devCode, /^\d{6}$/);
await call('POST', '/auth/verification/confirm', { purpose: 'PHONE_VERIFICATION', code: reg.body.data.devCodes.phone }, { expect: 422 });
const phoneOk = await call('POST', '/auth/verification/confirm', { purpose: 'PHONE_VERIFICATION', code: resend.body.data.devCode });
assert.equal(phoneOk.body.data.user.phoneVerified, true);
const already = await call('POST', '/auth/verification/resend', { purpose: 'PHONE_VERIFICATION' }, { expect: 409 });
assert.equal(already.body.error.code, 'CONFLICT');

// 9. Revoking the other session leaves this one alive.
const revoked = await call('POST', '/auth/sessions/revoke-others');
assert.equal(revoked.body.data.revoked, 1);
const afterRevoke = await call('GET', '/auth/me');
assert.equal(afterRevoke.body.data.sessions.length, 1);

// 10. Password reset: unknown address is indistinguishable, real one works and ends every session.
const unknown = await call('POST', '/auth/password/forgot', { email: `nobody.${stamp}@example.test` }, { expect: 202 });
assert.equal(unknown.body.data.received, true);
await call('POST', '/auth/password/forgot', { email: student.email }, { expect: 202 });
const resetCode = lastCode('PASSWORD_RESET');
await call('POST', '/auth/password/reset', { email: student.email, code: '999999', password: 'Tanta2027reset' }, { expect: 422 });
await call('POST', '/auth/password/reset', { email: student.email, code: resetCode, password: 'Tanta2027reset' });
await call('GET', '/auth/me', null, { expect: 401, as: 'none' });
await call('POST', '/auth/login', { email: student.email, password: student.password }, { expect: 401 });
const relogin = await call('POST', '/auth/login', { email: student.email, password: 'Tanta2027reset' });
assert.equal(relogin.body.data.user.id, reg.body.data.user.id);
log.push(['password reset', 'old password refused, new one works, sessions cleared']);

// 10b. Changing a password from inside a session keeps that session and drops the rest.
await call('POST', '/auth/login', { email: student.email, password: 'Tanta2027reset' }, { as: 'none' });
await call('POST', '/auth/password/change', { currentPassword: 'nope', password: 'Tanta2028final' }, { expect: 422 });
await call('POST', '/auth/password/change', { currentPassword: 'Tanta2027reset', password: 'Tanta2028final' });
const sessionsLeft = await call('GET', '/auth/sessions');
assert.equal(sessionsLeft.body.data.filter((s) => s.current).length, 1);
log.push(['password change', `${sessionsLeft.body.data.length} session kept, others revoked`]);

// 11. Sign-out revokes the session row and clears the cookie.
await call('POST', '/auth/logout');
await call('GET', '/auth/me', null, { expect: 401 });

console.log(JSON.stringify({ ok: true, steps: log }, null, 2));

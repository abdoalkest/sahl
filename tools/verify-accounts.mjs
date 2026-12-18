import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';

const WEB = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const API = process.env.API ?? 'http://127.0.0.1:4000/api/v1';
const OUT = process.env.OUT_DIR ?? 'screenshots';
const LOG = process.env.API_LOG ?? '/tmp/sahl-api-auth.log';
const stamp = Date.now().toString(36);
const phone = (prefix) => `${prefix}${String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0')}`;
await mkdir(OUT, { recursive: true });

const errors = [];
const results = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() !== 'error') return;
  if (message.text().includes('Failed to load resource')) return;
  errors.push(message.text());
});

async function shot(name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.waitForTimeout(200);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0, `${name} at ${width} overflows by ${overflow}px`);
  await page.screenshot({ path: `${OUT}/accounts-${name}-${width}.png` });
  results.push({ name, width, overflow });
}

async function lastCode(purpose) {
  const text = await readFileSync(LOG, 'utf8');
  const lines = text
    .split('\n')
    .filter((line) => line.includes('verification_code_issued') && line.includes(`"${purpose}"`));
  const last = lines.at(-1);
  if (!last) throw new Error(`no ${purpose} code logged`);
  return JSON.parse(last).code;
}

// 1. Registration: role chooser and the student form.
await page.goto(`${WEB}/register`);
await page.locator('h1').waitFor();
await shot('register', 390);
await shot('register', 1440);
await page.setViewportSize({ width: 390, height: 844 });
const email = `ui.${stamp}@example.test`;
await page.locator('input[name=fullName]').fill('ياسمين مصطفى');
await page.locator('input[name=email]').fill(email);
await page.locator('input[name=phone]').fill(phone('0109'));
await page.locator('input[name=password]').fill('Tanta2026ui');
await page.locator('input[name=faculty]').fill('كلية التجارة');
await page.locator('input[name=academicYear]').fill('السنة الأولى');
await page.locator('input[name=studentNumber]').fill(`2026${stamp.slice(-4)}`);
await page.locator('button[type=submit]').click();
await page.waitForURL(/\/verify/);
await page.locator('.auth__devnote').waitFor();

// 2. Verification screen with the two codes.
await shot('verify', 390);
await shot('verify', 1440);
await page.setViewportSize({ width: 390, height: 844 });
const codes = await page.locator('.auth__devnote code').allTextContents();
assert.equal(codes.length, 2);
async function confirm(index, code) {
  const block = page.locator('.auth__verify-block').nth(index);
  await block.locator('input[name=code]').fill(code);
  await block.locator('button[type=submit]').click();
  await block.getByText('مؤكد', { exact: true }).waitFor();
}
await confirm(0, codes[0]);
await confirm(1, codes[1]);
await shot('verify-confirmed', 1440);

// 3. The student dashboard, with the account it just created.
await page.getByRole('button', { name: 'افتح لوحتي' }).click();
await page.waitForURL(/\/dashboard\/student/);
await page.locator('.sahl-facts').waitFor();
assert.ok((await page.locator('.sahl-facts').innerText()).includes(email));
await shot('dashboard-student', 390);
await shot('dashboard-student', 1440);
await page.setViewportSize({ width: 1440, height: 900 });
await page.screenshot({ path: `${OUT}/accounts-dashboard-student-1440-full.png`, fullPage: true });

// 4. Sign out, then the sign-in screen.
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('button', { name: 'فتح القائمة' }).click();
await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
await page.waitForURL(`${WEB}/`);
await page.goto(`${WEB}/login`);
await page.locator('h1').waitFor();
await shot('login', 390);
await shot('login', 1440);

// 5. A guarded area sends a signed-out visitor to sign in.
await page.goto(`${WEB}/dashboard/student`);
await page.waitForURL(/\/login\?next=/);

// 6. Sign in through the form.
await page.locator('input[name=email]').fill(email);
await page.locator('input[name=password]').fill('Tanta2026ui');
await page.locator('button[type=submit]').click();
await page.waitForURL(/\/dashboard\/student/);

// 7. Another role's dashboard is refused and redirected home.
await page.goto(`${WEB}/dashboard/admin`);
await page.waitForURL(/\/dashboard\/student/);

// 8. Password reset from the two public screens.
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('button', { name: 'فتح القائمة' }).click();
await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
await page.waitForURL(`${WEB}/`);
await page.goto(`${WEB}/forgot-password`);
await page.locator('input[name=email]').fill(email);
await page.locator('button[type=submit]').click();
await page.locator('.auth__notice').waitFor();
await shot('forgot', 390);
await shot('forgot', 1440);
const resetCode = await lastCode('PASSWORD_RESET');
await page.goto(`${WEB}/reset-password`);
await page.locator('input[name=email]').fill(email);
await page.locator('input[name=code]').fill(resetCode);
await page.locator('input[name=password]').fill('Tanta2027ui');
await page.locator('button[type=submit]').click();
await page.locator('.auth__notice').waitFor();
await shot('reset', 390);
await shot('reset', 1440);

// 9. The new password works; the old one does not.
await page.goto(`${WEB}/login`);
await page.locator('input[name=email]').fill(email);
await page.locator('input[name=password]').fill('Tanta2026ui');
await page.locator('button[type=submit]').click();
await page.locator('.auth__error').waitFor();
await page.locator('input[name=password]').fill('Tanta2027ui');
await page.locator('button[type=submit]').click();
await page.waitForURL(/\/dashboard\/student/);

// 10. Every other role signs in and lands on its own dashboard.
async function apiRegister(body) {
  const response = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 201, await response.text());
  return body;
}
const roles = [
  { role: 'DRIVER', email: `ui.driver.${stamp}@example.test`, phone: phone('0122'), path: 'driver', name: 'سائق تجريبي' },
  { role: 'PROPERTY_OWNER', email: `ui.owner.${stamp}@example.test`, phone: phone('0128'), path: 'property', name: 'صاحبة سكن' },
];
for (const entry of roles) {
  await apiRegister({ role: entry.role, fullName: entry.name, email: entry.email, phone: entry.phone, password: 'Tanta2026role', locale: 'AR', city: 'Tanta' });
}
const restaurantEmail = `ui.koshary.${stamp}@example.test`;
await apiRegister({
  role: 'RESTAURANT_OWNER', fullName: 'صاحب مطعم', email: restaurantEmail, phone: phone('0100'),
  password: 'Tanta2026role', locale: 'AR', businessName: `مطعم النخيل ${stamp.slice(-3)}`, businessType: 'RESTAURANT',
  area: 'El Geish', addressLine: '5 El Bahr Street, Tanta', businessPhone: '0403335555',
});

async function signInAs(targetEmail, password) {
  await page.context().clearCookies();
  await page.goto(`${WEB}/login`);
  await page.locator('input[name=email]').fill(targetEmail);
  await page.locator('input[name=password]').fill(password);
  await page.locator('button[type=submit]').click();
}

for (const entry of [
  ...roles.map((role) => ({ ...role, password: 'Tanta2026role' })),
  { role: 'RESTAURANT_OWNER', email: restaurantEmail, path: 'restaurant', password: 'Tanta2026role' },
]) {
  await signInAs(entry.email, entry.password);
  await page.waitForURL(new RegExp(`/dashboard/${entry.path}`));
  await page.locator('.sahl-facts').waitFor();
  await shot(`dashboard-${entry.path}`, 390);
  await shot(`dashboard-${entry.path}`, 1440);
}

const admin = await fetch(`${API}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'admin@sahl.test', password: process.env.ADMIN_PASSWORD ?? '' }),
});
assert.equal(admin.status, 200, 'admin sign-in failed');
await signInAs('admin@sahl.test', process.env.ADMIN_PASSWORD ?? '');
await page.waitForURL(/\/dashboard\/admin/);
await page.locator('.sahl-facts').waitFor();
await shot('dashboard-admin', 390);
await shot('dashboard-admin', 1440);

// 11. English reading direction on the two main account screens.
await page.context().clearCookies();
await page.addInitScript(() => localStorage.setItem('sahl.locale', 'en'));
await page.goto(`${WEB}/register`);
await page.locator('h1').waitFor();
await shot('register-en', 390);
await shot('register-en', 1440);
await signInAs(email, 'Tanta2027ui');
await page.waitForURL(/\/dashboard\/student/);
await page.locator('.sahl-facts').waitFor();
await shot('dashboard-student-en', 390);
await shot('dashboard-student-en', 1440);

assert.deepEqual(errors, [], `console errors: ${errors.join(' | ')}`);
await browser.close();
console.log(JSON.stringify({ ok: true, shots: results.length, screens: results.map((r) => `${r.name}-${r.width}`) }, null, 2));

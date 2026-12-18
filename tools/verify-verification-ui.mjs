import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const WEB = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const API = process.env.API_BASE ?? 'http://127.0.0.1:4000/api/v1';
const OUT = process.env.OUT_DIR ?? 'screenshots';
const stamp = Date.now().toString().slice(-7);
await mkdir(OUT, { recursive: true });

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const files = [];
for (const name of ['id-front', 'licence', 'registration']) {
  const path = `/tmp/${name}-${stamp}.pdf`;
  await writeFile(path, pdf);
  files.push(path);
}

async function apiCall(path, body, cookie = '') {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:5173', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const driverEmail = `driver.ui.${stamp}@example.test`;
const driverPassword = 'SahlUi2026pass';
const reg = await apiCall('/auth/register', {
  role: 'DRIVER',
  fullName: 'محمود السيد',
  email: driverEmail,
  phone: `0112${String(Number(stamp) % 10000000).padStart(7, '0')}`,
  password: driverPassword,
  locale: 'AR',
  city: 'Tanta',
});
assert.equal(reg.status, 201, JSON.stringify(reg.body));

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const shots = [];

async function session(locale, width) {
  const ctx = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 },
    locale: locale === 'ar' ? 'ar-EG' : 'en-GB',
  });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const page = await ctx.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  return { ctx, page };
}

async function signIn(page, email, password) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel(/البريد|Email/i).fill(email);
  await page.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(password);
  await page.getByRole('button', { name: /دخول|Sign in/i }).click();
  await page.waitForURL(/dashboard/, { timeout: 20000 });
}

// ---------------------------------------------------------------- provider UI
for (const [locale, width] of [['ar', 1440], ['ar', 390], ['en', 1440]]) {
  const { ctx, page } = await session(locale, width);
  await signIn(page, driverEmail, driverPassword);
  await page.goto(`${WEB}/dashboard/verification`);
  await page.locator('.vfy__head h1').waitFor();
  await page.locator('.vfy__start, .vfy__docs').first().waitFor({ timeout: 20000 });
  const startButton = page.getByRole('button', { name: /افتح طلب|Open a verification/i });
  if (await startButton.count()) {
    await startButton.click();
    await page.locator('.vfy__docs li').first().waitFor({ timeout: 20000 });
  }
  await page.locator('.vfy__docs li').first().waitFor();
  const inputs = page.locator('input[type=file]');
  const count = await inputs.count();
  for (let index = 0; index < count; index += 1) {
    await inputs.nth(index).setInputFiles(files[index % files.length]);
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(600);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, `${locale} ${width} overflows`);
  await page.screenshot({ path: `${OUT}/verify-provider-${locale}-${width}.png`, fullPage: true });
  shots.push(`provider-${locale}-${width}`);
  if (locale === 'ar' && width === 1440) {
    await page.getByRole('button', { name: /ابعت للمراجعة|Send for review/i }).click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/verify-provider-sent-ar-1440.png`, fullPage: true });
    shots.push('provider-sent');
  }
  await ctx.close();
}

// ------------------------------------------------------------------ admin UI
{
  const { ctx, page } = await session('ar', 1440);
  await signIn(page, process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  await page.goto(`${WEB}/admin/queue`);
  await page.locator('.vfy__head h1').waitFor();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/verify-admin-queue-ar-1440.png`, fullPage: true });
  shots.push('admin-queue');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, 'admin queue overflows');
  await ctx.close();
}

await browser.close();
assert.deepEqual(errors, [], `console errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({ ok: true, shots, driverEmail }, null, 2));

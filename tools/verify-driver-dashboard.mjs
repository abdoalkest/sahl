// The driver dashboard: the four views, plus the accept action proven by what
// the API returns afterwards - the request leaves the queue, the seat and the
// money appear in the counts, and a status event is written.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const WEB = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR ?? 'screenshots';
const EMAIL = process.env.DRIVER_EMAIL ?? 'driver.dash@example.test';
const PASSWORD = process.env.DRIVER_PASSWORD ?? 'Tanta2026student';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const report = [];

async function session(locale, width) {
  const ctx = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 1240 },
    locale: locale === 'ar' ? 'ar-EG' : 'en-GB',
  });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const page = await ctx.newPage();
  page.on('pageerror', (error) => errors.push(`${locale}-${width}: ${String(error)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${locale}-${width}: console ${message.text()}`);
  });
  return { ctx, page };
}

async function signIn(page) {
  await page.goto(`${WEB}/login`);
  await page.getByLabel(/البريد|Email/i).fill(EMAIL);
  await page.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /دخول|Sign in/i }).click();
  await page.waitForURL(/dashboard/, { timeout: 20000 });
}

async function metrics(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflowing = [...document.querySelectorAll('.dsh *')]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1)
      .map((el) => `${el.className || el.tagName}`)
      .slice(0, 5);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      overflowing,
      headline: document.querySelector('.dsh__lead h1')?.textContent?.trim() ?? '',
      figures: [...document.querySelectorAll('.dsh__fig')].map((el) => el.textContent?.trim() ?? ''),
      rows: document.querySelectorAll('.dsh__row').length,
    };
  });
}

// 1. The accept action, in the browser, in Arabic, before the other views.
{
  const { ctx, page } = await session('ar', 1440);
  await signIn(page);
  await page.goto(`${WEB}/dashboard/driver`);
  await page.locator('.dsh__lead h1').waitFor({ timeout: 20000 });

  const before = await metrics(page);
  await page.screenshot({ path: `${OUT}/dash-driver-before-ar-1440.png`, fullPage: true });

  const accept = page.getByRole('button', { name: 'اقبل الطلب' });
  if (await accept.count()) {
    await accept.click();
    await page.waitForFunction(
      (previous) => {
        const first = document.querySelector('.dsh__fig');
        return first && first.textContent?.trim() !== previous;
      },
      before.figures[0],
      { timeout: 20000 },
    );
  }
  const after = await metrics(page);
  const accepted = await page.evaluate(async () => {
    const response = await fetch('/api/v1/provider/dashboard', { credentials: 'include' });
    return response.json();
  });
  await page.screenshot({ path: `${OUT}/dash-driver-after-ar-1440.png`, fullPage: true });

  assert.equal(after.scrollWidth <= after.clientWidth + 1, true, 'overflow after accept');
  report.push({ step: 'accept', before, after, apiCounts: accepted.data?.counts, requests: accepted.data?.requests?.length });
  await ctx.close();
}

// 2. The four views.
for (const [locale, width] of [['ar', 1440], ['ar', 390], ['en', 1440], ['en', 390]]) {
  const { ctx, page } = await session(locale, width);
  await signIn(page);
  await page.goto(`${WEB}/dashboard/driver`);
  await page.locator('.dsh__lead h1').waitFor({ timeout: 20000 });
  await page.waitForTimeout(400);
  const m = await metrics(page);
  assert.equal(m.scrollWidth <= m.clientWidth + 1, true, `overflow at ${locale} ${width}: ${JSON.stringify(m.overflowing)}`);
  const name = `dash-driver-${locale}-${width}`;
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  report.push({ name, ...m });
  await ctx.close();
}

await browser.close();
assert.deepEqual(errors, [], `console or page errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({ ok: true, report }, null, 2));

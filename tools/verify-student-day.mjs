// The student's day page, looked at phone first, then tablet, then desktop.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const WEB = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR ?? 'screenshots';
const EMAIL = process.env.STUDENT_EMAIL ?? 'student.dash@example.test';
const PASSWORD = process.env.STUDENT_PASSWORD ?? 'Tanta2026student';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const report = [];

async function run(locale, width, height, suffix) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: width < 700,
    hasTouch: width < 700,
    locale: locale === 'ar' ? 'ar-EG' : 'en-GB',
  });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const page = await ctx.newPage();
  page.on('pageerror', (error) => errors.push(`${suffix}: ${String(error)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${suffix}: console ${message.text()}`);
  });

  await page.goto(`${WEB}/login`);
  await page.getByLabel(/البريد|Email/i).fill(EMAIL);
  await page.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /دخول|Sign in/i }).click();
  await page.waitForURL(/dashboard/, { timeout: 20000 });
  await page.goto(`${WEB}/dashboard/student`);
  await page.locator('.day__anchor').waitFor({ timeout: 20000 });
  await page.waitForTimeout(700);

  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowing = [...document.querySelectorAll('.day *')]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1)
      .map((el) => el.className || el.tagName)
      .slice(0, 6);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      overflowing,
      anchorTime: document.querySelector('.day__time')?.textContent?.trim() ?? '',
      route: document.querySelector('.day__route')?.textContent?.trim() ?? '',
      money: document.querySelector('.day__moneyfig')?.textContent?.trim() ?? '',
      items: document.querySelectorAll('.day__item').length,
      height: doc.scrollHeight,
    };
  });
  assert.equal(
    metrics.scrollWidth <= metrics.clientWidth + 1,
    true,
    `horizontal overflow at ${suffix}: ${JSON.stringify(metrics.overflowing)}`,
  );

  await page.screenshot({ path: `${OUT}/day-${suffix}.png`, fullPage: true });
  report.push({ suffix, ...metrics });
  await ctx.close();
}

await run('ar', 390, 844, 'ar-390');
await run('ar', 834, 1112, 'ar-834');
await run('ar', 1440, 1000, 'ar-1440');
await run('en', 390, 844, 'en-390');
await run('en', 834, 1112, 'en-834');
await run('en', 1440, 1000, 'en-1440');

await browser.close();
assert.deepEqual(errors, [], `console or page errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({ ok: true, report }, null, 2));

// The student dashboard, looked at in both languages at both widths, plus the
// overflow and console check. It signs in as the seeded student so the page is
// reading the rows that account owns.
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

for (const [locale, width] of [['ar', 1440], ['ar', 390], ['en', 1440], ['en', 390]]) {
  const { ctx, page } = await session(locale, width);
  await signIn(page);
  await page.goto(`${WEB}/dashboard/student`);
  await page.locator('.dsh__lead h1').waitFor({ timeout: 20000 });
  await page.locator('.dsh__figures').waitFor();
  await page.waitForTimeout(400);

  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowing = [...document.querySelectorAll('.dsh *')]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1)
      .map((el) => `${el.className || el.tagName}:${Math.round(el.getBoundingClientRect().right)}`)
      .slice(0, 5);
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      overflowing,
      headline: document.querySelector('.dsh__lead h1')?.textContent?.trim() ?? '',
      figures: [...document.querySelectorAll('.dsh__fig')].map((el) => el.textContent?.trim() ?? ''),
      rows: document.querySelectorAll('.dsh__row').length,
      empties: [...document.querySelectorAll('.dsh__empty')].map((el) => el.textContent?.slice(0, 40) ?? ''),
    };
  });
  assert.equal(metrics.scrollWidth <= metrics.clientWidth + 1, true, `horizontal overflow at ${locale} ${width}: ${JSON.stringify(metrics.overflowing)}`);

  const name = `dash-student-${locale}-${width}`;
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  report.push({ name, ...metrics });
  await ctx.close();
}

await browser.close();
assert.deepEqual(errors, [], `console or page errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({ ok: true, report }, null, 2));

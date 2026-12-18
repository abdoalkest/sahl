import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const WEB = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR ?? 'screenshots';
await mkdir(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const shots = [];

async function capture(locale, width) {
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : width === 768 ? 1024 : 900 },
    locale: locale === 'ar' ? 'ar-EG' : 'en-GB',
    reducedMotion: 'no-preference',
  });
  await context.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (m.text().includes('Failed to load resource')) return;
    errors.push(m.text());
  });
  await page.goto(`${WEB}/`);
  await page.locator('.v3-title').waitFor();
  await page.locator('[data-reveal].is-revealed').first().waitFor({ timeout: 5000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0, `${locale} ${width} overflows by ${overflow}`);
  await page.screenshot({ path: `${OUT}/v3-${locale}-${width}-fold.png` });
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += window.innerHeight * 0.6) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 700));
  });
  const hidden = await page.evaluate(
    () => Array.from(document.querySelectorAll('[data-reveal]')).filter((el) => getComputedStyle(el).opacity === '0').length,
  );
  assert.equal(hidden, 0, `${locale} ${width}: ${hidden} sections never revealed`);
  await page.screenshot({ path: `${OUT}/v3-${locale}-${width}.png`, fullPage: true });
  shots.push(`${locale}-${width}`);
  return { context, page };
}

for (const locale of ['ar', 'en']) {
  for (const width of [390, 768, 1440]) {
    const { context } = await capture(locale, width);
    await context.close();
  }
}

// Reduced motion: everything must be visible with no movement.
{
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ar-EG',
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${WEB}/`);
  await page.locator('.v3-title').waitFor();
  await page.waitForTimeout(600);
  const mode = await page.locator('.v3').getAttribute('data-motion');
  assert.equal(mode, 'reduced', 'reduced motion was not detected');
  const hidden = await page.evaluate(
    () => Array.from(document.querySelectorAll('[data-reveal]')).filter((el) => getComputedStyle(el).opacity !== '1').length,
  );
  assert.equal(hidden, 0, `${hidden} sections stayed hidden under reduced motion`);
  await page.screenshot({ path: `${OUT}/v3-reduced-1440.png`, fullPage: true });
  await context.close();
  shots.push('reduced-motion');
}

// Slow connection: the page must still come up and say it is loading, not break.
{
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
  await context.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  });
  await page.goto(`${WEB}/`, { waitUntil: 'commit', timeout: 90000 });
  await page.locator('.v3-title').waitFor({ timeout: 90000 });
  await page.screenshot({ path: `${OUT}/v3-slow-390.png` });
  await page.locator('.v3-ledger').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/v3-slow-ledger-390.png` });
  await context.close();
  shots.push('slow-network');
}

await browser.close();
assert.deepEqual(errors, [], `console errors: ${errors.join(' | ')}`);
console.log(JSON.stringify({ ok: true, shots }, null, 2));

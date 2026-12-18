import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e)));
const client = await ctx.newCDPSession(page);
await client.send('Network.enable');
await client.send('Network.emulateNetworkConditions', {
  offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
});
const started = Date.now();
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'commit', timeout: 60000 });
await page.locator('.v3-title').waitFor({ timeout: 60000 });
const titleAt = Date.now() - started;
await page.locator('.v3-ledger').scrollIntoViewIfNeeded();
await page.waitForTimeout(1200);
const ledgerText = (await page.locator('.v3-ledger').innerText()).replace(/\s+/g, ' ').slice(0, 160);
await page.screenshot({ path: 'screenshots/v3-slow-390.png' });
assert.deepEqual(errs, []);
console.log(JSON.stringify({ titleAtMs: titleAt, ledgerText, errors: errs.length }));
await browser.close();

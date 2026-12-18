import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [w, h] of [[360, 800], [390, 844], [834, 1112], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const section = p.locator('section', { has: p.locator('.s6__actions') }).first();
  await section.scrollIntoViewIfNeeded();
  await p.waitForTimeout(500);
  await section.screenshot({ path: `/workspace/sahl/screenshots/actions-${w}.png` });
  await ctx.close();
}
await b.close();
console.log('done');

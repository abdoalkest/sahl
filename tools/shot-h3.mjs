import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [locale, lang] of [['ar','ar-EG'],['en','en-GB']]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: lang });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
  await p.waitForTimeout(400);
  const v = await p.evaluate(() => [...document.querySelectorAll('.sahl-header__actions > *')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => (el.textContent ?? '').trim().slice(0, 12) || el.className.split(' ')[0]));
  console.log(locale, JSON.stringify(v));
  await p.screenshot({ path: `/workspace/sahl/screenshots/head-${locale}-1440.png`, clip: { x: 0, y: 0, width: 1440, height: 200 } });
  await ctx.close();
}
await b.close();

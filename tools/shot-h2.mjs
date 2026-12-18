import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const m = {};
for (const [locale, lang] of [['ar','ar-EG'],['en','en-GB']]) {
  for (const w of [1440, 834, 390]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 2, locale: lang, isMobile: w < 700, hasTouch: w < 700 });
    await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    m[`${locale}${w}`] = await p.evaluate(() => ({
      visible: [...document.querySelectorAll('.sahl-header__actions > *, .sahl-header__nav > *')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => (el.textContent ?? '').trim().slice(0, 10) || el.className.split(' ')[0]),
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    }));
    await p.screenshot({ path: `/workspace/sahl/screenshots/head-${locale}-${w}.png`, clip: { x: 0, y: 0, width: w, height: w === 390 ? 300 : 200 } });
    await ctx.close();
  }
}
console.log(JSON.stringify(m));
await b.close();

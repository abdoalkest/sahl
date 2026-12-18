import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const out = {};
for (const [locale, lang] of [['en','en-GB'],['ar','ar-EG']]) {
  for (const w of [1440, 834, 390]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, locale: lang, isMobile: w < 700, hasTouch: w < 700 });
    await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
    await p.waitForTimeout(500);
    out[`${locale}-${w}`] = await p.evaluate(() => {
      const at = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const st = getComputedStyle(el);
        if (st.display === 'none') return 'hidden';
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), w: Math.round(r.width) };
      };
      return {
        logo: at('.sahl-logo'), nav: at('.sahl-header__nav'), field: at('.sahl-search'),
        toggle: at('.sahl-searchtoggle'), reg: at('.sahl-header__actions a[href="/register"]'),
        burger: at('.sahl-header__burger'),
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        barH: Math.round(document.querySelector('.sahl-header')?.getBoundingClientRect().height ?? 0),
      };
    });
    await p.screenshot({ path: `/workspace/sahl/screenshots/head4-${locale}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 110 } });
    await ctx.close();
  }
}
console.log(JSON.stringify(out, null, 0));
await b.close();

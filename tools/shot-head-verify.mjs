import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const out = {};
for (const [locale, lang] of [['en','en-GB'],['ar','ar-EG']]) {
  for (const w of [1440, 834]) {
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, deviceScaleFactor: 2, locale: lang });
    await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
    const p = await ctx.newPage();
    await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
    await p.waitForTimeout(500);
    out[`${locale}-${w}`] = await p.evaluate(() => {
      const inner = document.querySelector('.sahl-header__inner');
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') return 'hidden';
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.x), w: Math.round(r.width) };
      };
      return {
        dir: document.documentElement.dir,
        logo: box('.sahl-logo'),
        nav: box('.sahl-header__nav'),
        searchField: box('.sahl-search'),
        searchToggle: box('.sahl-searchtoggle'),
        login: box('.sahl-header__actions a[href="/login"]'),
        register: box('.sahl-header__actions a[href="/register"]'),
        account: box('.sahl-header__actions .sahl-btn'),
        burger: box('.sahl-header__burger'),
        innerW: Math.round(inner?.getBoundingClientRect().width ?? 0),
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      };
    });
    await p.screenshot({ path: `/workspace/sahl/screenshots/head2-${locale}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 120 } });
    await ctx.close();
  }
}
console.log(JSON.stringify(out, null, 1));
await b.close();

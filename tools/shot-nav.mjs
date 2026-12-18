import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function open(w, h) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: w < 700, hasTouch: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${w}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`${w}: ${m.text()}`); });
  return { ctx, p };
}
// home with the search field in the bar
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const { ctx, p } = await open(w, h);
  await p.goto(WEB + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `/workspace/sahl/screenshots/nav-home-${w}.png`, clip: { x: 0, y: 0, width: w, height: Math.min(h, 700) } });
  await ctx.close();
}
// the phone drawer, with its icons
{
  const { ctx, p } = await open(390, 844);
  await p.goto(WEB + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
  await p.locator('.s6__burger').click();
  await p.waitForTimeout(400);
  await p.screenshot({ path: '/workspace/sahl/screenshots/nav-drawer-390.png' });
  await ctx.close();
}
// the phone search field, opened from the icon
{
  const { ctx, p } = await open(390, 844);
  await p.goto(WEB + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(300);
  await p.locator('.sahl-searchtoggle').click();
  await p.waitForTimeout(300);
  await p.locator('.sahl-search__input').fill('شقة');
  await p.screenshot({ path: '/workspace/sahl/screenshots/nav-search-390.png', clip: { x: 0, y: 0, width: 390, height: 260 } });
  await ctx.close();
}
// search results
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const { ctx, p } = await open(w, h);
  await p.goto(WEB + '/search?q=' + encodeURIComponent('شقة'), { waitUntil: 'networkidle' });
  await p.waitForTimeout(700);
  await p.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.7);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 70)); }
    window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 250));
  });
  const info = await p.evaluate(() => ({
    groups: document.querySelectorAll('.search__group').length,
    cards: document.querySelectorAll('.search__group .result-card').length,
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    titles: [...document.querySelectorAll('.result-card__title')].map((el) => {
      const r = el.getBoundingClientRect(); const lh = parseFloat(getComputedStyle(el).lineHeight) || 1;
      return { w: Math.round(r.width), lines: Math.max(1, Math.round(r.height / lh)) };
    }),
  }));
  await p.screenshot({ path: `/workspace/sahl/screenshots/search-${w}.png`, fullPage: true });
  console.log(JSON.stringify({ w, ...info }));
  await ctx.close();
}
await b.close();
console.log('errors', JSON.stringify(errs));

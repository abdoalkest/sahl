import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const m = {};
for (const w of [1440, 390]) {
  const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 950 }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: w < 700, hasTouch: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${w}: ${e}`));
  p.on('console', (msg) => { if (msg.type() === 'error') errs.push(`${w}: ${msg.text()}`); });
  await p.goto(WEB + '/search?q=' + encodeURIComponent('شقة'), { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.6);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); }
    window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 350));
  });
  m[`search${w}`] = await p.evaluate(() => {
    const head = document.querySelector('.page-head')?.getBoundingClientRect();
    const first = document.querySelector('.search__group')?.getBoundingClientRect();
    const last = [...document.querySelectorAll('.search__group .result-card')].pop()?.getBoundingClientRect();
    const foot = document.querySelector('.s6__footer, footer')?.getBoundingClientRect();
    return {
      gapHeadToGroup: Math.round((first?.top ?? 0) - (head?.bottom ?? 0)),
      gapLastToFooter: Math.round((foot?.top ?? 0) - (last?.bottom ?? 0)),
      titles: [...document.querySelectorAll('.result-card__title')].map((el) => el.innerText),
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
    };
  });
  await p.screenshot({ path: `/workspace/sahl/screenshots/search-fix-${w}.png`, fullPage: true });
  await p.goto(WEB + '/housing', { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.6);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); }
    window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 350));
  });
  m[`housing${w}`] = await p.evaluate(() => ({
    cards: [...document.querySelectorAll('.result-card__title')].map((el) => el.innerText),
    prices: [...document.querySelectorAll('.result-card__price')].map((el) => el.innerText),
    imgs: [...document.querySelectorAll('.result-card__media')].map((el) => el.getAttribute('src')),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  await p.screenshot({ path: `/workspace/sahl/screenshots/housing-fix-${w}.png`, clip: { x: 0, y: 0, width: w, height: Math.min(1200, w === 390 ? 1000 : 1200) } });
  await ctx.close();
}
console.log(JSON.stringify(m, null, 1));
console.log('errors', errs);
await b.close();

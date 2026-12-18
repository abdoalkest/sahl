import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
for (const [w, h] of [[360, 800], [390, 844], [834, 1112], [1440, 900]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: w < 700, hasTouch: w < 700, locale: 'ar-EG' });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${w}: ${String(e)}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`${w}: console ${m.text()}`); });
  const failed = [];
  p.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
  await p.goto(WEB + '/', { waitUntil: 'networkidle' });
  await p.evaluate(async () => { const step = window.innerHeight * 0.7; for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 110)); } window.scrollTo(0, 0); });
  await p.waitForTimeout(700);
  const m = await p.evaluate(() => {
    const doc = document.documentElement;
    const imgs = [...document.images].map((i) => ({ src: i.currentSrc.split('/').pop(), w: i.naturalWidth, ok: i.complete && i.naturalWidth > 0 }));
    return { sw: doc.scrollWidth, cw: doc.clientWidth, h: doc.scrollHeight, imgs, failed: [] };
  });
  await p.screenshot({ path: `/workspace/sahl/screenshots/home5-ar-${w}.png`, fullPage: true });
  console.log(JSON.stringify({ w, ...m, badResponses: failed }));
  await ctx.close();
}
await b.close();
console.log('errors', JSON.stringify(errs));

import { chromium } from 'playwright-core';

const WEB = 'http://127.0.0.1:5173';
const DIRS = [
  { key: '1', path: '/d1', name: 'editorial' },
  { key: '2', path: '/d2', name: 'blocks' },
  { key: '3', path: '/d3', name: 'engineered' },
];
const only = process.argv.slice(2);
const list = only.length ? DIRS.filter((d) => only.includes(d.key)) : DIRS;

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

for (const dir of list) {
  for (const [w, h] of [[360, 800], [390, 844], [1440, 900]]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
      isMobile: w < 700,
      hasTouch: w < 700,
      locale: 'ar-EG',
    });
    await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${dir.key}-${w}: ${String(e)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${dir.key}-${w}: console ${m.text()}`);
    });
    await page.goto(WEB + dir.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    // Walk the page so every reveal and count fires, then return to the top.
    await page.evaluate(async () => {
      const step = Math.round(window.innerHeight * 0.7);
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 90));
      }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 250));
    });
    const info = await page.evaluate(() => {
      const doc = document.documentElement;
      const overflow = [...document.querySelectorAll('body *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > doc.clientWidth + 1 || r.left < -1);
        })
        .map((el) => `${el.className || el.tagName}`)
        .slice(0, 6);
      const imgs = [...document.querySelectorAll('img')].map((img) => ({
        src: img.currentSrc.split('/').pop(),
        w: img.naturalWidth,
        ok: img.complete && img.naturalWidth > 0,
      }));
      return { sw: doc.scrollWidth, cw: doc.clientWidth, h: doc.scrollHeight, overflow, imgs };
    });
    await page.screenshot({ path: `/workspace/sahl/screenshots/dir-${dir.key}-${dir.name}-ar-${w}.png`, fullPage: true });
    console.log(JSON.stringify({ dir: dir.key, name: dir.name, w, ...info }));
    await ctx.close();
  }
}

await browser.close();
console.log('errors', JSON.stringify(errors));

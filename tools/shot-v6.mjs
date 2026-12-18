import { chromium } from 'playwright-core';

const WEB = 'http://127.0.0.1:5173';
const PATHS = process.argv.slice(2);
const targets = PATHS.length ? PATHS : ['/'];

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

for (const path of targets) {
  const name = path === '/' ? 'home6' : path.replace(/\//g, '-').replace(/^-/, '');
  for (const [w, h] of [[360, 800], [390, 844], [834, 1112], [1440, 900]]) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
      isMobile: w < 700,
      hasTouch: w < 700,
      locale: 'ar-EG',
    });
    await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}-${w}: ${String(e)}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`${name}-${w}: console ${m.text()}`);
    });
    await page.goto(WEB + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);
    await page.evaluate(async () => {
      const step = Math.round(window.innerHeight * 0.7);
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 80));
      }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 220));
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
    await page.screenshot({ path: `/workspace/sahl/screenshots/${name}-ar-${w}.png`, fullPage: true });
    console.log(JSON.stringify({ name, w, ...info }));
    await ctx.close();
  }
}

await browser.close();
console.log('errors', JSON.stringify(errors));

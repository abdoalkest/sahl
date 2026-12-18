import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(String(e)));
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await p.waitForTimeout(800);
const out = await p.evaluate(() => ({
  hasSection: document.body.innerText.includes('محتاجه النهاردة'),
  actions: document.querySelectorAll('.s6__action').length,
  values: document.querySelectorAll('.s6__value').length,
  sections: document.querySelectorAll('.s6__section').length,
}));
console.log(JSON.stringify({ ...out, errs }));
await b.close();

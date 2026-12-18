import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const m = {};
for (const w of [1440, 390]) {
  const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 1000 }, deviceScaleFactor: 2, locale: 'en-GB', isMobile: w < 700, hasTouch: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'en'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${w}: ${e}`));
  p.on('console', (msg) => { if (msg.type() === 'error') errs.push(`${w}: ${msg.text()}`); });
  await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
  await p.getByLabel(/Email/i).fill('student.dash@example.test');
  await p.getByLabel(/Password/i).fill('Tanta2026student');
  await p.getByRole('button', { name: /Sign in/i }).click();
  await p.waitForURL(/dashboard/, { timeout: 20000 });
  for (const [name, url] of [['notif', '/notifications'], ['settings', '/settings'], ['search', '/search?q=flat']]) {
    await p.goto(WEB + url, { waitUntil: 'networkidle' });
    await p.waitForTimeout(600);
    m[`${name}${w}`] = await p.evaluate(() => ({
      h1: document.querySelector('h1')?.innerText?.slice(0, 60),
      sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
      arabicLeft: (document.body.innerText.match(/[\u0600-\u06FF]/g) ?? []).length,
    }));
    await p.screenshot({ path: `/workspace/sahl/screenshots/en-${name}-${w}.png` });
  }
  await p.goto(WEB + '/offers', { waitUntil: 'networkidle' });
  const href = await p.locator('.catalog__tile').first().getAttribute('href');
  await p.goto(WEB + href, { waitUntil: 'networkidle' });
  await p.waitForSelector('.booking');
  m[`order${w}`] = await p.evaluate(() => ({
    title: document.querySelector('.booking__title')?.innerText,
    submit: document.querySelector('.booking button[type="submit"]')?.innerText,
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  await p.locator('.booking').scrollIntoViewIfNeeded();
  await p.screenshot({ path: `/workspace/sahl/screenshots/en-order-${w}.png` });
  await ctx.close();
}
console.log(JSON.stringify(m, null, 1));
console.log('errors', errs);
await b.close();

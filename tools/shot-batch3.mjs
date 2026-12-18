import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function session(w, signIn = true) {
  const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 1000 }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: w < 700, hasTouch: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${w}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`${w}: ${m.text()}`); });
  if (signIn) {
    await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
    await p.getByLabel(/البريد|Email/i).fill('student.dash@example.test');
    await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill('Tanta2026student');
    await p.getByRole('button', { name: /دخول|Sign in/i }).click();
    await p.waitForURL(/dashboard/, { timeout: 20000 });
  }
  return { ctx, p };
}
const m = {};
for (const w of [1440, 390]) {
  const { ctx, p } = await session(w);
  await p.goto(WEB + '/notifications', { waitUntil: 'networkidle' });
  await p.waitForSelector('.notif__list, .sahl-empty', { timeout: 15000 });
  m[`notif${w}`] = await p.evaluate(() => ({
    rows: document.querySelectorAll('.notif__row').length,
    unread: document.querySelectorAll('.notif__row.is-unread').length,
    titleW: Math.round(document.querySelector('.notif__title')?.getBoundingClientRect().width ?? 0),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  await p.screenshot({ path: `/workspace/sahl/screenshots/notif-${w}.png`, clip: { x: 0, y: 0, width: w, height: Math.min(1100, w === 390 ? 1000 : 1100) } });
  await p.goto(WEB + '/settings', { waitUntil: 'networkidle' });
  await p.waitForSelector('.settings__block', { timeout: 15000 });
  m[`settings${w}`] = await p.evaluate(() => ({
    blocks: document.querySelectorAll('.settings__block').length,
    fieldW: Math.round(document.querySelector('.settings__block input')?.getBoundingClientRect().width ?? 0),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  await p.screenshot({ path: `/workspace/sahl/screenshots/settings-${w}.png`, clip: { x: 0, y: 0, width: w, height: Math.min(1100, w === 390 ? 1000 : 1100) } });
  await ctx.close();
}
// the order form itself, before submitting
for (const w of [1440, 390]) {
  const { ctx, p } = await session(w);
  await p.goto(WEB + '/offers', { waitUntil: 'networkidle' });
  const href = await p.locator('.catalog__tile').first().getAttribute('href');
  await p.goto(WEB + href, { waitUntil: 'networkidle' });
  await p.waitForSelector('.booking', { timeout: 15000 });
  await p.locator('.booking').scrollIntoViewIfNeeded();
  await p.waitForTimeout(300);
  m[`order${w}`] = await p.evaluate(() => ({
    fields: [...document.querySelectorAll('.booking input, .booking select, .booking textarea, .booking button')].map((el) => Math.round(el.getBoundingClientRect().width)),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  await p.screenshot({ path: `/workspace/sahl/screenshots/order-form-${w}.png` });
  await ctx.close();
}
console.log(JSON.stringify(m, null, 1));
console.log('errors', errs);
await b.close();

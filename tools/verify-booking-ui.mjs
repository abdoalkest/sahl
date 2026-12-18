import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function session(w, signIn) {
  const ctx = await b.newContext({ viewport: { width: w, height: 950 }, deviceScaleFactor: 2, locale: 'ar-EG' });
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
const report = {};
{
  const { ctx, p } = await session(1440, false);
  await p.goto(WEB + '/housing', { waitUntil: 'networkidle' });
  const href = await p.locator('.catalog__tile').first().getAttribute('href');
  await p.goto(WEB + href, { waitUntil: 'networkidle' });
  await p.waitForSelector('.booking', { timeout: 15000 });
  report.signedOutTitle = await p.locator('.booking__title').innerText();
  await p.screenshot({ path: '/workspace/sahl/screenshots/booking-out-1440.png' });
  await ctx.close();
}
{
  const { ctx, p } = await session(1440, true);
  await p.goto(WEB + '/offers', { waitUntil: 'networkidle' });
  const href = await p.locator('.catalog__tile').first().getAttribute('href');
  await p.goto(WEB + href, { waitUntil: 'networkidle' });
  await p.waitForSelector('.booking', { timeout: 15000 });
  await p.locator('input[name="quantity"]').fill('2');
  report.total = await p.locator('.booking__grand dd').innerText().catch(() => null);
  await p.locator('.booking button[type="submit"]').click();
  await p.waitForSelector('.booking--done, .booking__conflict', { timeout: 20000 });
  report.orderRef = await p.locator('.booking__ref strong').innerText().catch(() => null);
  report.orderConflict = await p.locator('.booking__conflict').innerText().catch(() => null);
  await p.screenshot({ path: '/workspace/sahl/screenshots/booking-done-1440.png' });
  report.doneMeasure = await p.evaluate(() => {
    const panel = document.querySelector('.booking');
    const r = panel?.getBoundingClientRect();
    const ps = [...document.querySelectorAll('.booking p, .booking dd, .booking dt, .booking label')];
    return { panelW: Math.round(r?.width ?? 0), widest: Math.round(ps.reduce((a, el) => Math.max(a, el.getBoundingClientRect().width), 0)), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
  });
  await ctx.close();
}
{
  const { ctx, p } = await session(390, true);
  await p.goto(WEB + '/housing', { waitUntil: 'networkidle' });
  const href = await p.locator('.catalog__tile').first().getAttribute('href');
  await p.goto(WEB + href, { waitUntil: 'networkidle' });
  await p.waitForSelector('.booking', { timeout: 15000 });
  report.phoneFields = await p.evaluate(() => {
    const fields = [...document.querySelectorAll('.booking input, .booking textarea, .booking select, .booking button')];
    return { widths: fields.map((el) => Math.round(el.getBoundingClientRect().width)), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
  });
  await p.locator('.booking').scrollIntoViewIfNeeded();
  await p.screenshot({ path: '/workspace/sahl/screenshots/booking-housing-390.png' });
  await ctx.close();
}
console.log(JSON.stringify(report, null, 1));
console.log('errors', errs);
await b.close();

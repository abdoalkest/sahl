import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function login(email, pass, locale = 'ar') {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: locale === 'ar' ? 'ar-EG' : 'en-GB' });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
  await p.getByLabel(/البريد|Email/i).fill(email);
  await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(pass);
  await p.getByRole('button', { name: /دخول|Sign in/i }).click();
  await p.waitForURL(/dashboard/, { timeout: 20000 });
  return { ctx, p };
}
const out = {};
// provider confirms
const owner = await login('koshary.dash@example.test', 'Tanta2026student');
await owner.p.goto(WEB + '/dashboard/restaurant', { waitUntil: 'networkidle' });
await owner.p.waitForSelector('#reservations, .ops__empty', { timeout: 20000 });
out.providerRows = await owner.p.locator('#reservations .ops__row').count();
await owner.p.locator('#reservations .ops__row').first().scrollIntoViewIfNeeded();
await owner.p.screenshot({ path: '/workspace/sahl/screenshots/ops-reservations-1440.png', fullPage: false });
const confirmBtn = owner.p.locator('#reservations button', { hasText: 'أكّد' }).first();
if (await confirmBtn.count()) { await confirmBtn.click(); await owner.p.waitForTimeout(2500); }
out.notice = await owner.p.locator('.ops__notice, [role="status"]').first().innerText().catch(() => null);
out.providerRowsAfter = await owner.p.locator('#reservations .ops__row').count();
await owner.ctx.close();
// student sees it
const student = await login('student.dash@example.test', 'Tanta2026student');
await student.p.goto(WEB + '/dashboard/student', { waitUntil: 'networkidle' });
await student.p.waitForSelector('.day__hello', { timeout: 20000 });
out.studentSection = await student.p.locator('.day__h2', { hasText: 'حجوزات الترابيزات' }).count();
out.studentRows = await student.p.evaluate(() => [...document.querySelectorAll('.day__item')].map((el) => el.innerText.replace(/\n/g, ' | ')).slice(0, 6));
await student.p.evaluate(async () => {
  const step = Math.round(window.innerHeight * 0.6);
  for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
  window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300));
});
await student.p.screenshot({ path: '/workspace/sahl/screenshots/student-reservations-1440.png', fullPage: true });
out.metrics = await student.p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
await student.ctx.close();
console.log(JSON.stringify({ ...out, errors: errs }, null, 1));
await b.close();

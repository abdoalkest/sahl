import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [locale, lang] of [['ar','ar-EG'],['en','en-GB']]) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, locale: lang });
  await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
  const p = await ctx.newPage();
  await p.goto('http://127.0.0.1:5173/login', { waitUntil: 'networkidle' });
  await p.getByLabel(/البريد|Email/i).fill('student.dash@example.test');
  await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill('Tanta2026student');
  await p.getByRole('button', { name: /دخول|Sign in/i }).click();
  await p.waitForURL(/dashboard/, { timeout: 20000 });
  await p.goto('http://127.0.0.1:5173/dashboard/student', { waitUntil: 'networkidle' });
  await p.waitForSelector('.day__hello', { timeout: 20000 });
  await p.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.6);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
    window.scrollTo(0, 0); await new Promise((r) => setTimeout(r, 300));
  });
  const m = await p.evaluate(() => ({
    arabicInEn: 0,
    latinInAr: (document.body.innerText.match(/[A-Za-z]{4,}/g) ?? []).slice(0, 6),
    rows: [...document.querySelectorAll('.day__item')].map((el) => el.innerText.replace(/\n/g, ' · ')),
    sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
  }));
  console.log(locale, JSON.stringify(m));
  await p.screenshot({ path: `/workspace/sahl/screenshots/student-res-${locale}.png`, fullPage: true });
  await ctx.close();
}
await b.close();

import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
const m = {};
for (const [locale, lang] of [['ar', 'ar-EG'], ['en', 'en-GB']]) {
  for (const w of [1440, 834, 390]) {
    const ctx = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 }, deviceScaleFactor: 2, locale: lang, isMobile: w < 700, hasTouch: w < 700 });
    await ctx.addInitScript((l) => localStorage.setItem('sahl.locale', l), locale);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(`${locale}${w}: ${e}`));
    p.on('console', (msg) => { if (msg.type() === 'error') errs.push(`${locale}${w}: ${msg.text()}`); });
    if (locale === 'ar') {
      await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
      await p.getByLabel(/البريد|Email/i).fill('student.dash@example.test');
      await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill('Tanta2026student');
      await p.getByRole('button', { name: /دخول|Sign in/i }).click();
      await p.waitForURL(/dashboard/, { timeout: 20000 });
    }
    await p.goto(WEB + '/services', { waitUntil: 'networkidle' });
    await p.waitForTimeout(400);
    m[`head-${locale}-${w}`] = await p.evaluate(() => {
      const bar = document.querySelector('.sahl-header');
      const kids = [...(bar?.querySelectorAll('.sahl-header__actions > *, .sahl-header__nav > *') ?? [])]
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => ({ t: (el.textContent ?? '').trim().slice(0, 12), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }));
      return {
        barH: Math.round(bar?.getBoundingClientRect().height ?? 0),
        langInHeader: !!document.querySelector('.sahl-lang, .s6__lang'),
        kids,
        sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
        dir: document.documentElement.dir,
      };
    });
    await p.screenshot({ path: `/workspace/sahl/screenshots/head-${locale}-${w}.png`, clip: { x: 0, y: 0, width: w, height: w === 390 ? 300 : 220 } });
    if (w === 1440 && locale === 'ar') {
      await p.goto(WEB + '/settings', { waitUntil: 'networkidle' });
      await p.waitForTimeout(600);
      await p.screenshot({ path: `/workspace/sahl/screenshots/profile-${locale}-1440.png`, clip: { x: 0, y: 0, width: w, height: 900 } });
    }
    if (w === 1440 && locale === 'en') {
      await p.goto(WEB + '/login', { waitUntil: 'networkidle' });
      await p.getByLabel(/Email/i).fill('student.dash@example.test');
      await p.getByLabel(/Password/i).fill('Tanta2026student');
      await p.getByRole('button', { name: /Sign in/i }).click();
      await p.waitForURL(/dashboard/, { timeout: 20000 });
      await p.goto(WEB + '/settings', { waitUntil: 'networkidle' });
      await p.waitForTimeout(600);
      await p.screenshot({ path: `/workspace/sahl/screenshots/profile-en-1440.png`, clip: { x: 0, y: 0, width: w, height: 900 } });
    }
    await ctx.close();
  }
}
console.log(JSON.stringify(m, null, 1));
console.log('errors', errs);
await b.close();

import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const PASSWORD = 'Tanta2026student';
const ROLES = [
  { key: 'driver', email: 'driver.dash@example.test', path: '/dashboard/driver' },
  { key: 'property', email: 'owner.dash@example.test', path: '/dashboard/property' },
  { key: 'restaurant', email: 'koshary.dash@example.test', path: '/dashboard/restaurant' },
  { key: 'admin', email: 'admin.neon@sahl.test', path: '/dashboard/admin' },
];
const only = process.argv.slice(2);
const list = only.length ? ROLES.filter((r) => only.includes(r.key)) : ROLES;
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const out = [];
for (const role of list) {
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
    page.on('pageerror', (e) => errors.push(`${role.key}-${w}: ${String(e)}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${role.key}-${w}: console ${m.text()}`); });
    await page.goto(`${WEB}/login`);
    await page.getByLabel(/البريد|Email/i).fill(role.email);
    await page.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
    await page.getByRole('button', { name: /دخول|Sign in/i }).click();
    try {
      await page.waitForURL(/dashboard/, { timeout: 15000 });
    } catch {
      errors.push(`${role.key}: sign-in did not reach a dashboard`);
    }
    await page.goto(WEB + role.path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const doc = document.documentElement;
      const overflow = [...document.querySelectorAll('.ops *')]
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && (r.right > doc.clientWidth + 1 || r.left < -1);
        })
        .map((el) => `${el.className || el.tagName}`);
      return {
        sw: doc.scrollWidth,
        cw: doc.clientWidth,
        h: doc.scrollHeight,
        overflow: overflow.slice(0, 6),
        name: document.querySelector('.ops__name')?.textContent?.trim() ?? '',
        rows: document.querySelectorAll('.ops__row').length,
        figs: [...document.querySelectorAll('.ops__figvalue')].map((e) => e.textContent?.trim() ?? ''),
        empty: document.querySelectorAll('.ops__empty').length,
      };
    });
    await page.screenshot({ path: `/workspace/sahl/screenshots/ops-${role.key}-ar-${w}.png`, fullPage: true });
    out.push({ role: role.key, w, ...m });
    console.log(JSON.stringify({ role: role.key, w, ...m }));
    await ctx.close();
  }
}
await browser.close();
console.log('errors', JSON.stringify(errors));

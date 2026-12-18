import { chromium } from 'playwright-core';

const WEB = 'http://127.0.0.1:5173';
const PASSWORD = 'Tanta2026student';
const email = process.argv[2] ?? 'admin.neon@sahl.test';
const path = process.argv[3] ?? '/dashboard/admin';
const name = process.argv[4] ?? 'admin';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });

// one sign-in, then reuse the cookie jar for every width
const loginCtx = await browser.newContext({ locale: 'ar-EG' });
const lp = await loginCtx.newPage();
await lp.goto(`${WEB}/login`);
await lp.getByLabel(/البريد|Email/i).fill(email);
await lp.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
await lp.getByRole('button', { name: /دخول|Sign in/i }).click();
let ok = true;
try {
  await lp.waitForURL(/dashboard/, { timeout: 20000 });
} catch {
  ok = false;
}
const state = await loginCtx.storageState();
console.log(JSON.stringify({ signedIn: ok }));
await loginCtx.close();
if (!ok) {
  await browser.close();
  process.exit(2);
}

for (const [w, h] of [[390, 844], [834, 1112], [1440, 900]]) {
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 2,
    isMobile: w < 700,
    hasTouch: w < 700,
    locale: 'ar-EG',
    storageState: state,
  });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(WEB + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/workspace/sahl/screenshots/all-${name}-${w}.png`, fullPage: true });
  console.log(JSON.stringify({ name, w, h: await page.evaluate(() => document.body.scrollHeight), errors }));
  await ctx.close();
}

await browser.close();

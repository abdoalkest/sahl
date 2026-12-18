import { chromium } from 'playwright-core';

const WEB = 'http://127.0.0.1:5173';
const PASSWORD = 'Tanta2026student';

const PUBLIC = [
  ['services', '/services'],
  ['housing', '/housing'],
  ['transport', '/transport'],
  ['study', '/study-spots'],
  ['offers', '/offers'],
  ['about', '/about'],
  ['faq', '/faq'],
  ['contact', '/contact'],
  ['privacy', '/privacy'],
  ['login', '/login'],
  ['register', '/register'],
  ['notfound', '/this-page-does-not-exist'],
];

const AUTH = [
  ['student', '/dashboard/student', 'student.dash@example.test'],
  ['driver', '/dashboard/driver', 'driver.dash@example.test'],
  ['property', '/dashboard/property', 'owner.dash@example.test'],
  ['restaurant', '/dashboard/restaurant', 'koshary.dash@example.test'],
  ['admin', '/dashboard/admin', 'admin.neon@sahl.test'],
  ['verify', '/dashboard/verification', 'driver.dash@example.test'],
];

const DETAIL = [['housing-detail', '/housing']];
const WIDTHS = [
  [390, 844],
  [834, 1112],
  [1440, 900],
];
const only = process.argv.slice(2);
const pick = (n) => !only.length || only.includes(n);

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];

async function shoot(name, path, width, height, email) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: width < 700,
    hasTouch: width < 700,
    locale: 'ar-EG',
  });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${name}-${width}: ${String(e)}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${name}-${width}: console ${m.text()}`);
  });
  if (email) {
    await page.goto(`${WEB}/login`);
    await page.getByLabel(/البريد|Email/i).fill(email);
    await page.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
    await page.getByRole('button', { name: /دخول|Sign in/i }).click();
    try {
      await page.waitForURL(/dashboard/, { timeout: 20000 });
    } catch {
      errors.push(`${name}: sign-in did not reach a dashboard`);
    }
  }
  await page.goto(WEB + path, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.7);
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 70));
    }
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 200));
  });
  const info = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > doc.clientWidth + 1 || r.left < -1);
      })
      .map((el) => `${el.className || el.tagName}`)
      .slice(0, 5);
    const broken = [...document.querySelectorAll('img')]
      .filter((img) => img.complete && img.naturalWidth === 0)
      .map((img) => img.currentSrc.split('/').pop());
    return { sw: doc.scrollWidth, cw: doc.clientWidth, h: doc.scrollHeight, overflow, broken };
  });
  await page.screenshot({ path: `/workspace/sahl/screenshots/all-${name}-${width}.png`, fullPage: true });
  console.log(JSON.stringify({ name, width, ...info }));
  await ctx.close();
}

for (const [name, path] of PUBLIC) {
  if (!pick(name)) continue;
  for (const [w, h] of WIDTHS) await shoot(name, path, w, h);
}

for (const [name, list] of DETAIL) {
  if (!pick(name)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ar-EG' });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await ctx.newPage();
  await page.goto(WEB + list, { waitUntil: 'networkidle' });
  const href = await page.evaluate(() => document.querySelector('a[href*="/housing/"]')?.getAttribute('href') ?? '');
  await ctx.close();
  if (!href) {
    errors.push('housing-detail: no listing link found');
    continue;
  }
  for (const [w, h] of WIDTHS) await shoot(name, href, w, h);
}

for (const [name, path, email] of AUTH) {
  if (!pick(name)) continue;
  for (const [w, h] of WIDTHS) await shoot(name, path, w, h, email);
}

await browser.close();
console.log('errors', JSON.stringify(errors));

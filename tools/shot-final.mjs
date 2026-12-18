import { chromium } from 'playwright-core';
const WEB = 'http://127.0.0.1:5173';
const PASSWORD = 'Tanta2026student';
const PUB = [['housing', '/housing'], ['offers', '/offers'], ['login', '/login']];
const AUTH = [
  ['driver', '/dashboard/driver', 'driver.dash@example.test'],
  ['restaurant', '/dashboard/restaurant', 'koshary.dash@example.test'],
  ['property', '/dashboard/property', 'owner.dash@example.test'],
];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function snap(ctx, name) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${name}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(`${name}: ${m.text()}`); });
  await p.goto(WEB + (name.startsWith('x') ? '/' : ''), { waitUntil: 'domcontentloaded' }).catch(() => {});
  return p;
}
async function shoot(page, name) {
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.7);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 200));
  });
  const info = await page.evaluate(() => {
    const d = document.documentElement;
    const cols = [...document.querySelectorAll('.s6__action, .result-card__title, .ops__rowtitle, .ops__name')].map((el) => {
      const r = el.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(el).lineHeight) || 1;
      return { w: Math.round(r.width), lines: Math.max(1, Math.round(r.height / lh)) };
    });
    const darkOnGreen = [...document.querySelectorAll('.ops__anchor, .s6__band, .s6__figures, .s6__stats')]
      .flatMap((box) => [...box.querySelectorAll('*')])
      .filter((el) => {
        const c = getComputedStyle(el).color;
        const m = c.match(/\d+/g);
        if (!m) return false;
        const [r, g, bl] = m.map(Number);
        return el.textContent.trim() && r < 90 && g < 110 && bl < 100;
      })
      .map((el) => el.className || el.tagName).slice(0, 5);
    const doubleBorder = [...document.querySelectorAll('.sahl-input')].filter((w) => {
      const inner = w.querySelector('input, select, textarea');
      if (!inner) return false;
      const cs = getComputedStyle(inner);
      return cs.borderTopWidth !== '0px' || cs.borderBottomWidth !== '0px';
    }).length;
    return { sw: d.scrollWidth, cw: d.clientWidth, h: document.body.scrollHeight, cols: cols.slice(0, 6), darkOnGreen, doubleBorder };
  });
  await page.screenshot({ path: `/workspace/sahl/screenshots/final-${name}-1440.png`, fullPage: true });
  console.log(JSON.stringify({ name, ...info }));
}
for (const [name, path] of PUB) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  await p.goto(WEB + path, { waitUntil: 'networkidle' });
  await shoot(p, name);
  await ctx.close();
}
for (const [name, path, email] of AUTH) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: 'ar-EG' });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const p = await ctx.newPage();
  await p.goto(`${WEB}/login`);
  await p.getByLabel(/البريد|Email/i).fill(email);
  await p.getByLabel(/كلمة السر|كلمة المرور|Password/i).fill(PASSWORD);
  await p.getByRole('button', { name: /دخول|Sign in/i }).click();
  try { await p.waitForURL(/dashboard/, { timeout: 20000 }); } catch { errs.push(`${name}: no dashboard`); }
  await p.goto(WEB + path, { waitUntil: 'networkidle' });
  await shoot(p, name);
  await ctx.close();
}
await b.close();
console.log('errors', JSON.stringify(errs));

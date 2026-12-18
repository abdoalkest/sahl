import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar-EG' });
await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:5173/');
await page.locator('.v3-join').scrollIntoViewIfNeeded();
await page.waitForTimeout(400);

const result = await page.evaluate(() => {
  const parse = (c) => (c.match(/[\d.]+/g) || []).slice(0, 4).map(Number);
  const lum = ([r, g, b]) => {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const bgOf = (el) => {
    let node = el;
    while (node) {
      const bg = getComputedStyle(node).backgroundColor;
      const parts = parse(bg);
      if (parts.length === 4 && parts[3] > 0.5) return parts;
      if (parts.length === 3) return parts;
      node = node.parentElement;
    }
    return [255, 255, 255];
  };
  const buttons = [...document.querySelectorAll('.v3-join__actions a, .v3-join__actions button')];
  return buttons.map((el) => {
    const fg = parse(getComputedStyle(el).color);
    const bg = bgOf(el);
    const l1 = lum(fg);
    const l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return { text: (el.textContent || '').trim(), ratio: Math.round(ratio * 100) / 100, fg, bg };
  });
});

console.log(JSON.stringify(result, null, 2));
await page.locator('.v3-join').screenshot({ path: 'screenshots/v3-join-390.png' });
for (const item of result) assert.ok(item.ratio >= 4.5, `${item.text} contrast ${item.ratio} is below 4.5`);
await browser.close();
console.log(JSON.stringify({ ok: true }));

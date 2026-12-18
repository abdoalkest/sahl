import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 834, height: 800 } });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(() => {
  const el = document.querySelector('.sahl-search');
  const cs = el ? getComputedStyle(el) : null;
  return {
    mq700: matchMedia('(min-width: 700px)').matches,
    mq1080: matchMedia('(min-width: 1080px)').matches,
    exists: !!el,
    cls: el?.className,
    display: cs?.display,
    rects: el?.getClientRects().length,
    parentDisplay: el?.parentElement ? getComputedStyle(el.parentElement).display : null,
    parentCls: el?.parentElement?.className,
  };
})));
await b.close();

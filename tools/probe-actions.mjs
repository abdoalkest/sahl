import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
for (const [w, h] of [[360, 800], [390, 844], [834, 1112], [1440, 900]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: 'ar-EG', isMobile: w < 700 });
  await ctx.addInitScript(() => localStorage.setItem('sahl.locale', 'ar'));
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.7);
    for (let y = 0; y < document.body.scrollHeight; y += step) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    window.scrollTo(0, 0);
    await new Promise(r => setTimeout(r, 200));
  });
  const rows = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.s6__action')];
    const section = document.querySelector('.s6__actions');
    return {
      sectionWidth: section ? Math.round(section.getBoundingClientRect().width) : 0,
      cards: cards.map((card) => {
        const title = card.querySelector('.s6__actiontitle');
        const text = card.querySelector('.s6__actiontext');
        const t = title.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(title).lineHeight) || 1;
        return {
          card: Math.round(card.getBoundingClientRect().width),
          title: Math.round(t.width),
          titleLines: Math.max(1, Math.round(t.height / lh)),
          textWidth: Math.round(text.getBoundingClientRect().width),
          textHeight: Math.round(text.getBoundingClientRect().height),
        };
      }),
    };
  });
  await page.screenshot({ path: `/workspace/sahl/screenshots/home6-ar-${w}.png`, fullPage: true });
  console.log(JSON.stringify({ w, ...rows }));
  await ctx.close();
}
await browser.close();

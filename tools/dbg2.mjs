import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 834, height: 800 } });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5173/services', { waitUntil: 'networkidle' });
await p.waitForTimeout(600);
console.log(JSON.stringify(await p.evaluate(() => {
  const hits = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    const walk = (list, media) => {
      for (const rule of list) {
        if (rule.type === CSSRule.MEDIA_RULE) walk(rule.cssRules, rule.conditionText);
        else if (rule.selectorText && rule.selectorText.includes('sahl-search') && /display/.test(rule.cssText)) {
          hits.push({ media: media ?? null, sel: rule.selectorText, css: rule.cssText.slice(0, 120), matches: media ? matchMedia(media).matches : true, href: sheet.href ? sheet.href.split('/').pop() : 'inline', owner: sheet.ownerNode?.tagName });
        }
      }
    };
    walk(rules, null);
  }
  return { hits, sheets: [...document.styleSheets].map((s) => (s.href ? s.href.split('/').pop() : 'inline-' + s.ownerNode?.tagName)) };
})));
await b.close();

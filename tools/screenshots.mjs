/**
 * Visual verification: renders the app in a real Chrome and writes full-page
 * screenshots, plus a machine check of direction, font and horizontal overflow
 * for every shot. A screenshot nobody looked at proves nothing, so the summary
 * it prints is meant to be read alongside the images.
 *
 * Usage: node tools/screenshots.mjs   (CHROME_PATH, BASE_URL, OUT_DIR override)
 */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';

const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.env.OUT_DIR ?? 'screenshots';

const SHOTS = [
  ...['student','driver','property','restaurant','admin'].flatMap(role => ['ar','en'].map(locale => ({name:`shell-${role}-${locale}`,path:`/dashboard/${role}`,locale,width:1180,height:820}))),
  { name: 'home-ar-390', path: '/', locale: 'ar', width: 390, height: 844 },
  { name: 'home-ar-768', path: '/', locale: 'ar', width: 768, height: 1024 },
  { name: 'home-ar-1440', path: '/', locale: 'ar', width: 1440, height: 900 },
  { name: 'home-en-390', path: '/', locale: 'en', width: 390, height: 844 },
  { name: 'home-en-768', path: '/', locale: 'en', width: 768, height: 1024 },
  { name: 'home-en-1440', path: '/', locale: 'en', width: 1440, height: 900 },
  { name: 'design-ar-1440', path: '/design', locale: 'ar', width: 1440, height: 900 },
  { name: 'design-en-1440', path: '/design', locale: 'en', width: 1440, height: 900 },
  { name: 'dashboard-student-ar-1440', path: '/dashboard/student', locale: 'ar', width: 1440, height: 900 },
  { name: 'dashboard-restaurant-en-1440', path: '/dashboard/restaurant', locale: 'en', width: 1440, height: 900 },
  { name: 'dashboard-admin-ar-390', path: '/dashboard/admin', locale: 'ar', width: 390, height: 844 },
];

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--font-render-hinting=none', '--hide-scrollbars'],
});

const results = [];
for (const shot of SHOTS) {
  const context = await browser.newContext({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: 1,
    locale: shot.locale === 'ar' ? 'ar-EG' : 'en-GB',
  });
  await context.addInitScript((locale) => {
    window.localStorage.setItem('sahl.locale', locale);
  }, shot.locale);

  const page = await context.newPage();
  const consoleErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(String(error)));

  await page.goto(`${BASE}${shot.path}`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);

  const checks = await page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    const style = window.getComputedStyle(body);
    return {
      lang: root.lang,
      dir: root.dir,
      bodyFont: style.fontFamily.split(',')[0]?.replace(/"/g, ''),
      overflowX: root.scrollWidth - root.clientWidth,
      docHeight: root.scrollHeight,
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    };
  });

  const file = `${OUT}/${shot.name}.png`;
  await page.screenshot({ path: file, fullPage: true });
  if (shot.path === '/') {
    await page.screenshot({path: `${OUT}/${shot.name}-hero.png`});
  }
  if (shot.path === '/design') {
    for (const [index, section] of (await page.locator('.ds-section').all()).entries()) {
      if (index >= 5) await section.screenshot({path:`${OUT}/${shot.name}-component-${index}.png`, timeout:5000});
    }
    await page.getByRole('button', {name:'Open modal'}).click();
    await page.getByRole('dialog').screenshot({path:`${OUT}/${shot.name}-modal.png`});
    await page.keyboard.press('Escape');
    if (await page.locator('dialog').evaluate(el => el.open)) throw new Error('Escape did not close modal');
  }
  results.push({ shot: shot.name, file, ...checks, consoleErrors });
  await context.close();
}

await browser.close();
console.log(JSON.stringify(results, null, 2));
if (results.some(r => r.overflowX || r.consoleErrors.length || r.dir !== (r.lang === 'ar' ? 'rtl' : 'ltr'))) process.exitCode = 1;

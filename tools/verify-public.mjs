import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
const browser = await chromium.launch({executablePath:process.env.CHROME_PATH??'/usr/bin/google-chrome',args:['--no-sandbox']});
const base=process.env.BASE_URL??'http://127.0.0.1:5173';
const output=process.env.OUT_DIR??'screenshots';
await mkdir(output,{recursive:true});
const routes=['/about','/services','/transport','/housing','/study-spots','/offers','/faq','/contact','/privacy','/terms','/transport-policy','/payment-policy','/ai'];
const detailRoutes=['/transport','/housing','/study-spots','/offers'];
const results=[];
for (const locale of ['ar','en']) {
  const page=await browser.newPage({viewport:{width:390,height:844},locale:locale==='ar'?'ar-EG':'en-GB'});
  await page.addInitScript(l=>localStorage.setItem('sahl.locale',l),locale);
  const error=[]; page.on('pageerror',e=>error.push(String(e)));
  const navigate=async path=>{await page.goto(base+path);await page.locator('h1').waitFor();await page.evaluate(()=>document.fonts.ready);};
  const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
  for (const width of [390,768,1440]){
    await page.setViewportSize({width,height:width===768?1024:900});
    await navigate('/'); await page.locator('.campus__service').first().waitFor();
    assert.equal(await page.locator('.campus__service').count(),4);
    assert.equal(await page.evaluate(()=>document.documentElement.dir),locale==='ar'?'rtl':'ltr');
    await noOverflow();
    const box=await page.locator('.hero').boundingBox();
    await page.setViewportSize({width,height:Math.ceil(box.y+box.height)});
    await page.screenshot({path:`${output}/home-v2-${locale}-${width}.png`});
  }
  await page.setViewportSize({width:390,height:844});
  for(const route of routes){
    await navigate(route);await noOverflow();
    if(detailRoutes.includes(route)) await page.locator('.catalog .sahl-empty').waitFor();
    await page.screenshot({path:`${output}/section5-${locale}-${route.slice(1)}.png`});
    results.push({locale,route,title:await page.locator('h1').textContent()});
  }
  for(const route of detailRoutes){await navigate(`${route}/unlisted001`);await page.locator('.catalog .sahl-empty').waitFor();await noOverflow();}
  await navigate('/');
  await page.locator('#hero-search').fill('verification-term');
  await page.locator('.hero__search button[type=submit]').click();
  await page.waitForURL(/housing\?q=verification-term/);
  await page.locator('.catalog .sahl-empty').waitFor();
  assert.equal(await page.locator('input[name=q]').inputValue(),'verification-term');
  await navigate('/offers');await page.locator('.catalog nav button').nth(1).click();
  await page.waitForURL(/kind=FOOD/);await page.locator('.catalog .sahl-empty').waitFor();
  await navigate('/faq');await page.locator('summary').first().click();assert.equal(await page.locator('details[open]').count(),1);
  await navigate('/restaurants');assert.ok(!(await page.locator('.catalog__form').count()));
  assert.deepEqual(error,[]);await page.close();
}
await browser.close();
console.log(JSON.stringify(results,null,2));

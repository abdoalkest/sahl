import { chromium } from 'playwright-core';
const WEB='http://127.0.0.1:5173';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const ctx=await b.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2,locale:'ar-EG',reducedMotion:'reduce'});
await ctx.addInitScript(()=>localStorage.setItem('sahl.locale','ar'));
const p=await ctx.newPage();
await p.goto(WEB+'/',{waitUntil:'networkidle'});
await p.waitForTimeout(500);
const info=await p.evaluate(()=>{
  const m=document.querySelector('.hp__marquee');
  const t=document.querySelector('.hp__track');
  const cs=getComputedStyle(t);
  return {anim:cs.animationName, scrollW:m.scrollWidth, clientW:m.clientWidth, overflowX:getComputedStyle(m).overflowX, imgs:document.querySelectorAll('img').length};
});
console.log(JSON.stringify(info));
const box=await p.evaluate(()=>{const m=document.querySelector('.hp__marquee');m.scrollIntoView({block:'center'});return 1;});
await p.waitForTimeout(400);
await p.screenshot({path:'/workspace/sahl/screenshots/reduce-strip.png'});
await b.close();

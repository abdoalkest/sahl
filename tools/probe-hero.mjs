import { chromium } from 'playwright-core';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
for (const [w,h] of [[390,844],[1440,900]]) {
  const ctx=await b.newContext({viewport:{width:w,height:h},isMobile:w<700,hasTouch:w<700,deviceScaleFactor:2});
  const p=await ctx.newPage();
  await p.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
  await p.waitForTimeout(500);
  const m=await p.evaluate(()=>{
    const hero=document.querySelector('.hp__hero');
    const inner=document.querySelector('.hp__heroinner');
    const cs=getComputedStyle(hero);
    const hr=hero.getBoundingClientRect(), ir=inner.getBoundingClientRect();
    return {heroH:Math.round(hr.height),heroTop:Math.round(hr.top),minH:cs.minHeight,align:cs.alignItems,innerTop:Math.round(ir.top),innerH:Math.round(ir.height),vh:window.innerHeight,svh:CSS.supports('height','100svh')};
  });
  console.log(w,JSON.stringify(m));
  await ctx.close();
}
await b.close();

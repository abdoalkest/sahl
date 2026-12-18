import { chromium } from 'playwright-core';
const WEB='http://127.0.0.1:5173';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const errs=[];
for (const [w,h,name] of [[390,844,'ar-390'],[834,1112,'ar-834'],[1440,900,'ar-1440']]) {
  const ctx=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,isMobile:w<700,hasTouch:w<700,locale:'ar-EG'});
  await ctx.addInitScript(()=>localStorage.setItem('sahl.locale','ar'));
  const p=await ctx.newPage();
  p.on('pageerror',e=>errs.push(String(e)));
  p.on('console',m=>{if(m.type()==='error')errs.push('console '+m.text());});
  await p.goto(WEB+'/',{waitUntil:'networkidle'});
  await p.waitForTimeout(600);
  // first screen before any scroll, so a held/parallaxed hero cannot be caught mid-flight
  await p.screenshot({path:`/workspace/sahl/screenshots/home4-${name}-first.png`});
  // scroll through so the reveals fire, then back to top
  await p.evaluate(async()=>{const step=window.innerHeight*0.8;for(let y=0;y<document.body.scrollHeight;y+=step){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,120));}window.scrollTo(0,0);});
  await p.evaluate(()=>window.dispatchEvent(new Event('scroll')));
  await p.waitForTimeout(900);
  const m=await p.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,h:document.documentElement.scrollHeight,hero:document.querySelector('.hp__title')?.textContent}));
  await p.screenshot({path:`/workspace/sahl/screenshots/home4-${name}.png`,fullPage:true});
  console.log(JSON.stringify({name,...m}));
  await ctx.close();
}
await b.close();
console.log('errors',JSON.stringify(errs));

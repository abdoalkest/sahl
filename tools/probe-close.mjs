import { chromium } from 'playwright-core';
const b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const ctx=await b.newContext({viewport:{width:1440,height:900},locale:'ar-EG'});
await ctx.addInitScript(()=>localStorage.setItem('sahl.locale','ar'));
const p=await ctx.newPage();
const bad=[]; p.on('response',r=>{if(r.status()>=400) bad.push(r.status()+' '+r.url());});
await p.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle'});
await p.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
await p.waitForTimeout(1200);
const info=await p.evaluate(()=>{
  const img=document.querySelector('.hp__closeimg img');
  const sec=document.querySelector('.hp__close');
  const cs=img?getComputedStyle(img):null;
  return {src:img?.getAttribute('src'), complete:img?.complete, nw:img?.naturalWidth, nh:img?.naturalHeight,
    w:img?.clientWidth, h:img?.clientHeight, op:cs?.opacity, disp:cs?.display, secH:sec?.getBoundingClientRect().height,
    zAfter:getComputedStyle(sec,'::after').background.slice(0,60)};
});
console.log(JSON.stringify(info));
console.log('bad', JSON.stringify(bad.slice(0,5)));
await p.screenshot({path:'/tmp/close-check.png'});
await b.close();

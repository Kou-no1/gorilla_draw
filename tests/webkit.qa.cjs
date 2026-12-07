'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {webkit,devices}=require('playwright');
const root=path.join(__dirname,'..'),out=path.join(root,'qa-output');
const mime={'index.html':'text/html; charset=utf-8','sw.js':'text/javascript; charset=utf-8','manifest.webmanifest':'application/manifest+json','icons/gd-192.png':'image/png','icons/gd-512.png':'image/png'};
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(!url.pathname.startsWith('/gorilla_draw/')){res.writeHead(404);res.end();return;}
  const file=url.pathname.slice('/gorilla_draw/'.length)||'index.html';
  if(!Object.hasOwn(mime,file)){res.writeHead(404);res.end();return;}
  try{const data=await fs.readFile(path.join(root,file));res.writeHead(200,{'Content-Type':mime[file],'Cache-Control':'no-cache'});res.end(data);}catch{res.writeHead(404);res.end();}
});
let checks=0;
const ok=(x,m)=>{assert.ok(x,m);checks++;console.log('PASS '+m);};
const txt=async(p,id)=>(await p.locator('#'+id).textContent()).trim();
async function main(){
  await fs.mkdir(out,{recursive:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+'/gorilla_draw/';
  const browser=await webkit.launch();
  try{
    const ctx=await browser.newContext({...devices['iPhone 13'],locale:'ja-JP',reducedMotion:'reduce',acceptDownloads:true});
    const p=await ctx.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
    await p.goto(url);await p.locator('#modes button').first().waitFor();
    const mode=async i=>p.locator('#modes button').nth(i).tap();
    const number=async(id,n)=>{const l=p.locator('#'+id);await l.fill(String(n));await l.dispatchEvent('change');};
    for(let i=0;i<5;i++){
      await mode(i);
      const size=await p.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
      ok(size.scroll<=size.client+2,'mobile WebKit mode '+(i+1)+' horizontal fit '+size.client+'/'+size.scroll);
    }
    await mode(0);
    await p.locator('#presets button').filter({hasText:/^20$/}).tap();
    await p.locator('#edit').tap();await p.locator('#numbers button').nth(2).tap();await p.locator('#edit').tap();
    await p.locator('#batch-presets button').filter({hasText:/^5人$/}).tap();
    await p.locator('#draw').tap();await p.locator('#result[open]').waitFor();
    ok(await p.locator('#result-batch .person').count()===5,'touch batch result modal');
    await p.locator('#result-back').tap();ok(await txt(p,'drawn')==='5','five results shown');
    const state=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:v2')));
    ok(state.excluded.includes(3)&&!state.history.includes(3)&&new Set(state.history).size===5,'no duplicate or absent draw');
    await p.screenshot({path:path.join(out,'webkit-iphone-draw.png')});
    await mode(1);await p.locator('#group-make').tap();
    const groups=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).groups.groups);
    ok(groups.flat().length===19&&Math.max(...groups.map(x=>x.length))-Math.min(...groups.map(x=>x.length))<=1,'balanced groups');
    await mode(2);await number('seat-rows',4);await number('seat-cols',5);await p.locator('#seat-make').tap();
    const cards=p.locator('#seat-results .seat-card');ok(await cards.count()===20,'seat grid');
    const before=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    await cards.nth(0).tap();await cards.nth(1).tap();
    const after=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    ok(after[0]===before[1]&&after[1]===before[0],'touch seat swap');
    await p.locator('#seat-undo-swap').tap();
    const restored=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    ok(JSON.stringify(restored)===JSON.stringify(before),'seat swap undo');
    await p.screenshot({path:path.join(out,'webkit-iphone-seats.png')});
    await mode(3);await number('card-count',4);await p.locator('#card-make').tap();
    ok(await p.locator('#card-preview .print-bingo-card').count()===4,'bingo cards');
    await mode(4);await p.locator('#rotation-next').tap();
    const rotation=await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).rotation.daily);
    ok(rotation.length===1&&rotation[0].length===2&&!rotation[0].includes(3),'daily duty rotation');
    await p.reload({waitUntil:'domcontentloaded'});await p.locator('#modes button').first().waitFor();
    ok(await txt(p,'drawn')==='5','saved data survives reload');
    await mode(0);await p.locator('#project').tap();ok(await p.locator('#shared').isHidden(),'projection hides controls');
    ok(errors.length===0,'no WebKit runtime errors: '+errors.join(';'));
    await ctx.close();console.log('WebKit mobile emulation QA: '+checks+' checks passed');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());

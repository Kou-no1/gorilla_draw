'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),out=path.join(root,'qa-output');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png'};
const assets=new Set(['index.html','sw.js','manifest.webmanifest','icons/gd-192.png','icons/gd-512.png']);
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const file=url.pathname.replace(/^\/gorilla_draw\//,'')||'index.html';
  if(!url.pathname.startsWith('/gorilla_draw/')||!assets.has(file)){res.writeHead(404);res.end();return;}
  try{const data=await fs.readFile(path.join(root,file));res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache'});res.end(data);}
  catch{res.writeHead(404);res.end();}
});
let checks=0;
const ok=(x,m)=>{assert.ok(x,m);checks++;console.log('PASS '+m);};
async function mode(page,i){await page.locator('#modes button').nth(i).click();}
async function text(page,id){return (await page.locator('#'+id).textContent()).trim();}
async function setNumber(page,id,value){
  const l=page.locator('#'+id);await l.fill(String(value));await l.dispatchEvent('change');
}
async function overflow(page,label){
  const dims=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));
  ok(dims.s<=dims.w+2,label+' no document-level horizontal overflow ('+dims.w+'/'+dims.s+')');
}
async function pdf(page,button,file,expectedPages){
  await page.evaluate(()=>{window.print=()=>{};});
  await page.locator('#'+button).click();
  ok(await page.locator('#print-root .print-page').count()===expectedPages,file+' expected print layout sheets');
  const data=await page.pdf({path:path.join(out,file),preferCSSPageSize:true,printBackground:true});
  const count=(data.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
  ok(count===expectedPages,file+' physical PDF page count '+count);
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
}
async function main(){
  await fs.mkdir(out,{recursive:true});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url='http://127.0.0.1:'+server.address().port+'/gorilla_draw/';
  const browser=await chromium.launch({headless:true});
  try{
    const ctx=await browser.newContext({viewport:{width:1280,height:800},locale:'ja-JP',reducedMotion:'reduce',acceptDownloads:true});
    const page=await ctx.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(url);await page.locator('#modes button').first().waitFor();
    await page.screenshot({path:path.join(out,'desktop-home.png')});
    ok(await page.locator('#modes button').count()===5,'five modes');
    for(const width of [320,375,480,768,1280]){
      await page.setViewportSize({width,height:800});
      for(let i=0;i<5;i++){await mode(page,i);await overflow(page,width+'px mode '+(i+1));}
    }
    await mode(page,0);
    await page.locator('#presets button').filter({hasText:/^100$/}).click();
    await page.locator('#edit').click();await page.locator('#numbers button').nth(2).click();await page.locator('#edit').click();
    await page.locator('#batch-presets button').filter({hasText:/^5人$/}).click();
    await page.locator('#draw').click();await page.locator('#result[open]').waitFor();
    ok(await page.locator('#result-batch .person').count()===5,'batch dialog contains 5 results');
    await page.locator('#result-back').click();ok(await text(page,'drawn')==='5','5 draws persisted');
    const st=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:v2')));
    ok(st.total===100&&st.excluded.includes(3)&&st.history.length===5&&!st.history.includes(3)&&new Set(st.history).size===5,'draw state excludes absent and has no duplicates');
    await mode(page,1);
    await page.locator('#view-groups details summary').click();
    await page.locator('#pair-a').fill('1');await page.locator('#pair-b').fill('2');await page.locator('#pair-add').click();
    await page.locator('#group-make').click();
    const g=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).groups);
    ok(g.groups.flat().length===99&&!g.groups.some(x=>x.includes(1)&&x.includes(2)),'balanced constrained groups');
    await page.locator('#role-make').click();ok(await page.locator('#group-results .role-label').count()>0,'roles visible');
    await pdf(page,'group-print','groups-a4.pdf',1);
    const downloadPromise=page.waitForEvent('download');await page.locator('#group-export').click();const download=await downloadPromise;
    ok(download.suggestedFilename()==='gorilla-groups.csv','CSV download');
    await mode(page,2);
    await setNumber(page,'seat-rows',10);await setNumber(page,'seat-cols',10);
    await page.locator('#view-seats details summary').click();
    await page.locator('#lock-n').fill('1');await page.locator('#lock-row').fill('1');await page.locator('#lock-col').fill('1');await page.locator('#lock-add').click();
    await page.locator('#seat-make').click();
    ok(await page.locator('#seat-results .seat-card').count()===100,'100 seat grid');
    ok(await page.locator('#seat-results .seat-card').first().isDisabled(),'fixed seat disabled');
    let seats=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    ok(seats[0]===1,'fixed seat preserved');
    const movable=page.locator('#seat-results .seat-card');
    await movable.nth(1).click();await movable.nth(2).click();
    let swapped=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    ok(swapped[1]===seats[2]&&swapped[2]===seats[1],'two-click seat swap');
    await page.locator('#seat-undo-swap').click();
    swapped=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).seats.cells);
    ok(swapped.every((n,i)=>n===seats[i]),'seat swap undo');
    await pdf(page,'seat-print','seats-a4.pdf',1);
    await page.setViewportSize({width:320,height:720});await overflow(page,'320px populated 100-seat view');
    await page.screenshot({path:path.join(out,'mobile-seats.png')});
    await page.setViewportSize({width:1280,height:800});
    await page.locator('#project').click();ok(await page.locator('#shared').isHidden()&&await page.locator('#view-seats .teacher-controls').isHidden(),'projection hides teacher settings');
    ok(await page.locator('#seat-results .fixed-label').count()===0,'projection hides fixed labels');
    await page.screenshot({path:path.join(out,'projection-seats.png')});await page.locator('#project').click();
    await mode(page,3);await setNumber(page,'card-count',7);await page.locator('#card-make').click();
    ok(await page.locator('#card-preview .print-bingo-card').count()===4,'card preview');
    await pdf(page,'card-print','bingo-a4.pdf',2);
    await mode(page,4);
    await page.locator('#view-rotation details summary').click();await page.locator('#rotation-absence-grid button').nth(0).click();
    await page.locator('#rotation-next').click();
    const rotation=await page.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:classroom:v1')).rotation.daily);
    ok(rotation.length===1&&!rotation[0].includes(1)&&!rotation[0].includes(3),'rotation-specific absence');
    await mode(page,0);await page.locator('.roster-panel details summary').click();
    await page.locator('#roster-input').fill('TEST_PRIVATE_NAME');await page.locator('#roster-apply').click();await page.locator('#roster-show').click();
    ok(await page.locator('#numbers').innerText().then(t=>t.includes('TEST_PRIVATE_NAME')),'explicit roster display');
    await page.locator('#project').click();ok(!await page.locator('body').innerText().then(t=>t.includes('TEST_PRIVATE_NAME')),'no name in projected visible text');await page.locator('#project').click();
    ok(!await page.evaluate(()=>JSON.stringify(localStorage).includes('TEST_PRIVATE_NAME')),'names not saved');
    await page.locator('#class-picker summary').click();await page.locator('#class-slots button').nth(1).click();
    ok(await text(page,'drawn')==='0','second class independent');
    await page.locator('#class-slots button').nth(0).click();ok(await text(page,'drawn')==='5','first class restored');
    await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller),{},{timeout:30000});
    await ctx.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.locator('#modes button').first().waitFor();
    ok(await text(page,'drawn')==='5','offline reload and state preserved');await ctx.setOffline(false);
    ok(errors.length===0,'no browser runtime errors: '+errors.join(';'));
    await ctx.close();

    // Real Chromium localStorage failure and recovery, isolated from the normal test.
    const failCtx=await browser.newContext({viewport:{width:375,height:812},reducedMotion:'reduce'});
    await failCtx.addInitScript(()=>{
      const write=Storage.prototype.setItem;window.__blockStorage=true;
      Storage.prototype.setItem=function(k,v){if(window.__blockStorage)throw new DOMException('Test quota','QuotaExceededError');return write.call(this,k,v);};
    });
    const p=await failCtx.newPage();p.on('dialog',d=>d.accept());
    await p.goto(url);await p.locator('#save-retry').waitFor();
    await p.locator('#draw').click();await p.locator('#result-back').click();
    await p.locator('#class-picker summary').click();await p.locator('#class-slots button').nth(1).click();await p.locator('#class-slots button').nth(0).click();
    ok(await text(p,'drawn')==='1','quota failure preserves class during switching');
    await p.evaluate(()=>{window.__blockStorage=false;});await p.locator('#save-retry').click();
    ok(await p.locator('#save-retry').isHidden()&&await p.evaluate(()=>JSON.parse(localStorage.getItem('gorilla-draw:v2')).history.length===1),'quota recovery writes data');
    await failCtx.close();
    console.log('Browser QA: '+checks+' checks passed');
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());

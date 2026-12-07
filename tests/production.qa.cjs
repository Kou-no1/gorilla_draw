'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin=new URL('https://manabitane.jp/gorilla_draw/');
const local=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const expected=local.match(/GORILLA DRAW · (v[\d.]+)/)?.[1];
assert.ok(expected,'version marker');
const assets=[
  ['./','text/html',b=>b.toString('utf8').includes('GORILLA DRAW · '+expected)&&b.toString('utf8').includes('bootClassroom')],
  ['./manifest.webmanifest','',b=>{const m=JSON.parse(b.toString('utf8'));return m.start_url==='./'&&m.scope==='./'&&m.icons.length>=2;}],
  ['./sw.js','javascript',b=>b.toString('utf8').includes(expected)&&b.toString('utf8').includes('registration.scope')],
  ['./icons/gd-192.png','image/png',b=>b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.readUInt32BE(16)===192&&b.readUInt32BE(20)===192],
  ['./icons/gd-512.png','image/png',b=>b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&b.readUInt32BE(16)===512&&b.readUInt32BE(20)===512],
];
async function check(){
  for(const [asset,mime,valid] of assets){
    const url=new URL(asset,origin);url.searchParams.set('release-check',expected);
    const res=await fetch(url,{redirect:'follow',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(20000)});
    assert.ok(res.ok,asset+' HTTP '+res.status);
    const final=new URL(res.url);assert.equal(final.protocol,'https:',asset+' HTTPS');assert.equal(final.origin,origin.origin,asset+' origin');
    if(mime)assert.ok((res.headers.get('content-type')||'').toLowerCase().includes(mime),asset+' content-type');
    const data=Buffer.from(await res.arrayBuffer());assert.ok(valid(data),asset+' matches release '+expected);
    console.log('PASS deployed '+asset+' HTTPS '+res.status+' '+(res.headers.get('content-type')||''));
  }
}
(async()=>{for(let attempt=1;attempt<=6;attempt++){
  try{await check();console.log('Production smoke QA: '+assets.length+' resources passed at '+origin.href+' '+expected);return;}
  catch(e){if(attempt===6)throw e;console.log('Release verification attempt '+attempt+' did not match: '+e.message);await new Promise(r=>setTimeout(r,15000));}
}})().catch(e=>{console.error(e);process.exitCode=1;});

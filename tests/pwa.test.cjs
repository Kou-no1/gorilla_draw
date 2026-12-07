'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),zlib=require('node:zlib'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const manifest=fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8');
new vm.Script(source);
function pwaLogicTests(source,manifestText,URLImpl,RequestImpl,ResponseImpl){
  return (async()=>{
    let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
    const m=JSON.parse(manifestText);ok(m.scope==='./'&&m.start_url==='./'&&m.display==='standalone','manifest relative path');
    ok(m.icons.length===2&&m.icons.every(i=>i.src.startsWith('./icons/')),'manifest icons');
    const events={},store=new Map(),scope='https://example.test/gorilla_draw/',index=scope+'index.html';
    let claimed=false,online=true,networkCalls=0;
    const responses=()=>({ok:true,type:'basic',clone(){return this;},body:'APP'});
    const self={registration:{scope},clients:{claim:async()=>{claimed=true;}},addEventListener:(k,v)=>{events[k]=v;}};
    const caches={
      async open(k){if(!store.has(k))store.set(k,new Map());const map=store.get(k);return {async addAll(reqs){for(const req of reqs)map.set(req.url,responses());},async put(url,r){map.set(url,r);}};},
      async keys(){return [...store.keys()];},
      async delete(k){return store.delete(k);},
      async match(url,opts){return store.get(opts.cacheName)?.get(url);}
    };
    const fetch=async()=>{networkCalls++;if(!online)throw Error('offline');return responses();};
    new Function('self','caches','fetch','URL','Request','Response',source)(self,caches,fetch,URLImpl,RequestImpl,ResponseImpl);
    let pending=null;
    events.install({waitUntil:p=>pending=p});await pending;
    const active='gorilla-draw:'+scope+':v3.3.0';
    ok(store.get(active).size===4&&store.get(active).has(index),'install cache 4 assets');
    store.set('gorilla-draw:'+scope+':v3.2.0',new Map());store.set('other-app',new Map());
    events.activate({waitUntil:p=>pending=p});await pending;
    ok(claimed&&!store.has('gorilla-draw:'+scope+':v3.2.0')&&store.has('other-app'),'scoped cache cleanup');
    const fire=async(url,mode='navigate',method='GET')=>{let p;events.fetch({request:{url,mode,method},respondWith:v=>p=v});return p?await p:null;};
    ok((await fire(scope)).ok&&networkCalls===1,'online navigation');
    online=false;
    ok((await fire(scope+'?test=1')).body==='APP','offline root fallback');
    ok((await fire(index)).body==='APP','offline index fallback');
    const before=networkCalls;
    ok((await fire(scope+'icons/gd-192.png','no-cors')).ok&&networkCalls===before,'offline icon cache');
    ok(await fire('https://outside.test/')===null&&await fire(scope+'another.html')===null&&await fire(scope,'navigate','POST')===null,'no unrelated interception');
    return count;
  })();
}
for(const size of [192,512]){
  const bytes=fs.readFileSync(path.join(root,'icons','gd-'+size+'.png'));
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
  const chunks=[];let offset=8;
  while(offset<bytes.length){const n=bytes.readUInt32BE(offset),type=bytes.subarray(offset+4,offset+8).toString('ascii');if(type==='IDAT')chunks.push(bytes.subarray(offset+8,offset+8+n));offset+=n+12;}
  assert.equal(zlib.inflateSync(Buffer.concat(chunks)).length,(Math.ceil(size/4)+1)*size);
}
pwaLogicTests(source,manifest,URL,Request,Response).then(n=>console.log(n+' service worker assertions passed; PNG dimensions and data verified')).catch(e=>{console.error(e);process.exitCode=1;});

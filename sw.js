'use strict';
const SCOPE=self.registration.scope;
const PREFIX='gorilla-draw:'+SCOPE+':';
const CACHE=PREFIX+'v3.4.0';
const indexURL=new URL('index.html',SCOPE).href;
const rootURL=new URL('./',SCOPE).href;
const assets=['index.html','manifest.webmanifest','icons/gd-192.png','icons/gd-512.png'].map(p=>new URL(p,SCOPE).href);
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim();})());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url),clean=url.origin+url.pathname;
  if(req.mode==='navigate'&&(clean===rootURL||clean===indexURL)){
    event.respondWith((async()=>{
      try{
        const response=await fetch(req);
        if(response.ok&&response.type!=='opaque'){
          try{const cache=await caches.open(CACHE);await cache.put(indexURL,response.clone());}catch{}
        }
        if(!response.ok){const fallback=await caches.match(indexURL,{cacheName:CACHE});if(fallback)return fallback;}
        return response;
      }catch{
        const fallback=await caches.match(indexURL,{cacheName:CACHE});
        return fallback||new Response('オフライン準備が完了していません。接続を確認してください。',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
      }
    })());
  }else if(assets.includes(req.url)){
    event.respondWith((async()=>{const cached=await caches.match(req.url,{cacheName:CACHE});return cached||fetch(req);})());
  }
});

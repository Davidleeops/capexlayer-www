'use strict';
const GENERATION="beda997030da028b9f92e8826ae65abb";
const HASHES={"/argentina/index.html":"814700ac5929c596d6cf5b62818af39a57f55d24a10fb622ddbda436339ba2b5","/argentina/notebook.enc.json":"1a5ba4ee0e00fbe018e841a023860d60a9aa473b82ec5125946c43b380cce895","/argentina/notebook.gzip.enc.json":"dcdbaa005dff42aedabe74aacf21d4ca6358c0ad8c9ad97658cd7cd5b41a1312","/argentina/manifest.webmanifest":"588aac7f7aaf5749ba3e17dde59bf1d919d47b8f795f149166443d01e5e4bcea","/argentina/icons/icon-192.png":"5a0cc3e07084679cc91151e8aaec6771af71ae788f04c4d59d31e4a23c9407e7","/argentina/icons/icon-512.png":"699720b9a4cadae05fc0523c2c0cc410552c73ff10e1799ffc8c9c47ff4a5b6a","/argentina/":"814700ac5929c596d6cf5b62818af39a57f55d24a10fb622ddbda436339ba2b5"};
const PREFIX='argentine-notebook-gzip-candidate-';
const params=new URL(self.location.href).searchParams;
const DEFAULT_CODEC=params.get('codec')==='gzip'?'gzip':'identity';
const REQUESTED_GENERATION=params.get('generation')||GENERATION;
const BASE='/argentina/';
const paths=codec=>[BASE,BASE+'index.html',BASE+'manifest.webmanifest',BASE+'icons/icon-192.png',BASE+'icons/icon-512.png',BASE+(codec==='gzip'?'notebook.gzip.enc.json':'notebook.enc.json')];
const cacheName=(gen,codec)=>PREFIX+gen+'-'+codec;
const validGen=gen=>typeof gen==='string'&&/^[a-f0-9]{32}$/.test(gen);
const validCodec=codec=>codec==='gzip'||codec==='identity';
async function digest(response){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');}
async function verified(response,path){return !!response&&response.ok&&await digest(response)===HASHES[path];}
async function complete(cache,codec){for(const path of paths(codec)){if(!await verified(await cache.match(new URL(path,self.location.origin).href),path))return false;}return true;}
async function ensureOffline(gen,codec){
 if(!validGen(gen)||!validCodec(codec)||gen!==GENERATION)throw Error('Release or codec mismatch');
 const cache=await caches.open(cacheName(gen,codec));
 if(!await complete(cache,codec)){
  const missing=[];for(const path of paths(codec))if(!await verified(await cache.match(new URL(path,self.location.origin).href),path))missing.push(path);
  const fetched=await Promise.all(missing.map(async path=>{const response=await fetch(new URL(path,self.location.origin),{cache:'reload'});if(!await verified(response,path))throw Error('Exact release asset unavailable');return [path,response];}));
  for(const [path,response] of fetched)await cache.put(new URL(path,self.location.origin).href,response);
  if(!await complete(cache,codec))throw Error('Offline copy incomplete');
 }
 await pruneOwnedCaches();
 return {type:'NOTEBOOK_OFFLINE_ACK',ok:true,generation:gen,codec,assets:paths(codec)};
}
// Recognition is exact. Never treat arbitrary prefix matches as owned.
const candidateName=name=>/^argentine-notebook-gzip-candidate-([a-f0-9]{32})-(identity|gzip)$/.exec(name);
const historicalName=name=>/^argentine-notebook-[a-f0-9]{16}$/.test(name);
let pruning=Promise.resolve();
async function usableOwnedCache(name){const match=candidateName(name);const codec=match?.[2]||'identity';const cache=await caches.open(name);for(const path of paths(codec)){const response=await cache.match(new URL(path,self.location.origin).href);if(!response?.ok)return false;}const response=await cache.match(new URL(paths(codec).at(-1),self.location.origin).href);if(codec==='identity')return await legacyEnvelope(response);try{const meta=await response.json();return meta.version===2&&meta.generation===match[1]&&meta.contentEncoding==='gzip'&&meta.algorithm==='AES-GCM';}catch{return false;}}
function pruneOwnedCaches(){const run=async()=>{
 const names=await caches.keys();let previous,historical;
 for(const name of names.slice().reverse()){const match=candidateName(name);if(!previous&&match&&match[1]!==GENERATION&&await usableOwnedCache(name))previous=match[1];if(!historical&&historicalName(name)&&await usableOwnedCache(name))historical=name;}
 for(const name of names){const match=candidateName(name);if(match&&match[1]!==GENERATION&&match[1]!==previous)await caches.delete(name);else if(historicalName(name)&&name!==historical)await caches.delete(name);}
};pruning=pruning.then(run,run);return pruning;}
async function legacyEnvelope(response){try{if(!response?.ok)return false;const meta=await response.clone().json();return meta.version===1&&meta.algorithm==='AES-GCM'&&meta.kdf==='PBKDF2-SHA-256'&&meta.iterations===310000&&typeof meta.ciphertext==='string'&&meta.ciphertext.length>=24&&meta.ciphertext.length<=25*1024*1024&&typeof meta.iv==='string'&&typeof meta.salt==='string';}catch{return false;}}
self.addEventListener('install',event=>event.waitUntil((async()=>{if(REQUESTED_GENERATION!==GENERATION)throw Error('Worker generation mismatch');await ensureOffline(GENERATION,DEFAULT_CODEC);await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
// Pruning runs only after a complete verified current replacement. Retain
// one prior candidate generation and one exact historical compatible cache.
self.addEventListener('message',event=>{
 if(event.data?.type!=='NOTEBOOK_ENSURE_OFFLINE'||!event.ports?.[0])return;
 const {generation,codec}=event.data;
 event.waitUntil((async()=>{try{event.ports[0].postMessage(await ensureOffline(generation,codec));}catch{event.ports[0].postMessage({type:'NOTEBOOK_OFFLINE_ACK',ok:false,generation,codec,assets:[],reason:'Exact offline copy not available'});}})());
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);if(url.origin!==self.location.origin||!(url.pathname in HASHES))return;
 const payload=url.pathname.endsWith('.enc.json');
 const codec=payload?(url.pathname.endsWith('.gzip.enc.json')?'gzip':'identity'):DEFAULT_CODEC;
 const explicitGen=url.searchParams.get('generation');
 const gen=validGen(explicitGen)?explicitGen:GENERATION;
 const key=new URL(url.pathname,self.location.origin).href;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName(gen,codec));const saved=await cache.match(key);
  // Generation-addressed payloads are immutable; a verified cached response
  // avoids downloading the selected encrypted variant twice on first unlock.
  if(payload&&explicitGen&&saved&&(gen!==GENERATION||await verified(saved,url.pathname)))return saved;
  try{
   const response=await fetch(event.request);
   if(!response.ok)throw Error('Unavailable');
   if(gen===GENERATION&&await verified(response,url.pathname))await cache.put(key,response.clone());
   return response;
  }catch{
   if(saved&&(gen!==GENERATION||await verified(saved,url.pathname)))return saved;
   // Only old cached shells omit generation. They can consume legacy v1, but
   // must never be handed compressed bytes under the original legacy URL.
   if(payload&&!explicitGen&&codec==='identity'){
    for(const name of (await caches.keys()).reverse()){const owned=candidateName(name);if((owned&&owned[2]==='identity')||historicalName(name)){const fallback=await(await caches.open(name)).match(key);if(await legacyEnvelope(fallback))return fallback;}}
   }
   return new Response('The compatible offline copy is unavailable. Reconnect once in this browser and reopen the notebook.',{status:503,headers:{'Content-Type':'text/plain'}});
  }
 })());
});

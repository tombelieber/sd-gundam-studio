const cacheName='studio-__REV__'
const shell=['/','/shell.js','/install.js','/en.json','/manifest.webmanifest','/icon-192.png','/icon-512.png']
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('studio-')&&k!==cacheName)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('message',e=>{if(e.data==='activate')self.skipWaiting()})
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 if(url.origin!==location.origin||e.request.method!=='GET')return
 const path=url.pathname
 const studio=/^\/(Kit|Freedom|Wings)(\.html)?$/.test(path)
 if(!studio&&!shell.includes(path))return
 const key=path.replace(/\.html$/,'')
 const result=(async()=>{
  const cache=await caches.open(cacheName)
  const hit=await cache.match(key)
  if(hit)return {response:hit}
  try{
   const network=await fetch(url.href,{redirect:'follow'})
   const response=network.redirected?new Response(network.body,{headers:network.headers,status:network.status}):network
   if(!response.ok)throw Error('Unavailable')
   const copy=response.clone()
   return {response,write:cache.put(key,new Response(copy.body,{headers:copy.headers}))}
  }catch{
   return {response:new Response('<!doctype html><meta charset=utf-8><style>body{background:#080f19;color:white;font:16px system-ui;padding:10vw}</style><p>Open this view online once to save it for offline use.</p><p>請先連線開啟呢個畫面一次，之後就可以離線使用。</p>',{headers:{'Content-Type':'text/html;charset=utf-8'},status:503})}
  }
 })()
 e.respondWith(result.then(r=>r.response))
 e.waitUntil(result.then(r=>r.write).catch(()=>{}))
})

const cacheName='studio-__REV__'
const scenes='__VIEW_REV__'
const viewName='studio-views-'+scenes
const trioRevision='__TRIO_REV__'
const trioName='studio-trio-'+trioRevision
const trioAsset=path=>path==='/trio.js'||/^\/trio\/(?:destiny|infinite-justice|legend)\/(?:model\.glb|plates\/[A-O]\.webp|clips\/[A-Za-z][A-Za-z0-9-]{0,39}\.webp)$/.test(path)
const trioView=path=>path==='/Trio'||path==='/Trio.html'
const gameName='sortie-v1'
const revision='__PLAY_REV__'
const published=new Set('__PLAY_ASSETS__'.split(','))
const shell=['/','/shell.js','/install.js','/studio-ux.css','/studio-ux.js','/favicon.ico','/en.json','/manifest.webmanifest','/icon-192.png','/icon-512.png']
const play=path=>path==='/play'||path==='/play.html'
const asset=path=>typeof path==='string'&&/^\/sortie\/(?:[0-9a-f]{16}\.(?:js|webp|bin|ktx2|wasm)|(?:label|mark)\.woff2|basis_transcoder\.(?:js|wasm))$/.test(path)
const view=path=>/^\/(Kit|Freedom|Wings)(\.html)?$/.test(path)
const publicRequest={credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',mode:'same-origin'}

self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell))))
// Earlier releases kept viewers, game and shell in one cache. Reuse only
// matching scene bytes and static game files on the first split-cache install.
async function migrate(old){
 const prior=await caches.open(old)
 const hashes=scenes.split('-')
 for(const [i,key] of ['/Freedom','/Kit','/Wings'].entries()){
  const hit=await prior.match(key)
  if(!hit)continue
  const bytes=await hit.arrayBuffer()
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  const prefix=Array.from(new Uint8Array(hash,0,8),n=>n.toString(16).padStart(2,'0')).join('')
  if(prefix===hashes[i])await (await caches.open(viewName)).put(key,new Response(bytes,{headers:hit.headers}))
 }
 const page=await prior.match('/play')
 if(!valid(page,location.origin+'/play',true)||!shareable(page))return
 const game=await caches.open(gameName)
 if(await game.match('/play'))return
 for(const request of await prior.keys()){
  const {origin,pathname,search}=new URL(request.url)
  if(origin!==location.origin||search||!asset(pathname))continue
  const response=await prior.match(request)
  if(valid(response,request.url,false)&&shareable(response))await game.put(pathname,response)
 }
 await game.put('/play',page)
}
async function trimGame(){
 const clients=await self.clients.matchAll({includeUncontrolled:true,type:'window'})
 if(clients.some(client=>play(new URL(client.url).pathname)))return
 const cache=await caches.open(gameName)
 const page=await cache.match('/play')
 // Never discard the bundle linked by an older offline page.
 if(!page||!(await page.text()).includes('name="game-revision" content="'+revision+'"'))return
 for(const request of await cache.keys()){
  const key=new URL(request.url).pathname
  if(asset(key)&&!published.has(key))await cache.delete(request)
 }
}
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys()){
  if(!key.startsWith('studio-')||key===cacheName||key===viewName||key===trioName)continue
  if(/^studio-[0-9a-f]{16}$/.test(key)){
   try{await migrate(key)}catch{continue}
  }
  await caches.delete(key)
 }
 await self.clients.claim()
 await trimGame().catch(()=>{})
})()))

function unavailable(binary=false){
 const body=binary?null:'<!doctype html><meta charset=utf-8><style>body{background:#080f19;color:white;font:16px system-ui;padding:10vw}</style><p>Open this view online once to save it for offline use.</p><p>請先連線開啟呢個畫面一次，之後就可以離線使用。</p>'
 return {response:new Response(body,{headers:{'Content-Type':binary?'application/octet-stream':'text/html;charset=utf-8','Cache-Control':'no-store'},status:503})}
}
function valid(response,url,html){
 return response?.status===200&&!response.redirected&&(!response.url||response.url===url)&&
  /^\s*text\/html(?:\s*;|\s*$)/i.test(response.headers.get('Content-Type')||'')===html
}
function shareable(response){
 const headers=response.headers
 return !/(?:^|,)\s*(?:no-store|private)\b/i.test(headers.get('Cache-Control')||'')&&
  !/(?:^|,)\s*(?:cookie|authorization|\*)\s*(?:,|$)/i.test(headers.get('Vary')||'')&&
  !['set-cookie','www-authenticate','authorization'].some(key=>headers.has(key))
}
async function gamePage(origin){
 const url=origin+'/play'
 const cache=await caches.open(gameName).catch(()=>null)
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),5000)
 let response
 try{
  response=await fetch(url,{...publicRequest,cache:'no-store',signal:controller.signal})
 }catch{}finally{clearTimeout(timer)}
 if(valid(response,url,true)){
  const write=shareable(response)?cache?.put('/play',response.clone()):undefined
  return {response,write}
 }
 response=await cache?.match('/play')
 return valid(response,url,true)&&shareable(response)?{response}:unavailable()
}
async function cached(key,href){
 const trio=trioAsset(key)||trioView(key)
 const binary=asset(key)||trioAsset(key)
 const name=trio?trioName:binary?gameName:view(key)?viewName:cacheName
 const cache=await caches.open(name).catch(()=>null)
 const hit=await cache?.match(key)
 if(hit)return {response:hit}
 const controller=new AbortController()
 const timer=setTimeout(()=>controller.abort(),10000)
 try{
  const request=trio?{...publicRequest,cache:'no-cache',redirect:binary?'error':'follow'}:binary?publicRequest:{redirect:'follow'}
  const network=await fetch(href,{...request,signal:controller.signal})
  clearTimeout(timer)
  if(binary&&!valid(network,href,false))return unavailable(true)
  if(trio&&!binary){
   const target=network.url||href
   if(target!==href&&target!==location.origin+'/Trio')return unavailable()
   if(network.status!==200||!/^text\/html(?:;|$)/i.test(network.headers.get('Content-Type')||''))return unavailable()
  }
  const response=network.redirected?new Response(network.body,{headers:network.headers,status:network.status}):network
  if(!response.ok)throw Error('Unavailable')
  const write=(!binary&&!trio)||shareable(response)?cache?.put(key,response.clone()):undefined
  return {response,write}
 }catch{clearTimeout(timer);return unavailable(binary)}
}

// The loaded document selects its own slug. Never trust supplied paths,
// query parameters, room credentials, film URLs or another model's roster.
const catalogs=new Map()
function saveCatalog(sender,clips){
 const slug=sender.searchParams.get('unit')
 if(!['destiny','infinite-justice','legend'].includes(slug)||!Array.isArray(clips)||clips.length>50)return
 if(catalogs.has(slug))return catalogs.get(slug)
 const base='/trio/'+slug+'/'
 const paths=['/Trio','/trio.js',base+'model.glb']
 for(const id of new Set(clips)){
  if(typeof id==='string'&&/^[A-Za-z][A-Za-z0-9-]{0,39}$/.test(id))paths.push(base+'clips/'+id+'.webp')
 }
 for(const letter of 'ABCDEFGHIJKLMNO')paths.push(base+'plates/'+letter+'.webp')
 async function read(){
  while(paths.length){
   const key=paths.shift(),file=key==='/Trio'?key+'.html':key
   const {response,write}=await cached(key,location.origin+file)
   // Release the unused reader of a cloned response (especially the rig).
   response.body?.cancel().catch(()=>{})
   await write
  }
 }
 const work=Promise.all([read(),read()]).finally(()=>catalogs.delete(slug))
 catalogs.set(slug,work)
 return work
}

self.addEventListener('message',e=>{
 if(e.data==='activate')return e.waitUntil(self.skipWaiting())
 if(!e.source?.url)return
 const sender=new URL(e.source.url)
 if(sender.origin!==location.origin)return
 if(trioRevision&&trioView(sender.pathname)&&e.data?.type==='cache-catalog'){
  const saved=saveCatalog(sender,e.data.clips)
  if(saved)e.waitUntil(saved.catch(()=>{}))
  return
 }
 if(!play(sender.pathname))return
 if(e.data?.type==='play-revision')return e.source.postMessage({type:'play-revision',revision})
 // A first visit via invite can finish loading before clients.claim().
 if(e.data?.type!=='cache-play'||!Array.isArray(e.data.assets)||e.data.assets.length>24)return
 const paths=new Set(e.data.assets.filter(asset))
 e.waitUntil(Promise.all([gamePage(location.origin),...Array.from(paths,key=>cached(key,location.origin+key))]
  .map(async task=>await (await task).write)).catch(()=>{}))
})
self.addEventListener('fetch',e=>{
 const url=new URL(e.request.url)
 if(url.origin!==location.origin||e.request.method!=='GET')return
 const path=url.pathname
 const trio=trioRevision&&(trioAsset(path)||trioView(path))
 if(!trio&&!view(path)&&!play(path)&&!asset(path)&&!shell.includes(path))return
 const key=path.replace(/\.html$/,'')
 // Invites stay in the tab. Passkeys and battle traffic bypass this worker.
 const href=trioView(path)?url.origin+'/Trio.html':asset(path)||trio?url.origin+key:url.href
 const result=play(path)?gamePage(url.origin):cached(key,href)
 e.respondWith(result.then(r=>r.response))
 e.waitUntil(result.then(r=>r.write).catch(()=>{}))
})

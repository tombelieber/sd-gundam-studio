const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const origin='https://example.com'
const playAssets=['/sortie/ab0123456789cdef.js','/sortie/0123456789abcdef.bin',
 '/sortie/0123456789abcdee.webp','/sortie/mark.woff2','/sortie/label.woff2']

const html=(body='scene',headers={})=>new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8',...headers}})

function worker({fetch}={}){
 const handlers={},store=new Map(),requests=[],inits=[],precache=[]
 let online=true
 const cache={
  match:k=>store.get(k)?.clone(),put:(k,v)=>store.set(k,v),
  addAll:keys=>precache.push(...keys)
 }
 vm.runInNewContext(fs.readFileSync('publish/sw.js','utf8'),{
  self:{addEventListener:(k,fn)=>handlers[k]=fn},location:{origin},URL,Response,AbortController,setTimeout,clearTimeout,
  caches:{open:async()=>cache},
  fetch:async(url,opts)=>{
   requests.push(url)
   inits.push(opts)
   if(!online)throw Error('Offline')
   if(fetch)return fetch(url,opts)
   const scene=url.includes('/Freedom')
   const r=url.includes('/sortie/')?new Response('scene'):html()
   if(scene)Object.defineProperty(r,'redirected',{value:true})
   return r
  }
 })
 async function dispatch(name,event){
  let response,write
  handlers[name]({...event,respondWith:p=>response=p,waitUntil:p=>write=p})
  await write
  return response
 }
 return {
  store,requests,inits,precache,offline:()=>online=false,
  load:(path,method='GET')=>dispatch('fetch',{request:{url:new URL(path,origin).href,method}}),
  install:()=>dispatch('install',{}),
  catalog:(clips,path)=>dispatch('message',{source:{url:new URL(path,origin).href},data:{type:'cache-catalog',clips}}),
  warm:(assets,path)=>dispatch('message',{source:{url:new URL(path,origin).href},data:{type:'cache-play',assets}})
 }
}
test('follow HTML redirects and reuse the scene offline across query strings',async()=>{
 const sw=worker()
 assert.equal(await (await sw.load('/Freedom.html?t=2')).text(),'scene')
 sw.offline()
 assert.equal(await (await sw.load('/Freedom?t=4')).text(),'scene')
 assert.equal(sw.requests.length,1)
})

test('save game files only on demand and keep invitation codes out of the cache',async()=>{
 const sw=worker()
 await sw.install()
 assert.ok(sw.precache.includes('/shell.js'))
 assert.ok(!sw.precache.some(path=>/play|sortie|battle/.test(path)))
 const paths=['/play',...playAssets]
 for(const path of paths){
  assert.equal((await sw.load(path+'?room=private')).status,200)
 }
 assert.deepEqual([...sw.store.keys()],paths)
 assert.deepEqual(sw.requests,paths.map(path=>origin+path))
 sw.offline()
 for(const path of ['/play','/play.html?room=other',...playAssets]){
  assert.equal(await (await sw.load(path)).text(),'scene')
 }
 assert.deepEqual(sw.requests.slice(paths.length),[origin+'/play',origin+'/play'])
})

test('never intercept battle traffic, unlisted files, other origins or writes',async()=>{
 const sw=worker()
 for(const path of ['/auth/session','/auth/login/options','/auth/logout','/battle/quick','/battle/abc123','/play/admin','/sortie/private.glb',
  '/sortie/unknown.js','/sortie/test/label.woff2','https://other.example/play']){
  assert.equal(await sw.load(path),undefined)
 }
 assert.equal(await sw.load('/play','POST'),undefined)
 assert.equal(sw.requests.length,0)
 sw.offline()
 assert.equal((await sw.load(playAssets[0])).status,503)
 assert.equal(sw.store.size,0)
})

test('backfill a direct first visit only for the inviting game page',async()=>{
 const sw=worker()
 for(const source of ['/','/battle/quick','https://other.example/play']){
  await sw.warm(playAssets,source)
 }
 await sw.warm(Array(25).fill(playAssets[0]),'/play')
 assert.equal(sw.requests.length,0)
 await sw.load(playAssets[0])
 await sw.warm([...playAssets,playAssets[0],'/battle/quick','/play?room=test','https://other.example/'],'/play?room=first')
 assert.deepEqual(sw.requests.sort(),['/play',...playAssets].map(path=>origin+path).sort())
 sw.offline()
 assert.equal((await sw.load('/play.html')).status,200)
})

test('new tabs revalidate the game without sending invitations or cookies and keep the newest offline copy',async()=>{
 let body='first'
 const sw=worker({fetch:()=>html(body)})
 assert.equal(await (await sw.load('/play?room=first')).text(),'first')
 body='second'
 assert.equal(await (await sw.load('/play.html?room=second')).text(),'second')
 sw.offline()
 assert.equal(await (await sw.load('/play?room=third')).text(),'second')
 assert.deepEqual([...sw.store.keys()],['/play'])
 assert.deepEqual(sw.requests,Array(3).fill(origin+'/play'))
 for(const init of sw.inits){
  assert.equal(init.cache,'no-store')
  assert.equal(init.credentials,'omit')
  assert.equal(init.referrerPolicy,'no-referrer')
  assert.equal(init.redirect,'error')
 }
})

test('a redirected login, a private response and an outage cannot replace a valid offline game',async()=>{
 const redirect=Object.defineProperty(html('credentials'),'redirected',{value:true})
 const results=[html('ready'),redirect,Response.json({pilot:null}),new Response(null,{status:502}),
  html('private',{'Cache-Control':'private, max-age=60'}),html('transient',{'Cache-Control':'no-store'})]
 const sw=worker({fetch:()=>results.shift()})
 assert.equal(await (await sw.load('/play')).text(),'ready')
 for(let i=results.length;i>0;i--){
  await sw.load('/play')
  assert.equal(await sw.store.get('/play').clone().text(),'ready')
 }
 sw.offline()
 assert.equal(await (await sw.load('/play')).text(),'ready')
})

test('hashed assets load once and neither inherit user state nor turn failures into executable bytes',async()=>{
 const results=[new Response('opaque bytes'),new Response(null,{status:404}),html('not a script')]
 const sw=worker({fetch:()=>results.shift()})
 assert.equal(await (await sw.load(playAssets[0]+'?room=private')).text(),'opaque bytes')
 assert.equal(await (await sw.load(playAssets[0])).text(),'opaque bytes')
 assert.equal(sw.requests.length,1)
 assert.equal(sw.requests[0],origin+playAssets[0])
 assert.equal(sw.inits[0].credentials,'omit')
 assert.equal(sw.inits[0].referrerPolicy,'no-referrer')
 for(const key of playAssets.slice(1,3))assert.equal((await sw.load(key)).status,503)
 assert.deepEqual([...sw.store.keys()],[playAssets[0]])
})

test('activate migrates matching offline viewers without carrying account data or old rooms forward',async()=>{
 const digest=bytes=>require('node:crypto').createHash('sha256').update(bytes).digest('hex').slice(0,16)
 const legacy='studio-aaaaaaaaaaaaaaaa',current='studio-bbbbbbbbbbbbbbbb'
 const names=new Map(),events={}
 const caches={
  keys:async()=>[...names.keys()],delete:async key=>names.delete(key),
  async open(key){
   if(!names.has(key))names.set(key,new Map())
   const store=names.get(key)
   const path=r=>new URL(r.url||r,origin).href
   return {
    match:async k=>store.get(path(k))?.clone(),
    put:async(k,r)=>store.set(path(k),r),
    keys:async()=>[...store.keys()].map(url=>({url})),
    delete:async k=>store.delete(path(k))
   }
  }
 }
 const old=await caches.open(legacy),other=await caches.open('other')
 await old.put('/Freedom',html('view'))
 await old.put('/Kit',html('stale kit'))
 await old.put('/play',html('offline'))
 await old.put('/play?room=private',html('secret'))
 await old.put('/auth/session',Response.json({pilot:{name:'Guest'}}))
 await old.put(playAssets[0],new Response('bundle'))
 await old.put(playAssets[1]+'?q=private',new Response('invalid'))
 await other.put('/test',html('unrelated'))
 const source=fs.readFileSync('publish/sw.js','utf8').replace('__REV__',current.slice('studio-'.length))
  .replace('__VIEW_REV__',['view','kit','wing'].map(digest).join('-'))
 let claimed=0
 vm.runInNewContext(source,{
  self:{addEventListener:(k,fn)=>events[k]=fn,clients:{matchAll:async()=>[],claim:async()=>claimed++}},
  location:{origin},URL,Response,crypto,caches
 })
 let settled
 events.activate({waitUntil:p=>settled=p})
 await settled
 assert.equal(claimed,1)
 const viewCache=await caches.open([...names.keys()].find(k=>k.startsWith('studio-views-')))
 assert.equal(await (await viewCache.match('/Freedom')).text(),'view')
 assert.equal(await viewCache.match('/Kit'),undefined)
 assert.equal(await (await other.match('/test')).text(),'unrelated')
 assert.equal(names.has(legacy),false)
 const keys=[...names.values()].flatMap(store=>[...store.keys()])
 assert.ok(keys.includes(origin+'/play'))
 assert.ok(keys.includes(origin+playAssets[0]))
 assert.ok(keys.every(key=>!key.includes('?')&&!key.includes('/auth/')))
})

test('trio rigs load only on demand and reuse the correct unit when offline',async()=>{
 const sw=worker({fetch:url=>url.endsWith('.html')?html():new Response(url)})
 await sw.install()
 assert.ok(!sw.precache.some(key=>/trio/i.test(key)))
 for(const path of ['/trio/other/model.glb','/trio/legend/original.jpg','/trio/legend/source.py']){
  assert.equal(await sw.load(path),undefined)
 }
 const paths=['/Trio.html','/trio.js','/trio/destiny/model.glb','/trio/legend/model.glb']
 for(const path of paths)assert.equal((await sw.load(path+'?unit=legend&room=private')).status,200)
 assert.deepEqual(sw.requests,paths.map(p=>origin+p))
 assert.ok(sw.inits.every(init=>init.credentials==='omit'&&init.referrerPolicy==='no-referrer'))
 sw.offline()
 assert.equal(await (await sw.load('/Trio?unit=destiny')).text(),'scene')
 for(const path of paths.slice(1))assert.equal(await (await sw.load(path)).text(),origin+path)
 assert.equal((await sw.load('/trio/infinite-justice/model.glb')).status,503)
})
test('trio redirects can only canonicalize HTML and model routes reject fallback HTML',async()=>{
 const canonical=Object.defineProperties(html(),{redirected:{value:true},url:{value:origin+'/Trio'}})
 const sw=worker({fetch:url=>url.endsWith('.html')?canonical:html()})
 assert.equal((await sw.load('/Trio.html?unit=legend')).status,200)
 assert.equal((await sw.load('/trio/legend/model.glb')).status,503)
 const login=Object.defineProperties(html(),{redirected:{value:true},url:{value:origin+'/login'}})
 const invalid=worker({fetch:()=>login})
 assert.equal((await invalid.load('/Trio.html')).status,503)
 assert.equal(invalid.store.size,0)
})

test('save a single visited catalog offline with two fetches at a time and no film requests',async()=>{
 let active=0,peak=0
 const sw=worker({fetch:async url=>{
  peak=Math.max(peak,++active)
  await new Promise(resolve=>setTimeout(resolve,1))
  active--
  return url.endsWith('.html')?html():new Response(url)
 }})
 const path='/Trio.html?unit=legend&view=Kit&room=secret'
 const clips=['idle','legendEx','idle','../2','other/leg','bad.mp4','?room=secret',null,{}]
 for(const from of ['/Trio.html?unit=other','/Trio?unit=legend/../destiny','/?unit=legend','/play','https://x.example.org'+path])await sw.catalog(clips,from)
 await sw.catalog(Array(51).fill('idle'),path)
 assert.equal(sw.requests.length,0)
 await sw.catalog(clips,path)
 assert.equal(peak,2)
 assert.equal(sw.requests.length,20)
 assert.ok(sw.requests.every(url=>!url.includes('?')&&!url.includes('.mp4')&&!url.includes('destiny')))
 await sw.catalog(clips,path)
 assert.equal(sw.requests.length,20)
 sw.offline()
 for(const item of ['plates/O.webp','clips/legendEx.webp','model.glb']){
  assert.equal((await sw.load('/trio/legend/'+item)).status,200)
  assert.equal((await sw.load('/trio/destiny/'+item)).status,503)
 }
})

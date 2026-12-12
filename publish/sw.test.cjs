const test=require('node:test')
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
test('follow HTML redirects and reuse the scene offline across query strings',async()=>{
 const handlers={},store=new Map()
 let requests=0
 const origin='https://example.com'
 vm.runInNewContext(fs.readFileSync('publish/sw.js','utf8'),{
  self:{addEventListener:(k,fn)=>handlers[k]=fn},location:{origin},URL,Response,
  caches:{open:async()=>({match:k=>store.get(k)?.clone(),put:(k,v)=>store.set(k,v)})},
  fetch:async(url,opts)=>{
   requests++
   assert.equal(opts.redirect,'follow')
   const r=new Response('scene')
   Object.defineProperty(r,'redirected',{value:true})
   return r
  }
 })
 for(const path of ['/Freedom.html?t=2','/Freedom?t=4']){
  let response,write
  handlers.fetch({request:{url:origin+path,method:'GET'},respondWith:p=>response=p,waitUntil:p=>write=p})
  assert.equal(await (await response).text(),'scene')
  await write
 }
 assert.equal(requests,1)
})

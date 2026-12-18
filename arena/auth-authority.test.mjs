import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name !== 'cloudflare:workers') return next(name, context)
    return {url:'data:text/javascript,export class DurableObject {}',shortCircuit:true}
  }
})
const {default:worker,BattleRoom}=await import('./worker.mjs')
hooks.deregister()

const origin='https://sd-gundam-studio.tomtang3.ai'
const token='9'.repeat(64)
const cookie='__Host-Pilot='+token
const paths=['quick','relay','a'.repeat(32),'air-'+'c'.repeat(32)]
const db={idFromName:name=>name,get:()=>({admit:async()=>null})}
const wrong=()=>assert.fail('Unauthenticated clients must not create a room')
const anonymous={PILOTS:db,ROOMS:{idFromName:wrong,get:wrong}}
function room(name,include={}) {
  return new Request(origin+'/battle/'+name,{headers:{
    Upgrade:'websocket',Origin:origin,...include
  }})
}
test('no online route trusts credentials or headers supplied by the pilot',async()=>{
  for(const name of paths){
    const attempts=[{}, {Cookie:cookie}, {Cookie:cookie+'; '+cookie}, {Cookie:'Pilot-local='+token},
      {Authorization:'Bearer '+token,'X-Pilot':'Admin','X-Pilot-Entry':'{"name":"Guest"}'}]
    for(const headers of attempts){
      assert.equal((await worker.fetch(room(name,headers),anonymous)).status,401)
    }
    assert.equal((await worker.fetch(room(name,{Cookie:cookie,Origin:'https://example.com'}),anonymous)).status,403)
    assert.equal((await new BattleRoom().fetch(room(name,{Cookie:cookie}))).status,401)
  }
})

test('offline practice and the Studio do not depend on the identity service',async()=>{
  const env={ASSETS:{fetch:req=>new Response(new URL(req.url).pathname)}}
  for(const path of ['/','/Freedom','/play','/sortie/1122334455667788.bin']){
    assert.equal(await(await worker.fetch(new Request(origin+path),env)).text(),path)
  }
})

test('authentication routes reject cross-site forms, malformed or oversized bodies and unknown actions',async()=>{
  for (const [path,body,headers,status] of [
    ['register/options','{}',{Origin:'https://elsewhere.example'},403],
    ['login/options','{}',{'Sec-Fetch-Site':'cross-site'},403],
    ['login/options','{}',{'Content-Type':'application/x-www-form-urlencoded'},415],
    ['login/verify','null',{},400],['register/verify','{',{},400],
    ['register/options','['+' '.repeat(13000)+']',{},413],
    ['logout','{}',{Origin:'null'},403],['other','{}',{},404]
  ]){
    const request=new Request(origin+'/auth/'+path,{method:'POST',body,headers:{
      Origin:origin,'Content-Type':'application/json',...headers
    }})
    const res=await worker.fetch(request,anonymous)
    assert.equal(res.status,status,path)
    assert.ok(res.headers.get('Cache-Control')?.includes('no-store'))
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),null)
  }
})

test('a signed-out session is anonymous and never cached',async()=>{
  const res=await worker.fetch(new Request(origin+'/auth/session'),anonymous)
  assert.equal(res.status,200)
  assert.deepEqual(await res.json(),{pilot:null})
  assert.match(res.headers.get('cache-control'),/no-store/)
})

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
  assert.deepEqual(await res.json(),{pilot:null,google:false})
  assert.match(res.headers.get('cache-control'),/no-store/)
})

test('a renewed session re-issues the 90-day host-only cookie',async()=>{
  const expiresAt=Date.now()+90*24*60*60*1000
  const env={
    PILOTS:{
      idFromName:k=>k,
      get:()=>({
        session:async()=>({pilot:{name:'Ace'},expiresAt,renewed:true})
      })
    },
    ROOMS:{idFromName:wrong,get:wrong}
  }
  const res=await worker.fetch(new Request(origin+'/auth/session',{headers:{Cookie:cookie}}),env)
  assert.equal(res.status,200)
  assert.equal(res.headers.get('Set-Cookie'),cookie+'; Max-Age=7776000; Path=/; HttpOnly; SameSite=Lax; Secure')
  const data=await res.json()
  assert.deepEqual(data.pilot,{name:'Ace'})
  assert.equal(data.expiresAt,expiresAt)
})
const HEX32 = "0123456789abcdef0123456789abcdef"
const ROUTES = [
  "quick",
  "relay",
  `air-${HEX32}`,
  HEX32,
  `r0-${HEX32}`,
  `air-r3-${HEX32}`,
]
const VALID_QUERY = "?v=3&role=0"
const MALFORMED_QUERIES = [
  "?v=4&role=0",
  "?role=0",
  "?v=3&role=3",
  "?v=3&v=3&role=0",
  "?role=0&v=3",
  "?v=3&role=0&name=Spoofed",
  "?v=%33&role=0",
]

const positiveEnv = (ROOMS = { idFromName: wrong, get: wrong }) => ({
  PILOTS: {
    idFromName: (k) => k,
    get: () => ({
      admit: async () => ({
        id: "A".repeat(43),
        name: "Server",
        expiresAt: Date.now() + 60000,
      }),
    }),
  },
  ROOMS,
})

test("anonymous rejects valid routes", async () => {
  for (const route of ROUTES) {
    const res = await worker.fetch(room(`${route}${VALID_QUERY}`), anonymous)
    assert.equal(res.status, 401)
  }
})

test("anonymous rejects malformed queries", async () => {
  for (const route of ROUTES) {
    for (const query of MALFORMED_QUERIES) {
      const res = await worker.fetch(
        room(`${route}${query}`, { Cookie: cookie }),
        anonymous,
      )
      assert.equal(res.status, 401)
    }
  }
})

test("authorized rejects malformed fast queries", async () => {
  const env = positiveEnv()
  for (const route of ROUTES) {
    for (const query of MALFORMED_QUERIES) {
      const res = await worker.fetch(
        room(`${route}${query}`, { Cookie: cookie }),
        env,
      )
      assert.equal(res.status, 400)
    }
  }
})

test("authorized forwards sanitized pilot entry", async () => {
  const spoofedHeader = encodeURIComponent(
    JSON.stringify({ id: "B".repeat(43), name: "Spoofed", colo: "SFO" }),
  )
  for (const route of ROUTES) {
    let forwarded = null
    const env = positiveEnv({
      idFromName: (k) => k,
      get: () => ({
        fetch: (request) => {
          forwarded = request
          return new Response(null, { status: 403 })
        },
      }),
    })
    const req = room(`${route}${VALID_QUERY}`, {
      Cookie: cookie,
      "X-Pilot-Entry": spoofedHeader,
    })
    Object.defineProperty(req, "cf", { value: { colo: "HKG" } })

    const res = await worker.fetch(req, env)
    assert.equal(res.status, 403)
    assert.ok(forwarded)
    assert.notEqual(forwarded, req)
    assert.equal(forwarded.headers.get("Cookie"), null)

    const rawEntry = forwarded.headers.get("X-Pilot-Entry")
    assert.ok(rawEntry)
    assert.notEqual(rawEntry, spoofedHeader)

    const entry = JSON.parse(decodeURIComponent(rawEntry))
    assert.equal(entry.id, "A".repeat(43))
    assert.equal(entry.name, "Server")
    assert.equal(entry.colo, "HKG")
  }
})

test("authorized omits spoofed colo without cf", async () => {
  const spoofedHeader = encodeURIComponent(
    JSON.stringify({ id: "B".repeat(43), name: "Spoofed", colo: "SFO" }),
  )
  let forwarded = null
  const env = positiveEnv({
    idFromName: (k) => k,
    get: () => ({
      fetch: (request) => {
        forwarded = request
        return new Response(null, { status: 403 })
      },
    }),
  })
  const req = room(`quick${VALID_QUERY}`, {
    Cookie: cookie,
    "X-Pilot-Entry": spoofedHeader,
  })

  const res = await worker.fetch(req, env)
  assert.equal(res.status, 403)
  assert.ok(forwarded)
  assert.equal(forwarded.headers.get("Cookie"), null)

  const entry = JSON.parse(
    decodeURIComponent(forwarded.headers.get("X-Pilot-Entry")),
  )
  assert.equal(entry.name, "Server")
  assert.notEqual(entry.colo, "SFO")
  assert.ok(entry.colo === undefined || entry.colo === null)
})

test("revoked account aborts public retry", async () => {
  let admitCalls = 0
  let roomAttempts = 0
  const env = {
    PILOTS: {
      idFromName: (k) => k,
      get: () => ({
        admit: async () => {
          admitCalls += 1
          if (admitCalls === 1) {
            return {
              id: "A".repeat(43),
              name: "Server",
              expiresAt: Date.now() + 60000,
            }
          }
          return null
        },
      }),
    },
    ROOMS: {
      idFromName: (k) => k,
      get: () => ({
        fetch: () => {
          roomAttempts += 1
          return new Response(null, { status: 409 })
        },
      }),
    },
  }

  const res = await worker.fetch(
    room(`quick${VALID_QUERY}`, { Cookie: cookie }),
    env,
  )
  assert.equal(res.status, 401)
  assert.equal(roomAttempts, 1)
  assert.equal(admitCalls, 2)
})

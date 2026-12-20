import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createStore} from './auth-store.mjs'
import {checkSite,guestCookie,guestSessionSeconds,readGuestToken,readToken,sessionCookie,sessionSeconds,token} from './auth-scope.mjs'

// Run the production queries, including DELETE RETURNING and counter guards,
// on a disposable in-memory SQLite database.
function storage(t) {
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  return createStore({
    sql:{
      exec(text,...args) {
        if(text.startsWith('CREATE TABLE')||text.startsWith('ALTER TABLE'))return db.exec(text)
        const result=db.prepare(text).all(...args)
        return {toArray:()=>result}
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN')
      try{
        const result=fn()
        db.exec('COMMIT')
        return result
      }catch(error){
        db.exec('ROLLBACK')
        throw error
      }
    }
  })
}

test('challenges are bound to a ceremony and origin, one-time and expire even without cleanup',t=>{
  const db=storage(t)
  const p={flow:'flow',purpose:'login',origin:'https://example.test',challenge:'challenge',client:'one'}
  assert.equal(db.begin(p,1),true)
  assert.equal(db.consume('flow','login','https://other.test',2),undefined)
  assert.equal(db.consume('flow','register',p.origin,3),undefined)
  assert.equal(db.consume('flow','login',p.origin,4).challenge,p.challenge)
  assert.equal(db.consume('flow','login',p.origin,5),undefined)
  assert.equal(db.begin(p,6),true)
  assert.equal(db.consume('flow','login',p.origin,120006),undefined)
})

test('per-client enrollment caps do not block existing pilots or outlive their window',t=>{
  const db=storage(t)
  const p={purpose:'register',origin:'https://example.test',challenge:'challenge',client:'one'}
  for(let i=0;i<20;i++)assert.equal(db.begin({...p,flow:String(i)},1),true)
  assert.equal(db.begin({...p,flow:'excess'},2),false)
  assert.equal(db.begin({...p,flow:'existing',purpose:'login'},2),true)
  assert.equal(db.begin({...p,flow:'other',client:'two'},3),true)
  assert.equal(db.begin({...p,flow:'reopen'},600001),true)
})

test('a replay, a duplicate credential and a concurrent lower counter never create sessions',t=>{
  const db=storage(t)
  const key={id:'test',handle:'caller',publicKey:new Uint8Array([1,2,3]),counter:1,name:'Sun'}
  assert.ok(db.issue(key,true,'session',1))
  assert.equal(db.issue({...key,name:'Changed'},true,'duplicate',2),null)
  assert.equal(db.issue({...key,id:'other'},true,'alias',2),null)
  assert.equal(db.issue(key,false,'replay',2),null)
  assert.ok(db.issue({...key,counter:4},false,'newer',2))
  assert.equal(db.issue({...key,counter:3},false,'older',3),null)
  assert.equal(db.find(key.id).name,'Sun')
  assert.equal(db.find(key.id).counter,4)
  for(const digest of ['duplicate','alias','replay','older'])assert.equal(db.session(digest,4),null)
  assert.equal(db.session('session',1+sessionSeconds*1000),null)
})

test('synced passkeys with no counter work and revocations cover active shards',t=>{
  const db=storage(t)
  const key={id:'test',handle:'caller',publicKey:new Uint8Array([1,2,3]),counter:0,name:'月'}
  db.issue(key,true,'session',1)
  for(const shard of ['invite/2','public/0','invite/2']){
    assert.equal(db.session('session',2,shard).name,key.name)
  }
  for(let i=0;i<7;i++)assert.ok(db.issue(key,false,'renew'+i,i+3))
  const {removed}=db.issue(key,false,'latest',11)
  assert.equal(removed.length,1)
  assert.equal(removed[0].token_hash,'session')
  assert.deepEqual(JSON.parse(removed[0].shards),['invite/2','public/0'])
  assert.equal(db.session('session',12),null)
  assert.equal(db.drop('latest').length,1)
  assert.equal(db.session('latest',12),null)
})

test('session cookies are host-only, HttpOnly and Secure on the public origin',()=>{
  const request=new Request('https://sd-gundam-studio.tomtang3.ai/auth/session')
  const site=checkSite(request,'GET')
  const value=token(),header=sessionCookie(site,value)
  assert.match(header,/^__Host-Pilot=[0-9a-f]{64}; Max-Age=7776000; Path=\/; HttpOnly; SameSite=Lax; Secure$/)
  assert.match(sessionCookie(site,''),/Max-Age=0;/)
  const pair=header.split(';')[0]
  const parse=cookie=>readToken(new Request(request,{headers:{cookie}}),site)
  assert.equal(parse(pair),value)
  assert.equal(parse(pair+'; '+pair),null)
  assert.equal(parse(pair+'; __Host-Pilot'),null)
  assert.equal(parse(pair+'; __Host-Pilot ='+value),null)
  assert.equal(parse('Pilot-local='+value),null)
  assert.throws(()=>checkSite(new Request('http://example.test/auth/session'),'GET'))
})

test('sessions slide forward to 90 days after the renewal threshold without churning earlier checks',t=>{
  const db=storage(t)
  const key={id:'slide',handle:'slider',publicKey:new Uint8Array([1,2,3]),counter:0,name:'Wing'}
  db.issue(key,true,'tok',1)
  const early=db.session('tok',2)
  assert.equal(early.expiresAt,1+sessionSeconds*1000)
  assert.equal(early.renewed,undefined)
  const slid=db.session('tok',120_000)
  assert.equal(slid.expiresAt,120_000+sessionSeconds*1000)
  assert.equal(slid.renewed,true)
  assert.equal(db.session('tok',120_000+sessionSeconds*1000),null)
})

test('GM bans, unbans, force-logout, config kill switches, active rooms, and append-only audit log',t=>{
  const db=storage(t)
  const key={id:'cred-gm-1',handle:'handle-gm-1',publicKey:new Uint8Array([1,2,3]),counter:0,name:'Amuro'}
  db.issue(key,true,'tok-gm-1',1000)
  db.session('tok-gm-1',1001,'v3/flight/0/0')

  const pilots=db.searchPilots('amuro',10,1002)
  assert.equal(pilots.length,1)
  assert.equal(pilots[0].handle,'handle-gm-1')
  assert.equal(pilots[0].activeSessions,1)
  assert.deepEqual(pilots[0].shards,['v3/flight/0/0'])
  assert.equal(pilots[0].banned,false)

  // Force logout revokes session and records audit
  const logout=db.forceLogoutPilot({handle:'handle-gm-1',reason:'Suspected AFK',actor:'gm@test'},1003)
  assert.equal(logout.ok,true)
  assert.equal(logout.removed.length,1)
  assert.equal(db.session('tok-gm-1',1004),null)

  // Ban blocks login and existing session
  db.issue({...key,counter:1},false,'tok-gm-2',1005)
  const ban=db.banPilot({handle:'handle-gm-1',reason:'Griefing',actor:'gm@test',durationMs:60_000},1006)
  assert.equal(ban.ok,true)
  assert.equal(ban.removed.length,1)
  assert.equal(db.session('tok-gm-2',1007),null)
  assert.equal(db.issue({...key,counter:2},false,'tok-gm-3',1008).banned,true)

  // Unban restores login
  assert.equal(db.unbanPilot({handle:'handle-gm-1',reason:'Resolved',actor:'gm@test'},1009).ok,true)
  assert.ok(db.issue({...key,counter:2},false,'tok-gm-3',1010).expiresAt)

  // Kill switch config + audit
  const cfg=db.setConfig({maintenance:{enabled:true,message:'Patching'},pausePvp:true},{actor:'gm@test',reason:'Deploy v2'},1011)
  assert.equal(cfg.maintenance.enabled,true)
  assert.equal(cfg.pausePvp,true)
  assert.equal(cfg.pauseMatchmaking,false)

  // Active room presence & overview
  db.upsertActiveRoom({shard:'v3/flight/0/0',room:'flight',mode:'flight',region:'apac',players:12,softCap:64,hardCap:100,damagePct:24},1012)
  const rooms=db.listActiveRooms(1013)
  assert.equal(rooms.length,1)
  assert.equal(rooms[0].players,12)
  assert.equal(db.overview(1013).estimatedCcu,12)

  // Audit entries are newest-first and contain all 4 actions
  const audit=db.listAudit(10)
  assert.deepEqual(audit.map(a=>a.action),['config_update','unban_pilot','ban_pilot','force_logout'])
})

test('guest cookies stay isolated from __Host-Pilot and obey strict host-only parsing',()=>{
  const request=new Request('https://sd-gundam-studio.tomtang3.ai/auth/guest')
  const site=checkSite(request,'GET')
  const value=token(),header=guestCookie(site,value)
  assert.match(header,/^__Host-Pilot-Guest=[0-9a-f]{64}; Max-Age=7200; Path=\/; HttpOnly; SameSite=Lax; Secure$/)
  assert.match(guestCookie(site,''),/^__Host-Pilot-Guest=; Max-Age=0;/)
  const pair=header.split(';')[0]
  const req=cookie=>new Request(request,{headers:{cookie}})
  assert.equal(readGuestToken(req(pair),site),value)
  // readToken MUST ignore guest cookie completely
  assert.equal(readToken(req(pair),site),null)
  assert.equal(readGuestToken(req(pair+'; '+pair),site),null)
  assert.equal(readGuestToken(req('Pilot-Guest-local='+value),site),null)
  // Both cookies present independently
  const pilotTok=token()
  const both=req(`__Host-Pilot=${pilotTok}; ${pair}`)
  assert.equal(readToken(both,site),pilotTok)
  assert.equal(readGuestToken(both,site),value)
})

test('guest sessions are rate-limited, pruned, isolated from rename/follow/session, and respect bans',t=>{
  const db=storage(t)
  let seq=0
  const nextHandle=()=>String(++seq).padStart(43,'G')
  const t0=1_000_000
  const issued=db.issueGuest({createHandle:nextHandle,defaultName:'Guest 1001',client:'ip-a'},'gtok-1',t0)
  assert.equal(issued.guest,true)
  assert.equal(issued.name,'Guest 1001')
  assert.equal(issued.expiresAt,t0+guestSessionSeconds*1000)

  // Guest token works in guestSession, tracks shards, NEVER renews 90d expiry, NEVER creates follow_tokens
  const active=db.guestSession('gtok-1',t0+120_000,'v3/flight/0/0')
  assert.equal(active.id,issued.id)
  assert.equal(active.name,'Guest 1001')
  assert.equal(active.guest,true)
  assert.equal(active.expiresAt,t0+guestSessionSeconds*1000)
  assert.equal(active.renewed,undefined)
  assert.equal(active.followCode,undefined)

  // Guest token MUST be rejected by session(), rename(), and resolveFollow()
  assert.equal(db.session('gtok-1',t0+120_000),null)
  assert.equal(db.rename('gtok-1','Sneaky',t0+120_000),null)
  const ownerKey={id:'owner-cred',handle:'O'.repeat(43),publicKey:new Uint8Array([1]),counter:0,name:'Host'}
  db.issue(ownerKey,true,'owner-tok',t0)
  const ownerAdm=db.session('owner-tok',t0+1000,'v3/flight/0/0','flight')
  assert.ok(ownerAdm?.followCode)
  assert.equal(db.resolveFollow('gtok-1',ownerAdm.followCode,'flight',t0+2000),null)

  // Guest respects bans
  const ban=db.banPilot({handle:issued.id,reason:'Spam',actor:'gm@test'},t0+3000)
  assert.equal(ban.ok,true)
  assert.equal(ban.removed.length,1)
  assert.equal(db.guestSession('gtok-1',t0+3001),null)

  // Rate limit: 30 per 10-minute window per client IP; 31st blocked; other IP allowed
  for(let i=1;i<30;i++){
    const res=db.issueGuest({createHandle:nextHandle,defaultName:'Guest '+(1001+i),client:'ip-a'},'gtok-r-'+i,t0+4000+i)
    assert.equal(res.guest,true,'attempt '+i)
  }
  const blocked=db.issueGuest({createHandle:nextHandle,defaultName:'Guest 9999',client:'ip-a'},'gtok-over',t0+5000)
  assert.deepEqual(blocked,{rateLimited:true})
  const otherIp=db.issueGuest({createHandle:nextHandle,defaultName:'Guest 2001',client:'ip-b'},'gtok-b',t0+5000)
  assert.equal(otherIp.guest,true)

  // Expiry & orphan pruning after 2h TTL
  const afterExpiry=t0+guestSessionSeconds*1000+10_000
  assert.equal(db.guestSession('gtok-b',afterExpiry),null)
  const fresh=db.issueGuest({createHandle:nextHandle,defaultName:'Guest 3001',client:'ip-a'},'gtok-fresh',afterExpiry)
  assert.equal(fresh.guest,true)
  // Expired unbanned guest credentials should have been pruned while banned guest & real owner remain
  const remaining=db.searchPilots('',100,afterExpiry+1)
  assert.ok(remaining.some(p=>p.handle===issued.id&&p.banned))
  assert.ok(remaining.some(p=>p.handle===ownerKey.handle))
  assert.ok(remaining.some(p=>p.handle===fresh.id))
  assert.ok(!remaining.some(p=>p.handle===otherIp.id))
})

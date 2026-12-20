import {guestSessionSeconds,sessionSeconds} from './auth-scope.mjs'
import {createRateWindow} from './rate-window.mjs'

const limits={register:20,login:60,guest:30}
const challengeTTL=120_000, rateWindow=600_000, maxSessions=8, followTTL=4*3600_000, renewThresholdMs=60_000
const cleanupIntervalMs=60_000

function randomFollowCode(room) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0')
  return 'fw-' + (room === 'pvp' ? 'p' : 'f') + '-' + hex
}

// All writes for one ceremony run in the same SQLite-backed authority.
// Bearer cookies and raw addresses never enter these tables.
export function createStore(storage) {
  const query=(sql,...args)=>storage.sql.exec(sql,...args).toArray()
  const first=(...args)=>query(...args)[0]
  const tx=fn=>storage.transactionSync(fn)
  const rates=createRateWindow({windowMs:rateWindow,limit:limits.login,maxKeys:8192})
  let lastCleanupAt=-Infinity
  let lastFollowCleanupAt=-Infinity
  let configCache=null
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS credentials ('+
      'id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, name TEXT NOT NULL,'+
      'public_key BLOB NOT NULL, counter INTEGER NOT NULL CHECK(counter BETWEEN 0 AND 4294967295)) STRICT;'+
    'CREATE TABLE IF NOT EXISTS challenges ('+
      'flow TEXT PRIMARY KEY, purpose TEXT NOT NULL, origin TEXT NOT NULL, challenge TEXT NOT NULL,'+
      'handle TEXT, name TEXT, expiry INTEGER NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS challenge_deadline ON challenges(expiry);'+
    'CREATE TABLE IF NOT EXISTS sessions ('+
      'token_hash TEXT PRIMARY KEY, credential TEXT NOT NULL REFERENCES credentials(id) ON DELETE CASCADE,'+
      'created INTEGER NOT NULL, expiry INTEGER NOT NULL, shards TEXT NOT NULL DEFAULT \'[]\') STRICT;'+
    'CREATE INDEX IF NOT EXISTS session_owner ON sessions(credential,created,token_hash);'+
    'CREATE INDEX IF NOT EXISTS session_deadline ON sessions(expiry);'+
    'CREATE TABLE IF NOT EXISTS follow_tokens ('+
      'code TEXT PRIMARY KEY, room TEXT NOT NULL, shard TEXT NOT NULL,'+
      'owner_session TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,'+
      'expires INTEGER NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS follow_owner ON follow_tokens(owner_session,room,shard);'+
    'CREATE INDEX IF NOT EXISTS follow_deadline ON follow_tokens(expires);'+
    'CREATE TABLE IF NOT EXISTS bans ('+
      'handle TEXT PRIMARY KEY, name TEXT NOT NULL, reason TEXT NOT NULL,'+
      'actor TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER) STRICT;'+
    'CREATE INDEX IF NOT EXISTS bans_expires ON bans(expires) WHERE expires IS NOT NULL;'+
    'CREATE TABLE IF NOT EXISTS gm_config ('+
      'key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL, actor TEXT NOT NULL) STRICT;'+
    'CREATE TABLE IF NOT EXISTS gm_audit ('+
      'id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL,'+
      'action TEXT NOT NULL, target TEXT NOT NULL, reason TEXT NOT NULL, details TEXT NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS gm_audit_ts ON gm_audit(ts DESC);'+
    'CREATE TABLE IF NOT EXISTS active_rooms ('+
      'shard TEXT PRIMARY KEY, room TEXT NOT NULL, mode TEXT NOT NULL, region TEXT NOT NULL,'+
      'players INTEGER NOT NULL, soft_cap INTEGER NOT NULL, hard_cap INTEGER NOT NULL,'+
      'damage_pct INTEGER NOT NULL, updated INTEGER NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS active_rooms_updated ON active_rooms(updated)'
  )
  try{storage.sql.exec("ALTER TABLE credentials ADD COLUMN provider TEXT NOT NULL DEFAULT 'passkey'")}catch{}
  storage.sql.exec("CREATE INDEX IF NOT EXISTS credentials_guest ON credentials(id) WHERE provider='guest'")

  function pruneExpired(now) {
    if(now-lastCleanupAt<cleanupIntervalMs&&now>=lastCleanupAt)return []
    lastCleanupAt=now
    query('DELETE FROM challenges WHERE rowid IN (SELECT rowid FROM challenges WHERE expiry<=? ORDER BY expiry LIMIT 64)',now)
    return query(
      'DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expiry<=? ORDER BY expiry LIMIT 64) '+
      'RETURNING credential',
      now
    )
  }

  function pruneOrphanGuests(expiredSessions) {
    for(const row of expiredSessions){
      if(typeof row.credential==='string'&&row.credential.startsWith('guest:')){
        query(
          "DELETE FROM credentials WHERE id=? AND provider='guest' "+
          'AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.credential=credentials.id) '+
          'AND NOT EXISTS (SELECT 1 FROM bans b WHERE b.handle=credentials.handle)',
          row.credential
        )
      }
    }
  }

  function checkRate(purpose,client,now) {
    const cap=limits[purpose]??limits.login
    return rates.take(`${purpose}:${client}`,now,cap)
  }

  function begin({flow,purpose,origin,challenge,handle,name,client},now) {
    if(!rates.take(`${purpose}:${client}`,now,limits[purpose]??limits.login))return false
    return tx(()=>{
      pruneOrphanGuests(pruneExpired(now))
      query('INSERT INTO challenges VALUES(?,?,?,?,?,?,?)',flow,purpose,origin,challenge,
        handle??null,name??null,now+challengeTTL)
      return true
    })
  }

  function consume(flow,purpose,origin,now) {
    return first('DELETE FROM challenges WHERE flow=? AND purpose=? AND origin=? AND expiry>? '+
      'RETURNING challenge,handle,name',flow,purpose,origin,now)
  }

  function activeBan(handle,now) {
    const ban=first('SELECT handle,name,reason,actor,created,expires FROM bans WHERE handle=?',handle)??null
    if(!ban)return null
    if(ban.expires!==null&&ban.expires<=now){
      query('DELETE FROM bans WHERE handle=? AND expires IS NOT NULL AND expires<=?',handle,now)
      return null
    }
    return ban
  }

  function recordAudit({actor,action,target,reason,details},now=Date.now()) {
    const cleanActor=String(actor||'system').slice(0,120)
    const cleanAction=String(action||'unknown').slice(0,48)
    const cleanTarget=String(target||'').slice(0,160)
    const cleanReason=String(reason||'').slice(0,200)
    const cleanDetails=typeof details==='string'?details.slice(0,1000):JSON.stringify(details??{}).slice(0,1000)
    return first(
      'INSERT INTO gm_audit(ts,actor,action,target,reason,details) VALUES(?,?,?,?,?,?) RETURNING *',
      now,cleanActor,cleanAction,cleanTarget,cleanReason,cleanDetails
    )
  }

  function find(id) {
    const row=first("SELECT * FROM credentials WHERE id=? AND provider='passkey'",id)
    if(row)return {id,handle:row.handle,name:row.name,publicKey:new Uint8Array(row.public_key),counter:row.counter}
  }

  // Authentication can yield on a crypto operation. A second login may have
  // advanced the counter before this transaction starts. Compare on write too.
  function issue(key,register,hash,now) {
    return tx(()=>{
      if(!register){
        const ban=activeBan(key.handle,now)
        if(ban)return {banned:true,reason:ban.reason,expires:ban.expires}
      }
      const ok=register
        ?first("INSERT INTO credentials(id,handle,name,public_key,counter,provider) VALUES(?,?,?,?,?,'passkey') ON CONFLICT DO NOTHING RETURNING id",
          key.id,key.handle,key.name,new Uint8Array(key.publicKey).buffer,key.counter)
        :first("UPDATE credentials SET counter=? WHERE id=? AND provider='passkey' AND "+
          '((counter=0 AND ?=0) OR counter<?) RETURNING id',key.counter,key.id,key.counter,key.counter)
      if(!ok)return null
      const removed=query('DELETE FROM sessions WHERE token_hash IN ('+
        'SELECT token_hash FROM sessions WHERE credential=? ORDER BY created DESC,token_hash DESC LIMIT -1 OFFSET ?) '+
        'RETURNING token_hash,shards',key.id,maxSessions-1)
      const expiresAt=now+sessionSeconds*1000
      query('INSERT INTO sessions(token_hash,credential,created,expiry) VALUES(?,?,?,?)',hash,key.id,now,expiresAt)
      return {expiresAt,removed}
    })
  }

  function issueGoogle({sub,defaultName,createHandle},hash,now) {
    const id='google:'+sub
    return tx(()=>{
      let row=first("SELECT id,handle,name FROM credentials WHERE id=? AND provider='google'",id)
      const created=!row
      if(!row){
        const handle=createHandle()
        query("INSERT INTO credentials(id,handle,name,public_key,counter,provider) VALUES(?,?,?,?,0,'google')",
          id,handle,defaultName,new Uint8Array(0))
        row={id,handle,name:defaultName}
      }else{
        const ban=activeBan(row.handle,now)
        if(ban)return {banned:true,reason:ban.reason,expires:ban.expires}
      }
      const removed=query('DELETE FROM sessions WHERE token_hash IN ('+
        'SELECT token_hash FROM sessions WHERE credential=? ORDER BY created DESC,token_hash DESC LIMIT -1 OFFSET ?) '+
        'RETURNING token_hash,shards',id,maxSessions-1)
      const expiresAt=now+sessionSeconds*1000
      query('INSERT INTO sessions(token_hash,credential,created,expiry) VALUES(?,?,?,?)',hash,id,now,expiresAt)
      return {name:row.name,expiresAt,removed,created}
    })
  }

  function issueGuest({createHandle,defaultName,client},hash,now) {
    if(!rates.take(`guest:${client}`,now,limits.guest))return {rateLimited:true}
    return tx(()=>{
      pruneOrphanGuests(pruneExpired(now))
      const handle=createHandle()
      const id='guest:'+handle
      const expiresAt=now+guestSessionSeconds*1000
      query("INSERT INTO credentials(id,handle,name,public_key,counter,provider) VALUES(?,?,?,?,0,'guest')",
        id,handle,defaultName,new Uint8Array(0))
      query('INSERT INTO sessions(token_hash,credential,created,expiry) VALUES(?,?,?,?)',hash,id,now,expiresAt)
      return {id:handle,name:defaultName,expiresAt,guest:true}
    })
  }

  function guestSession(hash,now,shard) {
    return tx(()=>{
      const row=first('SELECT c.handle AS id,c.name,s.expiry AS expiresAt,s.shards FROM sessions s '+
        "JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>? AND c.provider='guest'",hash,now)
      if(!row)return null
      if(activeBan(row.id,now))return null
      if(shard){
        const shards=JSON.parse(row.shards)
        if(!shards.includes(shard)){
          shards.push(shard)
          query('UPDATE sessions SET shards=? WHERE token_hash=?',JSON.stringify(shards),hash)
        }
      }
      return {id:row.id,name:row.name,expiresAt:row.expiresAt,guest:true}
    })
  }

  function rename(hash,newName,now) {
    return tx(()=>{
      const row=first('SELECT s.credential,s.expiry AS expiresAt FROM sessions s '+
        "JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>? AND c.provider!='guest'",hash,now)
      if(!row)return null
      const nextExpiry=now+sessionSeconds*1000
      query('UPDATE credentials SET name=? WHERE id=?',newName,row.credential)
      query('UPDATE sessions SET expiry=? WHERE token_hash=?',nextExpiry,hash)
      return {name:newName,expiresAt:nextExpiry,renewed:true}
    })
  }

  function session(hash,now,shard,followRoom) {
    return tx(()=>{
      const row=first('SELECT c.handle AS id,c.name,s.expiry AS expiresAt,s.shards FROM sessions s '+
        "JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>? AND c.provider!='guest'",hash,now)
      if(!row)return null
      if(activeBan(row.id,now))return null
      let renewed=false
      const nextExpiry=now+sessionSeconds*1000
      if(!shard && nextExpiry-row.expiresAt>=renewThresholdMs){
        query('UPDATE sessions SET expiry=? WHERE token_hash=?',nextExpiry,hash)
        row.expiresAt=nextExpiry
        renewed=true
      }
      if(shard){
        const shards=JSON.parse(row.shards)
        if(!shards.includes(shard)){
          shards.push(shard)
          query('UPDATE sessions SET shards=? WHERE token_hash=?',JSON.stringify(shards),hash)
        }
      }
      let followCode
      if(shard && (followRoom==='flight'||followRoom==='pvp')){
        if(now-lastFollowCleanupAt>=cleanupIntervalMs||now<lastFollowCleanupAt){
          query('DELETE FROM follow_tokens WHERE rowid IN (SELECT rowid FROM follow_tokens WHERE expires<=? ORDER BY expires LIMIT 16)',now)
          lastFollowCleanupAt=now
        }
        const expires=Math.min(row.expiresAt,now+followTTL)
        const existing=first('SELECT code FROM follow_tokens WHERE owner_session=? AND room=? AND shard=? AND expires>?',hash,followRoom,shard,now)
        if(existing){
          followCode=existing.code
          query('UPDATE follow_tokens SET expires=? WHERE code=?',expires,followCode)
        }else{
          followCode=randomFollowCode(followRoom)
          query('INSERT INTO follow_tokens(code,room,shard,owner_session,expires) VALUES(?,?,?,?,?)',
            followCode,followRoom,shard,hash,expires)
        }
      }
      return followCode
        ? {id:row.id,name:row.name,expiresAt:row.expiresAt,followCode,...(renewed&&{renewed:true})}
        : {id:row.id,name:row.name,expiresAt:row.expiresAt,...(renewed&&{renewed:true})}
    })
  }

  function resolveFollow(hash,code,mode,now) {
    return tx(()=>{
      const target=first('SELECT f.room,f.shard,f.expires FROM follow_tokens f '+
        'JOIN sessions os ON os.token_hash=f.owner_session '+
        'WHERE f.code=? AND f.room=? AND f.expires>? AND os.expiry>?',code,mode,now,now)
      if(!target)return {error:'expired_follow'}
      const row=first('SELECT c.handle AS id,c.name,s.expiry AS expiresAt,s.shards FROM sessions s '+
        "JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>? AND c.provider!='guest'",hash,now)
      if(!row)return null
      if(activeBan(row.id,now))return null
      const shards=JSON.parse(row.shards)
      if(!shards.includes(target.shard)){
        shards.push(target.shard)
        query('UPDATE sessions SET shards=? WHERE token_hash=?',JSON.stringify(shards),hash)
      }
      return {id:row.id,name:row.name,expiresAt:row.expiresAt,room:target.room,shard:target.shard}
    })
  }

  function drop(hash) {
    return tx(()=>{
      const removed=query('DELETE FROM sessions WHERE token_hash=? RETURNING credential,token_hash,shards',hash)
      pruneOrphanGuests(removed)
      return removed.map(({token_hash,shards})=>({token_hash,shards}))
    })
  }

  function parseJsonSafe(raw,fallback) {
    try{return JSON.parse(raw)}catch{return fallback}
  }

  function loadConfigCache() {
    if(configCache)return configCache
    const rows=query('SELECT key,value,updated,actor FROM gm_config')
    const cached={
      maintenance:{enabled:false,message:''},
      pauseMatchmaking:false,
      pausePvp:false,
      rawBroadcast:null,
      updatedAt:0,
      updatedBy:''
    }
    for(const r of rows){
      if(r.updated>cached.updatedAt){cached.updatedAt=r.updated;cached.updatedBy=r.actor}
      if(r.key==='maintenance'){
        const val=parseJsonSafe(r.value,null)
        if(val&&typeof val==='object')cached.maintenance={enabled:!!val.enabled,message:String(val.message||'').slice(0,160)}
      }else if(r.key==='pause_matchmaking'){
        cached.pauseMatchmaking=r.value==='true'
      }else if(r.key==='pause_pvp'){
        cached.pausePvp=r.value==='true'
      }else if(r.key==='broadcast'){
        const val=parseJsonSafe(r.value,null)
        if(val&&typeof val==='object'&&val.message){
          cached.rawBroadcast={id:String(val.id||''),message:String(val.message).slice(0,160),expires:val.expires??null}
        }
      }
    }
    configCache=cached
    return cached
  }

  function getConfig(now=Date.now()) {
    const c=loadConfigCache()
    const b=c.rawBroadcast&&(!c.rawBroadcast.expires||c.rawBroadcast.expires>now)?{...c.rawBroadcast}:null
    return {
      maintenance:{...c.maintenance},
      pauseMatchmaking:c.pauseMatchmaking,
      pausePvp:c.pausePvp,
      broadcast:b,
      updatedAt:c.updatedAt,
      updatedBy:c.updatedBy
    }
  }

  function setConfig(patch,{actor,reason},now=Date.now()) {
    return tx(()=>{
      const changes={}
      const write=(k,v)=>query(
        'INSERT INTO gm_config(key,value,updated,actor) VALUES(?,?,?,?) '+
        'ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated,actor=excluded.actor',
        k,v,now,String(actor||'gm').slice(0,120)
      )
      if(patch.maintenance&&typeof patch.maintenance==='object'){
        const val={enabled:!!patch.maintenance.enabled,message:String(patch.maintenance.message||'').slice(0,160)}
        write('maintenance',JSON.stringify(val))
        changes.maintenance=val
      }
      if(typeof patch.pauseMatchmaking==='boolean'){
        write('pause_matchmaking',patch.pauseMatchmaking?'true':'false')
        changes.pauseMatchmaking=patch.pauseMatchmaking
      }
      if(typeof patch.pausePvp==='boolean'){
        write('pause_pvp',patch.pausePvp?'true':'false')
        changes.pausePvp=patch.pausePvp
      }
      if(patch.broadcast===null){
        query("DELETE FROM gm_config WHERE key='broadcast'")
        changes.broadcast=null
      }else if(patch.broadcast&&typeof patch.broadcast==='object'&&typeof patch.broadcast.message==='string'){
        const msg=patch.broadcast.message.trim().slice(0,160)
        if(msg){
          const ttlMs=Number.isFinite(patch.broadcast.ttlMs)?Math.max(60_000,Math.min(7*86400_000,patch.broadcast.ttlMs)):3600_000
          const val={id:String(Date.now()),message:msg,expires:now+ttlMs}
          write('broadcast',JSON.stringify(val))
          changes.broadcast=val
        }
      }
      recordAudit({actor,action:'config_update',target:'global',reason,details:changes},now)
      configCache=null
      return getConfig(now)
    })
  }

  function searchPilots(q='',limit=30,now=Date.now()) {
    const cap=Math.max(1,Math.min(100,Math.floor(Number(limit)||30)))
    query('DELETE FROM bans WHERE expires IS NOT NULL AND expires<=?',now)
    const term=String(q||'').trim().toLowerCase()
    const rows=term
      ?query(
        'SELECT c.handle,c.name,c.provider,b.reason AS ban_reason,b.expires AS ban_expires,'+
        'COUNT(CASE WHEN s.expiry>? THEN 1 END) AS active_sessions,'+
        'MAX(CASE WHEN s.expiry>? THEN s.created END) AS last_created,'+
        "GROUP_CONCAT(CASE WHEN s.expiry>? THEN s.shards END,'|') AS shards_joined "+
        'FROM credentials c LEFT JOIN sessions s ON s.credential=c.id LEFT JOIN bans b ON b.handle=c.handle '+
        'WHERE LOWER(c.name) LIKE ? OR LOWER(c.handle) LIKE ? OR LOWER(c.provider) LIKE ? '+
        'GROUP BY c.id ORDER BY active_sessions DESC,last_created DESC,c.name ASC LIMIT ?',
        now,now,now,'%'+term+'%','%'+term+'%','%'+term+'%',cap
      )
      :query(
        'SELECT c.handle,c.name,c.provider,b.reason AS ban_reason,b.expires AS ban_expires,'+
        'COUNT(CASE WHEN s.expiry>? THEN 1 END) AS active_sessions,'+
        'MAX(CASE WHEN s.expiry>? THEN s.created END) AS last_created,'+
        "GROUP_CONCAT(CASE WHEN s.expiry>? THEN s.shards END,'|') AS shards_joined "+
        'FROM credentials c LEFT JOIN sessions s ON s.credential=c.id LEFT JOIN bans b ON b.handle=c.handle '+
        'GROUP BY c.id ORDER BY (b.handle IS NOT NULL) DESC,active_sessions DESC,last_created DESC,c.name ASC LIMIT ?',
        now,now,now,cap
      )
    return rows.map(r=>{
      const shards=new Set()
      if(typeof r.shards_joined==='string'){
        for(const part of r.shards_joined.split('|')){
          const arr=parseJsonSafe(part,[])
          if(Array.isArray(arr))for(const k of arr)shards.add(k)
        }
      }
      return {
        handle:r.handle,
        name:r.name,
        provider:r.provider,
        activeSessions:Number(r.active_sessions||0),
        shards:[...shards],
        banned:r.ban_reason!=null,
        banReason:r.ban_reason??null,
        banExpires:r.ban_expires??null,
        lastCreated:r.last_created??null
      }
    })
  }

  function listActiveSessions(limit=50,now=Date.now()) {
    const cap=Math.max(1,Math.min(100,Math.floor(Number(limit)||50)))
    const rows=query(
      'SELECT c.handle,c.name,c.provider,s.created,s.expiry,s.shards FROM sessions s '+
      'JOIN credentials c ON c.id=s.credential WHERE s.expiry>? ORDER BY s.created DESC LIMIT ?',
      now,cap
    )
    return rows.map(r=>({
      handle:r.handle,
      name:r.name,
      provider:r.provider,
      created:r.created,
      expiry:r.expiry,
      shards:parseJsonSafe(r.shards,[])
    }))
  }

  function banPilot({handle,reason,actor,durationMs=null},now=Date.now()) {
    return tx(()=>{
      const pilot=first('SELECT id,handle,name FROM credentials WHERE handle=?',handle)
      if(!pilot)return {error:'not_found'}
      const expires=Number.isFinite(durationMs)&&durationMs>0?now+Math.floor(durationMs):null
      const cleanReason=String(reason||'GM action').slice(0,200)
      query(
        'INSERT INTO bans(handle,name,reason,actor,created,expires) VALUES(?,?,?,?,?,?) '+
        'ON CONFLICT(handle) DO UPDATE SET name=excluded.name,reason=excluded.reason,actor=excluded.actor,created=excluded.created,expires=excluded.expires',
        pilot.handle,pilot.name,cleanReason,String(actor||'gm').slice(0,120),now,expires
      )
      const removed=query('DELETE FROM sessions WHERE credential=? RETURNING token_hash,shards',pilot.id)
      recordAudit({actor,action:'ban_pilot',target:`${pilot.name} (${pilot.handle.slice(0,8)})`,reason:cleanReason,details:{handle:pilot.handle,expires,revokedSessions:removed.length}},now)
      return {ok:true,removed,name:pilot.name,expires}
    })
  }

  function unbanPilot({handle,reason,actor},now=Date.now()) {
    return tx(()=>{
      const deleted=first('DELETE FROM bans WHERE handle=? RETURNING handle,name',handle)
      if(!deleted)return {error:'not_found'}
      recordAudit({actor,action:'unban_pilot',target:`${deleted.name} (${deleted.handle.slice(0,8)})`,reason,details:{handle:deleted.handle}},now)
      return {ok:true,name:deleted.name}
    })
  }

  function forceLogoutPilot({handle,reason,actor},now=Date.now()) {
    return tx(()=>{
      const pilot=first('SELECT id,handle,name FROM credentials WHERE handle=?',handle)
      if(!pilot)return {error:'not_found'}
      const removed=query('DELETE FROM sessions WHERE credential=? RETURNING token_hash,shards',pilot.id)
      recordAudit({actor,action:'force_logout',target:`${pilot.name} (${pilot.handle.slice(0,8)})`,reason,details:{handle:pilot.handle,revokedSessions:removed.length}},now)
      return {ok:true,removed,name:pilot.name}
    })
  }

  function upsertActiveRoom(info,now=Date.now()) {
    if(!info||typeof info.shard!=='string')return false
    if((info.players??0)<=0){
      query('DELETE FROM active_rooms WHERE shard=? AND room=?',info.shard,String(info.room||''))
      return true
    }
    query(
      'INSERT INTO active_rooms(shard,room,mode,region,players,soft_cap,hard_cap,damage_pct,updated) '+
      'VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(shard) DO UPDATE SET '+
      'room=excluded.room,mode=excluded.mode,region=excluded.region,players=excluded.players,'+
      'soft_cap=excluded.soft_cap,hard_cap=excluded.hard_cap,damage_pct=excluded.damage_pct,updated=excluded.updated',
      info.shard,String(info.room||''),String(info.mode||''),String(info.region||''),
      Math.max(0,Math.floor(info.players||0)),Math.max(0,Math.floor(info.softCap||10)),
      Math.max(0,Math.floor(info.hardCap||10)),Math.max(0,Math.min(100,Math.floor(info.damagePct||0))),now
    )
    return true
  }

  function listActiveRooms(now=Date.now()) {
    query('DELETE FROM active_rooms WHERE updated<?',now-300_000)
    return query('SELECT shard,room,mode,region,players,soft_cap AS softCap,hard_cap AS hardCap,damage_pct AS damagePct,updated FROM active_rooms ORDER BY players DESC,updated DESC')
  }

  function listAudit(limit=100) {
    const cap=Math.max(1,Math.min(200,Math.floor(Number(limit)||100)))
    return query('SELECT id,ts,actor,action,target,reason,details FROM gm_audit ORDER BY id DESC LIMIT ?',cap)
  }

  function overview(now=Date.now()) {
    query('DELETE FROM bans WHERE expires IS NOT NULL AND expires<=?',now)
    query('DELETE FROM active_rooms WHERE updated<?',now-300_000)
    const totalPilots=Number(first('SELECT COUNT(*) AS n FROM credentials')?.n||0)
    const registeredPilots=Number(first("SELECT COUNT(*) AS n FROM credentials WHERE provider!='guest'")?.n||0)
    const activeGuestPilots=Number(first(
      "SELECT COUNT(DISTINCT s.credential) AS n FROM sessions s JOIN credentials c ON c.id=s.credential WHERE s.expiry>? AND c.provider='guest'",
      now
    )?.n||0)
    const activeSessions=Number(first('SELECT COUNT(*) AS n FROM sessions WHERE expiry>?',now)?.n||0)
    const activeBans=Number(first('SELECT COUNT(*) AS n FROM bans')?.n||0)
    const rooms=query('SELECT COUNT(*) AS rooms,COALESCE(SUM(players),0) AS ccu FROM active_rooms')[0]
    return {
      totalPilots,
      registeredPilots,
      activeGuestPilots,
      activeSessions,
      activeBans,
      activeRooms:Number(rooms?.rooms||0),
      estimatedCcu:Number(rooms?.ccu||0)
    }
  }

  return {
    begin,checkRate,consume,find,issue,issueGoogle,issueGuest,guestSession,rename,session,resolveFollow,drop,
    activeBan,recordAudit,getConfig,setConfig,searchPilots,listActiveSessions,
    banPilot,unbanPilot,forceLogoutPilot,upsertActiveRoom,listActiveRooms,listAudit,overview
  }
}

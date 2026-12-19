import {sessionSeconds} from './auth-scope.mjs'

const limits={register:20,login:60}
const challengeTTL=120_000, rateWindow=600_000, maxSessions=8, followTTL=4*3600_000, renewThresholdMs=60_000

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
  storage.sql.exec(
    'CREATE TABLE IF NOT EXISTS credentials ('+
      'id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, name TEXT NOT NULL,'+
      'public_key BLOB NOT NULL, counter INTEGER NOT NULL CHECK(counter BETWEEN 0 AND 4294967295)) STRICT;'+
    'CREATE TABLE IF NOT EXISTS challenges ('+
      'flow TEXT PRIMARY KEY, purpose TEXT NOT NULL, origin TEXT NOT NULL, challenge TEXT NOT NULL,'+
      'handle TEXT, name TEXT, expiry INTEGER NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS challenge_deadline ON challenges(expiry);'+
    'CREATE TABLE IF NOT EXISTS rates (client TEXT NOT NULL, purpose TEXT NOT NULL, expiry INTEGER NOT NULL) STRICT;'+
    'CREATE INDEX IF NOT EXISTS rate_client ON rates(client,purpose,expiry);'+
    'CREATE INDEX IF NOT EXISTS rate_deadline ON rates(expiry);'+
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
    'CREATE INDEX IF NOT EXISTS follow_deadline ON follow_tokens(expires)'
  )
  try{storage.sql.exec("ALTER TABLE credentials ADD COLUMN provider TEXT NOT NULL DEFAULT 'passkey'")}catch{}

  function checkRate(purpose,client,now) {
    return tx(()=>{
      query('DELETE FROM rates WHERE rowid IN (SELECT rowid FROM rates WHERE expiry<=? ORDER BY expiry LIMIT 64)',now)
      const {n}=first('SELECT COUNT(*) AS n FROM rates WHERE client=? AND purpose=? AND expiry>?',client,purpose,now)
      if(n>=(limits[purpose]??limits.login))return false
      query('INSERT INTO rates VALUES(?,?,?)',client,purpose,now+rateWindow)
      return true
    })
  }

  function begin({flow,purpose,origin,challenge,handle,name,client},now) {
    return tx(()=>{
      for(const table of ['challenges','rates','sessions']){
        query('DELETE FROM '+table+' WHERE rowid IN (SELECT rowid FROM '+table+
          ' WHERE expiry<=? ORDER BY expiry LIMIT 64)',now)
      }
      const {n}=first('SELECT COUNT(*) AS n FROM rates WHERE client=? AND purpose=? AND expiry>?',client,purpose,now)
      if(n>=limits[purpose])return false
      query('INSERT INTO rates VALUES(?,?,?)',client,purpose,now+rateWindow)
      query('INSERT INTO challenges VALUES(?,?,?,?,?,?,?)',flow,purpose,origin,challenge,
        handle??null,name??null,now+challengeTTL)
      return true
    })
  }

  function consume(flow,purpose,origin,now) {
    return first('DELETE FROM challenges WHERE flow=? AND purpose=? AND origin=? AND expiry>? '+
      'RETURNING challenge,handle,name',flow,purpose,origin,now)
  }

  function find(id) {
    const row=first("SELECT * FROM credentials WHERE id=? AND provider='passkey'",id)
    if(row)return {id,handle:row.handle,name:row.name,publicKey:new Uint8Array(row.public_key),counter:row.counter}
  }

  // Authentication can yield on a crypto operation. A second login may have
  // advanced the counter before this transaction starts. Compare on write too.
  function issue(key,register,hash,now) {
    return tx(()=>{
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
      let row=first("SELECT id,name FROM credentials WHERE id=? AND provider='google'",id)
      const created=!row
      if(!row){
        query("INSERT INTO credentials(id,handle,name,public_key,counter,provider) VALUES(?,?,?,?,0,'google')",
          id,createHandle(),defaultName,new Uint8Array(0))
        row={id,name:defaultName}
      }
      const removed=query('DELETE FROM sessions WHERE token_hash IN ('+
        'SELECT token_hash FROM sessions WHERE credential=? ORDER BY created DESC,token_hash DESC LIMIT -1 OFFSET ?) '+
        'RETURNING token_hash,shards',id,maxSessions-1)
      const expiresAt=now+sessionSeconds*1000
      query('INSERT INTO sessions(token_hash,credential,created,expiry) VALUES(?,?,?,?)',hash,id,now,expiresAt)
      return {name:row.name,expiresAt,removed,created}
    })
  }

  function rename(hash,newName,now) {
    return tx(()=>{
      const row=first('SELECT s.credential,s.expiry AS expiresAt FROM sessions s WHERE s.token_hash=? AND s.expiry>?',hash,now)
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
        'JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>?',hash,now)
      if(!row)return null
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
        query('DELETE FROM follow_tokens WHERE rowid IN (SELECT rowid FROM follow_tokens WHERE expires<=? ORDER BY expires LIMIT 16)',now)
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
        'JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>?',hash,now)
      if(!row)return null
      const shards=JSON.parse(row.shards)
      if(!shards.includes(target.shard)){
        shards.push(target.shard)
        query('UPDATE sessions SET shards=? WHERE token_hash=?',JSON.stringify(shards),hash)
      }
      return {id:row.id,name:row.name,expiresAt:row.expiresAt,room:target.room,shard:target.shard}
    })
  }

  function drop(hash) {
    return query('DELETE FROM sessions WHERE token_hash=? RETURNING token_hash,shards',hash)
  }
  return {begin,checkRate,consume,find,issue,issueGoogle,rename,session,resolveFollow,drop}
}

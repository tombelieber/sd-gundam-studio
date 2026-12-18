import {sessionSeconds} from './auth-scope.mjs'

const limits={register:20,login:60}
const challengeTTL=120_000, rateWindow=600_000, maxSessions=8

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
    'CREATE INDEX IF NOT EXISTS session_deadline ON sessions(expiry)'
  )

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
    const row=first('SELECT * FROM credentials WHERE id=?',id)
    if(row)return {id,handle:row.handle,name:row.name,publicKey:new Uint8Array(row.public_key),counter:row.counter}
  }

  // Authentication can yield on a crypto operation. A second login may have
  // advanced the counter before this transaction starts. Compare on write too.
  function issue(key,register,hash,now) {
    return tx(()=>{
      const ok=register
        ?first('INSERT INTO credentials VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id',
          key.id,key.handle,key.name,new Uint8Array(key.publicKey).buffer,key.counter)
        :first('UPDATE credentials SET counter=? WHERE id=? AND '+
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

  function session(hash,now,shard) {
    return tx(()=>{
      const row=first('SELECT c.handle AS id,c.name,s.expiry AS expiresAt,s.shards FROM sessions s '+
        'JOIN credentials c ON c.id=s.credential WHERE s.token_hash=? AND s.expiry>?',hash,now)
      if(!row)return null
      if(shard){
        const shards=JSON.parse(row.shards)
        if(!shards.includes(shard)){
          shards.push(shard)
          query('UPDATE sessions SET shards=? WHERE token_hash=?',JSON.stringify(shards),hash)
        }
      }
      return {id:row.id,name:row.name,expiresAt:row.expiresAt}
    })
  }

  function drop(hash) {
    return query('DELETE FROM sessions WHERE token_hash=? RETURNING token_hash,shards',hash)
  }
  return {begin,consume,find,issue,session,drop}
}

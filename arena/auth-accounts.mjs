import {DurableObject} from 'cloudflare:workers'
import {createStore} from './auth-store.mjs'
import {token,isToken} from './auth-scope.mjs'
import {authenticate,enrol,loginOptions,registrationOptions} from './auth-passkeys.mjs'
import {hash} from './auth-digest.mjs'
import {hintForKey, validShard} from './network-regions.mjs'

function callsign(raw) {
  if(typeof raw!=='string'||raw.length>64)return null
  const name=raw.normalize('NFKC').trim()
  return /^[\p{L}\p{N}\p{M}_. -]{1,16}$/u.test(name)&&/[\p{L}\p{N}]/u.test(name)?name:null
}

// This object has no public URL. Only the edge worker can invoke its RPCs.
// The account key is the random passkey handle, never the visible callsign.
export class PilotAccounts extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env)
    this.db=createStore(ctx.storage)
    this.salt=ctx.storage.kv.get('rate-salt')
    if(!this.salt){
      this.salt=token()
      ctx.storage.kv.put('rate-salt',this.salt)
    }
  }

  async begin(purpose,origin,rawName,client) {
    if(purpose!=='register'&&purpose!=='login')return {error:'invalid'}
    const name=purpose==='register'?callsign(rawName):null
    if(purpose==='register'&&!name)return {error:'invalid'}
    const flow=token()
    const [digest,address,options]=await Promise.all([
      hash(flow),hash(this.salt+':'+client),
      name?registrationOptions(origin,name):loginOptions(origin)
    ])
    const ok=this.db.begin({flow:digest,purpose,origin,client:address,name,
      handle:options.user?.id,challenge:options.challenge},Date.now())
    return ok?{options,flow}:{error:'rate'}
  }

  async verify(purpose,origin,body) {
    if(!isToken(body.flow))return {error:'invalid'}
    const pending=this.db.consume(await hash(body.flow),purpose,origin,Date.now())
    if(!pending)return {error:'expired'}
    const register=purpose==='register'
    const response=body.credential
    let key
    try{
      if(register){
        const created=await enrol(origin,pending.challenge,response)
        if(created)key={...created,name:pending.name,handle:pending.handle}
      }else if(typeof response?.id==='string'&&response.id.length<=1366){
        key=await authenticate(origin,pending.challenge,response,this.db.find(response.id))
      }
    }catch{
      return {error:'unverified'}
    }
    if(!key)return {error:'unverified'}
    const secret=token()
    const issued=this.db.issue(key,register,await hash(secret),Date.now())
    if(!issued)return {error:'unverified'}
    await this.#notify(issued.removed)
    return {pilot:{name:key.name},expiresAt:issued.expiresAt,token:secret}
  }

  session(digest) {
    const current=this.db.session(digest,Date.now())
    return current?{pilot:{name:current.name},expiresAt:current.expiresAt}:{pilot:null}
  }

  admit(digest,shard) {
    if(!validShard(shard)||!isToken(digest))return null
    return this.db.session(digest,Date.now(),shard)
  }

  async #notify(revoked) {
    for(const {token_hash,shards} of revoked){
      await Promise.all(JSON.parse(shards).map(async key=>{
        const ns=this.env.ROOMS
        const stub=ns.get(ns.idFromName(key),{locationHint:hintForKey(key)})
        await stub.revoke(token_hash)
      }))
    }
  }

  async logout(digest) {
    await this.#notify(this.db.drop(digest))
    return {pilot:null}
  }
}

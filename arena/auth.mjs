import {checkSite,HttpError,isToken,readBody,readToken,reply,sessionCookie} from './auth-scope.mjs'
import {hash} from './auth-digest.mjs'
import {hintForKey, preferredRegion, validRegion} from './network-regions.mjs'
import {isFollow} from './network-admission.mjs'
import {ingressColo} from './network-fast.mjs'
import {sessionTag} from './auth-binding.mjs'

const codes={invalid:400,expired:401,unverified:403,rate:429,unavailable:503}
const sessionPath='/auth/session',logoutPath='/auth/logout'
const ceremony=/^\/auth\/(register|login)\/(options|verify)$/

function accounts(env,site) {
  const ns=env.PILOTS
  return ns.get(ns.idFromName('accounts/'+site.url.origin),{locationHint:'apac'})
}

export async function authRequest(request,env) {
  try{
    const path=new URL(request.url).pathname
    const action=ceremony.exec(path)
    if(!action&&path!==sessionPath&&path!==logoutPath)throw new HttpError(404)
    const site=checkSite(request,path===sessionPath?'GET':'POST')
    if(site.url.search||request.headers.has('Upgrade'))throw new HttpError(400)
    if(path===sessionPath){
      const token=readToken(request,site)
      if(!token)return reply({pilot:null})
      const digest=await hash(token)
      const state=await accounts(env,site).session(digest)
      if(!state.pilot)return reply({pilot:null})
      return reply({pilot:state.pilot,expiresAt:state.expiresAt,
        region:preferredRegion(request.cf),binding:await sessionTag(digest)})
    }
    const body=await readBody(request)
    if(path===logoutPath){
      const token=readToken(request,site)
      if(token)await accounts(env,site).logout(await hash(token))
      return reply({pilot:null},200,sessionCookie(site,''))
    }
    const [,purpose,step]=action
    const db=accounts(env,site)
    const result=step==='options'
      ?await db.begin(purpose,site.url.origin,body.name,request.headers.get('CF-Connecting-IP')??'local')
      :await db.verify(purpose,site.url.origin,body)
    if(result.error)return reply({error:result.error},codes[result.error]??503)
    if(step==='options')return reply({options:result.options,flow:result.flow})
    return reply({pilot:result.pilot,expiresAt:result.expiresAt,
      region:preferredRegion(request.cf),binding:await sessionTag(await hash(result.token))},
      200,sessionCookie(site,result.token))
  }catch(error){
    if(error instanceof HttpError)return reply({error:'invalid'},error.status)
    return reply({error:'unavailable'},503)
  }
}

// A room has no network address. Construct a new internal request only after
// authorization. Browser-supplied headers, cookies and pilot IDs stop here.
const header='X-Pilot-Entry'
export async function roomEntry(request,env,shard,opts) {
  try{
    const site=checkSite(request,'GET')
    const token=readToken(request,site)
    if(!token)return reply({error:'expired'},401)
    // Start the ticket clock before crossing the object boundary. A delayed
    // reply must not make an earlier admission outlive a logout tombstone.
    const issued=Date.now()
    const session=await hash(token)
    const db=accounts(env,site)
    const pilot=opts?.followRoom
      ?await db.admit(session,shard,opts.followRoom)
      :await db.admit(session,shard)
    if(!pilot||pilot.expiresAt<=Date.now())return reply({error:'expired'},401)
    const entry={...pilot,session,issued,colo:site.local?null:ingressColo(request.cf?.colo),
      region:hintForKey(shard),
      binding:await sessionTag(session),
      ...(opts?.admission&&{admission:opts.admission})}
    return new Request(request.url,{headers:{
      Upgrade:'websocket',[header]:encodeURIComponent(JSON.stringify(entry))
    }})
  }catch(error){
    if(error instanceof HttpError)return reply({error:'invalid'},error.status)
    return reply({error:'unavailable'},503)
  }
}

export async function followEntry(request,env,code) {
  try{
    const site=checkSite(request,'GET')
    const token=readToken(request,site)
    if(!token)return reply({error:'expired'},401)
    const issued=Date.now()
    const session=await hash(token)
    const db=accounts(env,site)
    if(typeof db.admitFollow!=='function')return {error:'expired_follow'}
    const resolved=await db.admitFollow(session,code)
    if(!resolved)return reply({error:'expired'},401)
    if(resolved.error)return {error:resolved.error}
    if(resolved.expiresAt<=Date.now())return reply({error:'expired'},401)
    const {room,shard,...pilot}=resolved
    const target=new URL(request.url)
    target.pathname='/battle/'+room
    const entry={...pilot,session,issued,colo:site.local?null:ingressColo(request.cf?.colo),
      region:hintForKey(shard),
      binding:await sessionTag(session),follow:true,admission:'follow',followCode:code}
    return {
      room,
      shard,
      entry:new Request(target.href,{headers:{
        Upgrade:'websocket',[header]:encodeURIComponent(JSON.stringify(entry))
      }})
    }
  }catch(error){
    if(error instanceof HttpError)return reply({error:'invalid'},error.status)
    return reply({error:'unavailable'},503)
  }
}

export function readEntry(request) {
  try{
    const actor=JSON.parse(decodeURIComponent(request.headers.get(header)))
    const now=Date.now()
    if(!actor||!isToken(actor.session)||!Number.isSafeInteger(actor.expiresAt)||actor.expiresAt<=now||
       !Number.isSafeInteger(actor.issued)||actor.issued>now+1000||actor.issued<=now-5000||
       typeof actor.id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(actor.id)||
       typeof actor.name!=='string'||!/^[\p{L}\p{N}\p{M}_. -]{1,16}$/u.test(actor.name))return null
    if(actor.followCode!==undefined && !isFollow(actor.followCode))return null
    if(actor.region!==undefined && !validRegion(actor.region))return null
    if(actor.admission!==undefined && !['soft','hard','follow'].includes(actor.admission))return null
    return actor
  }catch{return null}
}

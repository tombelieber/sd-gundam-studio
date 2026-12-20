import {checkSite,guestCookie,HttpError,isToken,readBody,readGuestToken,readToken,reply,sessionCookie} from './auth-scope.mjs'
import {hash} from './auth-digest.mjs'
import {hintForKey, preferredRegion, validRegion, validShard} from './network-regions.mjs'
import {isFollow} from './network-admission.mjs'
import {ingressColo} from './network-fast.mjs'
import {sessionTag} from './auth-binding.mjs'
import {finishGoogleAuth,googleConfigured,startGoogleAuth} from './auth-google.mjs'

const codes={invalid:400,expired:401,unverified:403,banned:403,rate:429,unavailable:503,maintenance:503,paused:503}
const statusPath='/auth/status'
const sessionPath='/auth/session',logoutPath='/auth/logout',profilePath='/auth/profile',guestPath='/auth/guest'
const googleStartPath='/auth/google/start',googleCallbackPath='/auth/google/callback'
const ceremony=/^\/auth\/(register|login)\/(options|verify)$/

function accounts(env,site) {
  const ns=env.PILOTS
  return ns.get(ns.idFromName('accounts/'+site.url.origin),{locationHint:'apac'})
}

function isTransientDoError(err) {
  if (!err || typeof err !== 'object') return false
  if (err.retryable === true) return true
  const msg = String(err.message || '')
  return /network connection lost|durable object|reset|overloaded/i.test(msg)
}

const DO_RETRY_DELAYS_MS = [150, 400]

async function callAccounts(env,site,fn,delays=DO_RETRY_DELAYS_MS,sleepFn=ms=>new Promise(r=>setTimeout(r,ms))) {
  let lastErr
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn(accounts(env,site))
    } catch (err) {
      lastErr = err
      if (!isTransientDoError(err) || attempt === delays.length) throw err
      await sleepFn(delays[attempt])
    }
  }
  throw lastErr
}

export async function authRequest(request,env) {
  let path=''
  try{
    const url=new URL(request.url)
    path=url.pathname
    if(path===googleStartPath||path===googleCallbackPath){
      const local=url.protocol==='http:'&&url.hostname==='localhost'
      if(!local&&url.origin!=='https://sd-gundam-studio.tomtang3.ai')throw new HttpError(403)
      const db=accounts(env,{url})
      return path===googleStartPath
        ?await startGoogleAuth(request,env,db)
        :await finishGoogleAuth(request,env,db)
    }
    const action=ceremony.exec(path)
    if(!action&&path!==statusPath&&path!==sessionPath&&path!==logoutPath&&path!==profilePath&&path!==guestPath)throw new HttpError(404)
    const site=checkSite(request,path===sessionPath||path===statusPath?'GET':'POST')
    if(site.url.search||request.headers.has('Upgrade'))throw new HttpError(400)
    if(path===statusPath){
      const cfg=await callAccounts(env,site,db=>db.gmGetConfig?.())
      return reply({
        maintenance:cfg?.maintenance??{enabled:false,message:''},
        pauseMatchmaking:!!cfg?.pauseMatchmaking,
        pausePvp:!!cfg?.pausePvp,
        broadcast:cfg?.broadcast??null
      })
    }
    const google=googleConfigured(env)
    if(path===sessionPath){
      const token=readToken(request,site)
      if(token){
        const digest=await hash(token)
        const state=await callAccounts(env,site,db=>db.session(digest))
        if(state?.pilot){
          return reply(
            {pilot:state.pilot,expiresAt:state.expiresAt,
              region:preferredRegion(request.cf),binding:await sessionTag(digest),google},
            200,
            state.renewed?sessionCookie(site,token):undefined
          )
        }
      }
      const gToken=readGuestToken(request,site)
      if(gToken){
        const gDigest=await hash(gToken)
        const gState=await callAccounts(env,site,db=>db.guestSession?.(gDigest))
        if(gState?.pilot){
          return reply(
            {pilot:gState.pilot,expiresAt:gState.expiresAt,
              region:preferredRegion(request.cf),binding:await sessionTag(gDigest),google},
            200
          )
        }
      }
      return reply({pilot:null,google})
    }
    const body=await readBody(request)
    if(path===guestPath){
      const token=readToken(request,site)
      let stalePilotCookie=false
      if(token){
        const digest=await hash(token)
        const state=await callAccounts(env,site,db=>db.session(digest))
        if(state?.pilot){
          return reply(
            {pilot:state.pilot,expiresAt:state.expiresAt,
              region:preferredRegion(request.cf),binding:await sessionTag(digest),google},
            200,
            state.renewed?sessionCookie(site,token):undefined
          )
        }
        stalePilotCookie=true
      }
      const gToken=readGuestToken(request,site)
      if(gToken){
        const gDigest=await hash(gToken)
        const gState=await callAccounts(env,site,db=>db.guestSession?.(gDigest))
        if(gState?.pilot){
          return reply(
            {pilot:gState.pilot,expiresAt:gState.expiresAt,
              region:preferredRegion(request.cf),binding:await sessionTag(gDigest),google},
            200,
            stalePilotCookie?sessionCookie(site,''):undefined
          )
        }
      }
      const clientIp=request.headers.get('CF-Connecting-IP')??'local'
      const result=await callAccounts(env,site,db=>db.issueGuest(clientIp))
      if(!result||result.error){
        const code=result?.error??'unavailable'
        return reply({error:code,...(result?.message&&{message:result.message})},codes[code]??503)
      }
      const cookies=stalePilotCookie
        ?[sessionCookie(site,''),guestCookie(site,result.token)]
        :guestCookie(site,result.token)
      return reply(
        {pilot:result.pilot,expiresAt:result.expiresAt,
          region:preferredRegion(request.cf),binding:await sessionTag(await hash(result.token)),google},
        200,
        cookies
      )
    }
    if(path===profilePath){
      const token=readToken(request,site)
      if(!token)return reply({error:'expired'},401)
      const digest=await hash(token)
      const updated=await accounts(env,site).rename(digest,body.name)
      if(updated.error)return reply({error:updated.error},codes[updated.error]??400)
      return reply(
        {pilot:updated.pilot,expiresAt:updated.expiresAt,
          region:preferredRegion(request.cf),binding:await sessionTag(digest),google},
        200,
        updated.renewed?sessionCookie(site,token):undefined
      )
    }
    if(path===logoutPath){
      const token=readToken(request,site)
      const gToken=readGuestToken(request,site)
      const db=accounts(env,site)
      if(token)await db.logout(await hash(token))
      if(gToken)await db.logout(await hash(gToken))
      return reply({pilot:null},200,[sessionCookie(site,''),guestCookie(site,'')])
    }
    const [,purpose,step]=action
    const clientIp=request.headers.get('CF-Connecting-IP')??'local'
    const result=step==='options'
      ?await callAccounts(env,site,db=>db.begin(purpose,site.url.origin,body.name,clientIp))
      :await accounts(env,site).verify(purpose,site.url.origin,body)
    if(result.error)return reply({error:result.error},codes[result.error]??503)
    if(step==='options')return reply({options:result.options,flow:result.flow})
    const gToken=readGuestToken(request,site)
    if(gToken){
      try{await accounts(env,site).logout?.(await hash(gToken))}catch{}
    }
    return reply({pilot:result.pilot,expiresAt:result.expiresAt,
      region:preferredRegion(request.cf),binding:await sessionTag(await hash(result.token))},
      200,[sessionCookie(site,result.token),guestCookie(site,'')])
  }catch(error){
    if(error instanceof HttpError)return reply({error:'invalid'},error.status)
    console.error({
      event:'auth_request_failed',
      path:String(path||'').slice(0,64),
      name:String(error?.name||'Error').slice(0,48),
      message:String(error?.message||error).slice(0,160)
    })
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
    // Start the ticket clock before crossing the object boundary. A delayed
    // reply must not make an earlier admission outlive a logout tombstone.
    const issued=Date.now()
    const db=accounts(env,site)
    if(token){
      const session=await hash(token)
      const pilot=opts?.followRoom
        ?await db.admit(session,shard,opts.followRoom)
        :await db.admit(session,shard)
      if(pilot?.error==='maintenance'||pilot?.error==='paused')return reply({error:pilot.error,message:pilot.message||''},503)
      if(pilot&&pilot.expiresAt>Date.now()){
        const entry={...pilot,session,issued,shard,origin:site.url.origin,colo:site.local?null:ingressColo(request.cf?.colo),
          region:hintForKey(shard),
          binding:await sessionTag(session),
          ...(opts?.admission&&{admission:opts.admission})}
        return new Request(request.url,{headers:{
          Upgrade:'websocket',[header]:encodeURIComponent(JSON.stringify(entry))
        }})
      }
    }
    if(opts?.allowGuest===true&&(opts?.followRoom==='flight'||opts?.followRoom==='pvp')){
      const gToken=readGuestToken(request,site)
      if(gToken){
        const session=await hash(gToken)
        const pilot=await db.admitGuest?.(session,shard,opts.followRoom)
        if(pilot?.error==='maintenance'||pilot?.error==='paused')return reply({error:pilot.error,message:pilot.message||''},503)
        if(pilot&&pilot.expiresAt>Date.now()){
          const entry={...pilot,guest:true,session,issued,shard,origin:site.url.origin,colo:site.local?null:ingressColo(request.cf?.colo),
            region:hintForKey(shard),
            binding:await sessionTag(session),
            ...(opts?.admission&&{admission:opts.admission})}
          return new Request(request.url,{headers:{
            Upgrade:'websocket',[header]:encodeURIComponent(JSON.stringify(entry))
          }})
        }
      }
    }
    return reply({error:'expired'},401)
  }catch(error){
    if(error instanceof HttpError)return reply({error:'invalid'},error.status)
    console.error({
      event:'room_entry_failed',
      name:String(error?.name||'Error').slice(0,48),
      message:String(error?.message||error).slice(0,160)
    })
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
    if(resolved.error==='maintenance'||resolved.error==='paused')return reply({error:resolved.error,message:resolved.message||''},503)
    if(resolved.error)return {error:resolved.error}
    if(resolved.expiresAt<=Date.now())return reply({error:'expired'},401)
    const {room,shard,...pilot}=resolved
    const target=new URL(request.url)
    target.pathname='/battle/'+room
    const entry={...pilot,session,issued,shard,origin:site.url.origin,colo:site.local?null:ingressColo(request.cf?.colo),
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
    console.error({
      event:'follow_entry_failed',
      name:String(error?.name||'Error').slice(0,48),
      message:String(error?.message||error).slice(0,160)
    })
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
    if(actor.shard!==undefined && !validShard(actor.shard))return null
    if(actor.admission!==undefined && !['soft','hard','follow'].includes(actor.admission))return null
    if(actor.guest!==undefined && typeof actor.guest!=='boolean')return null
    if(actor.origin!==undefined && (typeof actor.origin!=='string' ||
      (actor.origin!=='https://sd-gundam-studio.tomtang3.ai' && !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(actor.origin))))return null
    return actor
  }catch{return null}
}

import {DurableObject} from 'cloudflare:workers'
import {createStore} from './auth-store.mjs'
import {createTelemetryStore, WINDOWS} from './telemetry-store.mjs'
import {createPlayStatsStore} from './play-stats-store.mjs'
import {createFeedbackStore} from './feedback-store.mjs'
import {createReplayStore} from './replay-store.mjs'
import {token,isToken} from './auth-scope.mjs'
import {EXTENDED_TELEMETRY_KEYS} from './telemetry.mjs'
import {authenticate,enrol,loginOptions,registrationOptions} from './auth-passkeys.mjs'
import {hash} from './auth-digest.mjs'
import {hintForKey, validFlightShard, validShard} from './network-regions.mjs'
import {followMode, isFollow, isPublicRoom} from './network-admission.mjs'

function callsign(raw) {
  if(typeof raw!=='string'||raw.length>64)return null
  const name=raw.normalize('NFKC').trim()
  return /^[\p{L}\p{N}\p{M}_. -]{1,16}$/u.test(name)&&/[\p{L}\p{N}]/u.test(name)?name:null
}
function randomHandle() {
  const bytes=crypto.getRandomValues(new Uint8Array(32))
  let bin=''
  for(let i=0;i<bytes.length;i++)bin+=String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function fallbackPilotName() {
  const n=new Uint16Array(1)
  crypto.getRandomValues(n)
  return 'Pilot '+(1000+(n[0]%9000))
}
function fallbackGuestName() {
  const n=new Uint16Array(1)
  crypto.getRandomValues(n)
  return 'Guest '+(1000+(n[0]%9000))
}

function extractPreviewMeta(sample) {
  const meta={}
  if(!sample||typeof sample!=='object')return meta
  for(const k of EXTENDED_TELEMETRY_KEYS){
    if(Object.hasOwn(sample,k)&&sample[k]!==undefined)meta[k]=sample[k]
  }
  return meta
}

function median(values) {
  if(!values.length)return null
  const sorted=[...values].sort((a,b)=>a-b)
  const mid=sorted.length>>1
  const val=sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2
  return Math.round(val*10)/10
}

function percentile(sorted,p) {
  if(!sorted.length)return null
  const idx=Math.min(sorted.length-1,Math.max(0,Math.ceil(sorted.length*p)-1))
  return Math.round(sorted[idx]*10)/10
}

function buildPreviewStats(items) {
  const fpsVals=[]
  const p95Vals=[]
  let freezes120=0
  let errCount=0
  let bootStarts=0
  let bootReadies=0
  let bootStalls=0
  let bootErrors=0
  const fallbacks={}
  for(const it of items){
    if(it.kind==='boot-start')bootStarts++
    else if(it.kind==='boot-ready')bootReadies++
    else if(it.kind==='boot-stall')bootStalls++
    else if(it.kind==='boot-error')bootErrors++
    if(!String(it.kind||'').startsWith('boot-')&&(it.frames>0||it.fps>0)){
      fpsVals.push(it.fps)
      p95Vals.push(it.p95)
    }
    freezes120+=it.freezes120||0
    errCount+=it.errCount||0
    if(it.fallback)fallbacks[it.fallback]=(fallbacks[it.fallback]||0)+1
  }
  p95Vals.sort((a,b)=>a-b)
  return {
    count:items.length,
    bootStarts,
    bootReadies,
    bootStalls,
    bootErrors,
    medianFps:median(fpsVals),
    p95FrameMs:percentile(p95Vals,0.95),
    freezes120,
    errCount,
    fallbacks
  }
}

function groupPreviewStats(items,field,fallbackKey) {
  const buckets=new Map()
  for(const it of items){
    const raw=it[field]
    const key=typeof raw==='string'&&raw?raw:fallbackKey
    let list=buckets.get(key)
    if(!list){
      list=[]
      buckets.set(key,list)
    }
    list.push(it)
  }
  const out={}
  for(const [k,list] of buckets.entries())out[k]=buildPreviewStats(list)
  return out
}

// This object has no public URL. Only the edge worker can invoke its RPCs.
// The account key is the random passkey handle, never the visible callsign.
export class PilotAccounts extends DurableObject {
  constructor(ctx,env) {
    super(ctx,env)
    this.ctx=ctx
    this.storage=ctx.storage
    this.authStore=null
    this.rateSalt=null
    this.monitors=new Map()
    this.telemetryStore=null
    this.previewMetaReady=false
    this.telemetryVersion=0
    this.telemetrySummaryCache=new Map()
    this.monitorLastPushAt=0
    this.monitorSummaryCache=new Map()
    this.playStatsStore=null
    this.playStatsVersion=0
    this.playStatsSummaryCache=new Map()
    this.feedbackStore=null
    this.replayStore=null
    this.publicRoomsCache=null
  }

  #db() {
    if(!this.authStore)this.authStore=createStore(this.storage)
    return this.authStore
  }

  #salt() {
    if(!this.rateSalt){
      this.rateSalt=this.storage.kv.get('rate-salt')
      if(!this.rateSalt){
        this.rateSalt=token()
        this.storage.kv.put('rate-salt',this.rateSalt)
      }
    }
    return this.rateSalt
  }

  #hibernates() {
    return typeof this.ctx?.acceptWebSocket==='function'&&typeof this.ctx?.getWebSockets==='function'
  }

  async begin(purpose,origin,rawName,client) {
    if(purpose!=='register'&&purpose!=='login')return {error:'invalid'}
    const name=purpose==='register'?callsign(rawName):null
    if(purpose==='register'&&!name)return {error:'invalid'}
    const flow=token()
    const [digest,address,options]=await Promise.all([
      hash(flow),hash(this.#salt()+':'+client),
      name?registrationOptions(origin,name):loginOptions(origin)
    ])
    const ok=this.#db().begin({flow:digest,purpose,origin,client:address,name,
      handle:options.user?.id,challenge:options.challenge},Date.now())
    return ok?{options,flow}:{error:'rate'}
  }

  async verify(purpose,origin,body) {
    if(!isToken(body.flow))return {error:'invalid'}
    const pending=this.#db().consume(await hash(body.flow),purpose,origin,Date.now())
    if(!pending)return {error:'expired'}
    const register=purpose==='register'
    const response=body.credential
    let key
    try{
      if(register){
        const created=await enrol(origin,pending.challenge,response)
        if(created)key={...created,name:pending.name,handle:pending.handle}
      }else if(typeof response?.id==='string'&&response.id.length<=1366){
        key=await authenticate(origin,pending.challenge,response,this.#db().find(response.id))
      }
    }catch{
      return {error:'unverified'}
    }
    if(!key)return {error:'unverified'}
    const secret=token()
    const issued=this.#db().issue(key,register,await hash(secret),Date.now())
    if(issued?.banned)return {error:'banned',reason:issued.reason,expires:issued.expires}
    if(!issued)return {error:'unverified'}
    await this.#notify(issued.removed)
    return {pilot:{name:key.name},expiresAt:issued.expiresAt,token:secret}
  }

  async checkRate(purpose,client) {
    const address=await hash(this.#salt()+':'+client)
    return this.#db().checkRate(purpose==='register'?'register':'login',address,Date.now())
  }

  async loginGoogle(sub,rawName) {
    if(typeof sub!=='string'||!sub||sub.length>255)return {error:'invalid'}
    const cleaned=callsign(typeof rawName==='string'?rawName.slice(0,16):'')??fallbackPilotName()
    const secret=token()
    const issued=this.#db().issueGoogle({sub,defaultName:cleaned,createHandle:randomHandle},await hash(secret),Date.now())
    if(issued?.banned)return {error:'banned',reason:issued.reason,expires:issued.expires}
    if(!issued)return {error:'unavailable'}
    await this.#notify(issued.removed)
    return {pilot:{name:issued.name},expiresAt:issued.expiresAt,token:secret,created:issued.created}
  }

  rename(digest,rawName) {
    if(!isToken(digest))return {error:'expired'}
    const name=callsign(rawName)
    if(!name)return {error:'invalid'}
    const updated=this.#db().rename(digest,name,Date.now())
    if(!updated)return {error:'expired'}
    return {pilot:{name:updated.name},expiresAt:updated.expiresAt,renewed:Boolean(updated.renewed)}
  }

  async issueGuest(client) {
    const now=Date.now()
    const cfg=this.#db().getConfig(now)
    if(cfg.maintenance.enabled)return {error:'maintenance',message:cfg.maintenance.message}
    if(cfg.pauseMatchmaking)return {error:'paused',message:'New public matchmaking is temporarily paused.'}
    const address=await hash(this.#salt()+':'+client)
    const secret=token()
    const issued=this.#db().issueGuest({
      createHandle:randomHandle,
      defaultName:fallbackGuestName(),
      client:address
    },await hash(secret),now)
    if(issued?.rateLimited)return {error:'rate'}
    if(!issued)return {error:'unavailable'}
    return {pilot:{name:issued.name,guest:true},expiresAt:issued.expiresAt,token:secret}
  }

  guestSession(digest) {
    if(!isToken(digest))return {pilot:null}
    const current=this.#db().guestSession(digest,Date.now())
    return current?{pilot:{name:current.name,guest:true},expiresAt:current.expiresAt}:{pilot:null}
  }

  admitGuest(digest,shard,mode='flight') {
    if((mode!=='flight'&&mode!=='pvp')||!validFlightShard(mode,shard)||!isToken(digest))return null
    const now=Date.now()
    const cfg=this.#db().getConfig(now)
    if(cfg.maintenance.enabled)return {error:'maintenance',message:cfg.maintenance.message}
    if(mode==='pvp'&&cfg.pausePvp)return {error:'paused',message:'PvP is temporarily paused.'}
    if(cfg.pauseMatchmaking)return {error:'paused',message:'New public matchmaking is temporarily paused.'}
    return this.#db().guestSession(digest,now,shard)
  }

  session(digest) {
    const current=this.#db().session(digest,Date.now())
    return current?{pilot:{name:current.name},expiresAt:current.expiresAt,renewed:Boolean(current.renewed)}:{pilot:null}
  }

  // Internal analytics RPC: returns the stable account handle without exposing it on HTTP /auth/*.
  analyticsSession(digest) {
    const current=this.#db().session(digest,Date.now())
    return current?{actorId:current.id,hasPilot:true}:{actorId:null,hasPilot:false}
  }

  admit(digest,shard,followRoom) {
    if(!validShard(shard)||!isToken(digest))return null
    const now=Date.now()
    const cfg=this.#db().getConfig(now)
    if(cfg.maintenance.enabled)return {error:'maintenance',message:cfg.maintenance.message}
    const isPvpShard=followRoom==='pvp'||shard.startsWith('v2/pvp/')||shard.startsWith('v3/pvp/')
    const isPublicShard=!shard.startsWith('invite/')&&!shard.startsWith('v2/invite/')
    if(cfg.pausePvp&&isPvpShard)return {error:'paused',message:'PvP is temporarily paused.'}
    if(cfg.pauseMatchmaking&&isPublicShard)return {error:'paused',message:'New public matchmaking is temporarily paused.'}
    const mode = followRoom && validFlightShard(followRoom, shard) ? followRoom : undefined
    return this.#db().session(digest,now,shard,mode)
  }

  admitFollow(digest,code) {
    if(!isFollow(code)||!isToken(digest))return {error:'expired_follow'}
    const now=Date.now()
    const cfg=this.#db().getConfig(now)
    if(cfg.maintenance.enabled)return {error:'maintenance',message:cfg.maintenance.message}
    const mode = followMode(code)
    if(cfg.pausePvp&&mode==='pvp')return {error:'paused',message:'PvP is temporarily paused.'}
    const result = this.#db().resolveFollow(digest,code,mode,now)
    if(result && !result.error && !validFlightShard(result.room,result.shard)) return {error:'expired_follow'}
    return result
  }

  async #notify(revoked) {
    for(const {token_hash,shards} of revoked){
      let list=[]
      try{list=JSON.parse(shards)}catch{continue}
      await Promise.allSettled(list.map(async key=>{
        try{
          const ns=this.env.ROOMS
          const stub=ns.get(ns.idFromName(key),{locationHint:hintForKey(key)})
          await stub.revoke(token_hash)
        }catch{
          console.warn({event:'room_revoke_failed'})
        }
      }))
    }
  }

  async logout(digest) {
    await this.#notify(this.#db().drop(digest))
    return {pilot:null}
  }

  // Internal GM Live Ops RPCs (never exposed on HTTP fetch).
  gmOverview() {
    const now=Date.now()
    return {...this.#db().overview(now),config:this.#db().getConfig(now)}
  }

  gmSearchPilots(q='',limit=30) {
    return this.#db().searchPilots(q,limit,Date.now())
  }

  async gmBanPilot(handle,reason,actor,durationMs=null) {
    const res=this.#db().banPilot({handle,reason,actor,durationMs},Date.now())
    if(res?.ok&&res.removed?.length)await this.#notify(res.removed)
    return res
  }

  gmUnbanPilot(handle,reason,actor) {
    return this.#db().unbanPilot({handle,reason,actor},Date.now())
  }

  async gmForceLogout(handle,reason,actor) {
    const res=this.#db().forceLogoutPilot({handle,reason,actor},Date.now())
    if(res?.ok&&res.removed?.length)await this.#notify(res.removed)
    return res
  }

  gmGetConfig() {
    return this.#db().getConfig(Date.now())
  }

  gmSetConfig(patch,actor,reason) {
    return this.#db().setConfig(patch,{actor,reason},Date.now())
  }

  gmListAudit(limit=100) {
    return this.#db().listAudit(limit)
  }

  gmRecordAudit(entry) {
    return this.#db().recordAudit(entry,Date.now())
  }

  gmNoteRoom(info) {
    this.publicRoomsCache=null
    return this.#db().upsertActiveRoom(info,Date.now())
  }

  gmListRooms() {
    return this.#db().listActiveRooms(Date.now())
  }

  listPublicRooms() {
    const now=Date.now()
    const cfg=this.#db().getConfig(now)
    let rooms
    if(this.publicRoomsCache&&now-this.publicRoomsCache.at<2000&&now>=this.publicRoomsCache.at){
      rooms=this.publicRoomsCache.rooms
    }else{
      const all=this.#db().listActiveRooms(now)
      rooms=all
        .filter(r=>isPublicRoom(r.room)&&validShard(r.shard)&&(r.players??0)>0)
        .map(r=>({
          shard:r.shard,
          room:r.room,
          mode:r.mode,
          region:r.region,
          players:r.players,
          softCap:r.softCap,
          hardCap:r.hardCap,
          damagePct:r.damagePct,
          updated:r.updated
        }))
      this.publicRoomsCache={at:now,rooms}
    }
    return {
      rooms,
      maintenance:cfg.maintenance,
      pauseMatchmaking:!!cfg.pauseMatchmaking,
      pausePvp:!!cfg.pausePvp,
      updatedAt:now
    }
  }

  #telemetry() {
    if(!this.telemetryStore)this.telemetryStore=createTelemetryStore(this.storage)
    return this.telemetryStore
  }

  #monitorSockets() {
    if(this.#hibernates()){
      return this.ctx.getWebSockets('telemetry').map(sock=>{
        const att=typeof sock.deserializeAttachment==='function'?sock.deserializeAttachment():null
        const win=att&&typeof att.win==='string'&&Object.hasOwn(WINDOWS,att.win)?att.win:'24h'
        return [sock,win]
      })
    }
    return [...this.monitors.entries()].map(([sock,meta])=>[sock,meta.win])
  }

  #ensurePreviewMetaTable() {
    if(this.previewMetaReady)return
    this.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS telemetry_preview_meta ('+
        'event_id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, meta_json TEXT NOT NULL'+
      ') STRICT;'+
      'CREATE INDEX IF NOT EXISTS telemetry_preview_meta_ts ON telemetry_preview_meta(ts DESC, event_id DESC);'
    )
    this.previewMetaReady=true
  }

  ingestTelemetry(sample, clientHash) {
    const result=this.#telemetry().ingest(sample, clientHash)
    if(result?.accepted){
      this.telemetryVersion++
      if(result.event?.id!=null&&typeof this.storage?.sql?.exec==='function'){
        const meta=extractPreviewMeta(sample)
        if(Object.keys(meta).length>0){
          try{
            this.#ensurePreviewMetaTable()
            this.storage.sql.exec(
              'INSERT OR REPLACE INTO telemetry_preview_meta(event_id, ts, meta_json) VALUES(?, ?, ?)',
              result.event.id, result.event.ts??Date.now(), JSON.stringify(meta)
            )
            if(result.event.id>400&&result.event.id%32===0){
              this.storage.sql.exec('DELETE FROM telemetry_preview_meta WHERE event_id <= ?', result.event.id-400)
            }
          }catch{}
        }
      }
      const targets=this.#monitorSockets()
      if(targets.length){
        const now=Date.now()
        const freshPush=now-this.monitorLastPushAt>=1500
        for(const [sock,win] of targets){
          try{
            let summary=this.monitorSummaryCache.get(win)
            if(freshPush||!summary){
              summary=this.#telemetry().summary(win)
              this.monitorSummaryCache.set(win,summary)
            }
            sock.send(JSON.stringify({type:'update',summary,event:result.event}))
          }catch{
            this.monitors.delete(sock)
            try{sock.close(1011)}catch{}
          }
        }
        if(freshPush)this.monitorLastPushAt=now
      }
    }
    return result
  }

  #feedback() {
    if(!this.feedbackStore)this.feedbackStore=createFeedbackStore(this.storage)
    return this.feedbackStore
  }

  submitFeedback(entry, clientHash) {
    return this.#feedback().submit(entry, clientHash)
  }

  listFeedback(opts) {
    return this.#feedback().list(opts)
  }

  updateFeedbackStatus(id, status) {
    return this.#feedback().updateStatus(id, status)
  }

  recordFeedbackDelivery(id, delivery) {
    return this.#feedback().recordDelivery(id, delivery)
  }

  reserveFeedbackNotification(id) {
    return this.#feedback().reserveNotification(id)
  }

  #replays() {
    if(!this.replayStore)this.replayStore=createReplayStore(this.storage)
    return this.replayStore
  }

  async recordReplay(meta) {
    const res=this.#replays().put(meta,Date.now())
    const pruned=this.#replays().pruneExpired(Date.now())
    if(pruned.deletedKeys.length&&this.env?.REPLAYS){
      await Promise.allSettled(pruned.deletedKeys.map(k=>this.env.REPLAYS.delete(k)))
    }
    return res
  }

  getReplay(code, includeGm=false, includeKey=false) {
    return this.#replays().get(code,{includeGm,includeKey,now:Date.now()})
  }

  listPublicReplays(opts={}) {
    return this.#replays().listPublic({...opts,now:Date.now()})
  }

  gmListReplays(opts={}) {
    return this.#replays().listGm({...opts,now:Date.now()})
  }

  async gmPinReplay(code, pinned) {
    const existing=this.#replays().get(code,{includeGm:true,now:Date.now()})
    if(!existing)return {ok:false,error:'not_found'}
    const targetPinned=Boolean(pinned)
    const nextKey=targetPinned?`pinned/${existing.code}.sgrep.gz`:`replays/${existing.code}.sgrep.gz`
    if(existing.r2Key!==nextKey&&this.env?.REPLAYS){
      const obj=await this.env.REPLAYS.get(existing.r2Key)
      if(!obj)return {ok:false,error:'data_missing'}
      await this.env.REPLAYS.put(nextKey,obj.body,{
        httpMetadata:{
          contentType:'application/octet-stream',
          cacheControl:'public, max-age=3600, immutable'
        }
      })
      await this.env.REPLAYS.delete(existing.r2Key)
    }
    return this.#replays().setPinned(existing.code,targetPinned,nextKey,Date.now())
  }

  async gmDeleteReplay(code) {
    const res=this.#replays().remove(code)
    if(!res.ok)return res
    if(res.r2Key&&this.env?.REPLAYS){
      try{await this.env.REPLAYS.delete(res.r2Key)}catch{}
    }
    return {ok:true}
  }

  getPreviewTelemetrySummary(limit=50) {
    const safeLimit=Math.max(1,Math.min(200,Math.floor(Number(limit)||50)))
    this.#telemetry()
    this.#ensurePreviewMetaTable()
    const rows=this.storage.sql.exec(
      'SELECT e.*, m.meta_json FROM telemetry_events e '+
      'LEFT JOIN telemetry_preview_meta m ON m.event_id = e.id '+
      'ORDER BY e.ts DESC, e.id DESC LIMIT ?',
      safeLimit
    ).toArray()
    const recent=rows.map(r=>{
      let meta={}
      if(typeof r.meta_json==='string'&&r.meta_json){
        try{
          const parsed=JSON.parse(r.meta_json)
          if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))meta=parsed
        }catch{}
      }
      return {
        id:r.id,
        ts:r.ts,
        kind:r.kind,
        revision:r.revision,
        mode:r.mode,
        quality:r.quality,
        device:r.device,
        colo:r.colo,
        frames:r.frames,
        fps:r.fps,
        p50:r.p50,
        p95:r.p95,
        p99:r.p99,
        maxMs:r.max_ms,
        hitches50:r.hitches50,
        freezes120:r.freezes120,
        freezes250:r.freezes250,
        verdict:r.verdict,
        cause:r.cause,
        tag:r.tag,
        programs:r.programs,
        textures:r.textures,
        heapMb:r.heap_mb>=0?r.heap_mb:null,
        ...meta
      }
    })
    return {
      count:recent.length,
      summary:{
        overall:buildPreviewStats(recent),
        byProfile:groupPreviewStats(recent,'profile','default'),
        byOs:groupPreviewStats(recent,'os','unknown'),
        byBackend:groupPreviewStats(recent,'backend','unknown')
      },
      recent
    }
  }

  queryTelemetry(windowKey='24h') {
    const key=Object.hasOwn(WINDOWS,windowKey)?windowKey:'24h'
    const now=Date.now()
    const cached=this.telemetrySummaryCache.get(key)
    if(cached&&cached.version===this.telemetryVersion&&now-cached.at<3000)return cached.data
    const data=this.#telemetry().summary(key)
    this.telemetrySummaryCache.set(key,{at:now,version:this.telemetryVersion,data})
    return data
  }

  #playStats() {
    if(!this.playStatsStore)this.playStatsStore=createPlayStatsStore(this.storage)
    return this.playStatsStore
  }

  recordPlayStats(actorHash, tier, events) {
    const res=this.#playStats().recordBatch(actorHash, tier, events)
    if(res?.accepted)this.playStatsVersion++
    return res
  }

  queryPlayStats(windowKey='24h') {
    const now=Date.now()
    const cached=this.playStatsSummaryCache.get(windowKey)
    if(cached&&cached.version===this.playStatsVersion&&now-cached.at<5000)return cached.data
    const data=this.#playStats().summary(windowKey)
    this.playStatsSummaryCache.set(windowKey,{at:now,version:this.playStatsVersion,data})
    return data
  }

  #handleMonitorControl(ws,data,onWindow) {
    if(typeof data!=='string'||data.length>64){
      this.monitors.delete(ws)
      try{ws.close(1008,'Invalid control frame')}catch{}
      return
    }
    try{
      const msg=JSON.parse(data)
      if(msg&&typeof msg.window==='string'&&Object.hasOwn(WINDOWS,msg.window)){
        onWindow(msg.window)
        ws.send(JSON.stringify({type:'summary',summary:this.#telemetry().summary(msg.window)}))
      }
    }catch{}
  }

  webSocketMessage(ws,message) {
    this.#handleMonitorControl(ws,message,win=>{
      ws.serializeAttachment?.({win})
    })
  }

  webSocketClose(ws,code,reason) {
    try{ws.close(code,reason)}catch{}
  }

  webSocketError(ws) {
    try{ws.close(1011)}catch{}
  }

  fetch(request) {
    const url=new URL(request.url)
    if(url.pathname!=='/telemetry/stream'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket'){
      return new Response('Not found',{status:404})
    }
    const reqWin=url.searchParams.get('window')||'24h'
    const win=Object.hasOwn(WINDOWS,reqWin)?reqWin:'24h'
    const [client,server]=Object.values(new WebSocketPair())
    if(this.#hibernates()){
      const open=this.ctx.getWebSockets('telemetry')
      if(open.length>=16){
        try{open[0].close(1000,'Replaced')}catch{}
      }
      this.ctx.acceptWebSocket(server,['telemetry'])
      server.serializeAttachment?.({win})
      try{
        server.send(JSON.stringify({type:'init',summary:this.#telemetry().summary(win)}))
      }catch{
        try{server.close(1011)}catch{}
      }
      return new Response(null,{status:101,webSocket:client})
    }
    if(this.monitors.size>=16){
      const oldest=this.monitors.keys().next().value
      this.monitors.delete(oldest)
      try{oldest.close(1000,'Replaced')}catch{}
    }
    const meta={win}
    this.monitors.set(server,meta)
    server.accept()
    const drop=()=>{this.monitors.delete(server)}
    server.addEventListener('close',drop)
    server.addEventListener('error',drop)
    server.addEventListener('message',event=>{
      this.#handleMonitorControl(server,event.data,nextWin=>{meta.win=nextWin})
    })
    try{
      server.send(JSON.stringify({type:'init',summary:this.#telemetry().summary(meta.win)}))
    }catch{drop()}
    return new Response(null,{status:101,webSocket:client})
  }
}

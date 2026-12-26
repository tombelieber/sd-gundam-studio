import {debrief} from './debrief.mjs'
import {lastLook,deathTimer} from './last-look.mjs'
import {preparePrograms} from './prepare-programs.mjs'
import {relayAt} from './relay.mjs'
import {modeName} from './battle-modes.mjs'
import {classifyBootReason,createBootErrorGate,describeBootError,extractBootDetail,isContextLossBlocked,isLowGpuSession,markLowGpuSession,shouldAutoReloadContext,shouldAutoReloadOnRestore} from './boot-error.mjs'
import {canUseRenderWorker,createRenderWorkerGame} from './render-worker-client.mjs'
import {canFallbackReload,createFreezeWatchdog,detectClientEnvironment,measureDisplayHz,readSavedFallback,sanitizeErrToken,selectClientProfile,shouldApplyTier1Downgrade,writeSavedFallback} from './client-autofit.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {metroLimits} from './flight-limits.mjs'
import {FAST_TRAVEL_SPAWNS,applyFastTravel} from './fast-travel.mjs'
import {createPhotoCruiseController} from './photo-cruise.mjs'
import {DEFAULT_CLASH_ARENA,resolveClashArena} from './clash-arenas.mjs'
import {createMatch,join,step} from './sim.mjs'
import {assignBotUnits} from './bots.mjs'
import {computeSoftAutoAimStep,pickAutoLockTarget} from './sim-aim.mjs'
import {solveAimForInput} from './chase.mjs'
import {prewarmStaticProps} from './static-props.mjs'
import {prewarmDynamicDestructibles} from './dynamic-destructibles.mjs'
import {prewarmRoadCraters} from './road-craters.mjs'
import {prewarmShoreStems} from './shore-stems.mjs'
import {prewarmAudioPatches,prewarmCombatAudioPatches} from './audio-patches.mjs'
import {input} from './input.mjs'
import {audio} from './audio.mjs'
import {hud} from './hud.mjs'
import {createRoomInviteHud} from './room-invite-hud.mjs'
import {canNativeShare,shareOrCopyInvite} from './invite.mjs'
import {createRoomChat} from './room-chat.mjs'
import {formatRoomMeta,shouldShowStandings} from './room-roster.mjs'
import {createCommWheel} from './comm-wheel.mjs'
import {createMapZoom,mapLimitsForState,hitTestStop} from './map-zoom.mjs'
import {stops as flightStops} from './flight-stops.mjs'
import {getEmoteDurationMs} from './network-wire.mjs'
import {isShowcaseEmote} from './emote-poses.mjs'
let scoreboardCtor=null,scoreboardPromise=null
function ensureScoreboardLoaded(){
  if(scoreboardCtor)return Promise.resolve(scoreboardCtor)
  if(!scoreboardPromise){
    scoreboardPromise=import('./scoreboard.mjs').then(m=>{
      scoreboardCtor=m.scoreboard
      return scoreboardCtor
    }).catch(err=>{
      scoreboardPromise=null
      throw err
    })
  }
  return scoreboardPromise
}
function createLazyScoreboard(root,initialLang,opts){
  if(scoreboardCtor)return scoreboardCtor(root,initialLang,opts)
  let inst=null,disposed=false,pendingInteractive=false,pendingVisible=false,pendingShowArgs=null
  ensureScoreboardLoaded().then(ctor=>{
    if(disposed||!ctor)return
    inst=ctor(root,initialLang,opts)
    if(pendingInteractive)inst.setInteractive(true)
    if(pendingVisible&&pendingShowArgs)inst.show(...pendingShowArgs)
    else if(!pendingVisible)inst.hide()
  }).catch(()=>{})
  return {
    setInteractive(v){if(inst)inst.setInteractive(v);else pendingInteractive=Boolean(v)},
    show(...args){if(inst)inst.show(...args);else{pendingVisible=true;pendingShowArgs=args}},
    hide(){if(inst)inst.hide();else pendingVisible=false},
    dispose(){disposed=true;inst?.dispose();inst=null;pendingShowArgs=null}
  }
}
import {connect} from './net.mjs'
import {createReconnectController,isRecoverableDisconnect} from './network-reconnect.mjs'
import {cachedRegionProbe,probeRegions} from './region-probe.mjs'
import {isFlight,isPublicRoom} from './network-admission.mjs'
import {roomMode} from './battle-modes.mjs'
import {shotResponse} from './shot-response.mjs'
import {smoother} from './network-smoothing.mjs'
import {hangar,turntable} from './hangar.mjs'
import {el,t,lang,toast} from './panel.mjs'
import {cadence} from './cadence.mjs'
import {createFrameProfiler,MODE_NAMES} from './frame-profiler.mjs'
import {createSessionPerfTracker,resolveBackendTag} from './session-summary-metrics.mjs'
import {createPerfBudget} from './perf-budget.mjs'
let setCombat2FrameFn=null
async function loadMainThreadAirspace(){
  const [{airspace},{setCombat2Frame}]=await Promise.all([
    import('./airspace.mjs'),
    import('./armament-optics.mjs')
  ])
  setCombat2FrameFn=setCombat2Frame
  return airspace
}
import {createTelemetryClient} from './telemetry-client.mjs'
import {createAnalyticsClient,inAppPlatform,isAnalyticsQa,isInAppBrowser} from './analytics-client.mjs'
import {preferences} from './options.mjs'
import {decodeReplayContainer,isValidReplayCode,maybeGunzip,normalizeReplayCode,replayShareUrl} from './replay-format.mjs'
import {saveRecentReplay} from './replay-ui.mjs'
import {androidChromeIntentUrl,copyTextWithFallback,playShareUrl} from './auth-ui-form.mjs'
let killCamModP=null
const loadKillCamMod=()=>(killCamModP??=import('./killcam-highlight.mjs'))
import {isValidPlayableUnit,resolveUnitChassis} from './unit-kit-resolver.mjs'
import {initSimWasm} from './sim-wasm-host.mjs'

for(const type of ['gesturestart','gesturechange']){
  document.addEventListener(type,e=>e.preventDefault(),{passive:false})
}
const paths=JSON.parse(el('paths').textContent)
const simWasmInitP=paths.simCoreWasm?initSimWasm(paths.simCoreWasm).catch(()=>null):Promise.resolve(null)
const settings=preferences()
const opts=settings.value
try{
  const savedUnit=Number(localStorage.getItem('pilotUnit'))
  if(isValidPlayableUnit(savedUnit))opts.unit=savedUnit
}catch{}
if(!isValidPlayableUnit(opts.unit))opts.unit=0
if(!opts.clashArena)opts.clashArena=DEFAULT_CLASH_ARENA
let fullPhotoModeActive=false
const persistUnit=uid=>{
  const next=isValidPlayableUnit(uid)?uid:0
  opts.unit=next
  try{localStorage.setItem('pilotUnit',String(next))}catch{}
  return next
}
const sound=audio()
let killCamRing=null
let killCamTick=0
let view=el('space')
const hudCanvas=el('hud')
const mapZoom=createMapZoom()
let instruments=hud(hudCanvas,mapZoom)
let activeGpuHud=null
let gpuHudActive=false
let gpuHudDisabledByWatchdog=false
let mainHudFrameCtx=null
let iosLookChannel=null
let lastMainWeather=null
const aimScratch={x:0,y:0,z:0,yaw:0,pitch:0,distance:0,hitKind:'sky',targetId:-1}
const bootStartMs=performance.now()
let bootReadyMs=0
let clientEnv=null
let autoFitProfile=null
let measuredHz=0
let runtimeFallbackReason=''
let pendingGpuAlert=false
const errorState={errCount:0,lastErr:''}
function recordRuntimeError(err){
  errorState.errCount=Math.min(10000,errorState.errCount+1)
  const raw=typeof err==='string'?err:(err?.message||err?.reason?.message||err?.reason||'error')
  errorState.lastErr=sanitizeErrToken(raw,120)
}
function handleGpuError(ev){
  recordRuntimeError(ev?.message||ev?.kind||'webgpu_error')
  if(ev?.kind==='device-lost'){
    runtimeFallbackReason='webgpu_device_lost'
    profiler.noteContextLost()
    telemetry.flush('contextlost')
    return
  }
  if(!runtimeFallbackReason){
    runtimeFallbackReason=ev?.kind==='zero-byte-buffer'?'webgpu_zero_buffer':'webgpu_validation_error'
  }
  const count=(ev?.uncapturedErrors||0)+(ev?.zeroSizeBufferAttempts||0)
  if(count<=1||!pendingGpuAlert){
    telemetry.flush('freeze-alert').then(sent=>{if(!sent)pendingGpuAlert=true}).catch(()=>{pendingGpuAlert=true})
  }
}
addEventListener('error',e=>recordRuntimeError(e?.error||e?.message||'error'))
addEventListener('unhandledrejection',e=>recordRuntimeError(e?.reason||'unhandledrejection'))
function readBuildRevision(){
  try{
    const raw=document?.querySelector?.('meta[name=game-revision]')?.content?.trim()||''
    if(/^[a-zA-Z0-9._-]{1,24}$/.test(raw)&&raw!=='__PLAY_REV__')return raw
  }catch{}
  return 'dev'
}
function detectVariant(){
  const h=String(globalThis.location?.hostname||'')
  if(h==='sd-gundam-studio.tomtang3.ai')return 'prod'
  if(h==='localhost'||h==='127.0.0.1')return 'local'
  return 'preview'
}
const setHudCanvasHidden=(hide)=>{
  if(hide){
    hudCanvas.hidden=true
    hudCanvas.style.display='none'
  }else{
    hudCanvas.style.display=''
    hudCanvas.hidden=false
  }
}
const serializeHudMeta=(d)=>({
  lang:lang(),
  fps:d.fps||0,
  p95:d.p95||0,
  clean:Boolean(d.clean),
  safe:d.safe||0,
  safeInsets:d.safeInsets||{top:0,right:0,bottom:0,left:0},
  hitches:d.hitches||0,
  maxSpike:d.maxSpike||0,
  loss:d.loss??null,
  bank:d.bank||0,
  unit:d.unit||0,
  altMask:d.altMask||0,
  weapon:d.weapon??2,
  cover:d.cover||0,
  passiveShield:d.passiveShield||0,
  autoLock:d.autoLock!==false,
  dragoonMode:d.dragoonMode??0,
  twinSalvoMode:d.twinSalvoMode??0,
  mobilityMode:d.mobilityMode??0,
  reduced:Boolean(d.reduced),
  online:Boolean(d.online),
  reconnecting:Boolean(d.reconnecting),
  room:d.room||null,
  scoresOpen:Boolean(d.scoresOpen),
  worldCap:d.worldCap||0,
  markers:Boolean(d.markers),
  hints:Boolean(d.hints),
  diagnostics:Boolean(d.diagnostics),
  replay:Boolean(d.replay),
  freeCam:Boolean(d.freeCam),
})
const uiLang=()=>lang()
const readSafeInsets=()=>{
  if(typeof document==='undefined'||!document.body)return {top:0,right:0,bottom:0,left:0}
  const probe=readSafeInsets._el||(readSafeInsets._el=Object.assign(document.createElement('div'),{
    style:'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
  }))
  if(!probe.isConnected)document.body.append(probe)
  const cs=getComputedStyle(probe)
  return {
    top:parseFloat(cs.paddingTop)||0,
    right:parseFloat(cs.paddingRight)||0,
    bottom:parseFloat(cs.paddingBottom)||0,
    left:parseFloat(cs.paddingLeft)||0
  }
}
const preview=createMatch('flight')
let game,perfBudget,session,standings,finalTable,displayScores=false,scoreInteractive=false,last=0,localChatSeq=0
const mapPointers=new Map()
const active=()=>!!session?.state&&!session.finished
const pilot=()=>session.state.players[session.id]
const monitor=cadence()
const profiler=createFrameProfiler()
profiler.installObservers()
function buildTelemetryExtra(){
  const rep=profiler.report()
  const eng=game?.engineInfo
  const backendRaw=eng?.backend||game?.backend||autoFitProfile?.engine||'unknown'
  const backend=backendRaw==='webgpu'||backendRaw==='webgl2'?backendRaw:'unknown'
  const os=clientEnv?.os||'unknown'
  const browser=clientEnv?.browser||'unknown'
  const profile=String(autoFitProfile?.profile||'pending').toLowerCase().replace(/[^a-z0-9_-]/g,'_').slice(0,40)
  const fallback=String(runtimeFallbackReason||autoFitProfile?.fallbackReason||'').toLowerCase().replace(/[^a-z0-9_-]/g,'_').slice(0,40)
  const rawVram=Number(eng?.vramMb??0)
  const rawJsP95=Number(rep?.js?.p95??0)
  const rawHudMax=Number(rep?.phases?.hud?.max??0)
  const rawDpr=Number(globalThis.devicePixelRatio||1)
  return {
    variant:detectVariant(),
    backend,
    worker:(eng?eng.offscreenWorker:autoFitProfile?.useWorker)?1:0,
    gpuHud:(gpuHudActive||Boolean(eng?.gpuHud))&&!gpuHudDisabledByWatchdog?1:0,
    wasmSimd:eng?.wasmSimd?1:0,
    ktx2:Math.max(0,Math.min(500,Math.round(Number(eng?.ktx2Count||0)))),
    ios120:controls?.getIos120State?.().wakeActive?1:0,
    screenHz:Math.max(0,Math.min(360,Math.round(measuredHz||0))),
    targetHz:Math.max(0,Math.min(360,Math.round(autoFitProfile?.targetHz||fpsCapHz()||60))),
    bootMs:Math.max(0,Math.min(120000,Math.round(bootReadyMs||(performance.now()-bootStartMs)))),
    vramMb:Number.isFinite(rawVram)?Math.max(0,Math.min(4096,Math.round(rawVram*10)/10)):0,
    jsP95:Number.isFinite(rawJsP95)?Math.max(0,Math.min(10000,Math.round(rawJsP95*10)/10)):0,
    hudMax:Number.isFinite(rawHudMax)?Math.max(0,Math.min(10000,Math.round(rawHudMax*10)/10)):0,
    dpr:Number.isFinite(rawDpr)?Math.max(.5,Math.min(6,Math.round(rawDpr*100)/100)):1,
    vw:Math.max(0,Math.min(16384,Math.round(Number(globalThis.innerWidth||0)))),
    vh:Math.max(0,Math.min(16384,Math.round(Number(globalThis.innerHeight||0)))),
    os,
    browser,
    profile,
    fallback,
    errCount:Math.max(0,Math.min(10000,errorState.errCount)),
    lastErr:errorState.lastErr
  }
}
const telemetry=createTelemetryClient(profiler,{getExtra:buildTelemetryExtra})
const analytics=createAnalyticsClient()
const qaBadgeEl=document.getElementById('qaBadge')
if(qaBadgeEl&&isAnalyticsQa())qaBadgeEl.hidden=false
let debugPassiveShield=null,renderDrawSeq=0
window.__arenaMetrics={
  report:()=>profiler.report(),
  reset:()=>{profiler.reset();game?.resetMetrics?.()},
  telemetry:()=>telemetry.status()
}
if(typeof location==='object'&&String(location.search||'').includes('tsldebug=1')){
  window.__arenaDebug={
    setPilotPose(pose={}){
      if(!session||session.link||!session.state)return false
      const me=pilot()
      if(!me)return false
      if(Number.isFinite(pose.x))me.x=pose.x
      if(Number.isFinite(pose.y))me.y=pose.y
      if(Number.isFinite(pose.z))me.z=pose.z
      if(Number.isFinite(pose.vx))me.vx=pose.vx
      if(Number.isFinite(pose.vy))me.vy=pose.vy
      if(Number.isFinite(pose.vz))me.vz=pose.vz
      if(Number.isFinite(pose.yaw))me.yaw=pose.yaw
      if(Number.isFinite(pose.pitch))me.pitch=Math.max(-1.52,Math.min(1.52,pose.pitch))
      if(Number.isInteger(pose.weapon)){
        me.weapon=pose.weapon
        controls.activate?.(me.yaw,me.pitch,pose.weapon,!!session.state.flight,me.stow,!!session.state.pvp,false)
      }else{
        controls.align?.(me.yaw,me.pitch)
      }
      if(pose.passiveShield===null)debugPassiveShield=null
      else if(Number.isInteger(pose.passiveShield)){
        debugPassiveShield=pose.passiveShield
        me.passiveShield=pose.passiveShield
      }
      return {x:me.x,y:me.y,z:me.z,yaw:me.yaw,pitch:me.pitch,weapon:me.weapon,passiveShield:debugPassiveShield??controls.passiveShield}
    },
    fastTravel(spawnId){
      return doFastTravel(spawnId)
    },
    toast(msg,ms){
      if(typeof msg==='string'&&msg)toast(msg,ms)
      return true
    },
    pushChat(lines=[]){
      const list=Array.isArray(lines)?lines:[lines]
      const me=pilot()
      for(let i=0;i<list.length;i++){
        const text=String(list[i]||'').trim()
        if(!text)continue
        roomChat.pushMessage({
          id:'dbg-'+(++localChatSeq),
          pilotId:me?.id??0,
          name:me?.name||'Pilot',
          country:me?.country||null,
          team:me?.team??0,
          teamTone:'self',
          text,
          ts:Date.now(),
          kind:'chat'
        })
      }
      return list.length
    },
    getDistricts(){
      return game?.getDistrictDebug?.()??null
    },
    setWeather(mode){
      if(session?.link)return false
      const next=['auto','sun','storm','sunset','night'].includes(mode)?mode:null
      if(!next)return false
      opts.weather=next
      return opts.weather
    },
    setFullPhotoMode(enabled){
      fullPhotoModeActive=Boolean(game?.setFullPhotoMode?.(Boolean(enabled))??enabled)
      return fullPhotoModeActive
    },
    getHk3dStats(){
      return game?.getHk3dStats?.()??null
    },
    getLivingCityStats(){
      return game?.getLivingCityStats?.()??null
    },
    setClashArena(id){
      const arena=resolveClashArena(id)
      opts.clashArena=arena.id
      return arena.id
    },
    getQuality(){
      return {q:game?.q??0,setting:opts.quality,weather:opts.weather}
    },
    setQuality(mode){
      if(session?.link)return false
      const next=['auto','2','1','0'].includes(String(mode))?String(mode):null
      if(!next)return false
      opts.quality=next
      configure('quality')
      return game?.q??0
    },
    getCameraYaw(){
      if(session?.link||!game?.camera)return false
      const e=game.camera.matrixWorld?.elements
      const camYaw=e?Math.atan2(-e[8],e[10]):0
      const camPitch=e?Math.atan2(-e[9],Math.max(1e-6,Math.hypot(-e[8],e[10]))):0
      const me=pilot()
      return {camYaw,camPitch,pilotYaw:me?.yaw??0,pilotPitch:me?.pitch??0,drawSeq:renderDrawSeq}
    },
    notifyExternalPause(){
      if(session?.link)return false
      freezeWatchdog.notifyResume()
      profiler.resetGap()
      return true
    }
  }
}
const diagnostics={fps:0,clean:false,safe:0,safeInsets:{top:0,right:0,bottom:0,left:0},hitches:0,maxSpike:0}
const modeCodeOf=cur=>!cur?0:cur.mode==='online'?6:(MODE_NAMES.indexOf(cur.mode)===-1?1:MODE_NAMES.indexOf(cur.mode))
const sessionModeName=cur=>{
  if(!cur)return 'unknown'
  if(cur.mode==='online'){
    const s=cur.state
    if(s)return s.shared?(s.pvp?'pvp':'flight'):(s.clash?'clash':s.relay?'relay':'deck')
    return analyticsMode(roomMode(cur.room))
  }
  return cur.mode==='flight'?'solo_flight':(cur.mode||'practice')
}
const activePilotCount=state=>{
  const players=state?.players
  if(!players)return 1
  if(state.shared&&state.activeCount!=null)return state.activeCount
  let count=0
  if(state.shared){
    for(let i=0;i<players.length;i++)if(players[i]&&!players[i].vacant)count++
    return count
  }
  for(let i=0;i<players.length;i++)if(players[i]&&!players[i].vacant&&!players[i].bot)count++
  return count||1
}
const analyticsMode=m=>m===true?'relay':m===false?'deck':String(m||'unknown')
function sanitizeReason(reason){
  return String(reason||'unknown').slice(0,48).replace(/[^A-Za-z0-9._:-]/g,'_')||'unknown'
}
function emitSessionSummary(cur,reason,flushNow=false,disconnectReason=null){
  if(!cur||!cur.entered||cur.summarySent||cur.mode==='replay')return
  cur.summarySent=true
  cur.perfTracker?.tick(cur.activeSec)
  const rep=profiler.report()
  const perf=cur.perfTracker
    ?cur.perfTracker.snapshot(rep)
    :{had_freeze:(rep.freezes120??0)>0,freeze_count:Math.min(10000,Math.max(0,Math.round(rep.freezes120??0))),entry_freeze:false,smooth:(rep.freezes120??0)===0&&(rep.total?.p95??0)<=25}
  const backend=resolveBackendTag(game,autoFitProfile)
  const props={
    mode:sessionModeName(cur),
    multiplayer:cur.mode==='online',
    guest:Boolean(cur.guest),
    play_sec:Math.max(0,Math.min(86400,Math.round(cur.activeSec||0))),
    room_peak_players:Math.max(0,Math.min(100,cur.peakPlayers||1)),
    actions:Math.max(0,Math.min(10000,cur.actions||0)),
    shots_fired:Math.max(0,Math.min(10000,cur.shotsFired||0)),
    hits:Math.max(0,Math.min(10000,cur.hits||0)),
    kills:Math.max(0,Math.min(1000,cur.kills||0)),
    had_freeze:perf.had_freeze,
    freeze_count:perf.freeze_count,
    entry_freeze:perf.entry_freeze,
    smooth:perf.smooth,
    ...(backend&&{backend}),
    leave_reason:sanitizeReason(reason)
  }
  if(disconnectReason)props.disconnect_reason=sanitizeReason(disconnectReason)
  if(cur.reconnectCount>0)props.reconnect_count=Math.min(999,cur.reconnectCount)
  analytics.track('session_summary',props)
  if(flushNow)analytics.flush()
}
function setReconnectUi(state){
  const box=el('reconnecting')
  if(!box)return
  if(!state?.active){
    box.hidden=true
    return
  }
  const label=el('reconnectLabel')
  const cancel=el('reconnectCancel')
  if(label){
    label.textContent=state.waitingOnline
      ?t('Waiting for network…','等待網絡恢復…')
      :t(`Reconnecting… (${state.attempt}/${state.maxAttempts})`,`重新連線中… (${state.attempt}/${state.maxAttempts})`)
  }
  if(cancel)cancel.textContent=t('Cancel','取消')
  box.hidden=false
}
const roomMeta=()=>{
  if(!session?.link)return null
  const info=session.link.worldInfo?.()
  return {
    online:true,
    room:session.room,
    hardCap:info?.hardCap??session.state?.players?.length??10,
    softCap:info?.softCap??10,
    followCode:info?.followCode??null,
    slot:info?.slot??null,
    edge:info?.edge??'',
    region:info?.region??'',
    country:session.link.country?.()||''
  }
}
let lastScopedInvite=false
const hudInviteEl=el('hudInvite')
const inviteHud=createRoomInviteHud({root:hudInviteEl,getRoomMeta:roomMeta,getSafeInsets:readSafeInsets,onToast:toast,t,analytics})
const syncInviteHud=()=>inviteHud.sync({visible:active()&&!session.paused&&!diagnostics.clean&&!mapZoom.open&&!roomChat?.isOpen?.()&&!scoreInteractive&&!(game?.scope?.open>0.35)})
function chatTeamTone(pilotId,team){
  if(!session?.state)return 'neutral'
  const me=pilot()
  if(me&&pilotId===me.id)return 'self'
  if(session.state.pvp)return 'rival'
  if(session.state.flight)return 'ally'
  return me&&team===me.team?'ally':'rival'
}
function syncChatRoomStatus(state=session?.state){
  if(!session||!state){
    roomChat.setRoomStatus(null)
    return null
  }
  if(session.link){
    const raw=formatRoomMeta(state,roomMeta(),uiLang())
    const kindParts=raw.kind?.match(/^(Public world|Friend room|Public match)(.*)$/)
    const title=raw.title?t(raw.title,raw.title):''
    const kind=kindParts?t(kindParts[1],kindParts[1]==='Public world'?'公開世界':kindParts[1]==='Public match'?'公開對戰':'朋友房')+kindParts[2]:raw.kind
    const label=[title,kind,raw.code].filter(Boolean).join(' · ')
    roomChat.setRoomStatus({online:true,label,occupied:raw.pilots,hardCap:raw.cap})
    return {online:true,label,occupied:raw.pilots,hardCap:raw.cap}
  }
  const label=session.mode==='flight'?modeName('flight',t):session.mode==='clash'?modeName('clash',t):session.mode==='relay'?modeName(true,t):t('AI practice','AI 練習')
  roomChat.setRoomStatus({online:false,label})
  return {online:false,label,occupied:null,hardCap:null}
}
const roomChat=createRoomChat(el('roomChat'),{
  lang:lang(),
  online:false,
  onSend(text){
    if(!active()||session.paused)return
    const me=pilot()
    if(session.link){
      session.link.sendChat(text)
    }else if(me){
      roomChat.pushMessage({
        id:'local-'+(++localChatSeq),
        pilotId:me.id,
        name:me.name||opts.name||t('Pilot','機師'),
        country:me.country||null,
        team:me.team,
        teamTone:'self',
        text,
        ts:Date.now(),
        kind:'chat'
      })
    }
  },
  onOpenChange(open){
    controls.setChatOpen(open)
    syncInviteHud()
    if(!open&&active()&&!session.paused&&!mapZoom.open&&!scoreInteractive&&!ui.page)controls.relock()
  }
})
roomChat.setVisible(false)
function hasShowcaseCancelInput(inp){
  if(!inp)return false
  return Math.abs(inp.mx||0)>.01||Math.abs(inp.mz||0)>.01||
    !!inp.jump||!!inp.boost||!!inp.dive||!!inp.fire||!!inp.lock||(inp.guard>0)
}
function cancelLocalEmote(cur,alignControls=true){
  if(!cur)return false
  const had=!!(cur.localEmote||cur.showcase)
  if(cur.showcase?.active){
    const {bodyYaw,bodyPitch}=cur.showcase
    cur.showcase=null
    if(alignControls)controls.align(bodyYaw,bodyPitch)
  }else{
    cur.showcase=null
  }
  if(cur.localEmote){
    cur.localEmoteCancelledUntil=Math.max(cur.localEmoteCancelledUntil||0,cur.localEmote.until||0)
    cur.localEmote=null
  }
  const me=cur.state?.players?.[cur.id]
  if(me){
    me.emote=null;me.emoteUntil=0;me.emoteElapsed=0;me.emoteExtra=null
  }
  return had
}
function triggerEmote(emoteId,extra=null){
  if(!active()||session.paused)return false
  const me=pilot()
  if(!me)return false
  const now=performance.now()
  const durMs=getEmoteDurationMs(emoteId)
  const ultPct=Math.max(0,Math.min(100,Math.round(extra?.ultPct??me.sp??0)))
  const payloadExtra=emoteId==='ult'?{ultPct}:null
  if(session.showcase?.active){
    const {bodyYaw,bodyPitch}=session.showcase
    session.showcase=null
    controls.align(bodyYaw,bodyPitch)
  }
  session.localEmoteCancelledUntil=0
  session.localEmote={emote:emoteId,extra:payloadExtra,startedAt:now,until:now+durMs,durationMs:durMs}
  if(isShowcaseEmote(emoteId)&&me.hp>0){
    const bodyYaw=Number.isFinite(me.yaw)?me.yaw:0
    const bodyPitch=Number.isFinite(me.pitch)?me.pitch:0
    controls.align(bodyYaw,bodyPitch)
    session.showcase={
      active:true,emote:emoteId,bodyYaw,bodyPitch,
      prevInputYaw:bodyYaw,prevInputPitch:bodyPitch,orbitYaw:0,orbitPitch:0
    }
  }
  me.emote=emoteId
  me.emoteExtra=payloadExtra
  me.emoteUntil=now+durMs
  me.emoteElapsed=0
  session.events.push({type:'ping',id:me.id,target:-1,x:me.x,y:me.y+2,z:me.z})
  if(session.link){
    session.link.sendEmote(emoteId,payloadExtra)
  }else{
    roomChat.pushEmote({
      pilotId:me.id,
      name:me.name||opts.name||t('Pilot','機師'),
      country:me.country||null,
      team:me.team,
      teamTone:'self',
      emoteId,
      extra:payloadExtra,
      ts:Date.now()
    })
  }
  return true
}
const commWheel=createCommWheel(el('commWheel'),{
  lang:uiLang(),
  getUltPct:()=>active()?(pilot()?.sp??0):0,
  onOpenChange(open){
    controls.setCommOpen(open)
  },
  onTrigger({emoteId,extra}){
    triggerEmote(emoteId,extra)
  }
})
commWheel.setVisible(false)
function openScoreboardInteractive(){
  if(!active()||session.paused||ui.page||mapZoom.open)return false
  const me=pilot()
  const meta=roomMeta()
  if(!shouldShowStandings(session.state,me,meta))return false
  if(commWheel.isOpen())commWheel.close()
  if(roomChat.isOpen())roomChat.close({clearInput:false})
  displayScores=true
  scoreInteractive=true
  controls.setScoreInteractive(true)
  standings?.setInteractive(true)
  standings?.show(session.state,me,false,meta)
  syncInviteHud()
  return true
}
function closeScoreboard(relock=false){
  const wasInteractive=scoreInteractive
  displayScores=false
  scoreInteractive=false
  controls.setScoreInteractive(false)
  standings?.setInteractive(false)
  standings?.hide()
  syncInviteHud()
  if(relock&&wasInteractive&&active()&&!session.paused&&!ui.page&&!mapZoom.open&&!roomChat.isOpen())controls.relock()
}
function handleScoreboardMention(entry){
  if(!active()||session.paused)return
  closeScoreboard(false)
  const who=String(entry?.name||'').trim()
  if(entry?.isMe||!who)roomChat.open()
  else roomChat.open('@'+who+' ')
}
function handleScoreboardLocate(entry){
  if(!active()||session.paused)return
  closeScoreboard(false)
  const me=pilot()
  const liveTarget=Number.isInteger(entry?.id)?session.state?.players?.find?.(p=>p&&!p.vacant&&p.id===entry.id):null
  const target=liveTarget||entry?.player||null
  const limits=mapLimitsForState(session.state,me)
  const label=String(entry?.name||target?.name||t('Pilot','機師')).trim()
  mapPointers.clear()
  if(target&&!target.distant&&Number.isFinite(target.x)&&Number.isFinite(target.z)){
    mapZoom.openMap(target,limits,{zoom:3.2,focusPilotId:target.id})
    syncMapOverlay()
    toast(t('Locating '+label+' on radar','已喺雷達定位 '+label))
  }else{
    mapZoom.openMap(me,limits,{zoom:1.0})
    syncMapOverlay()
    toast(t(label+' is outside local radar range',label+' 位於遠處雷達範圍外'))
  }
}
function handleScoreboardWave(entry){
  if(!active()||session.paused)return
  closeScoreboard(true)
  triggerEmote('hello')
  if(!entry?.isMe&&entry?.name){
    toast('👋 '+t('Waved at '+entry.name,'已向 '+entry.name+' 打招呼'))
  }
}
function syncMapOverlay(){
  const open=mapZoom.open&&active()&&!session.paused
  if(!open&&mapZoom.open)mapZoom.closeMap()
  hudCanvas.classList.toggle('map-open',open)
  hudCanvas.classList.toggle('map-dragging',open&&mapZoom.dragging)
  hudCanvas.classList.toggle('map-hover-btn',open&&!!mapZoom.hoverControl)
  controls.setOverlayOpen(open)
  syncInviteHud()
}
function closeMapOverlay(relock=false){
  if(!mapZoom.open)return
  mapPointers.clear()
  mapZoom.closeMap()
  syncMapOverlay()
  if(relock&&active()&&!session.paused&&!ui.page&&!roomChat.isOpen()&&!scoreInteractive)controls.relock()
}
function toggleMapOverlay(){
  if(!active()||session.paused||ui.page||roomChat.isOpen())return
  if(commWheel.isOpen())commWheel.close()
  if(displayScores||scoreInteractive)closeScoreboard(false)
  const me=pilot()
  const limits=mapLimitsForState(session.state,me)
  const opened=mapZoom.toggleMap(me,limits)
  mapPointers.clear()
  syncMapOverlay()
  if(!opened)controls.relock()
}
function solveLocalCrosshairAim(cur,me,inp){
  if(!cur?.state||!me||!(me.hp>0))return null
  const w=Math.max(1,innerWidth||1280),h=Math.max(1,innerHeight||720)
  return solveAimForInput(me,inp,cur.state,{
    cockpit:Boolean(game?.cockpit),
    view:game?.view??0,
    aspect:Math.max(.4,w/h),
    scoped:Boolean(game?.scope?.open>.35),
    scopeOpen:game?.scope?.open??0,
    side:game?.side??1
  },aimScratch)
}
const controls=input(view,{
  unit:opts.unit??0,
  onIntent:(inp,eventAt)=>{
    if(!session||session.paused||session.finished)return
    let outgoing=inp
    if(session.showcase?.active){
      const {bodyYaw,bodyPitch}=session.showcase
      if(hasShowcaseCancelInput(inp)){
        cancelLocalEmote(session,true)
        outgoing={...inp,yaw:bodyYaw,pitch:bodyPitch}
      }else{
        outgoing={...inp,yaw:bodyYaw,pitch:bodyPitch}
      }
    }else if(session.localEmote&&(inp?.fire||inp?.guard>0)){
      cancelLocalEmote(session,false)
    }
    if(session.link){
      if(!session.showcase?.active&&(outgoing?.fire||outgoing?.burst)){
        const aim=solveLocalCrosshairAim(session,pilot(),outgoing)
        if(aim)outgoing={...outgoing,yaw:aim.yaw,pitch:aim.pitch,aimYaw:aim.yaw,aimPitch:aim.pitch,aimX:aim.x,aimY:aim.y,aimZ:aim.z}
      }
      transmit(session,outgoing,eventAt)
    }
  },
  onMenu(){
    if(scoreInteractive)return closeScoreboard(true)
    if(mapZoom.open)return closeMapOverlay(true)
    if(roomChat.isOpen()){roomChat.close({clearInput:true});return}
    if(commWheel.isOpen()){commWheel.close();return}
    pause()
  },
  onScore(show){
    if(scoreInteractive)return
    if(show&&(mapZoom.open||roomChat.isOpen()))return
    displayScores=show
    if(show&&active()&&!session.paused){
      standings?.setInteractive(false)
      standings?.show(session.state,pilot(),false,roomMeta())
    }else if(!show)standings?.hide()
  },
  onScoreInteract(){
    openScoreboardInteractive()
  },
  onScoreClose(){
    if(scoreInteractive)closeScoreboard(true)
  },
  onScoreToggle(){
    if(scoreInteractive)closeScoreboard(false)
    else openScoreboardInteractive()
  },
  onCycle(){
    const isTouch=document.documentElement.classList.contains('pilot-touch')
    if(isTouch){
      toast(game.toggle()
        ? t('1P Cockpit · Tap 1P button for 3P','第一身駕駛艙 · 點按 1P 切回第三身')
        : t('3P External · Tap 3P button for 1P','第三身視角 · 點按 3P 切換第一身'))
    }else{
      toast(game.toggle()
        ? t('1P Cockpit · V for 3P · Z for 3D Frame','第一身駕駛艙 · 按 V 切回第三身 · Z 切換機艙框')
        : t('3P External · V for 1P Cockpit','第三身視角 · 按 V 切換第一身'))
    }
  },
  onCover(side){
    if(controls.passiveShield)session?.link?.sendShield?.(controls.passiveShield)
    toast(t(['Left shield','Right shield','Both shields'],['左手盾','右手盾','雙手盾'])[side-1])
  },
  onShield(mask){
    session?.link?.sendShield?.(mask)
    const label=mask?t(['Left beam shield ON','Right beam shield ON','Dual beam shields ON'],['左光束盾 開啟','右光束盾 開啟','雙光束盾 開啟'])[mask-1]:t('Beam shields OFF','光束盾 關閉')
    toast(label)
  },
  onAutoLock(on){
    opts.autoLock=!!on
    settings.save()
    toast(on
      ? t('Hold RMB soft auto-aim ON · Press L to toggle','按住右鍵輔助自瞄 開啟 · 按 L 切換')
      : t('Hold RMB soft auto-aim OFF · Manual aim','按住右鍵輔助自瞄 關閉 · 純手動瞄準'))
  },
  onDragoon(mode){
    toast(mode
      ? t('DRAGOON: SWARM 8× (Orbit) · Tap 3 to switch','龍騎兵：包圍攻擊 8× · 再按 3 切換')
      : t('DRAGOON: FOLLOW FIRE · Tap 3 to switch','龍騎兵：護衛齊射 · 再按 3 切換'))
  },
  onTwinMode(mode){
    toast(mode
      ? t('Twin Rifles: TWIN SALVO (2× Burst) · Tap 2 to switch','雙槍：雙槍齊射（2 連發）· 再按 2 切換')
      : t('Twin Rifles: RAPID FIRE · Tap 2 to switch','雙槍：高速連射 · 再按 2 切換'))
  },
  onBank(mode){
    toast(mode
      ? t('WINGS OF LIGHT · +18% Speed · Close Combat','光之翼型態 · 機動 +18% · 近戰')
      : t('HEAVY FORM · Long-Range Firepower','遠程型態 · 重裝火力'))
  },
  onChat(){
    if(!active()||session.paused||ui.page||mapZoom.open||scoreInteractive)return
    if(commWheel.isOpen())commWheel.close()
    roomChat.open()
  },
  onComm(down){
    if(down&&(!active()||session.paused||ui.page||mapZoom.open||roomChat.isOpen()||scoreInteractive))return
    commWheel.handleCommKey(down)
  },
  onCommMove(dx,dy,e){
    commWheel.handleCommMove(dx,dy,e)
  },
  onCommConfirm(){
    commWheel.confirm()
  },
  onConsole(){
    if(!game.cockpit)return
    toast(game.toggleConsole()?t('3D cockpit console ON','實體駕駛艙 開啟'):t('Holo-Visor mode','極簡全息視窗'))
  },
  onLens(){
    const labels=t(['Shoulder view','Wide view','Chase view'],['肩後視角','廣角視角','追蹤視角'])
    toast(labels[game.cycle()])
  },
  onScopeZoom(delta){
    game?.stepScopeZoom?.(delta)
  },
  onScopeZoomSet(index){
    game?.setScopeZoom?.(index)
  },
  ios120:opts.ios120
})
const SWAP_UNITS=[
  {id:0,tag:'SF',en:'Strike Freedom',zh:'突擊自由'},
  {id:1,tag:'DES',en:'Destiny',zh:'命運'},
  {id:2,tag:'IJ',en:'Infinite Justice',zh:'無限正義'},
  {id:3,tag:'LEG',en:'Legend',zh:'傳說'}
]
const swapUnitBarEl=el('swapUnitBar')
let lastSwapBarSig=''
function requestUnitSwap(nextUnit){
  const uid=persistUnit(nextUnit)
  if(preview.players[0])preview.players[0].unit=uid
  game?.ensureUnit?.(uid)
  if(!session||!active())return
  const me=pilot()
  if(!me)return
  const isPvpRoom=Boolean(session.state?.pvp||(!session.state?.flight&&session.mode==='online'))
  const instantAllowed=!isPvpRoom||me.hp<=0
  if(session.link){
    session.link.sendSwapUnit?.(uid)
    if(isPvpRoom){
      me.pendingUnit=uid
      const ch=resolveUnitChassis(uid)
      toast(t(`Swap queued: ${ch?.shortTag||'SF'} (≤15% Ult retained)`,`已排隊換機：${ch?.shortTag||'SF'}（保留 ≤15% 必殺）`))
    }else{
      me.unit=uid
      me.pendingUnit=null
      toast(t('Switched mobile suit','已切換機體'))
    }
  }else{
    me.unit=uid
    me.pendingUnit=null
    if(isPvpRoom)me.sp=Math.min(me.sp||0,15)
    toast(isPvpRoom
      ?t('Switched mobile suit (≤15% Ult retained)','已切換機體（保留 ≤15% 必殺）')
      :t('Switched mobile suit','已切換機體'))
  }
  lastSwapBarSig=''
  syncSwapUnitBar()
}
function renderSwapButtons(container,isPvpMode){
  if(!container)return
  const me=session?.state?pilot():null
  const currentUnit=isValidPlayableUnit(me?.unit)?me.unit:(opts.unit??0)
  const pendingUnit=Number.isInteger(me?.pendingUnit)?me.pendingUnit:null
  const head=document.createElement('div')
  head.className='swap-unit-head'
  const title=document.createElement('span')
  title.textContent=t('Switch mobile suit','切換機體')
  const note=document.createElement('span')
  note.className='swap-unit-note'
  note.textContent=isPvpMode?t('≤15% Ult retained','保留 ≤15% 必殺'):t('Instant swap','即時換機')
  head.append(title,note)
  const row=document.createElement('div')
  row.className='swap-unit-row'
  for(const u of SWAP_UNITS){
    const btn=document.createElement('button')
    btn.type='button'
    btn.className='swap-unit-btn'
    btn.dataset.unit=String(u.id)
    btn.setAttribute('aria-pressed',String(u.id===currentUnit))
    if(pendingUnit===u.id)btn.dataset.pending='true'
    const tag=document.createElement('span')
    tag.textContent=u.tag
    const sub=document.createElement('small')
    sub.textContent=t(u.en,u.zh)
    btn.append(tag,sub)
    btn.onclick=()=>requestUnitSwap(u.id)
    row.append(btn)
  }
  container.replaceChildren(head,row)
}
function syncSwapUnitBar(){
  if(!swapUnitBarEl)return
  const show=Boolean(active()&&!session.paused&&pilot()&&pilot().hp<=0)
  if(!show){
    if(!swapUnitBarEl.hidden)swapUnitBarEl.hidden=true
    lastSwapBarSig=''
    return
  }
  const me=pilot()
  const isPvpMode=Boolean(session.state?.pvp||(!session.state?.flight&&session.mode==='online'))
  const sig=`${lang()}:${me.unit??0}:${me.pendingUnit??''}:${isPvpMode?1:0}`
  if(sig!==lastSwapBarSig){
    lastSwapBarSig=sig
    renderSwapButtons(swapUnitBarEl,isPvpMode)
  }
  if(swapUnitBarEl.hidden)swapUnitBarEl.hidden=false
}
function mountPauseSwapSelector(){
  if(!active()||ui.page!=='pause')return
  const body=el('body')
  if(!body)return
  let wrap=body.querySelector('.pause-swap-wrap')
  if(!wrap){
    wrap=document.createElement('div')
    wrap.className='pause-swap-wrap'
    const resumeBtn=el('resume')
    if(resumeBtn&&resumeBtn.nextSibling)body.insertBefore(wrap,resumeBtn.nextSibling)
    else body.append(wrap)
  }
  const isPvpMode=Boolean(session.state?.pvp||(!session.state?.flight&&session.mode==='online'))
  renderSwapButtons(wrap,isPvpMode)
}

const menu=hangar(opts,paths,{
  launch,leave,resume,toggle:toggleHud,
  openReplay,openReplayBytes,openKillCam,saveClip,
  ensureUnit:uid=>game?.ensureUnit?.(uid),
  joinRoom:(room,target)=>menu.join(room,target),
  networkReport:()=>session?.link?.report(),
  networkRoute:()=>session?.link?.routeInfo(),
  frameReport:()=>profiler.report(),
  resetFrameReport:()=>profiler.reset(),
  telemetryStatus:()=>telemetry.status(),
  status:()=>{
    const info=session?.link?.worldInfo?.()
    return {
      online:!!session?.link,flight:session?.state?.flight,pvp:!!session?.state?.pvp,room:session?.room,
      pilots:session?.state?.shared ? (session.state.activeCount ?? session.state.players.filter(p=>!p.vacant).length) : 0,
      worldCap:info?.hardCap ?? session?.state?.players?.length ?? 10,
      worldSlot:info?.slot ?? null,
      worldRegion:info?.region ?? '',
      followCode:info?.followCode ?? null,
      screenHz:measuredHz||0,
      isIos:clientEnv?.os==='ios'||clientEnv?.os==='ipados',
      isWebGPU:Boolean(game?.isWebGPU),
      backend:game?.backend||'',
      chart:session?.state?.flight&&session.state.airspace&&{region:session.state.airspace,pilot:pilot(),photo:game.photo}
    }
  },
  edit(key){
    if(key==='unit')persistUnit(opts.unit)
    settings.save()
    configure(key)
    if(key==='volume')sound.unlock()
    menu.update()
  },
  open(){
    if(!session&&history.state?.panel!==true)history.pushState({panel:true},'')
  },
  dismiss(){if(history.state?.panel)history.back()}
},analytics)
const {ui}=menu

// Unlock AudioContext on first Hangar interaction (including programmatic #rules/#type2 click)
// so AudioContext + reverb convolver synthesis never stalls #drill combat entry.
let hangarAudioUnlocked=false
function unlockHangarAudio(){
  if(hangarAudioUnlocked||!game)return
  hangarAudioUnlocked=true
  document.removeEventListener('pointerdown',unlockHangarAudio,true)
  document.removeEventListener('click',unlockHangarAudio,true)
  document.removeEventListener('keydown',unlockHangarAudio,true)
  sound.unlock()
}
document.addEventListener('pointerdown',unlockHangarAudio,{capture:true,passive:true})
document.addEventListener('click',unlockHangarAudio,{capture:true,passive:true})
document.addEventListener('keydown',unlockHangarAudio,{capture:true,passive:true})

const fpsCapHz=()=>opts.fpsCap==='60'?60:opts.fpsCap==='120'?120:(autoFitProfile?.targetHz||240)
const fpsMinFrameMs=()=>{
  const cap=fpsCapHz()
  // Never drop jittery 7.1-7.3ms ProMotion 120Hz VSync ticks; only pace when capped at 60Hz.
  return cap<=60?14.5:0
}
function disableGpuHudRuntime(){
  if(gpuHudDisabledByWatchdog)return
  gpuHudDisabledByWatchdog=true
  gpuHudActive=false
  if(game?.offscreenWorker)game.setGpuHudEnabled?.(false)
  if(activeGpuHud){
    const doomed=activeGpuHud
    try{doomed.setActive(false)}catch{}
    try{game?.optics?.setHudOverlay?.(null)}catch{}
    try{game?.optics?.setGlassRegions?.([])}catch{}
    try{doomed.dispose?.()}catch{}
    activeGpuHud=null
    instruments=hud(hudCanvas,mapZoom)
    instruments.resize()
  }
  setHudCanvasHidden(false)
}
let ios120GraceSec=0,ios120BadSec=0,ios120GoodSec=0,tier1RecoverSec=0,tier1LockedQuality=false
let pendingEngineFallbackReload=false
let nativeHighHzConfirmed=(measuredHz||0)>=90
const freezeWatchdog=createFreezeWatchdog({
  graceMs:3500,
  onFirstFreeze({frameMs}){
    if(autoFitProfile?.ios120==='adaptive'&&frameMs>=250){
      controls.iosPromotion?.suspend?.('first-freeze')
    }
  },
  onTier1Mitigate({reason,freezes120=0,p95Ms=0}){
    runtimeFallbackReason=reason
    tier1RecoverSec=0
    controls.iosPromotion?.suspend?.(reason)
    // Do NOT permanently lock quality to '1' or tear down GPU HUD on a single transient
    // streaming/OS spike when rolling p95 <= 14ms and freezes120 < 2.
    if(!shouldApplyTier1Downgrade({freezes120,p95Ms})){
      if(autoFitProfile){
        autoFitProfile={...autoFitProfile,fallbackReason:reason}
        game?.setAutoFit?.(autoFitProfile)
      }
      return
    }
    disableGpuHudRuntime()
    if(game&&opts.quality==='auto'){
      tier1LockedQuality=true
      profiler.noteEvent?.(5,1)
      game.quality('1')
    }
    // Never permanently clamp unlocked 120Hz displays (native Safari 120Hz / ProMotion)
    // down to 60 FPS on a transient asset/toolbar/screenshot spike; let DRS scale pixels smoothly.
    const keepHighHz=opts.fpsCap!=='60'&&(nativeHighHzConfirmed||(measuredHz||0)>=90||(autoFitProfile?.targetHz||0)>=120||opts.fpsCap==='120')
    const mitigatedHz=keepHighHz?Math.max(120,measuredHz||autoFitProfile?.targetHz||120):60
    game?.setMaxTargetHz?.(mitigatedHz)
    if(autoFitProfile){
      autoFitProfile={...autoFitProfile,fallbackReason:reason,useGpuHud:false,ios120:keepHighHz?autoFitProfile.ios120:false,targetHz:mitigatedHz}
      game?.setAutoFit?.(autoFitProfile)
    }
  },
  onTier2Fallback({reason}){
    runtimeFallbackReason=reason
    const rev=readBuildRevision()
    const ua=globalThis.navigator?.userAgent||''
    const shouldReload=canFallbackReload(globalThis.sessionStorage,rev,ua,1)
    writeSavedFallback(globalThis.sessionStorage,{
      engine:'webgl2',
      reason,
      rev,
      ua,
      reloads:shouldReload?1:0
    })
    telemetry.flush('freeze-alert')
    const inActiveMatch=Boolean(session?.entered&&!session?.finished)
    if(inActiveMatch){
      disableGpuHudRuntime()
      game?.quality?.('0')
      game?.setMaxTargetHz?.(60)
      pendingEngineFallbackReload=shouldReload
      toast(t('Graphics lowered for stability — compatibility mode applies in Hangar','已自動降低畫質保持流暢，返回機庫後套用相容模式'),4200)
      return
    }
    if(shouldReload){
      setTimeout(()=>location.reload(),120)
    }
  },
  onTelemetryEvent(kind){
    telemetry.flush(kind)
  }
})
function configure(key){
  if(key==='diagnostics')session?.link?.diagnostics(opts.diagnostics&&!document.hidden)
  if(!key||key==='quality'){
    tier1LockedQuality=false
    game?.quality(opts.quality)
  }
  if(!key||key==='fpsCap')game?.setMaxTargetHz?.(fpsCapHz())
  if(!key||key==='volume')sound.setVolume(opts.muted?0:opts.volume)
  controls.sensitivity=opts.sensitivity
  controls.autoLock=opts.autoLock!==false
  preview.players[0].role=opts.role
  preview.players[0].unit=opts.unit??0
}
function transmit(cur,input,eventAt){
  const seq=cur.link.send(input,eventAt)
  if(seq&&!cur.paused)cur.shots.sent(seq,input)
}
function disconnect(){
  debugPassiveShield=null
  setReconnectUi(null)
  session?.reconnector?.cancel()
  session?.shots?.close()
  session?.abort.abort()
  session?.pendingLink?.close()
  session?.link?.close()
  if(session){
    cancelLocalEmote(session,false)
    session.pendingLink=null
    session.link=null
    session.reconnecting=false
  }
  mapPointers.clear()
  mapZoom.closeMap()
  hudCanvas.classList.remove('map-open','map-dragging','map-hover-btn')
  roomChat.close({clearInput:true})
  roomChat.clear()
  roomChat.setVisible(false)
  commWheel.close()
  commWheel.setVisible(false)
  controls.deactivate()
  displayScores=false
  scoreInteractive=false
  standings?.setInteractive(false)
  standings?.hide()
  finalTable?.hide()
  instruments.clear()
  el('hud').hidden=true
  lastScopedInvite=false
  inviteHud.hide()
  syncSwapUnitBar()
  if(game)sound.update(null,[],null,.04,game.clock+1,game.camera,null)
}
let replayHud=null
function initReplayHud(createReplayHud){
  if(replayHud)return replayHud
  replayHud=createReplayHud(el('replayHud'),{
  t,
  toast,
  onLeave:leave,
  onTogglePlay(){session?.replay?.togglePlay()},
  onSeek(val,relative=false){
    const rp=session?.replay
    if(!rp)return
    const target=relative?rp.cursor+val:val
    const backwards=target<rp.cursor-0.05
    rp.seek(target)
    if(backwards)game?.reset()
    last=0
  },
  onSetSpeed(sp){session?.replay?.setSpeed(sp)},
  onHighlight(dir){
    if(!session?.replay)return
    session.replay.nextHighlight(dir)
    game?.reset()
    last=0
  },
  onSelectPilot(id){
    const rp=session?.replay
    if(!rp)return
    rp.selectPilot(id)
    if(session.replayCam?.mode==='free'){
      const snap=rp.sample(0)
      session.replayCam.snapToPilot(snap.me)
    }
  },
  onSetCamera(mode){
    if(!session?.replay||!session?.replayCam)return
    const snap=session.replay.sample(0)
    session.replayCam.setMode(mode,snap.me)
    if(mode==='first'&&!game.cockpit)game.toggle()
    if(mode==='follow'&&game.cockpit)game.toggle()
  },
  onToggleSmooth(){
    const on=session?.replayCam?.toggleSmooth()
    toast(on?t('Smooth glide ON','平滑運鏡 開啟'):t('Smooth glide OFF','平滑運鏡 關閉'))
  },
  onSetFov(fov){session?.replayCam?.setFov(fov)},
  onSetWeather(w){
    if(!session)return
    session.replayWeather=w
  },
  onToggleClean(){
    if(!session||session.mode!=='replay')return
    session.replayClean=!session.replayClean
    diagnostics.clean=session.replayClean
    replayHud?.setClean(session.replayClean)
    toast(session.replayClean?t('Clean Feed ON · Press H to restore','純淨畫面 開啟 · 按 H 還原'):t('Controls restored','已顯示控制列'),1600)
  },
  onDownload(){
    if(!session?.replayRawBytes)return
    const blob=new Blob([session.replayRawBytes],{type:'application/octet-stream'})
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob)
    a.download=`${session.replayCode||'sd-gundam-replay'}.sgrep`
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  },
  async onExportMp4(btn){
    if(!view)return
    try{
      const {exportKillCamMp4}=await loadKillCamMod()
      const blob=await exportKillCamMp4({
        canvas:view,
        durationSec:Math.min(8,session?.replay?.durationSec||4),
        fps:60,
        button:btn
      })
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download=`${session?.replayCode||'sd-gundam-killcam'}.${blob.type.includes('mp4')?'mp4':'webm'}`
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),1500)
      toast(t('Clip exported!','片段已匯出！'))
    }catch{
      toast(t('MP4 export unavailable in this browser','此瀏覽器暫時唔支援匯出 MP4'))
    }
  }
})
  return replayHud
}

function saveClip(){
  if(!session?.link?.requestClip){
    toast(t('Replay clip saving is only available in online rooms','只限線上房間儲存重播片段'))
    return false
  }
  const ok=session.link.requestClip()
  if(!ok)toast(t('Unable to save clip right now','暫時未能儲存片段'))
  return ok
}

function handleReplayNotice(info){
  if(!info)return
  if(!info.ok){
    if(info.error==='cooldown')toast(t('Please wait 30s before saving another clip','請等 30 秒後再儲存下一段片段'))
    else if(info.error==='too_short')toast(t('Play a few more seconds before saving a clip','玩多幾秒先可以儲存重播片段'))
    else toast(t('Replay unavailable right now','暫時未能儲存重播'))
    return
  }
  saveRecentReplay(info)
  if(session){
    session.lastReplay=info
    if(!session.finished){
      toast(t(`Replay saved! Share Code: ${info.code}`,`已儲存重播！分享碼：${info.code}`),4800)
      roomChat.pushRoomEvent({event:'notice',text:t(`Replay saved · Code: ${info.code} (copy link from Hangar → Replays)`,`重播已儲存 · 代碼：${info.code}（可喺機庫 → 重播中心觀看及複製連結）`)})
    }
  }
}

async function openReplay(rawCode,{startAt=0,clean=false}={}){
  if(!game)return
  const code=normalizeReplayCode(rawCode)
  if(!isValidReplayCode(code)){
    toast(t('Invalid 6-character replay code','無效嘅 6 位重播代碼'))
    return
  }
  toast(t(`Loading replay ${code}…`,`載入重播 ${code} 中…`))
  try{
    const dataUrl=`/api/replays/${encodeURIComponent(code)}/data`
    let res=await fetch(dataUrl,{cache:'no-store'})
    if(res.status===404){
      await new Promise(resolve=>setTimeout(resolve,900))
      res=await fetch(dataUrl,{cache:'no-store'})
    }
    if(!res.ok){
      toast(res.status===404?t('Replay not found or expired','搵唔到該重播或已過期'):t('Failed to load replay','載入重播失敗'))
      return
    }
    const raw=new Uint8Array(await res.arrayBuffer())
    await openReplayBytes(raw,`${code}.sgrep`,{code,startAt,clean})
  }catch{
    toast(t('Failed to load replay','載入重播失敗'))
  }
}

async function openKillCam(encodedPayload){
  if(!game||!encodedPayload)return
  toast(t('Loading 3D Kill-Cam…','載入 3D 精彩重播中…'))
  try{
    const {decodeKillCamPayload}=await loadKillCamMod()
    const decoded=await decodeKillCamPayload(encodedPayload)
    disconnect()
    game.reset()
    ui.clear()
    el('results').hidden=true
    el('hangar').hidden=true
    el('shade').className='in-game'
    setHudCanvasHidden(gpuHudActive&&!mapZoom.open)
    const [{createReplayPlayer},{createReplayCamera},{createReplayHud}]=await Promise.all([
      import('./replay-player.mjs'),
      import('./replay-camera.mjs'),
      import('./replay-hud.mjs')
    ])
    const hudApi=initReplayHud(createReplayHud)
    const replay=createReplayPlayer(decoded,{startAt:0})
    const replayCam=createReplayCamera()
    const firstSnap=replay.sample(0)
    replayCam.setMode('free',firstSnap.me)
    session={
      mode:'replay',room:'KILLCAM',id:firstSnap.focusId,
      abort:new AbortController(),events:[],state:firstSnap.state,
      replay,replayCam,replayCode:'KILLCAM',replayRawBytes:null,
      replayClean:false,replayWeather:'auto',
      paused:false,finished:false,entered:true
    }
    hudApi.show({replayCode:'KILLCAM',modeLabel:'8S KILL-CAM',weather:'auto',clean:false})
    diagnostics.clean=false
    sound.unlock()
    configure('volume')
    last=0
  }catch(err){
    console.warn('Kill-Cam decode error',err)
    toast(t('Invalid Kill-Cam link','無效嘅精彩重播連結'))
  }
}

async function openReplayBytes(rawBytes,name='local.sgrep',{code='',startAt=0,clean=false}={}){
  if(!game)return
  let decoded
  try{
    const inflated=await maybeGunzip(rawBytes)
    decoded=decodeReplayContainer(inflated)
  }catch(err){
    console.warn('Replay decode error',err)
    toast(t('Invalid or corrupted replay file','無效或已損壞嘅重播檔案'))
    return
  }
  disconnect()
  game.reset()
  ui.clear()
  el('results').hidden=true
  el('hangar').hidden=true
  el('shade').className='in-game'
  setHudCanvasHidden(gpuHudActive&&!mapZoom.open)
  const [{createReplayPlayer},{createReplayCamera},{createReplayHud}]=await Promise.all([
    import('./replay-player.mjs'),
    import('./replay-camera.mjs'),
    import('./replay-hud.mjs')
  ])
  const hudApi=initReplayHud(createReplayHud)
  const replayCode=code||decoded.meta?.code||''
  const replay=createReplayPlayer(decoded,{startAt})
  const replayCam=createReplayCamera()
  const firstSnap=replay.sample(0)
  if(firstSnap.state.shared)game.prepareFlight()
  session={
    mode:'replay',room:replayCode||'replay',id:firstSnap.focusId,
    abort:new AbortController(),events:[],state:firstSnap.state,
    replay,replayCam,replayCode,replayRawBytes:rawBytes,
    replayClean:Boolean(clean),replayWeather:'auto',
    paused:false,finished:false,entered:true
  }
  if(replayCode)saveRecentReplay({code:replayCode,mode:decoded.meta?.mode,roomLabel:decoded.meta?.roomLabel,durationSec:replay.durationSec,peakHumans:decoded.meta?.peakHumans,totalKills:decoded.meta?.totalKills})
  const modeLabel=(decoded.meta?.roomLabel||decoded.meta?.mode||'REPLAY').toUpperCase()
  hudApi.show({replayCode,modeLabel,weather:'auto',clean:Boolean(clean)})
  diagnostics.clean=Boolean(clean)
  sound.unlock()
  configure('volume')
  last=0
  if(replayCode){
    try{
      const nextUrl=new URL(location.href)
      nextUrl.searchParams.set('replay',replayCode)
      history.replaceState({replay:replayCode},'',nextUrl)
    }catch{}
  }
  toast(t(clean?'Clean Feed active · Press H for controls':'Replay ready · F Free-Cam · H Clean Feed',clean?'純淨畫面已開啟 · 按 H 顯示控制列':'重播已就緒 · F 自由鏡頭 · H 純淨畫面'),3200)
}

function replayStep(dt){
  const cur=session
  if(!cur||!cur.replay||!cur.replayCam)return
  const snap=cur.replay.sample(dt)
  cur.state=snap.state
  cur.id=snap.focusId
  const camOverride=cur.replayCam.step(dt,snap.me)
  const effectiveOpts=cur.replayWeather&&cur.replayWeather!=='auto'
    ?{...opts,weather:cur.replayWeather}
    :opts
  Object.assign(diagnostics,{
    loss:null,bank:0,weapon:snap.me.weapon??2,cover:0,passiveShield:0,
    cockpit:game.cockpit&&!camOverride?.freeCam,cockpitConsole:false,scope:null,
    reduced:opts.reduced,online:false,room:null,photo:game.photo,scoresOpen:false,
    worldCap:snap.state.players.length,quality:game.q,markers:false,hints:false,diagnostics:false,
    clean:Boolean(cur.replayClean),replay:true,freeCam:Boolean(camOverride?.freeCam)
  })
  if(gpuHudActive&&game.offscreenWorker)game.setHudMeta?.(serializeHudMeta(diagnostics))
  if(activeGpuHud){
    activeGpuHud.setActive(true)
    mainHudFrameCtx={state:snap.state,me:snap.me,events:snap.events,dt:snap.simDt,diag:diagnostics}
  }
  const weather=game.draw(snap.state,snap.me,snap.events,snap.input,snap.simDt,false,effectiveOpts,null,0,dt*1000,camOverride)
  if(!game.offscreenWorker)renderDrawSeq++
  mainHudFrameCtx=null
  sound.update(snap.state,snap.events,snap.me,snap.simDt,game.clock,game.camera,weather,game.cockpit&&!camOverride?.freeCam)
  if(gpuHudActive&&game.offscreenWorker){
    setHudCanvasHidden(!mapZoom.open)
  }else if(activeGpuHud){
    setHudCanvasHidden(!mapZoom.open)
  }else{
    instruments.draw(snap.state,snap.me,game.camera,snap.events,snap.simDt,game.clock,lang(),weather,game.track,diagnostics)
  }
  replayHud?.update(snap,{mode:cur.replayCam.mode,smooth:cur.replayCam.smooth,fov:cur.replayCam.fov})
}

function leave(){
  if(session?.mode==='replay'){
    session.replayCam?.clearKeys()
    replayHud?.hide()
    if(document.pointerLockElement===view)document.exitPointerLock?.()
    try{
      const nextUrl=new URL(location.href)
      nextUrl.searchParams.delete('replay')
      nextUrl.searchParams.delete('clean')
      nextUrl.searchParams.delete('t')
      history.replaceState(null,'',nextUrl)
    }catch{}
  }
  telemetry.flush('session-end')
  emitSessionSummary(session,'leave',true)
  profiler.endSession(true,'leave')
  disconnect()
  session=null
  last=0
  ui.clear()
  game?.reset()
  el('hangar').hidden=false
  el('shade').className=''
  el('results').hidden=true
  if(pendingEngineFallbackReload){
    pendingEngineFallbackReload=false
    setTimeout(()=>location.reload(),80)
  }
  if(history.state?.playing||history.state?.panel)history.back()
  el('quick').focus({preventScroll:true})
}
function pause(chart=false){
  if(session?.mode==='replay')return
  if(!active()||ui.page)return
  profiler.resetGap()
  mapPointers.clear()
  mapZoom.closeMap()
  hudCanvas.classList.remove('map-open','map-dragging','map-hover-btn')
  roomChat.close({clearInput:true})
  roomChat.setVisible(false)
  commWheel.close()
  commWheel.setVisible(false)
  displayScores=false
  scoreInteractive=false
  standings?.setInteractive(false)
  standings?.hide()
  session.paused=true
  cancelLocalEmote(session,false)
  session.shots?.suspend()
  if(session.link)sound.cancelShots()
  session.pausedWeapon=controls.weapon
  session.link?.send({yaw:pilot().yaw,pitch:pilot().pitch,weapon:controls.weapon,stow:pilot().stow})
  controls.deactivate()
  lastScopedInvite=false
  inviteHud.hide()
  if(chart===true&&session.state.flight&&session.state.airspace)ui.chart()
  else{
    ui.pause()
    mountPauseSwapSelector()
  }
  syncSwapUnitBar()
  sound.setVolume(opts.muted?0:opts.volume*.24)
}
function resume(){
  if(!active())return
  ui.clear()
  session.paused=false
  profiler.resetGap()
  game?.resetGap?.()
  freezeWatchdog.notifyResume()
  if(!history.state?.playing)history.pushState({playing:true},'')
  const p=pilot()
  controls.activate(p.yaw,p.pitch,session.pausedWeapon??p.weapon,!!session.state.flight,p.stow,!!session.state.pvp,!!session.link)
  controls.redeploy(!p.hp)
  delete session.pausedWeapon
  configure('volume')
  sound.unlock()
  const curLang=uiLang()
  roomChat.setLang(lang())
  roomChat.setOnline(!!session.link)
  syncChatRoomStatus(session.state)
  roomChat.setVisible(!diagnostics.clean)
  commWheel.setLang(curLang)
  commWheel.setVisible(!diagnostics.clean)
  session.link?.sendShield?.(controls.passiveShield)
  syncMapOverlay()
  last=0
}
const photoCruise=createPhotoCruiseController()
function doFastTravel(spawnId){
  if(!session||session.link||!session.state)return false
  const me=pilot()
  if(!me)return false
  session.state.airspace={...freeAirspace(),...metroLimits}
  const res=applyFastTravel(me,spawnId)
  if(!res.ok)return false
  controls.align?.(me.yaw,me.pitch)
  game?.ensureWorldV2?.()
  toast(res.spawn.label[lang()]||res.spawn.label.en)
  return {ok:true,x:me.x,y:me.y,z:me.z,yaw:me.yaw,pitch:me.pitch,spawn:spawnId}
}
function renderPhotoBar(){
  const bar=el('photoBar')
  if(!bar)return
  bar.textContent=''
  for(const sp of FAST_TRAVEL_SPAWNS){
    const btn=document.createElement('button')
    btn.type='button'
    btn.textContent=sp.label[lang()]||sp.label.en
    btn.addEventListener('click',()=>doFastTravel(sp.id))
    bar.appendChild(btn)
  }
  const weatherPresets=[
    ['sun',t('Day','日間')],
    ['sunset',t('Sunset','黃昏')],
    ['night',t('Night','夜景')],
    ['storm',t('Typhoon','颱風雨')]
  ]
  for(const [wMode,wLabel] of weatherPresets){
    const wb=document.createElement('button')
    wb.type='button'
    wb.textContent=wLabel
    if(opts.weather===wMode)wb.style.borderColor='#6deaff'
    wb.addEventListener('click',()=>{
      opts.weather=wMode
      renderPhotoBar()
    })
    bar.appendChild(wb)
  }
  const fullBtn=document.createElement('button')
  fullBtn.type='button'
  fullBtn.textContent=fullPhotoModeActive?t('Full 2026 HK Photo: ON','2026 實景全港：開'):t('Full 2026 HK Photo','2026 實景全港')
  if(fullPhotoModeActive)fullBtn.style.borderColor='#6deaff'
  fullBtn.addEventListener('click',()=>{
    fullPhotoModeActive=Boolean(game?.setFullPhotoMode?.(!fullPhotoModeActive)??!fullPhotoModeActive)
    renderPhotoBar()
    toast(fullPhotoModeActive?t('Full 2026 HK 3D-PHOTO ON','2026 實景全港 3D-PHOTO 開啟'):t('Destructible CBD Hybrid Mode','可破壞中環混合模式'))
  })
  bar.appendChild(fullBtn)
  const snap=document.createElement('button')
  snap.type='button'
  snap.textContent=t('Snapshot PNG','截圖 PNG')
  snap.addEventListener('click',()=>{
    const url=photoCruise.capturePngDataUrl(view)
    if(!url)return
    const a=document.createElement('a')
    a.href=url
    a.download='sd-gundam-hk-photo.png'
    a.click()
  })
  bar.appendChild(snap)
  const close=document.createElement('button')
  close.type='button'
  close.textContent=t('Exit (P)','退出 (P)')
  close.addEventListener('click',()=>togglePhotoCruise())
  bar.appendChild(close)
  const credit=document.createElement('span')
  credit.style.cssText='font-size:10px;opacity:.72;align-self:center;padding:0 4px'
  credit.textContent='© HKSAR LandsD 3D-PHOTO 2026'
  bar.appendChild(credit)
}
function togglePhotoCruise(){
  const st=photoCruise.toggle()
  const bar=el('photoBar')
  diagnostics.clean=st.hudHidden
  if(bar){
    bar.hidden=!st.active
    if(st.active)renderPhotoBar()
  }
  toast(st.active?t('Photo Cruise ON (P)','拍照漫遊 開啟 (P)'):t('Photo Cruise OFF','拍照漫遊 關閉'))
}
function toggleHud(){
  if(session?.mode==='replay'){
    session.replayClean=!session.replayClean
    diagnostics.clean=session.replayClean
    replayHud?.setClean(session.replayClean)
    return
  }
  if(active()&&session.state.flight){
    diagnostics.clean=!diagnostics.clean
    roomChat.setVisible(!diagnostics.clean)
    commWheel.setVisible(!diagnostics.clean)
    syncInviteHud()
  }
}

let simDestructiblesPrewarmed=false
function prewarmSimDestructibles(){
  if(simDestructiblesPrewarmed)return
  simDestructiblesPrewarmed=true
  prewarmShoreStems()
  prewarmRoadCraters()
  prewarmStaticProps()
  prewarmDynamicDestructibles({includeFlight:true})
  if(!globalThis.matchMedia?.('(pointer: coarse)')?.matches)prewarmCombatAudioPatches()
}
function enter(){
  const p=pilot()
  prewarmSimDestructibles()
  if(session.mode==='flight'||session.state.shared||session.state.arenaId==='kaitak')game.prepareFlight()
  if(session.mode==='flight'){
    session.state.airspace={...freeAirspace(),...metroLimits}
    Object.assign(p,{x:185,y:18,z:24,yaw:-1.34,pitch:-.03})
  }else if(session.state.arenaId==='kaitak'){
    const kt=resolveClashArena('kaitak')
    session.state.airspace={...freeAirspace(),...kt.bounds}
    game?.ensureWorldV2?.()
    const players=session.state.players||[]
    for(let i=0;i<players.length;i++){
      const pl=players[i]
      if(!pl||pl.vacant)continue
      const sp=pl.team===0?kt.blueSpawn:kt.redSpawn
      const spread=(i%5-2)*12
      Object.assign(pl,{x:sp.x+spread,y:sp.y,z:sp.z+spread*0.5,yaw:sp.yaw,pitch:-0.05})
    }
  }
  if(session.mode==='circuit')game.track.start(p)
  session.entered=true
  session.entering=true
  ios120GraceSec=0;ios120BadSec=0;ios120GoodSec=0
  session.peakPlayers=Math.max(session.peakPlayers||1,activePilotCount(session.state))
  el('hud').hidden=false
  standings?.dispose()
  standings=createLazyScoreboard(el('board'),uiLang(),{
    onInvite:()=>inviteHud.copy('roster'),
    onClose:()=>closeScoreboard(true),
    onMention:handleScoreboardMention,
    onLocate:handleScoreboardLocate,
    onWave:handleScoreboardWave
  })
  roomChat.clear()
  roomChat.setLang(lang())
  roomChat.setOnline(!!session.link)
  const roomStatus=syncChatRoomStatus(session.state)
  if(roomStatus?.label){
    roomChat.pushRoomEvent({event:'welcome',local:!roomStatus.online,roomLabel:roomStatus.label,occupied:roomStatus.occupied,hardCap:roomStatus.hardCap})
  }
  if(!globalThis.matchMedia?.('(pointer: coarse)')?.matches){
    roomChat.pushSystem(t('Enter: Room chat · Hold C: Comm wheel · M: Radar map','Enter 房間對話 · 長按 C 動作指令輪 · M 戰術雷達地圖'))
  }
  commWheel.setLang(uiLang())
  el('shade').className='in-game'
  el('hangar').hidden=true
  profiler.startSession(modeCodeOf(session),game?.q??2)
  session.perfTracker=createSessionPerfTracker(profiler)
  game?.resetGap?.()
  freezeWatchdog.enterCombat()
  resume()
  if(session.link&&session.guest&&(session.room==='flight'||session.room==='pvp')){
    const who=session.accountName||p.name||'Guest'
    toast(session.room==='pvp'
      ?t('Flying PvP as '+who+' · Sign in anytime to customize callsign or host rooms',
        '正以 '+who+' 加入維港百人混戰 PvP · 隨時可登入自訂代號或開朋友房')
      :t('Peaceful sightseeing as '+who+' (No PvP) · Sign in anytime for custom callsign',
        '正以 '+who+' 進入純和平遊覽飛行 · 隨時可登入自訂代號或開朋友房'))
  }
}

async function launch(mode,room,account,target){
  if(!game)return
  if(mode==='online'&&!account)return menu.join(room,target)
  disconnect()
  game.reset()
  if(!history.state?.playing){
    if(history.state?.panel)history.replaceState({playing:true},'')
    else history.pushState({playing:true},'')
  }
  el('results').hidden=true
  diagnostics.clean=false
  sound.unlock()
  const current=session={mode,room,target:target||null,id:0,guest:Boolean(account?.guest),accountName:account?.name||'',abort:new AbortController(),events:[],frames:smoother(),debrief:debrief(),pan:deathTimer(),
    notifiedOvertime:false,activeSec:0,actions:0,shotsFired:0,hits:0,kills:0,peakPlayers:1,milestoneSent:false,summarySent:false,entered:false,crashed:false,lastYaw:null,lastPitch:null,
    reconnectCount:0,reconnecting:false,pendingLink:null,reconnector:null}
  if(mode!=='online'){
    current.state=createMatch(mode==='relay'||mode==='clash'?mode:mode==='practice'?undefined:'flight')
    if(mode==='clash'&&opts.clashArena==='kaitak')current.state.arenaId='kaitak'
    join(current.state,0,opts.role,opts.name,opts.unit??0)
    if(!current.state.flight)assignBotUnits(current.state)
    controls.setUnit?.(opts.unit??0)
    enter()
    return
  }
  ui.connecting(room)
  let activeRegion=target?.region||cachedRegionProbe()?.best||''
  let activeSlot=Number.isInteger(target?.slotIndex)?target.slotIndex:null

  function fatalLost(reason){
    if(session!==current||current.abort.signal.aborted)return
    setReconnectUi(null)
    if(current.entered)emitSessionSummary(current,'disconnect',true,reason)
    else{
      analytics.track('room_join_failed',{
        mode:analyticsMode(roomMode(room)),
        private_room:!isPublicRoom(room),
        guest:Boolean(current.guest),
        reason:sanitizeReason(reason)
      })
      analytics.flush()
    }
    disconnect()
    current.state=null
    game?.reset()
    el('hangar').hidden=false
    el('shade').className=''
    ui.disconnected(reason,room)
    menu.recheck()
  }

  function openOnlineSocket({isReconnect=false,dropSlot=false,attempt=0,initialReason='',signal=current.abort.signal}={}){
    let socketApi=null
    let settled=false
    let resolveFirst,rejectFirst
    const firstFrame=new Promise((resolve,reject)=>{resolveFirst=resolve;rejectFirst=reject})
    const useSlot=dropSlot?null:activeSlot
    const onSocketClose=reason=>{
      if(session!==current||current.abort.signal.aborted||current.finished)return
      if(!settled){
        settled=true
        if(current.pendingLink===socketApi)current.pendingLink=null
        rejectFirst(Error(reason||'Connection lost'))
        return
      }
      if(current.link!==socketApi)return
      current.link=null
      current.shots?.suspend()
      sound.cancelShots()
      if(current.entered&&isRecoverableDisconnect(reason)){
        current.reconnecting=true
        current.reconnector.start(reason)
      }else{
        fatalLost(reason)
      }
    }
    const onAttemptAbort=()=>{
      if(!settled){
        settled=true
        socketApi?.close()
        if(current.pendingLink===socketApi)current.pendingLink=null
        rejectFirst(Error('Connection cancelled'))
      }
    }
    if(signal!==current.abort.signal)signal.addEventListener('abort',onAttemptAbort,{once:true})
    connect({
      room,role:opts.role,unit:opts.unit??0,binding:account.binding,region:activeRegion||undefined,slot:useSlot,reconnect:isReconnect,signal:current.abort.signal,
      onClose:onSocketClose,
      onNotice(msg){
        if(current!==session||!msg)return
        const clean=String(msg).slice(0,160)
        toast(clean)
        if(current.entered)roomChat.pushRoomEvent({event:'notice',text:clean})
      },
      onReplay(info){
        if(current!==session)return
        handleReplayNotice(info)
      },
      onChat(msg){
        if(current!==session||current.abort.signal.aborted)return
        if(socketApi&&current.link&&current.link!==socketApi)return
        roomChat.pushMessage({...msg,teamTone:msg.kind==='system'&&!(msg.pilotId>=0)?'neutral':chatTeamTone(msg.pilotId,msg.team)})
        if(msg.kind==='system'&&Number.isInteger(msg.occupied)&&current.entered){
          syncChatRoomStatus(current.state)
        }
      },
      onEmote(msg){
        if(current!==session||current.abort.signal.aborted)return
        if(socketApi&&current.link&&current.link!==socketApi)return
        roomChat.pushEmote({...msg,teamTone:chatTeamTone(msg.pilotId,msg.team)})
        if(msg.pilotId!==current.id){
          const p=current.state?.players?.[msg.pilotId]
          if(p&&!p.vacant&&!p.distant){
            current.events.push({type:'ping',id:msg.pilotId,target:-1,x:p.x,y:p.y+2,z:p.z})
          }
        }
      },
      onReady(api){
        if(current!==session||current.abort.signal.aborted||signal.aborted){api.close();return}
        socketApi=api
        const info=api.worldInfo?.()
        if(info?.region)activeRegion=info.region
        if(Number.isInteger(info?.slot)&&info.slot>=1&&info.slot<=8)activeSlot=info.slot-1
        if(isReconnect){
          current.pendingLink=api
        }else{
          current.id=api.id
          current.shots=shotResponse(api.id)
          current.link=api
          api.diagnostics(opts.diagnostics&&!document.hidden)
        }
      },
      onFrame(frame,ack){
        if(current!==session||current.abort.signal.aborted||signal.aborted)return
        if(frame.shared)frame.airspace=current.airspace??=freeAirspace()
        if(!settled){
          settled=true
          if(isReconnect){
            if(!socketApi)return
            current.id=socketApi.id
            current.link=socketApi
            current.pendingLink=null
            current.reconnecting=false
            current.shots?.close()
            current.shots=shotResponse(socketApi.id)
            current.frames=smoother()
            current.events.length=0
            current.reconnectCount=(current.reconnectCount||0)+1
            socketApi.diagnostics(opts.diagnostics&&!document.hidden)
            socketApi.sendShield?.(controls.passiveShield)
            current.debrief.observe(frame,current.id)
            current.shots?.receive(frame,ack)
            current.frames.push(frame)
            current.state=frame
            syncChatRoomStatus(frame)
            setReconnectUi(null)
            toast(t('Reconnected','已重新連線'))
            roomChat.pushSystem(t('Connection restored','連線已恢復'))
            analytics.track('room_reconnected',{
              mode:sessionModeName(current),
              private_room:!isPublicRoom(room),
              guest:Boolean(current.guest),
              reason:sanitizeReason(initialReason),
              attempt
            })
            analytics.flush()
            resolveFirst(true)
            return
          }
          resolveFirst(true)
        }
        if(socketApi&&current.link!==socketApi)return
        current.debrief.observe(frame,current.id)
        current.shots?.receive(frame,ack)
        current.frames.push(frame)
        if(!document.hidden){
          current.events.push(...frame.events)
          if(current.events.length>160)current.events.splice(0,current.events.length-160)
        }
        if(!current.state){
          current.state=frame
          analytics.track('room_joined',{
            mode:frame.shared?(frame.pvp?'pvp':'flight'):(frame.clash?'clash':frame.relay?'relay':'deck'),
            private_room:!isPublicRoom(room),
            guest:Boolean(current.guest),
            region:activeRegion||'auto'
          })
          analytics.flush()
          enter()
        }else{
          syncChatRoomStatus(frame)
          if(!frame.shared&&frame.overtime&&!current.notifiedOvertime&&current.entered){
            current.notifiedOvertime=true
            roomChat.pushRoomEvent({event:'overtime'})
          }
        }
      }
    }).catch(err=>{
      if(!settled){
        settled=true
        rejectFirst(err)
      }
    })
    return firstFrame.finally(()=>{
      if(signal!==current.abort.signal)signal.removeEventListener('abort',onAttemptAbort)
    })
  }

  current.reconnector=createReconnectController({
    signal:current.abort.signal,
    attemptConnect:({attempt,dropSlot,initialReason,signal})=>
      openOnlineSocket({isReconnect:true,dropSlot,attempt,initialReason,signal}),
    onState:state=>{
      if(session!==current||current.abort.signal.aborted)return
      current.reconnecting=!!state.active
      setReconnectUi(state)
    },
    onGiveUp:reason=>fatalLost(reason)
  })

  try{
    if(!activeRegion&&isFlight(room)&&isPublicRoom(room)){
      activeRegion=(await Promise.race([
        probeRegions().catch(()=>null),
        new Promise(resolve=>setTimeout(()=>resolve(null),350))
      ]))?.best||''
    }
    if(current!==session||current.abort.signal.aborted)return
    await openOnlineSocket({isReconnect:false})
  }catch(error){fatalLost(error?.message||'Connection failed')}
}

let resultInviteTimer=null
function result(state,me){
  const shareCtx={room:session.room,followCode:session.followCode,mode:session.mode}
  telemetry.flush('session-end')
  emitSessionSummary(session,'finish',true)
  profiler.endSession(true,'finish')
  session.finished=true
  disconnect()
  ui.clear()
  el('verdict').textContent=state.winner<0?t('Draw','和局'):state.winner===me.team?t('Victory','勝利'):t('Defeat','落敗')
  el('score').textContent=(state.rtt==null?t('AI practice','AI 練習'):modeName(state.clash?'clash':state.relay,t))+
    '　/　'+Math.floor(state.time/60)+':'+String(Math.floor(state.time%60)).padStart(2,'0')
  finalTable?.dispose()
  finalTable=createLazyScoreboard(el('tables'),uiLang())
  finalTable.show(state,me,true)
  const inviteBtn=el('resultInvite')
  const inviteLabel=el('resultInviteLabel')
  const shareBtn=el('resultShare')
  if(inviteBtn&&inviteLabel){
    clearTimeout(resultInviteTimer)
    inviteBtn.classList.remove('is-copied')
    inviteLabel.textContent=t('Challenge Friend','邀請朋友再戰')
    inviteBtn.setAttribute('aria-label',t('Challenge Friend','邀請朋友再戰'))
    const inviteTarget=shareCtx.mode==='online'
      ?{room:shareCtx.room,followCode:shareCtx.followCode}
      :{mode:'pvp'}
    const runInvite=async(useNativeShare,btn)=>{
      const res=await shareOrCopyInvite({
        ...inviteTarget,
        source:'post_match',
        useNativeShare,
        button:btn,
        onToast:toast,
        t,
        analytics
      })
      if(res?.ok){
        inviteBtn.classList.add('is-copied')
        inviteLabel.textContent=t('Copied!','已複製！')
        clearTimeout(resultInviteTimer)
        resultInviteTimer=setTimeout(()=>{
          inviteBtn.classList.remove('is-copied')
          inviteLabel.textContent=t('Challenge Friend','邀請朋友再戰')
        },2200)
      }
    }
    inviteBtn.onclick=()=>runInvite(false,inviteBtn)
    if(shareBtn){
      shareBtn.hidden=!canNativeShare()
      shareBtn.setAttribute('aria-label',t('Share invite link','分享邀請連結'))
      shareBtn.onclick=()=>runInvite(true,shareBtn)
    }
  }
  const rr=el('resultReplay')
  if(rr){
    rr.innerHTML=''
    const info=session?.lastReplay
    let hasContent=false
    if(info?.ok&&info.code){
      hasContent=true
      const label=document.createElement('span')
      label.style.cssText='font-size:12px;font-weight:750;opacity:.8'
      label.textContent=t('Replay Share Code','重播分享碼')
      const copyBtn=document.createElement('button')
      copyBtn.type='button';copyBtn.id='resultReplayCopy';copyBtn.className='rh-btn'
      copyBtn.innerHTML=`<span class="rh-code">${info.code}</span> 📋`
      copyBtn.onclick=e=>copyTextWithFallback(e.currentTarget,replayShareUrl(info.code),null,toast,t)
      const watchBtn=document.createElement('button')
      watchBtn.type='button';watchBtn.id='resultReplayWatch';watchBtn.className='rh-btn primary'
      watchBtn.textContent=t('Watch Replay','觀看重播')
      watchBtn.onclick=()=>openReplay(info.code)
      rr.append(label,copyBtn,watchBtn)
    }
    if(killCamRing&&killCamRing.frameCount>12){
      hasContent=true
      const kcBytes=killCamRing.exportBytes()
      const kcWrap=document.createElement('div')
      kcWrap.style.cssText='box-sizing:border-box;width:100%;max-width:100%;min-width:0;display:flex;flex-direction:column;gap:6px;margin-top:4px'
      const kcActions=document.createElement('div')
      kcActions.style.cssText='display:flex;flex-wrap:wrap;gap:6px;justify-content:center'
      const watchKcBtn=document.createElement('button')
      watchKcBtn.type='button';watchKcBtn.id='resultKillCamWatch';watchKcBtn.className='rh-btn'
      watchKcBtn.textContent=t('3D Kill-Cam','3D 精彩重播')
      const mp4Btn=document.createElement('button')
      mp4Btn.type='button';mp4Btn.id='resultKillCamMp4';mp4Btn.className='rh-btn'
      mp4Btn.textContent=t('Export .mp4','匯出 .mp4')
      mp4Btn.onclick=async()=>{
        try{
          const {exportKillCamMp4}=await loadKillCamMod()
          const blob=await exportKillCamMp4({canvas:view,durationSec:4,fps:60,button:mp4Btn})
          const a=document.createElement('a')
          a.href=URL.createObjectURL(blob)
          a.download=`sd-gundam-killcam.${blob.type.includes('mp4')?'mp4':'webm'}`
          a.click()
          setTimeout(()=>URL.revokeObjectURL(a.href),1500)
          toast(t('Clip exported!','片段已匯出！'))
        }catch{
          toast(t('MP4 export unavailable','此瀏覽器暫時唔支援匯出 MP4'))
        }
      }
      kcActions.append(watchKcBtn,mp4Btn)
      kcWrap.append(kcActions)
      rr.append(kcWrap)
      loadKillCamMod().then(({encodeKillCamUrl,createKillCamCopyRow})=>
        encodeKillCamUrl(kcBytes,location.origin).then(res=>{
          if(res.needsFallback&&info?.code){
            const row=createKillCamCopyRow(replayShareUrl(info.code),{label:t('Copy Replay Link','複製重播連結'),toast})
            kcWrap.append(row)
            watchKcBtn.onclick=()=>openReplay(info.code)
          }else{
            const row=createKillCamCopyRow(res.url,{label:t('Copy 8s Kill-Cam Link','複製 8 秒精彩連結'),toast})
            kcWrap.append(row)
            watchKcBtn.onclick=()=>openKillCam(res.payload)
          }
        })
      ).catch(()=>{})
    }
    rr.hidden=!hasContent
  }
  el('results').hidden=false
  el('again').focus({preventScroll:true})
}
el('again').onclick=()=>launch(session.mode,session.room)
el('back').onclick=leave
if(el('reconnectCancel'))el('reconnectCancel').onclick=leave

addEventListener('popstate',()=>{
  if(session){
    if(ui.page==='chart')ui.dismiss()
    else if(active()&&!ui.page)pause()
    else leave()
  }else ui.clear()
})
hudCanvas.addEventListener('wheel',e=>{
  if(!mapZoom.open||!active()||session.paused)return
  e.preventDefault()
  e.stopPropagation()
  const limits=mapLimitsForState(session.state,pilot())
  mapZoom.handleWheel(e.deltaY,e.clientX,e.clientY,mapZoom.lastLayout,limits)
},{passive:false})
hudCanvas.addEventListener('pointerdown',e=>{
  if(!mapZoom.open||!active()||session.paused)return
  if(e.pointerType==='mouse'&&e.button!==0)return
  e.preventDefault()
  e.stopPropagation()
  try{hudCanvas.setPointerCapture?.(e.pointerId)}catch{}
  mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
  const limits=mapLimitsForState(session.state,pilot())
  if(mapPointers.size===2){
    const [p1,p2]=[...mapPointers.values()]
    mapZoom.beginPinch(p1,p2,mapZoom.lastLayout?.viewport,limits)
  }else if(mapPointers.size===1){
    mapZoom.handlePointerDown(e.clientX,e.clientY,mapZoom.lastLayout)
  }
  hudCanvas.classList.toggle('map-dragging',mapZoom.dragging)
  hudCanvas.classList.toggle('map-hover-btn',!!mapZoom.hoverControl)
})
hudCanvas.addEventListener('pointermove',e=>{
  if(!mapZoom.open||!active()||session.paused)return
  const limits=mapLimitsForState(session.state,pilot())
  if(mapPointers.has(e.pointerId))mapPointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
  if(mapZoom.pinching&&mapPointers.size>=2){
    const [p1,p2]=[...mapPointers.values()]
    mapZoom.movePinch(p1,p2,mapZoom.lastLayout?.viewport,limits)
  }else{
    mapZoom.handlePointerMove(e.clientX,e.clientY,mapZoom.lastLayout,limits)
  }
  hudCanvas.classList.toggle('map-dragging',mapZoom.dragging)
  hudCanvas.classList.toggle('map-hover-btn',!!mapZoom.hoverControl)
})
function endMapPointer(e){
  if(!mapZoom.open){mapPointers.clear();return}
  const had=mapPointers.delete(e.pointerId)
  if(mapZoom.pinching){
    if(mapPointers.size<2)mapZoom.endPinch()
    hudCanvas.classList.toggle('map-dragging',mapZoom.dragging)
    return
  }
  if(!had)return
  const me=pilot()
  const limits=mapLimitsForState(session.state,me)
  const res=mapZoom.handlePointerUp(e.clientX,e.clientY,mapZoom.lastLayout,me,limits)
  if(res.action==='mapClick'&&session.state.flight&&session.state.airspace){
    const vp=instruments.getFullMapViewport?.()
    const picked=hitTestStop(e.clientX,e.clientY,vp,flightStops,24)
    if(picked){
      session.state.airspace.waypoint=picked
      const label=Array.isArray(picked.name)?picked.name[/^zh/i.test(uiLang())?1:0]:picked.name
      toast(t('Waypoint set: ','已設定目的地：')+label)
    }
  }
  if(res.action==='close'){
    syncMapOverlay()
    controls.relock()
  }else{
    hudCanvas.classList.toggle('map-dragging',mapZoom.dragging)
    hudCanvas.classList.toggle('map-hover-btn',!!mapZoom.hoverControl)
  }
}
hudCanvas.addEventListener('pointerup',endMapPointer)
hudCanvas.addEventListener('pointercancel',endMapPointer)

addEventListener('keydown',e=>{
  if(roomChat.isOpen()){
    if((e.code==='Escape'||e.key==='Escape')&&!e.isComposing){
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      roomChat.close({clearInput:true})
    }
    return
  }
  if(mapZoom.open&&active()&&!session.paused){
    if(e.metaKey||e.altKey||e.isComposing)return
    const me=pilot()
    const limits=mapLimitsForState(session.state,me)
    const res=mapZoom.handleKey(e.code,me,limits,mapZoom.lastLayout)
    if(res.handled){
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      if(res.action==='close'){
        syncMapOverlay()
        controls.relock()
      }
      return
    }
    if(e.code==='Enter'||e.code==='NumpadEnter'||e.code==='KeyC'||e.code==='KeyQ'||e.code==='KeyG'||e.code==='KeyE'||e.code==='KeyF'||e.code==='Space'||e.code==='Tab'){
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
    }
  }
},true)
addEventListener('keydown',e=>{
  const typing=roomChat.isOpen()||e.target?.isContentEditable||e.target?.matches?.('input, textarea, select')
  if(e.code==='KeyM'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!typing&&active()){
    if(ui.page==='chart')ui.dismiss()
    else if(ui.page==='pause'){resume();toggleMapOverlay()}
    else if(!ui.page&&!session.paused)toggleMapOverlay()
  }
  if(!e.repeat&&e.code==='KeyH'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!typing&&!scoreInteractive)toggleHud()
  if(!e.repeat&&e.code==='KeyP'&&session?.mode!=='replay'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!typing&&active()){
    togglePhotoCruise()
  }
  if(!e.repeat&&e.code==='KeyI'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&
    !typing&&active()&&session.link&&!mapZoom.open){
    inviteHud.copy('hud')
  }
  if(e.code==='Escape'&&session?.finished)leave()
})
addEventListener('keydown',e=>{
  if(session?.mode!=='replay')return
  const typing=e.target?.isContentEditable||e.target?.matches?.('input, textarea, select')
  if(typing)return
  if(e.code==='Space'&&session.replayCam?.mode!=='free'){e.preventDefault();session.replay.togglePlay();return}
  if(e.code==='KeyP'&&!e.repeat){session.replay.nextHighlight(-1);game?.reset();last=0;return}
  if(e.code==='KeyN'&&!e.repeat){session.replay.nextHighlight(1);game?.reset();last=0;return}
  if(e.code==='BracketLeft'&&!e.repeat){session.replay.cyclePilot(-1);return}
  if(e.code==='BracketRight'&&!e.repeat){session.replay.cyclePilot(1);return}
  if(e.code==='KeyG'&&!e.repeat){const on=session.replayCam.toggleSmooth();toast(on?t('Smooth glide ON','平滑運鏡 開啟'):t('Smooth glide OFF','平滑運鏡 關閉'));return}
  if(e.code==='KeyF'&&!e.repeat){
    const snap=session.replay.sample(0)
      const next=session.replayCam.mode==='free'?'follow':'free'
      session.replayCam.setMode(next,snap.me)
      if(next==='follow'&&game.cockpit)game.toggle()
      return
  }
  if(e.code==='Escape'&&!e.repeat){leave();return}
  if(session.replayCam?.mode==='free'){
    if(e.code==='KeyK'&&!e.repeat){session.replay.togglePlay();return}
    if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault()
    session.replayCam.onKeyDown(e.code)
  }
})
addEventListener('keyup',e=>{
  if(session?.mode==='replay')session.replayCam?.onKeyUp(e.code)
})
view.addEventListener('pointerdown',e=>{
  if(session?.mode==='replay'&&session.replayCam?.mode==='free'&&e.button===0){
    view.setPointerCapture?.(e.pointerId)
    session.replayCam.onPointerDown(e.clientX,e.clientY)
  }
})
view.addEventListener('pointermove',e=>{
  if(session?.mode==='replay'&&session.replayCam?.mode==='free'){
    session.replayCam.onPointerMove(e.clientX,e.clientY,e.movementX,e.movementY,document.pointerLockElement===view)
  }
})
view.addEventListener('pointerup',()=>{if(session?.mode==='replay')session.replayCam?.onPointerUp()})
view.addEventListener('pointercancel',()=>{if(session?.mode==='replay')session.replayCam?.onPointerUp()})
view.addEventListener('wheel',e=>{
  if(session?.mode==='replay'&&session.replayCam?.mode==='free'){
    e.preventDefault()
    session.replayCam.stepFlySpeed(e.deltaY<0?6:-6)
    toast(t(`Fly speed: ${session.replayCam.flySpeed}`,`移動速度：${session.replayCam.flySpeed}`),900)
  }
},{passive:false})
addEventListener('blur',pause)
document.addEventListener('visibilitychange',()=>{
  bootGate.onVisibilityChange(document.hidden)
  if(document.hidden){
    if(!bootReadyMs)telemetry.reportBootEvent?.('boot-stall',{stage:bootStage,bootMs:performance.now()-bootStartMs,force:true})
    if(active()&&!session.paused)telemetry.flush('session-end')
    if(active())profiler.endSession(true,'hidden')
    profiler.flushCheckpoint?.()
  }else if(active()){
    profiler.startSession(modeCodeOf(session),game?.q??2)
    freezeWatchdog.notifyResume()
  }
  profiler.resetGap()
  game?.setHidden?.(document.hidden)
  session?.link?.diagnostics(opts.diagnostics&&!document.hidden)
  if(document.hidden)pause()
  last=0
})
addEventListener('pagehide',()=>{
  if(!bootReadyMs)telemetry.reportBootEvent?.('boot-stall',{stage:bootStage,bootMs:performance.now()-bootStartMs,force:true})
  profiler.flushCheckpoint?.()
  if(active()){
    telemetry.flush('session-end')
    emitSessionSummary(session,'pagehide',true)
  }
  if(session)leave()
})
let lastHudDrawPerf=-Infinity,hudSkipStreak=0,pendingUrgentHud=false,lastHudWep=-1,lastHudTarget=-2,lastHudCockpit=false,lastHudScoped=false,lastHudScores=false,lastHudMapOpen=false,lastHudOnline=false
function resetHudCadence(){
  lastHudDrawPerf=-Infinity
  hudSkipStreak=0
  pendingUrgentHud=false
}
function resize(){
  profiler.noteEvent?.(14,Math.round(innerWidth||0))
  profiler.resetGap()
  freezeWatchdog.notifyResume()
  resetHudCadence()
  game?.resize()
  if(activeGpuHud){
    const coarse=matchMedia('(pointer: coarse)').matches
    const maxDpr=coarse?Math.min(autoFitProfile?.maxDpr||1.5,1.5):Math.min(autoFitProfile?.maxDpr||2.0,2.0)
    const dpr=Math.min(maxDpr,devicePixelRatio||1)
    activeGpuHud.resize(Math.max(1,innerWidth||1280),Math.max(1,innerHeight||720),dpr)
  }
  instruments.resize()
  syncInviteHud()
  diagnostics.safeInsets=readSafeInsets()
  diagnostics.safe=diagnostics.safeInsets.top
  last=0
}
addEventListener('resize',resize)
addEventListener('orientationchange',resize)
visualViewport?.addEventListener('resize',resize)
if(typeof ResizeObserver==='function'&&view){
  const viewObserver=new ResizeObserver(()=>resize())
  viewObserver.observe(view)
}

function battle(dt,rawFrameMs=dt*1000){
  const cur=session
  let input=cur.paused?null:controls.sample(dt)
  if(cur.paused||!input)input={yaw:pilot().yaw,pitch:pilot().pitch,weapon:cur.pausedWeapon??pilot().weapon,stow:pilot().stow}
  else{
    cur.activeSec+=dt
    const moved=input.move||input.strafe||input.boost||input.rise||input.fire||input.lock||input.burst||input.special
    const turned=cur.lastYaw!==null&&(Math.abs(input.yaw-cur.lastYaw)>0.02||Math.abs(input.pitch-cur.lastPitch)>0.02)
    cur.lastYaw=input.yaw;cur.lastPitch=input.pitch
    if(moved||turned)cur.actions=Math.min(10000,(cur.actions||0)+1)
  }
  let simInput=input,camInput=input
  const preNowMs=performance.now()
  const preMe=pilot()
  if(!cur.paused&&cur.showcase?.active){
    if(!preMe?.hp||hasShowcaseCancelInput(input)){
      const {bodyYaw,bodyPitch}=cur.showcase
      cancelLocalEmote(cur,true)
      input.yaw=bodyYaw
      input.pitch=bodyPitch
      simInput=input
      camInput=input
    }else{
      const dy=Math.atan2(Math.sin(input.yaw-cur.showcase.prevInputYaw),Math.cos(input.yaw-cur.showcase.prevInputYaw))
      const dp=input.pitch-cur.showcase.prevInputPitch
      cur.showcase.prevInputYaw=input.yaw
      cur.showcase.prevInputPitch=input.pitch
      cur.showcase.orbitYaw+=dy
      cur.showcase.orbitPitch=Math.max(-.45,Math.min(.55,cur.showcase.orbitPitch+dp*.75))
      simInput={...input,yaw:cur.showcase.bodyYaw,pitch:cur.showcase.bodyPitch}
      camInput={...simInput,showcase:{active:true,emote:cur.showcase.emote,orbitYaw:cur.showcase.orbitYaw,orbitPitch:cur.showcase.orbitPitch}}
    }
  }else if(!cur.paused&&cur.localEmote&&(input.fire||input.guard>0)){
    cancelLocalEmote(cur,false)
  }
  // SDGO-style Hold-RMB continuous WYSIWYG auto-aim BEFORE step() and BEFORE camInput (zero 1-frame lag).
  // Explicitly excludes w5 Sniper Rifle (which keeps Hold-RMB = 2x-16x Scope).
  if(!cur.paused&&!cur.showcase?.active&&input.lock&&controls.autoLock&&preMe?.hp>0&&
      (!cur.state.flight||cur.state.pvp)&&(input.weapon??preMe.weapon)!==5&&!(game?.scope?.open>.15)&&!input.stow&&controls.nudge){
    const lockId=pickAutoLockTarget(cur.state,preMe,input)
    if(lockId>=0){
      const q=cur.state.players[lockId]
      if(q&&!q.vacant&&!q.distant&&q.team!==preMe.team&&q.hp>0&&!q.invuln&&(q.evadeUntil??0)<=cur.state.time){
        const aimStep=computeSoftAutoAimStep({
          me:preMe,target:q,yaw:input.yaw,pitch:input.pitch,dt,lastUserLook:controls.lastUserLook,nowMs:preNowMs
        })
        if(aimStep){
          controls.nudge(aimStep.dyaw,aimStep.dpitch)
          input.yaw=Math.atan2(Math.sin(input.yaw+aimStep.dyaw),Math.cos(input.yaw+aimStep.dyaw))
          input.pitch=Math.max(-1.52,Math.min(1.52,input.pitch+aimStep.dpitch))
          cur.lastYaw=input.yaw;cur.lastPitch=input.pitch
        }
      }
    }
  }
  // Analytical 0ms 3P/1P true crosshair ray convergence (zero Worker round-trip lag).
  // Re-solve synchronously on any active fire/prime/ult/skill frame or offscreenWorker;
  // on passive movement frames reuse chase()'s live converged aim to avoid double city raycasts.
  let wireInput=simInput
  if(!cur.paused&&!cur.showcase?.active&&preMe?.hp>0){
    const needFreshAim=Boolean(
      game?.offscreenWorker||!game?.aim||
      simInput.fire||simInput.burst||simInput.castUlt||simInput.castSkill||
      preMe.prime!=null||(preMe.ultWavesLeft??0)>0
    )
    const aim=needFreshAim?solveLocalCrosshairAim(cur,preMe,simInput):game.aim
    if(aim){
      simInput.aimYaw=aim.yaw
      simInput.aimPitch=aim.pitch
      simInput.aimX=aim.x
      simInput.aimY=aim.y
      simInput.aimZ=aim.z
      if(cur.link&&(simInput.fire||simInput.burst)){
        wireInput={...simInput,yaw:aim.yaw,pitch:aim.pitch}
      }
    }
  }
  if(cur.link){
    transmit(cur,wireInput)
    cur.state=cur.frames.sample(dt,simInput,cur.id)
  }else if(cur.mode!=='online'&&!cur.paused)step(cur.state,[simInput],dt)
  const {state}=cur,me=pilot()
  const nowMs=performance.now()
  if(cur.localEmote){
    if(nowMs>=cur.localEmote.until||!me.hp){
      cancelLocalEmote(cur,true)
      camInput=simInput
    }else{
      me.emote=cur.localEmote.emote
      me.emoteExtra=cur.localEmote.extra
      me.emoteUntil=cur.localEmote.until
      me.emoteElapsed=Math.max(0,(nowMs-cur.localEmote.startedAt)/1000)
    }
  }else if(cur.localEmoteCancelledUntil&&me.emote&&(!me.emoteUntil||me.emoteUntil<=cur.localEmoteCancelledUntil)){
    me.emote=null;me.emoteUntil=0;me.emoteElapsed=0;me.emoteExtra=null
  }
  for(let i=0;i<state.players.length;i++){
    const p=state.players[i]
    if(!p||p.vacant||!p.emote)continue
    if(p.emoteUntil>0){
      if(nowMs>=p.emoteUntil){
        p.emote=null;p.emoteUntil=0;p.emoteElapsed=0;p.emoteExtra=null
      }else if(p!==me||!cur.localEmote){
        const durMs=getEmoteDurationMs(p.emote)
        p.emoteElapsed=Math.max(0,(durMs-(p.emoteUntil-nowMs))/1000)
      }
    }
  }
  if(!cur.link)cur.debrief.observe(state,cur.id)
  controls.redeploy(!me.hp)
  const loss=cur.debrief.read()
  const events=cur.link?cur.events.splice(0):state.events.splice(0)
  const pan=cur.pan(loss,me.respawn,dt)
  if(!me.hp){
    cancelLocalEmote(cur,false)
    controls.cancelGuard?.()
    camInput={...lastLook(me,loss,opts.reduced,pan),weapon:me.weapon}
  }else if(me.shieldBroken&&controls.guardActive){
    controls.cancelGuard?.()
  }
  // Compute gentle close-proximity turn slowdown for mobile touch aim assist only.
  if(me.hp>0&&!state.flight&&controls.setTouchSlowdown){
    let slowdown=1
    if(document.documentElement.classList.contains('pilot-touch')){
      const fy=Math.sin(me.yaw||0),fz=-Math.cos(me.yaw||0)
      const cp=Math.cos(me.pitch||0),sy=Math.sin(me.pitch||0)
      const fx=fy*cp,fzz=fz*cp
      let bestDot=0.965 // ~15° cone
      for(let i=0;i<state.players.length;i++){
        const q=state.players[i]
        if(!q||q.vacant||q.distant||q.id===me.id||q.team===me.team||q.hp<=0)continue
        const dx=q.x-me.x,dy=(q.y+1.6)-(me.y+1.6),dz=q.z-me.z
        const dist=Math.hypot(dx,dy,dz)
        if(dist<1||dist>68)continue
        const dot=(dx*fx+dy*sy+dz*fzz)/dist
        if(dot>bestDot)bestDot=dot
      }
      if(bestDot>0.965)slowdown=0.58+0.42*(1-(bestDot-0.965)/0.035)
    }
    controls.setTouchSlowdown(slowdown)
  }
  let spawn=null
  for(let i=0;i<events.length;i++){
    const ev=events[i]
    if(ev.id!==me.id)continue
    if(ev.type==='spawn'&&!spawn)spawn=ev
    else if(ev.type==='shot'||ev.type==='slash'||ev.type==='burst'||ev.type==='dragoon'||ev.type==='missile')cur.shotsFired=(cur.shotsFired||0)+1
    else if(ev.type==='hit'&&ev.target!==me.id)cur.hits=(cur.hits||0)+1
    else if(ev.type==='kill'&&ev.target!==me.id)cur.kills=(cur.kills||0)+1
  }
  if(spawn){
    cancelLocalEmote(cur,false)
    const zone=state.relay?relayAt(state.time).zone:null
    const yaw=state.clash||state.pvp?me.yaw:zone?Math.atan2(zone.x-spawn.x,spawn.z-zone.z):me.team?Math.PI:0
    const pitch=state.clash||state.pvp?me.pitch:0
    controls.rearm()
    if(scoreInteractive)controls.setScoreInteractive(true)
    cur.link?.sendShield?.(controls.passiveShield)
    controls.align(yaw,pitch)
    camInput={...simInput,yaw,pitch,showcase:false}
  }
  const view=cur.shots?.sample(state,events)
  if(!cur.paused&&cur.mode!=='replay'){
    if(!killCamRing){
      loadKillCamMod().then(({createKillCamRing})=>{if(!killCamRing)killCamRing=createKillCamRing()}).catch(()=>{})
    }else{
      killCamRing.recordTick(killCamTick++,state.players,events,me.id)
    }
  }
  setCombat2FrameFn?.(view?.state??state,view?.fx??events)
  profiler.markPhase(0)
  diagnostics.loss=loss
  diagnostics.bank=controls.bank
  diagnostics.unit=me.unit??opts.unit??0
  diagnostics.altMask=me.altMask??0
  diagnostics.weapon=controls.weapon
  diagnostics.cover=controls.cover
  diagnostics.passiveShield=controls.passiveShield
  diagnostics.autoLock=controls.autoLock
  diagnostics.dragoonMode=controls.dragoonMode
  diagnostics.twinSalvoMode=controls.twinSalvoMode
  diagnostics.mobilityMode=controls.mobilityMode
  diagnostics.reduced=opts.reduced
  diagnostics.online=!!cur.link||Boolean(hudInviteEl&&!hudInviteEl.hidden)
  diagnostics.reconnecting=!!cur.reconnecting
  diagnostics.room=roomMeta()
  diagnostics.scoresOpen=displayScores
  diagnostics.worldCap=cur.link?.worldInfo?.()?.hardCap??state.players.length
  diagnostics.markers=opts.markers
  diagnostics.hints=opts.hints
  diagnostics.diagnostics=opts.diagnostics
  diagnostics.hitches=profiler.hitches50
  diagnostics.maxSpike=profiler.maxMs
  if(gpuHudActive&&game.offscreenWorker){
    game.setHudMeta?.(serializeHudMeta(diagnostics))
  }
  if(activeGpuHud){
    activeGpuHud.setActive(true)
    mainHudFrameCtx={state,me,events,dt,diag:diagnostics}
  }
  const weather=game.draw(state,me,events,camInput,dt,false,opts,view,debugPassiveShield??controls.passiveShield,rawFrameMs)
  if(!game.offscreenWorker)renderDrawSeq++
  mainHudFrameCtx=null
  if(game.offscreenWorker)profiler.markPhase(3)
  if(!cur.paused){
    const workerP95=(game.offscreenWorker&&game.workerP95Ms>0)?game.workerP95Ms:0
    const p95Now=workerP95||diagnostics.p95||0
    const liveFps=game.offscreenWorker&&game.workerFps>0?game.workerFps:(diagnostics.fps||0)
    if(liveFps>=78)nativeHighHzConfirmed=true
    if(((autoFitProfile?.targetHz===60&&opts.fpsCap!=='60')||tier1LockedQuality)&&runtimeFallbackReason==='freeze-tier1-mitigate'){
      const wantQualityRestore=tier1LockedQuality&&opts.quality==='auto'
      const p95Limit=wantQualityRestore?12:16.5
      if(p95Now>0&&p95Now<=p95Limit&&rawFrameMs<80){
        tier1RecoverSec+=dt
        if(tier1RecoverSec>=5.0){
          tier1RecoverSec=0
          if(autoFitProfile?.targetHz===60&&opts.fpsCap!=='60'){
            const restoredHz=Math.max(120,measuredHz||120)
            autoFitProfile={...autoFitProfile,targetHz:restoredHz}
            game?.setMaxTargetHz?.(restoredHz)
            game?.setAutoFit?.(autoFitProfile)
          }
          if(wantQualityRestore){
            tier1LockedQuality=false
            game?.quality?.('auto')
          }
        }
      }else tier1RecoverSec=0
    }
    if(autoFitProfile?.ios120==='adaptive'&&!runtimeFallbackReason){
      ios120GraceSec+=dt
      const iosState=controls.iosPromotion?.getState?.()
      // Self-verifying ProMotion effectiveness gate: Apple's default Safari flag
      // ("Prefer Page Rendering Updates near 60fps") clamps rAF at 60Hz regardless of
      // smooth-scroll wake. If 2.5s of active wake still yields < 72 FPS, permanently
      // suspend the wake hack for this session so it never causes p95=29ms driver stalls.
      if(iosState?.wakeActive&&ios120GraceSec>=2.5&&liveFps>0&&liveFps<72){
        controls.iosPromotion?.suspend?.('os-60hz-cap')
      }else if(iosState?.wakeActive&&ios120GraceSec>=2.5&&liveFps>=96){
        // Native Safari 120Hz is already unlocked; stop the 240ms smooth-scroll wake timer.
        controls.iosPromotion?.suspend?.('native-120hz')
      }else if(ios120GraceSec>=3.0){
        if(p95Now>22){
          ios120BadSec+=dt
          ios120GoodSec=0
          if(ios120BadSec>=2.5)controls.iosPromotion?.suspend?.('p95-exceeded')
        }else{
          ios120BadSec=0
          if(controls.iosPromotion?.isSuspended?.()){
            const sr=controls.iosPromotion?.getSuspendReason?.()
            if((sr==='p95-exceeded'||sr==='first-freeze')&&p95Now>0&&p95Now<=17.5){
              ios120GoodSec+=dt
              if(ios120GoodSec>=6){
                ios120GoodSec=0
                controls.iosPromotion?.resume?.()
              }
            }else ios120GoodSec=0
          }else ios120GoodSec=0
        }
      }
    }
    if(!game.offscreenWorker){
      freezeWatchdog.recordFrame(rawFrameMs,{hidden:Boolean(document.hidden),paused:Boolean(cur.paused),isWebGPU:Boolean(game.isWebGPU),p95Ms:p95Now})
    }
  }
  lastMainWeather=weather
  controls.aimScale=game.scope?.sensitivityScale??1
  const scopedHud=Boolean(game.scope?.open>0.35)
  if(scopedHud!==lastScopedInvite){
    lastScopedInvite=scopedHud
    syncInviteHud()
  }
  controls.setViewState?.({
    cockpit:game.cockpit,
    scoped:scopedHud,
    zoomIndex:game.scope?.zoomIndex??0
  })
  controls.setCombatState?.({
    ult:me.sp??0,
    skill:me.skill??0,
    overdrive:(me.overdrive??0)>0
  })
  if(opts.diagnostics&&view?.events.length)cur.link?.feedback(view.events)
  sound.update(view?.state??state,view?.events??events,view?.me??me,dt,game.clock,game.camera,weather,(game.cockpit&&!game.showcasing)||game.scope?.open>.35,game.scope?.cues,game.collapseImpulses)
  if(displayScores)standings?.show(state,me,false,roomMeta())
  syncSwapUnitBar()
  if(state.winner!==null)return result(state,me)
  if(cur.entered&&!cur.paused){
    cur.perfTracker?.tick(cur.activeSec)
    const count=activePilotCount(state)
    if(count>(cur.peakPlayers||1))cur.peakPlayers=count
    if(!cur.milestoneSent&&!cur.crashed&&cur.activeSec>=60&&cur.actions>=3){
      cur.milestoneSent=true
      const rep=profiler.report()
      const perf=cur.perfTracker
        ?cur.perfTracker.snapshot(rep)
        :{smooth:(rep.freezes120??0)===0&&(rep.total?.p95??0)<=25,had_freeze:(rep.freezes120??0)>0,freeze_count:Math.min(10000,Math.max(0,Math.round(rep.freezes120??0))),entry_freeze:false}
      const backend=resolveBackendTag(game,autoFitProfile)
      analytics.track('play_milestone',{
        milestone:'engaged_60s',
        mode:sessionModeName(cur),
        multiplayer:cur.mode==='online',
        room_players:Math.max(1,Math.min(100,cur.peakPlayers||1)),
        smooth:perf.smooth,
        had_freeze:perf.had_freeze,
        freeze_count:perf.freeze_count,
        entry_freeze:perf.entry_freeze,
        ...(backend&&{backend})
      })
    }
  }
  if(gpuHudActive&&game.offscreenWorker){
    setHudCanvasHidden(!mapZoom.open)
    profiler.markPhase(4)
    return
  }
  diagnostics.cockpit=game.cockpit
  diagnostics.cockpitConsole=game.console
  diagnostics.scope=game.scope
  diagnostics.photo=game.photo
  diagnostics.quality=game.q
  if(activeGpuHud){
    setHudCanvasHidden(!mapZoom.open)
  }else{
    const mustDrawNow=lastHudDrawPerf<0||rawFrameMs<=0||rawFrameMs>=11.5||
      cur.paused||cur.entering||mapZoom.open!==lastHudMapOpen||mapZoom.open||Boolean(diagnostics.online)!==lastHudOnline
    let combatUrgent=pendingUrgentHud||
      diagnostics.weapon!==lastHudWep||(me.target??-1)!==lastHudTarget||
      Boolean(game.cockpit)!==lastHudCockpit||scopedHud!==lastHudScoped||
      Boolean(displayScores)!==lastHudScores
    if(!mustDrawNow&&!combatUrgent&&events.length){
      for(let i=0;i<events.length;i++){
        const ev=events[i]
        if(ev&&ev.target===me.id&&(ev.type==='hit'||ev.type==='kill'||ev.type==='shieldBreak'||ev.type==='guardBreak')){combatUrgent=true;break}
      }
    }
    const crowdHeavy=(game.scene?.userData?.crowdPilots??0)>18
    const volleyBusy=events.length>5
    const auxGpuBusy=Boolean(game.scene?.userData?.shadowBusyFrame||game.scene?.userData?.mirrorBusyFrame||game.scene?.userData?.pacerBusyFrame||volleyBusy)
    const nowHud=performance.now()
    const minHudGapMs=crowdHeavy?24.0:13.5
    const maxIdleSkips=crowdHeavy?2:1
    const skipHud=!mustDrawNow&&(
      (auxGpuBusy&&hudSkipStreak<2)||
      (!auxGpuBusy&&!combatUrgent&&hudSkipStreak<maxIdleSkips&&(nowHud-lastHudDrawPerf)<minHudGapMs)
    )
    if(skipHud){
      hudSkipStreak++
      if(combatUrgent)pendingUrgentHud=true
    }else{
      hudSkipStreak=0
      pendingUrgentHud=false
      lastHudDrawPerf=nowHud
      lastHudWep=diagnostics.weapon
      lastHudTarget=me.target??-1
      lastHudCockpit=Boolean(game.cockpit)
      lastHudScoped=scopedHud
      lastHudScores=Boolean(displayScores)
      lastHudMapOpen=Boolean(mapZoom.open)
      lastHudOnline=Boolean(diagnostics.online)
      instruments.draw(state,me,game.camera,events,dt,game.clock,lang(),weather,game.track,diagnostics)
    }
  }
  profiler.markPhase(4)
}
const bootGate=createBootErrorGate()
const CTX_RELOAD_KEY='sdGundamCtxReloadAt'
const inApp=isInAppBrowser()
const browserPlatform=inAppPlatform()
const startedLowGpu=isLowGpuSession()
let bootStage='boot'
let bootStallTimer=null
const clearBootStallTimer=()=>{if(bootStallTimer!==null){clearTimeout(bootStallTimer);bootStallTimer=null}}
let contextLost=false,contextLossBlocked=false,loopRunning=false,restoreTimer=null,resumeGraceTimer=null,loadFadeTimer=null,offlineReloadBound=false,menuReady=false
const currentBootStage=()=>!game?bootStage:(session?.link?'online':session?'flight':'hangar')
function canAutoReloadContext(){
  try{
    const prev=Number(sessionStorage.getItem(CTX_RELOAD_KEY)||0)
    const now=Date.now()
    if(prev&&now-prev<60_000)return false
    sessionStorage.setItem(CTX_RELOAD_KEY,String(now))
    return true
  }catch{return false}
}
function startLoop(){
  if(loopRunning||contextLost||!game)return
  loopRunning=true
  requestAnimationFrame(frame)
}
function frame(now){
  if(contextLost){loopRunning=false;return}
  const ms=now-last
  const playing=active()
  const idle=playing&&session.paused&&!session.link
  const minMs=playing?fpsMinFrameMs():32
  if(!document.hidden&&!session?.finished&&(!last||!idle&&ms>=minMs)){
    const dt=last?Math.max(.001,Math.min(.1,ms/1000)):1/60
    const isReplay=session?.mode==='replay'
    const profile=playing&&!idle&&!session?.paused
    if(!last||!playing){
      monitor.reset()
      diagnostics.fps=diagnostics.p95=0
    }else if(!idle){
      monitor.frame(ms,diagnostics)
      if(ms>1000){
        diagnostics.fps=Math.max(1,Math.round(1000/ms))
        diagnostics.p95=Math.max(diagnostics.p95||0,Math.round(ms))
      }
      // Report true OffscreenCanvas Worker FPS/p95 so iOS ProMotion 120Hz displays
      // the actual presented frame rate instead of the 60Hz Main-Thread rAF cap.
      if(game?.offscreenWorker&&game.workerFps>0){
        diagnostics.fps=Math.round(game.workerFps)
        if(game.workerP95Ms>0)diagnostics.p95=Math.round(game.workerP95Ms)
      }
    }
    const rawMs=last?ms:1000/60
    last=now
    const transitionFrame=profile&&!!session?.entering
    if(profile&&!transitionFrame){
      profiler.beginFrame(performance.now(),modeCodeOf(session),game.q)
      perfBudget?.beginFrame(rawMs,now)
    }
    if(playing&&!idle){
      // Feed true Worker frame interval (not 60Hz Main-Thread rawMs) so ProMotion
      // thermalBackoff never falsely trips; Worker samples are already forwarded in
      // setWorkerFrameListener so only direct Main-Thread frames record here.
      const iosInterval=(game?.offscreenWorker&&game.workerFrameMs>0)?game.workerFrameMs:rawMs
      if(!game?.offscreenWorker)controls.iosPromotion?.recordFrameInterval?.(iosInterval)
    }
    if(playing&&session.mode==='replay')replayStep(dt)
    else if(playing)battle(dt,transitionFrame?0:rawMs)
    else{
      // Never allow Hangar portraitDOF preview to render behind a lingering combat HUD.
      if(!el('hud').hidden){
        el('hud').hidden=true
        controls.deactivate()
        instruments.clear()
        resetHudCadence()
        inviteHud.hide()
        roomChat.setVisible(false)
        commWheel.setVisible(false)
        standings?.hide()
      }
      if(activeGpuHud){
        activeGpuHud.setActive(false)
        game.optics?.setGlassRegions?.([])
      }
      const weather=game.draw(preview,preview.players[0],[],null,dt,true,opts)
      if(!game.offscreenWorker)renderDrawSeq++
      sound.update(null,[],null,dt,game.clock,game.camera,weather)
    }
    if(!contextLost)perfBudget?.pumpFrame(performance.now())
    if(transitionFrame){
      session.entering=false
      profiler.resetGap()
    }else if(profile){
      profiler.endFrame(performance.now(),game.renderer.info,pilot(),game.pendingUploads?.())
      if(pendingGpuAlert&&profiler.report().frames>=12){
        pendingGpuAlert=false
        telemetry.flush('freeze-alert')
      }
      if(!isReplay)telemetry.tick(dt,true)
    }
  }
  requestAnimationFrame(frame)
}

function renderBootRecoveryActions(showBrowserEscape){
  const host=el('loadRecovery')
  if(!host)return
  host.replaceChildren()
  const show=Boolean(showBrowserEscape||inApp||contextLossBlocked)
  if(!show){host.hidden=true;return}
  const shareUrl=playShareUrl()
  if(inApp&&browserPlatform==='android'){
    const intentUrl=androidChromeIntentUrl(shareUrl)
    if(intentUrl){
      const openLink=document.createElement('a')
      openLink.id='loadOpenChrome'
      openLink.className='load-escape primary'
      openLink.href=intentUrl
      openLink.textContent=t('Open in Chrome','用 Chrome 開啟')
      host.append(openLink)
    }
  }
  const copyBtn=document.createElement('button')
  copyBtn.type='button'
  copyBtn.id='loadCopyLink'
  copyBtn.className='load-escape'
  copyBtn.textContent=inApp
    ?(browserPlatform==='ios'
      ?t('Copy link for Safari','複製連結用 Safari 開啟')
      :browserPlatform==='android'
        ?t('Copy link for Chrome','複製連結用 Chrome 開啟')
        :t('Copy link for Safari / Chrome','複製連結用 Safari / Chrome 開啟'))
    :t('Copy link','複製連結')
  copyBtn.onclick=()=>copyTextWithFallback(copyBtn,playShareUrl(),null,toast,t)
  host.append(copyBtn)
  host.hidden=false
}

function failed(text,detail='',{showBrowserEscape=false}={}){
  clearTimeout(loadFadeTimer)
  loadFadeTimer=null
  el('loading').hidden=false
  el('loading').style.opacity='1'
  el('loading').ariaBusy='false'
  el('loadLabel').textContent=text
  el('loadDetail').textContent=detail
  el('loadDetail').hidden=!detail
  el('retry').hidden=false
  renderBootRecoveryActions(showBrowserEscape)
  const bar=document.querySelector('progress')
  if(bar)bar.hidden=true
}
el('retry').onclick=()=>location.reload()
view.addEventListener('webglcontextlost',e=>{
  e.preventDefault()
  const gate=bootGate.onContextLost({hidden:document.hidden,hasGame:!!game})
  if(gate.ignore)return
  contextLost=true
  clearTimeout(restoreTimer)
  clearTimeout(resumeGraceTimer)
  resumeGraceTimer=null
  const stage=gate.resumeFromHidden?'background_resume':currentBootStage()
  const showContextLost=trackNow=>{
    markLowGpuSession()
    if(trackNow){
      profiler.noteContextLost()
      const backend=resolveBackendTag(game,autoFitProfile)
      analytics.track('boot_error',{reason:'context_lost',boot_stage:stage,...(backend&&{backend})})
      analytics.flush()
      if(session){
        session.crashed=true
        emitSessionSummary(session,'contextlost',true)
      }
      telemetry.flush('contextlost')
    }
    if(session)leave()
    const persistent=startedLowGpu||contextLossBlocked
    const info=describeBootError({code:'CONTEXT_LOST'},t,{inApp,platform:browserPlatform,persistent})
    failed(info.title,info.detail,{showBrowserEscape:inApp||persistent})
    if(shouldAutoReloadContext({hasGame:!!game,blocked:contextLossBlocked,startedLowGpu,hidden:document.hidden,canAutoReload:canAutoReloadContext()})){
      restoreTimer=setTimeout(()=>{
        if(contextLost&&!game&&!document.hidden)location.reload()
      },2500)
      return
    }
    if(persistent)return
    restoreTimer=setTimeout(()=>{
      if(contextLost){
        if(inApp){
          const fallback=describeBootError({code:'CONTEXT_LOST'},t,{inApp,platform:browserPlatform,persistent:true})
          failed(fallback.title,fallback.detail,{showBrowserEscape:true})
        }else{
          failed(t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'),
            t('Tap Reload to restart 3D graphics.','請按重新載入以重啟 3D 畫面。'))
        }
      }
    },6000)
  }
  if(gate.resumeFromHidden&&game){
    // iOS/Android WebViews often fire a queued background eviction right as the tab wakes;
    // wait briefly for seamless restore before disrupting the player or logging a boot error.
    resumeGraceTimer=setTimeout(()=>{
      resumeGraceTimer=null
      if(contextLost)showContextLost(true)
    },1500)
    return
  }
  showContextLost(gate.track)
})
view.addEventListener('webglcontextrestored',()=>{
  clearTimeout(restoreTimer)
  restoreTimer=null
  const silentResume=!!resumeGraceTimer
  clearTimeout(resumeGraceTimer)
  resumeGraceTimer=null
  bootGate.onContextRestored()
  contextLost=false
  if(!game){
    if(shouldAutoReloadOnRestore({blocked:contextLossBlocked,startedLowGpu,hidden:document.hidden,canAutoReload:canAutoReloadContext()})){location.reload();return}
    const info=inApp
      ?describeBootError({code:'CONTEXT_LOST'},t,{inApp,platform:browserPlatform,persistent:true})
      :{title:t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'),detail:t('Tap Reload to restart 3D graphics.','請按重新載入以重啟 3D 畫面。')}
    failed(info.title,info.detail,{showBrowserEscape:inApp||startedLowGpu||contextLossBlocked})
    return
  }
  try{
    if(game.recoverContext?.()===false){
      if(shouldAutoReloadOnRestore({blocked:contextLossBlocked,startedLowGpu,hidden:document.hidden,canAutoReload:canAutoReloadContext()})){location.reload();return}
      const info=inApp
        ?describeBootError({code:'CONTEXT_LOST'},t,{inApp,platform:browserPlatform,persistent:true})
        :{title:t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'),detail:t('Tap Reload to restart 3D graphics.','請按重新載入以重啟 3D 畫面。')}
      failed(info.title,info.detail,{showBrowserEscape:inApp||startedLowGpu||contextLossBlocked})
      return
    }
    if(opts.quality==='auto')game.quality('0')
    if(!silentResume)game.reset()
    resize()
    if(!silentResume){
      el('hangar').hidden=false
      el('shade').className=''
      el('loading').style.opacity='0'
      el('loading').ariaBusy='false'
      clearTimeout(loadFadeTimer)
      loadFadeTimer=setTimeout(()=>{
        if(!contextLost){
          el('loading').hidden=true
          if(!menuReady){menuReady=true;menu.ready()}
          else{el('hangar').inert=false;menu.update()}
        }
      },350)
      toast(t('Graphics restored.','畫面已恢復。'))
    }
    last=0
    startLoop()
  }catch(error){
    console.error(error)
    failed(t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'))
  }
})
function resolveBootDisplayError(error,reason){
  if(reason==='network_offline')return Object.assign(new Error(error?.message||'Network offline',{cause:error}),{code:'NETWORK_OFFLINE'})
  if(reason==='context_lost')return Object.assign(new Error(error?.message||'Context lost',{cause:error}),{code:'CONTEXT_LOST'})
  if(reason==='asset_fetch_timeout')return Object.assign(new Error(error?.message||'Asset fetch timed out',{cause:error}),{code:'ASSET_FETCH_TIMEOUT'})
  if(reason==='shader_compile')return Object.assign(new Error(error?.message||'Shader compile failed',{cause:error}),{code:'SHADER_COMPILE_FAILED'})
  return error
}
async function init(){
  const bar=document.querySelector('progress')
  if(bar){bar.hidden=false;bar.value=20}
  bootStage='renderer'
  // Measure actual display refresh rate in parallel with renderer/asset boot (0ms added!).
  const hzPromise=measureDisplayHz()
  const lowGpu=startedLowGpu
  const coarseMobile=matchMedia('(pointer: coarse)').matches
  const rev=readBuildRevision()
  const ua=globalThis.navigator?.userAgent||''
  const savedFallback=readSavedFallback(globalThis.sessionStorage,rev,ua)
  const hasOffscreenCanvas=typeof view?.transferControlToOffscreen==='function'&&typeof Worker==='function'
  let adapterInfo=null
  let probedAdapter=null
  let hasWebGPU=Boolean(globalThis.navigator?.gpu&&typeof globalThis.navigator.gpu.requestAdapter==='function')
  const prelimEnv=detectClientEnvironment({coarseMobile,hasWebGPU,hasOffscreenCanvas})
  if(hasWebGPU&&!prelimEnv.inApp&&savedFallback?.engine!=='webgl2'&&!location.search.includes('engine=webgl')){
    let timer=null
    try{
      const adapter=await Promise.race([
        globalThis.navigator.gpu.requestAdapter({powerPreference:coarseMobile?'low-power':'high-performance'}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('probe-timeout')),2000)})
      ])
      if(!adapter){
        hasWebGPU=false
        if(!runtimeFallbackReason)runtimeFallbackReason='adapter_null'
      }else{
        probedAdapter=adapter
        if(adapter.info){
          adapterInfo={
            vendor:String(adapter.info.vendor||''),
            architecture:String(adapter.info.architecture||''),
            device:String(adapter.info.device||''),
            description:String(adapter.info.description||'')
          }
        }
      }
    }catch(probeErr){
      hasWebGPU=false
      const msg=String(probeErr?.message||probeErr||'')
      if(!runtimeFallbackReason)runtimeFallbackReason=/timeout/i.test(msg)?'adapter_timeout':'adapter_error'
      recordRuntimeError(probeErr)
    }
    finally{if(timer!==null)clearTimeout(timer)}
  }
  clientEnv=detectClientEnvironment({coarseMobile,hasWebGPU,hasOffscreenCanvas,adapterInfo})
  autoFitProfile=selectClientProfile(clientEnv,{search:location.search,savedFallback,measuredHz})
  telemetry.reportBootEvent?.('boot-start',{stage:bootStage,bootMs:performance.now()-bootStartMs})
  clearBootStallTimer()
  bootStallTimer=setTimeout(()=>{
    bootStallTimer=null
    if(!bootReadyMs){
      telemetry.reportBootEvent?.('boot-stall',{stage:bootStage,bootMs:performance.now()-bootStartMs})
    }
  },12000)
  if(bar&&bar.value<22)bar.value=22
  hzPromise.then(hz=>{
    measuredHz=hz||60
    if(!autoFitProfile)return
    const next=selectClientProfile(clientEnv,{search:location.search,savedFallback,measuredHz})
    autoFitProfile={...autoFitProfile,targetHz:runtimeFallbackReason?60:next.targetHz}
    // If native hardware rAF is ALREADY >= 90Hz (e.g. Safari 60fps cap disabled),
    // never run the smooth-scroll wake DOM hack — native 120Hz rAF runs at 0ms overhead.
    if(measuredHz>=90&&autoFitProfile.ios120==='adaptive'){
      controls.iosPromotion?.suspend?.('native-120hz')
    }
    game?.setAutoFit?.(autoFitProfile)
    if(game&&opts.fpsCap==='auto'&&!runtimeFallbackReason)game.setMaxTargetHz?.(autoFitProfile.targetHz)
    menu?.update?.()
  }).catch(()=>{})
  const effLowGpu=lowGpu||clientEnv.lowGpu
  const workerEligible=autoFitProfile.useWorker&&await canUseRenderWorker(view,{lowGpu:effLowGpu,coarseMobile,useWorker:autoFitProfile.useWorker,search:location.search,paths,skipAdapterProbe:hasWebGPU})
  const progressFn=p=>{if(bar)bar.value=p*100}
  const stageFn=stage=>{bootStage=stage}
  const onMainBeforeOptics=(cam,weather,clk)=>{
    if(!activeGpuHud||!mainHudFrameCtx||!game)return
    const {state,me,events,dt,diag}=mainHudFrameCtx
    diag.cockpit=game.cockpit
    diag.cockpitConsole=game.console
    diag.scope=game.scope
    diag.photo=game.photo
    diag.quality=game.q
    instruments.draw(state,me,cam,events,dt,clk,lang(),weather,game.track,diag)
    game.optics?.setGlassRegions?.(instruments.getGlassRegions?.()||[])
    activeGpuHud.syncTextures?.()
  }
  const engineOpts={
    unit:opts.unit??0,
    lowGpu:effLowGpu,
    inApp,
    maxTargetHz:fpsCapHz(),
    maxDpr:autoFitProfile.maxDpr,
    qualityCap:autoFitProfile.qualityCap,
    useGpuHud:autoFitProfile.useGpuHud,
    gpuHudMaxHz:autoFitProfile.gpuHudMaxHz,
    enginePreference:autoFitProfile.engine,
    skipAdapterProbe:hasWebGPU,
    adapterInfo,
    autoFit:autoFitProfile,
    onError:recordRuntimeError,
    onGpuError:handleGpuError,
    search:location.search,
    coarseMobile,
    pilotTouch:document.documentElement.classList.contains('pilot-touch')
  }
  if(workerEligible){
    try{
      game=await createRenderWorkerGame(view,paths,progressFn,profiler,stageFn,engineOpts)
    }catch(workerErr){
      console.warn('Render worker unavailable, falling back to main thread',workerErr)
      recordRuntimeError(workerErr)
      const isIosDevice=clientEnv.os==='ios'||clientEnv.os==='ipados'
      const workerMsg=String(workerErr?.message||'')
      const isTransientImport=workerErr?.stage==='worker-imports'||/Importing a module script failed|Failed to fetch dynamically imported module|Load failed/i.test(workerMsg)
      const workerTimedOut=workerErr?.code==='WORKER_TIMEOUT'||/timed out/i.test(workerMsg)
      runtimeFallbackReason=isTransientImport?'worker-import-failed':(workerTimedOut?'worker-boot-timeout':'worker-boot-failed')
      // Transient 5G/SW module-import errors must NOT kick iOS out of WebGPU or poison
      // sessionStorage for 60 minutes — stay on Main-Thread WebGPU + 19.7MB KTX2 + 120Hz!
      const fallbackEngine=(isIosDevice&&!isTransientImport)?'webgl2':autoFitProfile.engine
      autoFitProfile={...autoFitProfile,engine:fallbackEngine,useWorker:false,useGpuHud:false,ios120:false,allowAdaptiveIos120:false,fallbackReason:runtimeFallbackReason}
      if(isIosDevice&&!isTransientImport){
        writeSavedFallback(globalThis.sessionStorage,{engine:'webgl2',reason:runtimeFallbackReason,rev,ua})
      }
      if(workerErr?.fallbackCanvas){
        view=workerErr.fallbackCanvas
        controls.rebindCanvas?.(view)
      }
      const airspace=await loadMainThreadAirspace()
      game=await airspace(view,paths,progressFn,profiler,stageFn,{...engineOpts,adapter:fallbackEngine==='webgpu'?probedAdapter:null,enginePreference:fallbackEngine,useGpuHud:false,autoFit:autoFitProfile,onBeforeOptics:onMainBeforeOptics})
    }
  }else{
    const airspace=await loadMainThreadAirspace()
    game=await airspace(view,paths,progressFn,profiler,stageFn,{...engineOpts,adapter:probedAdapter,onBeforeOptics:onMainBeforeOptics})
  }
  if(!game.isWebGPU&&!runtimeFallbackReason){
    const engineReason=game.engineInfo?.fallbackReason||game.fallbackReason||''
    const engineErr=game.engineInfo?.fallbackError||game.fallbackError||''
    runtimeFallbackReason=engineReason||(autoFitProfile?.fallbackReason||'webgpu_fallback_unknown')
    if(engineErr)recordRuntimeError(engineErr)
  }
  // Configure FrameProfiler & FreezeWatchdog to measure true presented render frames
  // (Offscreen Worker intervals when Worker is active; Main-Thread frames when direct).
  profiler.setOffscreenWorker(Boolean(game.offscreenWorker))
  if(game.offscreenWorker){
    game.setWorkerFrameListener?.(wf=>{
      if(!wf)return
      if(wf.pacerEvents?.length){
        for(let i=0;i+1<wf.pacerEvents.length;i+=2){
          profiler.noteEvent(wf.pacerEvents[i],wf.pacerEvents[i+1])
        }
      }
      if(wf.menu||!(wf.intervalMs>0))return
      renderDrawSeq++
      const replayPaused=session?.mode==='replay'&&Boolean(session?.replayPlayer?.paused)
      if(!active()||session.paused||replayPaused||document.hidden||session.entering)return
      profiler.recordWorkerFrame({
        intervalMs:wf.intervalMs,
        renderMs:wf.renderMs,
        hudMs:wf.hudMs,
        rendererInfo:wf.gpu,
        pilot:pilot(),
        pendingUploads:wf.pendingUploads
      })
      if(session.mode==='replay')return
      controls.iosPromotion?.recordFrameInterval?.(wf.intervalMs)
      freezeWatchdog.recordFrame(wf.intervalMs,{
        hidden:Boolean(document.hidden),
        paused:Boolean(session.paused),
        isWebGPU:Boolean(game.isWebGPU),
        p95Ms:wf.p95Ms||diagnostics.p95||0
      })
    })
  }
  // Only enable adaptive iOS 120Hz wake while running active WebGPU inside a dedicated
  // Render Worker AND native rAF is not already >= 90Hz.
  if(autoFitProfile.ios120==='adaptive'&&game.offscreenWorker&&game.isWebGPU&&measuredHz<90){
    controls.iosPromotion?.setActive?.({allowAdaptiveIos120:true})
  }
  if(game.offscreenWorker){
    game.setAutoFit?.(autoFitProfile)
    game.setIos120ActiveGetter?.(()=>Boolean(controls.getIos120State?.().wakeActive))
    if(typeof MessageChannel==='function'){
      iosLookChannel=new MessageChannel()
      game.connectLookPort?.(iosLookChannel.port1)
      controls.attachIosLookPort?.(iosLookChannel.port2)
    }
    if(autoFitProfile.useGpuHud&&game.engineInfo?.gpuHud){
      gpuHudActive=true
      setHudCanvasHidden(true)
    }
  }else{
    if(autoFitProfile.useGpuHud&&game.isWebGPU&&game.optics?.setHudOverlay){
      try{
        const {createGpuHud}=await import('./gpu-hud.mjs')
        const gpuHudMaxDpr=coarseMobile?Math.min(autoFitProfile.maxDpr||1.5,1.5):Math.min(autoFitProfile.maxDpr||2.0,2.0)
        const dpr=Math.min(gpuHudMaxDpr,devicePixelRatio||1)
        activeGpuHud=createGpuHud(game.renderer,{width:Math.max(1,innerWidth||1280),height:Math.max(1,innerHeight||720),dpr,maxDpr:gpuHudMaxDpr,gpuHudMaxHz:autoFitProfile.gpuHudMaxHz||30})
        activeGpuHud.setActive(false)
        instruments=hud(hudCanvas,mapZoom,{gpuHud:activeGpuHud,dpr})
        game.optics.setHudOverlay(activeGpuHud)
        if(activeGpuHud.surfaceTexture){
          try{game.renderer?.initTexture?.(activeGpuHud.surfaceTexture)}catch{}
        }
        gpuHudActive=true
        setHudCanvasHidden(true)
      }catch(hudErr){
        console.warn('Main-thread GPU HUD unavailable',hudErr)
        recordRuntimeError(hudErr)
        activeGpuHud?.dispose?.()
        activeGpuHud=null
      }
    }
    if(game.engineInfo&&typeof window==='object'){
      const base=game.engineInfo
      window.__arenaEngine={
        get backend(){return base.backend},
        get isWebGPU(){return base.isWebGPU},
        get offscreenWorker(){return base.offscreenWorker},
        get quality(){return game?.q??0},
        get gpuHud(){return Boolean(activeGpuHud?.active||base.gpuHud)},
        get wasmSimd(){return base.wasmSimd},
        get wasmCalls(){return base.wasmCalls||0},
        get ktx2Supported(){return base.ktx2Supported},
        get ktx2Count(){return base.ktx2Count},
        get vramMb(){return base.vramMb},
        get vram(){return base.vram},
        get geometryMb(){return base.geometryMb||0},
        get unifiedGpuMb(){return base.unifiedGpuMb||base.vramMb||0},
        get computeActive(){return base.computeActive},
        get computeCapacity(){return base.computeCapacity},
        get combatReady(){return Boolean(base.combatReady)},
        get ios120Active(){return Boolean(controls.getIos120State?.().wakeActive)},
        get autoFit(){return autoFitProfile},
        get workerFps(){return 0},
        get workerFrameMs(){return 0},
        get workerP95Ms(){return 0},
        get workerMaxMs(){return 0},
        get gpuDriverStalls50(){return profiler.gpuDriverStalls50},
        get gpuErrors(){return base.gpuErrors||0},
        get zeroSizeBuffers(){return base.zeroSizeBuffers||0},
        get gpuDeviceLost(){return base.gpuDeviceLost||''},
        get lastGpuError(){return base.lastGpuError||''},
        get fallbackReason(){return runtimeFallbackReason||base.fallbackReason||autoFitProfile?.fallbackReason||''},
        get fallbackError(){return base.fallbackError||''}
      }
    }
  }
  perfBudget=createPerfBudget({
    renderer:game.renderer,
    coarseMobile:matchMedia('(pointer: coarse)').matches,
    profiler,
    isIdle:()=>!session,
    isHidden:()=>document.hidden,
    isLost:()=>contextLost
  })
  window.__arenaMetrics.perfBudget=()=>perfBudget.stats
  if(contextLost)throw Object.assign(new Error('WebGL context lost during boot'),{code:'CONTEXT_LOST'})
  bootStage='first_frame'
  configure()
  turntable(game,()=>!session&&!ui.page)
  resize()
  if(document.fonts?.ready){
    await Promise.race([document.fonts.ready.catch(()=>null),new Promise(resolve=>setTimeout(resolve,1500))])
  }
  if(simWasmInitP)await simWasmInitP
  if(contextLost||game?.renderer?.getContext?.()?.isContextLost?.())throw Object.assign(new Error('WebGL context lost before first frame'),{code:'CONTEXT_LOST'})
  loopRunning=true
  frame(performance.now())
  bootReadyMs=Math.round(performance.now()-bootStartMs)
  clearBootStallTimer()
  telemetry.reportBootReady?.()
  bootStage='hangar'
  if(bar)bar.value=100
  requestAnimationFrame(()=>{
    if(contextLost)return
    if(game?.offscreenWorker||game?.isWebGPU)game.prepareFlightAsync?.()
    ensureScoreboardLoaded().catch(()=>{})
    preparePrograms(game.renderer,()=>!session,window,4000)
    const prewarm=()=>{
      if(contextLost||session)return
      game?.prepareFlightAsync?.()
      const warmMainHud=()=>{
        if(contextLost||session||game?.offscreenWorker||!game||!instruments)return
        try{
          const warmMe=preview.players[0]
          const warmState={...preview,flight:false,clash:true,pvp:false,airspace:null}
          instruments.draw(warmState,warmMe,game.camera,[],1/60,0,lang(),lastMainWeather||{night:0,cloud:0,rain:0,lightning:0},game.track||{active:false,index:0,finish:false},{lang:lang(),fps:60,p95:16,clean:false,safe:0,safeInsets:{top:0,right:0,bottom:0,left:0},bank:0,weapon:2,reduced:Boolean(opts.reduced),online:false})
          instruments.clear()
          if(activeGpuHud){
            if(activeGpuHud.ctx&&activeGpuHud.canvas2d){
              activeGpuHud.ctx.save?.()
              activeGpuHud.ctx.setTransform?.(1,0,0,1,0,0)
              activeGpuHud.ctx.clearRect?.(0,0,activeGpuHud.canvas2d.width||activeGpuHud.width,activeGpuHud.canvas2d.height||activeGpuHud.height)
              activeGpuHud.ctx.restore?.()
            }
            activeGpuHud.setActive(true)
            activeGpuHud.markDirty()
            activeGpuHud.syncTextures?.()
            if(activeGpuHud.surfaceTexture){
              try{game.renderer?.initTexture?.(activeGpuHud.surfaceTexture)}catch{}
            }
            activeGpuHud.setActive(false)
            game.optics?.setGlassRegions?.([])
          }else{
            const ctx2d=hudCanvas?.getContext?.('2d')
            if(ctx2d&&hudCanvas){
              ctx2d.save()
              ctx2d.setTransform(1,0,0,1,0,0)
              ctx2d.clearRect(0,0,hudCanvas.width||1,hudCanvas.height||1)
              ctx2d.restore()
            }
          }
          el('hud').hidden=true
        }catch{}
      }
      const tasks=[
        prewarmShoreStems,
        prewarmRoadCraters,
        prewarmStaticProps,
        ()=>prewarmDynamicDestructibles({includeFlight:true}),
        ...(!coarseMobile?[prewarmCombatAudioPatches]:[]),
        warmMainHud
      ]
      const runNext=(idx)=>{
        if(contextLost||session)return
        if(idx<tasks.length){
          tasks[idx]()
          setTimeout(()=>runNext(idx+1),4)
          return
        }
        simDestructiblesPrewarmed=true
        if(prewarmAudioPatches(16))setTimeout(()=>runNext(idx),8)
      }
      setTimeout(()=>runNext(0),0)
    }
    prewarm()
    el('loading').style.opacity='0'
    el('loading').ariaBusy='false'
    clearTimeout(loadFadeTimer)
    loadFadeTimer=setTimeout(()=>{
      if(contextLost)return
      el('loading').hidden=true
      if(!menuReady){menuReady=true;menu.ready()}
      telemetry.scheduleCrashUpload()
    },350)
  })
  if(window.firstPlay&&navigator.serviceWorker?.ready){
    // Backfill only startup files + active unit rig .bin (never force-download all 4 units eagerly).
    const activeUnit=isValidPlayableUnit(opts.unit)?opts.unit:0
    const startupRigs=[paths.rigs?.[0],paths.rigs?.[activeUnit]].filter(Boolean)
    const activeUnitUrl=paths.unitRigs?.[activeUnit]
    const moduleSrc=document.querySelector('script[type=module][src]')?.getAttribute('src')
    const preloads=Array.from(document.querySelectorAll('link[rel=modulepreload][href]'),link=>link.getAttribute('href')).filter(Boolean)
    const assets=[...new Set([
      ...Object.values(paths).filter(path=>typeof path==='string'),
      ...Object.values(paths.ortho||{}).map(entry=>entry?.url).filter(Boolean),
      ...startupRigs,
      ...(typeof activeUnitUrl==='string'?[activeUnitUrl]:[]),
      ...Array.from(document.querySelectorAll('link[as=font]'),link=>link.getAttribute('href')).filter(Boolean),
      ...(moduleSrc?[moduleSrc]:[]),
      ...preloads
    ])]
    navigator.serviceWorker.ready.then(reg=>reg.active?.postMessage({type:'cache-play',assets})).catch(()=>{})
  }
}
init().catch(error=>{
  clearBootStallTimer()
  recordRuntimeError(error)
  telemetry.reportBootEvent?.('boot-error',{stage:bootStage,bootMs:performance.now()-bootStartMs})
  console.error(error)
  const blocked=isContextLossBlocked(error)
  if(blocked)contextLossBlocked=true
  const lostNow=contextLost||!!game?.renderer?.getContext?.()?.isContextLost?.()
  const reason=classifyBootReason(error,{online:navigator?.onLine!==false,contextLost:lostNow})
  if(reason==='context_lost'||reason==='out_of_memory'||blocked)markLowGpuSession()
  const detail=extractBootDetail(error)
  const gate=bootGate.onInitError(reason,{hidden:document.hidden})
  if(gate.track){
    const backend=resolveBackendTag(game,autoFitProfile)
    analytics.track('boot_error',{reason,boot_stage:bootStage,...(detail&&{error_detail:detail}),...(backend&&{backend})})
    analytics.flush()
  }
  if(reason==='network_offline'&&!offlineReloadBound){
    offlineReloadBound=true
    addEventListener('online',()=>{if(!game)location.reload()},{once:true})
  }
  if(!gate.showUi)return
  const info=describeBootError(blocked?error:resolveBootDisplayError(error,reason),t,{inApp,platform:browserPlatform,persistent:startedLowGpu||blocked})
  failed(info.title,info.detail,{showBrowserEscape:inApp||blocked||reason==='webgl_unavailable'||reason==='context_lost'})
})

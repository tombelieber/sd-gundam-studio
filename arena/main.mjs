import {debrief} from './debrief.mjs'
import {lastLook,deathTimer} from './last-look.mjs'
import {preparePrograms} from './prepare-programs.mjs'
import {relayAt} from './relay.mjs'
import {modeName} from './battle-modes.mjs'
import {classifyBootReason,createBootErrorGate,describeBootError,extractBootDetail,isLowGpuSession,markLowGpuSession} from './boot-error.mjs'
import {airspace} from './airspace.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {createMatch,join,step} from './sim.mjs'
import {input} from './input.mjs'
import {audio} from './audio.mjs'
import {hud} from './hud.mjs'
import {createRoomInviteHud} from './room-invite-hud.mjs'
import {scoreboard} from './scoreboard.mjs'
import {connect} from './net.mjs'
import {cachedRegionProbe,probeRegions} from './region-probe.mjs'
import {isFlight,isPublicRoom} from './network-admission.mjs'
import {roomMode} from './battle-modes.mjs'
import {shotResponse} from './shot-response.mjs'
import {smoother} from './network-smoothing.mjs'
import {hangar,turntable} from './hangar.mjs'
import {el,t,lang,toast} from './panel.mjs'
import {cadence} from './cadence.mjs'
import {createFrameProfiler,MODE_NAMES} from './frame-profiler.mjs'
import {createTelemetryClient} from './telemetry-client.mjs'
import {createAnalyticsClient} from './analytics-client.mjs'
import {preferences} from './options.mjs'

for(const type of ['gesturestart','gesturechange']){
  document.addEventListener(type,e=>e.preventDefault(),{passive:false})
}
const paths=JSON.parse(el('paths').textContent)
const settings=preferences()
const opts=settings.value
const sound=audio()
const view=el('space')
const instruments=hud(el('hud'))
const preview=createMatch('flight')
let game,session,standings,finalTable,displayScores=false,last=0
const active=()=>!!session?.state&&!session.finished
const pilot=()=>session.state.players[session.id]
const monitor=cadence()
const profiler=createFrameProfiler()
profiler.installObservers()
const telemetry=createTelemetryClient(profiler)
const analytics=createAnalyticsClient()
window.__arenaMetrics={report:()=>profiler.report(),reset:()=>profiler.reset(),telemetry:()=>telemetry.status()}
const diagnostics={fps:0,clean:false,safe:0,hitches:0,maxSpike:0}
const modeCodeOf=cur=>!cur?0:cur.link?6:(MODE_NAMES.indexOf(cur.mode)===-1?1:MODE_NAMES.indexOf(cur.mode))
const sessionModeName=cur=>{
  if(!cur)return 'unknown'
  if(cur.link){
    const s=cur.state
    return s?.shared?(s.pvp?'pvp':'flight'):(s?.clash?'clash':s?.relay?'relay':'deck')
  }
  return cur.mode==='flight'?'solo_flight':(cur.mode||'practice')
}
const activePilotCount=state=>state?.shared?(state.activeCount??state.players.filter(p=>!p.vacant).length):(state?.players?.filter(p=>!p.vacant&&!p.bot).length||1)
const analyticsMode=m=>m===true?'relay':m===false?'deck':String(m||'unknown')
function sanitizeReason(reason){
  return String(reason||'unknown').slice(0,48).replace(/[^A-Za-z0-9._:-]/g,'_')||'unknown'
}
function emitSessionSummary(cur,reason,flushNow=false){
  if(!cur||!cur.entered||cur.summarySent)return
  cur.summarySent=true
  const rep=profiler.report()
  analytics.track('session_summary',{
    mode:sessionModeName(cur),
    multiplayer:!!cur.link,
    guest:Boolean(cur.guest),
    play_sec:Math.max(0,Math.min(86400,Math.round(cur.activeSec||0))),
    room_peak_players:Math.max(0,Math.min(100,cur.peakPlayers||1)),
    actions:Math.max(0,Math.min(10000,cur.actions||0)),
    had_freeze:(rep.freezes120??0)>0,
    leave_reason:sanitizeReason(reason)
  })
  if(flushNow)analytics.flush()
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
    region:info?.region??''
  }
}
const inviteHud=createRoomInviteHud({root:el('hudInvite'),getRoomMeta:roomMeta,onToast:toast,t,analytics})
const syncInviteHud=()=>inviteHud.sync({visible:active()&&!session.paused&&!diagnostics.clean})
const controls=input(view,{
  onIntent:input=>{
    if(session?.link&&!session.paused&&!session.finished)transmit(session,input)
  },
  onMenu:pause,
  onScore(show){
    displayScores=show
    if(show&&active()&&!session.paused)standings?.show(session.state,pilot(),false,roomMeta())
    else if(!show)standings?.hide()
  },
  onCycle(){
    toast(game.toggle()?t('Cockpit view','第一身駕駛艙'):t('External view','第三身視角'))
  },
  onCover(side){
    toast(t(['Left shield','Right shield','Both shields'],['左手盾','右手盾','雙手盾'])[side-1])
  },
  onShield(mask){
    const label=mask?t(['Left beam shield ON','Right beam shield ON','Dual beam shields ON'],['左光束盾 開啟','右光束盾 開啟','雙光束盾 開啟'])[mask-1]:t('Beam shields OFF','光束盾 關閉')
    toast(label)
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
  }
})
const menu=hangar(opts,paths,{
  launch,leave,resume,toggle:toggleHud,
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
      chart:session?.state?.flight&&session.state.airspace&&{region:session.state.airspace,pilot:pilot(),photo:game.photo}
    }
  },
  edit(key){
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

function configure(key){
  if(key==='diagnostics')session?.link?.diagnostics(opts.diagnostics&&!document.hidden)
  if(!key||key==='quality')game?.quality(opts.quality)
  if(!key||key==='volume')sound.setVolume(opts.muted?0:opts.volume)
  controls.sensitivity=opts.sensitivity
  preview.players[0].role=opts.role
}
function transmit(cur,input){
  const seq=cur.link.send(input)
  if(seq&&!cur.paused)cur.shots.sent(seq,input)
}
function disconnect(){
  session?.shots?.close()
  session?.abort.abort()
  session?.link?.close()
  controls.deactivate()
  displayScores=false
  standings?.hide()
  finalTable?.hide()
  instruments.clear()
  inviteHud.hide()
  if(game)sound.update(null,[],null,.04,game.clock+1,game.camera,null)
}
function leave(){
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
  if(history.state?.playing||history.state?.panel)history.back()
  el('quick').focus({preventScroll:true})
}
function pause(chart=false){
  if(!active()||ui.page)return
  profiler.resetGap()
  session.paused=true
  session.shots?.suspend()
  if(session.link)sound.cancelShots()
  session.pausedWeapon=controls.weapon
  session.link?.send({yaw:pilot().yaw,pitch:pilot().pitch,weapon:controls.weapon,stow:pilot().stow})
  controls.deactivate()
  inviteHud.hide()
  if(chart===true&&session.state.flight&&session.state.airspace)ui.chart()
  else ui.pause()
  sound.setVolume(opts.muted?0:opts.volume*.24)
}
function resume(){
  if(!active())return
  ui.clear()
  session.paused=false
  profiler.resetGap()
  if(!history.state?.playing)history.pushState({playing:true},'')
  const p=pilot()
  controls.activate(p.yaw,p.pitch,session.pausedWeapon??p.weapon,!!session.state.flight,p.stow,!!session.state.pvp,!!session.link)
  controls.redeploy(!p.hp)
  delete session.pausedWeapon
  configure('volume')
  sound.unlock()
  syncInviteHud()
  last=0
}
function toggleHud(){
  if(active()&&session.state.flight){
    diagnostics.clean=!diagnostics.clean
    syncInviteHud()
  }
}

function enter(){
  const p=pilot()
  if(session.mode==='flight'||session.state.shared)game.prepareFlight()
  if(session.mode==='flight'){
    session.state.airspace=freeAirspace()
    Object.assign(p,{x:185,y:18,z:24,yaw:-1.34,pitch:-.03})
  }
  if(session.mode==='circuit')game.track.start(p)
  session.entered=true
  session.entering=true
  session.peakPlayers=Math.max(session.peakPlayers||1,activePilotCount(session.state))
  el('hud').hidden=false
  standings?.dispose()
  standings=scoreboard(el('board'),lang(),{onInvite:()=>inviteHud.copy('roster')})
  el('shade').className='in-game'
  el('hangar').hidden=true
  profiler.startSession(modeCodeOf(session),game?.q??2)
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
    activeSec:0,actions:0,peakPlayers:1,milestoneSent:false,summarySent:false,entered:false,crashed:false,lastYaw:null,lastPitch:null}
  if(mode!=='online'){
    current.state=createMatch(mode==='relay'||mode==='clash'?mode:mode==='practice'?undefined:'flight')
    join(current.state,0,opts.role,opts.name)
    enter()
    return
  }
  ui.connecting(room)
  function lost(reason){
    if(session!==current||current.abort.signal.aborted)return
    if(current.entered)emitSessionSummary(current,'disconnect',true)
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
  try{
    let region=target?.region||cachedRegionProbe()?.best
    const slot=Number.isInteger(target?.slotIndex)?target.slotIndex:null
    if(!region&&isFlight(room)&&isPublicRoom(room)){
      region=(await Promise.race([
        probeRegions().catch(()=>null),
        new Promise(resolve=>setTimeout(()=>resolve(null),350))
      ]))?.best
    }
    const link=await connect({
      room,role:opts.role,binding:account.binding,region,slot,signal:current.abort.signal,onClose:lost,
      onNotice(msg){if(current===session&&msg)toast(String(msg).slice(0,160))},
      onReady(api){
        if(current!==session||current.abort.signal.aborted)return
        current.id=api.id
        current.shots=shotResponse(api.id)
        current.link=api
        api.diagnostics(opts.diagnostics&&!document.hidden)
      },
      onFrame(frame,ack){
        if(current!==session||current.abort.signal.aborted)return
        if(frame.shared)frame.airspace=current.airspace??=freeAirspace()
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
            region:region||'auto'
          })
          analytics.flush()
          enter()
        }
      }
    })
    if(current!==session||current.abort.signal.aborted)return link.close()
  }catch(error){lost(error?.message||'Connection failed')}
}

function result(state,me){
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
  finalTable=scoreboard(el('tables'),lang())
  finalTable.show(state,me,true)
  el('results').hidden=false
  el('again').focus({preventScroll:true})
}
el('again').onclick=()=>launch(session.mode,session.room)
el('back').onclick=leave

addEventListener('popstate',()=>{
  if(session){
    if(ui.page==='chart')ui.dismiss()
    else if(active()&&!ui.page)pause()
    else leave()
  }else ui.clear()
})
addEventListener('keydown',e=>{
  if(e.code==='KeyM'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&
    !e.target?.isContentEditable&&!e.target?.matches?.('input, textarea, select')&&session?.state?.flight&&session.state.airspace){
    if(ui.page==='chart')ui.dismiss()
    else if(!ui.page)pause(true)
    else if(ui.page==='pause')ui.chart(ui.pause)
  }
  if(!e.repeat&&e.code==='KeyH'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey)toggleHud()
  if(!e.repeat&&e.code==='KeyI'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&
    !e.target?.isContentEditable&&!e.target?.matches?.('input, textarea, select')&&active()&&session.link){
    inviteHud.copy('hud')
  }
  if(e.code==='Escape'&&session?.finished)leave()
})
addEventListener('blur',pause)
document.addEventListener('visibilitychange',()=>{
  bootGate.onVisibilityChange(document.hidden)
  if(document.hidden){
    if(active()&&!session.paused)telemetry.flush('session-end')
    if(active())profiler.endSession(true,'hidden')
  }else if(active()){
    profiler.startSession(modeCodeOf(session),game?.q??2)
  }
  profiler.resetGap()
  session?.link?.diagnostics(opts.diagnostics&&!document.hidden)
  if(document.hidden)pause()
  last=0
})
addEventListener('pagehide',()=>{
  if(active()){
    telemetry.flush('session-end')
    emitSessionSummary(session,'pagehide',true)
  }
  if(session)leave()
})
function resize(){
  profiler.resetGap()
  game?.resize()
  instruments.resize()
  syncInviteHud()
  diagnostics.safe=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top'))||0
  last=0
}
addEventListener('resize',resize)
visualViewport?.addEventListener('resize',resize)

function battle(dt){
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
  if(cur.link){
    transmit(cur,input)
    cur.state=cur.frames.sample(dt,input,cur.id)
  }else if(!cur.paused)step(cur.state,[input],dt)
  const {state}=cur,me=pilot()
  if(!cur.link)cur.debrief.observe(state,cur.id)
  controls.redeploy(!me.hp)
  const loss=cur.debrief.read()
  const events=cur.link?cur.events.splice(0):state.events.splice(0)
  const pan=cur.pan(loss,me.respawn,dt)
  if(!me.hp)input={...lastLook(me,loss,opts.reduced,pan),weapon:me.weapon}
  if(me.target>=0&&input.lock)controls.align(me.yaw,me.pitch)
  const spawn=events.find(e=>e.id===me.id&&e.type==='spawn')
  if(spawn){
    const zone=state.relay?relayAt(state.time).zone:null
    const yaw=state.clash||state.pvp?me.yaw:zone?Math.atan2(zone.x-spawn.x,spawn.z-zone.z):me.team?Math.PI:0
    const pitch=state.clash||state.pvp?me.pitch:0
    controls.rearm()
    controls.align(yaw,pitch)
    input.yaw=yaw;input.pitch=pitch
  }
  const view=cur.shots?.sample(state,events)
  profiler.markPhase(0)
  const weather=game.draw(state,me,events,input,dt,false,opts,view,controls.passiveShield)
  controls.aimScale=game.scope?.sensitivityScale??1
  if(opts.diagnostics&&view?.events.length)cur.link.feedback(view.events)
  sound.update(view?.state??state,view?.events??events,view?.me??me,dt,game.clock,game.camera,weather,game.cockpit||game.scope?.open>.35,game.scope?.cues,game.collapseImpulses)
  if(displayScores)standings.show(state,me,false,roomMeta())
  if(state.winner!==null)return result(state,me)
  if(cur.entered&&!cur.paused){
    const count=activePilotCount(state)
    if(count>(cur.peakPlayers||1))cur.peakPlayers=count
    if(!cur.milestoneSent&&!cur.crashed&&cur.activeSec>=60&&cur.actions>=3){
      cur.milestoneSent=true
      const rep=profiler.report()
      const smooth=(rep.freezes120??0)===0&&(rep.total?.p95??0)<=25
      analytics.track('play_milestone',{
        milestone:'engaged_60s',
        mode:sessionModeName(cur),
        multiplayer:!!cur.link,
        room_players:Math.max(1,Math.min(100,cur.peakPlayers||1)),
        smooth
      })
    }
  }
  Object.assign(diagnostics,{loss,bank:controls.bank,weapon:controls.weapon,cover:controls.cover,passiveShield:controls.passiveShield,cockpit:game.cockpit,cockpitConsole:game.console,scope:game.scope,
    reduced:opts.reduced,online:!!cur.link,scoresOpen:displayScores,worldCap:cur.link?.worldInfo?.()?.hardCap??state.players.length,quality:game.q,markers:opts.markers,hints:opts.hints,diagnostics:opts.diagnostics,
    hitches:profiler.hitches50,maxSpike:profiler.maxMs})
  instruments.draw(state,me,game.camera,events,dt,game.clock,lang(),weather,game.track,diagnostics)
  profiler.markPhase(4)
}
const bootGate=createBootErrorGate()
const CTX_RELOAD_KEY='sdGundamCtxReloadAt'
let bootStage='boot'
let contextLost=false,loopRunning=false,restoreTimer=null,resumeGraceTimer=null,loadFadeTimer=null,offlineReloadBound=false,menuReady=false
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
  if(!document.hidden&&!session?.finished&&(!last||!idle&&(playing||ms>=32))){
    const dt=last?Math.max(.001,Math.min(.1,ms/1000)):1/60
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
    }
    last=now
    const transitionFrame=profile&&!!session?.entering
    if(profile&&!transitionFrame)profiler.beginFrame(performance.now(),modeCodeOf(session),game.q)
    if(playing)battle(dt)
    else{
      const weather=game.draw(preview,preview.players[0],[],null,dt,true,opts)
      sound.update(null,[],null,dt,game.clock,game.camera,weather)
    }
    if(transitionFrame){
      session.entering=false
      profiler.resetGap()
    }else if(profile){
      profiler.endFrame(performance.now(),game.renderer.info,pilot(),game.pendingUploads?.())
      telemetry.tick(dt,true)
    }
  }
  requestAnimationFrame(frame)
}

function failed(text,detail=''){
  clearTimeout(loadFadeTimer)
  loadFadeTimer=null
  el('loading').hidden=false
  el('loading').style.opacity='1'
  el('loading').ariaBusy='false'
  el('loadLabel').textContent=text
  el('loadDetail').textContent=detail
  el('loadDetail').hidden=!detail
  el('retry').hidden=false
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
      analytics.track('boot_error',{reason:'context_lost',boot_stage:stage})
      analytics.flush()
      if(session){
        session.crashed=true
        emitSessionSummary(session,'contextlost',true)
      }
      telemetry.flush('contextlost')
    }
    if(session)leave()
    const info=describeBootError({code:'CONTEXT_LOST'},t)
    failed(info.title,info.detail)
    if(!game&&canAutoReloadContext()){
      restoreTimer=setTimeout(()=>{
        if(contextLost&&!game)location.reload()
      },2500)
      return
    }
    restoreTimer=setTimeout(()=>{
      if(contextLost){
        failed(t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'),
          t('Tap Reload to restart 3D graphics.','請按重新載入以重啟 3D 畫面。'))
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
    if(canAutoReloadContext()){location.reload();return}
    failed(t('Graphics interrupted. Reload to return.','顯示中斷。請重新載入。'),
      t('Tap Reload to restart 3D graphics.','請按重新載入以重啟 3D 畫面。'))
    return
  }
  try{
    game.recoverContext?.()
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
  const lowGpu=isLowGpuSession()
  game=await airspace(view,paths,p=>{if(bar)bar.value=p*100},profiler,stage=>{bootStage=stage},{lowGpu})
  if(contextLost)throw Object.assign(new Error('WebGL context lost during boot'),{code:'CONTEXT_LOST'})
  bootStage='first_frame'
  configure()
  turntable(game,()=>!session&&!ui.page)
  resize()
  if(document.fonts?.ready){
    await Promise.race([document.fonts.ready.catch(()=>null),new Promise(resolve=>setTimeout(resolve,1500))])
  }
  loopRunning=true
  frame(performance.now())
  bootStage='hangar'
  if(bar)bar.value=100
  requestAnimationFrame(()=>{
    if(contextLost)return
    preparePrograms(game.renderer,()=>!session,window,4000)
    const prewarm=()=>{if(!contextLost&&!session)game?.prepareFlightAsync?.()}
    if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(prewarm,{timeout:2000})
    else setTimeout(prewarm,650)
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
    // Backfill only the startup files. Neighbourhoods are cached as they stream in.
    const moduleSrc=document.querySelector('script[type=module][src]')?.getAttribute('src')
    const assets=[
      ...Object.values(paths).filter(path=>typeof path==='string'),
      ...Object.values(paths.ortho||{}).map(entry=>entry?.url).filter(Boolean),
      ...(paths.rigs||[]).filter(Boolean),
      ...Array.from(document.querySelectorAll('link[as=font]'),link=>link.getAttribute('href')).filter(Boolean),
      ...(moduleSrc?[moduleSrc]:[])
    ]
    navigator.serviceWorker.ready.then(reg=>reg.active?.postMessage({type:'cache-play',assets})).catch(()=>{})
  }
}
init().catch(error=>{
  console.error(error)
  const reason=classifyBootReason(error,{online:navigator?.onLine!==false})
  if(reason==='context_lost'||reason==='out_of_memory')markLowGpuSession()
  const detail=extractBootDetail(error)
  const gate=bootGate.onInitError(reason,{hidden:document.hidden})
  if(gate.track){
    analytics.track('boot_error',{reason,boot_stage:bootStage,...(detail&&{error_detail:detail})})
    analytics.flush()
  }
  if(reason==='network_offline'&&!offlineReloadBound){
    offlineReloadBound=true
    addEventListener('online',()=>{if(!game)location.reload()},{once:true})
  }
  if(!gate.showUi)return
  const info=describeBootError(resolveBootDisplayError(error,reason),t)
  failed(info.title,info.detail)
})

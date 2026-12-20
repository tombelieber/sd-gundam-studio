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
import {createRoomChat} from './room-chat.mjs'
import {formatRoomMeta,shouldShowStandings} from './room-roster.mjs'
import {createCommWheel} from './comm-wheel.mjs'
import {createMapZoom,mapLimitsForState,hitTestStop} from './map-zoom.mjs'
import {stops as flightStops} from './flight-stops.mjs'
import {EMOTE_DURATION_MS} from './network-wire.mjs'
import {scoreboard} from './scoreboard.mjs'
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
const hudCanvas=el('hud')
const mapZoom=createMapZoom()
const instruments=hud(hudCanvas,mapZoom)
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
let game,session,standings,finalTable,displayScores=false,scoreInteractive=false,last=0,localChatSeq=0
const mapPointers=new Map()
const active=()=>!!session?.state&&!session.finished
const pilot=()=>session.state.players[session.id]
const monitor=cadence()
const profiler=createFrameProfiler()
profiler.installObservers()
const telemetry=createTelemetryClient(profiler)
const analytics=createAnalyticsClient()
window.__arenaMetrics={report:()=>profiler.report(),reset:()=>profiler.reset(),telemetry:()=>telemetry.status()}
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
const activePilotCount=state=>state?.shared?(state.activeCount??state.players.filter(p=>!p.vacant).length):(state?.players?.filter(p=>!p.vacant&&!p.bot).length||1)
const analyticsMode=m=>m===true?'relay':m===false?'deck':String(m||'unknown')
function sanitizeReason(reason){
  return String(reason||'unknown').slice(0,48).replace(/[^A-Za-z0-9._:-]/g,'_')||'unknown'
}
function emitSessionSummary(cur,reason,flushNow=false,disconnectReason=null){
  if(!cur||!cur.entered||cur.summarySent)return
  cur.summarySent=true
  const rep=profiler.report()
  const props={
    mode:sessionModeName(cur),
    multiplayer:cur.mode==='online',
    guest:Boolean(cur.guest),
    play_sec:Math.max(0,Math.min(86400,Math.round(cur.activeSec||0))),
    room_peak_players:Math.max(0,Math.min(100,cur.peakPlayers||1)),
    actions:Math.max(0,Math.min(10000,cur.actions||0)),
    had_freeze:(rep.freezes120??0)>0,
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
const inviteHud=createRoomInviteHud({root:el('hudInvite'),getRoomMeta:roomMeta,getSafeInsets:readSafeInsets,onToast:toast,t,analytics})
const syncInviteHud=()=>inviteHud.sync({visible:active()&&!session.paused&&!diagnostics.clean&&!mapZoom.open&&!roomChat?.isOpen?.()&&!scoreInteractive})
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
function triggerEmote(emoteId,extra=null){
  if(!active()||session.paused)return false
  const me=pilot()
  if(!me)return false
  const now=performance.now()
  const ultPct=Math.max(0,Math.min(100,Math.round(extra?.ultPct??me.sp??0)))
  const payloadExtra=emoteId==='ult'?{ultPct}:null
  session.localEmote={emote:emoteId,extra:payloadExtra,startedAt:now,until:now+EMOTE_DURATION_MS}
  me.emote=emoteId
  me.emoteExtra=payloadExtra
  me.emoteUntil=now+EMOTE_DURATION_MS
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
const controls=input(view,{
  onIntent:input=>{
    if(session?.link&&!session.paused&&!session.finished)transmit(session,input)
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
    toast(game.toggle()?t('Cockpit view','第一身駕駛艙'):t('External view','第三身視角'))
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
  setReconnectUi(null)
  session?.reconnector?.cancel()
  session?.shots?.close()
  session?.abort.abort()
  session?.pendingLink?.close()
  session?.link?.close()
  if(session){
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
function toggleHud(){
  if(active()&&session.state.flight){
    diagnostics.clean=!diagnostics.clean
    roomChat.setVisible(!diagnostics.clean)
    commWheel.setVisible(!diagnostics.clean)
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
  standings=scoreboard(el('board'),uiLang(),{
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
  roomChat.pushSystem(t('Enter: Room chat · Hold C: Comm wheel · M: Radar map','Enter 房間對話 · 長按 C 動作指令輪 · M 戰術雷達地圖'))
  commWheel.setLang(uiLang())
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
    notifiedOvertime:false,activeSec:0,actions:0,peakPlayers:1,milestoneSent:false,summarySent:false,entered:false,crashed:false,lastYaw:null,lastPitch:null,
    reconnectCount:0,reconnecting:false,pendingLink:null,reconnector:null}
  if(mode!=='online'){
    current.state=createMatch(mode==='relay'||mode==='clash'?mode:mode==='practice'?undefined:'flight')
    join(current.state,0,opts.role,opts.name)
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
      room,role:opts.role,binding:account.binding,region:activeRegion||undefined,slot:useSlot,signal:current.abort.signal,
      onClose:onSocketClose,
      onNotice(msg){
        if(current!==session||!msg)return
        const clean=String(msg).slice(0,160)
        toast(clean)
        if(current.entered)roomChat.pushRoomEvent({event:'notice',text:clean})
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
  finalTable=scoreboard(el('tables'),uiLang())
  finalTable.show(state,me,true)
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
    if(e.code==='Enter'||e.code==='NumpadEnter'||e.code==='KeyC'||e.code==='KeyQ'||e.code==='KeyE'||e.code==='KeyF'||e.code==='Space'||e.code==='Tab'){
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
  if(!e.repeat&&e.code==='KeyI'&&!ui.page&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&
    !typing&&active()&&session.link&&!mapZoom.open){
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
  diagnostics.safeInsets=readSafeInsets()
  diagnostics.safe=diagnostics.safeInsets.top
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
  }else if(cur.mode!=='online'&&!cur.paused)step(cur.state,[input],dt)
  const {state}=cur,me=pilot()
  const nowMs=performance.now()
  if(cur.localEmote){
    if(nowMs>=cur.localEmote.until||!me.hp){
      cur.localEmote=null
      if(!cur.link){
        me.emote=null;me.emoteUntil=0;me.emoteElapsed=0;me.emoteExtra=null
      }
    }else if(!me.emote){
      me.emote=cur.localEmote.emote
      me.emoteExtra=cur.localEmote.extra
      me.emoteUntil=cur.localEmote.until
      me.emoteElapsed=Math.max(0,(nowMs-cur.localEmote.startedAt)/1000)
    }
  }
  for(let i=0;i<state.players.length;i++){
    const p=state.players[i]
    if(!p||p.vacant||!p.emote)continue
    if(p.emoteUntil>0){
      if(nowMs>=p.emoteUntil){
        p.emote=null;p.emoteUntil=0;p.emoteElapsed=0;p.emoteExtra=null
      }else{
        p.emoteElapsed=Math.max(0,(EMOTE_DURATION_MS-(p.emoteUntil-nowMs))/1000)
      }
    }
  }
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
    if(scoreInteractive)controls.setScoreInteractive(true)
    cur.link?.sendShield?.(0)
    controls.align(yaw,pitch)
    input.yaw=yaw;input.pitch=pitch
  }
  const view=cur.shots?.sample(state,events)
  profiler.markPhase(0)
  const weather=game.draw(state,me,events,input,dt,false,opts,view,controls.passiveShield)
  controls.aimScale=game.scope?.sensitivityScale??1
  if(opts.diagnostics&&view?.events.length)cur.link?.feedback(view.events)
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
        multiplayer:cur.mode==='online',
        room_players:Math.max(1,Math.min(100,cur.peakPlayers||1)),
        smooth
      })
    }
  }
  Object.assign(diagnostics,{loss,bank:controls.bank,weapon:controls.weapon,cover:controls.cover,passiveShield:controls.passiveShield,cockpit:game.cockpit,cockpitConsole:game.console,scope:game.scope,
    reduced:opts.reduced,online:!!cur.link,room:roomMeta(),photo:game.photo,scoresOpen:displayScores,worldCap:cur.link?.worldInfo?.()?.hardCap??state.players.length,quality:game.q,markers:opts.markers,hints:opts.hints,diagnostics:opts.diagnostics,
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

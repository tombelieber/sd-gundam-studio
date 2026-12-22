import {drawDebrief} from './debrief-card.mjs'
import { Vector3 } from 'three'
import { course, drawCourse } from './waypoint.mjs'
import {targeting} from './targeting.mjs'
import {drawSniperPrompt,drawSniperScope} from './sniper-scope.mjs'
import {flightWarning} from './flight-warning.mjs'
import {matchLimits} from './flight-limits.mjs'
import {radar,createMapZoom,mapLimitsForState} from './radar.mjs'
import {landmarks} from './landmarks.mjs'
import {plate,glass,type,armor,clock,hints,metrics,blue,red,ink,gold} from './instruments.mjs'
import {weapons,compact,ultRing} from './weapon-readout.mjs'
import {drawCompass,drawTopControls,drawKillFeed,drawLowHpVignette,drawUltCallout,drawUltVignette,drawUltBanner,drawOverdriveVignette,drawShieldLowFlicker,drawMiniRoster,drawAutoHealBadge,drawShieldStatusPill,drawDragoonModeBadge,drawWeaponModeBadge,collectOverheadEmotes,drawOverheadEmotes} from './hud-tactical.mjs'
import {drawCreatorWatermark} from './creator-watermark.mjs'
import {isZhLocale,normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'
import {extractGlassRegions} from './hud-glass-regions.mjs'

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
// Leave the lower central console unobstructed by hints or the touch strip.
const consoleTop=.778
const v=new Vector3()
const chosenScratch={x:0,y:0,b:null}
const labelWidthCache=new Map()
const titles={
  ifc:['Two IFC','國際金融中心二期'],icc:['ICC','環球貿易廣場'],bank:['Bank of China Tower','中銀大廈'],
  centre:['The Center','中環中心'],plaza:['Central Plaza','中環廣場'],convention:['HKCEC','香港會議展覽中心'],
  clock:['Clock Tower','尖沙咀鐘樓'],museum:['Space Museum','香港太空館'],hsbc:['HSBC Main Building','滙豐總行大廈'],
  k11:['Victoria Dockside','尖沙咀海濱'],wheel:['Observation Wheel','香港摩天輪'],hopewell:['Hopewell Centre','合和中心']
}
function bearing(g,w,h,p,cam,zh){
  const code=typeof zh==='string'?(normalizeLocale(zh)||'en'):(zh?'zh-HK':'en')
  const isZh=isZhLocale(code)
  let aim=.26,hasChosen=false
  for(const b of landmarks){
    v.set(b.x,b.h+1,b.z).project(cam)
    const r=Math.hypot(v.x,v.y*.63)
    if(v.z>0&&v.z<1&&r<aim){
      aim=r
      chosenScratch.x=v.x;chosenScratch.y=v.y;chosenScratch.b=b
      hasChosen=true
    }
  }
  if(!hasChosen)return
  const {x,y,b}=chosenScratch
  const d=Math.round(Math.hypot(p.x-b.x,p.y-b.h,p.z-b.z)*5)
  const cx=(x+1)*w/2,cy=(1-y)*h/2
  const offset=cy>h/2?55:-53
  g.save()
  g.globalAlpha=clamp((.26-aim)*14,0,1)
  g.strokeStyle=blue;g.lineWidth=1.5
  g.beginPath();g.moveTo(cx,cy);g.lineTo(cx,cy+offset);g.stroke()
  plate(g,cx-2,cy-2,4,4,blue,0)
  const title=translate(titles[b.key][0],titles[b.key][1],code)
  const label=(isZh||code==='en'?title:title)+'   '+d+' m'
  g.font='700 15px Drive, "PingFang HK", sans-serif'
  let measured=labelWidthCache.get(label)
  if(measured===undefined){
    measured=g.measureText(label).width
    if(labelWidthCache.size>=64)labelWidthCache.clear()
    labelWidthCache.set(label,measured)
  }
  const len=Math.min(w*.72,measured+23)
  glass(g,cx-len/2,cy+offset-14,len,27,13.5,'rgba(6,20,34,0.68)','rgba(148,228,255,0.28)',false)
  type(g,label,cx,cy+offset,15,blue,'center',len-14)
  g.restore()
}
// Subtle ~2% curved outer visor edge framing when in 1st-person Holo-Visor mode.
function drawHoloVisorEdges(g,w,h){
  if(!g.quadraticCurveTo)return
  g.save()
  const edge=Math.max(12,Math.min(26,w*0.018))
  for(const side of [-1,1]){
    const x0=side<0?0:w
    const xi=side<0?edge:w-edge
    g.beginPath()
    g.moveTo(x0,h*0.18)
    g.lineTo(xi,h*0.24)
    g.quadraticCurveTo(xi+side*6,h*0.5,xi,h*0.76)
    g.lineTo(x0,h*0.82)
    g.closePath()
    g.fillStyle='rgba(8,16,26,0.46)'
    g.fill()
    g.strokeStyle='rgba(148,224,255,0.22)'
    g.lineWidth=1.2
    g.stroke()
  }
  g.restore()
}

// Marvel Rivals-inspired curved peripheral reticle arcs:
// Left ice-blue arc = Shield status/energy, Right gold arc = Boost / Ammo gauge.
function drawReticleArcs(g,w,h,p,opts,zh){
  if(!g.arc||w<670||h<460)return
  const cx=w/2,cy=h/2
  const r=Math.round(clamp(Math.min(w,h)*0.155,96,154))
  const span=0.56
  const segs=8,gap=0.025
  const segSpan=(span*2-gap*(segs-1))/segs
  g.save()

  // Left arc: Shield (ice-blue, bright when passive F or active front brace E is on)
  const braceActive=p.guard>0
  const passiveActive=(opts?.passiveShield||0)>0
  const shieldActive=braceActive||passiveActive
  const shieldFill=shieldActive?Math.max(0.25,(p.boost??100)/100):((p.shield??0)>0?1:0.35)
  const shieldFilled=Math.round(shieldFill*segs)
  for(let i=0;i<segs;i++){
    const a0=Math.PI-span+i*(segSpan+gap)
    const a1=a0+segSpan
    const lit=i<shieldFilled
    g.beginPath()
    g.arc(cx,cy,r,a0,a1)
    g.strokeStyle=lit
      ?(braceActive?'rgba(140,245,255,0.96)':passiveActive?'rgba(110,224,255,0.78)':'rgba(130,210,248,0.42)')
      :'rgba(140,180,210,0.16)'
    g.lineWidth=shieldActive&&lit?5.5:4
    g.stroke()
  }
  const code=typeof zh==='string'?(normalizeLocale(zh)||'en'):(zh?'zh-HK':'en')
  const sLabel=braceActive
    ?translate('FRONT BLOCK','正面格擋',code)
    :passiveActive
      ?translate('SHIELD ON','光束盾 ON',code)
      :translate('SHIELD','盾牌',code)
  type(g,sLabel,cx-r-14,cy,10.5,shieldActive?blue:'rgba(188,218,234,0.64)','right',72)

  // Right arc: Boost / Ammo (warm gold)
  const boostFrac=clamp((p.boost??100)/100,0,1)
  const boostFilled=Math.round(boostFrac*segs)
  for(let i=0;i<segs;i++){
    const a1=span-i*(segSpan+gap)
    const a0=a1-segSpan
    const lit=i<boostFilled
    g.beginPath()
    g.arc(cx,cy,r,a0,a1)
    g.strokeStyle=lit
      ?(boostFrac<0.25?'rgba(255,112,86,0.88)':'rgba(255,208,108,0.78)')
      :'rgba(255,212,120,0.15)'
    g.lineWidth=lit?5:4
    g.stroke()
  }
  type(g,translate('BOOST / AMMO','推進 / 彈藥',code),cx+r+14,cy,10.5,'rgba(255,218,136,0.76)','left',96)
  g.restore()
}

// Overwatch-clean box-free bottom-left telemetry + segmented HP/Armor bar.
function velocity(g,p,weather,zh){
  const km=Math.round(Math.hypot(p.vx,p.vy,p.vz)*18)
  const alt=Math.round(5*(p.y+3))
  type(g,String(km),2,-84,30,'#f6fdff','left',72,true)
  type(g,'km/h',km>=100?68:km>=10?48:30,-81,13,'rgba(220,238,250,0.86)','left')
  type(g,alt+' m',2,-54,24,'#f6fdff','left',96,true)
  const hp=Math.max(0,Math.round(p.hp||0)),maxHp=Math.max(1,Math.round(p.maxHp||300))
  type(g,'HP',2,-30,13,'rgba(218,238,250,0.82)','left',28)
  type(g,String(hp),28,-31,20,'#f6fdff','left',56,true)
  type(g,'/ '+maxHp,hp>=100?74:58,-30,13,'rgba(210,232,248,0.75)','left',54)
  // Overwatch segmented white + cyan armor blocks
  const segs=12,bw=14,gap=3,bh=13,by=-16
  const filled=Math.ceil((hp/maxHp)*segs)
  for(let i=0;i<segs;i++){
    const x=i*(bw+gap)
    const isCyan=i>=7
    const col=i<filled?(isCyan?'rgba(93,232,255,0.92)':'rgba(246,253,255,0.95)'):'rgba(255,255,255,0.16)'
    plate(g,x,by,bw,bh,col,3)
  }
}
const fit=(g,x,y,s,draw)=>{
  g.save()
  g.translate(x,y)
  g.scale(s,s)
  draw()
  g.restore()
}
// Measure the live touch deck once per layout. Insets and the six controls
// both affect the gap available for instrumentation on iPads and phones.
function touchLayout(w,h,cockpit){
  if(typeof document==='undefined')return {left:0,x:w/2,y:h-245,s:Math.min(1,(w-24)/300)}
  const rect=name=>document.querySelector('.pilot-controls .pilot-'+name)?.getBoundingClientRect()
  const tools=rect('tools'), keys=rect('weapons'),fire=rect('actions'),guard=rect('defense')
  const left=tools?.top<55?tools.right+7:0
  if(!keys?.width||!fire?.width||!guard?.width)return {left,x:w/2,y:h-245,s:Math.min(1,(w-24)/300)}
  const middle=(guard.right+fire.left)/2, span=fire.left-guard.right-18
  const slim=span<190||w<553
  const s=slim?Math.min(1,(w-26)/296):Math.min(1.15,span/296)
  const bottom=Math.min(slim?fire.top-6:keys.top-10,cockpit?h*consoleTop:h)
  const x=slim?w/2:middle
  let y=bottom-41*s
  if(y<h*.56&&h<500)y=80
  return { left, x, y, s, tools, keys, fire, guard, stick: rect('stick') }
}
// In short portrait view the right thumb reaches the usual radar lane.
// Use the space beside the clock, using the measured button position.
export function radarLayout(w,h,pad,safe,touch,flight,guard,safeRight=0){
  let radius=Math.round(clamp(Math.min(w*.052,h*.083),35,88))
  const below=(w<510||touch&&(w<640||h>w))&&!flight
  let top=Math.max(pad,below?80:0)+safe
  const rX=w-pad-safeRight-radius
  if(guard&&guard.width&&guard.right>rX-radius-5&&guard.top<top+radius*2+5){
    top=Math.max(safe,Math.min(safe+pad,guard.top-65))
    radius=Math.min(radius,Math.max(1,Math.floor((guard.top-5-top)*.5)))
  }
  return {rX,rY:top+radius,radius,right:top-safe>65?w-safeRight-8:rX-radius-8}
}

export function hud(canvas,mapZoom=createMapZoom(),hudOpts=null){
  const gpuHud=hudOpts?.gpuHud||(canvas?.canvas2d&&canvas?.ctx?canvas:null)
  const surface=gpuHud?.canvas2d||canvas
  const g=gpuHud?.ctx||surface?.getContext?.('2d')
  if(g&&surface&&!g.canvas){try{g.canvas=surface}catch{}}
  const sights=targeting(),map=radar()
  const feed=[]
  const glassLayoutScratch={
    topControls:null,compass:null,clock:null,minimap:null,
    miniRoster:null,armor:null,weapons:null,shieldPill:null,dragoonBadge:null,hints:null
  }
  const lastGlassRegions=[]
  let glassRegionsDirty=false,glassW=0,glassH=0
  let joined,layout,trail=1,viewW=0,viewH=0,prevSp=0,ultReadyAt=-Infinity,ultCastAt=-Infinity,prevRoomCount=0,rosterPulseAt=-Infinity,prevWeapon=0,sniperEquipAt=-Infinity,sniperUsed=false
  let tracking = null
  let lastFullMapViewport = null
  function resetGlassLayout(){
    if(!gpuHud)return
    glassLayoutScratch.topControls=null
    glassLayoutScratch.compass=null
    glassLayoutScratch.clock=null
    glassLayoutScratch.minimap=null
    glassLayoutScratch.miniRoster=null
    glassLayoutScratch.armor=null
    glassLayoutScratch.weapons=null
    glassLayoutScratch.shieldPill=null
    glassLayoutScratch.dragoonBadge=null
    glassLayoutScratch.hints=null
  }
  function resize(){
    layout=undefined
    const rawDpr=hudOpts?.dpr??(typeof globalThis.devicePixelRatio==='number'?globalThis.devicePixelRatio:1)
    const isTouchFallback=!gpuHud&&(hudOpts?.touch||(typeof document!=='undefined'&&document.documentElement?.classList?.contains('pilot-touch')))
    const dprCap=isTouchFallback?1.5:2
    const d=Math.min(dprCap,Math.max(0.5,rawDpr||1))
    const cw=Math.max(1,(gpuHud?gpuHud.width:0)||(typeof globalThis.innerWidth==='number'?globalThis.innerWidth:0)||surface?.clientWidth||surface?.width||1)
    const ch=Math.max(1,(gpuHud?gpuHud.height:0)||(typeof globalThis.innerHeight==='number'?globalThis.innerHeight:0)||surface?.clientHeight||surface?.height||1)
    viewW=cw;viewH=ch
    if(gpuHud){
      if(gpuHud.width!==cw||gpuHud.height!==ch||gpuHud.dpr!==d)gpuHud.resize(cw,ch,d)
      else g?.setTransform?.(d,0,0,d,0,0)
    }else{
      const w=Math.round(cw*d),h=Math.round(ch*d)
      if(surface.width!==w)surface.width=w
      if(surface.height!==h)surface.height=h
      g?.setTransform?.(d,0,0,d,0,0)
    }
    if(g)g.textBaseline='middle'
    gpuHud?.markDirty?.()
  }
  function clear(){
    feed.length=0
    sights.clear()
    mapZoom.closeMap()
    lastFullMapViewport = null
    resetGlassLayout()
    lastGlassRegions.length=0
    if(canvas&&'hidden' in canvas)canvas.hidden=true
    trail=1
    joined=layout=undefined
    prevSp=0
    ultReadyAt=-Infinity
    ultCastAt=-Infinity
    prevRoomCount=0
    rosterPulseAt=-Infinity
    prevWeapon=0
    sniperEquipAt=-Infinity
    sniperUsed=false
    tracking = null
    gpuHud?.markDirty?.()
  }
  resize()
  function draw(state,me,camera,events,dt,t,lang,weather,track,opts){
    const w=viewW||surface?.clientWidth||surface?.width||1,h=viewH||surface?.clientHeight||surface?.height||1
    const code=normalizeLocale(lang)||'en'
    const zh=isZhLocale(code), flight=state.flight
    const touch=opts?.touch!==undefined?Boolean(opts.touch):(hudOpts?.touch!==undefined?Boolean(hudOpts.touch):(typeof document!=='undefined'&&document.documentElement.classList.contains('pilot-touch')))
    const small=w<670||h<460
    const scale=clamp(Math.min(w/1220,h/760),.76,1.25)
    const pad=Math.round(clamp(Math.min(h,w)*.037,12,52))
    const tall=w<640||h>w
    joined??=t
    const age=t-joined
    const cruising=flight&&!state.pvp
    resetGlassLayout()
    mapZoom.step(dt,!!opts.reduced,mapZoom.lastLayout?.viewport,mapLimitsForState(state,me))
    if(!me.hp){ultReadyAt=-Infinity;ultCastAt=-Infinity;prevSp=0}
    else{
      if(!cruising&&prevSp<100&&me.sp>=100)ultReadyAt=t
      else if(me.sp<100)ultReadyAt=-Infinity
      prevSp=me.sp
      for(const ev of events){
        if(ev?.type==='ultCharge'&&ev.id===me.id){ultCastAt=t;ultReadyAt=-Infinity}
      }
    }
    g.clearRect(0,0,w,h)
    const stop = me.hp ? course(state, track.active) : null
    const insets=opts?.safeInsets||null
    const safe=Number.isFinite(insets?.top)?insets.top:(opts?.safe||0)
    const safeRight=Number.isFinite(insets?.right)?insets.right:0
    const safeLeft=Number.isFinite(insets?.left)?insets.left:0
    const safeBottom=Number.isFinite(insets?.bottom)?insets.bottom:0
    if(opts.clean&&(flight||opts.replay)){
      if(mapZoom.open){
        const res=map.drawFullMap(g,state,me,w,h,mapZoom,code,{now:t,safe,safeLeft,safeRight,safeBottom,stop,photo:opts.photo,reduced:!!opts.reduced,touch})
        lastFullMapViewport=res?.viewport??null
      }else{
        lastFullMapViewport=null
        drawCreatorWatermark(g,w,h,code,{touch,clean:true,safeBottom})
      }
      lastGlassRegions.length=0
      gpuHud?.markDirty?.()
      return
    }
    if(opts.replay){
      if(!opts.freeCam)sights.draw(g,state,me,camera,events,dt,t,lang,opts)
      for(const e of events){
        if(e.type!=='kill')continue
        const killer=state.players[e.id],victim=state.players[e.target]
        if(!killer||!victim)continue
        feed.unshift({name:killer.name,target:victim.name,team:killer.team,killerId:e.id,victimId:e.target,weapon:e.weapon||killer.weapon||2,killerRole:killer.role??0,t})
        feed.length=Math.min(4,feed.length)
      }
      while(feed.length&&feed.at(-1).t<t-4.5)feed.pop()
      g.save()
      g.textBaseline='middle'
      if(!small&&feed.length)drawKillFeed(g,feed,pad,Math.max(132,pad+safe+116),me,state,t,code)
      g.restore()
      lastGlassRegions.length=0
      gpuHud?.markDirty?.()
      return
    }
    const scoped = Boolean(opts.scope && opts.scope.open > 0.45)
    if (scoped) sniperUsed = true
    const curWeapon = opts.weapon ?? me.weapon
    if (curWeapon !== prevWeapon) {
      if (curWeapon === 5) sniperEquipAt = t
      prevWeapon = curWeapon
    }
    if(opts.cockpit&&!opts.cockpitConsole&&!scoped)drawHoloVisorEdges(g,w,h)
    if(me.hp>0&&!cruising){
      // At most 1 danger vignette + 1 mode aura pass (cuts 4x stacked full-viewport radial fills to <=2x).
      if(me.hp/me.maxHp<=0.25)drawLowHpVignette(g,w,h,me.hp,me.maxHp,t,opts.reduced)
      else drawShieldLowFlicker(g,w,h,me,t,opts.reduced)
      if(!drawUltVignette(g,w,h,me,t,ultCastAt>=0?t-ultCastAt:-1,opts.reduced)){
        drawOverdriveVignette(g,w,h,me,t,opts.reduced)
      }
    }
    sights.draw(g,state,me,camera,events,dt,t,code,opts)
    let hasOverheadEmote=false
    for(let i=0;i<state.players.length;i++){if(state.players[i]?.emote){hasOverheadEmote=true;break}}
    if(hasOverheadEmote){
      const overheadEmotes=collectOverheadEmotes(state.players,camera,w,h,performance.now(),{meId:me.id,zh:code})
      if(overheadEmotes.length)drawOverheadEmotes(g,overheadEmotes,w,h,t,code)
    }
    if(!touch)layout=null
    else if(!layout||layout.cockpit!==opts.cockpit||(!layout.keys&&me.hp)){
      layout={...touchLayout(w,h,opts.cockpit),cockpit:opts.cockpit}
    }
    if(me.hp>0&&opts.scope?.open>0.02)drawSniperScope(g,w,h,opts.scope,me,t,code,opts.reduced,touch,layout)
    else if(me.hp>0&&curWeapon===5&&!me.stow&&!me.guard&&!sniperUsed){
      const since = t - sniperEquipAt
      if (since >= 0 && since < 6.5) {
        const a = Math.min(1, since / 0.25) * Math.min(1, (6.5 - since) / 0.8)
        drawSniperPrompt(g, w, h, a, code, touch, !!opts.reduced, t)
      }
    }
    if(me.hp>0&&opts.cockpit&&!touch&&!scoped)drawReticleArcs(g,w,h,me,opts,code)
    track.draw(g,code)
    if (!stop && flight && !track.active && opts.markers) bearing(g, w, h, me, camera, code)
    g.save()
    g.textBaseline='middle'
    const {rX,rY,radius,right}=radarLayout(w,h,pad,safe,touch,flight,layout?.guard,safeRight)
    if (!track.active || w > 610) {
      map.draw(g, state, me, rX, rY, radius, me.yaw, code, stop, {now:t,mapZoom,reduced:!!opts.reduced})
      if(gpuHud)glassLayoutScratch.minimap={x:rX-radius,y:rY-radius,w:radius*2,h:radius*2,radius}
    }
    let miniRosterBox = null
    if (opts.online) {
      let curCount = state.flight ? state.activeCount : undefined
      if (curCount == null) {
        curCount = 0
        for (let i = 0; i < state.players.length; i++) {
          const p = state.players[i]
          if (p && !p.vacant && (state.flight || !p.bot)) curCount++
        }
      }
      if (prevRoomCount > 0 && curCount > prevRoomCount) rosterPulseAt = t
      prevRoomCount = curCount
      if (!opts.scoresOpen && me.hp > 0) {
        const pulseAge = t - rosterPulseAt
        const pulse = opts.reduced || !(pulseAge >= 0 && pulseAge < 1.8) ? 0 : 1 - pulseAge / 1.8
        const miniRight = rX + radius
        const miniTop = (!track.active || w > 610) ? rY + radius + (small ? 7 : 10) : pad + safe
        let miniMaxBottom = touch
          ? h - pad - safeBottom - 54
          : (opts.cockpit && opts.cockpitConsole ? h * consoleTop - 10 : h - pad - safeBottom - 108 * scale)
        if (touch) {
          const laneLeft = miniRight - (w < 360 ? 128 : 164)
          for (const rect of [layout?.guard, layout?.fire, layout?.keys]) {
            if (rect?.width && rect.right > laneLeft && rect.top > miniTop) {
              miniMaxBottom = Math.min(miniMaxBottom, rect.top - 8)
            }
          }
        }
        miniRosterBox = drawMiniRoster(g, miniRight, miniTop, miniMaxBottom, w, state, me, opts, code, touch, pulse)
        if(gpuHud&&miniRosterBox)glassLayoutScratch.miniRoster={left:miniRosterBox.left,top:miniRosterBox.top,right:miniRosterBox.right,bottom:miniRosterBox.bottom,radius:12}
      }
    } else {
      prevRoomCount = 0
      rosterPulseAt = -Infinity
    }
    const left=touch?Math.max(8+safeLeft,layout.left):w<530?safeLeft:pad+safeLeft+106
    const gauge=Math.min(scale,(right-left)/328)
    const cx=clamp(w/2,left+164*gauge,right-164*gauge)
    let compassBox=null
    if(!flight){
      const clockTop=Math.min(22,h*.022)+safe
      fit(g,cx,clockTop,gauge,()=>clock(g,state,me,code))
      if(gpuHud)glassLayoutScratch.clock={x:cx-159*gauge,y:clockTop,w:318*gauge,h:38*gauge,radius:12*gauge}
    }else if(!touch||right-left>=220){
      compassBox=drawCompass(g,cx,Math.min(18,h*.02)+safe,clamp(Math.min(w*.28,right-left-24),0,340),me.yaw,code,stop,me)
      if(gpuHud&&compassBox)glassLayoutScratch.compass={left:compassBox.left,top:compassBox.top,right:compassBox.right,bottom:compassBox.bottom,radius:10}
    }
    const clockX=flight?(compassBox?compassBox.left-8:right):cx-164*gauge
    const menuY=(clockX<pad+safeLeft+98?80:pad)+safe
    const ctrl=!touch?drawTopControls(g,pad+safeLeft,menuY,opts,state,code,w<1100):{width:0,height:0}
    if(gpuHud&&!touch&&ctrl.width>0)glassLayoutScratch.topControls={x:pad+safeLeft,y:menuY,w:ctrl.width,h:ctrl.height,radius:ctrl.height/2}
    const meterX=touch?Math.max(left+3,pad+safeLeft):pad+safeLeft+ctrl.width+10
    const inline=!touch?clockX>=meterX+150&&menuY===pad+safe:clockX>=Math.max(left+3,pad+safeLeft)+151
    const rightCompassGap=touch&&flight&&compassBox&&!inline?(right-(compassBox.right+8)):0
    const rightInline=rightCompassGap>=112
    const rightInlineScale=rightInline?Math.min(1,rightCompassGap/152):1
    const tools=layout?.tools
    const vertical=tools&&tools.height>100
    const x=rightInline?(compassBox.right+8):vertical?tools.right+8:inline?meterX:pad+safeLeft
    const y=(inline||rightInline)?pad+safe:touch?vertical?78+safe:tools?.bottom+6||90:menuY+ctrl.height+6
    // The short landscape deck reserves a gap below the stick, beside the weapon row.
    const dock=layout?.keys&&w>h&&w<553?Math.min(.9,(layout.keys.left-pad-safeLeft-5)/150):0
    if(dock>0)fit(g,pad+safeLeft,layout.keys.bottom-(opts.diagnostics?52:27)*dock,dock,()=>metrics(g,0,0,state,opts,code,code))
    else if(rightInline&&rightInlineScale<0.995)fit(g,x,y,rightInlineScale,()=>metrics(g,0,0,state,opts,code,code))
    else metrics(g,x,y,state,opts,code,code)
    const feedY=Math.max((inline||rightInline)?menuY+ctrl.height+10:y+(opts.diagnostics?58:32),60+safe)
    for(const e of events){
      if(e.type!=='kill')continue
      const killer=state.players[e.id],victim=state.players[e.target]
      if(!killer||!victim)continue
      feed.unshift({name:killer.name,target:victim.name,team:killer.team,killerId:e.id,victimId:e.target,weapon:e.weapon||killer.weapon||2,killerRole:killer.role??0,t})
      feed.length=Math.min(4,feed.length)
    }
    while(feed.length&&feed.at(-1).t<t-4.5)feed.pop()
    const compactFeed=small||(touch&&tall)
    drawKillFeed(g,feed,pad+safeLeft,compactFeed?feedY+2:feedY,me,state,t,code,{compact:compactFeed,maxRows:compactFeed?2:4,maxWidth:compactFeed?Math.min(220,w-pad*2-safeLeft-safeRight-12):252})
    if (!me.hp) {
      g.fillStyle = '#130e1c40'
      g.fillRect(0, 0, w, h)
      drawDebrief(g, w, h, me.respawn, opts.loss, code, touch)
      if (mapZoom.open) {
        const res = map.drawFullMap(g, state, me, w, h, mapZoom, code, { now: t, safe, safeLeft, safeRight, safeBottom, stop, photo: opts.photo, reduced: !!opts.reduced, touch })
        lastFullMapViewport = res?.viewport ?? null
      } else {
        lastFullMapViewport = null
      }
      g.restore()
      if(gpuHud){
        extractGlassRegions(glassLayoutScratch,w,h,lastGlassRegions)
        gpuHud.markDirty?.()
      }
      return
    }
    trail=Math.max(me.hp/me.maxHp,trail-.48*dt)
    const edge=Math.min(matchLimits.x-Math.abs(me.x),matchLimits.z-Math.abs(me.z),matchLimits.y-me.y)
    const stacked=touch&&vertical&&w<620&&h<712&&!track.active
    const compactY=y+(opts.diagnostics?56:31)
    if(state.airspace)flightWarning(g,w,h,me,camera,state.airspace,zh,stacked?compactY+104:0)
    else if(edge<10){
      glass(g,w/2-112,h*.29,224,28,14,'rgba(8,22,36,0.68)','rgba(255,212,100,0.48)',false)
      type(g,translate('AIRSPACE LIMIT • TURN BACK','空域邊界，請轉向',code),w/2,h*.29+14,14,gold,'center',208)
    }
    const compactCockpit=opts.cockpit&&opts.cockpitConsole&&w<900
    const blocked = stop ? [layout?.tools, layout?.keys, layout?.fire, layout?.guard, layout?.stick].filter(Boolean) : null
    const reserve = stop ? (left, top, width, height) => blocked.push({ left, top, right: left + width, bottom: top + height }) : null
    if (reserve) {
      if (!track.active || w > 610) reserve(rX - radius - 4, rY - radius - 4, (radius + 4) * 2, (radius + 4) * 2)
      if (!touch) reserve(pad + safeLeft, menuY, ctrl.width + 6, ctrl.height)
      if (compassBox) blocked.push(compassBox)
      if (miniRosterBox) blocked.push(miniRosterBox)
      const netH = opts.diagnostics ? 52 : 27
      if (dock > 0) reserve(pad + safeLeft, layout.keys.bottom - netH * dock, 150 * dock, netH * dock)
      else reserve(x, y, 150, netH)
    }
    let showStandaloneAutoHeal=false
    if(scoped&&touch){
      showStandaloneAutoHeal=false
    }else if(stacked){
      // The sight and the pilot overlap the thumb controls on short phones.
      // Stack readings under the network meter, clear of the model.
      fit(g,Math.max(x,tools.right+8)+146,compactY,1,()=>compact(g,me,code,cruising,opts,true))
      reserve?.(Math.max(x, tools.right + 8), compactY, 152, 84)
      showStandaloneAutoHeal=true
    }else if(touch||w<550||compactCockpit){
      const box=layout||{x:w/2,y:compactCockpit?h*consoleTop-43:h-65-safeBottom,s:Math.min(1,(w-24)/296)}
      fit(g,box.x,box.y,box.s,()=>compact(g,me,code,cruising,opts))
      reserve?.(box.x - 146 * box.s, box.y, 292 * box.s, 41 * box.s)
      showStandaloneAutoHeal=true
    }else{
      const size=opts.cockpit&&opts.cockpitConsole?Math.min(scale,(w*.30-pad-safeLeft)/332):scale
      fit(g,pad+safeLeft,h-pad-safeBottom,size,()=>cruising?velocity(g,me,weather,code):armor(g,me,code,t,trail,opts))
      if(gpuHud&&!cruising)glassLayoutScratch.armor={x:pad+safeLeft-10*size,y:h-pad-safeBottom-72*size,w:268*size,h:82*size,radius:16*size}
      if(!(opts.cockpit&&opts.cockpitConsole)){
        fit(g,w/2,h-pad-safeBottom-46*size,size,()=>ultRing(g,me,code,t,opts.reduced))
      }
      fit(g,w-pad-safeRight,h-pad-safeBottom,size,()=>weapons(g,me,code,opts,t))
      if(gpuHud)glassLayoutScratch.weapons={x:w-pad-safeRight-296*size,y:h-pad-safeBottom-62*size,w:296*size,h:44*size,radius:11*size}
      reserve?.(0, h - pad - safeBottom - 104 * scale, w, pad + safeBottom + 104 * scale)
      showStandaloneAutoHeal=cruising
    }
    if(showStandaloneAutoHeal&&me.hp>0&&me.autoHealing&&me.hp<me.maxHp){
      const ahY=touch&&layout?.y?Math.max(safe+54,layout.y-28):undefined
      drawAutoHealBadge(g,me,w,h,t,code,{scale,touch,reduced:!!opts.reduced,y:ahY,safeBottom})
    }
    if(me.hp>0&&!cruising&&!scoped){
      const box=layout||{x:w/2,y:compactCockpit?h*consoleTop-43:h-65-safeBottom,s:Math.min(1,(w-24)/296)}
      const shW=stacked?148:touch?Math.max(122,Math.round(142*box.s)):Math.round(248*(opts.cockpit&&opts.cockpitConsole?Math.min(scale,(w*.30-pad-safeLeft)/332):scale))
      const shX=stacked?Math.max(x,tools.right+8):touch?Math.round(box.x-146*box.s):pad+safeLeft
      const shY=stacked?Math.max(safe+54,compactY+86):touch?Math.max(safe+54,box.y-22):Math.round(h-pad-safeBottom-98*scale)
      if(me.maxShieldHp>0){
        const sb=drawShieldStatusPill(g,shX,shY,shW,me,opts,code,state.time??t,!!opts.reduced)
        if(gpuHud&&sb)glassLayoutScratch.shieldPill={left:sb.left,top:sb.top,right:sb.right,bottom:sb.bottom,radius:9}
      }
      if(curWeapon===6){
        const dmX=stacked?Math.max(x,tools.right+8):touch?Math.max(8+safeLeft,Math.round(box.x+146*box.s-80)):Math.round(w-pad-safeRight-122*scale)
        const dmY=stacked?Math.max(safe+54,compactY+108):touch?Math.max(safe+54,box.y-23):Math.round(h-pad-safeBottom-172*scale)
        const db=drawDragoonModeBadge(g,dmX,dmY,opts.dragoonMode??me.dragoonMode??0,code,true,touch||stacked)
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10}
      }else if(curWeapon===2&&!touch){
        const salvoOn=Boolean(opts.twinSalvoMode)
        const dmX=Math.round(w-pad-safeRight-122*scale)
        const dmY=Math.round(h-pad-safeBottom-172*scale)
        const label=salvoOn?translate('TWIN SALVO','雙槍齊射',code):translate('RAPID FIRE','高速連射',code)
        const db=drawWeaponModeBadge(g,dmX,dmY,'2',label,salvoOn,true,false)
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10}
      }else if(curWeapon===1&&!touch){
        const dmX=Math.round(w-pad-safeRight-144*scale)
        const dmY=Math.round(h-pad-safeBottom-172*scale)
        const db=drawWeaponModeBadge(g,dmX,dmY,'SHIFT+LMB',translate('DASH SLASH','突進重斬',code),false,true,false)
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10}
      }
    }
    if(ultCastAt>=0&&t-ultCastAt<1.25&&!cruising)drawUltBanner(g,w,h,t-ultCastAt,code,opts.reduced)
    else if(ultReadyAt>=0&&t-ultReadyAt<2.6&&!cruising)drawUltCallout(g,w,h,t-ultReadyAt,code,opts.reduced)
    if (stop) drawCourse(g, stop, me, camera, w, h, { cockpit: opts.cockpit, safe, touch, blocked, tracking: (tracking ??= {}) })
    else tracking = null
    if(!touch&&!compactCockpit&&!mapZoom.open){
      const hintY=opts.cockpit&&opts.cockpitConsole?h*consoleTop:h-pad-safeBottom-106*scale
      hints(g,w,h,pad,hintY,age,scale,flight,code,opts,me.stow,true)
    }
    if(!mapZoom.open&&!scoped){
      drawCreatorWatermark(g,w,h,code,{touch,clean:false,safeBottom,keysBottom:layout?.keys?.bottom||0})
    }
    if(mapZoom.open){
      const res=map.drawFullMap(g,state,me,w,h,mapZoom,code,{now:t,safe,safeLeft,safeRight,safeBottom,stop,photo:opts.photo,reduced:!!opts.reduced,touch})
      lastFullMapViewport=res?.viewport??null
    }else{
      lastFullMapViewport=null
    }
    g.restore()
    if(gpuHud){
      extractGlassRegions(glassLayoutScratch,w,h,lastGlassRegions)
      glassRegionsDirty=false
      gpuHud.markDirty?.()
    }else{
      glassRegionsDirty=true
      glassW=w
      glassH=h
    }
  }
  return {
    draw,resize,clear,mapZoom,
    getMinimapRect:()=>map.getMinimapRect(),
    getFullMapLayout:()=>map.getFullMapLayout(),
    getFullMapViewport:()=>lastFullMapViewport,
    getGlassRegions:()=>{
      if(glassRegionsDirty){
        extractGlassRegions(glassLayoutScratch,glassW,glassH,lastGlassRegions)
        glassRegionsDirty=false
      }
      return lastGlassRegions
    },
    getCanvas:()=>surface
  }
}

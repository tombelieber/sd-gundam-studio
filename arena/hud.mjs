import {drawDebrief} from './debrief-card.mjs'
import { Vector3 } from 'three'
import { course, drawCourse } from './waypoint.mjs'
import {targeting} from './targeting.mjs'
import {drawSniperPrompt,drawSniperScope,pilotHasSniperScope} from './sniper-scope.mjs'
import {flightWarning} from './flight-warning.mjs'
import {matchLimits} from './flight-limits.mjs'
import {radar,createMapZoom,mapLimitsForState} from './radar.mjs'
import {landmarks} from './landmarks.mjs'
import {plate,glass,type,armor,clock,hints,metrics,blue,red,ink,gold} from './instruments.mjs'
import {weapons,compact,ultRing,readWeaponState} from './weapon-readout.mjs'
import {drawCompass,drawTopControls,drawKillFeed,drawLowHpVignette,drawDamageFlash,drawUltCallout,drawUltVignette,drawUltBanner,drawOverdriveVignette,drawShieldLowFlicker,drawMiniRoster,drawAutoHealBadge,drawShieldStatusPill,drawLimbStatusIndicator,drawDragoonModeBadge,drawWeaponModeBadge,collectOverheadEmotes,drawOverheadEmotes,reticleResourceState} from './hud-tactical.mjs'
import { SHIELD_BREAK_COOLDOWN } from './sim-constants.mjs'
import {drawCreatorWatermark} from './creator-watermark.mjs'
import {isZhLocale,normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'
import {extractGlassRegions} from './hud-glass-regions.mjs'

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
export const desktopHudScale=(w,h)=>clamp(Math.min(w/1280,h/740),0.78,1.85)
export const desktopInsetX=(w,h,touch=false)=>(!touch&&w>1440?Math.max(0,Math.round((w-Math.min(w,h*1.92))*0.36)):0)
const reticleWeaponScratch={}
const SWARM_ACTIVE_MAX=6.0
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
const bearingCandidatesScratch=new Float64Array(16)
const bearingXScratch=new Float64Array(32)
const bearingPosScratch={x:0,y:0}
const bearingAvoidScratch=[]
const noticeRectScratch={left:0,top:0,right:0,bottom:0}
const inviteRectScratch={left:0,top:0,right:0,bottom:0}
const rchatRectScratch={left:0,top:0,right:0,bottom:0}
const emoteRectScratch={left:0,top:0,right:0,bottom:0}
const chatBtnRectScratch={left:0,top:0,right:0,bottom:0}
const radarRectScratch={left:0,top:0,right:0,bottom:0}
const stackedRectScratch={left:0,top:0,right:0,bottom:0}
const fwRectScratch={left:0,top:0,right:0,bottom:0,width:0,height:0,compact:false,caption:'',meters:0}
const bearingRectScratch={left:0,top:0,right:0,bottom:0,width:0,height:27,label:''}

// Pure zero-allocation solver: reserve active flightWarning, #notice, miniRoster, and
// stacked top cards so bearing() (e.g. `ICC 1028 m`) NEVER overlaps any active banner.
export function resolveBearingLabelY(cx,cy,len,h,topSafeY,bottomHudTop,avoidBoxes=null,gap=8){
  const minY=topSafeY+14
  const maxY=bottomHudTop-15
  if(maxY<minY)return null
  const halfW=len*0.5
  const bLeft=cx-halfW
  const bRight=cx+halfW
  const rawOffset=cy>h/2?55:-53
  const prefY=clamp(cy+rawOffset,minY,maxY)
  const altY=clamp(cy-rawOffset,minY,maxY)
  const overlaps=y=>{
    if(!avoidBoxes||!avoidBoxes.length)return false
    const top=y-14,bottom=y+13
    for(let i=0;i<avoidBoxes.length;i++){
      const r=avoidBoxes[i]
      if(!r)continue
      if(bRight>r.left-gap&&bLeft<r.right+gap&&bottom>r.top-gap&&top<r.bottom+gap)return true
    }
    return false
  }
  if(!overlaps(prefY))return prefY
  if(!overlaps(altY))return altY
  let count=0
  for(let i=0;i<avoidBoxes.length&&count+2<=bearingCandidatesScratch.length;i++){
    const r=avoidBoxes[i]
    if(!r)continue
    if(bRight<=r.left-gap||bLeft>=r.right+gap)continue
    const below=r.bottom+gap+14
    const above=r.top-gap-13
    if(below>=minY&&below<=maxY)bearingCandidatesScratch[count++]=below
    if(above>=minY&&above<=maxY)bearingCandidatesScratch[count++]=above
  }
  let bestY=null,bestDist=Infinity
  for(let i=0;i<count;i++){
    const y=bearingCandidatesScratch[i]
    if(overlaps(y))continue
    const d=Math.abs(y-prefY)
    if(d<bestDist){bestDist=d;bestY=y}
  }
  return bestY
}

export function resolveBearingLabelPos(cx,cy,len,w,h,topSafeY,bottomHudTop,avoidBoxes=null,gap=8,out=null,minX=12,maxX=w-12){
  const directY=resolveBearingLabelY(cx,cy,len,h,topSafeY,bottomHudTop,avoidBoxes,gap)
  if(directY!==null){
    const res=out||{}
    res.x=cx;res.y=directY
    return res
  }
  const halfW=len*0.5
  const loX=minX+halfW
  const hiX=maxX-halfW
  if(hiX<loX)return null
  let xCount=0
  const pushX=v=>{
    if(xCount>=bearingXScratch.length)return
    if(v>=loX&&v<=hiX)bearingXScratch[xCount++]=v
  }
  if(avoidBoxes){
    for(let i=0;i<avoidBoxes.length;i++){
      const r=avoidBoxes[i]
      if(!r)continue
      pushX(r.left-gap-halfW)
      pushX(r.right+gap+halfW)
    }
  }
  pushX(cx-len-24)
  pushX(cx+len+24)
  pushX(loX)
  pushX(hiX)
  let bestX=0,bestY=0,bestScore=Infinity,found=false
  for(let i=0;i<xCount;i++){
    const candX=bearingXScratch[i]
    const candY=resolveBearingLabelY(candX,cy,len,h,topSafeY,bottomHudTop,avoidBoxes,gap)
    if(candY===null)continue
    const score=Math.hypot(candX-cx,(candY-cy)*1.4)
    if(score<bestScore){
      bestScore=score;bestX=candX;bestY=candY;found=true
    }
  }
  if(!found)return null
  const res=out||{}
  res.x=bestX;res.y=bestY
  return res
}

function bearing(g,w,h,p,cam,zh,bottomHudTop=h-96,topSafeY=54,avoidBoxes=null,outRect=null,minX=12,maxX=w-12){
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
  if(!hasChosen)return null
  const {x,y,b}=chosenScratch
  const d=Math.round(Math.hypot(p.x-b.x,p.y-b.h,p.z-b.z)*5)
  const cx=(x+1)*w/2,cy=(1-y)*h/2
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
  const pos=resolveBearingLabelPos(cx,cy,len,w,h,topSafeY,bottomHudTop,avoidBoxes,8,bearingPosScratch,minX,maxX)
  if(!pos)return null
  const labelX=pos.x,labelY=pos.y
  g.save()
  g.globalAlpha=clamp((.26-aim)*14,0,1)
  g.strokeStyle=blue;g.lineWidth=1.5
  g.beginPath();g.moveTo(cx,cy);g.lineTo(labelX,labelY);g.stroke()
  plate(g,cx-2,cy-2,4,4,blue,0)
  glass(g,labelX-len/2,labelY-14,len,27,13.5,'rgba(6,20,34,0.68)','rgba(148,228,255,0.28)',false)
  type(g,label,labelX,labelY,15,blue,'center',len-14)
  g.restore()
  const rect=outRect||{}
  rect.left=labelX-len/2
  rect.top=labelY-14
  rect.right=labelX+len/2
  rect.bottom=labelY+13
  rect.width=len
  rect.height=27
  rect.label=label
  return rect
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

// Peripheral curved HUD arcs around the reticle in BOTH 3P and 1P:
// Left outer cyan arc = Real shieldHp/maxShieldHp (pulsing red when broken) + inner thin Boost arc.
// Right arc = Real active weapon ammo segments + reload recharge sweep + Swarm/CD countdown + ready halo pulse.
export function drawReticleArcs(g,w,h,p,opts,zh,t=0,scale=1,arcFx=null){
  if(!g.arc||w<670||h<460)return
  const code=typeof zh==='string'?(normalizeLocale(zh)||'en'):(zh?'zh-HK':'en')
  const tr=(en,zhText)=>translate(en,zhText,code)
  const reduced=Boolean(opts?.reduced)
  const arcScale=clamp(Number.isFinite(scale)?scale:1,0.85,1.55)
  const cx=w/2,cy=h/2
  const r=Math.round(clamp(Math.min(w,h)*0.145,92,188))
  const span=0.56
  const lwMain=4.4*arcScale
  const lwInner=2.6*arcScale
  const fontSize=Math.round(10.5*arcScale*10)/10
  g.save()
  g.lineCap='round'

  // --- LEFT OUTER ARC: Real Shield HP / Broken Cooldown ---
  const res=reticleResourceState(p,null,t)
  const braceActive=p.guard>0
  const passiveActive=opts?.passiveShield!==undefined?Boolean(opts.passiveShield):(p.passiveShield!==false)
  const shieldActive=braceActive||passiveActive
  const hasShield=res.maxShieldHp>0
  const shieldBroken=res.shieldBroken
  const shieldFrac=hasShield?res.shieldFrac:(shieldActive?1:0.45)
  const shieldLow=hasShield&&!shieldBroken&&shieldFrac<0.35

  const leftStart=Math.PI-span
  const leftEnd=Math.PI+span
  const leftSpan=span*2
  // Smoked track
  g.beginPath()
  g.arc(cx,cy,r,leftStart,leftEnd)
  g.strokeStyle='rgba(4,16,28,0.46)'
  g.lineWidth=lwMain+2.4
  g.stroke()
  g.beginPath()
  g.arc(cx,cy,r,leftStart,leftEnd)
  g.strokeStyle='rgba(140,200,235,0.16)'
  g.lineWidth=lwMain
  g.stroke()

  if(shieldBroken){
    const pulse=reduced?0.8:0.45+0.55*Math.abs(Math.sin(t*10))
    const cdFrac=clamp(1-res.shieldCooldownRem/SHIELD_BREAK_COOLDOWN,0,1)
    g.beginPath()
    g.arc(cx,cy,r,leftStart,leftEnd)
    g.strokeStyle=`rgba(255,82,74,${(0.28+0.42*pulse).toFixed(3)})`
    g.lineWidth=lwMain+1.2
    g.stroke()
    if(cdFrac>0.02){
      g.beginPath()
      g.arc(cx,cy,r,leftStart,leftStart+leftSpan*cdFrac)
      g.strokeStyle='rgba(255,134,116,0.92)'
      g.lineWidth=lwMain
      g.stroke()
    }
  }else if(shieldFrac>0.01){
    const lowPulse=shieldLow&&!reduced?(0.55+0.45*Math.abs(Math.sin(t*10))):1
    const col=braceActive
      ?'rgba(146,248,255,0.96)'
      :shieldLow
        ?`rgba(255,186,88,${(0.75*lowPulse).toFixed(3)})`
        :passiveActive
          ?'rgba(93,232,255,0.82)'
          :'rgba(148,198,224,0.44)'
    g.beginPath()
    g.arc(cx,cy,r,leftStart,leftStart+leftSpan*shieldFrac)
    g.strokeStyle=col
    g.lineWidth=braceActive?lwMain+1.2:lwMain
    g.stroke()
  }

  // --- LEFT INNER THIN ARC: Real Boost (p.boost / 100) ---
  const innerR=r-Math.round(10*arcScale)
  const boostFrac=res.boostFrac
  const boostHot=res.boostOverheat
  const boostLow=res.lowBoost
  g.beginPath()
  g.arc(cx,cy,innerR,leftStart+0.05,leftEnd-0.05)
  g.strokeStyle='rgba(255,212,120,0.14)'
  g.lineWidth=lwInner
  g.stroke()
  if(boostFrac>0.01||boostHot){
    const bSpan=(leftSpan-0.1)*(boostHot?1:boostFrac)
    const bPulse=boostHot&&!reduced?(0.5+0.5*Math.abs(Math.sin(t*14))):1
    g.beginPath()
    g.arc(cx,cy,innerR,leftStart+0.05,leftStart+0.05+bSpan)
    g.strokeStyle=boostHot
      ?`rgba(255,86,74,${(0.45+0.45*bPulse).toFixed(3)})`
      :boostLow
        ?'rgba(255,188,82,0.90)'
        :'rgba(255,214,116,0.74)'
    g.lineWidth=lwInner
    g.stroke()
  }

  const sLabel=shieldBroken
    ?`${tr('BROKEN','破盾')} ${Math.ceil(res.shieldCooldownRem)}s`
    :braceActive
      ?tr('FRONT BLOCK','正面格擋')
      :hasShield
        ?(passiveActive?`${tr('SHIELD','光束盾')} ${Math.round(res.shieldHp)}`:tr('SHIELD OFF','光束盾關'))
        :tr('SHIELD','光束盾')
  type(g,sLabel,cx-r-14*arcScale,cy,fontSize,shieldBroken?'#ff968a':shieldLow?'#ffd07a':shieldActive?blue:'rgba(188,218,234,0.64)','right',92*arcScale)

  // --- RIGHT ARC: Real Active Weapon Ammo / Reload / Swarm CD ---
  const selectedWep=opts?.weapon??p.weapon??2
  const activeId=(p.guard===1||p.guard===2)?8+p.guard:selectedWep
  const ws=readWeaponState(p,activeId,opts,reticleWeaponScratch)
  const dryAge=arcFx&&Number.isFinite(arcFx.dryFireAt)?(t-arcFx.dryFireAt):99
  const dryShaking=!reduced&&dryAge>=0&&dryAge<0.22
  const dryShakeX=dryShaking?Math.sin(dryAge*92)*3.5*(1-dryAge/0.22):0
  const dryFlash=dryAge>=0&&dryAge<0.28?clamp(1-dryAge/0.28,0,1):0
  const rcx=cx+dryShakeX

  const rightStart=-span
  const rightEnd=span
  const rightSpan=span*2
  const swarmActive=activeId===6&&ws.swarmLeft>0
  const cooling=ws.cd>0&&!swarmActive
  const warnEmpty=Boolean(cooling||p.weaponOverheated||ws.empty||dryFlash>0.1)

  // Smoked backing track
  g.beginPath()
  g.arc(rcx,cy,r,rightStart,rightEnd)
  g.strokeStyle='rgba(4,16,28,0.46)'
  g.lineWidth=lwMain+2.4
  g.stroke()

  if(swarmActive){
    const swFrac=clamp(ws.swarmLeft/SWARM_ACTIVE_MAX,0,1)
    const swPulse=reduced?0.85:0.7+0.3*Math.sin(t*7)
    g.beginPath()
    g.arc(rcx,cy,r,rightStart,rightEnd)
    g.strokeStyle='rgba(255,212,100,0.16)'
    g.lineWidth=lwMain
    g.stroke()
    g.beginPath()
    g.arc(rcx,cy,r,rightEnd-rightSpan*swFrac,rightEnd)
    g.strokeStyle=`rgba(255,212,96,${(0.72+0.26*swPulse).toFixed(3)})`
    g.lineWidth=lwMain+1
    g.stroke()
  }else if(cooling||p.weaponOverheated||ws.empty){
    const pulse=reduced?0.8:0.5+0.5*Math.abs(Math.sin(t*11))
    const prog=cooling
      ?clamp(1-ws.cd/Math.max(0.1,ws.cdMax),0,1)
      :p.weaponOverheated
        ?clamp(1-(res.weaponOverheatRem||0)/1.4,0,1)
        :ws.reloadFrac
    // Red-amber warning ring
    g.beginPath()
    g.arc(rcx,cy,r,rightStart,rightEnd)
    g.strokeStyle=`rgba(255,86,74,${(0.32+0.36*pulse+0.3*dryFlash).toFixed(3)})`
    g.lineWidth=lwMain+1.2
    g.stroke()
    if(prog>0.02){
      g.beginPath()
      g.arc(rcx,cy,r,rightEnd-rightSpan*prog,rightEnd)
      g.strokeStyle='rgba(255,196,88,0.92)'
      g.lineWidth=lwMain
      g.stroke()
    }
  }else if(ws.maxAmmo>0&&ws.maxAmmo<=12){
    // Crisp segmented shot ticks along the right reticle arc + smooth partial recharge inside next slot!
    const segs=ws.maxAmmo
    const gap=segs>=10?0.022:segs>=6?0.032:0.048
    const segSpan=(rightSpan-gap*(segs-1))/segs
    const lowPulse=ws.low&&!reduced?(0.62+0.38*Math.abs(Math.sin(t*8))):1
    const litColor=ws.low
      ?`rgba(255,176,72,${(0.84+0.14*lowPulse).toFixed(3)})`
      :'rgba(116,242,255,0.84)'
    for(let i=0;i<segs;i++){
      // Fill bottom-to-top so ammo feels anchored upward naturally.
      const a1=rightEnd-i*(segSpan+gap)
      const a0=a1-segSpan
      g.beginPath()
      g.arc(rcx,cy,r,a0,a1)
      g.strokeStyle='rgba(200,234,250,0.16)'
      g.lineWidth=lwMain
      g.stroke()
      if(i<ws.ammo){
        g.beginPath()
        g.arc(rcx,cy,r,a0,a1)
        g.strokeStyle=litColor
        g.lineWidth=ws.low?lwMain+0.8:lwMain
        g.stroke()
      }else if(i===ws.ammo&&ws.reloadFrac>0.02){
        g.beginPath()
        g.arc(rcx,cy,r,a1-segSpan*ws.reloadFrac,a1)
        g.strokeStyle='rgba(255,214,108,0.88)'
        g.lineWidth=lwMain
        g.stroke()
      }
    }
    // Warm amber peripheral halo arc on low ammo (<= 1 shot left)
    if(ws.low){
      g.save()
      g.globalAlpha=0.22+0.18*lowPulse
      g.beginPath()
      g.arc(rcx,cy,r+2.5*arcScale,rightStart,rightEnd)
      g.strokeStyle='#ffb44c'
      g.lineWidth=2*arcScale
      g.stroke()
      g.restore()
    }
  }else{
    // Melee ready arc
    g.beginPath()
    g.arc(rcx,cy,r,rightStart,rightEnd)
    g.strokeStyle='rgba(116,242,255,0.72)'
    g.lineWidth=lwMain
    g.stroke()
  }

  // Reload / Shot Ready crisp cyan/white halo sweep along right reticle arc (0.38s)
  const readyAge=arcFx&&Number.isFinite(arcFx.readyFlashAt)?(t-arcFx.readyFlashAt):99
  if(readyAge>=0&&readyAge<0.38){
    const u=readyAge/0.38
    const fade=(1-u)*(1-u)
    g.save()
    g.globalAlpha=fade*(reduced?0.55:0.92)
    g.beginPath()
    g.arc(rcx,cy,r,rightStart,rightEnd)
    g.strokeStyle='#e8fdff'
    g.lineWidth=lwMain+4.2*arcScale*(1-u*0.5)
    g.stroke()
    if(!reduced){
      // Sweeping luminous glint from bottom -> top of right arc
      const sweepA=rightEnd-rightSpan*u
      g.beginPath()
      g.arc(rcx,cy,r,Math.max(rightStart,sweepA-0.16),Math.min(rightEnd,sweepA+0.16))
      g.strokeStyle='#ffffff'
      g.lineWidth=lwMain+2.5*arcScale
      g.stroke()
    }
    g.restore()
  }

  // Subtle peripheral numeric / state readout right beside right arc
  const rLabel=swarmActive
    ?`${tr('SWARM','包圍')} ${ws.swarmLeft.toFixed(1)}s`
    :cooling
      ?`CD ${ws.cd.toFixed(1)}s`
      :p.weaponOverheated||ws.empty
        ?tr('EMPTY','充能中')
        :ws.maxAmmo>0
          ?`${ws.ammo}/${ws.maxAmmo}`
          :tr('MELEE','近戰')
  const rColor=swarmActive
    ?gold
    :warnEmpty
      ?'#ff988a'
      :ws.low
        ?'#ffc864'
        :'rgba(220,248,255,0.88)'
  type(g,rLabel,rcx+r+14*arcScale,cy,fontSize,rColor,'left',108*arcScale,ws.low||warnEmpty||swarmActive)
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
  let radius=touch
    ?Math.round(clamp(Math.min(w*.052,h*.083),35,88))
    :Math.round(clamp(Math.min(w*.056,h*.088),38,128))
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
  const hudRectsScratch={
    flightWarning:null,bearing:null,stackedHpAmmo:null,
    miniRoster:null,compass:null,shieldPill:null,dragoonBadge:null
  }
  function resetHudRects(){
    hudRectsScratch.flightWarning=null
    hudRectsScratch.bearing=null
    hudRectsScratch.stackedHpAmmo=null
    hudRectsScratch.miniRoster=null
    hudRectsScratch.compass=null
    hudRectsScratch.shieldPill=null
    hudRectsScratch.dragoonBadge=null
    if(typeof globalThis!=='undefined')globalThis.__arenaHudRects=hudRectsScratch
  }
  const lastGlassRegions=[]
  let glassRegionsDirty=false,glassW=0,glassH=0
  let joined,layout,trail=1,viewW=0,viewH=0,prevSp=0,ultReadyAt=-Infinity,ultCastAt=-Infinity,prevRoomCount=0,rosterPulseAt=-Infinity,prevWeapon=0,sniperEquipAt=-Infinity,sniperUsed=false
  let tracking = null
  let lastFullMapViewport = null
  const dmgFlashScratch={at:-Infinity,strength:0,kind:'hull'}
  const hpHitScratch={hitAge:99,shakeX:0,holding:false,trailFrac:1,lastDmg:0,hitFlash:0}
  const arcFxScratch={readyFlashAt:-Infinity,dryFireAt:-Infinity}
  let prevHp=-1,hpHoldUntil=-Infinity,hpHitAt=-Infinity,hpHitDmg=0,lastHpDropAt=-Infinity
  let diedAt=-Infinity,wasDead=false
  let prevArcWeapon=-1,prevArcAmmo=-1,prevArcFunded=true,prevArcSwarm=0
  let domInviteEl=null,domNoticeEl=null,domRchatRootEl=null,domRchatLogEl=null,domEmoteEl=null,domChatBtnEl=null
  let domRectsAt=-Infinity,domRectsW=0,domRectsH=0,domRectsTouch=false,domRectsStacked=false
  let prevNoticeShown=false,prevNoticeText='',prevInviteShown=false,prevInvitePlacement='',prevRchatShown=false,prevEmoteShown=false,prevChatBtnShown=false
  let hasNoticeRect=false,hasInviteRect=false,hasRchatRect=false,hasEmoteRect=false,hasChatBtnRect=false
  function resetDomCache(){
    domInviteEl=domNoticeEl=domRchatRootEl=domRchatLogEl=domEmoteEl=domChatBtnEl=null
    domRectsAt=-Infinity
    domRectsW=domRectsH=0
    prevNoticeShown=prevInviteShown=prevRchatShown=prevEmoteShown=prevChatBtnShown=false
    prevNoticeText='';prevInvitePlacement=''
    hasNoticeRect=hasInviteRect=hasRchatRect=hasEmoteRect=hasChatBtnRect=false
  }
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
    resetDomCache()
    const rawDpr=hudOpts?.dpr??(typeof globalThis.devicePixelRatio==='number'?globalThis.devicePixelRatio:1)
    const isTouch=Boolean(hudOpts?.touch||(typeof document!=='undefined'&&document.documentElement?.classList?.contains('pilot-touch')))
    const dprCap=isTouch?1.5:2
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
    resetDomCache()
    sights.clear()
    mapZoom.closeMap()
    lastFullMapViewport = null
    resetGlassLayout()
    resetHudRects()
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
    dmgFlashScratch.at=-Infinity;dmgFlashScratch.strength=0;dmgFlashScratch.kind='hull'
    hpHitScratch.hitAge=99;hpHitScratch.shakeX=0;hpHitScratch.holding=false;hpHitScratch.trailFrac=1;hpHitScratch.lastDmg=0;hpHitScratch.hitFlash=0
    arcFxScratch.readyFlashAt=-Infinity;arcFxScratch.dryFireAt=-Infinity
    prevHp=-1;hpHoldUntil=-Infinity;hpHitAt=-Infinity;hpHitDmg=0;lastHpDropAt=-Infinity
    diedAt=-Infinity;wasDead=false
    prevArcWeapon=-1;prevArcAmmo=-1;prevArcFunded=true;prevArcSwarm=0
    gpuHud?.markDirty?.()
  }
  resize()
  function draw(state,me,camera,events,dt,t,lang,weather,track,opts){
    const w=viewW||surface?.clientWidth||surface?.width||1,h=viewH||surface?.clientHeight||surface?.height||1
    const code=normalizeLocale(lang)||'en'
    const zh=isZhLocale(code), flight=state.flight
    const touch=opts?.touch!==undefined?Boolean(opts.touch):(hudOpts?.touch!==undefined?Boolean(hudOpts.touch):(typeof document!=='undefined'&&document.documentElement.classList.contains('pilot-touch')))
    const small=w<670||h<460
    const scale=desktopHudScale(w,h)
    const uiScale=touch?1:scale
    const pad=Math.round(clamp(Math.min(h,w)*.037,12,64))
    const insetX=desktopInsetX(w,h,touch)
    const tall=w<640||h>w
    joined??=t
    const age=t-joined
    const cruising=flight&&!state.pvp
    resetGlassLayout()
    resetHudRects()
    mapZoom.step(dt,!!opts.reduced,mapZoom.lastLayout?.viewport,mapLimitsForState(state,me))
    const maxHp=Math.max(1,me.maxHp||300)
    let sawIncomingDmg=false
    if(!me.hp){
      if(!wasDead){diedAt=t;wasDead=true}
      ultReadyAt=-Infinity;ultCastAt=-Infinity;prevSp=0
      prevHp=0
    }else{
      if(wasDead){
        wasDead=false;diedAt=-Infinity
        trail=clamp(me.hp/maxHp,0,1)
        hpHoldUntil=-Infinity;hpHitAt=-Infinity;hpHitDmg=0
        dmgFlashScratch.at=-Infinity
        prevHp=me.hp
      }
      if(!cruising&&prevSp<100&&me.sp>=100)ultReadyAt=t
      else if(me.sp<100)ultReadyAt=-Infinity
      prevSp=me.sp
      for(const ev of events){
        if(!ev)continue
        if(ev.type==='ultCharge'&&ev.id===me.id){ultCastAt=t;ultReadyAt=-Infinity}
        if((ev.type==='dryFire'||ev.type==='overheat')&&ev.id===me.id){arcFxScratch.dryFireAt=t}
        if((ev.type==='shieldBreak'||ev.type==='guardBreak')&&(ev.target===me.id||ev.id===me.id)){
          dmgFlashScratch.at=t;dmgFlashScratch.strength=1;dmgFlashScratch.kind='shieldBreak'
          sawIncomingDmg=true
        }
        if(ev.type==='hit'&&ev.target===me.id&&(ev.amount>0||ev.blocked||ev.justGuard)){
          const frac=clamp((ev.amount||24)/maxHp,0.08,1)
          if(ev.shieldBreak){
            dmgFlashScratch.at=t;dmgFlashScratch.strength=1;dmgFlashScratch.kind='shieldBreak'
          }else if(ev.blocked){
            if(dmgFlashScratch.kind!=='shieldBreak'||t-dmgFlashScratch.at>0.12){
              dmgFlashScratch.at=t;dmgFlashScratch.strength=clamp(0.42+frac*0.75,0.42,0.85);dmgFlashScratch.kind='blocked'
            }
          }else if(ev.crit||ev.backCrit){
            dmgFlashScratch.at=t;dmgFlashScratch.strength=clamp(0.65+frac*0.95,0.65,1);dmgFlashScratch.kind='crit'
          }else{
            dmgFlashScratch.at=t;dmgFlashScratch.strength=clamp(0.32+frac*1.15,0.32,0.95);dmgFlashScratch.kind='hull'
          }
          sawIncomingDmg=true
          if(ev.amount>0){
            hpHoldUntil=t+0.32
            hpHitAt=t
            hpHitDmg=(t-lastHpDropAt<0.45)?(hpHitDmg+Math.round(ev.amount)):Math.round(ev.amount)
            lastHpDropAt=t
          }
        }
      }
      if(prevHp>0&&me.hp<prevHp){
        const drop=Math.round(prevHp-me.hp)
        if(!sawIncomingDmg&&drop>0){
          const frac=clamp(drop/maxHp,0.08,1)
          dmgFlashScratch.at=t;dmgFlashScratch.strength=clamp(0.32+frac*1.15,0.32,0.95);dmgFlashScratch.kind='hull'
          hpHoldUntil=t+0.32
          hpHitAt=t
          hpHitDmg=(t-lastHpDropAt<0.45)?(hpHitDmg+drop):drop
          lastHpDropAt=t
        }
      }
      if(prevHp<0)trail=clamp(me.hp/maxHp,0,1)
      prevHp=me.hp
    }
    if(opts?.dryFireAt&&opts.dryFireAt>arcFxScratch.dryFireAt)arcFxScratch.dryFireAt=opts.dryFireAt
    g.clearRect(0,0,w,h)
    const stop = me.hp ? course(state, track.active) : null
    const insets=opts?.safeInsets||null
    const safe=Number.isFinite(insets?.top)?insets.top:(opts?.safe||0)
    const safeRight=Number.isFinite(insets?.right)?insets.right:0
    const safeLeft=Number.isFinite(insets?.left)?insets.left:0
    const safeBottom=Number.isFinite(insets?.bottom)?insets.bottom:0
    const hudLeft=safeLeft+pad+insetX
    const hudRight=w-safeRight-pad-insetX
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
      if(!small&&feed.length)drawKillFeed(g,feed,hudLeft,Math.max(132,pad+safe+116),me,state,t,code,{scale:uiScale})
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
    // Track active weapon ammo / Swarm ready transitions for peripheral reticle halo sweep
    if(me.hp>0){
      const activeId=(me.guard===1||me.guard===2)?8+me.guard:curWeapon
      const wsArc=readWeaponState(me,activeId,opts,reticleWeaponScratch)
      const swarmBusy=activeId===6?(wsArc.swarmLeft>0||wsArc.cd>0?1:0):0
      if(activeId===prevArcWeapon){
        const regainedShot=!prevArcFunded&&wsArc.available
        const hitFull=wsArc.maxAmmo>0&&prevArcAmmo>=0&&prevArcAmmo<wsArc.maxAmmo&&wsArc.ammo>=wsArc.maxAmmo
        const swarmReturned=prevArcSwarm>0&&swarmBusy===0
        if(regainedShot||hitFull||swarmReturned)arcFxScratch.readyFlashAt=t
      }
      prevArcWeapon=activeId
      prevArcAmmo=wsArc.ammo
      prevArcFunded=wsArc.available
      prevArcSwarm=swarmBusy
    }
    if(opts.cockpit&&!opts.cockpitConsole&&!scoped)drawHoloVisorEdges(g,w,h)
    if(me.hp>0&&!cruising){
      // Instant damage hit-flash vignette at ANY HP + low-HP/shield warning + mode aura.
      drawDamageFlash(g,w,h,dmgFlashScratch,t,opts.reduced)
      if(me.hp/maxHp<=0.25)drawLowHpVignette(g,w,h,me.hp,maxHp,t,opts.reduced)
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
    if(me.hp>0&&!touch&&!scoped)drawReticleArcs(g,w,h,me,opts,code,t,scale,arcFxScratch)
    track.draw(g,code)
    const bearingBottomCap = touch
      ? (layout && !(layout.tools?.height > 100 && w < 620) ? Math.max(120, (cruising ? layout.y : layout.y - 24) - 8) : h - pad - safeBottom - 64)
      : (h - pad - safeBottom - 114 * scale)
    g.save()
    g.textBaseline='middle'
    const {rX,rY,radius,right}=radarLayout(w,h,pad,safe,touch,flight,layout?.guard,safeRight+insetX)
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
        const miniTop = (!track.active || w > 610) ? rY + radius + (small ? 7 : Math.round(10 * uiScale)) : pad + safe
        let miniMaxBottom = touch
          ? h - pad - safeBottom - 54
          : (opts.cockpit && opts.cockpitConsole ? h * consoleTop - 10 : h - pad - safeBottom - 118 * scale)
        if (touch) {
          const laneLeft = miniRight - (w < 360 ? 128 : 164)
          for (const rect of [layout?.guard, layout?.fire, layout?.keys]) {
            if (rect?.width && rect.right > laneLeft && rect.top > miniTop) {
              miniMaxBottom = Math.min(miniMaxBottom, rect.top - 8)
            }
          }
        }
        miniRosterBox = drawMiniRoster(g, miniRight, miniTop, miniMaxBottom, w, state, me, opts, code, touch, pulse, uiScale)
        hudRectsScratch.miniRoster=miniRosterBox
        if(gpuHud&&miniRosterBox)glassLayoutScratch.miniRoster={left:miniRosterBox.left,top:miniRosterBox.top,right:miniRosterBox.right,bottom:miniRosterBox.bottom,radius:12*uiScale}
      }
    } else {
      prevRoomCount = 0
      rosterPulseAt = -Infinity
    }
    const left=touch?Math.max(8+safeLeft,layout.left):w<530?safeLeft:hudLeft+106*uiScale
    const gauge=Math.min(scale,(right-left)/328)
    const cx=clamp(w/2,left+164*gauge,right-164*gauge)
    let compassBox=null
    if(!flight){
      const clockTop=Math.min(22,h*.022)+safe
      fit(g,cx,clockTop,gauge,()=>clock(g,state,me,code))
      if(gpuHud)glassLayoutScratch.clock={x:cx-159*gauge,y:clockTop,w:318*gauge,h:38*gauge,radius:12*gauge}
    }else if(!touch||right-left>=220){
      compassBox=drawCompass(g,cx,Math.min(18,h*.02)+safe,clamp(Math.min(w*.28,right-left-24),0,340*uiScale),me.yaw,code,stop,me,uiScale)
      hudRectsScratch.compass=compassBox
      if(gpuHud&&compassBox)glassLayoutScratch.compass={left:compassBox.left,top:compassBox.top,right:compassBox.right,bottom:compassBox.bottom,radius:10*uiScale}
    }
    const clockX=flight?(compassBox?compassBox.left-8:right):cx-164*gauge
    const menuY=(clockX<hudLeft+98*uiScale?80:pad)+safe
    const ctrl=!touch?drawTopControls(g,hudLeft,menuY,opts,state,code,w<1100,uiScale):{width:0,height:0}
    if(gpuHud&&!touch&&ctrl.width>0)glassLayoutScratch.topControls={x:hudLeft,y:menuY,w:ctrl.width,h:ctrl.height,radius:ctrl.height/2}
    const meterX=touch?Math.max(left+3,pad+safeLeft):hudLeft+ctrl.width+10*uiScale
    const inline=!touch?clockX>=meterX+150*uiScale&&menuY===pad+safe:clockX>=Math.max(left+3,pad+safeLeft)+151
    const rightCompassGap=touch&&flight&&compassBox&&!inline?(right-(compassBox.right+8)):0
    const rightInline=rightCompassGap>=112
    const rightInlineScale=rightInline?Math.min(1,rightCompassGap/152):1
    const tools=layout?.tools
    const vertical=tools&&tools.height>100
    const x=rightInline?(compassBox.right+8):vertical?tools.right+8:inline?meterX:hudLeft
    const y=(inline||rightInline)?pad+safe:touch?vertical?78+safe:tools?.bottom+6||90:menuY+ctrl.height+6*uiScale
    // The short landscape deck reserves a gap below the stick, beside the weapon row.
    const dock=layout?.keys&&w>h&&w<553?Math.min(.9,(layout.keys.left-pad-safeLeft-5)/150):0
    if(dock>0)fit(g,pad+safeLeft,layout.keys.bottom-(opts.diagnostics?52:27)*dock,dock,()=>metrics(g,0,0,state,opts,code,code))
    else if(rightInline&&rightInlineScale<0.995)fit(g,x,y,rightInlineScale,()=>metrics(g,0,0,state,opts,code,code))
    else if(!touch&&uiScale!==1)fit(g,x,y,uiScale,()=>metrics(g,0,0,state,opts,code,code))
    else metrics(g,x,y,state,opts,code,code)
    const feedY=Math.max((inline||rightInline)?menuY+ctrl.height+10*uiScale:y+(opts.diagnostics?58:32)*uiScale,60*uiScale+safe)
    for(const e of events){
      if(e.type!=='kill')continue
      const killer=state.players[e.id],victim=state.players[e.target]
      if(!killer||!victim)continue
      feed.unshift({name:killer.name,target:victim.name,team:killer.team,killerId:e.id,victimId:e.target,weapon:e.weapon||killer.weapon||2,killerRole:killer.role??0,t})
      feed.length=Math.min(4,feed.length)
    }
    while(feed.length&&feed.at(-1).t<t-4.5)feed.pop()
    const compactFeed=small||(touch&&tall)
    drawKillFeed(g,feed,hudLeft,compactFeed?feedY+2:feedY,me,state,t,code,{compact:compactFeed,maxRows:compactFeed?2:4,maxWidth:compactFeed?Math.min(220,w-pad*2-safeLeft-safeRight-12):252,scale:uiScale})
    if (!me.hp) {
      g.fillStyle = '#130e1c40'
      g.fillRect(0, 0, w, h)
      drawDebrief(g, w, h, me.respawn, opts.loss, code, touch, diedAt >= 0 ? t - diedAt : -1, !!opts.reduced)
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
    const hpFrac=clamp(me.hp/maxHp,0,1)
    const holding=t<hpHoldUntil
    if(holding)trail=Math.max(trail,hpFrac)
    else trail=Math.max(hpFrac,trail-.55*dt)
    const hitAge=t-hpHitAt
    const hitFlash=hitAge>=0&&hitAge<0.28?clamp(1-hitAge/0.28,0,1):0
    const shakeAmp=clamp(3+(hpHitDmg/maxHp)*12,3,6)
    hpHitScratch.hitAge=hitAge
    hpHitScratch.holding=holding
    hpHitScratch.trailFrac=trail
    hpHitScratch.lastDmg=hpHitDmg
    hpHitScratch.hitFlash=hitFlash
    hpHitScratch.shakeX=!opts.reduced&&hitAge>=0&&hitAge<0.22?Math.sin(hitAge*88)*shakeAmp*(1-hitAge/0.22):0

    const edge=Math.min(matchLimits.x-Math.abs(me.x),matchLimits.z-Math.abs(me.z),matchLimits.y-me.y)
    const stacked=touch&&vertical&&w<620&&!track.active
    const hasDoc=typeof document!=='undefined'
    if(hasDoc&&(!domInviteEl||domInviteEl.isConnected===false))domInviteEl=document.getElementById('hudInvite')
    const inviteEl=hasDoc?domInviteEl:null
    const inviteDomShown=inviteEl?.hidden===false
    const invitePlacement=inviteDomShown?(inviteEl?.dataset?.placement||''):''
    const inviteLayoutChanged=inviteDomShown!==prevInviteShown||invitePlacement!==prevInvitePlacement
    const inviteClearance=stacked&&(opts.online||inviteDomShown)&&!scoped?40:0
    let compactY=y+(opts.diagnostics?56:31)+inviteClearance
    // Reserve active live #notice DOM rect (if visible) and top-right miniRoster so
    // flightWarning (`DESCEND`) and bearing (`ICC`) stay 0px-overlap on every viewport,
    // caching measured DOM boxes across 120Hz frames to avoid synchronous UpdateLayoutTree reflows.
    const needBearingDom=!stop&&flight&&!track.active&&Boolean(opts.markers)
    const layoutChanged=domRectsW!==w||domRectsH!==h||domRectsTouch!==touch||domRectsStacked!==stacked
    const staleDomRects=layoutChanged||!Number.isFinite(t)||Math.abs(t-domRectsAt)>=1.5
    if(hasDoc&&(!domNoticeEl||domNoticeEl.isConnected===false))domNoticeEl=document.getElementById('notice')
    const noticeEl=hasDoc?domNoticeEl:null
    const noticeShown=Boolean(noticeEl&&noticeEl.classList?.contains('visible'))
    const noticeText=noticeShown?(noticeEl.textContent||''):''
    if(!noticeShown){
      hasNoticeRect=false
    }else if(!prevNoticeShown||noticeText!==prevNoticeText||inviteLayoutChanged||staleDomRects){
      const nr=noticeEl.getBoundingClientRect?.()
      if(nr&&nr.width>1&&nr.height>1){
        const offTop=Number(noticeEl.offsetTop),offH=Number(noticeEl.offsetHeight)
        const settledBottom=(offH>0&&Number.isFinite(offTop)&&offTop>=0)?(offTop+offH):nr.bottom
        const settledTop=(offH>0&&Number.isFinite(offTop)&&offTop>=0)?offTop:nr.top
        noticeRectScratch.left=nr.left;noticeRectScratch.top=Math.min(nr.top,settledTop)
        noticeRectScratch.right=nr.right;noticeRectScratch.bottom=Math.max(nr.bottom,settledBottom)
        hasNoticeRect=true
      }else hasNoticeRect=false
    }
    prevNoticeShown=noticeShown
    prevNoticeText=noticeText
    const noticeRect=hasNoticeRect?noticeRectScratch:null

    let inviteRect=null,rchatRect=null,emoteRect=null,chatBtnRect=null
    if(needBearingDom||stacked){
      if(!inviteDomShown){
        hasInviteRect=false
      }else if(inviteLayoutChanged||staleDomRects){
        const ir=inviteEl.getBoundingClientRect?.()
        if(ir&&ir.width>1&&ir.height>1){
          inviteRectScratch.left=ir.left;inviteRectScratch.top=ir.top
          inviteRectScratch.right=ir.right;inviteRectScratch.bottom=ir.bottom
          hasInviteRect=true
        }else hasInviteRect=false
      }
      prevInviteShown=inviteDomShown
      prevInvitePlacement=invitePlacement
      inviteRect=(needBearingDom&&hasInviteRect)?inviteRectScratch:null
      if(stacked&&!scoped&&inviteDomShown&&hasInviteRect&&inviteRectScratch.bottom>0){
        compactY=Math.max(compactY,Math.round(inviteRectScratch.bottom+8))
      }

      if(hasDoc&&needBearingDom){
        if(!domRchatRootEl||domRchatRootEl.isConnected===false)domRchatRootEl=document.querySelector('.rchat-root')
        if(!domRchatLogEl||domRchatLogEl.isConnected===false){
          domRchatLogEl=domRchatRootEl?.querySelector?.('.rchat-log')||document.querySelector('.rchat-log')
        }
        const rchatActive=domRchatRootEl
          ? (!domRchatRootEl.hidden&&!domRchatRootEl.classList?.contains('is-faded'))
          : true
        const rchatShown=Boolean(rchatActive&&domRchatLogEl&&!domRchatLogEl.hidden)
        if(!rchatShown){
          hasRchatRect=false
        }else if(!prevRchatShown||staleDomRects){
          const rr=domRchatLogEl.getBoundingClientRect?.()
          if(rr&&rr.width>1&&rr.height>1){
            rchatRectScratch.left=rr.left;rchatRectScratch.top=rr.top
            rchatRectScratch.right=rr.right;rchatRectScratch.bottom=rr.bottom
            hasRchatRect=true
          }else hasRchatRect=false
        }
        prevRchatShown=rchatShown
        rchatRect=hasRchatRect?rchatRectScratch:null
      }

      if(hasDoc&&(touch||stacked||needBearingDom)){
        if(touch||stacked){
          if(!domEmoteEl||domEmoteEl.isConnected===false)domEmoteEl=document.querySelector('.cwheel-mobile-btn')
          const emoteShown=Boolean(domEmoteEl&&!domEmoteEl.hidden)
          if(!emoteShown){
            hasEmoteRect=false
          }else if(!prevEmoteShown||staleDomRects){
            const er=domEmoteEl.getBoundingClientRect?.()
            if(er&&er.width>1&&er.height>1){
              emoteRectScratch.left=er.left;emoteRectScratch.top=er.top
              emoteRectScratch.right=er.right;emoteRectScratch.bottom=er.bottom
              hasEmoteRect=true
            }else hasEmoteRect=false
          }
          prevEmoteShown=emoteShown
          emoteRect=hasEmoteRect?emoteRectScratch:null

          if(needBearingDom){
            if(!domChatBtnEl||domChatBtnEl.isConnected===false)domChatBtnEl=document.querySelector('.rchat-mobile-btn')
            const chatBtnShown=Boolean(domChatBtnEl&&!domChatBtnEl.hidden)
            if(!chatBtnShown){
              hasChatBtnRect=false
            }else if(!prevChatBtnShown||staleDomRects){
              const cr=domChatBtnEl.getBoundingClientRect?.()
              if(cr&&cr.width>1&&cr.height>1){
                chatBtnRectScratch.left=cr.left;chatBtnRectScratch.top=cr.top
                chatBtnRectScratch.right=cr.right;chatBtnRectScratch.bottom=cr.bottom
                hasChatBtnRect=true
              }else hasChatBtnRect=false
            }
            prevChatBtnShown=chatBtnShown
            chatBtnRect=hasChatBtnRect?chatBtnRectScratch:null
          }
        }
      }
    }else{
      prevInviteShown=inviteDomShown
      prevInvitePlacement=invitePlacement
      if(!inviteDomShown)hasInviteRect=false
    }
    if(staleDomRects){
      domRectsAt=Number.isFinite(t)?t:0
      domRectsW=w;domRectsH=h;domRectsTouch=touch;domRectsStacked=stacked
    }
    let fwMinY=stacked?compactY+(cruising?109:130):0
    if(stacked&&miniRosterBox&&miniRosterBox.bottom>0){
      fwMinY=Math.max(fwMinY,miniRosterBox.bottom+21)
    }
    if(noticeRect&&noticeRect.right>w/2-125&&noticeRect.left<w/2+125&&noticeRect.top<h*0.48){
      fwMinY=Math.max(fwMinY,noticeRect.bottom+23)
    }
    let fwCenterX=w/2
    if(stacked&&emoteRect){
      const fwBottomEst=Math.round(Math.max(h*.29,fwMinY))+16
      if(fwBottomEst>emoteRect.top-4&&fwCenterX-91<emoteRect.right+6){
        const maxRight=(layout?.guard?.left??w-18)-6
        fwCenterX=Math.min(Math.max(fwCenterX,emoteRect.right+97),maxRight-92)
      }
    }
    let fwRect=null
    if(state.airspace){
      fwRect=flightWarning(g,w,h,me,camera,state.airspace,zh,fwMinY,fwRectScratch,fwCenterX)
    }else if(edge<10){
      const edgeTop=Math.round(Math.max(h*.29,fwMinY>0?fwMinY-14:0))
      glass(g,w/2-112,edgeTop,224,28,14,'rgba(8,22,36,0.68)','rgba(255,212,100,0.48)',false)
      type(g,translate('AIRSPACE LIMIT • TURN BACK','空域邊界，請轉向',code),w/2,edgeTop+14,14,gold,'center',208)
      fwRectScratch.left=w/2-112;fwRectScratch.top=edgeTop
      fwRectScratch.right=w/2+112;fwRectScratch.bottom=edgeTop+28
      fwRectScratch.width=224;fwRectScratch.height=28;fwRectScratch.compact=false
      fwRect=fwRectScratch
    }
    hudRectsScratch.flightWarning=fwRect
    if(stacked){
      const stLeft=Math.max(x,tools.right+8)
      stackedRectScratch.left=stLeft;stackedRectScratch.top=compactY
      stackedRectScratch.right=stLeft+146;stackedRectScratch.bottom=compactY+88
      hudRectsScratch.stackedHpAmmo=stackedRectScratch
    }
    if(!stop&&flight&&!track.active&&opts.markers){
      bearingAvoidScratch.length=0
      if(fwRect)bearingAvoidScratch.push(fwRect)
      if(noticeRect)bearingAvoidScratch.push(noticeRect)
      if(inviteRect)bearingAvoidScratch.push(inviteRect)
      if(rchatRect)bearingAvoidScratch.push(rchatRect)
      if(emoteRect)bearingAvoidScratch.push(emoteRect)
      if(chatBtnRect)bearingAvoidScratch.push(chatBtnRect)
      if(miniRosterBox)bearingAvoidScratch.push(miniRosterBox)
      if(compassBox)bearingAvoidScratch.push(compassBox)
      if(stacked)bearingAvoidScratch.push(stackedRectScratch)
      if(!track.active||w>610){
        radarRectScratch.left=rX-radius;radarRectScratch.top=rY-radius
        radarRectScratch.right=rX+radius;radarRectScratch.bottom=rY+radius
        bearingAvoidScratch.push(radarRectScratch)
      }
      if(touch&&layout){
        if(layout.tools?.width)bearingAvoidScratch.push(layout.tools)
        if(layout.guard?.width)bearingAvoidScratch.push(layout.guard)
        if(layout.fire?.width)bearingAvoidScratch.push(layout.fire)
        if(layout.keys?.width)bearingAvoidScratch.push(layout.keys)
        if(layout.stick?.width)bearingAvoidScratch.push(layout.stick)
      }
      hudRectsScratch.bearing=bearing(g,w,h,me,camera,code,bearingBottomCap,safe+50,bearingAvoidScratch,bearingRectScratch,12+safeLeft,w-12-safeRight)
    }
    if(!(opts.scope?.open>0.02)&&pilotHasSniperScope(me,curWeapon)&&!me.stow&&!me.guard&&!sniperUsed){
      const since = t - sniperEquipAt
      if (since >= 0 && since < 6.5) {
        let promptBlocked=false
        if(touch&&w>h){
          const promptCy=Math.max(96,Math.round(h/2-52))
          const pTop=promptCy-18,pBot=promptCy+18,pLeft=w/2-145,pRight=w/2+145
          const bRect=hudRectsScratch.bearing
          promptBlocked=Boolean(
            (fwRect&&pRight>fwRect.left&&pLeft<fwRect.right&&pBot>fwRect.top&&pTop<fwRect.bottom)
            ||(noticeRect&&pRight>noticeRect.left&&pLeft<noticeRect.right&&pBot>noticeRect.top&&pTop<noticeRect.bottom)
            ||(bRect&&pRight>bRect.left&&pLeft<bRect.right&&pBot>bRect.top&&pTop<bRect.bottom)
          )
        }
        if(!promptBlocked){
          const a = Math.min(1, since / 0.25) * Math.min(1, (6.5 - since) / 0.8)
          const touchShieldTop = touch && layout?.y ? (cruising ? layout.y - 6 : layout.y - 26) : 0
          drawSniperPrompt(g, w, h, a, code, touch, !!opts.reduced, t, touchShieldTop)
        }
      }
    }
    const compactCockpit=opts.cockpit&&opts.cockpitConsole&&w<900
    const blocked = stop ? [layout?.tools, layout?.keys, layout?.fire, layout?.guard, layout?.stick].filter(Boolean) : null
    const reserve = stop ? (left, top, width, height) => blocked.push({ left, top, right: left + width, bottom: top + height }) : null
    if (reserve) {
      if (!track.active || w > 610) reserve(rX - radius - 4, rY - radius - 4, (radius + 4) * 2, (radius + 4) * 2)
      if (!touch) reserve(hudLeft, menuY, ctrl.width + 6, ctrl.height)
      if (compassBox) blocked.push(compassBox)
      if (miniRosterBox) blocked.push(miniRosterBox)
      const netH = opts.diagnostics ? 52 : 27
      if (dock > 0) reserve(pad + safeLeft, layout.keys.bottom - netH * dock, 150 * dock, netH * dock)
      else reserve(x, y, 150 * uiScale, netH * uiScale)
    }
    let showStandaloneAutoHeal=false
    if(scoped&&touch){
      showStandaloneAutoHeal=false
    }else if(stacked){
      // The sight and the pilot overlap the thumb controls on short phones.
      // Stack readings under the network meter, clear of the model.
      fit(g,Math.max(x,tools.right+8)+146,compactY,1,()=>compact(g,me,code,cruising,opts,true,hpHitScratch))
      reserve?.(Math.max(x, tools.right + 8), compactY, 152, 84)
      showStandaloneAutoHeal=true
    }else if(touch||w<550||compactCockpit){
      const box=layout||{x:w/2,y:compactCockpit?h*consoleTop-43:h-65-safeBottom,s:Math.min(1,(w-24)/296)}
      fit(g,box.x,box.y,box.s,()=>compact(g,me,code,cruising,opts,false,hpHitScratch))
      reserve?.(box.x - 146 * box.s, box.y, 292 * box.s, 41 * box.s)
      showStandaloneAutoHeal=true
    }else{
      const size=opts.cockpit&&opts.cockpitConsole?Math.min(scale,(w*.30-hudLeft)/332):scale
      fit(g,hudLeft,h-pad-safeBottom,size,()=>cruising?velocity(g,me,weather,code):armor(g,me,code,t,trail,opts,hpHitScratch))
      if(gpuHud&&!cruising)glassLayoutScratch.armor={x:hudLeft-10*size,y:h-pad-safeBottom-72*size,w:268*size,h:82*size,radius:16*size}
      if(!(opts.cockpit&&opts.cockpitConsole)){
        fit(g,w/2,h-pad-safeBottom-46*size,size,()=>ultRing(g,me,code,t,opts.reduced))
      }
      fit(g,hudRight,h-pad-safeBottom,size,()=>weapons(g,me,code,opts,t))
      if(gpuHud)glassLayoutScratch.weapons={x:hudRight-312*size,y:h-pad-safeBottom-66*size,w:312*size,h:48*size,radius:11*size}
      reserve?.(0, h - pad - safeBottom - 108 * scale, w, pad + safeBottom + 108 * scale)
      showStandaloneAutoHeal=cruising
    }
    if(showStandaloneAutoHeal&&me.hp>0&&me.autoHealing&&me.hp<me.maxHp){
      const ahY=touch&&layout?.y?Math.max(safe+54,layout.y-28):undefined
      drawAutoHealBadge(g,me,w,h,t,code,{scale,touch,reduced:!!opts.reduced,y:ahY,safeBottom})
    }
    if(me.hp>0&&!cruising&&!scoped){
      const box=layout||{x:w/2,y:compactCockpit?h*consoleTop-43:h-65-safeBottom,s:Math.min(1,(w-24)/296)}
      const size=opts.cockpit&&opts.cockpitConsole?Math.min(scale,(w*.30-hudLeft)/332):scale
      const shW=stacked?148:touch?Math.max(122,Math.round(142*box.s)):248
      const shScale=stacked||touch?1:size
      const shX=stacked?Math.max(x,tools.right+8):touch?Math.round(box.x-146*box.s):hudLeft
      const shY=stacked?Math.max(safe+54,compactY+91):touch?Math.max(safe+54,box.y-22):Math.round(h-pad-safeBottom-98*size)
      if(me.maxShieldHp>0){
        const sb=drawShieldStatusPill(g,shX,shY,shW,me,opts,code,state.time??t,!!opts.reduced,shScale)
        hudRectsScratch.shieldPill=sb
        if(gpuHud&&sb)glassLayoutScratch.shieldPill={left:sb.left,top:sb.top,right:sb.right,bottom:sb.bottom,radius:9*shScale}
      }
      const limbY=Math.max(safe+54,shY-26*shScale)
      hudRectsScratch.limbStatus=drawLimbStatusIndicator(g,shX,limbY,me,opts,code,state.time??t,!!opts.reduced,shScale)
      if(curWeapon===6){
        const dmX=stacked?Math.max(x,tools.right+8):touch?Math.max(8+safeLeft,Math.round(box.x+146*box.s-80)):hudRight
        const dmY=stacked?Math.max(safe+54,compactY+112):touch?Math.max(safe+54,box.y-23):Math.round(h-pad-safeBottom-178*size)
        const db=drawDragoonModeBadge(g,dmX,dmY,opts.dragoonMode??me.dragoonMode??0,code,true,touch||stacked,{
          scale:touch||stacked?1:size,
          alignRight:!(touch||stacked),
          swarmLeft:me.dragoonSwarmLeft,
          swarmCd:me.dragoonSwarmCd,
          swarmCdMax:me.dragoonSwarmCdMax
        })
        hudRectsScratch.dragoonBadge=db
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10*shScale}
      }else if(curWeapon===2&&!touch){
        const salvoOn=Boolean(opts.twinSalvoMode)
        const dmY=Math.round(h-pad-safeBottom-178*size)
        const label=salvoOn?translate('TWIN SALVO','雙槍齊射',code):translate('RAPID FIRE','高速連射',code)
        const db=drawWeaponModeBadge(g,hudRight,dmY,'2',label,salvoOn,true,false,size,true)
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10*size}
      }else if(curWeapon===1&&!touch){
        const dmY=Math.round(h-pad-safeBottom-178*size)
        const db=drawWeaponModeBadge(g,hudRight,dmY,'SHIFT+LMB',translate('DASH SLASH','突進重斬',code),false,true,false,size,true)
        if(gpuHud&&db)glassLayoutScratch.dragoonBadge={left:db.left,top:db.top,right:db.right,bottom:db.bottom,radius:10*size}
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
    getLastHudRects:()=>hudRectsScratch,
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

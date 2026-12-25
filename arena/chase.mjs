import * as T from 'three'
import {arsenal} from './arsenal.mjs'
import {cameraLead} from './camera-lead.mjs'
import {blocked,obstruction,floorAt} from './map.mjs'
import { PILOT_HIT_RADIUS } from './sim-constants.mjs'
import {bodyBetween} from './sim-structures.mjs'
import {createSniperOptics,SNIPER_SCOPED_RANGE} from './sniper-scope.mjs'
import {createCollapseShake} from './collapse-feel.mjs'
import {isShowcaseEmote} from './emote-poses.mjs'

const {damp,clamp,lerp,smoothstep}=T.MathUtils
const SHOT_KICK={3:.14,5:.19,6:.12,7:.26,8:.29}
const SHOWCASE_YAW_OFFSET=2.68 // ~154 deg heroic right-front 3/4 angle (~26 deg right of nose)
const SHOWCASE_RADIUS=8.4
const SHOWCASE_RADIUS_PORTRAIT=10.6
const SHOWCASE_HEIGHT=0.72
const SHOWCASE_LOOK_Y=0.28
const MIN_3P_AIM_AHEAD=4.5

// Pre-allocated scratch vectors for zero-GC crosshair ray convergence.
const _aimRayStart=new T.Vector3()
const _aimFarEnd=new T.Vector3()
const _sPivot=new T.Vector3()
const _sFwd=new T.Vector3()
const _sRight=new T.Vector3()
const _sBack=new T.Vector3()
const _sEye=new T.Vector3()
const _sFlip=new T.Vector3()
const _sTarget=new T.Vector3()
const _sCamPos=new T.Vector3()
const _sCamDir=new T.Vector3()

export function aimRangeForWeapon(weapon,scoped=false){
  if(weapon===5)return scoped?SNIPER_SCOPED_RANGE:(arsenal[5]?.range||120)
  if(weapon===1)return 24
  return arsenal[weapon]?.range||76
}

/**
 * Cast the exact unshaken camera-center ray (`camPos + t * camDir`) up to active weapon range
 * against enemy pilot spheres, buildings/terrain (`obstruction`), and dynamic/static props
 * (`bodyBetween`), clamping 3P hits so objects behind the pilot (`dot(hit - pivot, camDir) < 4.5`)
 * never invert launch direction. Returns world aim point + exact `(yaw, pitch)` from `pivot`.
 */
export function resolveCrosshairAim(camPos,camDir,pivot,state,me,weapon=2,scoped=false,out=null){
  const res=out||{x:0,y:0,z:0,yaw:0,pitch:0,distance:0,hitKind:'sky',targetId:-1}
  const len=Math.hypot(camDir.x,camDir.y,camDir.z)||1
  const dx=camDir.x/len,dy=camDir.y/len,dz=camDir.z/len
  const reach=aimRangeForWeapon(weapon,scoped)
  const pilotAlong=(pivot.x-camPos.x)*dx+(pivot.y-camPos.y)*dy+(pivot.z-camPos.z)*dz
  const minT=pilotAlong>0.25?pilotAlong+MIN_3P_AIM_AHEAD:0.5
  const maxT=Math.max(minT+1,Math.max(0,pilotAlong)+reach)
  const span=maxT-minT

  _aimRayStart.set(camPos.x+dx*minT,camPos.y+dy*minT,camPos.z+dz*minT)
  _aimFarEnd.set(camPos.x+dx*maxT,camPos.y+dy*maxT,camPos.z+dz*maxT)

  let bestT=maxT
  let hitKind='sky'
  let targetId=-1

  // (b) Buildings / terrain occlusion
  const obsT=obstruction(_aimRayStart,_aimFarEnd,0,state?.damageChunks,state?.airspace)
  if(obsT<1){
    const tObs=minT+obsT*span
    if(tObs<bestT){bestT=tObs;hitKind='world'}
  }

  // (c) Dynamic vehicles / bridges / destructible static props
  if(state){
    const body=bodyBetween(state,_aimRayStart,_aimFarEnd,state.time??0)
    if(body&&Number.isFinite(body.t)&&body.t<1){
      const tBody=minT+body.t*span
      if(tBody<bestT){bestT=tBody;hitKind='prop'}
    }
  }

  // (a) Enemy pilot spheres (PILOT_HIT_RADIUS)
  const players=state?.players
  if(players){
    const r2=PILOT_HIT_RADIUS*PILOT_HIT_RADIUS
    for(let i=0;i<players.length;i++){
      const q=players[i]
      if(!q||q.vacant||q.distant||q.hp<=0)continue
      if(me&&(q.id===me.id||q.team===me.team))continue
      const ocx=q.x-camPos.x,ocy=(q.y+1.6)-camPos.y,ocz=q.z-camPos.z
      const proj=ocx*dx+ocy*dy+ocz*dz
      if(proj<minT-PILOT_HIT_RADIUS||proj>bestT+PILOT_HIT_RADIUS)continue
      const perp2=(ocx*ocx+ocy*ocy+ocz*ocz)-proj*proj
      if(perp2>r2)continue
      const halfChord=Math.sqrt(Math.max(0,r2-perp2))
      const tEnter=proj-halfChord
      const tExit=proj+halfChord
      if(tExit<minT)continue
      const tHit=tEnter>=minT?tEnter:Math.max(minT,proj)
      if(tHit<bestT){
        bestT=Math.min(bestT,Math.max(minT,proj))
        hitKind='pilot'
        targetId=q.id
      }
    }
  }

  const ax=camPos.x+dx*bestT
  const ay=camPos.y+dy*bestT
  const az=camPos.z+dz*bestT
  const vx=ax-pivot.x,vy=ay-pivot.y,vz=az-pivot.z
  const horiz=Math.hypot(vx,vz)
  res.x=ax;res.y=ay;res.z=az
  res.yaw=horiz>1e-6?Math.atan2(vx,-vz):(me?.yaw??0)
  res.pitch=clamp(Math.atan2(vy,Math.max(1e-6,horiz)),-1.52,1.52)
  res.distance=Math.hypot(vx,vy,vz)
  res.hitKind=hitKind
  res.targetId=targetId
  return res
}

/**
 * Analytical zero-latency 3P/1P camera ray convergence matching `chase().update()`.
 * Runs directly on the main thread before `step()` / `transmit()` so both main-thread
 * AND OffscreenCanvas Worker modes achieve 0ms crosshair-accurate firing.
 */
export function solveAimForInput(me,input,state,opts=null,out=null){
  const yaw=input?.yaw??me?.yaw??0
  const pitch=input?.pitch??me?.pitch??0
  const weapon=input?.weapon??me?.weapon??2
  const cockpit=Boolean(opts?.cockpit)
  const scopeOpen=Number(opts?.scopeOpen??(opts?.scoped?1:0))
  const scoped=Boolean(opts?.scoped||scopeOpen>.35)
  _sPivot.set(me.x,me.y+1.6,me.z)
  _sFwd.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch))
  if(cockpit||(scoped&&scopeOpen>=.99)||!(me.hp>0)){
    return resolveCrosshairAim(_sPivot,_sFwd,_sPivot,state,me,weapon,scoped,out)
  }
  const aspect=Number.isFinite(opts?.aspect)&&opts.aspect>0?opts.aspect:16/9
  const portrait=aspect<.92
  const width=portrait?0:Math.min(1,aspect/1.55)
  const viewMode=opts?.view|0
  const home=viewMode===2,distant=viewMode===1
  const combat=(!state?.flight||state?.pvp)&&me.hp>0
  const accel=Math.min(1,Math.hypot(me.vx||0,me.vy||0,me.vz||0)/53)
  const shift=me.hp===0?0:me.dashing?(state?.airspace?accel:1):accel*.44
  const locked=!scoped&&me.target>=0&&Boolean(input?.lock)
  const manual=combat&&!input?.lock&&!input?.stow&&input?.guard!==3&&
    (weapon===2||weapon===9||weapon===10||input?.guard===1||input?.guard===2)
  const zeroDist=manual?rifleZero:30
  const foe=(locked||(!scoped&&me.target>=0&&me.lockState==='red'))?state?.players?.[me.target]:null
  let reach=foe?_sPivot.distanceTo(_sTarget.set(foe.x,foe.y+1.6,foe.z)):combat?zeroDist:42
  const reachBack=(distant?12.7:home?6.5:9.18)+(portrait?3.25:0)+shift*1.3
  const mount=home?(combat?2.42:1.4):distant?3.95:combat?2.34:1.94
  const offset=home?0:width*(distant?2.85:2.55)
  const sideVal=Number.isFinite(opts?.side)?opts.side:1
  _sRight.set(Math.cos(yaw),0,Math.sin(yaw))
  _sBack.crossVectors(_sRight,_sFwd)
  const damageChunks=state?.damageChunks
  if(!foe&&combat&&state?.players){
    for(const p of state.players){
      if(!p||p.vacant||p.distant||p.team===me.team||p.hp<=0)continue
      _sTarget.set(p.x-me.x,p.y-me.y,p.z-me.z)
      const d=_sTarget.length()
      if(d<=3||d>=30||d>=reach)continue
      const along=_sTarget.dot(_sFwd)
      if(!manual){
        if(along>d*.975)reach=d
        continue
      }
      const depth=closeFocus(_sTarget,d,along,_sRight,_sBack,sideVal*offset,mount,reachBack,zeroDist)
      if(depth<reach&&!blocked(_sPivot,_sTarget.add(_sPivot),0,damageChunks,state?.airspace))reach=depth
    }
  }
  const close=combat?clamp(3.6/Math.max(reach,.5)-.287,0,1):0
  const length=Math.hypot(reachBack,mount)
  const arc=Math.atan2(mount,reachBack)
  const angle=arc+(1.11-arc)*close
  const over=Math.max(.04,1.38+pitch)
  const floor=floorAt(me.x,me.z,0,damageChunks,me.y,3.2,state?.airspace)
  const lower=pitch-Math.asin(clamp((_sPivot.y-floor-1.03)/length,0,1))
  const elevation=Math.min(over,Math.max(angle,lower))
  const height=length*Math.sin(elevation)
  const behind=length*Math.cos(elevation)
  const extra=angle-elevation
  const lateral=offset+(1.05+extra*6)*close
  _sEye.copy(_sPivot).addScaledVector(_sFwd,-behind).addScaledVector(_sBack,height).addScaledVector(_sRight,lateral*sideVal)
  let hit=obstruction(_sPivot,_sEye,.31,damageChunks,state?.airspace)
  if(Math.abs(sideVal-1)<1e-4&&!me.dashing&&hit<.52){
    _sFlip.copy(_sEye).addScaledVector(_sRight,-2*lateral)
    const other=obstruction(_sPivot,_sFlip,.31,damageChunks,state?.airspace)
    if(other>hit+.25){_sEye.copy(_sFlip);hit=other}
  }
  const dist=Math.max(.035,hit-.013)
  _sCamPos.lerpVectors(_sPivot,_sEye,Math.min(1,dist))
  const scopeBlend=scopeOpen>0&&me.hp>0?smoothstep(scopeOpen,0,1):0
  if(scopeBlend>0)_sCamPos.lerp(_sPivot,scopeBlend)
  _sCamPos.y=Math.max(floor+.35,_sCamPos.y)
  if(scopeBlend<1){
    const clampedHit=obstruction(_sPivot,_sCamPos,.2,damageChunks,state?.airspace)
    if(clampedHit<1)_sCamPos.lerpVectors(_sPivot,_sCamPos,Math.max(.035,clampedHit-.013))
  }
  let aimReach=reach
  if(combat&&!foe&&!locked&&!scoped){
    const aimWall=obstruction(_sPivot,_sTarget.copy(_sPivot).addScaledVector(_sFwd,reach),0,damageChunks,state?.airspace)
    if(aimWall<1)aimReach=Math.max(4,aimWall*reach)
  }
  _sTarget.copy(_sPivot).addScaledVector(_sFwd,aimReach)
  _sCamDir.copy(_sTarget).sub(_sCamPos).normalize()
  return resolveCrosshairAim(_sCamPos,_sCamDir,_sPivot,state,me,weapon,scoped,out)
}

// Peak-normalized two-pole impulse response for smooth, frame-rate-invariant camera recoil.
function pulse(decay,rise){
  const gain=(rise/(rise-decay))/(decay/rise)**(decay/(rise-decay))
  let drive=0,value=0
  return {
    reset(){drive=value=0},
    kick(amount,cap){
      if(!amount)return
      if(cap&&drive*amount>0){
        drive+=amount*Math.max(0,1-Math.abs(drive)/cap)
      }else{
        drive=cap?clamp(drive+amount,-cap,cap):drive+amount
      }
    },
    step(dt){
      if(!(dt>0))return value
      const ed=Math.exp(-decay*dt),er=Math.exp(-rise*dt)
      value=value*er+drive*gain*(ed-er)
      drive*=ed
      return value
    }
  }
}

// Equalize the projected offset as a fraction of rifle tolerance at
// 30 and 76 units. This changes only the convergence of the camera.
// The pilot, command and ballistic ray all retain the original angles.
const rifleZero=49.62

// Close contacts already control the depth of the shoulder camera.
// Blend across both the pilot and the offset sight line so a pass at
// the edge of the old cone cannot leave two apparent centers.
function closeFocus(delta,d,along,right,up,side,height,boom,zero){
  if(along<=d*.2)return zero
  const x=right.dot(delta),y=up.dot(delta)
  const k=clamp((x*side+y*height)/(side*side+height*height),0,.85)
  const offset=Math.hypot(x-k*side,y-k*height)
  const inner=d*.223
  if(offset>=inner+4)return zero
  const weight=(1-T.MathUtils.smoothstep(offset,inner,inner+4))*
    (1-T.MathUtils.smoothstep(d,24,30))*T.MathUtils.smoothstep(along/d,.2,.62)
  return 1/(weight/(boom+d)+(1-weight)/(boom+zero))-boom
}

export function chase(camera){
  const forward=new T.Vector3(),right=new T.Vector3(),back=new T.Vector3()
  const eye=new T.Vector3(),target=new T.Vector3(),pivot=new T.Vector3()
  const basePos=new T.Vector3(),baseDir=new T.Vector3()
  const showcaseEye=new T.Vector3(),altEye=new T.Vector3(),showcaseTarget=new T.Vector3()
  const limit=cameraLead()
  const up=new T.Vector3(0,1,0),flip=new T.Vector3()
  const recoil=pulse(15,110),rollKick=pulse(16,110)
  const flinchPitch=pulse(14,95),flinchRoll=pulse(14,95)
  const collapseShake=createCollapseShake()
  const traumaImpulse={kind:'impact',x:0,y:0,z:0,mass:0,speed:0}
  const traumaOrigin={x:0,y:0,z:0}
  const aimState={x:0,y:1.6,z:-30,yaw:0,pitch:0,distance:30,hitKind:'sky',targetId:-1}
  let cockpit=false,zoom=0,view=0,shock=0,dist=1,side=1,targetSide=1,roll=0,fov=54,strike=0
  let near=0,release=0,zero=0,prior=0
  let showcaseBlend=0,showcaseAnchorYaw=0,showcaseSide=-1,showcaseOrbitYaw=0,showcaseOrbitPitch=0,showcaseWasActive=false
  const optics=createSniperOptics()
  let scopeState={active:false,open:0,zoomIndex:0,zoomDisplay:0,zoom:2,fov:26,sensitivityScale:1,charge:0,phase:0,readyPulse:0,critPulse:0,stealth:false,revealLeft:0,rangeInfo:null,cues:{active:false,charge:0,scopeIn:false,scopeOut:false,zoomChanged:false,zoomPitch:1,tick50:false,tick75:false,ready100:false,critHit:false}}
  const resetView=()=>{
    near=release=zero=prior=zoom=0
    dist=1;side=targetSide=1
  }
  const reset=()=>{
    near=release=zero=prior=zoom=shock=roll=strike=0
    showcaseBlend=showcaseAnchorYaw=showcaseOrbitYaw=showcaseOrbitPitch=0
    showcaseSide=-1;showcaseWasActive=false
    recoil.reset();rollKick.reset()
    flinchPitch.reset();flinchRoll.reset()
    collapseShake.reset()
    optics.reset()
    scopeState={active:false,open:0,zoomIndex:0,zoomDisplay:0,zoom:2,fov:26,sensitivityScale:1,charge:0,phase:0,readyPulse:0,critPulse:0,stealth:false,revealLeft:0,rangeInfo:null,cues:{active:false,charge:0,scopeIn:false,scopeOut:false,zoomChanged:false,zoomPitch:1,tick50:false,tick75:false,ready100:false,critHit:false}}
    dist=side=targetSide=1;fov=54
  }
  function update(me,input,dt,events,t,state,reduced=false){
    const step=Number.isFinite(dt)&&dt>0?dt:0
    scopeState=optics.update(me,input,events,step,state?.time??t,state,reduced)
    const scopedView=scopeState.open>.35&&me.hp>0
    const locked=!scopeState.active&&me.target>=0&&!!input.lock
    const yaw=input.yaw??me.yaw, pitch=input.pitch??me.pitch
    const accel=Math.min(1,Math.hypot(me.vx,me.vy,me.vz)/53)
    const shift=me.hp===0?0:me.dashing?(state.airspace?accel:1):accel*.44
    traumaOrigin.x=me.x;traumaOrigin.y=me.y+1.6;traumaOrigin.z=me.z
    if(reduced){
      recoil.reset();rollKick.reset()
      flinchPitch.reset();flinchRoll.reset()
      collapseShake.reset()
      strike=shock=0
    }else{
      let burst=false,salvoKick=false,droneKick=false
      const rightX=Math.cos(yaw),rightZ=Math.sin(yaw)
      const fwdX=Math.sin(yaw),fwdZ=-Math.cos(yaw)
      for(const e of events){
        if(e.id===me.id){
          if(e.type==='spawn'){
            recoil.reset();rollKick.reset()
            flinchPitch.reset();flinchRoll.reset()
            collapseShake.reset()
            strike=shock=0;burst=salvoKick=droneKick=false
            continue
          }
          if(e.type==='shot'){
            const w=e.weapon||me.weapon
            const scopedShot=w===5&&(e.scoped||e.hand===3||scopeState.active)
            const amount=scopedShot?.34:(SHOT_KICK[w]||.091)
            recoil.kick(amount,.42)
            const hand=e.hand===1?1:e.hand===2?-1:w===9?1:w===10?-1:0
            if(hand)rollKick.kick(hand*amount*.085,.028)
          }
          if(e.type==='missile'){
            const w=e.weapon||me.weapon
            if(w===3&&!salvoKick){salvoKick=true;recoil.kick(SHOT_KICK[3],.36)}
            else if(w===6&&!droneKick){droneKick=true;recoil.kick(SHOT_KICK[6],.34)}
          }
          if(e.type==='hit'){
            const weight=e.blocked?.32:e.weapon===1?(e.combo===3?1:.62):Math.min(.61,(e.amount||30)*.0048)
            strike=Math.max(strike,weight)
          }
          if(e.type==='kill'){
            // Punchy kill confirmation trauma across 1P, 3P, and scoped views.
            strike=Math.max(strike,1.15)
            traumaImpulse.kind='impact'
            traumaImpulse.x=me.x;traumaImpulse.y=me.y+1.6;traumaImpulse.z=me.z
            traumaImpulse.mass=1800;traumaImpulse.speed=26
            collapseShake.addImpulse(traumaImpulse,traumaOrigin,false)
          }
          if(e.type==='land')shock=Math.max(shock,.12)
          if(e.type==='burst'){
            if(!burst){burst=true;recoil.kick(.24,.34)}
          }
          if(e.type==='slash'){
            const slashKick=e.combo===3?.32:e.combo===2?.20:.14
            recoil.kick(slashKick,.42)
          }
        }
        if(e.type==='hit'&&e.target===me.id){
          const maxHp=Math.max(1,me.maxHp||450)
          const dmg=Math.max(0,Number(e.amount)||0)
          const frac=clamp(dmg/maxHp,0,1)
          const shielded=Boolean(e.blocked||e.justGuard)
          const hitShock=shielded?(e.justGuard?.08:.10):clamp(.18+frac*1.45,.18,.95)
          shock=Math.max(shock,hitShock)
          traumaImpulse.kind=shielded?'yield':'impact'
          traumaImpulse.x=me.x;traumaImpulse.y=me.y+1.6;traumaImpulse.z=me.z
          traumaImpulse.mass=shielded?450:(400+frac*2200)
          traumaImpulse.speed=shielded?8:(12+frac*18)
          collapseShake.addImpulse(traumaImpulse,traumaOrigin,false)
          // Directional pitch/roll flinch away from attacker.
          const att=Number.isInteger(e.id)&&e.id!==me.id?state?.players?.[e.id]:null
          const ax=att?(att.x-me.x):(Number.isFinite(e.x)?e.x-me.x:0)
          const az=att?(att.z-me.z):(Number.isFinite(e.z)?e.z-me.z:0)
          const horiz=Math.hypot(ax,az)
          const flinchMag=shielded?.014:clamp(.022+frac*.095,.022,.11)
          if(horiz>.01){
            const sideDot=(ax*rightX+az*rightZ)/horiz
            const frontDot=(ax*fwdX+az*fwdZ)/horiz
            flinchPitch.kick((frontDot>=0?1:-.75)*flinchMag*(.45+.55*Math.abs(frontDot)),.13)
            flinchRoll.kick(sideDot*flinchMag*1.15,.14)
          }else{
            flinchPitch.kick(flinchMag,.13)
          }
        }
      }
    }
    strike*=Math.exp(-step*14)
    shock=Math.max(0,shock-step*1.8)
    const kick=reduced?0:recoil.step(step)
    const twist=reduced?0:rollKick.step(step)
    const fPitch=reduced?0:flinchPitch.step(step)
    const fRoll=reduced?0:flinchRoll.step(step)
    const quake=collapseShake.step(step,reduced)
    const portrait=camera.aspect<.92
    const showcaseEmote=me.hp>0&&typeof me.emote==='string'&&isShowcaseEmote(me.emote)?me.emote:null
    const hasMoveOrCombat=!!(
      input?.fire||input?.lock||(input?.guard>0)||
      Math.abs(input?.mx||0)>.01||Math.abs(input?.mz||0)>.01||
      input?.jump||input?.boost||input?.dive||scopeState.active
    )
    const showcaseReq=input?.showcase
    const showcaseActive=Boolean(
      showcaseEmote&&!hasMoveOrCombat&&showcaseReq!==false&&(showcaseReq===undefined||showcaseReq.active!==false)
    )
    if(showcaseActive){
      if(!showcaseWasActive){
        showcaseAnchorYaw=Number.isFinite(me.yaw)?me.yaw:yaw
        showcaseSide=-1
      }
      if(showcaseReq&&typeof showcaseReq==='object'){
        showcaseOrbitYaw=Number.isFinite(showcaseReq.orbitYaw)?showcaseReq.orbitYaw:0
        showcaseOrbitPitch=clamp(Number.isFinite(showcaseReq.orbitPitch)?showcaseReq.orbitPitch:0,-.45,.55)
      }else{
        showcaseOrbitYaw=0
        showcaseOrbitPitch=0
      }
      showcaseBlend=damp(showcaseBlend,1,reduced?18:8.5,step)
      if(showcaseBlend>.998)showcaseBlend=1
    }else{
      const returnRate=hasMoveOrCombat?22:10.5
      showcaseBlend=damp(showcaseBlend,0,reduced?24:returnRate,step)
      if(showcaseBlend<.005||(hasMoveOrCombat&&(cockpit||input?.fire||input?.lock||input?.guard>0)))showcaseBlend=0
    }
    showcaseWasActive=showcaseActive
    const showcaseView=showcaseBlend>.01&&me.hp>0&&!scopeState.active
    const inside=((cockpit&&!showcaseView)||scopedView)&&me.hp>0
    const combat=(!state.flight||state.pvp)&&me.hp>0
    const width=portrait?0:Math.min(1,camera.aspect/1.55)
    const home=view===2, distant=view===1
    const baseFov=(cockpit&&!showcaseView?(portrait?78:68):portrait?65:home?49:54)+(reduced?0:shift*8)-4*Number(locked)
    const showcaseFov=portrait?58:48
    const blendedFov=showcaseView?lerp(baseFov,showcaseFov,smoothstep(showcaseBlend,0,1)):baseFov
    const targetFov=scopeState.active?scopeState.fov:blendedFov
    fov=damp(fov,targetFov,scopeState.active?18:9,dt)
    const scopeKickScale=scopedView?Math.max(.34,Math.min(.75,scopeState.fov/26)):1
    if(!reduced)camera.fov=Math.max(2.4,fov-(3.9*strike-3.6*kick)*scopeKickScale)
    if(reduced)camera.fov=fov
    camera.updateProjectionMatrix()
    pivot.set(me.x,me.y+1.6,me.z)
    forward.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch))
    right.set(Math.cos(yaw),0,Math.sin(yaw))
    back.crossVectors(right,forward)
    if(cockpit&&me.hp>0&&!showcaseView){
      // Same sightline as the server's target ray. The panel has an isolated
      // close frustum, so the view can sit inside the pilot collision radius.
      const floor=floorAt(me.x,me.z,0,state.damageChunks,me.y,3.2,state.airspace)
      const slot=input.weapon??me.weapon
      resolveCrosshairAim(pivot,forward,pivot,state,me,slot,scopedView,aimState)
      camera.position.copy(pivot)
      camera.lookAt(target.copy(pivot).add(forward))
      if(!reduced){
        if(quake.joltY)camera.position.y=Math.max(floor+.35,camera.position.y+quake.joltY*.45)
        camera.rotateX(kick*.056+fPitch+shock*.028*Math.cos(t*92)+quake.pitch)
        if(quake.yaw)camera.rotateY(quake.yaw)
        camera.rotateZ(twist+fRoll+strike*.023*Math.sin(t*78)+shock*.042*Math.sin(t*78)+quake.roll)
      }
      camera.updateMatrixWorld()
      return true
    }
    const slot=input.weapon??me.weapon
    const manual=combat&&!input.lock&&!input.stow&&input.guard!==3&&
      (slot===2||slot===9||slot===10||input.guard===1||input.guard===2)
    const sight=manual?rifleZero:30
    zero=zero&&combat&&!locked?damp(zero,sight,24,dt):sight
    const foe=(locked||(!scopeState.active&&me.target>=0&&me.lockState==='red'))?state.players[me.target]:null
    let reach=foe?pivot.distanceTo(target.set(foe.x,foe.y+1.6,foe.z)):combat?zero:42
    const reachBack=(distant?12.7:home?6.5:9.18)+(portrait?3.25:0)+shift*1.3
    const mount=home?(combat?2.42:1.4):distant?3.95:combat?2.34:1.94
    const offset=home?0:width*(distant?2.85:2.55)
    if(!foe&&combat){
      for(const p of state.players){
        if(!p||p.vacant||p.distant||p.team===me.team||p.hp<=0)continue
        target.set(p.x-me.x,p.y-me.y,p.z-me.z)
        const d=target.length()
        if(d<=3||d>=30||d>=reach)continue
        const along=target.dot(forward)
        if(!manual){
          if(along>d*.975)reach=d
          continue
        }
        const depth=closeFocus(target,d,along,right,back,side*offset,mount,reachBack,zero)
        if(depth<reach&&!blocked(pivot,target.add(pivot),0,state.damageChunks,state.airspace))reach=depth
      }
    }
    // Limit only manual rack focus when a close pilot steps out of
    // cover. A view reset and an explicit lock remain immediate.
    if(manual&&prior&&reach<prior){
      const bound=1/(1/(reachBack+prior)+dt*.55)-reachBack
      reach=Math.max(reach,bound)
    }
    const close=combat?clamp(3.6/Math.max(reach,.5)-.287,0,1):0
    zoom=damp(zoom,close,reduced?6.6:close>zoom?11:5.8,dt)
    const length=Math.hypot(reachBack,mount)
    // Orbit above a melee exchange without pitching through the vertical.
    // The target remains at the reticle while both helmets clear each other.
    const arc=Math.atan2(mount,reachBack)
    const angle=arc+(1.11-arc)*zoom
    const over=Math.max(.04,1.38+pitch)
    // Use the pilot's level inside a breach. Intact floors above a tunnel
    // still stop the boom, but they are not the ground below the pilot.
    const {damageChunks}=state
    const floor=floorAt(me.x,me.z,0,damageChunks,me.y,3.2,state.airspace)
    const lower=pitch-Math.asin(clamp((pivot.y-floor-1.03)/length,0,1))
    const elevation=Math.min(over,Math.max(angle,lower))
    const height=length*Math.sin(elevation)
    const behind=length*Math.cos(elevation)
    const extra=angle-elevation
    const lateral=offset+(1.05+extra*6)*zoom
    eye.copy(pivot).addScaledVector(forward,-behind).addScaledVector(back,height).addScaledVector(right,lateral)
    // Retract immediately on contact, release more slowly. A second sweep on
    // the opposite shoulder can recover behind a narrow door or a parapet.
    // Smoothly damp shoulder-swap lateral offset instead of snapping in 1 frame.
    let hit=obstruction(pivot,eye,.31,damageChunks,state.airspace)
    if(targetSide<0||(!me.dashing&&hit<.52)){
      flip.copy(eye).addScaledVector(right,-2*lateral)
      const other=obstruction(pivot,flip,.31,damageChunks,state.airspace)
      if(!me.dashing&&targetSide>0&&other>hit+.25)targetSide=-1
      if(!me.dashing&&targetSide<0&&(hit>.97||other+.16<hit))targetSide=1
    }
    side=damp(side,targetSide,10,step)
    if(Math.abs(side-1)>1e-4){
      eye.addScaledVector(right,(side-1)*lateral)
      hit=obstruction(pivot,eye,.31,damageChunks,state.airspace)
    }
    hit=limit(me,input,dt,state,pivot,eye,hit)
    dist=Math.min(damp(dist,1,7,dt),Math.max(.035,hit-.013))
    camera.position.lerpVectors(pivot,eye,dist)
    // Smoothly blend camera position from 3P chase to pivot across scope open (zero 9.18m teleport).
    const scopeBlend=scopeState.open>0&&me.hp>0?T.MathUtils.smoothstep(scopeState.open,0,1):0
    if(scopeBlend>0)camera.position.lerp(pivot,scopeBlend)
    // Snapshot unshaken camera origin for true crosshair ray convergence.
    basePos.copy(camera.position)
    basePos.y=Math.max(floor+.35,basePos.y)
    if(scopeBlend<1){
      const baseHit=obstruction(pivot,basePos,.2,damageChunks,state.airspace)
      if(baseHit<1)basePos.lerpVectors(pivot,basePos,Math.max(.035,baseHit-.013))
    }
    const rScale=scopedView?Math.max(.32,Math.sqrt(scopeState.fov/54)):1
    if(shock)camera.position.addScaledVector(right,shock*.6*rScale*Math.sin(113*t)).addScaledVector(up,shock*.4*rScale*Math.cos(99*t))
    if(!reduced&&quake.joltY)camera.position.y+=quake.joltY*(scopeBlend>0?1-.55*scopeBlend:1)*rScale
    // Clamp camera against floor and obstructions AFTER shake/quake offsets.
    camera.position.y=Math.max(floor+.35,camera.position.y)
    if(scopeBlend<1){
      const clampedHit=obstruction(pivot,camera.position,.2,damageChunks,state.airspace)
      if(clampedHit<1)camera.position.lerpVectors(pivot,camera.position,Math.max(.035,clampedHit-.013))
    }
    // Passing under the nose drops a close subject from the aim cone.
    // Ease only the vacant sight line, in inverse distance to keep the
    // view change even. A live subject or a lock takes over immediately.
    if(!combat||locked)near=0
    else if(reach<zero){near=reach;release=0}
    else if(near){
      release+=dt
      const w=T.MathUtils.smoothstep(release,0,.14)
      if(w===1)near=0
      else reach=1/((1-w)/(length+near)+w/(length+reach))-length
    }
    prior=manual?reach:0
    let aimReach=reach
    // Converge 3P free-aim reticle onto close buildings/terrain along the weapon ray
    // without triggering close-range melee camera orbit or multi-frame rack lag.
    if(combat&&!foe&&!locked&&!scopeState.active){
      const aimWall=obstruction(pivot,target.copy(pivot).addScaledVector(forward,reach),0,damageChunks,state.airspace)
      if(aimWall<1)aimReach=Math.max(4,aimWall*reach)
    }
    target.copy(pivot).addScaledVector(forward,aimReach)
    baseDir.copy(target).sub(basePos)
    if(baseDir.lengthSq()>1e-8)baseDir.normalize()
    else baseDir.copy(forward)
    resolveCrosshairAim(basePos,baseDir,pivot,state,me,slot,scopedView,aimState)
    camera.lookAt(target)
    const bank=clamp((me.vx*Math.cos(yaw)+me.vz*Math.sin(yaw))/25,-1,1)
    roll=damp(roll,reduced?0:-.047*bank*(1-scopeBlend),7,dt)
    if(showcaseView){
      const sBlend=smoothstep(showcaseBlend,0,1)
      const baseYaw=showcaseAnchorYaw
      const baseRadius=cockpit?.4:Math.hypot(camera.position.x-pivot.x,camera.position.z-pivot.z)
      const radius=lerp(baseRadius,portrait?SHOWCASE_RADIUS_PORTRAIT:SHOWCASE_RADIUS,sBlend)
      const elev=clamp(.11+showcaseOrbitPitch*sBlend,-.35,.72)
      const horiz=radius*Math.cos(elev)
      const vert=radius*Math.sin(elev)+SHOWCASE_HEIGHT*sBlend
      const placeShowcase=(out,yawSign)=>{
        const angle=baseYaw+sBlend*(yawSign*SHOWCASE_YAW_OFFSET+showcaseOrbitYaw)
        out.set(pivot.x-Math.sin(angle)*horiz,pivot.y+vert,pivot.z+Math.cos(angle)*horiz)
        const eyeFloor=floorAt(out.x,out.z,0,damageChunks,Math.max(me.y,out.y),3.2,state.airspace)
        const minCamY=Math.max(floor+.45,eyeFloor+.45,.6)
        if(out.y<minCamY)out.y=minCamY
        return {hit:obstruction(pivot,out,.35,damageChunks,state.airspace),minCamY}
      }
      let primary=placeShowcase(showcaseEye,showcaseSide)
      if(!showcaseOrbitYaw&&showcaseActive&&primary.hit<.55){
        const mirrored=placeShowcase(altEye,-showcaseSide)
        if(mirrored.hit>primary.hit+.25){
          showcaseSide=-showcaseSide
          showcaseEye.copy(altEye)
          primary=mirrored
        }
      }
      if(primary.hit<1){
        showcaseEye.lerpVectors(pivot,showcaseEye,Math.max(.18,primary.hit-.02))
        if(showcaseEye.y<primary.minCamY)showcaseEye.y=primary.minCamY
      }
      camera.position.copy(showcaseEye)
      showcaseTarget.set(pivot.x,pivot.y+SHOWCASE_LOOK_Y,pivot.z)
      target.lerp(showcaseTarget,sBlend)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      return camera.position.distanceTo(pivot)<1.35
    }
    // Pitch-invariant angular recoil, incoming hit flinch/shake, and kill trauma across 3P & scoped views.
    const angularKick=kick*(scopedView?.056:portrait?.042:.036)*rScale
    const hitPitch=reduced?0:(fPitch*rScale+shock*(scopedView?.024:.022)*Math.cos(t*92)*rScale)
    const hitRoll=reduced?0:(fRoll*rScale+shock*(scopedView?.036:.032)*Math.sin(t*78)*rScale)
    if(angularKick||hitPitch||(!reduced&&quake.active)){
      camera.rotateX(angularKick+hitPitch+(reduced?0:quake.pitch*rScale))
      if(!reduced&&quake.yaw)camera.rotateY(quake.yaw*rScale)
    }
    camera.rotateZ(roll+twist+(reduced?0:(strike*.023*Math.sin(t*78)+hitRoll+quake.roll*rScale)))
    camera.updateMatrixWorld()
    return scopedView||dist*behind<2.45
  }
  return {
    update,reset,
    get cockpit(){return cockpit},
    get view(){return view},
    get side(){return side},
    get aim(){return aimState},
    get aimPoint(){return aimState},
    get aimYaw(){return aimState.yaw},
    get aimPitch(){return aimState.pitch},
    get scope(){return scopeState},
    get showcasing(){return showcaseBlend>.01&&!scopeState.active},
    get showcase(){return {active:showcaseWasActive,blend:showcaseBlend,side:showcaseSide,orbitYaw:showcaseOrbitYaw,orbitPitch:showcaseOrbitPitch}},
    stepScopeZoom(delta){return optics.stepZoom(delta)},
    setScopeZoom(index){return optics.setZoom(index)},
    cycleScopeZoom(){return optics.cycleZoom()},
    ingestCollapse(impulses,origin,reduced=false){return collapseShake.ingest(impulses,origin,reduced)},
    resetCollapse(){collapseShake.reset()},
    toggle(){cockpit=!cockpit;resetView();return cockpit},
    cycle(){if(!cockpit)view=(view+1)%3;cockpit=false;resetView();return view}
  }
}

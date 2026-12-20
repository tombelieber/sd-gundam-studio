import * as T from 'three'
import {cameraLead} from './camera-lead.mjs'
import {blocked,obstruction,floorAt} from './map.mjs'
import {createSniperOptics} from './sniper-scope.mjs'
import {createCollapseShake} from './collapse-feel.mjs'

const {damp,clamp}=T.MathUtils
const SHOT_KICK={3:.14,5:.19,6:.12,7:.26,8:.29}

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
  const limit=cameraLead()
  const up=new T.Vector3(0,1,0),flip=new T.Vector3()
  const recoil=pulse(15,110),rollKick=pulse(16,110)
  const collapseShake=createCollapseShake()
  let cockpit=false,zoom=0,view=0,shock=0,dist=1,side=1,targetSide=1,roll=0,fov=54,strike=0
  let near=0,release=0,zero=0,prior=0
  const optics=createSniperOptics()
  let scopeState={active:false,open:0,zoomIndex:0,zoomDisplay:0,zoom:2,fov:26,sensitivityScale:1,charge:0,phase:0,readyPulse:0,critPulse:0,stealth:false,revealLeft:0,rangeInfo:null,cues:{active:false,charge:0,scopeIn:false,scopeOut:false,zoomChanged:false,zoomPitch:1,tick50:false,tick75:false,ready100:false,critHit:false}}
  const resetView=()=>{
    near=release=zero=prior=zoom=0
    dist=1;side=targetSide=1
  }
  const reset=()=>{
    near=release=zero=prior=zoom=shock=roll=strike=0
    recoil.reset();rollKick.reset()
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
    const yaw=locked?me.yaw:input.yaw, pitch=locked?me.pitch:input.pitch
    const accel=Math.min(1,Math.hypot(me.vx,me.vy,me.vz)/53)
    const shift=me.hp===0?0:me.dashing?(state.airspace?accel:1):accel*.44
    if(reduced){
      recoil.reset();rollKick.reset()
      collapseShake.reset()
      strike=shock=0
    }else{
      let burst=false,salvoKick=false,droneKick=false
      for(const e of events){
        if(e.id===me.id){
          if(e.type==='spawn'){
            recoil.reset();rollKick.reset()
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
          if(e.type==='kill')strike=Math.max(strike,.58)
          if(e.type==='land')shock=Math.max(shock,.12)
          if(e.type==='burst'){
            if(!burst){burst=true;recoil.kick(.24,.34)}
          }
          if(e.type==='slash'){
            const slashKick=e.combo===3?.32:e.combo===2?.20:.14
            recoil.kick(slashKick,.42)
          }
        }
        if(e.type==='hit'&&e.target===me.id)shock=Math.max(shock,.145)
      }
    }
    strike*=Math.exp(-step*14)
    shock=Math.max(0,shock-step)
    const kick=reduced?0:recoil.step(step)
    const twist=reduced?0:rollKick.step(step)
    const quake=collapseShake.step(step,reduced)
    const portrait=camera.aspect<.92
    const inside=(cockpit||scopedView)&&me.hp>0
    const combat=(!state.flight||state.pvp)&&me.hp>0
    const width=portrait?0:Math.min(1,camera.aspect/1.55)
    const home=view===2, distant=view===1
    const baseFov=(cockpit?(portrait?78:68):portrait?65:home?49:54)+(reduced?0:shift*8)-4*Number(locked)
    const targetFov=scopeState.active?scopeState.fov:baseFov
    fov=damp(fov,targetFov,scopeState.active?18:9,dt)
    const scopeKickScale=scopedView?Math.max(.34,Math.min(.75,scopeState.fov/26)):1
    if(!reduced)camera.fov=Math.max(2.4,fov-(3.9*strike-3.6*kick)*scopeKickScale)
    if(reduced)camera.fov=fov
    camera.updateProjectionMatrix()
    pivot.set(me.x,me.y+1.6,me.z)
    forward.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch))
    right.set(Math.cos(yaw),0,Math.sin(yaw))
    back.crossVectors(right,forward)
    if(cockpit&&me.hp>0){
      // Same sightline as the server's target ray. The panel has an isolated
      // close frustum, so the view can sit inside the pilot collision radius.
      const floor=floorAt(me.x,me.z,0,state.damageChunks,me.y,3.2,state.airspace)
      camera.position.copy(pivot)
      camera.lookAt(target.copy(pivot).add(forward))
      if(!reduced){
        if(quake.joltY)camera.position.y=Math.max(floor+.35,camera.position.y+quake.joltY*.45)
        camera.rotateX(kick*.056+shock*.024*Math.cos(t*92)+quake.pitch)
        if(quake.yaw)camera.rotateY(quake.yaw)
        camera.rotateZ(twist+shock*.036*Math.sin(t*78)+quake.roll)
      }
      camera.updateMatrixWorld()
      return true
    }
    const slot=input.weapon??me.weapon
    const manual=combat&&!input.lock&&!input.stow&&input.guard!==3&&
      (slot===2||slot===9||slot===10||input.guard===1||input.guard===2)
    const sight=manual?rifleZero:30
    zero=zero&&combat&&!locked?damp(zero,sight,24,dt):sight
    const foe=locked?state.players[me.target]:null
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
    target.copy(pivot).addScaledVector(forward,reach)
    camera.lookAt(target)
    const bank=clamp((me.vx*Math.cos(yaw)+me.vz*Math.sin(yaw))/25,-1,1)
    roll=damp(roll,reduced?0:-.047*bank*(1-scopeBlend),7,dt)
    // Pitch-invariant angular recoil instead of world-up 1/reach offset.
    const angularKick=kick*(scopedView?.056:portrait?.042:.036)*rScale
    if(angularKick||(!reduced&&quake.active)||shock&&scopedView){
      camera.rotateX(angularKick+(scopedView?shock*.024*Math.cos(t*92)*rScale:0)+(reduced?0:quake.pitch*rScale))
      if(!reduced&&quake.yaw)camera.rotateY(quake.yaw*rScale)
    }
    camera.rotateZ(roll+twist+(strike*.023+(scopedView?shock*.036*rScale:0))*Math.sin(t*78)+(reduced?0:quake.roll*rScale))
    camera.updateMatrixWorld()
    return scopedView||dist*behind<2.45
  }
  return {
    update,reset,
    get cockpit(){return cockpit},
    get scope(){return scopeState},
    stepScopeZoom(delta){return optics.stepZoom(delta)},
    cycleScopeZoom(){return optics.cycleZoom()},
    ingestCollapse(impulses,origin,reduced=false){return collapseShake.ingest(impulses,origin,reduced)},
    resetCollapse(){collapseShake.reset()},
    toggle(){cockpit=!cockpit;resetView();return cockpit},
    cycle(){if(!cockpit)view=(view+1)%3;cockpit=false;resetView();return view}
  }
}

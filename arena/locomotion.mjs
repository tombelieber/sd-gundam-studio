import { MathUtils, Quaternion } from 'three'
import { makeBank } from './locomotion-carve.mjs'
import { floorAt } from './map.mjs'
import { footwork } from './locomotion-feet.mjs'
import { poseLayers } from './locomotion-pose.mjs'
import {
  clampRigJointsR1R6,
  createHitStopController,
  createSecondarySpringPool,
  detectWallSkid,
} from './motion-ik.mjs'
import { isUnitRigReady, resolveRigJoints, resolveRigSkirts } from './unit-rig-adapter.mjs'

const {clamp,damp,lerp,smoothstep}=MathUtils
const gap=(from,to)=>Math.atan2(Math.sin(to-from),Math.cos(to-from))

// Exact critically damped response. Velocity survives a direction reversal,
// while the settle time is independent of render frequency.
function spring() {
  let value=0,velocity=0
  return (target,rate,dt,snap=false)=>{
    if(snap){value=target;velocity=0;return value}
    const diff=value-target,term=(velocity+rate*diff)*dt,decay=Math.exp(-rate*dt)
    value=target+(diff+term)*decay
    velocity=(velocity-rate*term)*decay
    return value
  }
}

export function locomotion(rig,asset){
  if(!isUnitRigReady(rig?.byName))return null
  const legacyFreedom=Boolean(asset?.spec?.capabilities?.hasLegacyBodyFrame||rig.byName?.['ZGMF-X20A'])
  if(legacyFreedom&&!asset?.poses?.fly)return null
  const {root,mesh}=rig
  const base=mesh.position.y
  const hasLegacyFeet=Boolean(
    rig.byName.Pelvis&&
    rig.byName['Thigh.L']&&rig.byName['Knee.L']&&rig.byName['Ankle.L']&&
    rig.byName['Thigh.R']&&rig.byName['Knee.R']&&rig.byName['Ankle.R']
  )
  const feet=hasLegacyFeet?footwork(rig):null
  const pose=poseLayers(rig,asset)
  const carveTurn=makeBank()
  const bankPose=new Quaternion()
  const skirts=resolveRigSkirts(rig.byName)
  const secondaryNodes=[skirts.skirtL,skirts.skirtR,skirts.rearSkirtL,skirts.rearSkirtR].filter(Boolean)
  const secondaryPool=createSecondarySpringPool(Math.max(4,secondaryNodes.length),92,14)
  const hitStop=createHitStopController()
  const wallSkidOut={hit:false,nx:0,ny:0,nz:0,cx:0,cy:0,cz:0,dvx:0,dvy:0,dvz:0,pushX:0,pushZ:0,angleDeg:90,intensity:0,scrapeCue:false}
  const lean=spring(),roll=spring(),airborne=spring(),stop=spring(),carry=spring(),focus=spring()
  const drive=spring(),power=spring(),braces=spring(),steer=spring(),pivot=spring()
  let fresh=true,prevSpeed=0,prevVy=0,prevDash=false,prevYaw=0
  let compression=0,launch=0,impulse=0
  const m={free:0,action:0,release:0,yaw:0,lag:0,run:0,air:0,drive:0,bank:0,brake:0,open:0,
    climb:0,liftOff:0,steer:0,turn:0,swivel:0,dt:0,dirX:0,dirZ:-1,height:0,speedRatio:0,
    stride:4.3,hero:false,swing:0,support:0,travel:0,lift:0,pace:0}

  function reset(){
    mesh.position.set(0,base,0)
    mesh.quaternion.identity()
    feet?.reset()
    secondaryPool.reset()
    hitStop.reset()
    fresh=true
  }

  function update(p,state,dt,t,{hero=false,reduced=false}={}){
    const rawDt=clamp(dt,.0001,.11)
    if((p?.hitStopUntil??0)>(state?.time??0)&&!hitStop.active){
      hitStop.trigger(4,'combat')
    }
    const hs=hitStop.advance(rawDt)
    dt=hs.frozen?0:hs.animDt
    if(dt===0){
      root.position.set(p.x,p.y,p.z)
      return wallSkidOut
    }
    const speed=Math.hypot(p.vx,p.vz)
    const grounded=floorAt(p.x,p.z,.92,state.damageChunks,p.y,3.2,state.airspace)
    const h=Math.max(0,p.y-grounded)
    const dash=!!p.dashing
    const vy=p.vy||0
    const angle=p.yaw
    const right=p.vx*Math.cos(angle)+p.vz*Math.sin(angle)
    const front=p.vx*Math.sin(angle)-p.vz*Math.cos(angle)
    const longitudinal=clamp(front/Math.max(speed,9),-1,1)
    const sideways=clamp(right/Math.max(speed,11),-1,1)
    const gear=mesh.userData.gear,cue=mesh.userData.cue
    const fighting=!!cue||gear?.phase==='guard'
    const movement=reduced?.6:1
    const skim=smoothstep(speed,11.7,17)
    const closing=Math.max(0,-vy)
    const lift=Math.max(smoothstep(h,.015+closing*.057,.42+closing*.178),skim,dash?1:0)
    if(fresh){
      prevSpeed=speed;prevVy=vy;prevDash=dash;prevYaw=m.yaw=angle
      compression=launch=impulse=0
    }
    const turn=clamp(gap(prevYaw,angle)/Math.max(dt,.008)/4,-1,1)
    if(h<.06&&prevVy< -6&&vy>=-.2)compression=clamp(-prevVy/23,.3,1)
    if(vy>9&&prevVy<=9)launch=1
    if(dash&&!prevDash)impulse=1
    const braking=clamp((prevSpeed-speed)/(dt*110),0,1)*smoothstep(prevSpeed,5,24)
    const wind=clamp(speed/25,0,1)
    const boost=power(+dash,dash?29:15,dt,fresh)
    const load=braces(+fighting,23,dt,fresh)
    m.height=h
    m.hero=hero
    m.dt=dt
    const yawLimit=(fighting?24:13.4)*dt
    m.turn=clamp(gap(m.yaw,angle)*(1-Math.exp(-dt*(fighting?25:15))),-yawLimit,yawLimit)
    m.yaw+=m.turn
    m.swivel=pivot(clamp(m.turn/dt/3.8,-1,1)*(1-lift)*(1-smoothstep(speed,.6,3.5)),32,dt,fresh)
    m.lag=focus(clamp(gap(m.yaw,angle),-.58,.58),46,dt,fresh)
    m.air=airborne(lift,lift>.4?31:26,dt,fresh)
    if(m.air<.0001||h<.02&&m.air<.013&&!lift)m.air=0
    m.steer=steer(clamp(Math.atan2(right,Math.max(2,Math.abs(front))),-1.12,1.12)*(1-lift),24,dt,fresh)
    m.brake=stop(braking,20,dt,fresh)
    m.drive=drive(Math.max(wind,boost),24,dt,fresh)
    m.speedRatio=clamp(speed/10.5,0,1)
    m.stride=lerp(2.25,4.2,m.speedRatio)
    m.run=carry(smoothstep(speed,.1,8)*(1-lift),speed>.1?31:25,dt,fresh)
    m.climb=clamp(vy/29,-1,1)
    m.liftOff=launch
    m.open=load
    // The pilot controller knows exactly when a socket will emit. Blend
    // through the wind-up, reach the sampled mount on the contact tick
    // and ease back out if a shot is cancelled or interrupted by guard.
    const commit=gear?.commit||0
    const spine=cue?.clip==='Crosslight'||cue?.clip==='Aurora'?0:commit
    const reserve=gear?.id==='linked'&&gear.draw>0?1:gear?.shield||0
    const slipAway=clamp(dt*8.5,0,1)
    m.action=fresh?spine:Math.max(spine,m.action-slipAway)
    m.free=fresh?1-reserve:damp(m.free,1-reserve,26,dt)
    m.release=commit
    if(speed>.2){
      // Blend the stride through a reversal. A sign flip of the physical
      // velocity must not teleport the planted boot across the chassis.
      const turnIn=fresh||m.run<.04?1:1-Math.exp(-dt*19)
      m.dirX=lerp(m.dirX,p.vx/speed,turnIn)
      m.dirZ=lerp(m.dirZ,p.vz/speed,turnIn)
    }
    feet?.step(p,m)
    const travel=m.air*m.drive
    const sweep=m.air*(.42+.42*boost)*longitudinal*m.drive
    // A committed dash briefly folds deeper, then relaxes into the
    // authored Comet pitch. Redirecting the thrust shoulders the turn.
    const surge=m.air*Math.max(0,longitudinal)*impulse*(1-impulse)
    const glide=sweep+.09*m.air+1.48*surge-.49*m.brake-.24*m.climb
    const charge=clamp(glide,-.52,1.18)*(1-.58*load)
    const ground=.155*m.run*longitudinal*(1-m.air)+.11*compression
    const pitch=lean(ground+charge-.14*p.pitch,boost>.2?30:26,dt,fresh)
    const arc=clamp(carveTurn(p.vx,p.vz,dt,fresh),-.52,.52)*movement*m.air*(1-load)
    const fast=smoothstep(speed,30,54)*travel
    const room=.68+.32*smoothstep(h,.03,.94)
    const slip=(.14+.53*m.air*room)*sideways+turn*(.085+.53*travel*room)*(1-fast)
    const cant=boost*(.035+.18*Math.max(0,longitudinal))*(1-.68*fast)
    m.bank=roll(clamp(slip+cant-.035*m.swing,-.88,.88)*(1-.46*load),23,dt,fresh)*movement
    const radial=clamp(arc*(.83+.17*room),-.88-m.bank,.88-m.bank)
    root.position.set(p.x,p.y,p.z)
    root.rotation.set(0,Math.PI-m.yaw,0,'YXZ')
    mesh.rotation.set(pitch,.08*m.swing-.125*m.steer,m.bank,'YXZ')

    if(radial!==0){
      bankPose.set(0,0,Math.sin(radial*.5),Math.cos(radial*.5))
      mesh.quaternion.premultiply(bankPose)
      m.bank+=radial
    }

    const hover=.024*Math.sin(t*2.94+p.id)*movement*(1-m.drive)
    const groundY=1.398-.101*m.run+.027*m.lift-.105*compression-.03*Math.abs(m.swivel)
    const flyY=1.73+hover-.048*travel+.062*launch+.065*(1-smoothstep(h,0,1))
    const offset=lerp(groundY,flyY,m.air)
    mesh.position.set(.04*m.support-.38*Math.sin(m.bank)*(1-m.air),
      offset,.46*Math.sin(pitch)*(1-m.air)+.23*travel)
    pose(p,m)
    feet?.update(p,state,m,1-m.air)
    if(!reduced&&secondaryNodes.length>0){
      const accelFwd=(speed-prevSpeed)/Math.max(dt,.008)
      const yawRate=gap(prevYaw,angle)/Math.max(dt,.008)
      secondaryPool.step(dt,accelFwd*0.35,sideways*6,yawRate)
      for(let i=0;i<secondaryNodes.length;i++){
        secondaryNodes[i].rotateX(secondaryPool.pitch(i)*0.22)
        secondaryNodes[i].rotateZ(secondaryPool.roll(i)*0.18)
      }
    }
    if(rig.byName?.Unit&&!rig.byName?.['ZGMF-X20A'])clampRigJointsR1R6(rig.byName)
    if(Array.isArray(state?.boxes)&&speed>=14){
      detectWallSkid(p.x,p.y,p.z,p.vx||0,p.vy||0,p.vz||0,0.92,state.boxes,wallSkidOut)
    }else{
      wallSkidOut.hit=false
      wallSkidOut.scrapeCue=false
    }
    fresh=false
    prevSpeed=speed;prevVy=vy;prevDash=dash;prevYaw=angle
    compression=damp(compression,0,11.4,dt)
    launch=damp(launch,0,8.4,dt)
    impulse=damp(impulse,0,6.8,dt)
    return wallSkidOut
  }
  return {reset,update,hitStop}
}

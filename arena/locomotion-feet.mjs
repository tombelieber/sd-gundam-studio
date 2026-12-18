import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { walkCycle, swingCarry, boundFoot } from './locomotion-gait.mjs'
import { onTerrain, alignSole } from './locomotion-slope.mjs'
import { floorAt } from './map.mjs'

const {clamp,lerp,smoothstep}=MathUtils
const turn=Math.PI*2
const xAxis=new Vector3(1,0,0)

// Support vertices in the local frame of the authored ankle. The front toe
// and rear pad are separate, so a rolling foot gains height asymmetrically.
export function soleHeight(pitch) {
  const cy=Math.cos(pitch),sz=Math.sin(pitch)
  return Math.max(.4474*cy-.448*sz,.441*cy-.496*sz,
    .445*cy+1.128*sz,.4354*cy+1.157*sz,.333*cy+1.244*sz)
}

function leg(bones,side,scale) {
  const thigh=bones['Thigh.'+side],knee=bones['Knee.'+side],ankle=bones['Ankle.'+side]
  return {thigh,knee,ankle,side,sign:side==='L'?1:-1,
    hip:new Vector3(),target:new Vector3(),plant:new Vector3(),locked:false,
    ankleYaw:null,pitch:0,roll:0,step:0,lift:0,lagX:0,lagZ:0,release:0,u:0,
    a:knee.position.length()*scale,b:ankle.position.length()*scale,
    offset:Math.atan2(ankle.position.z,-ankle.position.y)}
}

// Actual XZ displacement advances the stride. The supporting sole stays fixed
// while the knee compresses, then the toe rolls off before the return arc.
export function footwork(rig) {
  const {mesh,byName:n}=rig
  const scale=mesh.scale.y
  const feet=[leg(n,'L',scale),leg(n,'R',scale)]
  const plane=n.Pelvis
  const inverse=new Quaternion(),upper=new Quaternion(),lower=new Quaternion(),boot=new Quaternion()
  const rotation=new Euler(),basis=new Matrix4()
  const aim=new Vector3(),normal=new Vector3(),left=new Vector3(),up=new Vector3()
  const gait={}
  let heading=0
  let phase=.085,lastX=0,lastZ=0,primed=false

  function step(p,m) {
    const distance=primed?Math.hypot(p.x-lastX,p.z-lastZ):0
    lastX=p.x;lastZ=p.z
    // Keep both hips within the ankle turn rate during abrupt reversals.
    const desired=m.yaw+m.steer*.91
    const limit=11*m.dt
    heading=primed&&m.air<.2?clamp(desired,heading-limit,heading+limit):desired
    m.travel=m.dirX*Math.sin(heading)-m.dirZ*Math.cos(heading)
    walkCycle(gait,m,smoothstep(-m.travel,.08,.91),!primed)
    primed=true
    if(m.air>.78||Math.max(m.run,gait.lift)+Math.abs(m.swivel)<.025)phase=.085
    else if(distance<1.4){
      const spin=Math.abs(m.turn)*(1-m.run)/1.92
      phase=(phase+Math.max(distance/gait.stride,spin))%1
    }
    const cycle=phase*turn
    m.pace=phase
    m.swing=Math.cos(cycle)*m.run*m.travel
    m.support=Math.cos(cycle-.55)*m.run
    m.lift=.5*(1-Math.cos((cycle-.655)*2))*m.run
  }

  // Cache the world-space pad while under load. A hard reversal can
  // take the hip out of reach, so begin toe-off and carry the remaining
  // correction into the next swing instead of snapping across the deck.
  function plant(f,p,m,x,z,yaw,locked,u) {
    const oldX=f.plant.x,oldZ=f.plant.z
    const atRest=m.speedRatio<.025&&Math.abs(m.swivel)<.025
    const canLock=locked&&m.air<.2
    const contact=f.locked&&canLock&&!atRest
    const fresh=f.ankleYaw===null
    if(fresh){f.ankleYaw=yaw;f.u=0}
    const diff=Math.atan2(Math.sin(yaw-f.ankleYaw),Math.cos(yaw-f.ankleYaw))
    const rate=11*m.dt*(contact?smoothstep(Math.abs(diff),.16,.42):1)
    f.ankleYaw+=clamp(diff,-rate,rate)
    if(!contact){
      const carry=fresh||canLock&&!atRest?0:swingCarry(f,u,gait.weight,m.dt)
      f.plant.set(x+f.lagX*carry,0,z+f.lagZ*carry)
    }else{
      const error=Math.hypot(f.plant.x-x,f.plant.z-z)
      if(error>.174){
        const t=1-.174/error
        f.plant.x=lerp(f.plant.x,x,t)
        f.plant.z=lerp(f.plant.z,z,t)
      }
    }
    if(!fresh)boundFoot(f,oldX,oldZ,p,m)
    f.lagX=f.plant.x-x
    f.lagZ=f.plant.z-z
    f.locked=canLock
    const retreat=Math.hypot(f.plant.x-oldX,f.plant.z-oldZ)/m.dt
    const landing=canLock&&!contact&&!atRest
    const shift=.017*smoothstep(retreat,.12,4.6)
    f.release=fresh||landing?0:Math.max(Math.min(shift,f.release+.6*m.dt),f.release*Math.exp(-m.dt*34))
  }

  function place(f,p,m,state,grade) {
    const s=f.sign
    const phase=(m.pace+(s<0?.5:0))%1
    const width=lerp(.505,.34,m.run)+.036*Math.abs(m.steer)
    const reverse=smoothstep(-m.travel,.08,.91)
    const stance=gait.stance
    const locked=phase<stance
    const half=gait.half
    const u=clamp((phase-stance)/(1-stance),0,1)
    const roll=phase/stance
    const arc=Math.sin(Math.PI*u)
    const walk=m.run
    // Quicker heel pickup leaves time to reach forward without a stomp.
    const reach=locked?1-2*roll:2*smoothstep(u,0,1)-1-.28*Math.sin(turn*u)
    const recovery=arc*arc*(1.12-.34*u)
    const forward=locked?
      -.105*(1-smoothstep(roll,.02,.46))+.167*smoothstep(roll,.5,1):
      .167+.165*Math.sin(Math.PI*Math.min(1,u*1.53))-.272*smoothstep(u,.45,.95)
    const backward=locked?
      .135*(1-smoothstep(roll,.02,.53))-.071*smoothstep(roll,.54,1):
      -.071-.062*Math.sin(Math.PI*Math.min(1,u*1.62))+.206*smoothstep(u,.42,.91)
    const pitch=gait.lift*lerp(forward,backward,reverse)
    // Lead a turn with the outside boot. The kneecap remains in the
    // direction of the toe. Limit sideways reach so the shins cannot cross.
    const pivot=.42*m.swivel*(locked?1-2*roll:2*smoothstep(u,0,1)-1)
    const facing=heading+pivot
    const sin=Math.sin(facing),cos=Math.cos(facing)
    const across=clamp((m.dirX*cos+m.dirZ*sin)*half*reach,-.135,.135)
    const step=(m.dirX*sin-m.dirZ*cos)*half*reach
    const transverse=width*s-across
    const fore=.054*s*(1-walk)+step-.046*walk
    const x=p.x-transverse*cos+fore*sin
    const z=p.z-transverse*sin-fore*cos
    const yaw=Math.PI-facing+s*(.172-.06*walk)
    plant(f,p,m,x,z,yaw,locked,u)
    let floor=p.y
    if(m.height<.09&&m.hero){
      // A nearby wall is not a foothold. Keep the projected stance stable
      // on small changes of deck grade, pavement and roof height.
      const y=floorAt(f.plant.x,f.plant.z,0,state.damageChunks,p.y+.13,0,state.airspace)
      if(Math.abs(y-p.y)<.13)floor=y
    }
    const arcHeight=((.13+.015*m.speedRatio)*gait.lift+.098*Math.abs(m.swivel))*recovery
    const lift=Math.max(arcHeight,f.release)
    // Pivot around the active heel or toe instead of dragging it along the
    // support plane as the ankle starts its return stroke.
    const rollShift=((pitch>0?1.128:-.448)*(1-Math.cos(pitch))+.445*Math.sin(pitch))*scale
    const dz=rollShift*(1-arc*arc)
    // Let the swing leg travel with the rising hip on the first boost
    // beat so it never hyperextends while leaving the ground.
    const release=.325*m.air*m.speedRatio
    f.target.set(f.plant.x+Math.sin(f.ankleYaw)*dz,
      floor+soleHeight(pitch)*scale+lift+release,f.plant.z+Math.cos(f.ankleYaw)*dz)
    f.step=step
    f.pitch=pitch
    f.lift=lift
    f.roll=0
    if(grade)alignSole(f,scale,p.y-m.height,m.height,release,state.airspace)
  }

  function solve(f,weight) {
    const {a,b,hip,target,thigh,knee,ankle,side,sign}=f
    aim.subVectors(target,hip)
    const d=clamp(aim.length(),Math.abs(b-a)+.04,a+b-.0005)
    aim.normalize()
    const along=(a*a-b*b+d*d)/(2*d)
    const out=Math.sqrt(Math.max(0,a*a-along*along))
    // The foot yaw defines the preferred knee plane. Project that pole onto
    // the plane normal to the target line to preserve hinge-only flexion.
    const yaw=f.ankleYaw+.14*sign
    normal.set(Math.sin(yaw),0,Math.cos(yaw))
    normal.addScaledVector(aim,-aim.dot(normal)).normalize()
    up.copy(aim).multiplyScalar(-along).addScaledVector(normal,-out).normalize()
    left.crossVectors(normal,aim).normalize()
    normal.crossVectors(left,up)
    upper.setFromRotationMatrix(basis.makeBasis(left,up,normal))
    const bend=Math.acos(clamp((d*d-a*a-b*b)/(2*a*b),-1,1))+f.offset
    lower.setFromAxisAngle(xAxis,bend)
    boot.copy(upper).multiply(lower).invert()
      .multiply(upper.setFromEuler(rotation.set(f.pitch,f.ankleYaw,f.roll,'YXZ')))
    upper.setFromRotationMatrix(basis).premultiply(inverse)
    thigh.quaternion.slerp(upper,weight)
    knee.quaternion.slerp(lower,weight)
    ankle.quaternion.slerp(boot,weight)
    // Keep the hip armor clear of the bent knee.
    const front=clamp((f.lift*1.45+f.step*.5)*weight,0,.68)
    n['Skirt.'+side]?.rotateX(-front)
    n['Rear flap.'+side]?.rotateX(Math.max(0,-f.step)*.44*weight)
  }

  // At a low pass the heel may become the leading edge of a bank.
  // Test a few local support planes, including both corners of the toe
  // cap. This needs no per-vertex skinning or per-frame allocations.
  function support(ankle) {
    ankle.updateWorldMatrix(true,false)
    const a=ankle.matrixWorld.elements
    const x=Math.abs(a[1]),y=a[5],z=a[9]
    return a[13]-Math.max(.324*x+.448*y+.501*z,.44*x+.445*y-.39*z,
      .31*x+.435*y-.97*z,.24*x+.445*y-1.16*z,.23*x+.334*y-1.255*z)
  }

  function clearDeck(p,m) {
    if(m.height>.85||m.air<.005)return
    const lowest=Math.min(support(feet[0].ankle),support(feet[1].ankle))
    const clearance=.07*m.air
    mesh.position.y+=Math.max(0,p.y-m.height+clearance-lowest)
  }

  function update(p,state,m,weight) {
    if(weight<=.0001){
      for(const f of feet){f.locked=false;f.ankleYaw=null}
      clearDeck(p,m)
      return
    }
    plane.getWorldQuaternion(inverse).invert()
    const grade=onTerrain(p,m,state.airspace)
    let lowerBy=0
    for(const f of feet){
      place(f,p,m,state,grade)
      f.hip.copy(f.thigh.position).applyMatrix4(plane.matrixWorld)
      const dx=f.target.x-f.hip.x,dz=f.target.z-f.hip.z
      const r=f.a+f.b-.01
      const allowed=Math.sqrt(Math.max(.14,r*r-dx*dx-dz*dz))
      lowerBy=Math.max(lowerBy,f.hip.y-f.target.y-allowed)
    }
    lowerBy=Math.min(.18,lowerBy)*weight*weight*weight
    mesh.position.y-=lowerBy
    for(const f of feet){
      f.hip.y-=lowerBy
      solve(f,weight)
    }
    clearDeck(p,m)
  }
  function reset(){
    phase=.085;primed=false
    for(const f of feet){f.locked=false;f.ankleYaw=null}
  }
  return {step,update,reset}
}

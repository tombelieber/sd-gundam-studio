import { liftTip } from './locomotion-clearance.mjs'
import { pack } from './locomotion-pack.mjs'
import { applyEmoteWings } from './emote-poses.mjs'
import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { resolveRigJoints, resolveRigSkirts } from './unit-rig-adapter.mjs'

const {clamp}=MathUtils
const identity=new Quaternion()
const sides=['L','R']
const legs=/^(Thigh|Knee|Ankle|Rear flap|Skirt|Hip|Foot)/

export function poseLayers(rig,asset){
  const {byName:n,bones,mesh}=rig
  const clearance=liftTip()
  const joints=resolveRigJoints(n)
  const skirts=resolveRigSkirts(n)
  const restPoses=asset?.poses?.rest
  const hasLegacyWings=Boolean(
    restPoses&&Array.isArray(bones)&&sides.every(s=>
      n['Dorsal.'+s]&&n['Leaf0.'+s]&&n['Leaf1.'+s]&&
      [0,1,2,3].every(i=>{
        const pl=n[`Plume${i}.${s}`]
        return n[`Fan${i}.${s}`]&&pl&&restPoses[bones.indexOf(pl)]
      })
    )
  )
  const wings=hasLegacyWings?pack(rig,restPoses):null
  const body=joints.body
  const pelvis=joints.pelvis
  const head=joints.head
  const hasLegs=Boolean(joints.hipL||joints.hipR||joints.kneeL||joints.kneeR||joints.footL||joints.footR)
  const q=new Quaternion(),basis=new Quaternion(),e=new Euler()
  const line=new Vector3(),targetAxis=new Vector3()
  const relSetMat=new Matrix4(),lockWorldMat=new Matrix4(),lockLocalMat=new Matrix4(),tmpScale=new Vector3()
  const flyPoses=asset?.poses?.fly
  const fly=flyPoses&&Array.isArray(bones)
    ?bones.map((b,i)=>({b,p:flyPoses[i]})).filter(({p})=>Boolean(p))
    :[]
  const lower=fly.filter(({b})=>legs.test(b.name))
  const belt=fly.find(({b})=>b===pelvis)?.p||null

  function flightLegs(m,emoteCalm=1) {
    const air=m.air,drive=m.drive
    if(!air||!pelvis||!hasLegs)return
    const w=air*(1-m.action)*emoteCalm
    if(w<=.0001)return
    // Comet carries a different bend and ankle rotation on each side.
    // Keep that asymmetry with no cycling of the original barrel roll.
    const sweep=clamp(.29+.68*drive+.16*m.liftOff,0,1)
    if(belt)pelvis.quaternion.slerp(belt.q,w*sweep)
    if(pelvis!==body)pelvis.rotateZ(-m.bank*w*.18)
    for(const {b,p} of lower)b.quaternion.slerp(p.q,w*sweep)
    for(const side of sides){
      const sign=side==='L'?1:-1
      const free=1-drive
      const thigh=side==='L'?joints.hipL:joints.hipR
      const knee=side==='L'?joints.kneeL:joints.kneeR
      const ankle=side==='L'?joints.footL:joints.footR
      const skirt=side==='L'?skirts.skirtL:skirts.skirtR
      if(!thigh&&!knee&&!ankle)continue
      const raised=sign<0?.31:.092
      thigh?.rotateX(w*(-raised*free-.48*m.brake-.32*m.liftOff*(sign>0?1:.4)))
      thigh?.rotateZ(w*(.11*sign*free+.085*m.bank-.05*sign*drive))
      knee?.rotateX(w*((.17+raised*.64)*free+.35*m.brake+.25*m.liftOff))
      ankle?.rotateX(w*(.22*free+.12*m.climb-.23*m.brake))
      ankle?.rotateY(w*sign*(.076*drive-.096*free))
      skirt?.rotateX(-w*(raised*free+.37*m.brake))
    }
  }

  function upperBody(m,p,gear) {
    const mantle=m.run*(1-m.air)
    const balance=(1-m.action)*m.free
    const emoteCalm=1-(gear?.emoting||0)
    // Keep the head on the chosen line while the chassis catches up without overwriting
    // active fire/recoil/emote head rotations.
    const headMix=(1-m.action)*(1-m.release)*emoteCalm
    if(headMix>.001&&head&&body){
      const target=q.setFromEuler(e.set(-p.pitch*.73,-m.lag*.76,.13*m.bank,'YXZ'))
      basis.copy(mesh.quaternion).multiply(body.quaternion).invert().multiply(target)
      const difference=head.quaternion.angleTo(basis)
      const read=clamp(.34+.64*m.air+.41*Math.abs(m.lag),0,1)
      head.quaternion.slerp(basis,headMix*Math.min(read,1.04/Math.max(.001,difference)))
    }
    const setL=n['Set.L'],setR=n['Set.R'],wristR=n['Wrist.R']
    const lockLinkedR=gear?.id==='linked'&&gear?.phase!=='stowed'&&!gear?.guarding&&(gear?.draw??1)>=0.88&&setL?.scale?.x>.01&&setR?.scale?.x>.01&&Boolean(wristR)
    const weldLinked=()=>{
      if(!lockLinkedR)return
      setL.updateWorldMatrix(true,false)
      wristR.updateWorldMatrix(true,false)
      if(gear?.linkedDock)lockWorldMat.multiplyMatrices(setL.matrixWorld,gear.linkedDock)
      else lockWorldMat.copy(setL.matrixWorld).multiply(relSetMat)
      lockLocalMat.copy(wristR.matrixWorld).invert().multiply(lockWorldMat)
      lockLocalMat.decompose(setR.position,setR.quaternion,tmpScale)
      setR.scale.copy(setL.scale)
    }
    const arms=balance*(1-m.release)*(1-(gear?.shield||0))*emoteCalm
    if(arms<.001){
      weldLinked()
      return
    }
    if(lockLinkedR&&!gear?.linkedDock){
      setL.updateWorldMatrix(true,false)
      setR.updateWorldMatrix(true,false)
      relSetMat.copy(setL.matrixWorld).invert().multiply(setR.matrixWorld)
    }
    for(const side of sides){
      const s=side==='L'?1:-1
      const upper=side==='L'?joints.armL:joints.armR
      const elbow=side==='L'?joints.elbowL:joints.elbowR
      const wrist=side==='L'?joints.handL:joints.handR
      const shoulder=side==='L'?joints.shoulderL:joints.shoulderR
      if(!upper)continue
      const held=n['Set.'+side]
      const rifle=Boolean(held&&held.scale.x>.01&&!(lockLinkedR&&side==='R'))
      const passiveW=!rifle?(gear?.passive?.[side]||0):0
      const sideArms=arms*(1-passiveW*.82)
      if(sideArms<.001)continue
      const tuck=m.drive*m.air
      const oppose=(rifle?.05:.295)*s*m.swing
      const follow=.22*m.brake-.16*m.liftOff
      const drive=rifle?.17:1
      upper.rotateX(sideArms*(oppose+drive*(.18*tuck+follow-.08*m.climb)))
      upper.rotateZ(sideArms*drive*(s*(.105*tuck+.055*mantle+.095*m.liftOff)+.055*m.bank))
      if(rifle&&elbow&&wrist&&body){
        // The firing arm is already tracking the next contact. Lift only
        // a low, trailing muzzle slightly clear of the pavement and hips.
        basis.copy(mesh.quaternion).multiply(body.quaternion).multiply(upper.quaternion)
        q.copy(elbow.quaternion).multiply(wrist.quaternion).multiply(held.quaternion)
        line.set(0,1,0).applyQuaternion(q).applyQuaternion(basis)
        const down=clamp((-line.y-.47)*1.43,0,.18)
        if(down>0){
          targetAxis.copy(line)
          targetAxis.y+=down
          targetAxis.normalize().applyQuaternion(basis.invert())
          line.applyQuaternion(basis)
          q.setFromUnitVectors(line,targetAxis).slerp(identity,1-sideArms)
          elbow.quaternion.premultiply(q)
        }
        // The barrel can hang lower than the underslung hand when
        // turning the whole flight path into a low bank.
        const tip=rig.anchors?.['gun'+side]
        if(tip&&m.height<2&&m.air>.001)clearance(elbow,tip,p.y-m.height,sideArms*m.air)
      }else if(elbow)elbow.rotateX(sideArms*(-.115*mantle+.18*oppose+.11*tuck))
      shoulder?.rotateZ(sideArms*drive*s*(.06*m.liftOff+.04*mantle))
    }
    weldLinked()
  }

  return function paint(p,m){
    const gear=mesh.userData.gear
    const emoting=clamp(gear?.emoting||0,0,1)
    const emoteCalm=1-emoting
    const active=m.free*(1-m.action)*emoteCalm
    if(pelvis&&pelvis!==body&&hasLegs){
      pelvis.rotateY(-(.4*m.steer+.164*m.swing)*active)
      pelvis.rotateZ(-m.bank*(1-m.air)*.72*active)
    }
    flightLegs(m,emoteCalm)
    wings?.(m,gear)
    if(emoting>.001&&gear?.emote){
      applyEmoteWings(n,gear.emote,gear.emoteElapsed||0,emoting,gear.emoteOpts||undefined)
    }
    upperBody(m,p,gear)
  }
}

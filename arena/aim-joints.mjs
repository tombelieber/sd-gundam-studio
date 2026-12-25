import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { worldAim } from './aim-swing.mjs'
import { clampHingeQuaternion, R1_R6_LIMITS, solveTwoBoneIK } from './motion-ik.mjs'
import { recoilChannel } from './recoil.mjs'
import { resolveRigBody, resolveRigJoints, resolveRigPelvis } from './unit-rig-adapter.mjs'

const up=new Vector3(0,1,0),down=new Vector3(0,-1,0),vent=new Vector3(0,.025,1)
const identity=new Quaternion()

export function solveAimIK(root, target, len1, len2, pole, out = null) {
  return solveTwoBoneIK(
    root.x, root.y, root.z,
    target.x, target.y, target.z,
    len1, len2,
    pole?.x ?? 0, pole?.y ?? 0, pole?.z ?? 1,
    R1_R6_LIMITS.R5_ELBOW_MIN, R1_R6_LIMITS.R5_ELBOW_MAX,
    out
  )
}

export function sightJoints(){
  const delta=new Quaternion(),parent=new Quaternion()
  const o=new Vector3(),d=new Vector3(),p=new Vector3(),s=new Vector3(),v=new Vector3()
  const saved=new Matrix4(),effect=new Matrix4(),sight=new Vector3()
  const solve=worldAim()
  const recoils=new WeakMap()

  function getRecoil(rig){
    let r=recoils.get(rig)
    if(!r){
      r={L:recoilChannel(),R:recoilChannel(),lastKey:'',lastElapsed:Infinity}
      recoils.set(rig,r)
    }
    return r
  }

  function swing(joint,muzzle,axis,target,amount,pivot=joint){
    if(!joint||!joint.parent||!muzzle||amount<.0001)return false
    p.setFromMatrixPosition(pivot.matrixWorld)
    o.setFromMatrixPosition(muzzle.matrixWorld)
    d.copy(axis).transformDirection(muzzle.matrixWorld)
    if(!solve(delta,p,o,d,target))return false
    delta.slerp(identity,1-amount)
    joint.parent.matrixWorld.decompose(v,parent,s)
    delta.multiply(parent).premultiply(parent.invert())
    joint.quaternion.premultiply(delta)
    joint.updateMatrixWorld(true)
    return true
  }

  function rifle(rig,side,target,amount,recoil,linked){
    const n=rig.byName,a=rig.anchors
    const joints=resolveRigJoints(n)
    const shoulder=side==='L'?joints.armL:joints.armR
    const elbow=side==='L'?joints.elbowL:joints.elbowR
    const wrist=side==='L'?joints.handL:joints.handR
    const muzzle=linked?a?.gunR:a?.['gun'+side]
    if(!muzzle||!elbow||!shoulder||!wrist||amount<.0001)return
    const rear=n['Set.L'],front=n['Set.R']
    function join(){
      if(!front||!front.parent||!rear)return
      effect.copy(front.parent.matrixWorld).invert().multiply(rear.matrixWorld).multiply(saved)
      effect.decompose(front.position,front.quaternion,front.scale)
      front.updateMatrixWorld(true)
    }
    // Let the grip recoil and the slide retract, then keep the bore on the
    // contact by sharing the remaining rotation across the arm joints.
    if(recoil){
      shoulder.rotateX(-recoil.pitch*.87)
      elbow.rotateX(recoil.pitch*.55+recoil.wrist.z)
      wrist.rotateZ((side==='R'?1:-1)*recoil.twist)
      const slide=n[linked?'Slide.R':'Slide.'+side]
      if(slide)slide.position.y-=recoil.barrelPiston
      shoulder.updateMatrixWorld(true)
      if(linked)join()
    }
    swing(shoulder,muzzle,up,target,amount*.43)
    if(linked)join()
    swing(elbow,muzzle,up,target,amount)
    // Only clamp R5 elbow flexion when operating on Cartridge v2 rigs (zero legacy shift).
    if(rig?.byName?.Unit&&!rig?.byName?.['ZGMF-X20A']){
      clampHingeQuaternion(elbow.quaternion,R1_R6_LIMITS.R5_ELBOW_MIN,R1_R6_LIMITS.R5_ELBOW_MAX)
      elbow.updateMatrixWorld(true)
    }
    if(linked)join()
  }

  function core(rig,target,amount){
    const n=rig.byName,pelvis=resolveRigPelvis(n),body=resolveRigBody(n)
    if(!pelvis||!body||!body.parent||!rig.anchors?.chest)return
    saved.copy(pelvis.matrixWorld)
    if(!swing(body,rig.anchors.chest,vent,target,amount,pelvis))return
    // Rotate around the hip only when pelvis is nested under body (legacy rig),
    // keeping legs planted without corrupting ancestor roots on Unit/Waist/Torso rigs.
    let p=pelvis.parent,isChild=false
    while(p){if(p===body){isChild=true;break}p=p.parent}
    if(!isChild)return
    v.setFromMatrixPosition(saved)
    d.setFromMatrixPosition(pelvis.matrixWorld)
    effect.copy(body.parent.matrixWorld).invert()
    body.position.add(v.applyMatrix4(effect).sub(d.applyMatrix4(effect)))
    body.updateMatrix()
    body.matrixWorld.multiplyMatrices(body.parent.matrixWorld,body.matrix)
    effect.copy(body.matrixWorld).invert().multiply(saved)
    effect.decompose(pelvis.position,pelvis.quaternion,pelvis.scale)
    body.updateMatrixWorld(true)
  }

  function pose(rig,targets,focus,quiet,ready,dt=1/60){
    const active=rig.mesh?.userData?.cue,gear=rig.mesh?.userData?.gear
    const n=rig.byName
    if(!gear||gear.draw<.76||!n)return
    const draw=MathUtils.smoothstep(gear.draw,.76,1)
    const a=rig.anchors,w=active?.weapon
    const t=active?.elapsed??-1
    const weight=active?(t<0?active.commit:active.weight):0
    // Hold the confirmed hit through the flash, then return smoothly to
    // live aim even when the player is dashing across a moving opponent.
    const row=i=>targets.length?sight.lerpVectors(focus,targets[i%targets.length],weight):focus
    if(w===4||w===8)core(rig,row(4),weight)
    const railReady=(gear.id==='waist'||gear.id==='burst')&&!gear.guarding
    const railFire=w===4||w===7
    if(railReady||railFire){
      // Pivot the hip turret housing (Sash) rather than the telescoping barrel (Offset)
      // so the Xiphias 3 railgun stays strictly straight (0° bend) at every aim angle.
      const aimWeight=railFire?Math.max(draw*ready,weight):draw*ready
      swing(n['Sash.R']||n['Offset.R'],a?.railR,down,railFire?row(2):focus,aimWeight)
      swing(n['Sash.L']||n['Offset.L'],a?.railL,down,railFire?row(3):focus,aimWeight)
    }
    const dragoonReady=(gear.id==='wings'||gear.id==='burst')&&!gear.guarding
    const dragoonFire=((w===6||w===3)&&active?.clip==='Aurora'&&active?.key!=='rescue')||(w===4&&active?.clip==='Corona')
    if(dragoonReady||dragoonFire){
      const aimWeight=dragoonFire?Math.max(draw*ready,weight):draw*ready
      for(let i=0;i<8;i++){
        const suffix=(i>>1)+'.'+(i%2?'L':'R')
        const node=n['Plume'+suffix]
        const muzzle=a?.['plume'+suffix.replace('.','')]
        if(node&&muzzle)swing(node,muzzle,up,dragoonFire?row(i):focus,aimWeight)
      }
    }

    // Stateful 3P recoil so rapid shots superpose smoothly instead of snapping to 0,
    // including heavy kickback for W4 Full Burst, W5 Sniper, W7 Railguns, and W8 Chest Cannon.
    const heavy=w===4||w===5||w===7||w===8
    const rState=getRecoil(rig)
    const step=Number.isFinite(dt)&&dt>0?dt:1/60
    const firing=w===10||active?.key==='rifleL'?'L':'R'
    const recoilKey=active&&t>=0?(active.key||'')+':'+w:''
    if(quiet){
      rState.L.reset();rState.R.reset();rState.lastKey='';rState.lastElapsed=Infinity
    }else if(recoilKey&&(heavy||w===2||w===9||w===10)&&(recoilKey!==rState.lastKey||t<rState.lastElapsed-1e-4)){
      const profile=w===7?'railgun':heavy?'heavy':'rifle'
      const amount=w===8?1.08:w===4?.9:w===7?.85:1
      if(heavy){rState.L.trigger(amount,profile);rState.R.trigger(amount,profile)}
      else rState[firing].trigger(amount,profile)
      rState.lastKey=recoilKey
      rState.lastElapsed=t
    }else if(recoilKey){
      rState.lastElapsed=t
    }else{
      rState.lastKey=''
      rState.lastElapsed=Infinity
    }
    const recoilL=quiet?null:rState.L.advance(step)
    const recoilR=quiet?null:rState.R.advance(step)
    const hasRecoil=r=>r&&(r.pitch>1e-5||r.wrist.z>1e-5||r.barrelPiston>1e-5)
    if(gear.id==='linked'){
      const rear=n['Set.L'],front=n['Set.R']
      if(gear.guarding||!front||!rear||front.scale.x<.01||rear.scale.x<.01)return
      // Until the two halves lock, the forward barrel is still rotating off
      // the belt. Allow the authored draw to clear the hip before steering.
      saved.copy(rear.matrixWorld).invert().multiply(front.matrixWorld)
      const joined=MathUtils.smoothstep(saved.elements[13],1.17,3.38)
      const tracking=t<0?weight*weight:weight
      rifle(rig,'L',row(0),draw*Math.max(.925*ready*joined,tracking),hasRecoil(recoilL)?recoilL:null,true)
      return
    }
    if(w!==4&&gear.id!=='twin'&&gear.id!=='left'&&gear.id!=='right')return
    const body=resolveRigBody(n)
    if(!body)return
    // Evaluate the hand-off in torso space. Banking or diving should never
    // turn the raised hand into the trailing hand.
    effect.copy(body.matrixWorld).invert()
    for(const side of ['R','L']){
      if(gear.panels?.[side]>.01||!n['Set.'+side]||n['Set.'+side].scale.x<.5||!a?.['gun'+side])continue
      const used=w===4||w&&firing===side
      const goal=used?row(side==='R'?0:1):focus
      const rise=d.copy(up).transformDirection(a['gun'+side].matrixWorld).transformDirection(effect).y
      const rest=w===4?0:.41+.57*MathUtils.smoothstep(rise,-.51,-.01)
      const rec=side==='L'?recoilL:recoilR
      rifle(rig,side,goal,draw*Math.max(ready*rest,used?weight:0),hasRecoil(rec)?rec:null,false)
    }
  }
  return {pose}
}

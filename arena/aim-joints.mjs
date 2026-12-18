import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { worldAim } from './aim-swing.mjs'
import { recoilTrace } from './recoil.mjs'

const up=new Vector3(0,1,0),down=new Vector3(0,-1,0),vent=new Vector3(0,.025,1)
const identity=new Quaternion()

export function sightJoints(){
  const delta=new Quaternion(),parent=new Quaternion()
  const o=new Vector3(),d=new Vector3(),p=new Vector3(),s=new Vector3(),v=new Vector3()
  const saved=new Matrix4(),effect=new Matrix4(),sight=new Vector3()
  const solve=worldAim()

  function swing(joint,muzzle,axis,target,amount,pivot=joint){
    if(!joint||!muzzle||amount<.0001)return false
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
    const shoulder=n['Upper arm.'+side],elbow=n['Elbow.'+side],wrist=n['Wrist.'+side]
    const muzzle=linked?a.gunR:a['gun'+side]
    if(!muzzle||!elbow||!shoulder||!wrist||amount<.0001)return
    const rear=n['Set.L'],front=n['Set.R']
    function join(){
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
      n[linked?'Slide.R':'Slide.'+side].position.y-=recoil.barrelPiston
      shoulder.updateMatrixWorld(true)
      if(linked)join()
    }
    swing(shoulder,muzzle,up,target,amount*.43)
    if(linked)join()
    swing(elbow,muzzle,up,target,amount)
    if(linked)join()
  }

  function core(rig,target,amount){
    const n=rig.byName,pelvis=n.Pelvis,body=n['ZGMF-X20A']
    if(!pelvis||!body||!rig.anchors.chest)return
    saved.copy(pelvis.matrixWorld)
    if(!swing(body,rig.anchors.chest,vent,target,amount,pelvis))return
    // Rotate around the hip, while the legs stay planted in their sampled pose.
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

  function pose(rig,targets,focus,quiet,ready){
    const active=rig.mesh.userData.cue,gear=rig.mesh.userData.gear
    if(!gear||gear.draw<.76)return
    const draw=MathUtils.smoothstep(gear.draw,.76,1)
    const n=rig.byName,a=rig.anchors,w=active?.weapon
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
      swing(n['Sash.R']||n['Offset.R'],a.railR,down,railFire?row(2):focus,aimWeight)
      swing(n['Sash.L']||n['Offset.L'],a.railL,down,railFire?row(3):focus,aimWeight)
    }
    const dragoonReady=(gear.id==='wings'||gear.id==='burst')&&!gear.guarding
    const dragoonFire=((w===6||w===3)&&active?.clip==='Aurora')||(w===4&&active?.clip==='Corona')
    if(dragoonReady||dragoonFire){
      const aimWeight=dragoonFire?Math.max(draw*ready,weight):draw*ready
      for(let i=0;i<8;i++){
        const suffix=(i>>1)+'.'+(i%2?'L':'R')
        const node=n['Plume'+suffix]
        const muzzle=a['plume'+suffix.replace('.','')]
        if(node&&muzzle)swing(node,muzzle,up,dragoonFire?row(i):focus,aimWeight)
      }
    }

    const heavy=w===4||w===5
    const recoil=!quiet&&t>0&&(heavy||w===2||w===9||w===10)?recoilTrace(heavy?'heavy':'rifle',t):null
    if(gear.id==='linked'){
      const rear=n['Set.L'],front=n['Set.R']
      if(gear.guarding||front.scale.x<.01||rear.scale.x<.01)return
      // Until the two halves lock, the forward barrel is still rotating off
      // the belt. Allow the authored draw to clear the hip before steering.
      saved.copy(rear.matrixWorld).invert().multiply(front.matrixWorld)
      const joined=MathUtils.smoothstep(saved.elements[13],1.17,3.38)
      const tracking=t<0?weight*weight:weight
      rifle(rig,'L',row(0),draw*Math.max(.925*ready*joined,tracking),recoil,true)
      return
    }
    if(w!==4&&gear.id!=='twin'&&gear.id!=='left'&&gear.id!=='right')return
    const firing=w===10||active?.key==='rifleL'?'L':'R'
    // Evaluate the hand-off in torso space. Banking or diving should never
    // turn the raised hand into the trailing hand.
    effect.copy(n['ZGMF-X20A'].matrixWorld).invert()
    for(const side of ['R','L']){
      if(gear.panels[side]>.01||n['Set.'+side].scale.x<.5)continue
      const used=w===4||w&&firing===side
      const goal=used?row(side==='R'?0:1):focus
      const rise=d.copy(up).transformDirection(a['gun'+side].matrixWorld).transformDirection(effect).y
      const rest=w===4?0:.41+.57*MathUtils.smoothstep(rise,-.51,-.01)
      rifle(rig,side,goal,draw*Math.max(ready*rest,used?weight:0),used?recoil:null,false)
    }
  }
  return {pose}
}

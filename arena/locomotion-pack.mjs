import { Euler, Matrix4, Quaternion, Vector3, MathUtils } from 'three'

const {clamp,smoothstep}=MathUtils

function hinge(n,sign,bones,rest) {
  const suffix=sign>0?'.L':'.R'
  const joint=name=>n[name+suffix]
  const dorsal=joint('Dorsal')
  const leaves=[joint('Leaf0'),joint('Leaf1')]
  const vanes=Array.from({length:4},(_,i)=>{
    const fan=joint('Fan'+i),plume=joint('Plume'+i)
    return {fan,plume,seat:rest[bones.indexOf(plume)].p,detached:0,frame:new Matrix4()}
  })
  return {sign,dorsal,leaves,vanes}
}

// The remote units are children of the hinge, even in free flight. Preserve
// each authored launch trajectory in backpack space when folding the pack.
// Only a detached unit needs the additional transform.
export function pack({byName:n,bones,mesh},rest) {
  const pair=[hinge(n,1,bones,rest),hinge(n,-1,bones,rest)]
  const pose=new Euler()
  const frame=new Matrix4()
  const p=new Vector3(),q=new Quaternion(),scale=new Vector3()

  function capture(wing,commit) {
    let active=false
    for(const u of wing.vanes){
      const distance=u.plume.position.distanceTo(u.seat)
      const amount=distance<.001?0:Math.max(commit,smoothstep(distance,.06,.73))
      u.detached=amount
      if(!amount)continue
      if(!active)wing.dorsal.updateWorldMatrix(true,true)
      u.frame.copy(u.plume.matrixWorld)
      active=true
    }
    return active
  }

  function release(wing) {
    wing.dorsal.updateWorldMatrix(false,true)
    for(const {fan,plume,frame:before,detached} of wing.vanes){
      if(!detached)continue
      frame.copy(fan.matrixWorld).invert().multiply(before).decompose(p,q,scale)
      plume.position.lerp(p,detached)
      plume.quaternion.slerp(q,detached)
    }
  }

  return function update(m,gear) {
    const fan=m.air*(.48+.52*m.drive)
    const spread=clamp(.96*m.open+.47*m.brake+.25*m.liftOff,0,1)
    const fold=1-spread
    const cover=(gear?.shield||0)*.15
    const nearDeck=1-smoothstep(m.height,.05,1.15)
    for(const wing of pair){
      const {sign:s,dorsal,leaves,vanes}=wing
      const detach=capture(wing,m.release)
      // The lower pair clears the boots when viewed over the shoulder.
      // The outside edge opens a little earlier when banking.
      const tuck=clamp(s*m.bank,-.9,.9)
      const sweep=(.60+.08*m.run+.33*fan)*fold+.105+cover+.13*tuck
      const tilt=.325*(1-fan)-.48*m.air*mesh.rotation.x+.038*m.swing*s-.033*spread
      const raise=nearDeck*(.64*Math.max(0,-tuck-.125)+.36*Math.max(0,-mesh.rotation.x))
      const twist=.095*m.bank+s*(.13+.02*m.run+.045*spread+raise)
      dorsal.quaternion.setFromEuler(pose.set(tilt,s*sweep,twist))
      const upper=-(1.025+.23*fan+.076*m.run+.07*tuck)
      const low=-(1.735+.15*fan-.026*m.run-.103*tuck)
      leaves[0].quaternion.setFromEuler(pose.set(0,0,s*(upper+.12*spread)))
      leaves[1].quaternion.setFromEuler(pose.set(0,0,s*(low-.102*spread)))
      const angle=.125+.075*spread-.021*fan
      for(let i=0;i<4;i++){
        const k=i%2===0?1:-1
        vanes[i].fan.quaternion.setFromEuler(pose.set(-.07*fan,-s*.04*fan,k*s*angle))
      }
      if(detach)release(wing)
    }
  }
}

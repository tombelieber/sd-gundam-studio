import { MathUtils, Matrix4, Quaternion } from 'three'
import { arsenal } from './arsenal.mjs'

// Studio Arrival is edited to a camera cut. Spend more of the draw where the
// wrist crosses the cuff or two rifles join. These cumulative arc lengths were
// sampled at equal .04 grip intervals from the arm, belt and muzzle paths.
const split=[0,8,23,44,71,95,105,130,155,180,202,217,230,242,261,284,298,319,345,373,401,425,443,454,463,469]
const join=[0,8,23,44,71,95,105,168,218,251,300,365,431,473,483,506,541,575,597,611,621,660,726,786,806,812]
export function transferGrip(linear,linked){
  if(linear<=0||linear>=1)return linear
  const curve=linked?join:split
  const max=curve.length-1
  const distance=linear*curve[max]
  let i=0
  while(curve[i+1]<distance)i++
  return (i+(distance-curve[i])/(curve[i+1]-curve[i]))/max
}

// Keep the emitter locked through flash, while the next forearm is
// already moving. Drive both grips by elapsed seconds, independently of Hz.
export function gripWeight(t,active,lead){
  const target=lead?.88:.11
  const period=arsenal[2].recovery
  const recover=MathUtils.smoothstep(t,.04,period)
  const anticipate=MathUtils.smoothstep(t,0,period)
  return active?1+(target-1)*recover:.11+(target-.11)*anticipate
}

// A wrist can take the long route even if each joint takes its own shortest
// arc. Interpolate the composed rotations, then return each to parent space.
export function armTravel(nodes){
  const target=new Quaternion(),prior=new Quaternion(),parent=new Quaternion(),world=new Quaternion()
  const chains=['L','R'].map(s=>['Upper arm','Elbow','Wrist'].map(id=>nodes[id+'.'+s]))
  const transfer=new Matrix4(),local=new Matrix4(),from=new Matrix4()
  function reach(bone,matrix){
    bone.updateMatrix()
    return matrix.multiply(bone.matrix)
  }
  // Keep the field mounted at the same socket or the gun on the belt
  // while the forearm rolls part of the way towards a quick draw.
  function stage(side,pose,guard,weight){
    const chain=chains[side==='L'?0:1]
    const prop=nodes[(guard?'Guard.':'Set.')+side]
    const count=guard?2:3
    transfer.identity()
    local.identity()
    prior.identity()
    target.identity()
    parent.identity()
    for(let i=0;i<chain.length;i++){
      const b=chain[i]
      if(i<count)reach(b,transfer)
      // Keep the unloaded wrist tucked below the shoulder line.
      prior.multiply(b.quaternion)
      target.multiply(pose[b.name][1])
      world.slerpQuaternions(prior,target,i===0?weight*.39:weight)
      b.quaternion.multiplyQuaternions(parent,world)
      parent.copy(world).invert()
      if(i<count)reach(b,local)
    }
    reach(prop,transfer)
    from.multiplyMatrices(local.invert(),transfer)
    from.decompose(prop.position,prop.quaternion,prop.scale)
  }
  function mix(source,step,phase=false,skip=''){
    for(const chain of chains){
      if(skip&&chain[0].name.endsWith(skip))continue
      target.identity()
      prior.identity()
      parent.identity()
      for(const bone of chain){
        const [p,q,s]=source[bone.name]
        prior.multiply(q)
        target.multiply(bone.quaternion)
        if(phase){
          bone.position.lerp(p,1-step)
          bone.scale.lerp(s,1-step)
          world.slerpQuaternions(prior,target,step)
        }else world.copy(prior).rotateTowards(target,step)
        bone.quaternion.multiplyQuaternions(parent,world)
        parent.copy(world).invert()
      }
    }
  }
  return {mix,stage}
}

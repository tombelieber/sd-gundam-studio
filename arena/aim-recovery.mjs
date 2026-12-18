import { Vector3, MathUtils } from 'three'

// One sight point serves the outside rig and the cockpit. Leave the release
// exactly on the hit. As the pilot closes on it, recover along the current
// sight line before the old point can pass through a moving arm or barrel.
export function recovery(){
  const front=new Vector3(),ray=new Vector3(),aim=new Vector3()
  const clearance=3.85,reach=12 // allow for the linked rifle's front section
  return (out,pivot,focus,hit,elapsed,speed,weight=1)=>{
    const w=Number.isFinite(weight)?MathUtils.clamp(weight,0,1):0
    out.lerpVectors(focus,hit,w)
    if(!(elapsed>0&&speed>.5&&w))return out
    front.subVectors(focus,pivot)
    const distance=front.length()
    if(distance<1e-6)return out
    front.divideScalar(distance)
    const depth=ray.subVectors(hit,pivot).dot(front)
    const risk=1-MathUtils.smoothstep(depth,3.4,14.5)
    if(!risk)return out
    // Ease the hand-off over 110ms. Even at a coarse frame rate the point
    // must stay in front of the pilot once the shot has left the muzzle.
    const minimum=depth<clearance?(clearance-depth)/(reach-depth):0
    const settle=risk*MathUtils.smoothstep(elapsed,0,.11)*MathUtils.smoothstep(speed,.5,8)
    aim.copy(pivot).addScaledVector(front,reach)
    return out.lerpVectors(hit,aim,Math.max(minimum,settle)).lerp(focus,1-w)
  }
}

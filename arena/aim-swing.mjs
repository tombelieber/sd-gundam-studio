import { Vector3 } from 'three'

// Swing an offset muzzle around its joint. On the rotated ray, the
// intersection must lie on the sphere through the target about that joint.
// Solve in the current pose, then rotate the point on the ray to the target.
export function worldAim(){
  const goal=new Vector3(),offset=new Vector3()
  return (out,pivot,tip,axis,target)=>{
    out.identity()
    goal.subVectors(target,pivot)
    offset.subVectors(tip,pivot)
    const distance=goal.lengthSq()
    const along=offset.dot(axis)
    const radius=distance-offset.addScaledVector(axis,-along).lengthSq()
    if(!Number.isFinite(radius)||radius<0||!distance||Math.abs(axis.lengthSq()-1)>.00001)return false
    const span=Math.sqrt(radius)
    if(span<=along)return false
    // When both intersections are ahead, choose the one with less swing.
    const near=-span>along&&axis.dot(goal)<0
    offset.addScaledVector(axis,near?-span:span)
    out.setFromUnitVectors(offset.normalize(),goal.normalize())
    return true
  }
}

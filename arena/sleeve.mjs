import * as T from 'three'

// The grip is the end effector. A minimum-angle swing at each joint pulls
// the upper arm back towards the camera's shoulder line on a crossing cut.
// Apply a rigid delta to the skin transform so the actor's scale survives.
export function sleeve(){
  const anchor=new T.Vector3(),from=new T.Vector3(),to=new T.Vector3()
  const q=new T.Quaternion(),r=new T.Matrix4(),offset=new T.Vector3()
  return function connect(out,mat,root,joint,target){
    anchor.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(mat)
    from.setFromMatrixPosition(root.matrixWorld).applyMatrix4(mat).sub(anchor)
    to.subVectors(target,anchor)
    if(from.lengthSq()<1e-12||to.lengthSq()<1e-12)return out.copy(mat)
    q.setFromUnitVectors(from.normalize(),to.normalize())
    offset.copy(anchor).applyQuaternion(q).negate().add(anchor)
    r.makeRotationFromQuaternion(q).setPosition(offset)
    return out.multiplyMatrices(r,mat)
  }
}

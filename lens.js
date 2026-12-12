import * as T from 'three'
export function place(camera,focus,yaw,pitch,height,dist,roll=0){
 const a=yaw*Math.PI/180,b=pitch*Math.PI/180
 const target=new T.Vector3(...focus)
 camera.up.set(0,1,0)
 camera.position.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).multiplyScalar(dist).add(target)
 camera.lookAt(target)
 camera.rotateZ(roll*Math.PI/180)
 camera.zoom=2*dist*Math.tan(T.MathUtils.degToRad(camera.fov*.5))/height
 camera.updateProjectionMatrix()
 camera.updateMatrixWorld()
}

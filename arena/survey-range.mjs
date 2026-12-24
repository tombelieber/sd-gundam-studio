import { Box3, Frustum, Matrix4 } from 'three'
import { pageSize } from './survey-pages.mjs'

// Run separately for a pilot, a reflection and a shadow. The interval spans
// all visible pages including any gaps. There is still just one indexed draw.
export function limitDistrictDraw(mesh) {
  const g=mesh.geometry, pages=g.userData.surveyPages
  if (!pages || !g.index) return
  const box=new Box3(), matrix=new Matrix4(), frustum=new Frustum()
  const {start,count}=g.drawRange
  const end=Math.min(g.index.count,start+count)
  function visible(i) {
    box.min.fromArray(pages,i).multiplyScalar(1/65535)
    box.max.fromArray(pages,i+3).multiplyScalar(1/65535)
    box.expandByScalar(.00006)
    return frustum.intersectsBox(box)
  }
  function clip(camera) {
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(matrix,camera.coordinateSystem)
    let a=0,b=pages.length-6
    while(a<=b && !visible(a)) a+=6
    while(b>a && !visible(b)) b-=6
    // No page in view: an empty range must still start inside the index buffer.
    // WebGPU rejects drawIndexed when firstIndex exceeds the bound index count.
    if(a>b) { g.setDrawRange(start,0); return }
    const from=Math.max(start,a/6*pageSize)
    const to=Math.min(end,(b/6+1)*pageSize)
    g.setDrawRange(from,Math.max(0,to-from))
  }
  function restore() { g.setDrawRange(start,count) }
  mesh.onBeforeRender=(_renderer,_scene,camera)=>clip(camera)
  mesh.onBeforeShadow=(_renderer,_mesh,_camera,shadow)=>clip(shadow)
  mesh.onAfterRender=mesh.onAfterShadow=restore
}

import * as T from 'three'

function shadowMap(size){
 const depthTexture=new T.DepthTexture(size,size,T.UnsignedIntType)
 depthTexture.compareFunction=T.LessEqualCompare
 depthTexture.minFilter=depthTexture.magFilter=T.LinearFilter
 return new T.WebGLRenderTarget(size,size,{depthTexture})
}

// Single plates and clay need only one shadow map. In an assembly the
// helmet has its own key, so its shadows must come from that direction too.
export function surfaceLights(renderer,camera,scene){
 const size=globalThis.innerWidth>=3000?4096:2048
 const key=new T.Vector3(-.47,1.03,.578).normalize()
 const headKey=new T.Vector3(.76,1,.57).normalize()
 const light=new T.OrthographicCamera(-6.1,6.1,6.1,-6.1,.25,36)
 const depthOnly=new T.MeshBasicMaterial({colorWrite:false})
 const primary=shadowMap(size)
 let detail
 const centre=new T.Vector3()
 const uniforms={
   key:{value:key},shadow:{value:primary.depthTexture},viewToLight:{value:new T.Matrix4()},
   dualKey:{value:false},headKey:{value:headKey},headViewToLight:{value:new T.Matrix4()},
   headShadow:{value:primary.depthTexture}
 }

 function project(direction,target,matrix,focus){
   light.position.copy(direction).applyQuaternion(camera.quaternion).multiplyScalar(18)
   light.lookAt(0,0,0)
   light.updateMatrixWorld()
   if(light.view?.enabled)light.clearViewOffset()
   if(focus){
     // A texel-aligned crop keeps the same shadow density with a quarter of
     // the pixels. Include nearby occluders, even if they use the body key.
     centre.setFromMatrixPosition(focus.matrixWorld).project(light)
     const x=Math.round((1+centre.x)*size/2-target.width/2)
     const y=Math.round((1-centre.y)*size/2-target.height/2)
     light.setViewOffset(size,size,x,y,target.width,target.height)
   }
   matrix.multiplyMatrices(light.projectionMatrix,light.matrixWorldInverse).multiply(camera.matrixWorld)
   renderer.setRenderTarget(target)
   renderer.render(scene,light)
 }

 function cast(clay){
   let helmet,body=false
   if(!clay)scene.traverseVisible(o=>{
     if(!o.isMesh||!o.geometry.attributes.paint)return
     if(o.userData.helmet)helmet=o
     else body=true
   })
   uniforms.dualKey.value=!!helmet&&body
   uniforms.key.value=helmet&&!body?headKey:key
   const previous=scene.overrideMaterial
   scene.overrideMaterial=depthOnly
   try{
     project(uniforms.key.value,primary,uniforms.viewToLight.value)
     if(uniforms.dualKey.value){
       detail??=shadowMap(size/2)
       uniforms.headShadow.value=detail.depthTexture
       project(headKey,detail,uniforms.headViewToLight.value,helmet)
     }
   }finally{
     scene.overrideMaterial=previous
   }
 }
 return {uniforms,cast}
}

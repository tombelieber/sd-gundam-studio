import * as T from 'three'
import {bankVertex,bankFragment} from './cumulus.mjs'

// Integrate in spherical coordinates once for the direct, water, and deck
// cameras. No view-dependent history follows a turn or a weapon sight.
export function movingSky(renderer,volume,dome){
  dome.cloudField={value:null}
  dome.bank0={value:null}
  dome.bank1={value:null}
  dome.frontBlend={value:-1}
  if(volume?.byteLength!==48**3*2||!renderer?.extensions.has('EXT_color_buffer_float')){
    return {update(){},setQuality(){}}
  }
  const field=new T.Data3DTexture(new Uint8Array(volume),48,48,48)
  field.format=T.RGFormat
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping
  field.magFilter=field.minFilter=T.LinearFilter
  field.unpackAlignment=1
  field.needsUpdate=true
  dome.cloudField.value=field
  const uniforms={field:dome.cloudField,uSun:{value:new T.Vector3()},uEye:{value:new T.Vector3()},
    uTime:{value:0},uCloud:{value:0},uNight:{value:0}}
  const material=new T.ShaderMaterial({uniforms,vertexShader:bankVertex,fragmentShader:bankFragment,
    depthWrite:false,depthTest:false,toneMapped:false})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false
  const camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const targets=[0,1].map(()=>new T.WebGLRenderTarget(1,1,{
    type:T.HalfFloatType,depthBuffer:false,wrapS:T.RepeatWrapping
  }))
  let index=0,q=-1,last=-10
  function setQuality(quality){
    if(q===quality)return
    q=quality
    const w=[0,512,1344][q]
    dome.frontBlend.value=-1
    last=-10
    for(const target of targets)target.setSize(w||1,w/4||1)
  }
  function update(eye,t,{cloud,sun,night}){
    if(!q)return
    const elapsed=t-last
    const period=q===2?1/12:1/4
    const reset=elapsed<0||elapsed>.35||uniforms.uEye.value.distanceToSquared(eye)>1024||
      Math.abs(cloud-uniforms.uCloud.value)>.22||Math.abs(night-uniforms.uNight.value)>.15
    if(reset||elapsed>=period-1e-6){
      index=1-index
      const old=renderer.getRenderTarget()
      const face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
      const clear=renderer.autoClear
      try{
        uniforms.uEye.value.copy(eye)
        uniforms.uSun.value.copy(sun)
        uniforms.uTime.value=t
        uniforms.uCloud.value=cloud
        uniforms.uNight.value=night
        renderer.autoClear=false
        renderer.setRenderTarget(targets[index])
        renderer.render(quad,camera)
      }finally{
        renderer.autoClear=clear
        renderer.setRenderTarget(old,face,mip)
      }
      dome.bank0.value=targets[reset?index:1-index].texture
      dome.bank1.value=targets[index].texture
      last=t
    }
    dome.frontBlend.value=Math.min(1,(t-last)/period)
  }
  function recover(){
    field.needsUpdate=true
    dome.frontBlend.value=-1
    last=-10
    const prev=q
    q=-1
    for(const target of targets)target.dispose()
    if(prev>=0)setQuality(prev)
  }
  return {setQuality,update,recover}
}

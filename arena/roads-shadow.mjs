import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat } from 'three'

// Occlusion at the foot of the Gloucester Road and Causeway Bay viaducts.
// Build this once from the actual ramp curves, then share it between the
// asphalt and the quays. No projected boxes or additional transparent draws.
const width=512, height=256, west=224, north=128, scale=2
function bake(network) {
  const pixels=new Uint8Array(width*height)
  const invScale=1/scale, inv13=1/1.3
  for(const {path,width:w,elevated,speed,lanes} of network) {
    if(!elevated&&(!speed||lanes<2))continue
    const radius=w*.5
    const margin=radius+(elevated ? 3.2 : 1.42)
    const marginSq=margin*margin
    for(let i=1;i<path.length;i++) {
      const a=path[i-1], b=path[i]
      if(a.ground>-.998||b.ground>-.998)continue
      const dx=b.x-a.x,dz=b.z-a.z,inv=1/(dx*dx+dz*dz)
      const x0=Math.max(0,Math.floor((Math.min(a.x,b.x)-margin-west)*scale))
      const z0=Math.max(0,Math.floor((Math.min(a.z,b.z)-margin-north)*scale))
      const x1=Math.min(width,Math.ceil((Math.max(a.x,b.x)+margin-west)*scale))
      const z1=Math.min(height,Math.ceil((Math.max(a.z,b.z)+margin-north)*scale))
      if(x1<=x0||z1<=z0)continue
      for(let j=z0;j<z1;j++) {
        const z=(j+.5)*invScale+north-a.z
        const rowOff=j*width
        for(let k=x0;k<x1;k++) {
          const x=(k+.5)*invScale+west-a.x
          const t=Math.max(0,Math.min(1,(x*dx+z*dz)*inv))
          const dxp=x-dx*t,dzp=z-dz*t
          const distSq=dxp*dxp+dzp*dzp
          if(distSq>=marginSq)continue
          const lift=a.y+t*(b.y-a.y)+1
          const distance=Math.sqrt(distSq)
          const penumbra=elevated ? .21+.47*lift : .64
          const shadow=Math.min(1,Math.max(0,.71+(radius-distance)*inv13/penumbra))
          const density=elevated ? Math.min(1,(lift-.07)*2.3)*(.66-.064*lift) : .24
          const v=255*density*shadow*shadow*(3-2*shadow)
          const index=rowOff+k
          if(v>pixels[index])pixels[index]=v
        }
      }
    }
  }
  const texture=new DataTexture(pixels,width,height,RedFormat)
  texture.magFilter=LinearFilter
  texture.minFilter=LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

const masks=new WeakMap()
export function shadeAtGrade(scene,mat,coord,network) {
  if(!scene)return
  let mask=masks.get(scene)
  if(!mask) {
    mask={value:null,uses:0}
    masks.set(scene,mask)
  }
  if(network&&!mask.value)mask.value=bake(network)
  mask.uses++
  function release(){
    mat.removeEventListener('dispose',release)
    if(--mask.uses===0){
      mask.value?.dispose()
      masks.delete(scene)
    }
  }
  mat.addEventListener('dispose',release)
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uRamps = TSL.texture(mask.value ?? dummy)
    const prevUpdate = uRamps.update !== WebGPU.Node.prototype.update ? uRamps.update.bind(uRamps) : null
    uRamps.onUpdate((f) => { uRamps.value = mask.value ?? dummy; return prevUpdate?.(f) }, TSL.NodeUpdateType.OBJECT)
    const apron = TSL.positionWorld
    const uvRamp = apron.xz.sub(TSL.vec2(west, north)).mul(TSL.vec2(scale / width, scale / height))
    const edgeRamp = TSL.min(uvRamp, TSL.vec2(1).sub(uvRamp))
    const fadeRamp = TSL.smoothstep(0.001, 0.044, TSL.min(edgeRamp.x, edgeRamp.y))
    const occ = TSL.select(TSL.abs(apron.y.add(1.0)).lessThan(0.094), TSL.float(1).sub(uRamps.sample(uvRamp).level(0).r.mul(fadeRamp)), TSL.float(1))
    const base = mat.colorNode || TSL.materialColor
    mat.colorNode = TSL.vec3(base).mul(occ)
    return
  }
  const compile=mat.onBeforeCompile
  mat.onBeforeCompile=function(shader,renderer) {
    compile.call(this,shader,renderer)
    shader.uniforms.uRamps=mask
    shader.fragmentShader='uniform sampler2D uRamps;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',`
      vec3 apron=${coord};
      if(abs(apron.y+1.)<.094) {
        vec2 uvRamp=(apron.xz-vec2(${west}.,${north}.))*vec2(${scale/width},${scale/height});
        vec2 edgeRamp=min(uvRamp,1.-uvRamp);
        float fadeRamp=smoothstep(.001,.044,min(edgeRamp.x,edgeRamp.y));
        outgoingLight*=1.-texture2D(uRamps,uvRamp).r*fadeRamp;
      }
      #include <opaque_fragment>`)
  }
}

import * as T from 'three'
import {DECK_X,DECK_Z} from './map.mjs'
import {uploadRange} from './zero-copy.mjs'
import {isActiveWebGPU,requireTslRuntime} from './renderer-backend.mjs'
import {createNodeMaterial} from './tsl-helpers.mjs'

// Local occlusion below each hovering frame. The real directional shadow
// and the planar reflection are computed separately by the deck.
export function contact(scene){
  const geometry=new T.PlaneGeometry(2,2).rotateX(-Math.PI/2)
  const material=isActiveWebGPU()
    ? (()=>{
        const {WebGPU,TSL}=requireTslRuntime()
        const {
          Fn,float,vec2,vec3,vec4,varying,
          mix,exp,dot,smoothstep,positionGeometry,instanceIndex,storage,instancedBufferAttribute,
          cameraProjectionMatrix,cameraViewMatrix
        }=TSL
        const m=createNodeMaterial('base',{
          transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
          toneMapped:false
        })
        const vSpot=varying(vec2(0,0),'vContactSpot')
        const vJet=varying(vec3(0,0,0),'vContactJet')
        m.vertexNode=Fn((builder)=>{
          const obj=builder.object
          let wp=vec4(positionGeometry,1)
          if(obj?.isInstancedMesh&&obj.instanceMatrix){
            const st=obj.userData._wgInstStorage||(obj.userData._wgInstStorage=new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array,16))
            const im=storage(st,'mat4',Math.max(obj.instanceMatrix.count,1)).toReadOnly().element(instanceIndex)
            wp=im.mul(wp)
          }
          vSpot.assign(positionGeometry.xz)
          if(obj?.instanceColor){
            const cst=obj.userData._wgInstColorStorage||(obj.userData._wgInstColorStorage=new WebGPU.StorageBufferAttribute(obj.instanceColor.array,1))
            const cb=storage(cst,'float',Math.max(obj.instanceColor.count*3,3)).toReadOnly()
            const bi=instanceIndex.mul(3)
            vJet.assign(vec3(cb.element(bi),cb.element(bi.add(1)),cb.element(bi.add(2))))
          }else{
            vJet.assign(vec3(1,0,0))
          }
          return cameraProjectionMatrix.mul(cameraViewMatrix.mul(wp))
        })()
        m.fragmentNode=Fn(()=>{
          const r2=dot(vSpot,vSpot)
          const shade=exp(r2.mul(-5)).mul(0.56).add(exp(r2.mul(-15)).mul(0.22)).mul(float(1).sub(smoothstep(0.65,1,r2)))
          const d=vSpot.sub(vec2(0,0.32))
          const spill=vJet.g.mul(exp(dot(d,d).mul(-13)))
          const blue=mix(vec3(0.015,0.34,0.75),vec3(1,0.084,0.042),vJet.b)
          return vec4(vec3(0.007,0.012,0.024).add(blue.mul(spill)),shade.add(spill.mul(0.34)).mul(vJet.r))
        })()
        return m
      })()
    : new T.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    vertexShader:`
      varying vec2 spot;
      varying vec3 jet;
      void main(){
        spot=position.xz;
        jet=instanceColor;
        gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);
      }
    `,
    fragmentShader:`
      varying vec2 spot;
      varying vec3 jet;
      void main(){
        float r2=dot(spot,spot);
        float shade=(.56*exp(-5.*r2)+.22*exp(-15.*r2))*(1.-smoothstep(.65,1.,r2));
        vec2 d=spot-vec2(0.,.32);
        float spill=jet.g*exp(-13.*dot(d,d));
        vec3 blue=mix(vec3(.015,.34,.75),vec3(1.,.084,.042),jet.b);
        gl_FragColor=vec4(vec3(.007,.012,.024)+blue*spill,(shade+.34*spill)*jet.r);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  })
  const PATCH_CAP=10
  const patches=new T.InstancedMesh(geometry,material,PATCH_CAP)
  patches.name='Pilot contact shade'
  // Compile the same colour variant even if the deck starts empty.
  patches.instanceColor = new T.InstancedBufferAttribute(new Float32Array(patches.instanceMatrix.count * 3), 3).setUsage(T.DynamicDrawUsage)
  patches.instanceMatrix.setUsage(T.DynamicDrawUsage)
  patches.count = 0
  patches.frustumCulled=false
  patches.userData.noReflection=true
  patches.renderOrder=1
  scene.add(patches)
  const frame=new T.Object3D(),weights=new T.Color()
  const near=[]
  function update(t,dt,camera,weather,state,me){
    near.length=0
    for(const p of state.players){
      if(!p||p.vacant||p.distant||!p.hp||p.y>5.4||p.y<-.01||Math.abs(p.x)>DECK_X-3.5||Math.abs(p.z)>DECK_Z-3.5)continue
      near.push(p)
    }
    if(near.length>PATCH_CAP){
      near.sort((a,b)=>(a.id===me.id?-1e9:camera.position.distanceToSquared(a))-(b.id===me.id?-1e9:camera.position.distanceToSquared(b)))
      near.length=PATCH_CAP
    }
    let i=0
    for(let k=0;k<near.length;k++){
      const p=near[k]
      const h=p.y
      frame.position.set(p.x,.008,p.z)
      frame.rotation.y=-p.yaw
      frame.scale.set(2.28+.21*h,1,1.88+.18*h)
      frame.updateMatrix()
      patches.setMatrixAt(i,frame.matrix)
      const jet=(.14+.29*weather.night)*(1+.11*Math.sin(t*13))*(p.dashing?1.62:1)
      patches.setColorAt(i++,weights.setRGB(1-T.MathUtils.smoothstep(h,0,5.4),jet,+(me.team!==p.team)))
    }
    patches.visible=i>0
    patches.count=i
    if(i){
      if(patches.userData?._wgInstStorage)uploadRange(patches.userData._wgInstStorage,i*16)
      else uploadRange(patches.instanceMatrix,i*16)
      if(patches.userData?._wgInstColorStorage)uploadRange(patches.userData._wgInstColorStorage,i*3)
      else uploadRange(patches.instanceColor,i*3)
    }
  }
  return {update}
}

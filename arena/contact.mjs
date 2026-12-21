import * as T from 'three'
import {DECK_X,DECK_Z} from './map.mjs'
import {uploadRange} from './zero-copy.mjs'

// Local occlusion below each hovering frame. The real directional shadow
// and the planar reflection are computed separately by the deck.
export function contact(scene){
  const geometry=new T.PlaneGeometry(2,2).rotateX(-Math.PI/2)
  const material=new T.ShaderMaterial({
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
      uploadRange(patches.instanceMatrix,i*16)
      uploadRange(patches.instanceColor,i*3)
    }
  }
  return {update}
}

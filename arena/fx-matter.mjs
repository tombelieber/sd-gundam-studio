import * as T from 'three'
import { V, seed, north, up } from './fx-shapes.mjs'
import { transparentLight } from './fx-brush.mjs'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { bindUniformProxy, makePremulNodeMat } from './tsl-helpers.mjs'

// A single world-space batch for tumbling pieces of armour and the hot metal
// left on solid surfaces. Four corners make a skew tetrahedron or a footprint.
const vertexShader=`
  attribute vec4 dye;
  attribute vec3 mark;
  varying vec4 ink;
  varying vec3 world,detail;
  void main(){
    world=position;
    detail=mark;
    vec4 p=viewMatrix*vec4(position,1.);
    ink=dye;
    ink.a*=smoothstep(1.55,4.,-p.z)*(1.-smoothstep(450.,980.,-p.z));
    gl_Position=projectionMatrix*p;
  }
`

const fragmentShader=`
  varying vec4 ink;
  varying vec3 world,detail;
  uniform vec3 sun;
  uniform float daylight;
  void main(){
    vec3 rgb;
    float alpha=ink.a;
    if(detail.z<0.){
      vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
      vec3 view=normalize(cameraPosition-world);
      float gleam=pow(max(0.,dot(normal,normalize(sun+view))),20.);
      float rim=pow(1.-abs(dot(view,normal)),2.);
      float light=max(0.,dot(normal,sun));
      rgb=(ink.rgb*(.22+light)+gleam*1.2+.25*rim)*daylight;
      rgb+=vec3(1.,.23,.019)*detail.y;
    }else{
      vec2 uv=detail.xy;
      float r=length(uv);
      if(r>1.)discard;
      float heat=detail.z;
      if(heat>1.){
        // Coloured light bouncing off the deck under a hit.
        alpha*=exp(-4.9*r*r)*(1.-smoothstep(.65,1.,r));
        rgb=ink.rgb*2.6;
      }else{
        float a=atan(uv.y,uv.x);
        float split=sin(11.*a+sin(17.*a)+r*8.)*.062+cos(7.*a-r*3.)*.069;
        float d=r+split*r;
        float scar=1.-smoothstep(.35,.87,d);
        float rim=exp(-260.*pow(abs(d-.34),2.));
        float glow=exp(-6.*r*r);
        rgb=vec3(.017,.021,.036)+ink.rgb*heat*(glow*2.3+rim*2.1);
        alpha*=max(.86*scar,glow*heat)*(1.-smoothstep(.8,1.,r));
      }
    }
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=alpha;
    gl_FragColor.a=alpha;
  }
`

const size=320,stride=10
export function matter(scene){
  const geometry=new T.BufferGeometry()
  const data=new T.InterleavedBuffer(new Float32Array(size*4*stride),stride)
  data.setUsage(T.DynamicDrawUsage)
  const attr=(name,n,i)=>geometry.setAttribute(name,new T.InterleavedBufferAttribute(data,n,i))
  attr('position',3,0)
  attr('dye',4,3)
  attr('mark',3,7)
  const indices=new T.BufferAttribute(new Uint16Array(size*12),1).setUsage(T.DynamicDrawUsage)
  geometry.setIndex(indices)
  const uniforms={sun:{value:V()},daylight:{value:1}}
  const material=isActiveWebGPU()
    ? (()=>{
        const {WebGPU,TSL}=requireTslRuntime()
        const {
          Fn,float,vec2,vec3,vec4,attribute,varying,uniform,
          mix,max,pow,exp,sin,cos,atan,dot,cross,normalize,length,smoothstep,dFdx,dFdy,abs,
          positionLocal,cameraPosition,cameraProjectionMatrix,cameraViewMatrix,select
        }=TSL
        const m=makePremulNodeMat({side:WebGPU.DoubleSide,forceSinglePass:true})
        const uSun=uniform(uniforms.sun.value)
        const uDaylight=uniform(1)
        const aDye=attribute('dye','vec4')
        const aMark=attribute('mark','vec3')
        const vInk=varying(vec4(0,0,0,0),'vMatInk')
        const vWorld=varying(vec3(0,0,0),'vMatW')
        const vDetail=varying(vec3(0,0,0),'vMatDetail')
        m.vertexNode=Fn(()=>{
          vWorld.assign(positionLocal)
          vDetail.assign(aMark)
          const p=cameraViewMatrix.mul(vec4(positionLocal,1))
          const fade=smoothstep(1.55,4,p.z.negate()).mul(float(1).sub(smoothstep(450,980,p.z.negate())))
          vInk.assign(vec4(aDye.rgb,aDye.a.mul(fade)))
          return cameraProjectionMatrix.mul(p)
        })()
        m.fragmentNode=Fn(()=>{
          const n=normalize(cross(dFdx(vWorld),dFdy(vWorld)))
          const view=normalize(cameraPosition.sub(vWorld))
          const gleam=pow(max(0,dot(n,normalize(uSun.add(view)))),20)
          const rim=pow(float(1).sub(abs(dot(view,n))),2)
          const light=max(0,dot(n,uSun))
          const chipRgb=vInk.rgb.mul(light.add(0.22)).add(gleam.mul(1.2)).add(rim.mul(0.25)).mul(uDaylight).add(vec3(1,0.23,0.019).mul(vDetail.y))
          const chipAlpha=vInk.a

          const uvp=vDetail.xy
          const r=length(uvp)
          const inDisc=float(1).sub(smoothstep(0.985,1,r))
          const heat=vDetail.z
          const bounceRgb=vInk.rgb.mul(2.6)
          const bounceAlpha=vInk.a.mul(exp(r.mul(r).mul(-4.9))).mul(float(1).sub(smoothstep(0.65,1,r)))

          const ang=atan(uvp.y,uvp.x)
          const split=sin(ang.mul(11).add(sin(ang.mul(17))).add(r.mul(8))).mul(0.062).add(cos(ang.mul(7).sub(r.mul(3))).mul(0.069))
          const d=r.add(split.mul(r))
          const scar=float(1).sub(smoothstep(0.35,0.87,d))
          const sRim=exp(pow(abs(d.sub(0.34)),2).mul(-260))
          const glow=exp(r.mul(r).mul(-6))
          const scorchRgb=vec3(0.017,0.021,0.036).add(vInk.rgb.mul(heat).mul(glow.mul(2.3).add(sRim.mul(2.1))))
          const scorchAlpha=vInk.a.mul(max(scar.mul(0.86),glow.mul(heat))).mul(float(1).sub(smoothstep(0.8,1,r)))

          const stampRgb=select(heat.greaterThan(1),bounceRgb,scorchRgb)
          const stampAlpha=select(heat.greaterThan(1),bounceAlpha,scorchAlpha).mul(inDisc)
          const isChip=heat.lessThan(0)
          const rgb=select(isChip,chipRgb,stampRgb)
          const alpha=select(isChip,chipAlpha,stampAlpha)
          return vec4(rgb.mul(alpha),alpha)
        })()
        bindUniformProxy(m,{sun:uSun,daylight:uDaylight})
        uniforms.sun={value:uSun.value}
        Object.defineProperty(uniforms,'daylight',{
          configurable:true,enumerable:true,
          get(){return {get value(){return uDaylight.value},set value(v){uDaylight.value=v}}}
        })
        return m
      })()
    : new T.ShaderMaterial({...transparentLight,uniforms,vertexShader,fragmentShader})
  const mesh=new T.Mesh(geometry,material)
  mesh.name='Combat fragments'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.userData.noReflection=true
  mesh.renderOrder=40
  scene.add(mesh)

  const q=new T.Quaternion(),x=V(),y=V(),z=V()
  let vertices=0,used=0
  function vertex(c,dx,dy,dz,color,a,u,v,heat){
    const out=data.array
    let i=vertices++*stride
    out[i++]=c.x+x.x*dx+y.x*dy+z.x*dz
    out[i++]=c.y+x.y*dx+y.y*dy+z.y*dz
    out[i++]=c.z+x.z*dx+y.z*dy+z.z*dz
    out[i++]=color[0];out[i++]=color[1];out[i++]=color[2];out[i++]=a
    out[i++]=u;out[i++]=v;out[i++]=heat
  }
  function triangle(a,b,c){
    indices.array[used++]=a;indices.array[used++]=b;indices.array[used++]=c
  }
  function chip(center,key,t,r,color,gain,heat){
    if(vertices>=size*4||gain<.01)return
    x.set(seed(key)-.5,seed(key+1)-.5,seed(key+2)-.5).normalize()
    q.setFromAxisAngle(x,seed(key+3)*6.28+t*(12+seed(key+4)*35))
    x.set(r,0,0).applyQuaternion(q)
    y.set(0,r*(.26+.53*seed(key+5)),0).applyQuaternion(q)
    z.set(0,0,r*.28).applyQuaternion(q)
    const i=vertices
    vertex(center,1.4,-.28,0,color,gain,0,heat,-1)
    vertex(center,-.86,-.66,0,color,gain,0,heat,-1)
    vertex(center,-.46,.95,0,color,gain,0,heat,-1)
    vertex(center,-.34,.22,1,color,gain,0,heat,-1)
    triangle(i,i+1,i+2);triangle(i+1,i,i+3)
    triangle(i+2,i+1,i+3);triangle(i,i+2,i+3)
  }
  function stamp(center,normal,r,color,gain,heat){
    if(vertices>=size*4||gain<.006)return
    x.crossVectors(normal,Math.abs(normal.y)>.9?north:up).normalize()
    y.crossVectors(normal,x)
    z.copy(normal)
    const i=vertices
    for(let j=0;j<4;j++){
      const u=j%2?-1:1,v=j<2?-1:1
      vertex(center,u*r,v*r,.027,color,gain,u,v,heat)
    }
    triangle(i,i+1,i+2);triangle(i+2,i+1,i+3)
  }
  function end(weather){
    const {sun,daylight}=uniforms
    if(weather?.sun)sun.value.copy(weather.sun)
    else sun.value.set(.61,.73,-.3)
    daylight.value=1-(weather?.night??0)*.63
    geometry.setDrawRange(0,used)
    mesh.visible=used>0
    if(!used)return
    data.clearUpdateRanges()
    data.addUpdateRange(0,vertices*stride)
    data.needsUpdate=true
    indices.clearUpdateRanges()
    indices.addUpdateRange(0,used)
    indices.needsUpdate=true
    vertices=used=0
  }
  function dispose(){
    mesh.removeFromParent()
    material.dispose()
    geometry.dispose()
  }
  return {chip,stamp,end,dispose}
}

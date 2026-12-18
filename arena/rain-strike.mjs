import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'

// Branches share a world-space anchor for the full lightning pulse. The
// glow's profile is projected so its core remains visible across the harbour.
const vertexShader = /* glsl */`
  attribute vec4 origin, endPoint;
  varying vec2 offset;
  varying float gain, flare;
  void main(){
    vec3 a=(viewMatrix*vec4(origin.xyz,1.)).xyz;
    flare=step(origin.w,0.);
    gain=endPoint.w;
    offset=position.xy;
    if(flare>.5){
      a.xy+=position.xy*endPoint.xy;
      gl_Position=projectionMatrix*vec4(a,1.);
      return;
    }
    vec3 b=(viewMatrix*vec4(endPoint.xyz,1.)).xyz;
    vec3 p=mix(a,b,position.y*.5+.5);
    vec2 tangent=(b-a).xy;
    float span=max(.001,length(tangent));
    tangent/=span;
    float w=origin.w*max(.3,-p.z*.0025)/projectionMatrix[1][1];
    p.xy+=vec2(-tangent.y,tangent.x)*position.x*w+tangent*position.y*w*.094;
    gl_Position=projectionMatrix*vec4(p,1.);
  }
`
const fragmentShader = /* glsl */`
  uniform float flash;
  varying vec2 offset;
  varying float gain, flare;
  void main(){
    float d=abs(offset.x);
    float core=1.-smoothstep(.012,.042+clamp(.55*fwidth(d),.016,.22),d);
    float filament=exp(-14.*d);
    float glow=exp(-5.*d*d)*(1.-smoothstep(.7,1.,d));
    float energy=flash*gain*1.42;
    vec3 col=mix(vec3(.51,.35,1.),vec3(1.,.99,1.),core);
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=energy*(.87*core+.64*filament+.115*glow);
    gl_FragColor.a=clamp(energy*(.88*core+.34*filament+.038*glow),0.,1.);
    if(flare>.5){
      float r2=dot(offset,offset);
      float aura=.36*exp(-4.6*r2)+.32*exp(-29.*r2)+.43*exp(-166.*r2);
      gl_FragColor=vec4(.74,.64,1.,.39)*aura*energy;
    }
  }
`

export function lightning(scene,uniforms,random,quad) {
  // 128 main segments, up to 28 forks of 16, and two terminal glows.
  const capacity=578
  const geo=quad()
  const attribute=()=>new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
    .setUsage(T.DynamicDrawUsage)
  const origins=attribute(),ends=attribute()
  geo.setAttribute('origin',origins)
  geo.setAttribute('endPoint',ends)
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({
    vertexShader,fragmentShader,uniforms,transparent:true,depthWrite:false,
    blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
    side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
  }))
  mesh.name='Storm leader'
  mesh.renderOrder=31
  mesh.visible=false
  mesh.frustumCulled=false
  scene.add(mesh)
  const strike=new T.Vector3(),forward=new T.Vector3(),side=new T.Vector3()
  let count=0,last=-Infinity,charged=false
  function span(a,b,width,gain){
    if(count>=capacity)return
    origins.setXYZW(count,a.x,a.y,a.z,width)
    ends.setXYZW(count,b.x,b.y,b.z,gain)
    count++
  }
  function branch(start,end,depth,width,gain){
    if(depth===0){
      span(start,end,width,gain)
      return
    }
    const displacement=start.distanceTo(end)*.26
    const mid=start.clone().lerp(end,.5)
    mid.addScaledVector(side,(random()-.5)*displacement*2)
    mid.addScaledVector(forward,(random()-.5)*displacement)
    branch(start,mid,depth-1,width,gain)
    branch(mid,end,depth-1,width,gain)
    if(gain===1&&depth>=3&&depth<=5&&random()<.74){
      const fork=mid.clone().lerp(end,1.8)
      fork.addScaledVector(side,(random()>.5?1:-1)*displacement*3)
      branch(mid,fork,4,width*.56,gain*.36)
    }
  }
  function update(t,camera){
    const brightness=uniforms.flash.value
    if(brightness>.04&&!charged&&(t-last>.65||t<last)){
      last=t
      count=0
      camera.getWorldDirection(forward)
      forward.y=0
      if(forward.lengthSq()<.0001)forward.set(0,0,-1)
      forward.normalize()
      side.set(-forward.z,0,forward.x)
      const range=300+random()*170
      const offset=(.12+.22*random())*Math.min(1,camera.aspect)
      strike.copy(camera.position).addScaledVector(forward,range)
        .addScaledVector(side,(random()>.5?1:-1)*offset*range)
      strike.y=-3
      const top=strike.clone().addScaledVector(side,65*(random()-.5))
      top.y=175+.55*camera.position.y
      branch(top,strike,7,12,1.)
      span(top,{x:78,y:56,z:0},-1,.95)
      span(strike,{x:31,y:12,z:0},-1,.5)
      geo.instanceCount=count
      uploadRange(origins,count*4)
      uploadRange(ends,count*4)
    }
    charged=brightness>.04
    mesh.visible=brightness>.006&&t>=last&&t-last<1
  }
  return {mesh,update,strike}
}

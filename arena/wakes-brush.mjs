import {lace as foam} from './wake-lace.mjs'
import {airborne} from './wake-fountain.mjs'
import * as T from 'three'
import {waveGLSL} from './water-height.mjs'

// Each patch is a short length of the wake, or a whole ring for a pressure
// pulse. The front moves outward, then slows as entrained bubbles disperse.
// Follow the same waves as the harbour itself, including during a gust.
const surface = waveGLSL + `
  uniform vec4 jet;
  varying vec2 paper;
  void main() {
    float age = clock - birth.x;
    float u = age / birth.y;
    float pulse = launch.w;
    float side = position.x;
    float across = position.y;
    float drift = age/(1. + 1.4*age);
    float offset = launch.z * drift;
    float width = .58 + 1.5*drift;
    float r = origin.w + offset + across*width;
    vec2 dir = launch.xy;
    vec2 along = vec2(-dir.y,dir.x);
    vec2 p;
    if (pulse > 0.) {
      float arc = side * 3.14159265;
      p = vec2(sin(arc),cos(arc)) * max(.01,r+(.12*sin(7.*arc+birth.x)+.05*cos(16.*arc+clock))*width);
    } else {
      p = (r - .34*side*side*(.4+drift))*dir + side*(birth.w + .65*drift)*along;
    }
    p += origin.xz + wind*.057*age;
    vec4 wave = harbourWave(p,clock,wind,rain);
    float amount = birth.z * pow(max(0.,1.-u),1.45);
    float crest = exp(-13.*(across-.14)*(across-.14));
    float sea = wave.x + harbourJet(p,jet,clock).x;
    float y = mix(-3.,sea,harbourFade(p-cameraPosition.xz)) + .035 + amount * crest * (.29 + .11*sin(3.1*p.x + 4.8*p.y+birth.x));
    paper = p - drift*dir*1.7 - wind*.031*age;
    shape = vec4(side,across,pulse,wave.w);
    vec4 view = viewMatrix*vec4(p.x,y,p.y,1.);
    power = amount * (1.-smoothstep(65.,150.,-view.z));
    gl_Position = projectionMatrix*view;
  }`

const vapour = `
  varying float heightAtSheet;
  varying vec4 edgeControls;
  void main() {
    float r = dot(shape.xy,shape.xy);
    if(r>1.)discard;
    float alpha = (1.-smoothstep(.06,1.,r));
    if(shape.z>1.5){
      vec2 q=shape.xy*5. + shape.w*421.;
      q+=.31*sin(q.yx*1.15);
      vec2 cell=floor(q);
      vec3 seed=fract(cell.xyx*vec3(.1031,.11369,.13787));
      seed+=dot(seed,seed.yzx+19.19);
      seed=fract((seed.xxy+seed.yzz)*seed.zyx);
      vec2 delta=fract(q)-(.05+.9*seed.xy);
      float aa=min(.34,.5*fwidth(q.y));
      float radius=.011+.21*seed.z*seed.z;
      alpha*=smoothstep(.25,.7,seed.z)*(1.-smoothstep(radius-aa,radius+aa+.03,length(delta)));
    } else if(shape.z>.5){
      vec2 p = shape.xy*.14 + shape.w;
      float f = texture2D(grain,p).r + .33*texture2D(grain,3.*p+.04*clock).r;
      alpha *= smoothstep(.3,1.,f-.25*r);
    }
    float crossR2 = r;
    float crossHN = heightAtSheet * edgeControls.x;
    float crossDomeLift = edgeControls.y * min(crossR2, 1.5);
    float crossU = clamp(crossHN - crossDomeLift, 0.0, 1.0);
    float crossHermite = crossU * crossU * (3.0 - 2.0 * crossU);
    float crossFloor = mix(crossHermite, crossHermite * crossHermite, 0.45 * edgeControls.w);
    float crossNearWater = 1.0 - smoothstep(0.0, 1.65, crossHN);
    float crossEdgeMask = 1.0 - smoothstep(0.42, 1.0, crossR2);
    float crossAntiBox = mix(1.0, crossEdgeMask, edgeControls.z * crossNearWater);
    float crossMask = crossFloor * crossAntiBox;
    alpha *= crossMask;
    gl_FragColor = vec4(whitewater*mix(1.67,1.,shape.z==1.?1.:0.),alpha*power);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

// Periodic multi-scale turbulence shared by surface foam and airborne mist.
function turbulence() {
  const n=128, field=new Float32Array(n*n)
  let seed=7
  for(let size=4;size<=n;size*=2) {
    const layer=Float32Array.from({length:size*size},()=>
      ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296-.5))
    const sample=(x,y)=>layer[(x%size)+(y%size)*size]
    const scale=size/n
    for(let y=0;y<n;y++)for(let x=0;x<n;x++) {
      const i=Math.floor(x*scale),j=Math.floor(y*scale)
      const u=x*scale-i,v=y*scale-j
      const a=sample(i,j)*(1-u)+sample(i+1,j)*u
      const b=sample(i,j+1)*(1-u)+sample(i+1,j+1)*u
      field[x+y*n]+=(a*(1-v)+b*v)*size**(-.27)
    }
  }
  const pixels=Uint8Array.from(field,k=>Math.min(255,Math.max(0,128+k*223)))
  const map=new T.DataTexture(pixels,n,n,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.needsUpdate=true
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  return map
}

const varyings=`
  varying vec4 shape;
  varying float power;
  uniform float clock;
`
const attributes=`
  attribute vec4 origin;
  attribute vec4 launch;
  attribute vec4 birth;
  uniform vec2 wind;
  uniform float rain;
`
const colors=`
  uniform sampler2D grain;
  uniform vec3 whitewater;
`

function batch(scene,name,capacity,uniforms,sea) {
  const geometry=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(2,2,sea?16:1,sea?5:1)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position',quad.attributes.position)
  const data=new Float32Array(capacity*12)
  const buffer=new T.InstancedInterleavedBuffer(data,12).setUsage(T.DynamicDrawUsage)
  for(const [i,key] of ['origin','launch','birth'].entries())
    geometry.setAttribute(key,new T.InterleavedBufferAttribute(buffer,4,i*4))
  const material=new T.ShaderMaterial({
    uniforms,
    transparent:true, depthWrite:false,
    side:sea?T.DoubleSide:T.FrontSide, forceSinglePass:true,
    vertexShader:varyings+attributes+(sea?surface:airborne),
    fragmentShader:varyings+colors+(sea?foam:vapour),
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.visible=false
  mesh.frustumCulled=false
  mesh.userData.noReflection=true
  mesh.name=name
  mesh.renderOrder=sea?5:6
  scene.add(mesh)
  let count=0
  function add(x,y,z,w,vx,vy,vz,style,t,life,opacity,extra) {
    if(count>=capacity)return
    let i=count++*12
    data[i++]=x; data[i++]=y; data[i++]=z; data[i++]=w
    data[i++]=vx; data[i++]=vy; data[i++]=vz; data[i++]=style
    data[i++]=t; data[i++]=life; data[i++]=opacity; data[i]=extra
  }
  function draw(t) {
    for(let i=count-1;i>=0;i--){
      const k=i*12+8
      if(t-data[k]<data[k+1])continue
      count--
      if(i!==count)data.copyWithin(i*12,count*12,count*12+12)
    }
    mesh.visible=count>0
    geometry.instanceCount=count
    if(!count)return
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0,count*12)
    buffer.needsUpdate=true
  }
  function clear(){
    count=geometry.instanceCount=0
    mesh.visible=false
  }
  function dispose(){
    mesh.removeFromParent()
    material.dispose()
    geometry.dispose()
  }
  return {add,draw,clear,dispose}
}

export function wakeBrush(scene) {
  const grain=turbulence()
  const whitewater=new T.Color()
  const uniforms={
    grain:{value:grain},whitewater:{value:whitewater},
    jet:{value:new T.Vector4()},wind:{value:new T.Vector2()},clock:{value:0},rain:{value:0},
  }
  const foam=batch(scene,'Entrained foam',640,uniforms,true)
  const mist=batch(scene,'Thruster spray',1900,uniforms,false)
  function draw(t,weather) {
    uniforms.wind.value.set(weather.windX,weather.windZ)
    uniforms.rain.value=weather.rain
    uniforms.clock.value=t
    const gain=1.24-.54*weather.cloud-.4*weather.night+weather.lightning
    whitewater.setRGB(gain*.81,gain*.94,gain)
    foam.draw(t)
    mist.draw(t)
  }
  function clear(){foam.clear();mist.clear()}
  function dispose(){foam.dispose();mist.dispose();grain.dispose()}
  return {foam:foam.add,spray:mist.add,jet:uniforms.jet.value,draw,clear,dispose}
}

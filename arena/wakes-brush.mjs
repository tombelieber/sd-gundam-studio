import * as T from 'three'
import {waveGLSL,pilotPressure} from './water-height.mjs'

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
      p = vec2(sin(arc),cos(arc)) * max(.01,r);
    } else {
      p = r*dir + side*(birth.w + .65*drift)*along;
    }
    p += origin.xz + wind*.057*age;
    vec4 wave = harbourWave(p,clock,wind,rain);
    float amount = birth.z * pow(max(0.,1.-u),1.45);
    float crest = exp(-8.*across*across);
    float sea = wave.x + harbourPressure(p,jet);
    float y = mix(-3.,sea,harbourFade(p-cameraPosition.xz)) + .035 + amount * crest * (.19 + .035*sin(13.*p.x + 8.*p.y));
    paper = p - drift*dir*1.7 - wind*.031*age;
    shape = vec4(side,across,pulse,wave.w);
    vec4 view = viewMatrix*vec4(p.x,y,p.y,1.);
    power = amount * (1.-smoothstep(65.,150.,-view.z));
    gl_Position = projectionMatrix*view;
  }`

const foam = `
  varying vec2 paper;
  void main() {
    vec2 q = paper * .31;
    float f = texture2D(grain,q + .036*clock).r;
    float g = texture2D(grain,3.3*q - vec2(.022,.054)*clock).r;
    float froth = f*.72 + g*.28;
    float s = shape.y + (froth-.5)*.85;
    float edge = 1. - smoothstep(.62,1.,abs(shape.y));
    if (shape.z<.5) edge *= 1. - smoothstep(.35,1.,abs(shape.x));
    float head = exp(-16.*s*s);
    float lace = smoothstep(.44,.65,froth+.053*shape.w+.09*head);
    float alpha = (head*.6 + lace*.59 + f*.24) * power * edge;
    vec3 dye = mix(vec3(.05,.22,.24),whitewater,clamp(.31+head*.38+lace*.46+g*.15,0.,1.));
    gl_FragColor=vec4(dye,min(alpha,.94));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`

// Small ballistic droplets have gravity and short streaks. The much finer
// spray follows the wind and fans out as its momentum decays.
const airborne = `
  void main() {
    float age = clock - birth.x;
    float u = age / birth.y;
    float mist = launch.w==1. ? 1. : 0.;
    float drag = mix(2.,7.,mist);
    float fall = mix(22.,3.,mist);
    float retain = exp(-drag*age);
    float travel = (1.-retain)/drag;
    vec3 air = vec3(wind.x,0.,wind.y)*mix(.22,.71,mist);
    vec3 p = origin.xyz + launch.xyz*travel + air*(age-travel);
    p.y -= .5*fall*age*age;
    vec3 v = mix(air,launch.xyz,retain);
    v.y -= age*fall;
    vec3 view = (viewMatrix*vec4(p,1.)).xyz;
    vec2 motion = (mat3(viewMatrix)*v).xy;
    float speed = length(motion);
    vec2 axis = speed > .01 ? motion/speed : vec2(0.,1.);
    float radius = max(origin.w*(1.+mist*u*1.9),-view.z*.00081);
    view.xy += vec2(axis.y,-axis.x)*position.x*radius
             + axis*position.y*(radius+speed*.0038*(1.-mist));
    power = birth.z * (1.-smoothstep(.15,1.,u)) * smoothstep(.45,2.5,-view.z)
            * (1.-smoothstep(42.,108.,-view.z));
    shape = vec4(position.xy,launch.w,birth.w);
    gl_Position = projectionMatrix * vec4(view,1.);
  }`

const vapour = `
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
  function draw(t,weather,me) {
    pilotPressure(uniforms.jet.value,me)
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
  return {foam:foam.add,spray:mist.add,draw,clear,dispose}
}

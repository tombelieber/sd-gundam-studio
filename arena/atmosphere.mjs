import * as T from 'three'
import { stormShelf } from './storm-light.mjs'
import { movingSky } from './moving-sky.mjs'
import { climateAt,thunderAt } from './weather.mjs'

const vertexShader = `
 varying vec3 worldRay;
 void main(){
   worldRay=position;
   gl_Position=(projectionMatrix*viewMatrix*vec4(cameraPosition+position*1800.,1.)).xyww;
 }
`
const fragmentShader = `
 uniform sampler2D skyDay, bank0, bank1;
 uniform float frontBlend;
 uniform vec3 boltBase;
 uniform vec3 sun;
 uniform vec3 air;
 uniform vec4 climate;
 uniform float drift;
 varying vec3 worldRay;
 // Sample only over the waterline. Soft overlap at the equirectangular
 // meridian keeps a continuous sky for free yaw and mirror views.
 vec3 sky(vec3 dir){
   float u=fract(atan(dir.z,dir.x)*0.15915494+.808+drift);
   float v=clamp(asin(clamp(dir.y,0.,.999))*.30+.544,.545,.995);
   float f=1.-smoothstep(0.,.075,min(u,1.-u));
   vec3 base=texture2D(skyDay,vec2(u,v)).rgb;
   vec3 seam=texture2D(skyDay,vec2(.16+fract(u+.5)-.5,v)).rgb;
   return mix(base,seam,f);
 }
 float n2(vec2 p) {
   vec2 q=floor(p),u=fract(p); u=u*u*(3.-2.*u);
   vec4 v=vec4(q.x+q.y*113.)+vec4(0.,1.,113.,114.);
   vec4 h=fract(sin(mod(v,1431.))*43758.54);
   return mix(mix(h.x,h.y,u.x),mix(h.z,h.w,u.x),u.y);
 }
 ${stormShelf}
 void main(){
   vec3 d=normalize(worldRay);
   float y=max(0.,d.y);
   float cloud=climate.x, night=climate.y, flash=climate.z;
   float spec=max(0.,dot(d,sun));
   vec3 light=sky(d);
   float value=dot(light,vec3(.2126,.7152,.0722));
   vec3 day=mix(light*vec3(.75,1.,1.14),light, smoothstep(.16,.5,value))*1.27;
   // Behind the lower shell only the high cirrus remains. Let the
   // afternoon light saturate the tops, leaving open blue between towers.
   if(frontBlend>=0.){
     vec3 blueSky=mix(vec3(.56,.747,.964),vec3(.047,.186,.473),smoothstep(.058,.63,y));
     day=mix(blueSky,day,.54+.17*pow(spec,3.));
   }
   day+=vec3(1.,.76,.48)*(.64*pow(spec,24.)+2.2*pow(spec,440.)+14.*smoothstep(.99975,.99994,spec));
   vec3 pink=mix(vec3(1.2,.31,.105),vec3(.11,.115,.33),smoothstep(.02,.58,y));
   vec3 dusk=pink*(.29+.96*value)+vec3(1.,.31,.078)*(pow(spec,13.)+14.*pow(spec,2600.));
   float dark=smoothstep(.72,1.,night);
   vec3 color=mix(day,dusk,smoothstep(.04,.7,night));
   if(dark>.001){
     vec3 navy=mix(vec3(.047,.091,.175),vec3(.003,.009,.035),smoothstep(.01,.56,y));
     vec3 blue=navy*(.27+.91*value);
     // A crescent with a faint earth-lit portion and scattered moonlight.
     vec3 delta=d-sun;
     float disk=1.-smoothstep(.011,.0127,length(delta));
     float shade=1.-smoothstep(.010,.012,length(delta-vec3(.004,.005,.004)));
     float glow=pow(spec,97.)*.052+pow(spec,990.)*.092;
     blue+=vec3(.69,.83,1.)*(glow+disk*(.12+4.4*(1.-shade)));
     vec2 cell=d.xz/(y+.2)*93.;
     float bright=n2(floor(cell));
     float star=1.-smoothstep(.01,.13,length(fract(cell)-.5));
     blue+=vec3(.82,.91,1.)*star*step(.994,bright)*.68*smoothstep(.16,.5,y);
     color=mix(color,blue,dark);
   }
   if(cloud>.05){
     vec2 flow=d.xz/(y+.11)*1.65+vec2(drift*230.,drift*140.);
     float f=.58*n2(flow)+.29*n2(flow*2.27)+.13*n2(flow*4.99);
     vec3 grey=vec3(.14,.205,.262)*(.13+.43*value+f*f*1.35);
     color=mix(color,grey,smoothstep(.05,1.,cloud)*.99);
   }
   if(frontBlend>=0. && y>.0){
     vec2 sampleAt=vec2(atan(d.z,d.x)*.159154943+.5,sqrt(asin(min(y,1.))*.63661977));
     vec4 bank=mix(texture2D(bank0,sampleAt),texture2D(bank1,sampleAt),frontBlend);
     float cover=smoothstep(.062,.38,y)*mix(.61,.78,cloud);
     cover*=1.-.79*pow(spec,16.);
     float streak=clamp(value*.8+.56,.53,1.2);
     bank.rgb*=mix(streak,1.,.51);
     // Density is premultiplied in linear light. Preserve a small
     // forward-scattering halo where sunlight grazes the cloud edge.
     float halo=pow(spec,20.)*bank.a*(1.-dark);
     vec3 rim=mix(vec3(1.,.88,.70),vec3(1.,.39,.136),smoothstep(.1,.61,night));
     color=color*(1.-bank.a*cover)+bank.rgb*cover+rim*halo*.083*(1.-cloud);
   }
   color=shelf(d,cameraPosition,boltBase,flash,vec2(-1.,.38)*drift*2100.,color,cloud);
   color+=flash*vec3(.105,.12,.205)*(.18+value*.64);
   color=mix(air,color,smoothstep(-.015,.125,y));
   gl_FragColor=vec4(color,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }
`
const { smoothstep,damp }=T.MathUtils
export function atmosphere(scene,texture,renderer,volume){
  texture.colorSpace=T.SRGBColorSpace
  texture.mapping=T.EquirectangularReflectionMapping
  scene.environment=texture
  scene.fog=new T.FogExp2(0xb7d1dc,.001)
  const sun=new T.DirectionalLight(0xffedd2,3.1)
  const fill=new T.HemisphereLight(0xe5f3ff,0xb3bccf,1.48)
  const rim=new T.DirectionalLight(0xcdedff,1.2)
  rim.position.set(-40,26,22)
  const light= sun.shadow
  sun.castShadow=true
  light.mapSize.set(2048,2048)
  Object.assign(light.camera,{left:-47,right:47,top:47,bottom:-47,near:1,far:290})
  light.camera.updateProjectionMatrix()
  light.normalBias=.024
  light.bias=-.00028
  light.radius=2.4
  scene.add(sun,sun.target,fill,rim)
  const weather={strike:new T.Vector3(),sun:new T.Vector3(),rain:0,cloud:.07,windX:3,windZ:1,night:0,lightning:0,wet:.55}
  const u={boltBase:{value:weather.strike},sun:{value:weather.sun},skyDay:{value:texture},drift:{value:0},
    climate:{value:new T.Vector4()},air:{value:scene.fog.color}}
  const banks=movingSky(renderer,volume,u)
  const dome=new T.Mesh(new T.SphereGeometry(1,36,18),new T.ShaderMaterial({
    uniforms:u,vertexShader,fragmentShader,side:T.BackSide,depthWrite:false,depthTest:true
  }))
  dome.frustumCulled=false
  dome.renderOrder=500
  scene.add(dome)
  const gold=new T.Color(0xffa474),storm=new T.Color(0x547087),dusk=new T.Color(0xf6b597)
  const indigo=new T.Color(0x2d4967),silver=new T.Color(0x9ec4ff),cool=new T.Color(0x8ab5e2)
  const target=new T.Vector3()
  const climateSample=[0,0,0,0]
  let breeze=0,radius=47,ready=false,quality=2,shadowFrame=0,shadowMenu=null
  const lastShadowTarget=new T.Vector3(Infinity,Infinity,Infinity)
  const SHADOW_SIZES=[512,1024,2048]
  function setQuality(q){
    const next=Math.max(0,Math.min(2,Math.round(Number(q)||0)))
    quality=next
    const size=SHADOW_SIZES[next]
    if(light.mapSize.x!==size||light.mapSize.y!==size){
      light.mapSize.set(size,size)
      if(light.map){light.map.dispose();light.map=null}
      shadowFrame=0
      lastShadowTarget.set(Infinity,Infinity,Infinity)
    }
    if(renderer?.shadowMap){
      renderer.shadowMap.autoUpdate=false
      renderer.shadowMap.needsUpdate=true
    }
    banks.setQuality(next)
  }
  function update(t,dt,camera,mode,me,menu=false,reduced=false){
    const climate=climateAt(t,mode,climateSample)
    if(ready){
      weather.cloud=damp(weather.cloud,climate[0],1.6,dt)
      weather.rain=damp(weather.rain,climate[1],1.6,dt)
      weather.night=damp(weather.night,climate[2],1.6,dt)
      weather.wet=damp(weather.wet,climate[3],1.6,dt)
    }else{
      weather.cloud=climate[0]
      weather.rain=climate[1]
      weather.night=climate[2]
      weather.wet=climate[3]
    }
    ready=true
    const speed=2.7+8.6*weather.rain+Math.sin(t*.74)+.55*Math.cos(t*1.51)
    breeze+=speed*dt
    weather.windX=speed
    weather.windZ=-speed*(.36+.23*Math.sin(t*.61))
    weather.lightning=weather.rain**2*thunderAt(t)*(reduced?.15:1)
    const {sun:dir,cloud,night,lightning}=weather
    const duskAmount=smoothstep(night,.05,.70),dark=smoothstep(night,.72,1)
    // West is -X. Let the light rake across armour and the waterfront.
    dir.set(139-279*duskAmount,110-89*duskAmount+33*dark,-42+103*duskAmount).normalize()
    banks.update(camera.position,t,weather)
    u.drift.value=breeze*.000073
    u.climate.value.set(cloud,night,lightning,t)
    scene.fog.color.setHex(0xbfdae6).lerp(dusk,duskAmount).lerp(indigo,dark).lerp(storm,cloud).multiplyScalar(1+lightning*.26)
    scene.fog.density=.00089+cloud*.00124+night*.00015
    sun.color.setHex(0xffedce).lerp(gold,duskAmount).lerp(silver,dark)
    sun.intensity=(3.35-.92*duskAmount-1.80*dark)*(1-.86*cloud)+lightning*.94
    fill.color.setHex(0xe5f3ff).lerp(cool,dark)
    fill.intensity=1.26-.46*cloud-.52*duskAmount-.39*dark+lightning*.55
    rim.intensity=(menu?1.65:.98)-.23*cloud-.61*dark
    rim.position.set(-50+85*duskAmount,31,42-102*duskAmount)
    scene.environmentIntensity=1.01-.54*cloud-.34*duskAmount-.46*dark
    const width=menu?6:38
    if(width!==radius){
      radius=width
      Object.assign(light.camera,{left:-width,right:width,top:width,bottom:-width})
      light.camera.updateProjectionMatrix()
      light.normalBias=menu?.005:.018
      light.bias=menu?-.000047:-.00023
      light.radius=menu?3:1.95
    }
    target.set(me?.x??camera.position.x,(me?.y??camera.position.y)+1.5,me?.z??camera.position.z)
    sun.position.copy(target).addScaledVector(dir,142)
    sun.target.position.copy(target)
    sun.target.updateMatrixWorld()
    if(renderer?.shadowMap){
      shadowFrame++
      if(quality===0){
        // Render shadow map once in hangar / once on mode switch; skip continuous re-renders in q=0 flight.
        if(shadowMenu!==menu||!light.map){
          renderer.shadowMap.needsUpdate=true
          shadowMenu=menu
          lastShadowTarget.copy(target)
        }
      }else{
        const moveLimit=menu?2:quality===2?4:144
        const moved=target.distanceToSquared(lastShadowTarget)>moveLimit
        const cadence=menu?2:quality===2?3:6
        if(shadowMenu!==menu||moved||!light.map||shadowFrame%cadence===0){
          renderer.shadowMap.needsUpdate=true
          shadowMenu=menu
          lastShadowTarget.copy(target)
        }
      }
    }
    return weather
  }
  function recover(){
    if(texture)texture.needsUpdate=true
    if(light.map){light.map.dispose();light.map=null}
    shadowFrame=0
    shadowMenu=null
    lastShadowTarget.set(Infinity,Infinity,Infinity)
    if(renderer?.shadowMap)renderer.shadowMap.needsUpdate=true
    banks.recover?.()
  }
  return {update,weather,setQuality,recover}
}

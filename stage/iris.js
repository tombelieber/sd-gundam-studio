import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from '../arena/renderer-backend.mjs'
import { makeAdditiveNodeMat, tslHash11, tslSmoothNoise1 } from '../arena/tsl-helpers.mjs'

// The two short ends and unequal sloping sides are measured in guard space.
// Height above the inset is a little over half the span below it.
const surface=`
 uniform float seed;
 float hash(float k){return fract(sin(k*67.452+12.12)*1713.7304);}
 float smoothNoise(float x){
   float k=floor(x),f=fract(x);
   return mix(hash(k),hash(k+1.),f*f*(3.-2.*f));
 }
 void main(){
    vec2 p=(st-.5)*vec2(2.84,4.79)-vec2(0.,.479);
    vec2 q=vec2(abs(p.x),p.y);
    float u=max(q.y/1.245,-q.y/2.21);
    float d=max(u,max((q.x+.586*q.y)/1.055,(q.x-.293*q.y)/1.055));
    float a=atan(p.x,p.y);
    float t=clock,phase=a*91.0;
    float twig=smoothNoise(phase+.046*t);
    float ray=smoothNoise(phase*.394);
    float wide=smoothNoise(a*11.);
    float tip=1.+.083*(twig-.5)+.048*(ray-.5)+.027*(wide-.5);
    float r=d/tip;
    float aa=clamp(fwidth(d),.0012,.019);
    float fill=1.-smoothstep(.986-aa,1.014+aa,r);
    float theta=smoothNoise(phase*1.29-.074*t);
    float flowing=smoothNoise(phase*.661+sin(r*9.-t*5.)*.331);
    float rays=pow(max(0.,theta),3.)*(.73+.27*sin(t*15.+phase+r*8.));
    float band=.604+.134*(ray-.5)+.055*(twig-.5);
    float rim=exp(-abs(r-.983)*64.)+.33*exp(-abs(r-.941)*194.);
    float facets=exp(-abs(r-band)*31.)*(.22+pow(ray,2.));
    vec3 slate=mix(vec3(.093,.233,.734),vec3(.15,.792,1.),wide);
    vec3 hue=mix(slate,vec3(.646,.516,1.),smoothstep(.03,.8,ray)-.17);
    float bands=.15+.24*flowing+.22*ray+.19*twig;
    float iris=(1.-smoothstep(.284,.609,d))*.66;
    vec3 body=hue*(bands+iris);
    body+=vec3(.39,.63,.95)*(.75*rays+.4*facets+.14*twig);
    body+=vec3(.45,.73,.94)*exp(-abs(d-.23)*9.4)*(.64+.5*theta);
    body*=1.-.42*smoothstep(band-.055,band+.063,r);
    vec3 c=fill*body+rim*vec3(.34,.83,1.)*(.48+.82*rays);
    c+=facets*vec3(.081,.682,1.)*.65;
    c+=vec3(.13,.68,1.)*.49*exp(-abs(r-.979)*12.);
    float rayLen=1.+.151*hash(floor(a*34.))+.46*seed;
    float strikes=pow(max(0.,smoothNoise(phase*.707)),9.);
    c+=vec3(.611,.831,1.)*strikes*(1.-smoothstep(.25,rayLen,r))*(.8+1.5*seed);
    c+=vec3(.39,.81,1.)*fill*seed*smoothstep(.54,1.,sin(27.*r-28.*t+twig*3.));
    // Leave the raised, faceted red gem readable through the core.
    float aperture=length(p*vec2(1./.147,1./.218));
    c*=smoothstep(.84,1.25,aperture);
    float alpha=fill*(.53+.27*iris)*smoothstep(.81,1.12,aperture);
    c*=vec3(1.016,.937,.996);
    c+=fill*vec3(.231,.171,.236)*(.56+.39*ray);
    c+=vec3(.327,.341,.43)*smoothstep(.95,.99,r)*fill;
    gl_FragColor=vec4(c*strength,alpha*min(1.,strength*1.58));
 }`
const irisFragmentCache=new WeakMap()

function getSharedIrisFragmentNode(TSL){
 let cached=irisFragmentCache.get(TSL)
 if(cached)return cached
 const {
  Fn,float,vec2,vec3,vec4,materialReference,uv,mix,clamp,smoothstep,abs,max,pow,sin,exp,atan,
  floor,length,fwidth,min
 }=TSL
 const uStrength=materialReference('irisStrength','float')
 const uClock=materialReference('irisClock','float')
 const uSeed=materialReference('irisSeed','float')
 const st=uv()
 cached=Fn(()=>{
  const p=st.sub(0.5).mul(vec2(2.84,4.79)).sub(vec2(0,0.479))
  const q=vec2(abs(p.x),p.y)
  const u=max(q.y.div(1.245),q.y.negate().div(2.21))
  const d=max(u,max(q.x.add(q.y.mul(0.586)).div(1.055),q.x.sub(q.y.mul(0.293)).div(1.055)))
  const a=atan(p.x,p.y)
  const t=uClock
  const phase=a.mul(91)
  const twig=tslSmoothNoise1(phase.add(t.mul(0.046)))
  const ray=tslSmoothNoise1(phase.mul(0.394))
  const wide=tslSmoothNoise1(a.mul(11))
  const tip=float(1).add(twig.sub(0.5).mul(0.083)).add(ray.sub(0.5).mul(0.048)).add(wide.sub(0.5).mul(0.027))
  const r=d.div(tip)
  const aa=clamp(fwidth(d),0.0012,0.019)
  const fill=float(1).sub(smoothstep(float(0.986).sub(aa),float(1.014).add(aa),r))
  const theta=tslSmoothNoise1(phase.mul(1.29).sub(t.mul(0.074)))
  const flowing=tslSmoothNoise1(phase.mul(0.661).add(sin(r.mul(9).sub(t.mul(5))).mul(0.331)))
  const rays=pow(max(0,theta),3).mul(float(0.73).add(sin(t.mul(15).add(phase).add(r.mul(8))).mul(0.27)))
  const band=float(0.604).add(ray.sub(0.5).mul(0.134)).add(twig.sub(0.5).mul(0.055))
  const rim=exp(abs(r.sub(0.983)).mul(-64)).add(exp(abs(r.sub(0.941)).mul(-194)).mul(0.33))
  const facets=exp(abs(r.sub(band)).mul(-31)).mul(float(0.22).add(ray.mul(ray)))
  const slate=mix(vec3(0.093,0.233,0.734),vec3(0.15,0.792,1),wide)
  const hue=mix(slate,vec3(0.646,0.516,1),smoothstep(0.03,0.8,ray).sub(0.17))
  const bands=float(0.15).add(flowing.mul(0.24)).add(ray.mul(0.22)).add(twig.mul(0.19))
  const iris=float(1).sub(smoothstep(0.284,0.609,d)).mul(0.66)
  let body=hue.mul(bands.add(iris))
  body=body.add(vec3(0.39,0.63,0.95).mul(rays.mul(0.75).add(facets.mul(0.4)).add(twig.mul(0.14))))
  body=body.add(vec3(0.45,0.73,0.94).mul(exp(abs(d.sub(0.23)).mul(-9.4))).mul(float(0.64).add(theta.mul(0.5))))
  body=body.mul(float(1).sub(smoothstep(band.sub(0.055),band.add(0.063),r).mul(0.42)))
  let c=fill.mul(body).add(vec3(0.34,0.83,1).mul(rim).mul(float(0.48).add(rays.mul(0.82))))
  c=c.add(vec3(0.081,0.682,1).mul(facets.mul(0.65)))
  c=c.add(vec3(0.13,0.68,1).mul(exp(abs(r.sub(0.979)).mul(-12)).mul(0.49)))
  const rayLen=float(1).add(tslHash11(floor(a.mul(34))).mul(0.151)).add(uSeed.mul(0.46))
  const strikes=pow(max(0,tslSmoothNoise1(phase.mul(0.707))),9)
  c=c.add(vec3(0.611,0.831,1).mul(strikes).mul(float(1).sub(smoothstep(0.25,rayLen,r))).mul(float(0.8).add(uSeed.mul(1.5))))
  c=c.add(vec3(0.39,0.81,1).mul(fill).mul(uSeed).mul(smoothstep(0.54,1,sin(r.mul(27).sub(t.mul(28)).add(twig.mul(3))))))
  // Preserve raised red forearm gem aperture in the core.
  const aperture=length(vec2(p.x.div(0.147),p.y.div(0.218)))
  c=c.mul(smoothstep(0.84,1.25,aperture))
  const alpha=fill.mul(float(0.53).add(iris.mul(0.27))).mul(smoothstep(0.81,1.12,aperture))
  c=c.mul(vec3(1.016,0.937,0.996))
  c=c.add(fill.mul(vec3(0.231,0.171,0.236)).mul(float(0.56).add(ray.mul(0.39))))
  c=c.add(vec3(0.327,0.341,0.43).mul(smoothstep(0.95,0.99,r)).mul(fill))
  // Preserve translucent Studio cyan-sapphire chroma under HDR bloom + ACES Filmic
  // so MX2200 shields never blow out into opaque white diamonds over the Wings of Light.
  const rawRgb=max(vec3(0,0,0),c.mul(uStrength))
  const peak=max(rawRgb.r,max(rawRgb.g,rawRgb.b))
  const dye=rawRgb.div(max(0.0001,peak))
  const hb=dye.mul(float(0.18).add(dye.mul(0.82)))
  const azure=clamp(dye.b.sub(max(dye.r,dye.g)).mul(1.15),0,1)
  const exposedHue=vec3(hb.r.mul(float(1).sub(azure.mul(0.22))),hb.g.add(azure.mul(0.1)),hb.b)
  const lit=peak.mul(float(0.42).add(smoothstep(0,0.92,peak).mul(0.46))).div(float(1).add(peak.mul(0.24)))
  return vec4(exposedHue.mul(lit),clamp(alpha.mul(min(1,uStrength.mul(1.25))),0,0.86))
 })()
 irisFragmentCache.set(TSL,cached)
 return cached
}

function buildIrisTSL(layerFx){
 const {WebGPU,TSL}=requireTslRuntime()
 const prev=layerFx.item.material
 const oldU=prev?.uniforms||{}
 const mat=makeAdditiveNodeMat({
  side:WebGPU.DoubleSide,
  blendDst:WebGPU.OneMinusSrcAlphaFactor,
  blendDstAlpha:WebGPU.OneMinusSrcAlphaFactor
 })
 mat.fragmentNode=getSharedIrisFragmentNode(TSL)
 mat.userData.isIrisTSL=true
 // Store per-shield scalars on _-prefixed backing fields and expose non-enumerable
 // irisTint/irisStrength/irisClock/irisSeed + uniforms proxy so RenderObject.getMaterialCacheKey()
 // stays 100% invariant across 0 <-> non-zero shield activation (1 shared WebGPU shader compile
 // across all 10 Gundams + 1P).
 mat._irisTint=oldU.tint?.value?.isVector3?oldU.tint.value.clone():new WebGPU.Vector3(1,1,1)
 mat._irisStrength=Number(oldU.strength?.value)||0
 mat._irisClock=Number(oldU.clock?.value)||0
 mat._irisSeed=Number(oldU.seed?.value)||0
 const proxy={
  tint:{
   get value(){return mat._irisTint},
   set value(v){
    if(v&&typeof v.x==='number')mat._irisTint.copy(v)
    else if(Array.isArray(v))mat._irisTint.fromArray(v)
   }
  },
  strength:{
   get value(){return mat._irisStrength},
   set value(v){mat._irisStrength=Number(v)||0}
  },
  clock:{
   get value(){return mat._irisClock},
   set value(v){mat._irisClock=Number(v)||0}
  },
  seed:{
   get value(){return mat._irisSeed},
   set value(v){mat._irisSeed=Number(v)||0}
  }
 }
 Object.defineProperties(mat,{
  irisTint:{enumerable:false,configurable:true,get(){return this._irisTint},set(v){proxy.tint.value=v}},
  irisStrength:{enumerable:false,configurable:true,get(){return this._irisStrength},set(v){this._irisStrength=Number(v)||0}},
  irisClock:{enumerable:false,configurable:true,get(){return this._irisClock},set(v){this._irisClock=Number(v)||0}},
  irisSeed:{enumerable:false,configurable:true,get(){return this._irisSeed},set(v){this._irisSeed=Number(v)||0}},
  uniforms:{value:proxy,enumerable:false,configurable:true,writable:true}
 })
 layerFx.item.material=mat
 if(prev&&prev!==mat)prev.dispose?.()
 return {...layerFx,uniforms:proxy,show(color,intensity,time=0){
  if(intensity<=0.0001)return
  layerFx.item.visible=true
  mat._irisStrength=intensity
  if(color)mat._irisTint.fromArray(color)
  mat._irisClock=time
 }}
}

export function irises(actor,layer){
 const useTSL=isActiveWebGPU()
 const guards=['L','R'].map(side=>{
   const node=actor.nodes['Halo.'+side]
   const geo=new T.PlaneGeometry(2.84,4.79).translate(0,-.479,0)
   const layerFx=layer(node,geo,surface)
   const out=useTSL?buildIrisTSL(layerFx):layerFx
   out.item.material.blendDst=T.OneMinusSrcAlphaFactor
   out.item.material.blendDstAlpha=T.OneMinusSrcAlphaFactor
   return {node,...out}
 })
 return (power,clock,enabled=true)=>{
    for(const {node,show,item,uniforms} of guards){
       item.visible=false
       if(!enabled||node.scale.x<.003)continue
       uniforms.seed.value=power
       show([1,1,1],(.712+.263*power)*T.MathUtils.smoothstep(node.scale.x,.003,.66),clock)
    }
 }
}

import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from '../arena/renderer-backend.mjs'
import { bindUniformProxy, createNodeMaterial } from '../arena/tsl-helpers.mjs'

export const blend={
 transparent:true,depthWrite:false,depthTest:true,
 blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneFactor,
 blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor
}
const vertex=`
 varying vec2 st;
 void main(){
  st=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
const light=`
 uniform vec3 tint;
 uniform float strength,clock;
 varying vec2 st;
`
export function layer(parent,geo,fragment,vert=vertex){
 const uniforms={tint:{value:new T.Vector3()},strength:{value:0},clock:{value:0},seed:{value:0}}
 const mat=new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,uniforms,vertexShader:vert,fragmentShader:light+fragment})
 const item=new T.Mesh(geo,mat)
 item.name='Optical layer';item.frustumCulled=false;item.visible=false
 item.layers.set(1);parent.add(item)
 const show=(color,intensity,time=0)=>{
    if(intensity<=.0001)return
    item.visible=true;uniforms.strength.value=intensity
    uniforms.tint.value.fromArray(color);uniforms.clock.value=time
 }
 return {item,show,uniforms}
}
const radial=`
 void main(){
    vec2 p=st*2.-1.;
    float r=length(p);
    float col=exp(-r*r*7.82)*.372+.42*exp(-r*8.);
    float hor=exp(-abs(p.y)*109.-abs(p.x)*2.41);
    float ver=exp(-abs(p.x+p.y*.11)*88.-abs(p.y)*4.95);
    float star=pow(1.-smoothstep(.05,.28,r),4.);
    vec3 f=tint*(col+hor*.774+ver*.54)+mix(tint,vec3(1.),.61)*star*1.74;
    gl_FragColor=vec4(f*(1.-smoothstep(.77,1.,r))*strength,0.);
 }`
const streak=`
 uniform float seed;
 void main(){
    float x=st.x,y=st.y*2.-1.;
    float speed=clock*8.441+seed;
    float z=smoothstep(-.01,.036,x)*(1.-smoothstep(.78,1.,x));
    float fluct=sin(speed*4.312+x*34.)*.067+sin(speed*1.85+x*11.)*.022;
    float m=abs(y)/(1.+fluct+.05*sin(speed+x*12.));
    float band=exp(-m*m*9.5)*.56+exp(-m*4.16)*.4;
    float outer=exp(-pow(abs(m-.36+.043*sin(speed+x*37.))*31.,2.))*.17;
    float w=.081+.021*sin(x*13.-speed);
    float core=1.-smoothstep(w,w+.057,m);
    float wave=smoothstep(.66,1.,sin(x*24.-speed*1.28+seed+abs(y)*1.3));
    float spec=wave*pow(max(0.,1.-m),3.)*.43;
    vec3 c=(band+outer+spec)*tint+core*mix(vec3(1.),tint,.35);
    gl_FragColor=vec4(c*strength*z,0.);
 }`
function applyEffectsExposure(TSL,rgbNode,alphaNode,uRadiance){
 const {vec3,vec4,max,clamp,smoothstep,float}=TSL
 const rgb=max(vec3(0,0,0),rgbNode)
 const peak=max(rgb.r,max(rgb.g,rgb.b))
 const dye=rgb.div(max(0.0001,peak))
 const hb=dye.mul(float(0.13).add(dye.mul(0.87)))
 const jade=clamp(dye.g.sub(max(dye.b,dye.r)).mul(1.46),0,1)
 const hue=vec3(hb.r.mul(float(1).sub(jade.mul(0.19))),hb.g,hb.b.add(jade.mul(0.238)))
 const lit=peak.mul(float(0.46).add(smoothstep(0,0.87,peak).mul(0.54))).div(float(1).add(peak.mul(0.166)))
 return vec4(hue.mul(lit).mul(uRadiance),clamp(alphaNode,0,1))
}
function makeSingleOpticsTSL(kind){
 const {WebGPU,TSL}=requireTslRuntime()
 const {Fn,float,vec2,vec3,vec4,varying,uniform,uv,mix,smoothstep,abs,max,pow,exp,sin,length,modelViewMatrix,cameraProjectionMatrix,positionLocal}=TSL
 const uTint=uniform(new WebGPU.Vector3(1,1,1))
 const uStrength=uniform(0),uClock=uniform(0),uSeed=uniform(0),uRadiance=uniform(1)
 const vSt=varying(vec2(0,0),kind==='streak'?'vFxStrSt':'vFxRadSt')
 const mat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
 mat.vertexShader=''
 mat.fragmentShader=''
 mat.vertexNode=Fn(()=>{
  vSt.assign(uv())
  return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal,1)))
 })()
 mat.fragmentNode=kind==='streak'?Fn(()=>{
  const x=vSt.x,y=vSt.y.mul(2).sub(1)
  const speed=uClock.mul(8.441).add(uSeed)
  const z=smoothstep(-0.01,0.036,x).mul(float(1).sub(smoothstep(0.78,1,x)))
  const fluct=sin(speed.mul(4.312).add(x.mul(34))).mul(0.067).add(sin(speed.mul(1.85).add(x.mul(11))).mul(0.022))
  const m=abs(y).div(float(1).add(fluct).add(sin(speed.add(x.mul(12))).mul(0.05)))
  const band=exp(m.mul(m).mul(-9.5)).mul(0.56).add(exp(m.mul(-4.16)).mul(0.4))
  const outerArg=abs(m.sub(0.36).add(sin(speed.add(x.mul(37))).mul(0.043))).mul(31)
  const outer=exp(outerArg.mul(outerArg).negate()).mul(0.17)
  const w=float(0.081).add(sin(x.mul(13).sub(speed)).mul(0.021))
  const core=float(1).sub(smoothstep(w,w.add(0.057),m))
  const wave=smoothstep(0.66,1,sin(x.mul(24).sub(speed.mul(1.28)).add(uSeed).add(abs(y).mul(1.3))))
  const spec=wave.mul(pow(max(0,float(1).sub(m)),3)).mul(0.43)
  const c=uTint.mul(band.add(outer).add(spec)).add(mix(vec3(1,1,1),uTint,0.35).mul(core))
  return applyEffectsExposure(TSL,c.mul(uStrength).mul(z),0,uRadiance)
 })():Fn(()=>{
  const p=vSt.mul(2).sub(1),r=length(p)
  const col=exp(r.mul(r).mul(-7.82)).mul(0.372).add(exp(r.mul(-8)).mul(0.42))
  const hor=exp(abs(p.y).mul(-109).sub(abs(p.x).mul(2.41)))
  const ver=exp(abs(p.x.add(p.y.mul(0.11))).mul(-88).sub(abs(p.y).mul(4.95)))
  const star=pow(max(0,float(1).sub(smoothstep(0.05,0.28,r))),4)
  const f=uTint.mul(col.add(hor.mul(0.774)).add(ver.mul(0.54))).add(mix(uTint,vec3(1,1,1),0.61).mul(star.mul(1.74)))
  return applyEffectsExposure(TSL,f.mul(float(1).sub(smoothstep(0.77,1,r))).mul(uStrength),0,uRadiance)
 })()
 const uniforms=bindUniformProxy(mat,{tint:uTint,strength:uStrength,clock:uClock,seed:uSeed,radiance:uRadiance})
 return {mat,uniforms}
}
function makeBatchedOpticsTSL(withSeed){
 const {WebGPU,TSL}=requireTslRuntime()
 const {Fn,float,vec2,vec3,vec4,attribute,varying,uniform,mix,smoothstep,abs,max,pow,exp,sin,length,modelViewMatrix,cameraProjectionMatrix,positionLocal}=TSL
 const uRadiance=uniform(1)
 const uTint=uniform(new WebGPU.Vector3(1,1,1)),uStrength=uniform(0),uClock=uniform(0),uSeed=uniform(0)
 const aSt=attribute('aSt','vec2'),aTint=attribute('aTint','vec3'),aStrength=attribute('aStrength','float'),aClock=attribute('aClock','float')
 const aSeed=withSeed?attribute('aSeed','float'):null
 const vSt=varying(vec2(0,0),withSeed?'vBOptSSt':'vBOptGSt')
 const vTint=varying(vec3(1,1,1),withSeed?'vBOptSTint':'vBOptGTint')
 const vStr=varying(float(0),withSeed?'vBOptSStr':'vBOptGStr')
 const vClk=varying(float(0),withSeed?'vBOptSClk':'vBOptGClk')
 const vSeed=withSeed?varying(float(0),'vBOptSSeed'):null
 const mat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
 mat.vertexShader=''
 mat.fragmentShader=''
 mat.vertexNode=Fn(()=>{
  vSt.assign(aSt);vTint.assign(aTint);vStr.assign(aStrength);vClk.assign(aClock)
  if(withSeed)vSeed.assign(aSeed)
  return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal,1)))
 })()
 mat.fragmentNode=withSeed?Fn(()=>{
  const x=vSt.x,y=vSt.y.mul(2).sub(1)
  const speed=vClk.mul(8.441).add(vSeed)
  const z=smoothstep(-0.01,0.036,x).mul(float(1).sub(smoothstep(0.78,1,x)))
  const fluct=sin(speed.mul(4.312).add(x.mul(34))).mul(0.067).add(sin(speed.mul(1.85).add(x.mul(11))).mul(0.022))
  const m=abs(y).div(float(1).add(fluct).add(sin(speed.add(x.mul(12))).mul(0.05)))
  const band=exp(m.mul(m).mul(-9.5)).mul(0.56).add(exp(m.mul(-4.16)).mul(0.4))
  const outerArg=abs(m.sub(0.36).add(sin(speed.add(x.mul(37))).mul(0.043))).mul(31)
  const outer=exp(outerArg.mul(outerArg).negate()).mul(0.17)
  const w=float(0.081).add(sin(x.mul(13).sub(speed)).mul(0.021))
  const core=float(1).sub(smoothstep(w,w.add(0.057),m))
  const wave=smoothstep(0.66,1,sin(x.mul(24).sub(speed.mul(1.28)).add(vSeed).add(abs(y).mul(1.3))))
  const spec=wave.mul(pow(max(0,float(1).sub(m)),3)).mul(0.43)
  const c=vTint.mul(band.add(outer).add(spec)).add(mix(vec3(1,1,1),vTint,0.35).mul(core))
  return applyEffectsExposure(TSL,c.mul(vStr).mul(z),0,uRadiance)
 })():Fn(()=>{
  const p=vSt.mul(2).sub(1),r=length(p)
  const col=exp(r.mul(r).mul(-7.82)).mul(0.372).add(exp(r.mul(-8)).mul(0.42))
  const hor=exp(abs(p.y).mul(-109).sub(abs(p.x).mul(2.41)))
  const ver=exp(abs(p.x.add(p.y.mul(0.11))).mul(-88).sub(abs(p.y).mul(4.95)))
  const star=pow(max(0,float(1).sub(smoothstep(0.05,0.28,r))),4)
  const f=vTint.mul(col.add(hor.mul(0.774)).add(ver.mul(0.54))).add(mix(vTint,vec3(1,1,1),0.61).mul(star.mul(1.74)))
  return applyEffectsExposure(TSL,f.mul(float(1).sub(smoothstep(0.77,1,r))).mul(vStr),0,uRadiance)
 })()
 bindUniformProxy(mat,{tint:uTint,strength:uStrength,clock:uClock,seed:uSeed,radiance:uRadiance})
 return mat
}
export function palette(scene,camera){
 const pool=[],flare=[],lines=[]
 const screen=new T.PlaneGeometry(1,1)
 const useTSL=isActiveWebGPU()
 let n=0,m=0
 const make=(g,s)=>{
  if(useTSL){
   const {mat,uniforms}=makeSingleOpticsTSL(s===streak?'streak':'radial')
   const item=new T.Mesh(g,mat)
   item.name='Optical layer';item.frustumCulled=false;item.visible=false
   item.layers.set(1);scene.add(item)
   const show=(color,intensity,time=0)=>{
    if(intensity<=.0001)return
    item.visible=true;uniforms.strength.value=intensity
    uniforms.tint.value.fromArray(color);uniforms.clock.value=time
   }
   const p={item,show,uniforms};pool.push(p);return p
  }
  const p=layer(scene,g,s);pool.push(p);return p
 }
 const zero=new T.Vector3(),dir=new T.Vector3(),edge=new T.Vector3()
 function glow(p,size,color,k,t,roll=0){
   if(k<=.001)return
   const h=flare[n++]??(flare[n-1]=make(screen,radial))
   h.item.position.copy(p);h.item.scale.setScalar(size)
   h.item.quaternion.copy(camera.quaternion)
   h.item.rotateZ(roll)
   h.show(color,k,t)
 }
 function stroke(start,end,width,color,k,t,seed=1,tail=.84){
   if(k<=.001||start.distanceToSquared(end)<1e-7)return
   const {item,show,uniforms}=lines[m++]??(lines[m-1]=make(screen.clone(),streak))
   const g=item.geometry.attributes.position
   dir.copy(end).sub(start)
   edge.crossVectors(zero.copy(camera.position).sub(start),dir).normalize().multiplyScalar(width)
   for(let i=0;i<4;i++){
     zero.copy(i%2?end:start).addScaledVector(edge,(i<2?1:-1)*(i%2?tail:1))
     g.setXYZ(i,zero.x,zero.y,zero.z)
   }
   g.needsUpdate=true
   uniforms.seed.value=seed
   show(color,k,t)
 }
 function clear(){for(const o of pool)o.item.visible=false;n=m=0}
 return {stroke,glow,clear}
}
const batchGlowVert=`
 attribute vec2 aSt;
 attribute vec3 aTint;
 attribute float aStrength;
 attribute float aClock;
 varying vec2 st;
 varying vec3 tint;
 varying float strength;
 varying float clock;
 void main(){
  st=aSt;
  tint=aTint;
  strength=aStrength;
  clock=aClock;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
const batchGlowFrag=`
 varying vec3 tint;
 varying float strength,clock;
 varying vec2 st;
`+radial
const batchStrokeVert=`
 attribute vec2 aSt;
 attribute vec3 aTint;
 attribute float aStrength;
 attribute float aClock;
 attribute float aSeed;
 varying vec2 st;
 varying vec3 tint;
 varying float strength;
 varying float clock;
 varying float seed;
 void main(){
  st=aSt;
  tint=aTint;
  strength=aStrength;
  clock=aClock;
  seed=aSeed;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
const batchStrokeFrag=`
 varying vec3 tint;
 varying float strength,clock,seed;
 varying vec2 st;
`+streak.replace('uniform float seed;','')
// Pre-allocated dynamic quad batches for Arena optics: renders all glows in 1
// draw call and all streaks in 1 draw call using the exact Studio shaders.
export function batchedPalette(scene,camera,maxGlows=36,maxStrokes=44){
 const makeBatch=(cap,stride,vert,frag,withSeed)=>{
  const geo=new T.BufferGeometry()
  const store=new T.InterleavedBuffer(new Float32Array(cap*4*stride),stride)
  store.setUsage(T.DynamicDrawUsage)
  const attr=(name,size,off)=>geo.setAttribute(name,new T.InterleavedBufferAttribute(store,size,off))
  attr('position',3,0)
  attr('aSt',2,3)
  attr('aTint',3,5)
  attr('aStrength',1,8)
  attr('aClock',1,9)
  if(withSeed)attr('aSeed',1,10)
  const idx=new Uint16Array(cap*6)
  for(let i=0;i<cap;i++){
   const j=i*4
   idx.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
  }
  geo.setIndex(new T.BufferAttribute(idx,1))
  geo.setDrawRange(0,0)
  const mat=isActiveWebGPU()
   ? makeBatchedOpticsTSL(withSeed)
   : new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,
     uniforms:{tint:{value:new T.Vector3()},strength:{value:0},clock:{value:0},seed:{value:0}},
     vertexShader:vert,fragmentShader:frag})
  const mesh=new T.Mesh(geo,mat)
  mesh.name='Optical layer'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.layers.set(1)
  scene.add(mesh)
  return {mesh,geo,store,data:store.array,cap,stride,count:0}
 }
 const glows=makeBatch(maxGlows,10,batchGlowVert,batchGlowFrag,false)
 const strokes=makeBatch(maxStrokes,11,batchStrokeVert,batchStrokeFrag,true)
 const dir=new T.Vector3(),edge=new T.Vector3(),zero=new T.Vector3()
 const right=new T.Vector3(),up=new T.Vector3(),corner=new T.Vector3()
 const qSt=[[0,1],[1,1],[0,0],[1,0]]
 const qSign=[[-1,1],[1,1],[-1,-1],[1,-1]]
 function glow(p,size,color,k,t,roll=0){
  if(k<=.001||glows.count>=glows.cap)return
  const half=size*.5
  const c=Math.cos(roll),s=Math.sin(roll)
  right.set(c*half,s*half,0).applyQuaternion(camera.quaternion)
  up.set(-s*half,c*half,0).applyQuaternion(camera.quaternion)
  const a=glows.data
  let o=glows.count++*40
  for(let i=0;i<4;i++){
   const sx=qSign[i][0],sy=qSign[i][1]
   a[o++]=p.x+right.x*sx+up.x*sy
   a[o++]=p.y+right.y*sx+up.y*sy
   a[o++]=p.z+right.z*sx+up.z*sy
   a[o++]=qSt[i][0];a[o++]=qSt[i][1]
   a[o++]=color[0];a[o++]=color[1];a[o++]=color[2]
   a[o++]=k;a[o++]=t
  }
 }
 function stroke(start,end,width,color,k,t,seed=1,tail=.84){
  if(k<=.001||strokes.count>=strokes.cap||start.distanceToSquared(end)<1e-7)return
  dir.subVectors(end,start)
  edge.crossVectors(zero.subVectors(camera.position,start),dir).normalize().multiplyScalar(width)
  const a=strokes.data
  let o=strokes.count++*44
  for(let i=0;i<4;i++){
   corner.copy(i%2?end:start).addScaledVector(edge,(i<2?1:-1)*(i%2?tail:1))
   a[o++]=corner.x;a[o++]=corner.y;a[o++]=corner.z
   a[o++]=qSt[i][0];a[o++]=qSt[i][1]
   a[o++]=color[0];a[o++]=color[1];a[o++]=color[2]
   a[o++]=k;a[o++]=t;a[o++]=seed
  }
 }
 function upload(b){
  const n=b.count
  b.mesh.visible=n>0
  b.geo.setDrawRange(0,n*6)
  if(!n)return
  b.store.clearUpdateRanges()
  b.store.addUpdateRange(0,n*4*b.stride)
  b.store.needsUpdate=true
 }
 function flush(){
  upload(glows)
  upload(strokes)
 }
 function clear(){
  glows.count=strokes.count=0
  glows.mesh.visible=strokes.mesh.visible=false
  glows.geo.setDrawRange(0,0)
  strokes.geo.setDrawRange(0,0)
 }
 return {stroke,glow,flush,clear}
}

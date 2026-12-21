import * as T from 'three'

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
export function palette(scene,camera){
 const pool=[],flare=[],lines=[]
 const screen=new T.PlaneGeometry(1,1)
 let n=0,m=0
 const make=(g,s)=>{const p=layer(scene,g,s);pool.push(p);return p}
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
  const mat=new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,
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

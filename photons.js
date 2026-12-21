import * as T from 'three'
import geometry from './fans.json'
import {fragments} from './flecks.js'
import {blend} from './stage/effects'

// Each hinge carries a planar light field with the same span as its native translucent
// counterpart. The interior is mirrored on adjacent hinges, forming four V pairs.
const vertex=`
  varying vec2 local;
  uniform float span,flank,seed,time;
  void main() {
    float u=uv.y*1.144-.081;
    float x=uv.x*3.12-.81;
    local=vec2(x,u);
    vec3 p=vec3(flank*x,span*u,0.);
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }`
const fragment=`
 varying vec2 local;
 uniform float span,seed,level,time,shock,paper;
 float hash(vec2 p){
   vec3 q=fract(vec3(p.xyx)*vec3(.123,.137,.106));
   q+=dot(q,q.yzx+28.73);return fract((q.x+q.y)*q.z);
 }
 float field(vec2 p){
   vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
   return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
 }
 float gau(float v){return exp(-v*v);}
 float line(vec2 p,vec2 a,vec2 b,float width,float aa){
   vec2 v=b-a;
   float t=clamp(dot(p-a,v)/dot(v,v),0.,1.);
   return gau(length(p-a-t*v)/(aa+width*(1.-.93*t)));
 }
 void main(){
   float x=local.x,u=local.y;
   float t=clamp(u,0.,1.);
   float tail=1.-t;
   float aa=clamp(.49*fwidth(x)+.85*fwidth(u),.002,.055);
   float tt=seed*27.27+time*1.69;
   float sw=sin(3.14159*t);
   float ridge=x+.67*t-.31*sin(t*3.1416+.29);
   vec2 flow=vec2(ridge*5.71+tt*.067,u*6.18-tt);
   float broad=field(flow*.537)-.5;
   float fine=field(flow*2.36)-.5;
   float band=field(flow*vec2(7.31,2.22))-.5;
   float filament=field(vec2(ridge*71.+.36*fine,u*3.6-tt*1.784));
   float ripple=.105*broad+.088*fine+.047*band;
   float a=-.107+.296*t;
   float w=.046*tail+1.569*(1.-exp(-t*9.51))*pow(tail,1.17);
   w+=(.167*shock+.017*sin(tt+7.43*t)+.045*broad)*sw;
   float origin=exp(-abs(min(u,0.))*39.);
   float end=1.-smoothstep(.997-aa*.21,1.001+aa*.21,u);
   float d=x-(a+.455*w)+ripple*tail;
   float spread=abs(d)/(.494*w+.006+aa*.68);
   float fieldMask=1.-smoothstep(.665,1.119,spread);
   float fog=gau(spread*.781)*(.93+.34*fine+.286*broad);
   float nucleus=gau((t-.114)/.115)*gau((d+.21)*2.61)*fieldMask;
   float tint=smoothstep(.077,.312,t+.143*broad+.059*fine-.077*d);
   vec3 indigo=mix(vec3(.535,.247,.889),vec3(.154,.215,.915),smoothstep(.305,.621,t));
   vec3 core=mix(vec3(.176,.771,.955),indigo,tint);
   core=mix(core,vec3(.856,.903,1.),smoothstep(.579,.96,t));
   core=mix(core,vec3(.463,.783,.953),.704*smoothstep(.164,.926,spread));
   vec3 c=core*fieldMask*(.875+.196*broad+.172*fine+.101*band);
   c+=vec3(.065,.097,.141)*fog*(.52+.57*filament);
   c+=vec3(.473,.205,.172)*nucleus;
   c+=vec3(.078,.197,.204)*shock*fog;

   // The inner edge sheds blue mist. Only the outward contour stays razor-thin.
   float fringe=field(vec2(x*8.4,u*48.-tt*.7))-.5;
   float eddy=field(vec2(x*15.9+.51*fine,t*93.+.87*broad-tt*.492))-.5;
   float rim=x-(a+w)+(.151*broad+.132*fine+.098*fringe+.07*eddy)*sw;
   float billow=.165*broad+.093*fine+.066*fringe+.077*eddy;
   float halo=.525*sw*(1.-t*.63)+.018+aa;
   float folds=1.-smoothstep(.38,1.06,rim/halo);
   float vapour=folds*smoothstep(.09,.403,sw)*smoothstep(-.34*sw-.03,-.054*sw,rim)
       *(.617+billow)*(1.-.57*fieldMask);
   float edge=gau((x-a+.023*fine*tail)/(.014+aa+.021*tail));
   float tip=gau((d+.03*tail)/(.012+aa*.64))*smoothstep(.69,1.,t);
   c+=vec3(.398,.584,.657)*vapour;
   c+=vec3(.536,.661,.807)*(.31*edge*smoothstep(.093,.316,t)+.42*tip);

   // Distances are measured in hinge space so the paired secondary rays
   // remain distinct from the main prism on both the short and long fans.
   vec2 p=vec2(x,t*span),start=vec2(.518,.084*span),point=vec2(1.417,.437*span);
   float primary=line(p,start,point,.224,aa);
   float feather=line(p,start,point,.499,aa)*(.839+.326*fine+.214*band);
   float thin=line(p,vec2(.683,.134*span),vec2(1.443,.394*span),.099,aa);
   float glint=(.485*primary+.122*thin)*(.871+.289*fine)*(1.-.76*fieldMask);
   c+=vec3(.098,.187,.221)*feather+vec3(.845,.968,1.)*glint;

   // Narrow spectral filaments split at ridges of the folded field.
   float fork=field(vec2(ridge*4.84+fine*.57+fringe*.23,t*14.1+tt*.26+2.35*broad))-.5;
   float vein=gau(fork/(.013+.127*fwidth(fork)))*fieldMask*sw*smoothstep(-.33,.14,broad);
   float spark=pow(max(.0,filament),5.)*(.238+.72*abs(band));
   c+=vec3(.215,.187,.207)*vein+vec3(.092,.223,.321)*spark*(fog+.653*feather);
   // Follow the existing swept contour. The light travels through it without changing the inked silhouette.
   float lane=d/(.044+.49*w);
   float phase=16.8*t-9.1*time+seed*22.07;
   float crest=pow(max(.0,.5+.5*cos(phase+1.19*lane+.49*fine)),5.);
   float edgeFlow=.51+.49*sin(12.7*t-6.84*time+seed*11.-lane*1.72);
   float thread=field(vec2(lane*9.+.49*fine+sin(phase*.47)*.27,4.36*t-time*3.57));
   float strand=smoothstep(.43,.89,thread)*(.37+.63*edgeFlow);
   float wash=fieldMask*(.215+.785*sw)*(.89+.11*band);
   vec3 glimmer=mix(vec3(.027,.383,.62),vec3(.207,.087,.458),smoothstep(.17,.404,t));
   vec3 energy=glimmer*(.16+1.07*strand+.54*crest)*wash;
   energy+=vec3(.39,.716,1.)*(.098+.828*crest)*strand*wash;
   energy+=vec3(.14,.42,.71)*edge*(.17+.79*edgeFlow)*smoothstep(.02,.32,t);
   energy+=vec3(.055,.056,.32)*gau(spread*.673)*sw*(.48+.64*crest);
   energy+=vec3(.075,.277,.485)*vapour*(.6+edgeFlow);
   energy+=vec3(.167,.256,.387)*glint*(.32+.68*edgeFlow);
   c+=energy*(1.-.65*paper);
   float inflow=smoothstep(-.033,.087,u);
   float power=level*end*origin*inflow*(.955-.014*sw);
   float opacity=min(.948,.684*fieldMask+.25*fog+.38*primary+.386*feather+.57*vapour);
   gl_FragColor=vec4(c*power,min(.991,opacity*power*1.128));
 }`

// A separate tapered core lies in the thickness of the light field.
// From the edge, the two layers remain visible with no camera-facing bend.
function keel(node,uniforms) {
 const mat=new T.ShaderMaterial({...blend,uniforms,side:T.DoubleSide,forceSinglePass:true,
   vertexShader:`
     varying vec2 st;
     varying float edge;
     uniform float span,flank;
     void main(){
       float t=uv.y,z=uv.x*2.-1.;
       st=vec2(z,t);
       vec3 p=vec3(.186*flank,t*span,z*(.18*(1.-t)+.006));
       vec4 view=modelViewMatrix*vec4(p,1.);
       vec3 normal=normalize(normalMatrix*vec3(0.,0.,1.));
       edge=1.-smoothstep(.035,.43,abs(dot(normal,normalize(view.xyz))));
       gl_Position=projectionMatrix*view;
     }`,
   fragmentShader:`
     varying vec2 st;
     varying float edge;
     uniform float time,seed,shock,level,paper;
     void main(){
       float t=st.y,z=abs(st.x);
       float wave=.79+.21*cos(24.*t-10.*time+seed*37.);
       float power=edge*level*smoothstep(.012,.173,t)*(1.-smoothstep(.952,1.,t));
       vec3 tint=mix(vec3(.155,.752,1.),vec3(.381,.247,.978),smoothstep(.16,.63,t));
       tint=mix(tint,vec3(.46,.846,1.),smoothstep(.58,.91,t));
       float band=exp(-z*z*3.54)*(.81+.13*shock)*wave;
       tint=tint*band+vec3(.49,.744,.912)*exp(-z*z*38.)*.5;
       gl_FragColor=vec4(tint*power*(1.-paper*.4),0.);
     }`})
 const mesh=new T.Mesh(new T.PlaneGeometry(1,1,1,4),mat)
 mesh.layers.set(1);mesh.renderOrder=1;mesh.frustumCulled=false
 mesh.name='Luminous spine';node.add(mesh)
 return mesh
}

function stardust(node,time,seed,span,flank) {
 const g=new T.BufferGeometry(),count=23
 let id=seed*399117|0
 const random=()=>((id=Math.imul(id,1664525)+1013904223>>>0)/4294967296)
 g.setAttribute('position',new T.Float32BufferAttribute(Array.from({length:count*3},random),3))
 const m=new T.ShaderMaterial({...blend,uniforms:{time,span:{value:span},flank:{value:flank},level:{value:0},shock:{value:0}},
 vertexShader:`
   varying float strength;
   uniform float time,level,shock,span,flank;
   void main(){
     float u=fract(position.y+time*(.179+.274*position.x));
     float x=.183+(.78*position.x+.396*position.z-.254)*(1.-u);
     vec3 p=vec3(x*flank,span*u,(position.z-.5)*.31*(1.-.76*u));
     vec4 pos=modelViewMatrix*vec4(p,1.);
     gl_Position=projectionMatrix*pos;
     gl_PointSize=clamp((3.6+position.z*8.)*projectionMatrix[1].y*17.5/-pos.z,2.,23.);
     strength=level*1.08*sin(u*3.141593)*smoothstep(.691,.945,position.z)*(.522+shock+.463*sin(u*31.+position.y*13.));
   }`,
 fragmentShader:`
   varying float strength;
   void main(){
     vec2 q=abs(gl_PointCoord*2.-1.);
     float d=length(q);
     float tint=exp(-d*d*12.5)+.75*exp(-d*3.8-min(q.x,q.y)*13.);
     gl_FragColor=vec4(vec3(.894,1.,1.26)*tint*strength,0.);
   }`})
 const mesh=new T.Points(g,m)
 // Draw pinpoints after their translucent sheet, still depth-tested against the frame.
 mesh.layers.set(1);mesh.renderOrder=1;mesh.frustumCulled=false;node.add(mesh)
 return mesh
}

export function radiators(wings,camera,options=null){
 camera.layers.enable(1)
 const time={value:0},paper={value:0}
 const lowLod=!!options?.lowLod
 const sheet=lowLod?new T.PlaneGeometry(3.12,6.,4,8):new T.PlaneGeometry(3.12,6.,13,33)
 for(const w of wings){
   const {node,veil,i,side}=w
   const seed=(i+.58+(side>0?.37:0))/4
   const span=geometry.extent[i],flank=-side*geometry.flank[i]
   const uniforms={time,paper,span:{value:span},seed:{value:seed},level:{value:0},shock:{value:0},flank:{value:flank}}
   const mat=new T.ShaderMaterial({...blend,uniforms,side:T.DoubleSide,forceSinglePass:true,
     blendDst:T.OneMinusSrcAlphaFactor,blendSrcAlpha:T.ConstantAlphaFactor,blendAlpha:.5,blendDstAlpha:T.OneMinusSrcAlphaFactor,
     vertexShader:vertex,fragmentShader:fragment})
   const vol=new T.Mesh(sheet,mat)
   vol.name='Air light';vol.frustumCulled=false;vol.layers.set(1);veil.add(vol)
   w.effects=[vol,keel(veil,uniforms),stardust(veil,time,seed,span,flank),fragments(veil,seed,time,blend)]
   w.tip=new T.Vector3(.189*flank,span,0)
 }
 function sample(clock,intensity,flash,enabled=true){
   time.value=clock
   let visible=0
   for(const w of wings){
     const level=enabled?T.MathUtils.smoothstep(w.veil.scale.x,.001,.957):0
     for(const effect of w.effects){
       effect.visible=level>.001
       effect.material.uniforms.level.value=level
       effect.material.uniforms.shock.value=flash
     }
     visible+=level
   }
   return visible/wings.length
 }
 return {sample,time,paper}
}

const batchSheetVert=`
 attribute float aSpan,aFlank,aSeed,aLevel;
 varying vec2 local;
 varying float vSpan,vSeed,vLevel;
 uniform float time;
 void main() {
   float u=uv.y*1.144-.081;
   float x=uv.x*3.12-.81;
   local=vec2(x,u);
   vSpan=aSpan;
   vSeed=aSeed;
   vLevel=aLevel;
   vec3 p=vec3(aFlank*x,aSpan*u,0.);
   vec4 wp=vec4(p,1.);
   #ifdef USE_INSTANCING
     wp=instanceMatrix*wp;
   #endif
   gl_Position=projectionMatrix*modelViewMatrix*wp;
 }`
const batchSheetFrag=`
 varying float vSpan,vSeed,vLevel;
 #define span vSpan
 #define seed vSeed
 #define level vLevel
`+fragment.replace(/uniform\s+float\s+span,seed,level,time,shock,paper;/,'uniform float time,shock,paper;')

const batchKeelVert=`
 attribute float aSpan,aFlank,aLevel;
 varying vec2 st;
 varying float edge,vLevel;
 void main(){
   float t=uv.y,z=uv.x*2.-1.;
   st=vec2(z,t);
   vLevel=aLevel;
   vec3 p=vec3(.186*aFlank,t*aSpan,z*(.18*(1.-t)+.006));
   vec4 lp=vec4(p,1.);
   vec3 nObj=vec3(0.,0.,1.);
   #ifdef USE_INSTANCING
     lp=instanceMatrix*lp;
     nObj=mat3(instanceMatrix)*nObj;
   #endif
   vec4 view=modelViewMatrix*lp;
   vec3 normal=normalize(normalMatrix*nObj);
   edge=1.-smoothstep(.035,.43,abs(dot(normal,normalize(view.xyz))));
   gl_Position=projectionMatrix*view;
 }`
const batchKeelFrag=`
 varying vec2 st;
 varying float edge,vLevel;
 uniform float time,shock,paper;
 void main(){
   float t=st.y,z=abs(st.x);
   float wave=.79+.21*cos(24.*t-10.*time);
   float power=edge*vLevel*smoothstep(.012,.173,t)*(1.-smoothstep(.952,1.,t));
   vec3 tint=mix(vec3(.155,.752,1.),vec3(.381,.247,.978),smoothstep(.16,.63,t));
   tint=mix(tint,vec3(.46,.846,1.),smoothstep(.58,.91,t));
   float band=exp(-z*z*3.54)*(.81+.13*shock)*wave;
   tint=tint*band+vec3(.49,.744,.912)*exp(-z*z*38.)*.5;
   gl_FragColor=vec4(tint*power*(1.-paper*.4),0.);
 }`

// Batched radiator slot for Arena Wings of Light: merges all 8 wings into
// 2 InstancedMeshes (Air light + Luminous spine) plus optional merged stardust
// & fragments, reducing 32 draw calls/pilot to 2–4 draw calls with identical
// Studio shader output and real Blender Veil0..3.L/R bone matrices.
export function radiatorBatch(wings,camera,{lowLod=false,includeParticles=true}={}){
 camera.layers.enable(1)
 const count=wings.length
 const time={value:0},paper={value:0},shock={value:0}
 const wingMats=Array.from({length:count},()=>new T.Matrix4())
 const spans=new Float32Array(count),flanks=new Float32Array(count)
 const seeds=new Float32Array(count),levels=new Float32Array(count)
 const packedLevels=new Float32Array(count),slotWings=new Int8Array(count).fill(-1)
 for(let k=0;k<count;k++){
   const w=wings[k]
   seeds[k]=(w.i+.58+(w.side>0?.37:0))/4
   spans[k]=geometry.extent[w.i]
   flanks[k]=-w.side*geometry.flank[w.i]
 }
 const levelAttr=new T.InstancedBufferAttribute(packedLevels,1)
 levelAttr.setUsage(T.DynamicDrawUsage)
 const sheetGeo=lowLod?new T.PlaneGeometry(3.12,6.,4,8):new T.PlaneGeometry(3.12,6.,13,33)
 sheetGeo.setAttribute('aSpan',new T.InstancedBufferAttribute(spans,1))
 sheetGeo.setAttribute('aFlank',new T.InstancedBufferAttribute(flanks,1))
 sheetGeo.setAttribute('aSeed',new T.InstancedBufferAttribute(seeds,1))
 sheetGeo.setAttribute('aLevel',levelAttr)
 const sheetMat=new T.ShaderMaterial({...blend,
   uniforms:{time,paper,shock},side:T.DoubleSide,forceSinglePass:true,
   blendDst:T.OneMinusSrcAlphaFactor,blendSrcAlpha:T.ConstantAlphaFactor,blendAlpha:.5,blendDstAlpha:T.OneMinusSrcAlphaFactor,
   vertexShader:batchSheetVert,fragmentShader:batchSheetFrag})
 const sheetMesh=new T.InstancedMesh(sheetGeo,sheetMat,count)
 sheetMesh.name='Air light';sheetMesh.frustumCulled=false;sheetMesh.layers.set(1);sheetMesh.visible=false
 sheetMesh.instanceMatrix.setUsage(T.DynamicDrawUsage)

 const keelGeo=new T.PlaneGeometry(1,1,1,4)
 keelGeo.setAttribute('aSpan',new T.InstancedBufferAttribute(spans,1))
 keelGeo.setAttribute('aFlank',new T.InstancedBufferAttribute(flanks,1))
 keelGeo.setAttribute('aLevel',levelAttr)
 const keelMat=new T.ShaderMaterial({...blend,
   uniforms:{time,paper,shock},side:T.DoubleSide,forceSinglePass:true,
   vertexShader:batchKeelVert,fragmentShader:batchKeelFrag})
 const keelMesh=new T.InstancedMesh(keelGeo,keelMat,count)
 keelMesh.name='Luminous spine';keelMesh.layers.set(1);keelMesh.renderOrder=1;keelMesh.frustumCulled=false;keelMesh.visible=false
 keelMesh.instanceMatrix.setUsage(T.DynamicDrawUsage)

 const meshes=[sheetMesh,keelMesh]
 let dustMesh=null,fragMesh=null
 if(includeParticles){
   const dCount=23,dTotal=count*dCount
   const dPos=new Float32Array(dTotal*3),dSpan=new Float32Array(dTotal),dFlank=new Float32Array(dTotal),dIdx=new Float32Array(dTotal)
   let dp=0,di=0
   for(let k=0;k<count;k++){
     let id=seeds[k]*399117|0
     const random=()=>((id=Math.imul(id,1664525)+1013904223>>>0)/4294967296)
     for(let j=0;j<dCount;j++){
       dPos[dp++]=random();dPos[dp++]=random();dPos[dp++]=random()
       dSpan[di]=spans[k];dFlank[di]=flanks[k];dIdx[di]=k;di++
     }
   }
   const dGeo=new T.BufferGeometry()
   dGeo.setAttribute('position',new T.BufferAttribute(dPos,3))
   dGeo.setAttribute('aSpan',new T.BufferAttribute(dSpan,1))
   dGeo.setAttribute('aFlank',new T.BufferAttribute(dFlank,1))
   dGeo.setAttribute('aWingIdx',new T.BufferAttribute(dIdx,1))
   const dMat=new T.ShaderMaterial({...blend,
     uniforms:{time,shock,uWingMats:{value:wingMats},uLevels:{value:levels}},
     vertexShader:`
       attribute float aSpan,aFlank,aWingIdx;
       varying float strength;
       uniform float time,shock;
       uniform mat4 uWingMats[${count}];
       uniform float uLevels[${count}];
       void main(){
         int wi=int(aWingIdx+.5);
         float lvl=uLevels[wi];
         float u=fract(position.y+time*(.179+.274*position.x));
         float x=.183+(.78*position.x+.396*position.z-.254)*(1.-u);
         vec3 p=vec3(x*aFlank,aSpan*u,(position.z-.5)*.31*(1.-.76*u));
         vec4 pos=modelViewMatrix*uWingMats[wi]*vec4(p,1.);
         gl_Position=lvl>.001?projectionMatrix*pos:vec4(2.,2.,2.,1.);
         gl_PointSize=clamp((3.6+position.z*8.)*projectionMatrix[1].y*17.5/-pos.z,2.,23.);
         strength=lvl*1.08*sin(u*3.141593)*smoothstep(.691,.945,position.z)*(.522+shock+.463*sin(u*31.+position.y*13.));
       }`,
     fragmentShader:`
       varying float strength;
       void main(){
         vec2 q=abs(gl_PointCoord*2.-1.);
         float d=length(q);
         float tint=exp(-d*d*12.5)+.75*exp(-d*3.8-min(q.x,q.y)*13.);
         gl_FragColor=vec4(vec3(.894,1.,1.26)*tint*strength,0.);
       }`})
   dustMesh=new T.Points(dGeo,dMat)
   dustMesh.name='Stardust';dustMesh.layers.set(1);dustMesh.renderOrder=1;dustMesh.frustumCulled=false;dustMesh.visible=false
   meshes.push(dustMesh)

   const fPer=38,fPts=[],fRand=[],fIdx=[]
   const quad=[[ -1,0],[0,1],[1,.23],[-1,0],[1,.23],[0,-1]]
   for(let k=0;k<count;k++){
     let n=seeds[k]*91347|0
     const rnd=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)
     for(let j=0;j<fPer;j++){
       const p0=rnd(),p1=rnd(),p2=rnd(),p3=rnd()
       for(const [u,v] of quad){
         fPts.push(u,v,0);fRand.push(p0,p1,p2,p3);fIdx.push(k)
       }
     }
   }
   const fGeo=new T.BufferGeometry()
   fGeo.setAttribute('position',new T.Float32BufferAttribute(fPts,3))
   fGeo.setAttribute('rand',new T.Float32BufferAttribute(fRand,4))
   fGeo.setAttribute('aWingIdx',new T.Float32BufferAttribute(fIdx,1))
   const fMat=new T.ShaderMaterial({...blend,
     uniforms:{time,shock,uWingMats:{value:wingMats},uLevels:{value:levels}},
     vertexShader:`
       attribute vec4 rand;
       attribute float aWingIdx;
       varying vec3 c;
       uniform float time,shock;
       uniform mat4 uWingMats[${count}];
       uniform float uLevels[${count}];
       void main(){
         int wi=int(aWingIdx+.5);
         float lvl=uLevels[wi];
         float phase=fract(rand.y+time*(.32+.446*rand.w));
         float a=rand.x*6.283+.73*phase;
         float travel=1.-exp(-1.7*phase);
         float size=(.007+.021*rand.z*rand.z)*(.77+shock*.84);
         float lateral=.11+travel*(.57+rand.w*.79);
         vec3 vel=vec3(cos(a)*lateral,(1.82+4.37*rand.y)*travel+.015,sin(a)*(.035+.157*travel));
         mat4 wm=modelViewMatrix*uWingMats[wi];
         vec4 p=wm*vec4(vel,1.);
         vec2 d=(wm*vec4(vel.x,vel.y,vel.z,0.)).xy;
         d=normalize(d+vec2(.001));
         vec2 r=vec2(-d.y,d.x);
         p.xy+=size*(d*position.y*(1.37+rand.z*2.66+5.75*shock)+r*position.x*(.42+.46*cos(phase*19.)));
         gl_Position=lvl>.001?projectionMatrix*p:vec4(2.,2.,2.,1.);
         float shine=sin(phase*3.141593)*smoothstep(.011,.19,phase)*(.198+.82*rand.w);
         c=mix(vec3(.01,.489,1.),vec3(.514,1.,1.),rand.x)*shine*(.58+shock)*lvl;
       }`,
     fragmentShader:`
       varying vec3 c;
       void main(){gl_FragColor=vec4(c,0.);}`})
   fragMesh=new T.Mesh(fGeo,fMat)
   fragMesh.name='Fragments';fragMesh.layers.set(1);fragMesh.frustumCulled=false;fragMesh.visible=false
   meshes.push(fragMesh)
 }
 function sample(clock,nodes,flash,enabled=true,quiet=false){
   time.value=clock
   shock.value=flash
   let active=0,sum=0,attrsDirty=false
   for(let k=0;k<count;k++){
     const node=enabled?nodes?.[wings[k].name]:null
     const lvl=node?T.MathUtils.smoothstep(node.scale.x,.001,.957):0
     levels[k]=lvl
     if(lvl>.001){
       wingMats[k].copy(node.matrixWorld)
       sheetMesh.setMatrixAt(active,node.matrixWorld)
       keelMesh.setMatrixAt(active,node.matrixWorld)
       if(slotWings[active]!==k){
         slotWings[active]=k
         sheetGeo.attributes.aSpan.setX(active,spans[k])
         sheetGeo.attributes.aFlank.setX(active,flanks[k])
         sheetGeo.attributes.aSeed.setX(active,seeds[k])
         keelGeo.attributes.aSpan.setX(active,spans[k])
         keelGeo.attributes.aFlank.setX(active,flanks[k])
         attrsDirty=true
       }
       packedLevels[active]=lvl
       active++
       sum+=lvl
     }
   }
   sheetMesh.count=active
   keelMesh.count=active
   const vis=active>0
   sheetMesh.visible=vis
   keelMesh.visible=vis
   if(vis){
     sheetMesh.instanceMatrix.needsUpdate=true
     keelMesh.instanceMatrix.needsUpdate=true
     if(attrsDirty){
       sheetGeo.attributes.aSpan.needsUpdate=true
       sheetGeo.attributes.aFlank.needsUpdate=true
       sheetGeo.attributes.aSeed.needsUpdate=true
       keelGeo.attributes.aSpan.needsUpdate=true
       keelGeo.attributes.aFlank.needsUpdate=true
     }
     levelAttr.needsUpdate=true
   }else{
     slotWings.fill(-1)
   }
   if(dustMesh)dustMesh.visible=vis&&!quiet
   if(fragMesh)fragMesh.visible=vis&&!quiet
   return sum/count
 }
 function clear(){
   levels.fill(0)
   packedLevels.fill(0)
   slotWings.fill(-1)
   sheetMesh.count=keelMesh.count=0
   sheetMesh.visible=keelMesh.visible=false
   if(dustMesh)dustMesh.visible=false
   if(fragMesh)fragMesh.visible=false
 }
 return {meshes,sample,clear,time,paper,shock}
}

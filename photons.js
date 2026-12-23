import * as T from 'three'
import geometry from './fans.json'
import {fragments} from './flecks.js'
import {blend} from './stage/effects'
import {isActiveWebGPU,requireTslRuntime} from './arena/renderer-backend.mjs'
import {bindUniformProxy,createNodeMaterial} from './arena/tsl-helpers.mjs'
import {uploadRange} from './arena/zero-copy.mjs'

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

function buildRadiatorSheetFragment(TSL,{vLoc,vSpan,vSeed,vLevel,uTime,uPaper,uShock,applyExp,applySight}){
 const {
  Fn,float,vec2,vec3,mix,clamp,smoothstep,abs,floor,fract,min,max,pow,exp,sin,cos,dot,length,fwidth
 }=TSL
 const hash2=(p)=>{
  const q0=fract(vec3(p.x,p.y,p.x).mul(vec3(0.123,0.137,0.106)))
  const q=q0.add(dot(q0,vec3(q0.y,q0.z,q0.x).add(28.73)))
  return fract(q.x.add(q.y).mul(q.z))
 }
 const field=(p)=>{
  const i=floor(p),f=fract(p)
  const sm=f.mul(f).mul(vec2(3,3).sub(f.mul(2)))
  return mix(mix(hash2(i),hash2(i.add(vec2(1,0))),sm.x),mix(hash2(i.add(vec2(0,1))),hash2(i.add(vec2(1,1))),sm.x),sm.y)
 }
 const gau=(v)=>exp(v.mul(v).negate())
 const line=(p,a0,b0,width,aa)=>{
  const v=b0.sub(a0)
  const lt=clamp(dot(p.sub(a0),v).div(max(dot(v,v),1e-8)),0,1)
  return gau(length(p.sub(a0).sub(v.mul(lt))).div(aa.add(float(width).mul(float(1).sub(lt.mul(0.93))))))
 }
 return Fn(()=>{
  const x=vLoc.x,u=vLoc.y,span=vSpan,seed=vSeed,level=vLevel
  const t=clamp(u,0,1)
  const tail=float(1).sub(t)
  const aa=clamp(fwidth(x).mul(0.49).add(fwidth(u).mul(0.85)),0.002,0.055)
  const tt=seed.mul(27.27).add(uTime.mul(1.69))
  const sw=sin(t.mul(3.14159))
  const ridge=x.add(t.mul(0.67)).sub(sin(t.mul(3.1416).add(0.29)).mul(0.31))
  const flow=vec2(ridge.mul(5.71).add(tt.mul(0.067)),u.mul(6.18).sub(tt))
  const broad=field(flow.mul(0.537)).sub(0.5)
  const fine=field(flow.mul(2.36)).sub(0.5)
  const band=field(flow.mul(vec2(7.31,2.22))).sub(0.5)
  const filament=field(vec2(ridge.mul(71).add(fine.mul(0.36)),u.mul(3.6).sub(tt.mul(1.784))))
  const ripple=broad.mul(0.105).add(fine.mul(0.088)).add(band.mul(0.047))
  const a=float(-0.107).add(t.mul(0.296))
  let w=tail.mul(0.046).add(float(1.569).mul(float(1).sub(exp(t.mul(-9.51)))).mul(pow(max(tail,0),1.17)))
  w=w.add(uShock.mul(0.167).add(sin(tt.add(t.mul(7.43))).mul(0.017)).add(broad.mul(0.045)).mul(sw))
  const origin=exp(abs(min(u,0)).mul(-39))
  const end=float(1).sub(smoothstep(float(0.997).sub(aa.mul(0.21)),float(1.001).add(aa.mul(0.21)),u))
  const d=x.sub(a.add(w.mul(0.455))).add(ripple.mul(tail))
  const spread=abs(d).div(w.mul(0.494).add(0.006).add(aa.mul(0.68)))
  const fieldMask=float(1).sub(smoothstep(0.665,1.119,spread))
  const fog=gau(spread.mul(0.781)).mul(float(0.93).add(fine.mul(0.34)).add(broad.mul(0.286)))
  const nucleus=gau(t.sub(0.114).div(0.115)).mul(gau(d.add(0.21).mul(2.61))).mul(fieldMask)
  const tint=smoothstep(0.077,0.312,t.add(broad.mul(0.143)).add(fine.mul(0.059)).sub(d.mul(0.077)))
  const indigo=mix(vec3(0.535,0.247,0.889),vec3(0.154,0.215,0.915),smoothstep(0.305,0.621,t))
  let core=mix(vec3(0.176,0.771,0.955),indigo,tint)
  core=mix(core,vec3(0.856,0.903,1),smoothstep(0.579,0.96,t))
  core=mix(core,vec3(0.463,0.783,0.953),smoothstep(0.164,0.926,spread).mul(0.704))
  let c=core.mul(fieldMask).mul(float(0.875).add(broad.mul(0.196)).add(fine.mul(0.172)).add(band.mul(0.101)))
  c=c.add(vec3(0.065,0.097,0.141).mul(fog).mul(float(0.52).add(filament.mul(0.57))))
  c=c.add(vec3(0.473,0.205,0.172).mul(nucleus))
  c=c.add(vec3(0.078,0.197,0.204).mul(uShock).mul(fog))

  // Inner edge mist & razor-thin outer contour.
  const fringe=field(vec2(x.mul(8.4),u.mul(48).sub(tt.mul(0.7)))).sub(0.5)
  const eddy=field(vec2(x.mul(15.9).add(fine.mul(0.51)),t.mul(93).add(broad.mul(0.87)).sub(tt.mul(0.492)))).sub(0.5)
  const rim=x.sub(a.add(w)).add(broad.mul(0.151).add(fine.mul(0.132)).add(fringe.mul(0.098)).add(eddy.mul(0.07)).mul(sw))
  const billow=broad.mul(0.165).add(fine.mul(0.093)).add(fringe.mul(0.066)).add(eddy.mul(0.077))
  const halo=sw.mul(0.525).mul(float(1).sub(t.mul(0.63))).add(0.018).add(aa)
  const folds=float(1).sub(smoothstep(0.38,1.06,rim.div(halo)))
  const vapour=folds.mul(smoothstep(0.09,0.403,sw)).mul(smoothstep(sw.mul(-0.34).sub(0.03),sw.mul(-0.054),rim)).mul(float(0.617).add(billow)).mul(float(1).sub(fieldMask.mul(0.57)))
  const edge=gau(x.sub(a).add(fine.mul(tail).mul(0.023)).div(float(0.014).add(aa).add(tail.mul(0.021))))
  const tip=gau(d.add(tail.mul(0.03)).div(float(0.012).add(aa.mul(0.64)))).mul(smoothstep(0.69,1,t))
  c=c.add(vec3(0.398,0.584,0.657).mul(vapour))
  c=c.add(vec3(0.536,0.661,0.807).mul(edge.mul(0.31).mul(smoothstep(0.093,0.316,t)).add(tip.mul(0.42))))

  // Paired secondary rays measured in hinge space.
  const p=vec2(x,t.mul(span))
  const start=vec2(0.518,span.mul(0.084))
  const point=vec2(1.417,span.mul(0.437))
  const primary=line(p,start,point,0.224,aa)
  const feather=line(p,start,point,0.499,aa).mul(float(0.839).add(fine.mul(0.326)).add(band.mul(0.214)))
  const thin=line(p,vec2(0.683,span.mul(0.134)),vec2(1.443,span.mul(0.394)),0.099,aa)
  const glint=primary.mul(0.485).add(thin.mul(0.122)).mul(float(0.871).add(fine.mul(0.289))).mul(float(1).sub(fieldMask.mul(0.76)))
  c=c.add(vec3(0.098,0.187,0.221).mul(feather)).add(vec3(0.845,0.968,1).mul(glint))

  // Narrow spectral filaments split at ridges of the folded field.
  const fork=field(vec2(ridge.mul(4.84).add(fine.mul(0.57)).add(fringe.mul(0.23)),t.mul(14.1).add(tt.mul(0.26)).add(broad.mul(2.35)))).sub(0.5)
  const vein=gau(fork.div(float(0.013).add(fwidth(fork).mul(0.127)))).mul(fieldMask).mul(sw).mul(smoothstep(-0.33,0.14,broad))
  const spark=pow(max(0,filament),5).mul(float(0.238).add(abs(band).mul(0.72)))
  c=c.add(vec3(0.215,0.187,0.207).mul(vein)).add(vec3(0.092,0.223,0.321).mul(spark).mul(fog.add(feather.mul(0.653))))

  // Travelling plasma strands along the swept contour.
  const lane=d.div(float(0.044).add(w.mul(0.49)))
  const phase=t.mul(16.8).sub(uTime.mul(9.1)).add(seed.mul(22.07))
  const crest=pow(max(0,float(0.5).add(cos(phase.add(lane.mul(1.19)).add(fine.mul(0.49))).mul(0.5))),5)
  const edgeFlow=float(0.51).add(sin(t.mul(12.7).sub(uTime.mul(6.84)).add(seed.mul(11)).sub(lane.mul(1.72))).mul(0.49))
  const thread=field(vec2(lane.mul(9).add(fine.mul(0.49)).add(sin(phase.mul(0.47)).mul(0.27)),t.mul(4.36).sub(uTime.mul(3.57))))
  const strand=smoothstep(0.43,0.89,thread).mul(float(0.37).add(edgeFlow.mul(0.63)))
  const wash=fieldMask.mul(float(0.215).add(sw.mul(0.785))).mul(float(0.89).add(band.mul(0.11)))
  const glimmer=mix(vec3(0.027,0.383,0.62),vec3(0.207,0.087,0.458),smoothstep(0.17,0.404,t))
  let energy=glimmer.mul(float(0.16).add(strand.mul(1.07)).add(crest.mul(0.54))).mul(wash)
  energy=energy.add(vec3(0.39,0.716,1).mul(float(0.098).add(crest.mul(0.828))).mul(strand).mul(wash))
  energy=energy.add(vec3(0.14,0.42,0.71).mul(edge).mul(float(0.17).add(edgeFlow.mul(0.79))).mul(smoothstep(0.02,0.32,t)))
  energy=energy.add(vec3(0.055,0.056,0.32).mul(gau(spread.mul(0.673))).mul(sw).mul(float(0.48).add(crest.mul(0.64))))
  energy=energy.add(vec3(0.075,0.277,0.485).mul(vapour).mul(float(0.6).add(edgeFlow)))
  energy=energy.add(vec3(0.167,0.256,0.387).mul(glint).mul(float(0.32).add(edgeFlow.mul(0.68))))
  c=c.add(energy.mul(float(1).sub(uPaper.mul(0.65))))

  const inflow=smoothstep(-0.033,0.087,u)
  const power=level.mul(end).mul(origin).mul(inflow).mul(float(0.955).sub(sw.mul(0.014)))
  const opacity=min(0.948,fieldMask.mul(0.684).add(fog.mul(0.25)).add(primary.mul(0.38)).add(feather.mul(0.386)).add(vapour.mul(0.57)))
  const out=applyExp(c.mul(power),min(0.991,opacity.mul(power).mul(1.128)))
  return applySight?applySight(out):out
 })()
}

function makeRadiatorExp(TSL,uRadiance){
 const {vec3,vec4,max,clamp,smoothstep,float}=TSL
 return (rgb,alpha)=>{
  const c=max(vec3(0,0,0),rgb)
  const peak=max(c.r,max(c.g,c.b))
  const dye=c.div(max(0.0001,peak))
  const hb=dye.mul(float(0.13).add(dye.mul(0.87)))
  const jade=clamp(dye.g.sub(max(dye.b,dye.r)).mul(1.46),0,1)
  // Preserve Studio Wings.html electric cyan -> cobalt-indigo hue against ACES magenta-white shift.
  const azure=clamp(dye.b.sub(max(dye.r,dye.g)).mul(1.25),0,1)
  const hue=vec3(
   hb.r.mul(float(1).sub(jade.mul(0.19)).sub(azure.mul(0.26))),
   hb.g.add(azure.mul(0.14)),
   hb.b.add(jade.mul(0.238))
  )
  const lit=peak.mul(float(0.46).add(smoothstep(0,0.87,peak).mul(0.54))).div(float(1).add(peak.mul(0.166)))
  return vec4(hue.mul(lit).mul(uRadiance),clamp(alpha,0,1))
 }
}

function bindConstAlphaColor(mat,WebGPU,initialAlpha=0.5){
 const a=Number.isFinite(initialAlpha)?initialAlpha:1
 mat.blendColor=new WebGPU.Color(a,a,a)
 let alphaVal=a
 Object.defineProperty(mat,'blendAlpha',{
  configurable:true,enumerable:true,
  get(){return mat.blendColor?mat.blendColor.r:alphaVal},
  set(next){
   const v=Number.isFinite(next)?next:1
   alphaVal=v
   if(mat.blendColor?.setRGB)mat.blendColor.setRGB(v,v,v)
   else mat.blendColor=new WebGPU.Color(v,v,v)
  }
 })
 return mat
}

function mirrorRadiatorScalar(uniform,src,init){
 const n=uniform(src?.value??init)
 if(src&&typeof src==='object'&&'value' in src){
  const d=Object.getOwnPropertyDescriptor(src,'value')
  if(!d||d.configurable){
   let v=src.value
   Object.defineProperty(src,'value',{configurable:true,enumerable:true,get(){return n.value},set(x){v=x;n.value=x}})
   n.value=v
  }
 }
 return n
}

export function radiators(wings,camera,options=null){
 camera.layers.enable(1)
 const time={value:0},paper={value:0}
 const lowLod=!!options?.lowLod
 const useTSL=isActiveWebGPU()
 const sheet=lowLod?new T.PlaneGeometry(3.12,6.,4,8):new T.PlaneGeometry(3.12,6.,13,33)
 const sharedU=useTSL?(()=>{
  const {TSL}=requireTslRuntime()
  return {
   uTime:mirrorRadiatorScalar(TSL.uniform,time,0),
   uPaper:mirrorRadiatorScalar(TSL.uniform,paper,0)
  }
 })():null
 for(const w of wings){
   const {node,veil,i,side}=w
   const seed=(i+.58+(side>0?.37:0))/4
   const span=geometry.extent[i],flank=-side*geometry.flank[i]
   const uniforms={time,paper,span:{value:span},seed:{value:seed},level:{value:0},shock:{value:0},flank:{value:flank}}
   if(useTSL){
     const {WebGPU,TSL}=requireTslRuntime()
     const {
      Fn,float,vec2,vec3,vec4,attribute,varying,uniform,uv,mix,smoothstep,abs,min,exp,sin,cos,dot,normalize,length,
      modelViewMatrix,modelNormalMatrix,cameraProjectionMatrix,positionLocal
     }=TSL
     const {uTime,uPaper}=sharedU
     const uLevel=uniform(0),uShock=uniform(0),uSpan=uniform(span),uFlank=uniform(flank),uSeed=uniform(seed),uRad=uniform(1)
     const applyExp=makeRadiatorExp(TSL,uRad)
     const syncU=(m,extra={})=>{
       m.vertexShader=''
       m.fragmentShader=''
       const u={time:uTime,paper:uPaper,span:uSpan,seed:uSeed,level:uLevel,shock:uShock,flank:uFlank,radiance:uRad,...extra}
       bindUniformProxy(m,u)
       return u
     }
     const sheetMat=createNodeMaterial('base',{
       ...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false,
       blendDst:WebGPU.OneMinusSrcAlphaFactor,blendSrcAlpha:WebGPU.OneFactor,
       blendDstAlpha:WebGPU.OneMinusSrcAlphaFactor
     })
     bindConstAlphaColor(sheetMat,WebGPU,0.5)
     const vLoc=varying(vec2(0,0),'vSingleLoc_'+i+'_'+(side>0?'L':'R'))
     sheetMat.vertexNode=Fn(()=>{
       const u=uv().y.mul(1.144).sub(0.081),x=uv().x.mul(3.12).sub(0.81)
       vLoc.assign(vec2(x,u))
       return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(uFlank.mul(x),uSpan.mul(u),0,1)))
     })()
     sheetMat.fragmentNode=buildRadiatorSheetFragment(TSL,{
       vLoc,vSpan:uSpan,vSeed:uSeed,vLevel:uLevel,uTime,uPaper,uShock,applyExp,applySight:null
     })
     syncU(sheetMat)
     const vol=new T.Mesh(sheet,sheetMat)
     vol.name='Air light';vol.frustumCulled=false;vol.layers.set(1);veil.add(vol)

     const keelMat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
     const vKSt=varying(vec2(0,0),'vSKeelSt_'+i+'_'+(side>0?'L':'R'))
     const vKEdge=varying(float(0),'vSKeelEdge_'+i+'_'+(side>0?'L':'R'))
     keelMat.vertexNode=Fn(()=>{
       const t=uv().y,z=uv().x.mul(2).sub(1)
       vKSt.assign(vec2(z,t))
       const p=vec3(uFlank.mul(0.186),t.mul(uSpan),z.mul(float(0.18).mul(float(1).sub(t)).add(0.006)))
       const view=modelViewMatrix.mul(vec4(p,1))
       const n=normalize(modelNormalMatrix.mul(vec3(0,0,1)))
       vKEdge.assign(float(1).sub(smoothstep(0.035,0.43,abs(dot(n,normalize(view.xyz))))))
       return cameraProjectionMatrix.mul(view)
     })()
     keelMat.fragmentNode=Fn(()=>{
       const t=vKSt.y,z=abs(vKSt.x)
       const wave=float(0.79).add(cos(t.mul(24).sub(uTime.mul(10)).add(uSeed.mul(37))).mul(0.21))
       const pwr=vKEdge.mul(uLevel).mul(smoothstep(0.012,0.173,t)).mul(float(1).sub(smoothstep(0.952,1,t)))
       let tint=mix(vec3(0.155,0.752,1),vec3(0.381,0.247,0.978),smoothstep(0.16,0.63,t))
       tint=mix(tint,vec3(0.46,0.846,1),smoothstep(0.58,0.91,t))
       const band=exp(z.mul(z).mul(-3.54)).mul(float(0.81).add(uShock.mul(0.13))).mul(wave)
       const rgb=tint.mul(band).add(vec3(0.49,0.744,0.912).mul(exp(z.mul(z).mul(-38)).mul(0.5))).mul(pwr).mul(float(1).sub(uPaper.mul(0.4)))
       return applyExp(rgb,0)
     })()
     syncU(keelMat)
     const kMesh=new T.Mesh(new T.PlaneGeometry(1,1,1,4),keelMat)
     kMesh.layers.set(1);kMesh.renderOrder=1;kMesh.frustumCulled=false;kMesh.name='Luminous spine';veil.add(kMesh)

     const dCnt=23
     const dGeo=new T.InstancedBufferGeometry()
     const dQuad=new T.PlaneGeometry(1,1)
     dGeo.setAttribute('position',dQuad.getAttribute('position'))
     dGeo.setAttribute('uv',dQuad.getAttribute('uv'))
     dGeo.setIndex(dQuad.getIndex())
     let id=seed*399117|0
     const randD=()=>((id=Math.imul(id,1664525)+1013904223>>>0)/4294967296)
     dGeo.setAttribute('aSeedPos',new T.InstancedBufferAttribute(new Float32Array(Array.from({length:dCnt*3},randD)),3))
     dGeo.instanceCount=dCnt
     const aSP=attribute('aSeedPos','vec3')
     const vDS=varying(float(0),'vSDustS_'+i+'_'+(side>0?'L':'R'))
     const dustMat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
     dustMat.vertexNode=Fn(()=>{
       const u=TSL.fract(aSP.y.add(uTime.mul(float(0.179).add(aSP.x.mul(0.274)))))
       const x=float(0.183).add(aSP.x.mul(0.78).add(aSP.z.mul(0.396)).sub(0.254).mul(float(1).sub(u)))
       const p=vec3(x.mul(uFlank),uSpan.mul(u),aSP.z.sub(0.5).mul(0.31).mul(float(1).sub(u.mul(0.76))))
       const viewPos=modelViewMatrix.mul(vec4(p,1)).toVar()
       const sz=float(0.032).add(aSP.z.mul(0.058)).mul(float(0.8).add(uShock.mul(0.6)))
       viewPos.xy.addAssign(positionLocal.xy.mul(sz))
       vDS.assign(uLevel.mul(1.08).mul(sin(u.mul(3.141593))).mul(smoothstep(0.691,0.945,aSP.z)).mul(float(0.522).add(uShock).add(sin(u.mul(31).add(aSP.y.mul(13))).mul(0.463))))
       return cameraProjectionMatrix.mul(viewPos)
     })()
     dustMat.fragmentNode=Fn(()=>{
       const q=abs(uv().mul(2).sub(1)),d=length(q)
       return applyExp(vec3(0.894,1,1.26).mul(exp(d.mul(d).mul(-12.5)).add(exp(d.mul(-3.8).sub(min(q.x,q.y).mul(13))).mul(0.75))).mul(vDS),0)
     })()
     syncU(dustMat)
     const dMesh=new T.Mesh(dGeo,dustMat)
     dMesh.name='Stardust';dMesh.layers.set(1);dMesh.renderOrder=1;dMesh.frustumCulled=false;veil.add(dMesh)

     const fGeo=new T.BufferGeometry(),fPts=[],fRand=[]
     let fn=seed*91347|0
     const randF=()=>((fn=Math.imul(fn,1664525)+1013904223>>>0)/4294967296)
     for(let j=0;j<38;j++){
       const pr=[randF(),randF(),randF(),randF()]
       for(const [u0,v0] of [[-1,0],[0,1],[1,.23],[-1,0],[1,.23],[0,-1]]){fPts.push(u0,v0,0);fRand.push(...pr)}
     }
     fGeo.setAttribute('position',new T.Float32BufferAttribute(fPts,3))
     fGeo.setAttribute('rand',new T.Float32BufferAttribute(fRand,4))
     const aFr=attribute('rand','vec4'),vFC=varying(vec3(0,0,0),'vSFragC_'+i+'_'+(side>0?'L':'R'))
     const fragMat=createNodeMaterial('base',{...blend,toneMapped:false})
     fragMat.vertexNode=Fn(()=>{
       const ph=TSL.fract(aFr.y.add(uTime.mul(float(0.32).add(aFr.w.mul(0.446)))))
       const a=aFr.x.mul(6.283).add(ph.mul(0.73)),tr=float(1).sub(exp(ph.mul(-1.7)))
       const sz=float(0.007).add(aFr.z.mul(aFr.z).mul(0.021)).mul(float(0.77).add(uShock.mul(0.84)))
       const lat=float(0.11).add(tr.mul(float(0.57).add(aFr.w.mul(0.79))))
       const vel=vec3(cos(a).mul(lat),float(1.82).add(aFr.y.mul(4.37)).mul(tr).add(0.015),sin(a).mul(float(0.035).add(tr.mul(0.157))))
       const p=modelViewMatrix.mul(vec4(vel,1)).toVar()
       const d=normalize(modelViewMatrix.mul(vec4(vel,0)).xy.add(vec2(0.001,0.001)))
       const r=vec2(d.y.negate(),d.x)
       p.xy.addAssign(d.mul(positionLocal.y.mul(float(1.37).add(aFr.z.mul(2.66)).add(uShock.mul(5.75)))).add(r.mul(positionLocal.x.mul(float(0.42).add(cos(ph.mul(19)).mul(0.46))))).mul(sz))
       const shine=sin(ph.mul(3.141593)).mul(smoothstep(0.011,0.19,ph)).mul(float(0.198).add(aFr.w.mul(0.82)))
       vFC.assign(mix(vec3(0.01,0.489,1),vec3(0.514,1,1),aFr.x).mul(shine).mul(float(0.58).add(uShock)).mul(uLevel))
       return cameraProjectionMatrix.mul(p)
     })()
     fragMat.fragmentNode=Fn(()=>applyExp(vFC,0))()
     syncU(fragMat)
     const fMesh=new T.Mesh(fGeo,fragMat)
     fMesh.name='Fragments';fMesh.layers.set(1);fMesh.frustumCulled=false;veil.add(fMesh)
     w.effects=[vol,kMesh,dMesh,fMesh]
     w.tip=new T.Vector3(.189*flank,span,0)
     void node
     continue
   }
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
function buildRadiatorNodeMaterials(count,timeRef,paperRef,shockRef,wingMats,levels,includeParticles){
 const {WebGPU,TSL}=requireTslRuntime()
 const {
  Fn,float,int,vec2,vec3,vec4,attribute,varying,uniform,uniformArray,uv,
  mix,clamp,smoothstep,abs,fract,min,max,exp,sin,cos,dot,normalize,length,
  modelViewMatrix,modelNormalMatrix,cameraProjectionMatrix,positionLocal,instanceIndex,storage,select
 }=TSL
 const uTime=mirrorRadiatorScalar(uniform,timeRef,0)
 const uPaper=mirrorRadiatorScalar(uniform,paperRef,0)
 const uShock=mirrorRadiatorScalar(uniform,shockRef,0)
 const uRadiance=uniform(1)
 const applyExp=makeRadiatorExp(TSL,uRadiance)
 const attachSight=(m,clipV)=>{
  m.vertexShader=''
  m.fragmentShader=''
  const uFS=uniform(new WebGPU.Vector2(1,0))
  const syncSight=()=>{
   const fs=m.uniforms?.fanSight?.value
   if(fs)uFS.value.set(Number(fs.x)||1,Number(fs.y)||0)
  }
  // WebGPURenderer invokes object.onBeforeRender (NOT material.onBeforeRender).
  const prevHook=m.userData._wgBeforeRender
  m.userData._wgBeforeRender=()=>{prevHook?.();syncSight()}
  return (rgba)=>{
   const ray=clipV.xy.mul(vec2(max(1,uFS.x),1)).div(max(clipV.z,0.0001))
   const centre=float(1).sub(smoothstep(0.085*0.085,0.285*0.285,dot(ray,ray)))
   return rgba.mul(float(1).sub(centre.mul(uFS.y).mul(0.922)))
  }
 }
 const sheetMat=createNodeMaterial('base',{
  ...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false,
  blendDst:WebGPU.OneMinusSrcAlphaFactor,blendSrcAlpha:WebGPU.OneFactor,
  blendDstAlpha:WebGPU.OneMinusSrcAlphaFactor
 })
 bindConstAlphaColor(sheetMat,WebGPU,0.5)
 const aSpan=attribute('aSpan','float'),aFlank=attribute('aFlank','float'),aSeed=attribute('aSeed','float'),aLevel=attribute('aLevel','float')
 const vLoc=varying(vec2(0,0),'vRadLoc'),vMeta=varying(vec3(0,0,0),'vRadMeta'),vSClip=varying(vec3(0,0,1),'vRadClip')
 const applySheetSight=attachSight(sheetMat,vSClip)
 sheetMat.vertexNode=Fn((builder)=>{
  const obj=builder.object
  const u=uv().y.mul(1.144).sub(0.081),x=uv().x.mul(3.12).sub(0.81)
  vLoc.assign(vec2(x,u));vMeta.assign(vec3(aSpan,aSeed,aLevel))
  let lp=vec4(aFlank.mul(x),aSpan.mul(u),0,1)
  if(obj?.isInstancedMesh&&obj.instanceMatrix){
   const st=obj.userData._wgInstStorage||(obj.userData._wgInstStorage=new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array,16))
   const im=storage(st,'mat4',Math.max(obj.instanceMatrix.count,1)).toReadOnly().element(instanceIndex)
   lp=im.mul(lp)
  }
  const clip=cameraProjectionMatrix.mul(modelViewMatrix.mul(lp))
  vSClip.assign(clip.xyw)
  return clip
 })()
 sheetMat.fragmentNode=buildRadiatorSheetFragment(TSL,{
  vLoc,vSpan:vMeta.x,vSeed:vMeta.y,vLevel:vMeta.z,uTime,uPaper,uShock,applyExp,applySight:applySheetSight
 })
 bindUniformProxy(sheetMat,{time:uTime,paper:uPaper,shock:uShock,radiance:uRadiance})

 const keelMat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
 const vSt=varying(vec2(0,0),'vKeelSt'),vEdge=varying(float(0),'vKeelEdge'),vKL=varying(float(0),'vKeelLvl'),vKClip=varying(vec3(0,0,1),'vKeelClip')
 const applyKeelSight=attachSight(keelMat,vKClip)
 keelMat.vertexNode=Fn((builder)=>{
  const obj=builder.object
  const t=uv().y,z=uv().x.mul(2).sub(1)
  vSt.assign(vec2(z,t));vKL.assign(aLevel)
  let lp=vec4(aFlank.mul(0.186),t.mul(aSpan),z.mul(float(0.18).mul(float(1).sub(t)).add(0.006)),1)
  let ln=vec4(0,0,1,0)
  if(obj?.isInstancedMesh&&obj.instanceMatrix){
   const st=obj.userData._wgInstStorage||(obj.userData._wgInstStorage=new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array,16))
   const im=storage(st,'mat4',Math.max(obj.instanceMatrix.count,1)).toReadOnly().element(instanceIndex)
   lp=im.mul(lp)
   ln=im.mul(ln)
  }
  const view=modelViewMatrix.mul(lp)
  const n=normalize(modelNormalMatrix.mul(ln.xyz))
  vEdge.assign(float(1).sub(smoothstep(0.035,0.43,abs(dot(n,normalize(view.xyz))))))
  const clip=cameraProjectionMatrix.mul(view)
  vKClip.assign(clip.xyw)
  return clip
 })()
 keelMat.fragmentNode=Fn(()=>{
  const t=vSt.y,z=abs(vSt.x)
  const wave=float(0.79).add(cos(t.mul(24).sub(uTime.mul(10))).mul(0.21))
  const pwr=vEdge.mul(vKL).mul(smoothstep(0.012,0.173,t)).mul(float(1).sub(smoothstep(0.952,1,t)))
  let tint=mix(vec3(0.155,0.752,1),vec3(0.381,0.247,0.978),smoothstep(0.16,0.63,t))
  tint=mix(tint,vec3(0.46,0.846,1),smoothstep(0.58,0.91,t))
  const rgb=tint.mul(exp(z.mul(z).mul(-3.54)).mul(float(0.81).add(uShock.mul(0.13))).mul(wave)).add(vec3(0.49,0.744,0.912).mul(exp(z.mul(z).mul(-38)).mul(0.5))).mul(pwr).mul(float(1).sub(uPaper.mul(0.4)))
  return applyKeelSight(applyExp(rgb,0))
 })()
 bindUniformProxy(keelMat,{time:uTime,paper:uPaper,shock:uShock,radiance:uRadiance})

 let dustMat=null,fragMat=null,syncLevels=null
 if(includeParticles){
  const uMats=uniformArray(wingMats,'mat4')
  const uLevels=uniformArray(Array.from(levels),'float')
  syncLevels=(src)=>{for(let i=0;i<count;i++)uLevels.array[i]=src[i]}
  dustMat=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
  const aWi=attribute('aWingIdx','float'),aPart=attribute('aSeedPos','vec3')
  const vDS=varying(float(0),'vDustS'),vDClip=varying(vec3(0,0,1),'vDustC')
  const applyDustSight=attachSight(dustMat,vDClip)
  const prevDustHook=dustMat.userData._wgBeforeRender
  dustMat.userData._wgBeforeRender=()=>{syncLevels(levels);prevDustHook?.()}
  dustMat.vertexNode=Fn(()=>{
   const wi=int(aWi.add(0.5)),lvl=uLevels.element(wi)
   const u=fract(aPart.y.add(uTime.mul(float(0.179).add(aPart.x.mul(0.274)))))
   const x=float(0.183).add(aPart.x.mul(0.78).add(aPart.z.mul(0.396)).sub(0.254).mul(float(1).sub(u)))
   const p=vec3(x.mul(aFlank),aSpan.mul(u),aPart.z.sub(0.5).mul(0.31).mul(float(1).sub(u.mul(0.76))))
   const viewPos=modelViewMatrix.mul(uMats.element(wi)).mul(vec4(p,1)).toVar()
   const sz=float(0.032).add(aPart.z.mul(0.058)).mul(float(0.8).add(uShock.mul(0.6)))
   viewPos.xy.addAssign(positionLocal.xy.mul(sz))
   vDS.assign(lvl.mul(1.08).mul(sin(u.mul(3.141593))).mul(smoothstep(0.691,0.945,aPart.z)).mul(float(0.522).add(uShock).add(sin(u.mul(31).add(aPart.y.mul(13))).mul(0.463))))
   const clip=select(lvl.greaterThan(0.001),cameraProjectionMatrix.mul(viewPos),vec4(2,2,2,1))
   vDClip.assign(clip.xyw)
   return clip
  })()
  dustMat.fragmentNode=Fn(()=>{
   const q=abs(uv().mul(2).sub(1)),d=length(q)
   return applyDustSight(applyExp(vec3(0.894,1,1.26).mul(exp(d.mul(d).mul(-12.5)).add(exp(d.mul(-3.8).sub(min(q.x,q.y).mul(13))).mul(0.75))).mul(vDS),0))
  })()
  bindUniformProxy(dustMat,{time:uTime,shock:uShock,radiance:uRadiance,uWingMats:{value:wingMats},uLevels:{value:levels}})

  fragMat=createNodeMaterial('base',{...blend,toneMapped:false})
  const aRand=attribute('rand','vec4')
  const vFC=varying(vec3(0,0,0),'vFragC'),vFClip=varying(vec3(0,0,1),'vFragClip')
  const applyFragSight=attachSight(fragMat,vFClip)
  const prevFragHook=fragMat.userData._wgBeforeRender
  fragMat.userData._wgBeforeRender=()=>{syncLevels(levels);prevFragHook?.()}
  fragMat.vertexNode=Fn(()=>{
   const wi=int(aWi.add(0.5)),lvl=uLevels.element(wi)
   const phase=fract(aRand.y.add(uTime.mul(float(0.32).add(aRand.w.mul(0.446)))))
   const a=aRand.x.mul(6.283).add(phase.mul(0.73)),travel=float(1).sub(exp(phase.mul(-1.7)))
   const size=float(0.007).add(aRand.z.mul(aRand.z).mul(0.021)).mul(float(0.77).add(uShock.mul(0.84)))
   const lat=float(0.11).add(travel.mul(float(0.57).add(aRand.w.mul(0.79))))
   const vel=vec3(cos(a).mul(lat),float(1.82).add(aRand.y.mul(4.37)).mul(travel).add(0.015),sin(a).mul(float(0.035).add(travel.mul(0.157))))
   const wm=modelViewMatrix.mul(uMats.element(wi))
   const p=wm.mul(vec4(vel,1)).toVar()
   const d=normalize(wm.mul(vec4(vel,0)).xy.add(vec2(0.001,0.001)))
   p.xy.addAssign(d.mul(positionLocal.y.mul(float(1.37).add(aRand.z.mul(2.66)).add(uShock.mul(5.75)))).add(vec2(d.y.negate(),d.x).mul(positionLocal.x.mul(float(0.42).add(cos(phase.mul(19)).mul(0.46))))).mul(size))
   vFC.assign(mix(vec3(0.01,0.489,1),vec3(0.514,1,1),aRand.x).mul(sin(phase.mul(3.141593)).mul(smoothstep(0.011,0.19,phase)).mul(float(0.198).add(aRand.w.mul(0.82))).mul(float(0.58).add(uShock)).mul(lvl)))
   const clip=select(lvl.greaterThan(0.001),cameraProjectionMatrix.mul(p),vec4(2,2,2,1))
   vFClip.assign(clip.xyw)
   return clip
  })()
  fragMat.fragmentNode=Fn(()=>applyFragSight(applyExp(vFC,0)))()
  bindUniformProxy(fragMat,{time:uTime,shock:uShock,radiance:uRadiance,uWingMats:{value:wingMats},uLevels:{value:levels}})
 }
 return {sheetMat,keelMat,dustMat,fragMat,syncLevels}
}

export function radiatorBatch(wings,camera,{lowLod=false,includeParticles=true}={}){
 camera.layers.enable(1)
 const count=wings.length
 const useTSL=isActiveWebGPU()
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
 const tslMats=useTSL?buildRadiatorNodeMaterials(count,time,paper,shock,wingMats,levels,includeParticles):null
 const levelAttr=new T.InstancedBufferAttribute(packedLevels,1)
 levelAttr.setUsage(T.DynamicDrawUsage)
 const sheetGeo=lowLod?new T.PlaneGeometry(3.12,6.,4,8):new T.PlaneGeometry(3.12,6.,13,33)
 sheetGeo.setAttribute('aSpan',new T.InstancedBufferAttribute(spans,1))
 sheetGeo.setAttribute('aFlank',new T.InstancedBufferAttribute(flanks,1))
 sheetGeo.setAttribute('aSeed',new T.InstancedBufferAttribute(seeds,1))
 sheetGeo.setAttribute('aLevel',levelAttr)
 const sheetMat=useTSL?tslMats.sheetMat:new T.ShaderMaterial({...blend,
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
 const keelMat=useTSL?tslMats.keelMat:new T.ShaderMaterial({...blend,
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
   if(useTSL){
     const dGeo=new T.InstancedBufferGeometry()
     const dQuad=new T.PlaneGeometry(1,1)
     dGeo.setAttribute('position',dQuad.getAttribute('position'))
     dGeo.setAttribute('uv',dQuad.getAttribute('uv'))
     dGeo.setIndex(dQuad.getIndex())
     dGeo.setAttribute('aSeedPos',new T.InstancedBufferAttribute(dPos,3))
     dGeo.setAttribute('aSpan',new T.InstancedBufferAttribute(dSpan,1))
     dGeo.setAttribute('aFlank',new T.InstancedBufferAttribute(dFlank,1))
     dGeo.setAttribute('aWingIdx',new T.InstancedBufferAttribute(dIdx,1))
     dGeo.instanceCount=dTotal
     dustMesh=new T.Mesh(dGeo,tslMats.dustMat)
   }else{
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
   }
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
   const fMat=useTSL?tslMats.fragMat:new T.ShaderMaterial({...blend,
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
   keelMesh.count=lowLod?0:active
   const vis=active>0
   sheetMesh.visible=vis
   keelMesh.visible=vis&&!lowLod
   if(vis){
     const matElems=active*16
     if(sheetMesh.userData?._wgInstStorage)uploadRange(sheetMesh.userData._wgInstStorage,matElems)
     else uploadRange(sheetMesh.instanceMatrix,matElems)
     if(!lowLod){
       if(keelMesh.userData?._wgInstStorage)uploadRange(keelMesh.userData._wgInstStorage,matElems)
       else uploadRange(keelMesh.instanceMatrix,matElems)
     }
     if(attrsDirty){
       uploadRange(sheetGeo.attributes.aSpan,active)
       uploadRange(sheetGeo.attributes.aFlank,active)
       uploadRange(sheetGeo.attributes.aSeed,active)
       uploadRange(keelGeo.attributes.aSpan,active)
       uploadRange(keelGeo.attributes.aFlank,active)
     }
     uploadRange(levelAttr,active)
   }else{
     slotWings.fill(-1)
   }
   if(tslMats?.syncLevels)tslMats.syncLevels(levels)
   if(dustMesh)dustMesh.visible=vis&&!quiet
   if(fragMesh)fragMesh.visible=vis&&!quiet
   return sum/count
 }
 function clear(){
   levels.fill(0)
   packedLevels.fill(0)
   slotWings.fill(-1)
   if(tslMats?.syncLevels)tslMats.syncLevels(levels)
   sheetMesh.count=keelMesh.count=0
   sheetMesh.visible=keelMesh.visible=false
   if(dustMesh)dustMesh.visible=false
   if(fragMesh)fragMesh.visible=false
 }
 return {meshes,sample,clear,time,paper,shock}
}

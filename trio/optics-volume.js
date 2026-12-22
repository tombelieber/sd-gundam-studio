import {driveField} from './flight-plasma.js'
import * as T from 'three'
import {column,helios} from '../stage/spectrum-shaders.js'
import {blend} from '../stage/effects.js'

// Spectrum's half-cover alpha encodes light without adding an ink contour.
const paintedLight={...blend,blendDst:T.OneMinusSrcAlphaFactor,
 blendSrcAlpha:T.ConstantAlphaFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,blendAlpha:.5}

// Feed Studio's existing Spectrum shaders per-instance rather than allocating
// two materials and two independent draws for every live muzzle or sword.
const parameters=`
 varying vec2 span;
 varying vec3 edge,tint,nozzle;
 varying vec4 air,light,phase;
 varying float seed,scale;
`
const vertex=`
 attribute vec4 sourceLength,directionRadius,emission,profile;
 attribute vec3 ignition;
 uniform float clock;
 varying vec3 sampleWorld,origin,axis;
 ${parameters}
 void main(){
   origin=sourceLength.xyz;
   axis=directionRadius.xyz;
   seed=profile.x;
   scale=profile.y;
   nozzle=ignition;
   float power=emission.a;
   float flash=ignition.z;
   edge=emission.rgb;
   tint=mix(edge,vec3(1.),edge.g>.9&&edge.b<.08?.27:.39);
   float ripple=1.+.044*sin(29.*clock+seed)+.028*sin(47.*clock-seed);
   phase=vec4(ripple,profile.z,profile.w,0.);
   air=vec4(clock,0.,.27*power,.64*power);
   light=vec4(power,1.,power,0.);
   if(ignition.x>0.){
     float heat=sqrt(power);
     air.z=(.13*heat+.4*flash)*(1.-.36*ignition.y);
     air.w=.19*power+.67*flash;
     light=vec4(power,heat,power,flash*.68);
   }
   #ifdef CORONA
     span=vec2(directionRadius.w);
     vec4 pos=viewMatrix*vec4(origin,1.);
     // Keep the glint on its own lip. A large lift would shine through
     // neighbouring ferrules and the rifle housing during rear inspection.
     float lift=min(.075,ignition.x*.75);
     if(isOrthographic)pos.z+=lift;
     else pos.xyz*=max(.93,1.-lift/max(.3,-pos.z));
     paper=position.xy;
     pos.xy+=paper*span;
     gl_Position=projectionMatrix*pos;
   #else
     span=vec2(sourceLength.w,directionRadius.w);
     vec3 across=normalize(cross(axis,abs(axis.y)<.95?vec3(0,1,0):vec3(0,0,1)));
     vec3 up=cross(axis,across);
     sampleWorld=origin+axis*(span.x*position.z)+(position.x*across+position.y*up)*span.y;
     gl_Position=projectionMatrix*viewMatrix*vec4(sampleWorld,1.);
   #endif
 }`

// Evaluate Spectrum's painted cross-section at the closest approach of the
// camera ray to the actual finite muzzle axis, including near end-on angles.
// A sealed world-space volume bounds rasterization, even inside a long shot.
const sample=`
 uniform mat4 projectionMatrix;
 varying vec3 sampleWorld,origin,axis;
 vec2 section(){
   vec3 forward=-vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z);
   vec3 ray=isOrthographic?forward:normalize(sampleWorld-cameraPosition);
   vec3 q=sampleWorld-origin;
   vec3 side=cross(ray,axis);
   float along=clamp(dot(cross(ray,q),side)/max(1.e-8,dot(side,side)),.0,span.x);
   // In an axial view, the tips alone are dimmer than the shaft behind them.
   float axial=1.-smoothstep(0.,.9*span.y,length(side)*span.x);
   // When inspecting from inside the shaft, choose the same fraction of
   // its visible interval. A fixed depth behind the eye cuts a dark hole.
   float slope=dot(axis,ray);
   if(axial>0.&&abs(slope)>.1){
     float nearZ=isOrthographic?(projectionMatrix[3].z+1.)/projectionMatrix[2].z
                               :projectionMatrix[3].z/(projectionMatrix[2].z-1.);
     float eye=(nearZ+.0001)/max(.001,dot(forward,ray));
     float cut=clamp((eye-dot(origin-cameraPosition,ray))/slope,.0,span.x);
     float lo=slope>0.?cut:.0,hi=slope>0.?span.x:cut;
     along=mix(clamp(along,lo,hi),mix(lo,hi,.16),axial);
   }
   vec3 offset=q-axis*along;
   vec3 radial=offset-ray*dot(offset,ray);
   float r=length(radial)/span.y;
   vec4 clip=projectionMatrix*viewMatrix*vec4(sampleWorld-ray*dot(offset,ray),1.);
   if(clip.w<=0.||abs(clip.z)>clip.w)discard;
   gl_FragDepth=.5+.5*clip.z/clip.w;
   return vec2(along/span.x,dot(radial,side)<0.?-r:r);
 }
`
// A compact shoulder preserves saturated edges before the Studio bloom pass.
// Compress the crest, leaving the low-energy falloff and its hue intact.
const shoulder=`
 vec3 expose(vec3 c){
   float peak=max(c.r,max(c.g,c.b));
   float excess=max(0.,peak-.84);
   return c*((min(peak,.84)+excess/(1.+6.25*excess))/max(peak,.00001));
 }
`
const exhaust=`
 ${parameters}
 ${sample}
 ${shoulder}
 ${driveField}
 void main(){
   vec2 p=section();
   if(phase.y>.5){ gl_FragColor=ions(p); return; }
   float u=p.x;
   float speed=air.x*32.+seed;
   float eddy=sin(22.*u-speed)*sin(35.*u-speed*.47);
   // Free expansion into space. A bright throat, advected shear and trailing
   // ions instead of a fixed train of atmospheric pressure diamonds.
   float mouth=nozzle.x/span.y;
   float spread=smoothstep(0.,.28,u);
   float cone=mix(mouth,.64+.06*eddy,spread)*(1.-.82*u*u);
   float r=abs(p.y-.043*u*eddy)/max(.02,cone);
   float band=exp(-r*r*2.36);
   float sheath=exp(-abs(r-.65-.10*eddy)*11.);
   float decay=(1.-smoothstep(.05+.13*scale,1.,u))*(1.-smoothstep(.72,1.,abs(p.y)));
   float streak=sin(18.*r+speed-24.*u+eddy)*.5+.5;
   float core=exp(-r*r*(7.-2.9*scale))*(1.-smoothstep(.21,.84,u));
   vec3 plasma=edge*(.73*band+.25*sheath+.20*exp(-r));
   plasma+=mix(edge,vec3(1.),.9)*core*(.74+.19*streak);
   // Pod tails have a white centre, blue sheath and a violet thread in
   // the slipstream. Keep all three inside the directed exhaust volume.
   float gain=light.x;
   if(scale>.5){
     plasma+=vec3(.79,.09,.78)*(.41+.59*streak)*band*smoothstep(.24,.71,u);
     gain*=2.-gain;
   }
   float white=smoothstep(.11,.63,core)*scale;
   vec3 jet=mix(expose(plasma),vec3(.956,.984,1.),white);
   gl_FragColor=vec4(jet,.68*band+.27*core)*(gain*decay);
 }`

// Keep the authored Spectrum pen and its independently shaped saber profile.
// Assert each insertion site so a change to Studio's shared shaders cannot
// silently disable muzzle anchoring or turn a straight shaft into a blade.
function patch(source,anchor,value){
 if(!source.includes(anchor))throw Error('Missing Spectrum shader anchor '+anchor)
 return source.replace(anchor,value)
}
const instanced=shader=>'varying vec3 nozzle;\n'+shoulder+shader.replaceAll('uniform ','varying ')
function shaft(){
 let s=patch(instanced(column),'varying vec2 paper;','')
 s=patch(s,'void main(){',sample+'\n void main(){vec2 paper=section();')
 s=patch(s,'float front=1.-smoothstep(.53,1.,u);',
   'float front=1.-smoothstep(rose>.5?.53:.946,1.,u);')
 s=patch(s,'smoothstep(.764,.995,u)','smoothstep(.934,.999,u)')
 s=patch(s,'float q=abs(d)',`
   if(nozzle.x>0.){
     // Hold the centreline still. Flow lives in the sheath, never the aim.
     d=y;
     float lip=min(r,.93*nozzle.x/scale);
     float opening=ruby>.5?1.-exp(-3.45*x):smoothstep(.0,.17,x);
     r=mix(lip,r,opening);
     if(nozzle.y>1.5){
       // X5 EX only. The side port opens first into a short collar, then
       // runs along a tapered shroud ending 1.068 units past the lip.
       float z=u*span.x;
       float room=min(.93*nozzle.x+.12*z,.029+.029*z);
       r=mix(min(r,room/scale),r,smoothstep(1.07,1.22,z));
     }
   }
   float q=abs(d)`)
 return patch(s,'gl_FragColor=vec4(brush,opacity)*power;',`
   if(nozzle.x>0.){
     float grouped=min(1.,nozzle.y),flash=nozzle.z;
     float wake=flash*(1.-smoothstep(.06,1.28,x))*(1.-grouped*.66);
     float shard=band(q-(1.08+.33*x),.41*(1.-smoothstep(.0,1.28,x)),.065);
     if(ruby>.5){
       // The white mantle opens progressively. Brief red cuts in its
       // flanks move independently of the continuous vermilion centre.
       float side=sign(y);
       float drift=sin(3.27*x-19.*tick+side*2.14);
       float nick=q-.42-.092*drift-.039*group;
       float cut=band(nick,.027+.054*flash,.017)*smoothstep(-.24,.67,drift);
       float pearl=smoothstep(.255,.32,q)*(1.-smoothstep(.74,.994,q));
       brush=expose(brush+vec3(.018,.042,.091)*(1.-smoothstep(.18,.32,q)));
       brush=mix(brush,vec3(.984,.991,1.),pearl*heat*body*.97);
       brush=mix(brush,vec3(.983,.085,.168),cut*body*heat);
       // Ionised filaments hug the physical crown. Their changing radius
       // never changes the shaft's world-space centre or launch direction.
       float branch=seed+16.*x-29.*tick+side*1.84;
       float kink=.018*sin(1.87*branch)+.012*sin(4.16*branch)+.006*sin(9.*branch);
       float fork=abs(y)-(.151+.108*x+kink+.031*drift);
       float spark=band(fork,.0028,.0034)+.74*band(fork+.044*wave,.002,.003);
       spark*=smoothstep(-.67,.22,sin(branch*.46)+.28*wave);
       spark*=smoothstep(.0,.1,x)*(1.-smoothstep(.36,1.16,x))*(.51+.49*flash);
       brush+=vec3(.935,.328,.892)*spark+vec3(.31,.49,.65)*wake*shard;
       brush=min(brush,vec3(1.));
     }else{
       // Pearl through the middle, saturated green on the flanks. Give
       // grouped ports less haze so both side beams remain individually legible.
       vec3 white=mix(vec3(.952,.975,1.),tint,.13);
       brush=mix(brush,white,centre*.94);
       brush*=1.-.54*grouped*smoothstep(.74,1.77,q);
       brush+=tint*shard*wake*(.31+.48*stream);
       brush=expose(brush);
       // Keep the guide ray's centre warm white even at subpixel width.
       if(edge.r>.98&&edge.g>.8&&edge.b<.2)
         brush=mix(brush,vec3(1.,.987,.86),centre*.93);
     }
   }
   gl_FragColor=vec4(brush,opacity)*power;`)
}
// A graded heart with uneven pointed lobes leaves the housing legible
// through the flash. A uniformly opaque, camera-facing disc would hide it.
const radial=patch(instanced(helios),'atan(p.y,p.x)+seed','(d>.00001?atan(p.y,p.x):0.)+seed')
const glint=patch(radial,'float orb=band(d,r,.022);',`
   float tooth=pow(max(0.,cos(5.*a+.32*sin(3.*a+tick*7.))),5.);
   float coreRadius=max(.008,r*(.44+.47*tooth+.12*crown));
   float orb=exp(-sq(d/coreRadius));`)
const corona=patch(glint,'gl_FragColor=vec4(col,cover)*clamp(strength,0.,1.)*fadeOut;',`
   float spark=nozzle.z;
   float grouped=nozzle.y;
   float gain=(.46+.48*spark)*(1.-.29*grouped);
   float hot=clamp(orb*.86+pin*.83+.13*spoke,0.,1.);
   vec3 pearl=mix(vec3(1.,.96,.84),vec3(.94,.996,.965),clamp(edge.g,0.,1.));
   col+=edge*tooth*ray*ray*(.32+.64*spark);
   col=mix(expose(col*gain),pearl,hot);
   gl_FragColor=vec4(col,cover*.44)*clamp(strength,0.,1.)*fadeOut;`)
// Both grouped codes have the same ignition strength. Only their clearances differ.
const shaftVertex=patch(vertex,'1.-.36*ignition.y','1.-.36*min(1.,ignition.y)')
const shaders={
 beam:[shaftVertex,shaft()],
 plume:[vertex,exhaust],
 star:['#define CORONA\nvarying vec2 paper;\n'+vertex,corona]
}

function hull(star){
 const geo=new T.InstancedBufferGeometry()
 const pts=[],idx=[]
 if(star){
   pts.push(-1,-1,0,1,-1,0,-1,1,0,1,1,0)
   idx.push(0,1,2,2,1,3)
 }else{
   const count=12,r=1/Math.cos(Math.PI/count)
   for(let i=0;i<count;i++){
     const a=i*2*Math.PI/count,x=r*Math.cos(a),y=r*Math.sin(a)
     pts.push(x,y,0,x,y,1)
     const j=i*2,k=(j+2)%(count*2)
     idx.push(j,k,j+1,j+1,k,k+1)
     if(i>0&&i<count-1)idx.push(0,k,j,1,j+1,k+1)
   }
 }
 geo.setAttribute('position',new T.Float32BufferAttribute(pts,3))
 geo.setIndex(idx)
 return geo
}

export function volume(parent,kind,capacity){
 const star=kind==='star'
 const geo=hull(star)
 const stride=19
 const buffer=new T.InstancedInterleavedBuffer(new Float32Array(capacity*stride),stride)
 buffer.setUsage(T.DynamicDrawUsage)
 for(const [slot,key] of ['sourceLength','directionRadius','emission','profile'].entries()){
   geo.setAttribute(key,new T.InterleavedBufferAttribute(buffer,4,slot*4))
 }
 // Lip radius, port class (single 0, grouped 1, shrouded group 2), flash envelope.
 geo.setAttribute('ignition',new T.InterleavedBufferAttribute(buffer,3,16))
 const [vertexShader,fragmentShader]=shaders[kind]
 const clock={value:0}
 const material=new T.ShaderMaterial({...paintedLight,uniforms:{clock},vertexShader,fragmentShader,
   side:star?T.FrontSide:T.BackSide})
 const mesh=new T.Mesh(geo,material)
 mesh.name='Studio '+kind
 mesh.layers.set(1)
 mesh.frustumCulled=false
 mesh.renderOrder=star?62:61
 parent.add(mesh)
 function begin(t){
   clock.value=t
   geo.instanceCount=0
   mesh.visible=false
 }
 begin(0)
 function add(p,axis,length,radius,color,k,seed,size,ruby=0,rose=0,lip=0,grouped=0,flash=0){
   const i=geo.instanceCount
   if(k<=.001||(!star&&length<.0001)||radius<=0)return
   if(i>=capacity)throw Error('Studio '+kind+' instance budget exceeded')
   const o=stride*i,a=buffer.array
   p.toArray(a,o)
   a[o+3]=length
   axis.toArray(a,o+4)
   a[o+7]=radius
   a[o+8]=color[0];a[o+9]=color[1];a[o+10]=color[2];a[o+11]=k
   a[o+12]=seed;a[o+13]=size;a[o+14]=ruby;a[o+15]=rose
   a[o+16]=lip;a[o+17]=grouped;a[o+18]=flash
   geo.instanceCount++
 }
 function flush(){
   if(!geo.instanceCount)return
   mesh.visible=true
   buffer.clearUpdateRanges()
   buffer.addUpdateRange(0,geo.instanceCount*stride)
   buffer.needsUpdate=true
 }
 return {begin,add,flush}
}

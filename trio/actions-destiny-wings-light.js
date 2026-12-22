import {Matrix4,Vector3} from 'three'
import {expose} from './actions-destiny-wings-edge.js'
import {trails} from './actions-destiny-wings-trail.js'
import {radiatorBatch} from '../photons.js'
import {ramp,pulse} from '../wing/score.js'

// Keep the Studio radiator's filament, emission mask, keel and particle shaders.
// The centre of the rose field washes white at ignition. The tips retain their
// magenta even after the leading current has crossed the field.
function rose(mesh){
 const mat=mesh.material
 const sheet=mesh.name==='Air light'
 const tail=sheet?`
    float front=gau((u-.24-.47*(1.-shock))/.23)*shock;
    float silk=.18+.82*smoothstep(.16,.92,filament);
    float bloom=power*(.51*fieldMask+.28*fog)*(.16+1.26*shock+front);
    float rimLight=smoothstep(.12,.86,t)*silk;
    vec3 co=gl_FragColor.rgb;
    vec3 rose=vec3(co.b*1.09+.13*co.g,co.r*.53+.055*co.b,co.b*.62+.27*co.g);
    rose.g+=power*wash*(.11+.24*crest+.13*strand)*(1.-rimLight);
    gl_FragColor.rgb=rose+vec3(1.,.82,.96)*bloom;
  `:`
    vec3 co=gl_FragColor.rgb;
    gl_FragColor.rgb=vec3(co.b*1.17,co.r*.73+co.g*.10,co.g*.79+co.b*.26);
  `
 mat.fragmentShader=mat.fragmentShader.replace(/}\s*$/,tail+'}')
}

// Each hinge and its neighbour bound one optical sector. Compute the frame in
// pack space from both actual blade tips. This remains valid at a bank, during
// a seek and when a Studio user turns an individual hinge.
const reach=[7.16,5.48,4.53,5.71],width=[1.57,1.64,1.53,1.40]
const inset=[.012,.16,.23,.29],delay=[.13,0,.235,.32]
const depth=[.14,.09,.16,.20]
function joint(r,side,i){
 const stem=i?'Vane'+(i-1):'Wing'
 return {bone:r.n[stem+side],marker:r.n[(i?'VaneTip'+(i-1):'WingTip')+side],axis:new Vector3()}
}
export function init(r,scene,camera){
 const wings=[],frames={},banks=[]
 for(const side of ['L','R']){
  const sign=side==='L'?1:-1
  const fan=Array.from({length:5},(_,i)=>joint(r,side,i))
  banks.push(fan)
  for(let i=0;i<4;i++){
   const name='Feather'+i+side
   const frame=frames[name]={scale:new Vector3(),matrixWorld:new Matrix4()}
   // Top two veils face downward, lower two turn up into the intervening gap.
   const flank=i<2?sign:-sign
   wings.push({name,i,sign,frame,a:fan[i],b:fan[i+1],side:i%2?-flank:flank})
  }
 }
 const batch=radiatorBatch(wings,camera)
 const sweep=trails(scene,expose)
 const spans=batch.meshes[0].geometry.attributes.aSpan.array.slice()
 for(const mesh of batch.meshes){
  // The batch packs just the active feathers at the head of its instance
  // buffer. Keep that write separate from its source lookup on partial opens.
  if(mesh.isInstancedMesh){
   for(const name of ['aSpan','aSeed','aFlank']){
    const attr=mesh.geometry.getAttribute(name)
    if(attr)mesh.geometry.setAttribute(name,attr.clone())
   }
  }
  rose(mesh)
  scene.add(mesh)
 }
 const x=new Vector3(),y=new Vector3(),z=new Vector3(),p=new Vector3(),q=new Vector3()
 const basis=new Matrix4(),up=new Vector3(0,0,1)
 const scale=new Vector3()
 const pack=r.n.Pack
 let time=0,light=0,shock=0,drive=0,brake=0,bank=0
 let deferred=false,pending=false,lead=0,side='',showWings=true,showEdges=true
 function field(){
  pack.updateWorldMatrix(true,false)
  for(const fan of banks)for(const j of fan){
   j.axis.copy(j.marker.position).applyQuaternion(j.bone.quaternion).normalize()
  }
  for(let k=0;k<wings.length;k++){
   const {a,b,i,sign,frame}=wings[k]
   if(side&&sign!==(side==='L'?1:-1)){frame.scale.x=0;continue}
   const phase=delay[i]+(sign>0?.014:0)
   const u=ramp(light,phase,.66+phase)
   frame.scale.x=u
   if(u<.001)continue
   const load=drive*(1+sign*.18*bank)
   // The rim roots stay on their trunnions. Only the outflow trails the
   // accelerating pack. An air brake shortens it and opens its outer edge.
   p.copy(a.axis).multiplyScalar(.49).add(a.bone.position)
   p.z-=.085
   y.copy(a.axis).lerp(b.axis,inset[i]+.037*brake)
   y.z-=depth[i]+.46*load+.13*sign*bank
   y.normalize()
   x.crossVectors(y,up).normalize()
   z.crossVectors(x,y)
   basis.makeBasis(x,y,z).setPosition(p)
   const w=width[i]*(1+.63*shock+.14*brake)*Math.sqrt(u)
   const h=(reach[i]/spans[k])*(u+.071*Math.sin(Math.PI*u))*
     (1+.289*shock+.082*load-.17*brake+.018*Math.sin(4.32*time+k*1.37))
   basis.scale(scale.set(w,h,.79+.52*u))
   frame.matrixWorld.multiplyMatrices(pack.matrixWorld,basis)
  }
  batch.sample(time,frames,shock)
 }
 function ignition(){
  if(shock)r.glow(pack.getWorldPosition(p),shock,'pink',6.43)
  if(lead<=0)return
  // The first narrow streak skims the lower edge of the horizontal vane.
  // High and low streaks catch up as the red leading spar rises through it.
  pack.updateWorldMatrix(true,false)
  for(const fan of banks)for(let i=0;i<4;i++){
   if(i===2||(side&&!fan[0].bone.name.endsWith(side)))continue
   const {bone,marker}=fan[i]
   const k=pulse(lead*60,i===1?0:i===0?4:6,i===1?2.5:i===0?6.5:8.5,10,18)
   if(k<.002)continue
   y.copy(marker.position).applyQuaternion(bone.quaternion).normalize()
   p.copy(y).multiplyScalar(.84).add(bone.position)
   q.copy(y).multiplyScalar((7.65+.74*shock)*k).add(p)
   p.applyMatrix4(pack.matrixWorld);q.applyMatrix4(pack.matrixWorld)
   r.line(p,q,k,'violet',.026+.012*shock)
   r.line(p,q,.53*k,'white',.011)
  }
 }
 // An edited pose can opt into a deferred pass. Other callers, including
 // clip export, receive the same self-contained frame on sample().
 function prepare(){deferred=true}
 function refresh(){
  if(showEdges)sweep.render(r,time,side,pending)
  else sweep.clear()
  if(showWings&&light)field()
  else batch.clear()
  if(pending&&showWings)ignition()
  pending=deferred=false
 }
 function sample(t,power,flash=0,thrust=0,arrest=0,roll=0,rays=0){
  time=t;light=power;shock=flash;drive=thrust;brake=arrest;bank=roll;lead=rays
  side='';showEdges=showWings=pending=true
  if(!deferred)refresh()
 }
 function clear(){
  light=shock=lead=0;pending=deferred=false
  batch.clear();sweep.clear()
 }
 function filter(plates,which=''){
  side=which
  showWings=!plates||plates.includes('O')
  showEdges=!plates||plates.includes('J')
  if(!deferred)refresh()
 }
 r.destinyLight={sample,prepare,refresh,clear,filter,sweep}
 return r.destinyLight
}

import * as T from 'three'
import {applyEmotePose} from '../arena/emote-poses.mjs'
import {armLayer} from './arms.js'
import {sets} from './control.mjs'
import {safeArea} from '../stage/cameras.js'

const {smoothstep,damp}=T.MathUtils
const up=new T.Vector3(0,1,0)
const copy=node=>[node.position.clone(),node.quaternion.clone(),node.scale.clone()]
function restore(node,[p,q,s]){
 node.position.copy(p)
 node.quaternion.copy(q)
 node.scale.copy(s)
}
const pair=['L','R']
const legs=/^(Thigh|Knee|Ankle|Skirt\.|Rear flap)/
const fans=/^(Plume|Veil|Dorsal|Fan|Leaf|Crest)/
const hand=/^(Upper arm|Shoulder|Elbow|Guard|Wrist|Finger)/
const controlled=/^(ZGMF-X20A|Helmet|Pelvis|Binder|Cameo|Set\.|Petal|Bloom|Halo|Trim|Extension|Slide|Clasp)/

// Restore the mixer's exact pose before sampling again. Mixer bindings can
// skip an unchanged channel, even when a second layer has moved it by hand.
export function pilotRig(surface,controls,dock){
 const {actor,camera,model}=surface
 const n=actor.nodes
 const tracks=Object.entries(n).filter(([k])=>[controlled,legs,hand,fans].some(re=>re.test(k)))
 const sample=(name,t)=>{
   actor.sample(name,t)
   return Object.fromEntries(tracks.map(([k,o])=>[k,copy(o)]))
 }
 const rest=sample('Float',0)
 const glide=sample('Comet',1.21)
 const spread=sample('Crosslight',1.22)
 const grip=sample('Crosslight',0)
 const arms=armLayer(rest,grip,spread,restore,blend)
 const previous=tracks.map(([,o])=>copy(o))
 const baseline=tracks.map(([,o])=>copy(o))
 const home=copy(model)
 let active=false,phase='',fade=0,motion=0,width=0,turn=0,lean=0,rect
 function release(){
   if(!active)return
   tracks.forEach(([,o],i)=>restore(o,baseline[i]))
   restore(model,home)
   model.updateMatrixWorld(true)
   active=false
 }
 function blend(o,[a,b,c],k){
   o.position.lerp(a,k)
   o.quaternion.slerp(b,k)
   o.scale.lerp(c,k)
 }
 function step(f,dt){
   const emoting=f.phase==='emote'&&!!f.emote
   const free=f.phase!=='attack'&&f.phase!=='guard'&&!emoting
   motion=damp(motion,Math.hypot(f.dx,f.dy),14,dt)
   const walk=motion*(1-f.air)
   const bob=Math.sin(f.stride)
   const flying=f.air*(emoting?0:free?1:.23)
   const paused=f.arrivalTime!==undefined&&f.draw>0&&f.draw<1
   const fold=f.phase==='guard'&&!paused?smoothstep(f.shield,0,.86):0
   // Rear hip plates swing past the heels on the belt track. Shorten the
   // leg arc only while the plates are behind the hips, retaining root travel.
   const seated=f.clip==='Arrival'?.82*(1-smoothstep(f.t,4.58,4.76)):0
   turn=damp(turn,f.dx,9,dt)
   lean=damp(lean,flying,11,dt)
   for(const [key,o] of tracks){
     // Never borrow Arrival’s wing flare. During a paused transfer,
     // keep the preceding wing pose clear of the item beside the hip.
     if(fans.test(key)&&(f.phase!=='attack'||f.id==='core'||f.id==='waist'||f.id==='linked')){
       restore(o,spread[key])
       blend(o,glide[key],f.phase==='guard'?f.air:flying)
       if(fold)blend(o,grip[key],fold)
     }
     if(legs.test(key)&&(free||emoting||f.phase==='guard'||f.clip==='Crosslight')){
       restore(o,rest[key])
       const direction=key.endsWith('.L')?1:-1
       const toe=bob*direction*walk
       if(key.startsWith('Thigh')){
          o.rotateX(-.32*toe)
          o.rotateZ(.12*toe*turn)
       }else if(key.startsWith('Knee'))o.rotateX(.51*Math.max(0,Math.cos(f.stride)*direction)*walk)
       else if(key.startsWith('Skirt'))o.rotateX(-.27*Math.max(0,toe))
       else if(key.startsWith('Ankle'))o.rotateX(.18*toe)
       blend(o,glide[key],flying)
       if(seated)blend(o,rest[key],seated)
     }
     if(f.phase==='stowed'&&f.clip==='Float'&&key.startsWith('Upper arm'))o.rotateX(.31*flying)
   }
   // Keep a small follow-through in the hips even when the hands are busy.
   if(free){
     // The hip track already supplies its own twist as the hands pass.
     if(f.clip!=='Arrival')n.Pelvis.rotateY(.085*bob*walk)
     n['ZGMF-X20A'].position.y+=.1*walk*bob*bob
     n.Helmet.rotateX(-.26*flying)
   }
   const heading=Math.atan2(camera.position.x-controls.target.x,camera.position.z-controls.target.z)
   const side=f.x*Math.min(3.6,1.34*Math.max(1,innerWidth/innerHeight))
   model.position.set(side,-.24+.61*f.air+1.12*f.y,-1.82*f.z).applyAxisAngle(up,heading)
   model.rotation.set(.42*lean,.28*turn,-.16*turn*(.28+f.air),'YXZ')
 }
 function attachments(f){
   const hasPair=sets[f.id].pair
   for(const side of pair){
     if(!hasPair||f.phase==='guard'&&!f.draw)n['Set.'+side].scale.setScalar(.0001)
     if(f.id!=='blades'||f.phase==='guard'||!f.draw)continue
     // The belt and palm are independent local frames. Transfer visibility
     // on the hand-close beat instead of blending through the forearm.
     const light=smoothstep(f.draw,.28,.67)
     n['Petal.'+side].scale.setScalar(Math.max(.0001,light))
     n['Trim.'+side].scale.setScalar(Math.max(.0001,1-light))
   }
 }
 // Apply the sleeve clearance after saving the base pose so the extra
 // arc never accumulates. Extend the light only after the grip clears the leg.
 function clearWrist(f){
   const extent=f.phase==='attack'?smoothstep(1-fade,.37,.63):smoothstep(fade,.72,1)
   const arc=Math.sin(Math.PI*fade)
   for(const side of pair){
     n['Bloom.'+side].scale.y*=Math.max(.0001,extent)
     n['Wrist.'+side].position.y-=.035*arc
     if(f.phase==='ready')n['Upper arm.'+side].rotateZ((side==='L'?.096:-.096)*arc)
   }
 }
 function clearFeet(){
   // A set change can leave a rear plate turning for a few frames after
   // the hip clip ends. Match foot clearance to the actual plate angle.
   for(const side of pair){
      const back=smoothstep(Math.abs(n['Binder.'+side].quaternion.y),.31,.63)
      if(back)for(const part of ['Thigh','Knee','Ankle']){
         const key=part+'.'+side
         blend(n[key],rest[key],back*.72)
      }
   }
 }
 function layout(){
   const bounds=dock.getBoundingClientRect()
   const b=bounds.width?innerHeight-bounds.top+6:0
   rect={l:0,r:0,t:Math.min(85,innerHeight*.11),b}
 }
 function paint(f,dt,state){
   const emoting=f.phase==='emote'&&!!f.emote
   const token=f.phase+f.id+(f.phase==='guard'?f.cover:'')+(emoting?':'+f.emote:'')
   const changing=phase!==token
   if(changing)fade=phase?1:0
   phase=token
   release()
   const show=state.effects&&!state.clay
   const upper=f.phase==='guard'||f.phase==='attack'&&(f.id==='twin'||sets[f.id].hand)
   const frozen=f.arrivalTime!==undefined
   if(emoting)surface.prepare('Float',0,false)
   else if(frozen)surface.prepare('Arrival',f.arrivalTime,false)
   else if(upper||f.id==='core'&&f.phase!=='stowed')surface.prepare('Crosslight',0,false)
   else surface.prepare(f.clip,f.t,show&&f.phase==='attack')
   active=true
   tracks.forEach(([,o],i)=>{
     const [a,b,c]=baseline[i]
     a.copy(o.position);b.copy(o.quaternion);c.copy(o.scale)
   })
   if(emoting){
     for(const side of pair){
       for(const prefix of ['Set.','Halo.','Petal.','Bloom.']){
         const node=n[prefix+side]
         if(node)node.scale.setScalar(.0001)
       }
     }
     step(f,dt)
     applyEmotePose(n,f.emote,f.emoteElapsed,f.emoteWeight,{hideProps:true,ultPct:100,onGround:false,reduced:!!state.reduced})
   }else{
     arms(n,f)
     step(frozen?{...f,clip:'Arrival',t:f.arrivalTime}:f,dt)
   }
   fade=Math.max(0,fade-dt/(f.guarding?.12:.19))
   if(fade)tracks.forEach(([k,o],i)=>{
     if(!emoting&&(frozen||f.clip==='Arrival')&&(hand.test(k)||fans.test(k)||legs.test(k)||/^(Binder|Cameo|Slide|Clasp)/.test(k)))return
     // Switching sides while held keeps the existing panel at full size.
     // Let only the newly selected panel grow as the elbow clears the shoulder.
     if(k.startsWith('Halo')){
       const prior=previous[i][2]
       if(f.guarding&&o.scale.x>prior.x)o.scale.lerp(prior,smoothstep(fade,0,.64))
       return
     }
     // A prop is already seated on the first frame after guard. Restore
     // its authored finger curl immediately, even as the shoulder blends.
     if(!emoting&&/^(Finger|Wrist)/.test(k)&&sets[f.id].pair&&f.phase!=='guard')return
     if(!/^(Cameo|Set\.|Trim|Petal|Extension|Plume|Veil)/.test(k))blend(o,previous[i],smoothstep(fade,0,1))
   })
   if(!emoting&&!frozen&&f.clip!=='Arrival'&&fade)clearFeet()
   if(!emoting)attachments(f)
   tracks.forEach(([,o],i)=>{
     const [a,b,c]=previous[i]
     a.copy(o.position);b.copy(o.quaternion);c.copy(o.scale)
   })
   if(!emoting&&f.id==='blades'&&fade)clearWrist(f)
   if(!rect)layout()
   camera.aspect=innerWidth/Math.max(80,innerHeight-rect.t-rect.b)
   const reach=Math.abs(f.x)*1.75+Math.max(0,-f.z)*1.1
   const wideEmote=emoting&&(f.emote==='ult'||f.emote==='gg'||f.emote==='group'||f.emote==='salute')
   const span=(f.phase==='attack'&&f.id==='wings'?21.3:wideEmote?16.2:emoting?15.2:14.5)+reach
   width=width?damp(width,span,6,dt):span
   camera.zoom=40*Math.tan(T.MathUtils.degToRad(13))/Math.max(9.88+f.air*(.61+1.9*Math.abs(f.y)),width/camera.aspect,width*.675)
   camera.updateProjectionMatrix()
   safeArea(camera,rect)
   const fx=f.counter!==undefined?'Crosslight':f.phase==='attack'?({linked:'Link',waist:'Waist',core:'Core'}[f.id]??f.clip)
     :f.phase==='guard'?'Aegis':'Float'
   const emoteGlow=emoting?(f.emote==='ult'?.76:f.emote==='gg'||f.emote==='salute'||f.emote==='group'?.26:0)*f.emoteWeight:0
   surface.draw(fx,f.counter??f.t,{paper:state.paper,clay:state.clay,show,clock:f.clock,manual:f,energy:Math.max(f.air*.46,emoteGlow)})
 }
 return {paint,layout,release,reset(){release();phase='';turn=motion=lean=width=0}}
}

import {emitters} from './studio-fx-sources.js'
import {pointEffects} from './studio-fx-points.js'

const noop=()=>{}
const flashes=/^(?:RifleTip|Vulcan|Palma|CannonTip$)/
function request(){
 return {kind:'',name:'',k:0,color:'',width:0,length:0,mode:0,flash:0,axis:null,shrouded:false}
}

// Unfiltered playback goes straight to optics. In the editor, capture only
// the current score and resolve sockets after the pose and Kit selection.
export function studioEffects({unit,r,fx,options,parts}){
 const {visible,audible}=emitters(unit,r.n,parts,options)
 const {world,sound}=r
 const direct={world,sound,beam:r.beam,jet:r.jet,spark:r.spark,shield:r.shield,line:r.line,glow:r.glow,cable:r.cable}
 const queue=Array.from({length:48+64+32+2},request)
 const cues=Array.from({length:128},()=>({type:'',at:0,name:'',mode:'',duration:0}))
 let pending=false,scoped=false,off=false,count=0,events=0,flash=false
 function enabled(name){return !scoped||visible(name)}
 const points=pointEffects(r,fx,enabled)
 function push(kind,name,k,color,width,length){
  if(count>=queue.length)throw Error('Studio emitter budget exceeded')
  const q=queue[count++]
  q.kind=kind;q.name=name;q.k=k;q.color=color;q.width=width;q.length=length
  return q
 }
 function beam(name,k,color,width,length,fire,axis,shrouded){
  if(k<=.001)return
  const q=push('beam',name,k,color,width,length)
  q.flash=fire;q.axis=axis;q.shrouded=shrouded
 }
 function spark(name,k,color,radius){if(k>.001)push('spark',name,k,color,radius)}
 function shield(name,k){if(k>0)push('shield',name,k)}
 function jet(name,k,color,length,mode){
  if(k>.001)push('jet',name,k,color,0,length).mode=mode
 }
 // Pilot corrections replace a score burn on this nozzle, including a
 // zero-pressure command on a boot that is now planted.
 r.trimJet=function(name,k,color,length,mode){
  if(!pending||off)return
  let found=false
  for(let i=0;i<count;i++){
   const q=queue[i]
   if(q.kind!=='jet'||q.name!==name)continue
   q.k=found||k<=.001?0:k
   q.color=color;q.length=length;q.mode=mode
   found=true
  }
  if(!found)jet(name,k,color,length,mode)
 }
 function cue(type,at,name,mode,duration){
  if(type==='gun')points.muzzle(name)
  if(!scoped)return sound(type,at,name,mode,duration)
  if(options.solid)return
  if(events>=cues.length)throw Error('Studio cue budget exceeded')
  const e=cues[events++]
  e.type=type;e.at=at;e.name=name;e.mode=mode;e.duration=duration
 }
 const capture={world:points.world,line:points.line,glow:points.glow,cable:points.cable,beam,spark,shield,jet,sound:cue}
 const dark={line:noop,glow:noop,cable:noop,beam:noop,spark:noop,shield:noop,jet:noop,sound:cue}
 function begin(clip,t,edited){
  const mounted=options.plates==null&&options.solid!=null
  scoped=!mounted&&(options.plates!=null||!!options.armOnly||!!options.side||!!options.kitJoints)
  // Explosion separates the geometry from the skeleton. An isolated solid
  // likewise no longer carries a complete optical assembly.
  off=options.clay||!options.showFX||options.explode>0||(scoped&&options.solid!=null)
  pending=scoped||off||edited
  if(!pending)return
  count=events=0
  flash=false
  r.destinyLight?.prepare()
  points.begin(clip,edited)
  Object.assign(r,off?dark:capture)
 }
 function ignition(p,k,color,size){
  // The shared flash originates at the middle of the pack. The lateral
  // blades have their own emitters even with the pack removed.
  const center=r.n.Pack.matrixWorld.elements
  if(p.x===center[12]&&p.y===center[13]&&p.z===center[14]){
   if(!enabled('Pack')||scoped&&options.side)return
   flash=true
  }
  fx.glow(p,k,color,size)
 }
 function refreshLight(light){
  // A weapon change can clear the light in the middle of the score.
  // Defer again before filtering so refresh emits each streak once.
  light.prepare()
  if(scoped){
   const wingL=visible('WingL'),wingR=visible('WingR')
   const edgeL=visible('BoomL'),edgeR=visible('BoomR')
   const wings=wingL||wingR,edges=edgeL||edgeR
   if(!wings&&!edges)return light.clear()
   const left=wingL||edgeL,right=wingR||edgeR
   light.filter(wings&&edges?null:wings?'O':'J',left&&right?'':left?'L':'R')
  }
  r.glow=ignition
  light.refresh()
  r.glow=direct.glow
 }
 function finish(){
  if(!pending)return
  pending=false
  Object.assign(r,direct)
  for(let i=0;i<events;i++){
   const e=cues[i]
   if(audible(e.type,e.name,e.mode))sound(e.type,e.at,e.name,e.mode,e.duration)
  }
  const light=r.destinyLight,trail=r.justiceTrail
  if(off){
   light?.clear()
   trail?.clear()
   r.fire=0
   return
  }
  for(let i=0;i<count;i++){
   const q=queue[i]
   if(!q.k||!enabled(q.name))continue
   switch(q.kind){
    case 'shield':fx.shield(q.name,q.k);break
    case 'jet':fx.jet(q.name,q.k,q.color,q.length,q.mode);break
    case 'spark':fx.spark(q.name,q.k,q.color,q.width);break
    case 'beam':fx.beam(q.name,q.k,q.color,q.width,q.length,q.flash,q.axis,q.shrouded);break
   }
   if(flashes.test(q.name))flash=true
  }
  points.flush()
  if(trail){
   if(enabled('BoomerangTip'))trail.refresh()
   else trail.clear()
  }
  if(light)refreshLight(light)
  if(scoped&&!flash)r.fire=0
 }
 return {begin,finish}
}

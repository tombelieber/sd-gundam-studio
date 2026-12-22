import {pilotAlias,pilotLoadout} from './pilot-loadout.js'
import {canCarry,handoff,independent,needsLanding,returnTime} from './pilot-handoff.js'

const guards={L:'guard',both:'dualSolidus',physical:'shieldLong'}
const maneuvers=new Set(['dash','arrival','flip'])

// Playback owns the only clock. Inputs can start a take or redirect its
// recovery, but never start a second timer for a repeat, lift or release.
export function pilotControl({unit,actions,play,storage,changed}){
 const clips=new Map(actions.map(a=>[a.id,a]))
 const rack=pilotLoadout(unit,actions,storage)
 const holster=clips.has('holster')?'holster':'stowed'
 const covers=Object.keys(guards).filter(side=>clips.has(guards[side]))
 const held={guard:new Set(),fire:new Set(),flight:new Set()}
 const state={rack,covers}
 let latched=false,queued=false,reverse=false,returning

 function reset(){
  for(const set of Object.values(held))set.clear()
  latched=queued=reverse=false
  returning=null
  Object.assign(state,{active:rack.ready,drawing:false,landing:false,parked:false,railTime:0,t:0,selected:rack.selected,cover:'L',stowed:false,
   guarding:false,flying:false,firing:false,emote:null})
  changed?.(state)
 }
 function start(id,t=0,backwards=false,firing=false){
  const previous=clips.get(state.active),next=clips.get(id)
  const plan=handoff(previous,next,state,holster)
  if(plan){
   // Redirect a pending return without restarting the gun or wing motion.
   if(!returning||plan.to!==returning.to||!plan.length||!returning.length)returning=plan
   Object.assign(returning,{id,t,backwards,firing})
   state.emote=null
   state.firing=false
   state.landing=state.flying&&(previous.id===holster||needsLanding(previous)||needsLanding(next))
   state.drawing=plan.drawing
   if(id===holster)state.stowed=state.parked&&canCarry(previous.id)
   else if(plan.drawing||needsLanding(next))state.stowed=false
   // A completed state has stopped the player's clock. Resume at the
   // exact sample before winding back, including on a zero-delta frame.
   if(previous.type==='state'&&state.t===previous.duration)play(previous.id,state.t)
   changed?.(state)
   return
  }
  if(id===state.active&&!state.firing&&independent(previous)&&state.t<=rack.readyAt)t=state.t
  begin(id,t,backwards,firing)
 }
 function begin(id,t,backwards,firing){
  const next=clips.get(id)
  returning=null
  reverse=backwards
  state.landing=backwards&&id==='flight'||state.flying&&needsLanding(next)
  if(needsLanding(next))state.stowed=false
  if(id===holster&&!backwards)state.stowed=state.parked
  state.active=id
  state.t=t
  state.firing=firing
  state.emote=next.type==='emote'?id:null
  play(id,t)
  changed?.(state)
 }
 const resting=()=>state.flying?'flight':state.parked?holster:rack.ready
 function recover(){
  const id=resting()
  const previous=clips.get(state.active)
  // Movement may cancel a pending gesture halfway through its approach.
  // Continue the same score from the current sample, without a fresh lift.
  if(returning&&id===previous.id){
   state.drawing=false
   state.stowed=state.parked
   start(id,state.t)
   return
  }
  // A compatible flying counter retains its wings. An independent score
  // finishes in neutral and must launch or stow again from the start.
  const aloft=id==='flight'&&previous.id!==holster&&!needsLanding(previous)&&!state.landing
  const carried=id===holster&&canCarry(previous.id)
  start(id,aloft?clips.get(id).duration:carried?state.railTime:0)
 }
 const guardId=()=>guards[state.cover]
 const raised=()=>{
  const clip=clips.get(guardId())
  return Math.min(clip.hero,clip.duration-1/60)
 }
 const canFire=()=>!state.guarding||(!state.parked&&state.cover!=='both'&&
  (state.selected==='rifle'||state.selected==='aegis'))
 function stopFire(){
  held.fire.clear()
  queued=false
 }
 function fire(){
  queued=false
  state.parked=state.stowed=false
  // The Legend score has its own single-hand counter and shield timing.
  const counter=state.guarding&&unit==='legend'
  const id=counter?'aegis':state.selected
  const at=counter?1:!state.firing&&state.active===id?state.t:0
  start(id,at,false,true)
 }
 function attack(){
  if(!canFire())return
  if(state.parked)draw()
  const lifting=state.guarding&&(state.active!==guardId()||state.t<raised())
  if(state.drawing||reverse&&state.active===holster||state.firing||lifting){
   queued=true
   changed?.(state)
  }else fire()
 }
 function drawn(){
  if(!state.drawing)return
  state.drawing=false
  if(queued&&!returning)fire()
 }
 function guard(on){
  stopFire()
  state.drawing=false
  state.guarding=on
  if(on){
   const id=guardId(),wasReturning=id===state.active
   const t=id==='guard'?clips.get(id).duration-state.t:state.t
   start(id,wasReturning?Math.min(t,raised()):0)
  }
  else if(returning||state.firing||!state.t)recover()
  else if(state.active==='guard')start('guard',clips.get('guard').duration-state.t)
  else start(guardId(),state.t,true)
 }
 function cycleCover(){
  if(covers.length<2)return
  state.cover=covers[(covers.indexOf(state.cover)+1)%covers.length]
  if(state.guarding)guard(true)
  else changed?.(state)
 }
 function flight(){
  const flying=latched||!!held.flight.size
  if(state.flying===flying)return
  state.flying=flying
  if(state.guarding||state.firing||maneuvers.has(state.active)&&!returning)changed?.(state)
  else if(flying)start('flight',reverse&&state.active==='flight'?state.t:0)
  else if(state.active==='flight'&&state.t){
   if(state.drawing)stopFire()
   state.drawing=false
   // The launch settles into a steady hover at this sample. Wind the
   // launch back from here instead of replaying several seconds of hover.
   start('flight',Math.min(state.t,2.07),true)
  }else recover()
 }
 function toggleFlight(){
  latched=!latched
  flight()
 }
 function hold(kind,source,down){
  const set=held[kind]
  if(down){
   if(kind==='fire'&&!canFire())return
   if(set.has(source))return
   set.add(source)
   if(set.size>1)return
  }else if(!set.delete(source)||set.size)return
  if(kind==='guard')guard(down)
  if(kind==='fire'&&down)attack()
  if(kind==='flight')flight()
 }
 function release(){
  held.guard.clear()
  held.flight.clear()
  stopFire()
  if(state.guarding)guard(false)
  else if(returning?.firing)recover()
  flight()
 }
 function disarm(){
  held.guard.clear()
  state.guarding=state.drawing=false
  stopFire()
 }
 function resumeFlight(){
  if(state.active!=='flight')recover()
  else if(returning)start('flight',state.t)
  else changed?.(state)
 }
 function draw(){
  state.parked=state.stowed=false
  if(state.flying){
   state.drawing=true
   resumeFlight()
  }else if(state.active===holster&&state.t)start(holster,state.t,true)
  else recover()
 }
 function stow(){
  disarm()
  if(state.parked)return draw()
  state.parked=true
  state.stowed=!needsLanding(clips.get(state.active))
  if(state.flying)resumeFlight()
  else start(holster,state.active===holster?state.t:0)
 }
 function select(key){
  const ok=key==='cycle'?rack.cycle():typeof key==='number'?rack.digit(key):rack.choose(key)
  if(!ok)return
  const interrupt=state.selected!==rack.selected||state.parked||state.emote
  state.selected=rack.selected
  if(state.parked&&!state.guarding){stow();return}
  state.parked=state.stowed=false
  if(!interrupt){changed?.(state);return}
  stopFire()
  if(state.guarding){
   if(state.firing)start(guardId(),raised())
   else changed?.(state)
  }else if(state.flying)resumeFlight()
  else recover()
 }
 function perform(input){
  const id=pilotAlias(input)
  if(!maneuvers.has(id)&&clips.get(id)?.type!=='emote')return false
  disarm()
  start(id)
  return true
 }
 function move(){
  if(state.emote||returning&&clips.get(returning.id).type==='emote')recover()
 }

 // Return null after play() changed the root's clip and clock. Otherwise
 // feed the sampled time back to the player (including a held pose).
 function sample(clip,next){
  const id=clip.id
  // Wait until the incoming hand or launch has settled before restoring
  // a temporarily suspended stow. The motion layer advances the same rail.
  if(!returning&&!reverse&&state.parked&&!state.stowed&&canCarry(id)&&next>=(id==='flight'?1.75:.23))state.stowed=true
  if(returning){
   const plan=returning
   const last=clip.duration-1e-7
   if(state.drawing){
    state.t=Math.min(last,plan.from)
    return state.t
   }
   plan.elapsed+=next-state.t
   if(plan.elapsed>=plan.length-1e-8){
    const at=plan.id===holster&&canCarry(id)?state.railTime:plan.t
    begin(plan.id,at,plan.backwards,plan.firing)
    return null
   }
   next=Math.min(last,returnTime(plan))
  }else if(reverse){
   next=state.t-(next-state.t)
   if(next<=0){
    state.t=0
    if(id===holster&&queued)fire()
    else recover()
    return null
   }
  }else if(state.guarding&&id===guardId()){
   const at=raised()
   // Paint one fully raised frame before the rifle inherits the left arm.
   if(queued&&state.t>=at){fire();return null}
   next=Math.min(next,at)
  }else if(!state.firing&&id===rack.ready&&rack.readyAt){
   next=Math.min(next,rack.readyAt)
  }else{
   const end=state.guarding&&id==='aegis'?2.49:clip.duration
   if(next>=end&&(state.firing||id!==resting())&&id!=='idle'){
    state.t=end
    if(state.firing&&(queued||held.fire.size)&&canFire())fire()
    else if(state.guarding)start(guardId(),raised())
    else recover()
    return null
   }
  }
  state.t=Math.max(0,Math.min(next,clip.duration))
  return state.t
 }
 reset()
 return {state,get pendingFire(){return !!(queued||returning?.firing)},
  get requested(){return returning?.id},reset,release,hold,attack,drawn,toggleFlight,cycleCover,stow,canFire,select,perform,move,sample,resting}
}

import {loadout} from './loadout.mjs'
import {EMOTE_BY_ID,emoteDuration,emoteWeightCurve} from '../arena/emote-poses.mjs'

// Seconds on the original animation tracks. Windows can share a clip without
// sharing a clock. A tap plays one window, holding repeats at the next recovery.
const single=hand=>({clip:'Crosslight',ready:0,draw:.64,rate:1.55,hits:[[.64,1.81]],pair:true,hand})
export const covers=['L','R','both']
export const sets={
 twin:{clip:'Crosslight',ready:0,draw:.64,rate:1.55,hits:[[.64,1.81],[2.12,3.43]],pair:true},
 linked:{clip:'Arrival',ready:6.06,draw:1.17,rate:1.15,hits:[[5.83,6.68]],pair:true},
 blades:{clip:'Rose',ready:.25,draw:.46,rate:1.25,hits:[[.31,1.56],[1.59,3.58]]},
 wings:{clip:'Aurora',ready:2.957,draw:.36,rate:1.72,hits:[[.57,5.48]]},
 waist:{clip:'Corona',ready:2.423,draw:.49,rate:1.4,hits:[[1.74,3.82]]},
 core:{clip:'Corona',ready:2.429,draw:.49,rate:1.4,hits:[[1.76,3.82]]},
 burst:{clip:'Corona',ready:2.555,draw:.64,rate:1.58,hits:[[.83,4.79]],pair:true},
 right:single('R'),
 left:single('L')
}
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
const approach=(x,y,step)=>x+clamp(y-x,-step,step)
export function pilot(){
 let id,rack,draw,armed,guarding,queued,strike,combo,clock,activeEmote
 let left,right
 let cover,flying,air,x,y,z,dx,dy,stride
 function reset(){
   rack=loadout()
   id=rack.selected
   cover='L'
   armed=true
   draw=1
   guarding=queued=flying=false
   strike=null
   activeEmote=null
   left=right=combo=clock=air=x=y=z=dx=dy=stride=0
 }
 reset()
 function cancel(){
   strike=null
   queued=false
   combo=0
 }
 function cancelEmote(){
   activeEmote=null
 }
 function emote(name){
   if(typeof name!=='string'||!Object.hasOwn(EMOTE_BY_ID,name))return
   cancel()
   guarding=false
   left=right=0
   activeEmote={id:name,elapsed:0,duration:emoteDuration(name)}
 }
 function switchTo(select){
   const last=rack.selected
   const next=select()
   if(!next)return
   cancelEmote()
   if(next!==last){
     cancel()
     if(sets[next].hand)cover=sets[next].hand==='R'?'L':'R'
   }
   armed=true
 }
 function choose(next){switchTo(()=>rack.choose(next))}
 function digit(number){switchTo(()=>rack.digit(number))}
 function cycleBank(){switchTo(rack.cycle)}
 function selectCover(next){
   if(!covers.includes(next)||cover===next)return
   if(guarding)cancel()
   cover=next
 }
 function cycleCover(){
   selectCover(covers[(covers.indexOf(cover)+1)%covers.length])
 }
 function guard(held){
   if(held)cancelEmote()
   if(held!==guarding)cancel()
   guarding=held
 }
 function releaseInputs(){
   guard(false)
   queued=false
   dx=dy=0
 }
 function equip(){
   cancelEmote()
   cancel()
   armed=!armed
 }
 function freeHand(){
   const hand=sets[id].hand
   return hand&&id===rack.selected&&armed&&draw===1&&cover!=='both'&&cover!==hand
 }
 function attack(){
   cancelEmote()
   if(guarding&&!freeHand())return
   armed=queued=true
 }
 function tick(dt,horizontal=0,vertical=0,repeat=false){
   clock+=dt
   const scale=Math.max(1,Math.hypot(horizontal,vertical))
   dx=horizontal/scale
   dy=vertical/scale
   air=approach(air,+flying,dt*2.6)
   const travel=dt*(.91+air*.64)
   x=clamp(x+dx*travel,-1,1)
   if(flying)y=clamp(y+dy*travel,-1,1)
   else{
     y=approach(y,0,dt*2.6)
     z=clamp(z+dy*travel,-1,1)
   }
   stride+=Math.hypot(dx,dy)*dt*8.8
   if(activeEmote){
     if(guarding||left||right||repeat||Math.hypot(horizontal,vertical)>.05)activeEmote=null
     else{
       activeEmote.elapsed+=dt
       if(activeEmote.elapsed>=activeEmote.duration)activeEmote=null
       else return
     }
   }
   // Each arm can change direction partway through a lift. Switching
   // sides leaves a deployed panel on the unchanged arm undisturbed.
   const speed=dt/.265
   left=approach(left,+(guarding&&cover!=='R'),speed)
   right=approach(right,+(guarding&&cover!=='L'),speed)
   if(guarding||left||right){
     const settled=left===+(cover!=='R')&&right===+(cover!=='L')
     if(guarding&&settled&&freeHand())play(dt,repeat)
     return
   }
   const target=armed&&rack.selected===id
   draw=approach(draw,+target,dt/sets[id].draw)
   if(!draw&&id!==rack.selected)id=rack.selected
   play(dt,repeat)
 }
 function play(dt,repeat){
   if(repeat&&armed&&!strike)queued=true
   if(strike){
     strike.t+=dt*sets[id].rate
     if(strike.t>=strike.end)strike=null
   }
   if(!strike&&queued&&draw===1&&id===rack.selected){
     const hits=sets[id].hits
     const [t,end]=hits[combo++%hits.length]
     strike={t,end}
     queued=false
   }
 }
 function frame(){
   const set=sets[id],shield=Math.max(left,right)
   const emoteId=activeEmote?activeEmote.id:null
   const emoteElapsed=activeEmote?activeEmote.elapsed:0
   const emoteDur=activeEmote?activeEmote.duration:0
   const emoteWeight=activeEmote?emoteWeightCurve(emoteElapsed,emoteDur):0
   const state={id,...rack.state(),cover,armed,draw,guarding,shield,panels:{L:left,R:right},clock,flying,air,x,y,z,dx,dy,stride,emote:emoteId,emoteElapsed,emoteDuration:emoteDur,emoteWeight}
   if(activeEmote)return {...state,phase:'emote',clip:'Float',t:0}
   // A guard can interrupt Arrival at any point. Hold its exact sample
   // until both forearms have returned to the interrupted pose.
   const arrivalTime=set.pair&&(draw<1||id==='linked')?4.10+clamp((draw-.24)/.76)*(id==='linked'?1.96:.77):undefined
   if(guarding||shield>0)return {...state,phase:'guard',arrivalTime,counter:strike?.t,clip:'Aegis',t:.74+.64*shield}
   if(strike)return {...state,phase:'attack',clip:set.clip,t:strike.t}
   if(!draw)return set.pair?{...state,phase:'stowed',clip:'Arrival',t:4.1}
     :{...state,phase:'stowed',clip:'Float',t:clock%4}
   if(draw<1){
     const phase=armed&&rack.selected===id?'draw':'stow'
     if(set.pair)return {...state,phase,clip:'Arrival',t:arrivalTime}
     return {...state,phase,clip:set.clip,t:set.ready*draw}
   }
   return {...state,phase:'ready',clip:set.clip,t:set.ready}
 }
 return {frame,reset,tick,attack,choose,digit,cycleBank,equip,selectCover,cycleCover,guard,releaseInputs,emote,cancelEmote,fly(){flying=!flying}}
}

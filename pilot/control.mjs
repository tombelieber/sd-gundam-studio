// Seconds on the original animation tracks. Windows can share a clip without
// sharing a clock. A tap plays one window, holding repeats at the next recovery.
const single=hand=>({clip:'Crosslight',ready:0,draw:.64,rate:1.55,hits:[[.64,1.81]],pair:true,hand})
export const covers=['L','R','both']
export const sets={
 twin:{clip:'Crosslight',ready:0,draw:.64,rate:1.55,hits:[[.64,1.81],[2.12,3.43]],pair:true},
 linked:{clip:'Arrival',ready:6.06,draw:1.17,rate:1.15,hits:[[5.83,6.68]],pair:true},
 blades:{clip:'Rose',ready:.25,draw:.46,rate:1.25,hits:[[.31,1.56],[1.59,3.58]]},
 wings:{clip:'Aurora',ready:.48,draw:.36,rate:1.72,hits:[[.57,5.48]]},
 waist:{clip:'Corona',ready:.31,draw:.49,rate:1.4,hits:[[1.74,3.82]]},
 core:{clip:'Corona',ready:.31,draw:.49,rate:1.4,hits:[[1.76,3.82]]},
 burst:{clip:'Corona',ready:0,draw:.64,rate:1.58,hits:[[.83,4.79]],pair:true},
 right:single('R'),
 left:single('L')
}
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
const approach=(x,y,step)=>x+clamp(y-x,-step,step)
export function pilot(){
 let id,selected,draw,armed,guarding,shield,queued,strike,combo,clock
 let cover,flying,air,x,y,z,dx,dy,stride
 function reset(){
   selected=id='twin'
   cover='L'
   armed=true
   draw=1
   guarding=queued=flying=false
   strike=null
   shield=combo=clock=air=x=y=z=dx=dy=stride=0
 }
 reset()
 function cancel(){
   strike=null
   queued=false
   combo=0
 }
 function choose(next){
   if(!Object.hasOwn(sets,next))return
   if(next!==selected){
     cancel()
     if(sets[next].hand)cover=sets[next].hand==='R'?'L':'R'
   }
   selected=next
   armed=true
 }
 function selectCover(next){
   if(!covers.includes(next)||cover===next)return
   if(guarding)cancel()
   cover=next
 }
 function cycleCover(){
   selectCover(covers[(covers.indexOf(cover)+1)%covers.length])
 }
 function guard(held){
   if(held!==guarding)cancel()
   guarding=held
 }
 function releaseInputs(){
   guard(false)
   queued=false
   dx=dy=0
 }
 function equip(){
   cancel()
   armed=!armed
 }
 function freeHand(){
   const hand=sets[id].hand
   return hand&&id===selected&&armed&&draw===1&&cover!=='both'&&cover!==hand
 }
 function attack(){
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
   shield=approach(shield,+guarding,dt*4.7)
   if(guarding||shield>0){
     if(guarding&&shield===1&&freeHand())play(dt,repeat)
     return
   }
   const target=armed&&selected===id
   draw=approach(draw,+target,dt/sets[id].draw)
   if(!draw&&id!==selected)id=selected
   play(dt,repeat)
 }
 function play(dt,repeat){
   if(repeat&&armed&&!strike)queued=true
   if(strike){
     strike.t+=dt*sets[id].rate
     if(strike.t>=strike.end)strike=null
   }
   if(!strike&&queued&&draw===1&&id===selected){
     const hits=sets[id].hits
     const [t,end]=hits[combo++%hits.length]
     strike={t,end}
     queued=false
   }
 }
 function frame(){
   const set=sets[id]
   const state={id,selected,cover,armed,draw,guarding,shield,clock,flying,air,x,y,z,dx,dy,stride}
   if(guarding||shield>0)return {...state,phase:'guard',counter:strike?.t,clip:'Aegis',t:.74+.64*shield}
   if(strike)return {...state,phase:'attack',clip:set.clip,t:strike.t}
   if(!draw)return set.pair?{...state,phase:'stowed',clip:'Arrival',t:4.1}
     :{...state,phase:'stowed',clip:'Float',t:clock%4}
   if(draw<1){
     const phase=armed&&selected===id?'draw':'stow'
     if(set.pair)return {...state,phase,clip:'Arrival',t:4.10+clamp((draw-.24)/.76)*(id==='linked'?1.96:.77)}
     return {...state,phase,clip:set.clip,t:set.ready*draw}
   }
   return {...state,phase:'ready',clip:set.clip,t:set.ready}
 }
 return {frame,reset,tick,attack,choose,equip,selectCover,cycleCover,guard,releaseInputs,fly(){flying=!flying}}
}

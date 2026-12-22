// The free-flight blend only spans poses that carry the same hardware.
// The other scores own the complete weapon / rack transfer. Their opening
// pose is neutral, but the last pose of a persistent state is not.
const upper=new Set(['rifle','vulcan','aegis'])
const docked=new Set(['flight','guard','shieldLong','dash','arrival','flip'])
export const canCarry=id=>docked.has(id)
export const independent=clip=>clip.type==='emote'||clip.type==='attack'&&!upper.has(clip.id)
export const needsLanding=clip=>independent(clip)||clip.id==='dualSolidus'

export function handoff(previous,next,state,holster){
 const {t,parked,flying,railTime}=state
 const id=previous.id,target=next.id
 if(id===target)return null
 // A trigger can arrive while the idle hand or shield is drawing. Keep
 // the exact current pose until the physical stock is back in that hand.
 const drawing=railTime>0&&(canCarry(id)||id==='idle')&&!canCarry(target)&&target!=='idle'&&target!==holster
 const supported=canCarry(id)||upper.has(id)
 const land=supported&&needsLanding(next)
 const settle=land&&flying?.38:0
 let to=0
 const own=independent(previous)
 if(id===holster){
  // Finish an interrupted latch before handing the parked rifle to a
  // compatible pose. Otherwise draw it back along the actual rail.
  if(parked&&canCarry(target))to=previous.duration
 }else if(id!=='dualSolidus'){
  // Upper-body actions can still carry an airborne wing pose. Lower
  // them first, even if the active clip is a rifle shot or a shield.
  if(!own&&!land&&!(supported&&target===holster)){
   return drawing?{from:t,to:t,elapsed:0,length:0,drawing}:null
  }
  if(id!=='flight'&&id!=='shieldLong'&&t>previous.duration*.5)to=previous.duration
 }
 const distance=Math.abs(to-t)
 if(distance<=(own?.05:.001)&&!settle&&!drawing)return null
 // The last three seconds of flight are the same hovering stance. Spend
 // most of the return on the powered approach and wing movement.
 const flight=id==='flight'
 const hover=flight?Math.max(0,t-2.07):0
 const coast=hover*.089
 // These takes already ease the grip and socket. A second easing curve
 // accelerates the rifle across the rider's back in just a few frames.
 const weapon=own&&previous.type==='attack'
 const rail=weapon||id===holster||id==='dualSolidus'
 let length=Math.max(settle,coast+(distance-hover)*.8)
 if(weapon)length=Math.min(2.5,distance*.8)
 else if(rail)length=distance
 else if(own)length=Math.min(.95,distance*.68)
 return {from:t,to,elapsed:0,length,hover,coast,rail,drawing}
}

export function returnTime(plan){
 const {from,to,elapsed,length,hover,coast}=plan
 if(elapsed<coast)return from-hover*elapsed/coast
 const k=(elapsed-coast)/(length-coast)
 return from-hover+(to-from+hover)*(plan.rail?k:k*k*(3-2*k))
}

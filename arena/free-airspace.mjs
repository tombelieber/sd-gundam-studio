import {marketContacts} from './shore-western-contacts.mjs'
import {housingPlan} from './estate-plan.mjs'
import {freeLimits,matchLimits} from './flight-limits.mjs'
import {arsenal} from './arsenal.mjs'

// Local, untimed sorties alone get this additional geometry. Do not register
// these static shells with chunk-layout, which would renumber damage IDs.
export function freeAirspace() {
  const range=Math.max(...arsenal.map(w=>w?.range??0))
  const {x,z}=freeLimits
  const shells=[]
  let firstX=Infinity,top=-Infinity
  function register(cx,cz,w,d,base,h,angle,tint,trim) {
    // The three quality levels share the body. Small roof vents and trim
    // are omitted at low detail and carry no collision.
    if(trim || Math.abs(cx)<matchLimits.x) return
    const u=Math.cos(angle),v=Math.sin(angle)
    const hw=(Math.abs(u*w)+Math.abs(v*d))*.5
    const hd=(Math.abs(v*w)+Math.abs(u*d))*.5
    if(Math.abs(cx)-hw>x+range || Math.abs(cz)-hd>z+range) return
    shells.push({x:cx,z:cz,w,d,base,h,u,v,hw,hd})
    firstX=Math.min(firstX,Math.abs(cx)-hw)
    top=Math.max(top,h)
  }
  housingPlan(register,null,{x:x+range+32,z:z+range+32})
  for(const block of marketContacts)register(...block)
  return {...freeLimits,shells,firstX,top}
}

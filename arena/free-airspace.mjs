import { peakHomes } from './peak-homes.mjs'
import { peakSurfaces } from './peak-surface.mjs'
import {northPointCutwaters} from './shore-north-point-cutwaters.mjs'
import {northPointBearings} from './shore-north-point-bearings.mjs'
import {eastContacts} from './roads-east.mjs'
import {fortressContacts} from './roads-shelter.mjs'
import {northPointSpan} from './north-point-span.mjs'
import {northPointPiers,northPointRooms} from './shore-north-point-data.mjs'
import {marketContacts} from './shore-western-contacts.mjs'
import {housingPlan} from './estate-plan.mjs'
import {freeLimits,matchLimits,nearSummit} from './flight-limits.mjs'
import {arsenal} from './arsenal.mjs'
import {bindDistricts} from './chunk-layout.mjs'

// Bind the extra free-flight geometry without renumbering the match map.
export function freeAirspace() {
  const range=Math.max(...arsenal.map(w=>w?.range??0))
  const {x,z}=freeLimits
  const shells=[],southern=[]
  let firstX=Infinity,firstZ=Infinity,top=-Infinity
  function register(cx,cz,w,d,base,h,angle,tint,trim,post=false) {
    // The three quality levels share the body. Small roof vents and trim
    // are omitted at low detail and carry no collision.
    if(trim || (Math.abs(cx)<matchLimits.x&&cz<z-32)) return
    const u=Math.cos(angle),v=Math.sin(angle)
    const hw=(Math.abs(u*w)+Math.abs(v*d))*.5
    const hd=(Math.abs(v*w)+Math.abs(u*d))*.5
    if(Math.abs(cx)<matchLimits.x) {
      if(!nearSummit(cx,cz,hw,hd,range))return
      southern.push({x:cx,z:cz,w,d,base,h,u,v,hw,hd})
      firstZ=Math.min(firstZ,cz-hd)
      top=Math.max(top,h)
      return
    }
    if(Math.abs(cx)-hw>x+range || Math.abs(cz)-hd>z+range) return
    shells.push({x:cx,z:cz,w,d,base,h,u,v,hw,hd,post})
    firstX=Math.min(firstX,Math.abs(cx)-hw)
    top=Math.max(top,h)
  }
  housingPlan(register,null,{x:x+range+32,z:freeLimits.south+range+32})
  for(const block of marketContacts)register(...block)
  for(const r of northPointRooms)register(r.x,r.z,r.w,r.d,r.base,r.h,r.angle)

  // The widened heads and narrow approaches leave two real cutouts per pier.
  // Keep the rendered ring intact where it extends across the flight limit.
  function registerHull({id,base,h,outline, peak = false, peakHomes = false,deck=false}) {
    let left=Infinity,right=-Infinity,north=Infinity,south=-Infinity
    for(const [x,z] of outline) {
      left=Math.min(left,x)
      right=Math.max(right,x)
      north=Math.min(north,z)
      south=Math.max(south,z)
    }
    const hw=(right-left)/2,hd=(south-north)/2
    if (peak || peakHomes) {
      southern.push({ peak, peakHomes, x: left + hw, z: north + hd, hw, hd, w: 2 * hw, d: 2 * hd, base, h, outline })
      firstZ = Math.min(firstZ, north)
      top = Math.max(top, h)
      return
    }
    shells.push({pier:id,x:left+hw,z:north+hd,hw,hd,w:2*hw,d:2*hd,base,h,outline,deck})
    firstX=Math.min(firstX,Math.max(0,left,-right))
    top=Math.max(top,h)
  }
  // The quay apron is at −1. Its enclosed skirt continues to the pile
  // foot, including the rounded nose beyond the raster coastline.
  for(const pier of northPointPiers)registerHull({...pier,base:-3.25})
  for(const foot of northPointCutwaters())registerHull(foot)
  // Continue the measured shafts through the water. The road mesher's
  // apron datum (−1) is above the surface of the open channel (−3).
  function registerPost(x,z,w,d,base,h,angle) {
    register(x,z,w,d,Math.min(base,-3.6),h,angle,null,false,true)
  }
  const plate=b=>registerHull({...b,deck:true})
  const span=northPointSpan(plate,registerPost)
  for(const b of northPointBearings())register(b.x,b.z,b.w,b.d,b.base,b.h,b.angle)
  eastContacts(plate,(...args)=>register(...args,null,false,true),x+range)
  fortressContacts(registerHull)
  peakSurfaces((part) => registerHull({ ...part, peak: true }))
  peakHomes((part) => registerHull({ ...part, peakHomes: true }))
  const peakStart=shells.length
  shells.push(...southern)
  bindDistricts(shells)
  return {...freeLimits,shells,firstX,firstZ,peakStart,top,span}
}

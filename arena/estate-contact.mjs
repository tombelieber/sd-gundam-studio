import {covers,contact} from './pier-contact.mjs'
import {entry} from './destruction.mjs'

// Evaluate the surveyed rectangle in its own frame to leave
// diagonal streets open. The broad phase is padded
// for a footprint aligned with the narrower local axes.
function contains(b,x,z,pad) {
  const dx=x-b.x,dz=z-b.z
  if (Math.abs(dx)>b.hw+Math.SQRT2*pad || Math.abs(dz)>b.hd+Math.SQRT2*pad) return false
  if (b.outline) return covers(b.outline,x,z,pad)
  return Math.abs(dx*b.u+dz*b.v)<=b.w/2+pad &&
    Math.abs(dz*b.u-dx*b.v)<=b.d/2+pad
}

export function localBuildings(region,x,z,pad,out) {
  if (Math.abs(x)+Math.SQRT2*pad<region.firstX) return
  for (const b of region.shells) if (contains(b,x,z,pad)) out.push(b)
}

export function estateFloor(region,x,z,pad,y,height,top) {
  if (Math.abs(x)+Math.SQRT2*pad<region.firstX || top>=region.top) return top
  for (const b of region.shells) {
    if (b.h<=top || y+height<=b.base+1e-6 || (height===0&&y<b.h-1e-6)) continue
    if (contains(b,x,z,pad)) top=b.h
  }
  return top
}

export function estateCeiling(region,x,z,pad,y,limit) {
  if (Math.abs(x)+Math.SQRT2*pad<region.firstX || y>=region.top) return limit
  for (const b of region.shells) {
    if (b.base>=y+3.2-1e-6 && b.base<limit && contains(b,x,z,pad)) limit=b.base
  }
  return limit
}

export function estateHit(region,a,end,pad,best) {
  const left=Math.min(a.x,end.x)-Math.SQRT2*pad,right=Math.max(a.x,end.x)+Math.SQRT2*pad
  const low=Math.min(a.y,end.y)-pad
  if ((left>-region.firstX&&right<region.firstX)||low>region.top) return best
  const hi=Math.max(a.y,end.y)+pad
  const north=Math.min(a.z,end.z)-Math.SQRT2*pad,south=Math.max(a.z,end.z)+Math.SQRT2*pad
  const dx=end.x-a.x,dz=end.z-a.z
  for (const b of region.shells) {
    if (b.h<low || b.base>hi || b.x+b.hw<left || b.x-b.hw>right || b.z+b.hd<north || b.z-b.hd>south) continue
    if (b.outline) {
      best=Math.min(best,contact(b.outline,b.base,b.h,a,end,pad))
      continue
    }
    const x=a.x-b.x,z=a.z-b.z
    const origin={x:b.x+x*b.u+z*b.v,y:a.y,z:b.z+z*b.u-x*b.v}
    best=Math.min(best,entry(origin,dx*b.u+dz*b.v,end.y-a.y,dz*b.u-dx*b.v,b,b.base,pad))
  }
  return best
}

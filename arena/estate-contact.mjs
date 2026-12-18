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

// Keep the central arena and the harbour clear of the highland
// contact loop. A shot crossing both areas still tests both sets.
function start(region,x,z,pad) {
  if (Math.abs(x)+Math.SQRT2*pad>=region.firstX)return 0
  return z+Math.SQRT2*pad>=region.firstZ?region.peakStart:region.shells.length
}

export function localBuildings(region,x,z,pad,out) {
  for(let i=start(region,x,z,pad);i<region.shells.length;i++){
    const b=region.shells[i]
    if (b.peak && !region.peak) continue
    if (b.peakHomes && !region.peakHomes) continue
    if(contains(b,x,z,pad))out.push(b)
  }
}

export function estateHasAbove(region,x,z,pad,low) {
  if (region.top<=low) return false
  for(let i=start(region,x,z,pad);i<region.shells.length;i++){
    const b=region.shells[i]
    if (b.peak && !region.peak) continue
    if (b.peakHomes && !region.peakHomes) continue
    if (b.h>low && contains(b,x,z,pad)) return true
  }
  return false
}

export function estateFloor(region,x,z,pad,y,height,top) {
  if (top>=region.top) return top
  for(let i=start(region,x,z,pad);i<region.shells.length;i++){
    const b=region.shells[i]
    if (b.peak && !region.peak) continue
    if (b.peakHomes && !region.peakHomes) continue
    if (b.h<=top || y+height<=b.base+1e-6 || (height===0&&y<b.h-1e-6)) continue
    if (contains(b,x,z,pad)) top=b.h
  }
  return top
}

export function estateCeiling(region,x,z,pad,y,limit) {
  if (y>=region.top) return limit
  for(let i=start(region,x,z,pad);i<region.shells.length;i++){
    const b=region.shells[i]
    if (b.peak && !region.peak) continue
    if (b.peakHomes && !region.peakHomes) continue
    if (b.base>=y+3.2-1e-6 && b.base<limit && contains(b,x,z,pad)) limit=b.base
  }
  return limit
}

const hitOrigin={x:0,y:0,z:0}

export function estateHit(region,a,end,pad,best) {
  const left=Math.min(a.x,end.x)-Math.SQRT2*pad,right=Math.max(a.x,end.x)+Math.SQRT2*pad
  const low=Math.min(a.y,end.y)-pad
  if (low>region.top) return best
  const hi=Math.max(a.y,end.y)+pad
  const north=Math.min(a.z,end.z)-Math.SQRT2*pad,south=Math.max(a.z,end.z)+Math.SQRT2*pad
  const dx=end.x-a.x,dz=end.z-a.z
  const first=start(region,Math.max(-left,right),south,0)
  for(let i=first;i<region.shells.length;i++){
    const b=region.shells[i]
    if (b.peak && !region.peak) continue
    if (b.peakHomes && !region.peakHomes) continue
    if (b.h<low || b.base>hi || b.x+b.hw<left || b.x-b.hw>right || b.z+b.hd<north || b.z-b.hd>south) continue
    if (b.outline) {
      best=Math.min(best,contact(b.outline,b.base,b.h,a,end,pad))
      continue
    }
    const x=a.x-b.x,z=a.z-b.z
    hitOrigin.x=b.x+x*b.u+z*b.v
    hitOrigin.y=a.y
    hitOrigin.z=b.z+z*b.u-x*b.v
    best=Math.min(best,entry(hitOrigin,dx*b.u+dz*b.v,end.y-a.y,dz*b.u-dx*b.v,b,b.base,pad))
  }
  return best
}

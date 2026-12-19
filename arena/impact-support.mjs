import { channels } from './impact-channel.mjs'

const lostSections=new WeakMap()

// Project the union of finite bores onto the paths carrying the floor.
// Evaluate only when a previously intact section fails or its shape changes.
// A narrow rail hole leaves the surrounding columns standing. Off-centre
// and vertical shots also remove less bearing than a transverse cut.
export function survivingFraction(c,list,footprint=c) {
  if (!list) return 0
  const cuts=channels(c,list)
  const x0=Math.max(c.x-c.w/2,footprint.x-footprint.w/2), z0=Math.max(c.z-c.d/2,footprint.z-footprint.d/2)
  const w=Math.min(c.x+c.w/2,footprint.x+footprint.w/2)-x0
  const d=Math.min(c.z+c.d/2,footprint.z+footprint.d/2)-z0
  if (w<=0 || d<=0) return 0
  let lost=0
  const n=7
  for (let i=0;i<n;i++) for (let j=0;j<n;j++) {
    const x=x0+w*((i+.5)/n), z=z0+d*((j+.5)/n)
    for (const a of cuts) {
      if (!a.through) continue
      const u=x-a.x, v=z-a.z, lateral=a.dx*a.dx+a.dz*a.dz
      const t=lateral<1e-6 ? 0 : Math.max(0,Math.min(a.span,(u*a.dx+v*a.dz)/lateral))
      if ((u-t*a.dx)**2+(v-t*a.dz)**2<a.radius*a.radius) {
        lost++
        break
      }
    }
  }
  return 1-lost/(n*n)
}

export function sectionLost(c,list) {
  if (!list) return true
  const cached=lostSections.get(list)
  if (cached!==undefined) return cached
  const broken=survivingFraction(c,list)<.5
  lostSections.set(list,broken)
  return broken
}

// The same missing section that admits a projectile also removes support.
// The footprint still bears weight if the body cannot fit through the hole.
export function piercedAt(c,list,x,y,z,pad=0) {
  if (!list) return false
  for (const a of channels(c,list)) {
    if (!a.through || a.radius<=pad) continue
    const u=x-a.x,v=y-a.y,w=z-a.z
    const h=u*a.dx+v*a.dy+w*a.dz
    if (h<-.25 || h>a.depth+.15) continue
    if (u*u+v*v+w*w-h*h<(a.radius-pad)**2) return true
  }
  return false
}

// Look across the actual deck normal at the station of the strike, not the
// axis-aligned bounds of the entire flyover. With both edge girders lost
// the isolated span releases under gravity even before its last HP.
export function severed(c,list) {
  if (!list) return false
  if(c.kind==='support') return sectionLost(c,list)
  if(c.subkind==='lamp' || c.subkind==='signal') {
    return channels(c,list).some(a=>a.through && piercedAt(c,list,c.x,a.y,c.z,.045))
  }
  if (c.kind!=='bridge' || !c.segments) return false
  for (const a of channels(c,list)) {
    if (!a.through) continue
    for (const s of c.segments) {
      const k=Math.max(0,Math.min(1,((a.x-s.x)*s.dx+(a.z-s.z)*s.dz)*s.inv))
      const x=s.x+k*s.dx,z=s.z+k*s.dz,y=s.y+k*s.dy
      const f=Math.sqrt(s.inv)*s.r*.85
      if (piercedAt(c,list,x,y,z) &&
          piercedAt(c,list,x+s.dz*f,y,z-s.dx*f) &&
          piercedAt(c,list,x-s.dz*f,y,z+s.dx*f)) return true
    }
  }
  return false
}

const responses = new WeakMap()
const clamp = x=>Math.min(1,Math.max(-1,x))

// Moments in the local frame of a hull or chassis. Flooding comes from
// open area at the waterline. A roof strike alone adds no water weight.
export function reaction(c,list) {
  if (!list) return
  let result=responses.get(list)
  if (result) return result
  let mass=0,x=0,z=0,water=0,low=0
  for (const a of channels(c,list)) {
    const r=a.radius
    const area=r*r
    const sill=Math.min(a.y,a.y+a.dy*Math.min(a.span,a.depth))-r
    const wet=a.through ? clamp(Math.max(0,(.09-sill)/r)) : 0
    const loss=area*(c.kind==='boat' ? .12+wet : 1)
    x+=loss*clamp(2*a.x/c.w)
    z+=loss*clamp(2*a.z/c.d)
    mass+=loss
    water+=area*wet
    low+=area*Math.max(0,clamp(1-sill/(c.h*.45)))
  }
  const roll=-x/Math.max(.0001,mass), pitch=z/Math.max(.0001,mass)
  const flood=clamp(21*water/(c.w*c.h))
  const sag=clamp(4*low/(c.w*c.h))
  const boat=c.kind==='boat'
  const load=boat ? flood : sag
  result={roll,pitch,flood,sag,
    list:roll*load*(boat?.26:.14),
    trim:pitch*load*(boat?.16:.08),
    sink:load*c.h*(boat?.19:.06)}
  responses.set(list,result)
  return result
}

// An unsupported body falls from rest. Use the same acceleration as the
// detached wall and glass integrator. Clamp travel at the first lower deck.
export const gravity=19.6
export function descent(height,elapsed) {
  return Math.min(height,.5*gravity*Math.max(0,elapsed)**2)
}

// Centiseconds on the room clock. A negative stamp retains the original
// route position of a wreck restored after the room went to sleep.
export function hitTime(row,now) {
  const stamp=row?.[3]
  return stamp==null ? now : (stamp<0 ? -stamp-1 : stamp)*.01
}

export function sinceHit(row,now) {
  return row?.[3]<0 ? Infinity : Math.max(0,now-hitTime(row,now))
}

export function capsize(rotation,yaw,tilt,side,fraction) {
  const pitch=tilt ? Math.sign(tilt.pitch||1)*(.16+.38*Math.abs(tilt.pitch)) : .45
  const roll=tilt ? (Math.sign(tilt.roll)||side)*(.31+.52*Math.abs(tilt.roll)) : side*.65
  rotation.set(pitch*fraction,yaw,roll*fraction,'YXZ')
}

// Solo and shared games must both wait for the pilot to clear a repair.
export function pilotInsideChunk(players, chunk) {
  if (!players?.length || !chunk) return false
  const hw = chunk.w * 0.5 + 1.25
  const hd = chunk.d * 0.5 + 1.25
  const loY = (chunk.plinth ?? chunk.y - chunk.h * 0.5) - 0.2
  const hiY = chunk.y + chunk.h * 0.5 + 0.2
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    if (!p || p.vacant || !(p.hp > 0)) continue
    if (Math.abs(p.x - chunk.x) <= hw && Math.abs(p.z - chunk.z) <= hd &&
        p.y + 3.2 > loY && p.y < hiY) {
      return true
    }
  }
  return false
}

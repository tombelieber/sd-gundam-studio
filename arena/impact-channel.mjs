import { gridForId } from './chunk-layout.mjs'
import { sections, profileTime } from './impact-profiles.mjs'
import { deckSpan } from './impact-deck.mjs'

// The same quantized cut is used by server traces, client prediction and the
// facade shader. One entry is six bytes: local XYZ (7 each), azimuth (8),
// elevation (7), weapon (4) and deposited energy (8). Zero is never a cut.
export const MAX_CHANNELS = 4
const turn = Math.PI * 2, scale = 2 ** 40
const decoded = new WeakMap()
const frames = new WeakMap()
const clamp = t => Math.min(1, Math.max(0, t))
const bottom = c => c.plinth ?? c.y - c.h / 2
const unit = t => Math.round(127 * clamp(t))

function frame(c) {
  if (!c.dynamic || (c.x===0 && c.y===c.h/2 && c.z===0)) return c
  let local=frames.get(c)
  if (!local) {
    local={...c,x:0,y:c.h/2,z:0}
    frames.set(c,local)
  }
  return local
}

export function validChannels(list) {
  return Array.isArray(list) && list.length > 0 && list.length <= MAX_CHANNELS &&
    list.every(n => Number.isSafeInteger(n) && n >= scale && n < 256 * scale &&
      (Math.floor(n / 2 ** 36) & 15) >= 1 && (Math.floor(n / 2 ** 36) & 15) <= 10)
}

function pack(c, p, axis, weapon, energy) {
  const x = unit((p.x - c.x) / c.w + .5)
  const y = unit((p.y - bottom(c)) / (c.y + c.h / 2 - bottom(c)))
  const z = unit((p.z - c.z) / c.d + .5)
  const yaw = Math.round(Math.atan2(axis.dx, axis.dz) * 256 / turn) & 255
  const pitch = Math.round(Math.atan2(axis.dy, Math.hypot(axis.dx, axis.dz)) * 126 / Math.PI) + 63
  return x + y * 128 + z * 16384 + yaw * 2 ** 21 + pitch * 2 ** 29 +
    weapon * 2 ** 36 + Math.min(255, Math.max(1, Math.round(energy))) * scale
}

function extent(p, d, low, high) {
  return Math.abs(d) < 1e-6 ? Infinity : ((d > 0 ? high : low) - p) / d
}

// Rotated footprints consist of short overlapping survey strips. The last
// strip often ends well before the grid boundary, especially at a corner.
function solidSpan(c,x,y,z,dx,dy,dz,limit) {
  if (c.segments) return deckSpan(c.segments,x,y,z,dx,dy,dz,limit)
  const grid=gridForId(c.id), slabs=grid?.slabs
  const profile=sections[grid?.landmark?.key]
  if(profile) {
    const back=profileTime(profile,x+dx*limit,y+dy*limit,z+dz*limit,-dx,-dy,-dz,0,limit)
    if(Number.isFinite(back)) limit=Math.max(.1,limit-back)
  }
  if (!slabs) return limit
  let far = 0
  for (const box of slabs) {
    const u = x-box.x, v = z-box.z, w = box.w/2, d = box.d/2
    if ((Math.abs(dx)<1e-6 && Math.abs(u)>w) || (Math.abs(dz)<1e-6 && Math.abs(v)>d)) continue
    const lo = Math.max(0,-extent(u,-dx,-w,w),-extent(v,-dz,-d,d))
    const hi = Math.min(limit,extent(u,dx,-w,w),extent(v,dz,-d,d))
    if (lo < hi) far = Math.max(far,hi)
  }
  return far || limit
}

function unpack(c, n) {
  const x = c.x + ((n & 127) / 127 - .5) * c.w
  const y = bottom(c) + ((n >> 7) & 127) / 127 * (c.y + c.h / 2 - bottom(c))
  const z = c.z + (((n >> 14) & 127) / 127 - .5) * c.d
  const yaw = ((n >> 21) & 255) * turn / 256
  const pitch = ((Math.floor(n / 2 ** 29) & 127) - 63) * Math.PI / 126
  const dx = Math.sin(yaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.cos(yaw) * Math.cos(pitch)
  const energy = Math.floor(n / scale), weapon = Math.floor(n / 2 ** 36) & 15
  const bound = Math.max(.1, Math.min(extent(x, dx, c.x - c.w/2, c.x + c.w/2),
    extent(y, dy, bottom(c), c.y + c.h/2), extent(z, dz, c.z - c.d/2, c.z + c.d/2)))
  const span = solidSpan(c,x,y,z,dx,dy,dz,bound)
  const sheet = c.dynamic || c.kind==='furniture' || c.kind==='support'
  const deck = c.kind==='bridge'
  // A skin can be holed long before the load-bearing frame fails. Pavement
  // rests directly on terrain and always retains the bottom of its crater.
  const through = !c.crater && (energy >= c.hp || (sheet && energy>=16) ||
    (deck && energy>=Math.min(c.hp,42) && Math.abs(dy)>.25))
  const f = Math.min(1, energy / c.hp)
  // A rail concentrates its momentum deep inside the wall. Converging beams
  // heat a wider pool. A blast ejects material near the mouth of the cut.
  const rail = weapon === 7, blast = weapon === 3
  const spread = rail ? 1.13 : blast ? 2.95 : weapon === 4 ? 3.55 :
    weapon === 8 ? 3.14 : weapon === 6 ? 2.89 : weapon === 5 ? 2.38 : 2.22
  const size = sheet ? Math.min(1,c.h*.165,c.w*.24,c.d*.16) : deck ? .56 : c.crater ? .64 : 1
  const radius = size*(.12 + spread * f ** (rail ? .82 : .76))
  const depth = through ? (deck ? span+.08 : bound+.22) :
    Math.max(.01,span * Math.min(.97, f ** (rail ? .46 : blast ? 1.28 : .83)))
  return {x,y,z,dx,dy,dz,weapon,energy,through,radius,depth,span}
}

export function channels(c, list) {
  let result = decoded.get(list)
  if (!result) {
    result = list.map(n => unpack(frame(c),n))
    decoded.set(list,result)
  }
  return result
}

// A following round can arrive at the recessed end of a prior cut. Project
// back onto its axis, preserving the entry point as the floor retreats.
export function cutChannel(c, list, from, hit, weapon, power, breaking) {
  if (c.dynamic) {
    from=hit.localFrom
    hit=hit.localHit
    if (!from || !hit) return list
    c=frame(c)
  }
  const next = list ? list.slice() : []
  const d = {dx:hit.x-from.x, dy:hit.y-from.y, dz:hit.z-from.z}
  const len = Math.hypot(d.dx,d.dy,d.dz)
  if (!(len > 0)) return list
  let best = -1, nearest = Infinity, faint = 0
  const prior = list && channels(c,list)
  for (let i = 0; i < next.length; i++) {
    const a = prior[i]
    if ((prior[faint].through && !a.through) ||
       (prior[faint].through===a.through && a.energy < prior[faint].energy)) faint = i
    const x = hit.x-a.x, y = hit.y-a.y, z = hit.z-a.z
    const along = x*a.dx + y*a.dy + z*a.dz
    const lateral = Math.hypot(x-along*a.dx, y-along*a.dy, z-along*a.dz)
    const parallel = (d.dx*a.dx + d.dy*a.dy + d.dz*a.dz)/len
    if (parallel > .88 && along >= -.55 && along <= a.depth+.55 &&
        lateral < Math.min(1.25, .32+a.radius*.79) && lateral < nearest &&
        (!a.through || c.kind==='bridge' || c.dynamic || c.staticProp)) {
      nearest = lateral
      best = i
    }
  }
  if (best >= 0) {
    const a = prior[best]
    next[best] = pack(c,a,a,power >= a.energy ? weapon : a.weapon,
      breaking && next.length===1 ? c.hp : a.energy+power)
  } else {
    if (next.length === MAX_CHANNELS) {
      // Never restore an open lane to make space for a new one.
      if (prior[faint].through) {
        // All slots are already open. Keep every existing firing line.
        // Fold additional wear into the nearest edge, never erase all
        // four holes or remove the whole cell solely due to a list cap.
        const a=prior.reduce((best,cut)=>{
          const dist=p=>(p.x-hit.x)**2+(p.y-hit.y)**2+(p.z-hit.z)**2
          return dist(cut)<dist(best) ? cut : best
        })
        next[prior.indexOf(a)]=pack(c,a,a,a.weapon,a.energy+power)
        return next
      }
      next.splice(faint,1)
    }
    next.push(pack(c,hit,d,weapon,breaking && !next.length ? c.hp : Math.min(power,c.hp)))
  }
  return next
}

export function repairChannels(list, remaining, damage) {
  if (!list) return
  // Subtracting the absolute repair gives the same result when many steps
  // are applied in one pass after an empty room wakes up.
  return list.map(n => n % scale + Math.max(1, Math.min(damage,Math.floor(n / scale)) - damage + remaining) * scale)
}

// First solid point of a ray inside a clipped collision slab minus the
// union of finite cylindrical channels. Resolve overlaps in either order.
export function strikeTime(cuts, a, dx, dy, dz, enter, exit, pad) {
  let t = enter
  for (let pass = 0; pass < cuts.length; pass++) {
    const at = t
    for (const cut of cuts) {
      const r = cut.radius - pad
      if (r <= 0) continue
      const x = a.x + dx*t - cut.x, y = a.y + dy*t - cut.y, z = a.z + dz*t - cut.z
      const h = x*cut.dx + y*cut.dy + z*cut.dz
      const v = dx*cut.dx + dy*cut.dy + dz*cut.dz
      const end = cut.depth + (cut.through ? pad : -pad)
      const start = -1.25-pad
      if (h < start || h > end+1e-7) continue
      const rr = x*x+y*y+z*z - h*h - r*r
      if (rr > 1e-7) continue
      const slope = dx*dx+dy*dy+dz*dz - v*v
      const b = x*dx+y*dy+z*dz - h*v
      const wall = slope < 1e-12 ? Infinity : (Math.sqrt(Math.max(0,b*b-slope*rr))-b)/slope
      const cap = v > 0 ? (end-h)/v : v < 0 ? (start-h)/v : Infinity
      const move = Math.min(wall, cap)
      if (move > 1e-10) t += move
      if (t > exit+1e-10) return Infinity
    }
    if (t === at) break
  }
  return t
}

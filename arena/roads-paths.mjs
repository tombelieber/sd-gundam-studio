import { terrainHeight } from './terrain-height.mjs'

const clamp = n => Math.min(1,Math.max(0,n))
const mix = (a,b,t) => a + t * (b-a)
const key = (x,z) => Math.round(x*10)*20000 + Math.round(z*10)
const distance = ([x,z],[s,t]) => Math.hypot(x-s,z-t)
const clearance = [0,1.48,2.62,3.75]

// Tie each bridge end to its neighbouring ways before adding support piers.
// Where a flyover returns to the surface, taper it into the connecting street.
function junctions(roadLines) {
  const heights = new Map()
  for (const {points,layer,fromGround,toGround} of roadLines) {
    if (!layer) continue
    if (fromGround) heights.set(key(...points[0]),0)
    if (toGround) heights.set(key(...points[points.length-1]),0)
    for (const pt of [points[0],points[points.length-1]]) {
      const k = key(pt[0],pt[1])
      heights.set(k, Math.min(heights.get(k) ?? Infinity, clearance[layer]))
    }
  }
  return heights
}

function section({points,layer,width},junction) {
  const last = points.length - 1
  const h = clearance[layer]
  const begin = junction.get(key(...points[0]))
  const end = junction.get(key(...points[last]))
  let length = 0
  for (let i=1; i<=last; ++i) length+=distance(points[i],points[i-1])
  const path = []
  function sample(x,z,s) {
    let lift = h
    if (h) {
      const ramp = Math.min(22,length/2)
      lift = Math.min(mix(begin,h,clamp(s/ramp)),mix(end,h,clamp((length-s)/ramp)))
      // No steep little hills at a short junction between two flat streets.
      lift = Math.min(lift,Math.max(begin,end) + length*.06)
    }
    const ground = terrainHeight(x,z)
    path.push({x,z,s,y:ground + .048 + lift,ground})
  }
  let s = 0
  sample(...points[0],s)
  for (let i=1; i<=last; ++i) {
    const [ax,az] = points[i-1], [bx,bz] = points[i]
    const d = distance(points[i-1],points[i])
    const slope = path[path.length-1].ground > -1 ||
      terrainHeight(bx,bz)>-1 || (d>4 && terrainHeight((ax+bx)/2,(az+bz)/2)>-1)
    const steps = Math.ceil(d/(slope ? 2.5 : h ? 6 : 32))
    for (let j=1; j<=steps; ++j) {
      const t = j/steps
      sample(mix(ax,bx,t),mix(az,bz,t),s+d*t)
    }
    s += d
  }

  // Bisect turns at a shared ribbon edge so adjacent sections do not split.
  for (let i=0; i<path.length; ++i) {
    const p=path[i], a=path[i-1] ?? p, b=path[i+1] ?? p
    const u=p.s-a.s || 1, v=b.s-p.s || 1
    const nx=(p.z-a.z)/u+(b.z-p.z)/v, nz=(a.x-p.x)/u+(p.x-b.x)/v
    const div = Math.max(1.35,Math.hypot(nx,nz))
    const miter = (!i || i===path.length-1) ? 1 : 2 / (div*div)
    p.dx = miter*nx*width*.5
    p.dz = miter*nz*width*.5
  }
  return {path,length}
}

export function streetNetwork(roadLines) {
  const junction = junctions(roadLines)
  return roadLines.map(road => ({...road, ...section(road,junction)}))
}

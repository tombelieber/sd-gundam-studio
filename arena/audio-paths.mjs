import { traceStructures } from './destruction.mjs'
import { floorAt } from './map.mjs'
import { seaLevel } from './water-height.mjs'

// The shared city geometry uses five metres per unit. Estimate one bounce
// from horizontal planes and each side of a street at the instant of fire.
const speed = 343 / 5
const span = 14
const normals = [[1,0], [-1,0], [0,1], [0,-1]]
const clamp = x => Math.min(1, Math.max(0, x))

// Image of the discharge in a plane at distance d. Solve |2dn-vt|=ct
// for the moving receiver. Beyond 350 ms the diffuse tail takes over.
export function arrival(d, towards, speed2) {
  if (!(d > 0 && speed2 < speed * speed)) return 0
  const across = Math.max(0, speed2 - towards * towards)
  const seconds = 2 * d / (Math.sqrt(speed * speed - across) + towards)
  return seconds > 0 && seconds <= .35 && d > towards * seconds ? seconds : 0
}

// A return stays in the world while the pilot turns. Its direction
// includes the receiver's travel during propagation, even over water.
export function returnPan(ray, camera, yaw = 0) {
  const right = camera?.matrixWorld?.elements
  const lateral = right
    ? ray.dx*right[0] + ray.dy*right[1] + ray.dz*right[2]
    : ray.dx*Math.cos(yaw) + ray.dz*Math.sin(yaw)
  return lateral * (ray.material === 'crossing' ? .45 : .9)
}

export function paths(me, camera, rows) {
  if (!me) return []
  const {x,z,vx=0,vy=0,vz=0} = me
  const speed2 = vx*vx + vy*vy + vz*vz
  const origin = {x, y: me.y + 1.6, z}
  const rays = []
  function reflect(nx, ny, nz, d, material) {
    const towards = nx*vx + ny*vy + nz*vz
    const seconds = arrival(d, towards, speed2)
    if (!seconds) return
    // A strafing receiver can leave the face of a finite wall by the
    // return time. Confirm its predicted reflection still hits that face.
    if (!ny && speed2 - towards*towards > .5) {
      const flight = d * seconds / (2*d - towards*seconds)
      const check = {
        x: x + nx*d + (vx - nx*towards)*flight,
        y: origin.y + vy*flight,
        z: z + nz*d + (vz - nz*towards)*flight
      }
      check.x += nx*.002
      check.z += nz*.002
      const t = traceStructures(origin, check, rows)
      if (t < .99 || t > 1) return
    }
    const hard = material === 'wall'
    const sea = material === 'sea'
    const power = (hard ? .64 : sea ? .242 : .26) / (1 + .123*d)
    const gain = power * clamp((.35 - seconds) / .105) * clamp(seconds / .028)
    const hz = (hard ? 5200 : sea ? 3400 : 2550) / (1 + d*.074)
    if (gain <= .02) return
    const dx = (2*d*nx/seconds - vx) / speed
    const dy = (2*d*ny/seconds - vy) / speed
    const dz = (2*d*nz/seconds - vz) / speed
    rays.push({material, seconds, gain, hz, nx, nz, d, dx, dy, dz})
  }
  for (const [dx,dz] of normals) {
    const end = {x: x + span*dx, y: origin.y, z: z + span*dz}
    const d = span * traceStructures(origin, end, rows)
    if (d < span) reflect(dx, 0, dz, d, 'wall')
  }
  rays.sort((a,b) => b.gain - a.gain)
  if (rays.length > 2) rays.length = 2
  // Sound crossing the street and returning from the opposite facade
  // travels two street widths. Keep this second order path only for
  // slow movement between opposing walls. Its arrivals overlap at rest.
  if (rays.length === 2 && speed2 < 1) {
    const [a,b] = rays
    if (a.nx === -b.nx && a.nz === -b.nz) {
      const seconds = 2 * (a.d + b.d) / speed
      if (seconds < .34) {
        const gain = .67 * Math.min(a.gain, b.gain) * clamp((.34 - seconds) / .08)
        rays.push({material: 'crossing', seconds, dx: b.dx, dy: b.dy, dz: b.dz, gain, hz: 1850})
      }
    }
  }
  const floor = floorAt(x, z, 0, rows, me.y, 0)
  reflect(0, -1, 0, origin.y - (floor < -2 ? seaLevel : floor), floor < -2 ? 'sea' : 'ground')
  for (const ray of rays) ray.pan = returnPan(ray, camera, me.yaw)
  return rays
}

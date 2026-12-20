import { clamp, seed } from './fx-shapes.mjs'
import { gravity } from './impact-support.mjs'

// The same seven octagonal rings as the shader, including the torn rim
// and the two taper profiles. Only evaluate this near a possible landing.
export const towerCorners = [[-.34, -.5], [.34, -.5], [.5, -.34], [.5, .34], [.34, .5], [-.34, .5], [-.5, .34], [-.5, -.34]]
export const towerRings = [[-.5, .986], [-.47, 1], [-.17, 1], [.16, 1], [.334, 1], [.47, 1], [.5, .995]]
const unitSamples = []
for (const [y, scale] of towerRings) {
  for (const [cx, cz] of towerCorners) {
    unitSamples.push(cx * scale, y, cz * scale)
  }
}
const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}
export function reach(b, out) {
  const { rotation, size, p, v, lower, upper, site, age } = b
  const { vertex } = out
  const ripple = .043 * smoothstep(0, .53, age * .86)
  let minY = Infinity
  let sumX = 0
  let sumZ = 0
  let count = 0
  for (let i = 0; i < unitSamples.length; i += 3) {
    const baseX = unitSamples[i]
    const baseY = unitSamples[i + 1]
    const baseZ = unitSamples[i + 2]
    const h = lower + (upper - lower) * (baseY + .5)
    let x = baseX
    let z = baseZ
    if (site === 2) {
      const taper = .898 - .145 * clamp((h - .082) / .848) - .017 * smoothstep(.93, 1, h)
      x *= taper
      z *= taper
    } else if (site === 1) {
      const width = 1
        - .019 * smoothstep(.337,.359,h) - .029 * smoothstep(.566,.588,h)
        - .038 * smoothstep(.707,.729,h) - .052 * smoothstep(.838,.86,h)
        - .072 * smoothstep(.86,.936,h) - .277 * smoothstep(.936,1,h)
      x *= width * (.955 + .13 * (1 - smoothstep(.36, .49, Math.abs(baseX))))
      z *= width * (.955 + .13 * (1 - smoothstep(.36, .49, Math.abs(baseZ))))
    }
    const y = baseY + ripple * Math.sin(18 * x + 11 * z)
    vertex.set(x, y, z).multiply(size).applyQuaternion(rotation)
    if (vertex.y < minY - 1e-5) {
      minY = vertex.y
      sumX = vertex.x
      sumZ = vertex.z
      count = 1
    } else if (vertex.y <= minY + 1e-5) {
      minY = Math.min(minY, vertex.y)
      sumX += vertex.x
      sumZ += vertex.z
      count += 1
    }
  }
  const offsetX = sumX / count
  const offsetZ = sumZ / count
  const offsetLen = Math.hypot(offsetX, offsetZ)
  const velLen = Math.hypot(v.x, v.z)
  out.extent = -minY
  out.x = p.x + offsetX
  out.z = p.z + offsetZ
  out.dx = offsetLen > 1e-5 ? offsetX / offsetLen : velLen > 1e-5 ? v.x / velLen : 1
  out.dz = offsetLen > 1e-5 ? offsetZ / offsetLen : velLen > 1e-5 ? v.z / velLen : 0
  return out
}

// Carry a little horizontal momentum as the falling floors compact.
const CRUSH_DECAY = Math.LN2 / .08
const MAX_SCRAPE = .25 * CRUSH_DECAY

export const beginCrushing = (b, speed, accel = gravity) => {
  const vx = b.v.x * .15
  const vz = b.v.z * .15
  const h = Math.hypot(vx, vz)
  const scale = h > MAX_SCRAPE ? MAX_SCRAPE / h : 1
  const baseDur = b.hinge ? .72 : .44
  b.duration = baseDur - .06 * clamp((speed - 5) / 45) - .06 * clamp((Math.max(b.size.x,b.size.y,b.size.z) - 1) / 21)
  // Leave the lower shell in contact until the following tier has
  // travelled its height. At low speed instant crushing leaves an air gap.
  if (b.loaded) {
    const time=(Math.sqrt(speed*speed+2*accel*b.size.y)-speed)/accel
    b.duration=Math.max(b.duration,Math.min(1.85,1.18*time))
  }
  b.crush = 0
  b.spin = 0
  b.bounces = 1
  b.lastX = b.p.x
  b.lastZ = b.p.z
  b.v.set(vx * scale, 0, vz * scale)
}

export const simulateCrushing = (b, dt, refresh, rows, levelAt) => {
  const decay = Math.exp(-CRUSH_DECAY * dt)
  const step = (1 - decay) / CRUSH_DECAY
  b.p.x += b.v.x * step
  b.p.z += b.v.z * step
  b.v.set(b.v.x * decay, 0, b.v.z * decay)
  const dx = b.p.x - b.lastX
  const dz = b.p.z - b.lastZ
  if (refresh || dx * dx + dz * dz > .0169) {
    b.lastX = b.p.x
    b.lastZ = b.p.z
    const probeY = b.floorCap < Infinity ? Math.min(b.floor + .5, b.floorCap) : b.floor + .5
    const ground = levelAt(b.p.x, b.p.z, 0, rows, probeY, 0)
    if (ground < b.floor - .6) {
      b.floor = ground
      b.duration = 0
      b.crush = 0
      b.bounces = 0
      b.v.y = Math.min(b.v.y, -1.5)
      return
    }
    if (ground <= b.floor + 1.5) b.floor = ground
  }
  b.crush = clamp(b.crush + dt / b.duration)
  if (b.crush >= 1) b.life = 0
}

// The leading edge drives an air jet along the street. Flanks follow in
// contact order, with the last lobes of dust venting behind the slab.
const ANGLES = [0, 55, -55, 120, -120, 165, -165]
const DEG = Math.PI / 180

export function collapseDust(dust, b, impact, speed) {
  const spd = Math.min(57,speed)
  const span = Math.max(b.size.x, b.size.y, b.size.z)
  const baseRadius = Math.min(11, .5 * span + .06 * spd)
  const vx = b.v.x
  const vz = b.v.z
  const baseKey = b.key | 0
  for (let i = 0; i < ANGLES.length; i++) {
    const deg = ANGLES[i]
    const u = Math.abs(deg) / 165
    const k = baseKey * 13 + i
    const yaw = deg * DEG + (seed(k) - .5) * .2
    const cos = Math.cos(yaw), sin = Math.sin(yaw)
    const dirX = impact.dx * cos - impact.dz * sin
    const dirZ = impact.dx * sin + impact.dz * cos
    const originX = impact.x + (b.p.x - impact.x) * u
    const originZ = impact.z + (b.p.z - impact.z) * u
    const drift = .1 + .05 * u
    const reach = (baseRadius * 1.1 + spd * .15) * (1.05 - .5 * u)
    const radius = Math.min(11, baseRadius * (1.06 - .22 * u + (seed(k + 7) - .5) * .14))
    const delay = .2 * u
    const life = Math.min(3.1 - delay, 1.5 + .022 * spd + .4 * u)
    dust.puff(k, originX, b.floor+.1, originZ,
      dirX * reach + vx * drift, (.2 + .3 * u) * baseRadius, dirZ * reach + vz * drift,
      radius, life, .92 - .24 * u, delay, 0, .85 - .45 * u)
  }
}

// The contact point moves with the centre and the rotational tangent.
// Transfer part of that speed to shards. Only downward spin adds lift.
export function impactVelocity(b, impact, out) {
  const rx = impact.x - b.p.x
  const ry = b.floor - b.p.y
  const rz = impact.z - b.p.z
  const ox = b.axis.x * b.spin
  const oy = b.axis.y * b.spin
  const oz = b.axis.z * b.spin
  const vx = b.v.x + oy * rz - oz * ry
  const vz = b.v.z + ox * ry - oy * rx
  const down = ox * rz - oz * rx
  const k = .42 / (1 + .07 * Math.sqrt(vx * vx + vz * vz))
  return out.set(vx * k, Math.min(.5,Math.max(0,down)), vz * k)
}

import { MathUtils } from 'three'

const { clamp, damp, lerp, smoothstep } = MathUtils

// Ramp through the slow band on a key press. Only sustained analog input
// needs a walking pace. Retain the last stride while the feet settle.
export function walkCycle(g, m, reverse, fresh) {
  const s = m.speedRatio
  if (fresh) {
    g.speed = s
    g.weight = g.carry = 0
  }
  const ramp = Math.abs(s - g.speed) / m.dt
  g.speed = s
  const target = smoothstep(s, .01, .03) * (1 - smoothstep(s, .3, .48)) * (1 - m.air) * (1 - smoothstep(ramp, 2.5, 6))
  if (target > .01) g.carry = s
  g.weight = damp(g.weight, target, 16, m.dt)
  if (!target && g.weight < .00001) g.weight = 0
  const runDuty = lerp(.47, .191 - .015 * reverse, Math.max(m.run, s))
  const walkStride = .462 + 3.36 * g.carry
  // Feet must move back by exactly one stance-length under the body.
  // Cap that distance at .648 to stay inside the leg reach.
  const walkDuty = Math.min(.55, .648 / walkStride)
  const walkLift = clamp(.233 + 2.083 * g.carry, .25, 1)
  const w = g.weight
  g.stride = lerp(m.stride, walkStride, w)
  g.stance = lerp(runDuty, walkDuty, w)
  g.half = lerp(.5 * m.stride * runDuty * m.run, .5 * walkStride * walkDuty, w)
  g.lift = lerp(m.run, walkLift, w)
}

// Unwind a loaded foot across the swing. An interrupted step settles by time.
export function swingCarry(f, u, weight, dt) {
  const fast = Math.exp(-27 * dt)
  const prev = f.u <= u ? f.u : 0
  f.u = u
  if (weight <= 0 || Math.abs(u - prev) <= 1e-5) return fast
  const rem = 1 - smoothstep(u, 0, .82)
  const den = 1 - smoothstep(prev, 0, .82)
  if (rem <= 0 || den <= 1e-6) return 0
  return lerp(fast, rem / den, weight)
}

// Limit abrupt corrections in the moving frame. A stationary support foot
// must still be able to travel by the full displacement of the chassis.
export function boundFoot(f, x, z, p, m) {
  if (m.air > 0) return
  const wx = f.plant.x - x
  const wz = f.plant.z - z
  const move = Math.hypot(wx, wz)
  if (move < .0001 || move > 1.4) return
  const bx = p.vx * m.dt
  const bz = p.vz * m.dt
  const lx = wx - bx
  const lz = wz - bz
  const len = Math.hypot(lx, lz)
  const limit = Math.max(Math.hypot(bx, bz), m.dt * lerp(4.25, 16, smoothstep(m.speedRatio, .34, .78)))
  if (len <= limit) return
  const scale = lerp(len, limit, smoothstep(len, limit, 1.25 * limit)) / len
  f.plant.x = x + bx + lx * scale
  f.plant.z = z + bz + lz * scale
}

import { clashSite as site } from './clash-site.mjs'
import { floorAt } from './map.mjs'
import { range } from './sim-aim.mjs'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const cx = x => clamp(x, site.x - site.halfX + 8, site.x + site.halfX - 8)
const cz = z => clamp(z, site.z - site.halfZ + 8, site.z + site.halfZ - 8)
const inside = (x, z) => Math.abs(x - site.x) < site.halfX - 12 && Math.abs(z - site.z) < site.halfZ - 12
const SLOTS = [-20, -11, 6, 11, 20]

// Scan teammates for spacing, covering support, and a shared anchor
function wingmates(state, p) {
  let sx = 0, sz = 0, wound = null, wScore = 9, anchor = null, aScore = 1e9
  for (const q of state.players) {
    if (q.team !== p.team || q.id === p.id || q.hp <= 0) continue
    const d = range(p, q)
    if (d < 5 && d > 0.01) {
      const w = (5 - d) / (5 * d)
      sx += (p.x - q.x) * w
      sz += (p.z - q.z) * w
    }
    if (!inside(q.x, q.z)) continue
    const score = q.hp / q.maxHp + d * 0.008
    if (score < wScore) [wScore, wound] = [score, q]
    const as = d - (q.role === 2 ? 12 : 0)
    if (q.role !== 0 && as < aScore) [aScore, anchor] = [as, q]
  }
  return { sx, sz, wound, anchor }
}

export function planClash(state, p, brain) {
  const t = state.time
  const dir = p.team ? -1 : 1
  const ph = brain.phase + brain.stagger * 3
  const c = brain.clash || (brain.clash = {
    tx: site.x, ty: site.y + 8, tz: site.z, lx: 0, ly: 0, lz: 0, seen: -9,
    px: p.x, pz: p.z, stuck: 0, side: (p.id & 1 ? 1 : -1) * dir, divert: 0, boost: false, brake: false
  })
  const f = brain.focus
  if (f) Object.assign(c, { lx: f.x, ly: f.y, lz: f.z, seen: t })
  const tgt = f || (t - c.seen < 1.8 ? { x: c.lx, y: c.ly, z: c.lz } : null)
  const { sx, sz, wound, anchor } = wingmates(state, p)
  const rx = site.x + Math.sin(t * 0.14) * 20
  const rz = site.z + Math.sin(t * 0.12) * 18
  const laneY = [31, 19.5, 23.5][p.role] + Math.sin((t + ph) * 0.45) * [7, 5.5, 4.5][p.role]
  const lowHp = p.hp < p.maxHp * 0.42 || (t < brain.retreat && p.hp < p.maxHp * 0.68)
  let tx = rx + SLOTS[p.id % 5] * dir, tz = rz + dir * (p.role === 1 ? 6 : p.role === 2 ? 18 : 12)
  let ty = laneY, ux = 0, uz = 0
  if (tgt) {
    const dx = p.x - tgt.x, dz = p.z - tgt.z
    const hd = Math.hypot(dx, dz) || 1
    ux = dx / hd
    uz = dz / hd
    if (p.role === 2 && (wound || anchor)) {
      const ally = wound || anchor
      const ax = ally.x - tgt.x, az = ally.z - tgt.z
      const ad = Math.hypot(ax, az) || 1
      tx = ally.x + (ax / ad) * 10
      tz = ally.z + (az / ad) * 10
      ty = (ally.y + 3) * 0.35 + laneY * 0.65
    } else if (lowHp && !p.shield && p.role !== 2) {
      tx = anchor ? anchor.x + ux * 6 : tgt.x + ux * 32
      tz = anchor ? anchor.z + uz * 6 : tgt.z + uz * 32
      ty = anchor ? anchor.y * 0.35 + 12 * 0.65 : 12
    } else if (p.role === 1) {
      const weave = Math.sin(t * 1.4 + ph) * 3.5
      tx = tgt.x + ux * 6.5 - uz * weave
      tz = tgt.z + uz * 6.5 + ux * weave
      ty = tgt.y + clamp((laneY - tgt.y) * 0.25, -3, 3)
    } else {
      const want = 22 + Math.sin(t * 0.5 + ph) * 3
      const strafe = Math.sin(t * 0.85 + ph) * 10
      tx = tgt.x + ux * want - uz * strafe
      tz = tgt.z + uz * want + ux * strafe
      ty = (tgt.y + (tgt.y > laneY ? -6 : 6)) * 0.55 + laneY * 0.45
    }
  } else if (p.role === 2 && wound && wound.hp < wound.maxHp * 0.9) {
    tx = wound.x + dir * 8
    tz = wound.z + dir * 8
    ty = wound.y + 4
  }
  const patrol = !tgt && p.role !== 2 ? 6 * Math.min(1, t / 3) * dir : 0
  const angle = t * 0.85 + ph
  tx += Math.cos(angle) * patrol
  tz += Math.sin(angle) * patrol
  tx = cx(tx + sx * 6)
  tz = cz(tz + sz * 6)
  ty = clamp(ty, 8, site.top - 7)
  approach(state, p, brain, c, { tx, tz, ty, ux, uz, lowHp })
}

// Steer around obstacles while checking current rooftops after destruction
function approach(state, p, brain, c, { tx, tz, ty, ux, uz, lowHp }) {
  const t = state.time
  const f = brain.focus
  const gx0 = tx - p.x, gz0 = tz - p.z
  const dist = Math.hypot(gx0, gz0) || 1
  const gx = gx0 / dist, gz = gz0 / dist
  const moved = Math.hypot(p.x - c.px, p.z - c.pz)
  Object.assign(c, { px: p.x, pz: p.z })
  c.stuck = dist > 4 && moved < 0.7 ? c.stuck + 1 : Math.max(0, c.stuck - 1)
  if (c.stuck >= 3 && t >= c.divert) {
    Object.assign(c, { divert: t + 0.8, side: -(c.side || 1), stuck: 0 })
  }
  const roof = (x, z) => floorAt(x, z, 1.25, state.damageChunks, p.y, 3.2, state.airspace)
  const h0 = roof(p.x, p.z)
  const h1 = roof(p.x + gx * Math.min(dist, 7), p.z + gz * Math.min(dist, 7))
  const h2 = roof(p.x + gx * Math.min(dist, 16), p.z + gz * Math.min(dist, 16))
  const h3 = roof(p.x + gx * Math.min(dist, 28), p.z + gz * Math.min(dist, 28))
  const ahead = Math.max(h1, h2)
  if (t < c.divert || ahead > p.y + 10) {
    const hl = roof(p.x + gx * 8 - gz * 11, p.z + gz * 8 + gx * 11)
    const hr = roof(p.x + gx * 8 + gz * 11, p.z + gz * 8 - gx * 11)
    const turn = Math.abs(hl - hr) > 2 ? (hl < hr ? 1 : -1) : c.side
    tx = cx(p.x + gx * 8 - gz * 12 * turn)
    tz = cz(p.z + gz * 8 + gx * 12 * turn)
    if (ahead > site.top - 10) c.divert = Math.max(c.divert, t + 0.9)
  }
  if (lowHp && f && !brain.covered) {
    const hc = roof(p.x - ux * 10, p.z - uz * 10)
    if (hc > site.y + 5) ty = Math.min(ty, Math.max(h0 + 1.5, hc - 4))
  }
  if (ahead > p.y + 1.5 && ahead <= site.top - 10) ty = Math.max(ty, ahead + 3.5)
  const brake = h1 > p.y + 2.5 || (h2 > p.y + 9 && dist > 8)
  const boost = !f && dist > 42 && !brake && Math.max(h1, h2, h3) < p.y + 2 && t >= c.divert
  if (t < c.divert) ty = Math.max(ty, p.y + 8)
  const safeY = clamp(ty, h0 + 1.2, site.top - 5)
  Object.assign(c, { tx, tz, ty: safeY, brake, boost })
}

export function flyClash(state, p, brain) {
  const c = brain.clash
  if (!c) return { move: { x: 0, z: 0 }, buttons: { jump: false, dive: false, boost: false } }
  const dx = c.tx - p.x, dz = c.tz - p.z, d = Math.hypot(dx, dz)
  const k = d < 0.8 ? 0 : (c.brake ? 0.3 : Math.min(1, d / 5)) / d
  const dy = c.ty - p.y, jump = dy > 1.4 || (dy > 0.4 && p.vy < -2)
  const dive = !jump && (dy < -2.2 || (dy < -0.8 && p.vy > 2))
  return { move: { x: dx * k, z: dz * k }, buttons: { jump, dive, boost: Boolean(c.boost && d > 26 && !c.brake && !jump) } }
}

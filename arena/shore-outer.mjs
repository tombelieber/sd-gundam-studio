import { coast } from './shore-data.mjs'
import { isLand } from './shore.mjs'
import { nearBuildings } from './skyline-collision.mjs'
import { fabrication, iron, steel, teak, enamel, lamp, grille, porcelain } from './shore-builder.mjs'

const MIN_X = 650
const MAX_X = 770
const MIN_Z = -162
const MAX_Z = 224
const MIN_LEN = .68
const CLEAR = .42
const MAX_TRIS = 4880

function buildSide(fittings, label, edges) {
  if (!edges.length) return
  const b = fabrication()
  let tris = 0
  const quad = (a, c, d, e, color, finish, shade = 1) => {
    if (tris + 2 > MAX_TRIS) return false
    b.quad(a, c, d, e, color, finish, shade)
    tris += 2
    return true
  }
  const beam = (a, c, w, h, color, finish, seal = true) => {
    const cost = seal ? 12 : 8
    if (tris + cost > MAX_TRIS) return false
    b.beam(a, c, w, h, color, finish, seal)
    tris += cost
    return true
  }

  for (const edge of edges) {
    if (tris + 8 > MAX_TRIS) break
    const { x, z, dx, dz, length } = edge
    const pt = (u, y, ins = 0) => [x + dx * u + dz * ins, y, z + dz * u - dx * ins]

    const tone = .84 + (Math.abs(Math.round(x * 7 + z * 11)) % 13) * .01

    // Weathered stone-concrete crest lip and top coping, raised > .014 above -1
    quad(pt(0, -1.11, -.042), pt(length, -1.11, -.042), pt(length, -.952, -.042), pt(0, -.952, -.042), 0x938e83, undefined, Math.max(.84, tone - .04))
    quad(pt(0, -.952, -.042), pt(length, -.952, -.042), pt(length, -.952, .22), pt(0, -.952, .22), 0xada79b, undefined, Math.min(.96, tone + .02))

    // Rust drip band below crest and dark waterline stain line extruded outward .026
    quad(pt(0, -1.34, -.026), pt(length, -1.34, -.026), pt(length, -1.11, -.026), pt(0, -1.11, -.026), 0x7b6656, undefined, .78)
    quad(pt(0, -2.62, -.026), pt(length, -2.62, -.026), pt(length, -2.32, -.026), pt(0, -2.32, -.026), 0x3b4843, undefined, .66)

    // Short edges receive the stepped strip and stain bands only
    if (length <= 2.8) continue

    // Subtle vertical concrete expansion seams on longer seawall runs
    if (length > 6.5) {
      const seams = Math.floor(length / 9)
      for (let i = 1; i <= seams; i++) {
        const u = i * length / (seams + 1)
        quad(pt(u - .022, -2.28, -.031), pt(u + .022, -2.28, -.031), pt(u + .022, -1.12, -.031), pt(u - .022, -1.12, -.031), 0x565b59, undefined, .82)
      }
    }

    const pad = Math.min(length * .18, .45)
    const w = 1.95
    const c0 = pt(pad, -.978, .22)
    const c1 = pt(length - pad, -.978, .22)
    const c2 = pt(length - pad, -.978, w)
    const c3 = pt(pad, -.978, w)
    const cm = pt(length * .5, -.978, w * .55)
    const walk = length > 3.2
      && isLand(c0[0], c0[2]) && isLand(c1[0], c1[2])
      && isLand(c2[0], c2[2]) && isLand(c3[0], c3[2])
      && isLand(cm[0], cm[2])
      && !nearBuildings(c0[0], c0[2], CLEAR).length
      && !nearBuildings(c1[0], c1[2], CLEAR).length
      && !nearBuildings(c2[0], c2[2], CLEAR).length
      && !nearBuildings(c3[0], c3[2], CLEAR).length
      && !nearBuildings(cm[0], cm[2], CLEAR).length

    if (walk) {
      // Stone promenade apron, coping riser trim, and recessed drainage grate
      quad(c0, c1, c2, c3, 0x787a75, undefined, tone)
      quad(pt(pad, -.978, .22), pt(length - pad, -.978, .22), pt(length - pad, -.952, .22), pt(pad, -.952, .22), 0x6b6861, undefined, .84)
      quad(pt(pad, -.972, .22), pt(length - pad, -.972, .22), pt(length - pad, -.972, .34), pt(pad, -.972, .34), 0x5d6568, grille, .86)

      // Flush pavement control joints across segmented stone walkway
      const joints = Math.max(1, Math.floor((length - pad * 2) / 2.6))
      for (let i = 1; i <= joints; i++) {
        if (tris + 2 > MAX_TRIS) break
        const ju = pad + (length - pad * 2) * i / (joints + 1)
        quad(pt(ju - .014, -.971, .35), pt(ju + .014, -.971, .35), pt(ju + .014, -.971, w - .03), pt(ju - .014, -.971, w - .03), 0x4c4e4a, undefined, .8)
      }

      // Muted golden marine edge line broken every 2.25 units with .25 gap, clear of corners
      const m0 = pad + .32
      const m1 = length - pad - .32
      for (let mu = m0; mu < m1 - .2; mu += 2.25) {
        if (tris + 2 > MAX_TRIS) break
        const me = Math.min(m1, mu + 2)
        quad(pt(mu, -.963, .38), pt(me, -.963, .38), pt(me, -.963, .43), pt(mu, -.963, .43), 0xb89344, undefined, .88)
      }

      // Walk-side railing grille, silhouette timber handrail, and steel posts
      const r0 = pad
      const r1 = length - pad
      quad(pt(r0, -.952, .12), pt(r1, -.952, .12), pt(r1, -.735, .12), pt(r0, -.735, .12), 0x6f787b, grille, .88)
      beam(pt(r0, -.712, .12), pt(r1, -.712, .12), .068, .042, 0x6f432e, teak, true)
      const posts = Math.max(2, Math.round((r1 - r0) / 4.8) + 1)
      for (let i = 0; i < posts; i++) {
        const u = r0 + (r1 - r0) * i / (posts - 1)
        beam(pt(u, -.952, .12), pt(u, -.722, .12), .036, .036, 0x465258, steel, false)
      }

      // Restrained low-profile warm light fixtures (9..12 spacing, bridge-safe height)
      if (length >= 6) {
        const lights = Math.max(1, Math.round(length / 10.5))
        for (let i = 0; i < lights; i++) {
          const u = (i + .5) * length / lights
          const [lx, , lz] = pt(u, -.978, 1.48)
          if (!isLand(lx, lz) || nearBuildings(lx, lz, CLEAR).length) continue
          if (tris + 20 > MAX_TRIS) break
          beam([lx, -.978, lz], [lx, -.31, lz], .052, .052, 0x35434d, steel, false)
          beam([lx, -.31, lz], [lx, -.235, lz], .078, .078, 0xffdb93, lamp, false)
          quad(pt(u - .055, -.232, 1.425), pt(u + .055, -.232, 1.425), pt(u + .055, -.232, 1.535), pt(u - .055, -.232, 1.535), 0xdad9d2, porcelain, .95)
        }
      }
    }

    if (length >= 4.2) {
      // Restrained black rubber fenders, ribs, rust ledges, safety caps, and mooring hardware (7..9 spacing)
      const count = Math.max(1, Math.round(length / 8))
      for (let i = 0; i < count; i++) {
        if (tris + 18 > MAX_TRIS) break
        const u = (i + .5) * length / count
        const u0 = u - .19
        const u1 = u + .19
        const rustY = -1.18 - (i % 2) * .05
        quad(pt(u0 - .05, rustY - .14, -.035), pt(u1 + .05, rustY - .14, -.035), pt(u1 + .05, rustY, -.035), pt(u0 - .05, rustY, -.035), 0x684b3a, undefined, .74)
        quad(pt(u0, -2.32, -.135), pt(u1, -2.32, -.135), pt(u1, -1.21, -.135), pt(u0, -1.21, -.135), 0x1f262a, iron, .76)
        quad(pt(u0, -2.32, -.026), pt(u0, -2.32, -.135), pt(u0, -1.21, -.135), pt(u0, -1.21, -.026), 0x192024, iron, .72)
        quad(pt(u1, -2.32, -.135), pt(u1, -2.32, -.026), pt(u1, -1.21, -.026), pt(u1, -1.21, -.135), 0x192024, iron, .72)
        quad(pt(u0, -1.21, -.135), pt(u1, -1.21, -.135), pt(u1, -1.21, -.026), pt(u0, -1.21, -.026), 0x2a3237, iron, .9)
        quad(pt(u - .105, -2.31, -.139), pt(u - .075, -2.31, -.139), pt(u - .075, -1.22, -.139), pt(u - .105, -1.22, -.139), 0x14191c, iron, .68)
        quad(pt(u + .075, -2.31, -.139), pt(u + .105, -2.31, -.139), pt(u + .105, -1.22, -.139), pt(u + .075, -1.22, -.139), 0x14191c, iron, .68)
        quad(pt(u0 - .006, -1.44, -.143), pt(u1 + .006, -1.44, -.143), pt(u1 + .006, -1.3, -.143), pt(u0 - .006, -1.3, -.143), 0xe29f35, enamel, .96)
        quad(pt(u0 + .02, -1.204, -.13), pt(u1 - .02, -1.204, -.13), pt(u1 - .02, -1.204, -.07), pt(u0 + .02, -1.204, -.07), 0xe29f35, enamel, .94)

        if (walk && length >= 6 && tris + 12 <= MAX_TRIS - 24) {
          const capU = u + .15
          if (capU > pad + .08 && capU < length - pad - .08) {
            beam(pt(capU - .055, -.936, .175), pt(capU + .055, -.936, .175), .042, .032, 0x1d2327, iron, true)
          }
        }

        if (i % 2 === 0 && tris + 12 <= MAX_TRIS - 24) {
          const pinU = u - .28 > .25 ? u - .28 : u + .28
          if (pinU > .25 && pinU < length - .25) {
            beam(pt(pinU, -.952, .02), pt(pinU, -.862, .02), .036, .036, 0x1b2125, iron, true)
          }
        }
      }
    }
  }

  if (tris) fittings.mount(label, b, 110, false)
}

export function outerQuays(fittings) {
  const east = []
  const west = []
  for (const ring of coast) {
    const n = ring.length
    if (n < 6) continue
    for (let i = 0; i < n; i += 2) {
      const j = (i + 2) % n
      const x = ring[i] * .1
      const z = ring[i + 1] * .1
      const vx = ring[j] * .1 - x
      const vz = ring[j + 1] * .1 - z
      const length = Math.hypot(vx, vz)
      if (length <= MIN_LEN) continue
      const mx = x + vx * .5
      const mz = z + vz * .5
      const ax = Math.abs(mx)
      if (ax <= MIN_X || ax > MAX_X || mz < MIN_Z || mz > MAX_Z) continue
      const edge = { x, z, dx: vx / length, dz: vz / length, length }
      if (mx > 0) east.push(edge)
      else west.push(edge)
    }
  }
  buildSide(fittings, 'North Point • seawall', east)
  buildSide(fittings, 'Western District • seawall', west)
}

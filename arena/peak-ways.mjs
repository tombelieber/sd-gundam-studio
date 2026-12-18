import { peakPlaza, pavedStone } from './peak-plaza.mjs'
// Approximate features: flat layered ribbons (0.02..0.055u) stand in for 3D curbs, rail profiles, ballast shoulders, granite joints and recessed cable groove.
// rail width (0.016u cap / 0.026u base) is slightly widened for visibility while keeping exact 1.524m (0.3048u) inner gauge; haulage rollers/switches are omitted.
// vertex-colored Lambert shading approximates crushed rock, granite and metallic rail sheen without textures; sharp bends clamp miter at 1.8x and cross-slopes use 2-3 bed strips.
import * as T from 'three'
import { peakGrade } from './peak-grade.mjs'
import { peakRoutes } from './peak-routes.mjs'

const SEG_MAX = 0.32
const MITER_MAX = 1.8
const GAUGE = 1.524 / 5
const HG = GAUGE / 2
const H = { base: 0.02, curb: 0.033, paint: 0.045, rail: 0.055 }

const srgb = hex => {
  const c = new T.Color(hex)
  if (!T.ColorManagement?.enabled) c.convertSRGBToLinear()
  return [c.r, c.g, c.b]
}

const C = {
  asphalt: srgb(0x3b3e44),
  footAsphalt: srgb(0x45494e),
  laneKerb: srgb(0x7d7a72),
  stoneCurb: srgb(0x9b9282),
  yellow: srgb(0xb5912a),
  white: srgb(0xc2c4be),
  granite: srgb(0x8c8a83),
  joint: srgb(0x64635e),
  ballast: srgb(0x585048),
  sleeper: srgb(0x493f37),
  groove: srgb(0x23262a),
  rail: srgb(0x32363c),
  railCap: srgb(0x9ba3ac)
}

const dir = (a, b) => {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const len = Math.hypot(dx, dz) || 1
  return [dx / len, dz / len]
}

const sampleRoute = raw => {
  if (!raw || raw.length < 2) return []
  const clean = [raw[0]]
  let i = 1
  while (i < raw.length) {
    const prev = clean[clean.length - 1]
    if (Math.hypot(raw[i][0] - prev[0], raw[i][1] - prev[1]) > 1e-6) clean.push(raw[i])
    i++
  }
  if (clean.length < 2) return []
  const pts = []
  let s = 0
  i = 0
  while (i < clean.length - 1) {
    const [ax, az] = clean[i]
    const [bx, bz] = clean[i + 1]
    const len = Math.hypot(bx - ax, bz - az)
    const n = Math.max(1, Math.ceil(len / SEG_MAX))
    let j = 0
    while (j < n) {
      const t = j / n
      pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s: s + len * t, rx: 0, rz: 0 })
      j++
    }
    s += len
    i++
  }
  const end = clean[clean.length - 1]
  pts.push({ x: end[0], z: end[1], s, rx: 0, rz: 0 })
  const m = pts.length
  i = 0
  while (i < m) {
    const p = pts[i]
    const t0 = i > 0 ? dir(pts[i - 1], p) : dir(p, pts[1])
    const t1 = i < m - 1 ? dir(p, pts[i + 1]) : t0
    const n0x = -t0[1], n0z = t0[0], n1x = -t1[1], n1z = t1[0]
    const mx = n0x + n1x, mz = n0z + n1z, ml = Math.hypot(mx, mz)
    if (ml < 1e-5) { p.rx = n1x; p.rz = n1z }
    else {
      const ux = mx / ml, uz = mz / ml
      const sc = Math.min(MITER_MAX, 1 / Math.max(0.25, ux * n1x + uz * n1z))
      p.rx = ux * sc
      p.rz = uz * sc
    }
    i++
  }
  return pts
}

const atArc = (pts, s, hint) => {
  let i = hint
  while (i < pts.length - 2 && pts[i + 1].s < s) i++
  const a = pts[i], b = pts[i + 1], span = b.s - a.s
  const t = span > 1e-6 ? Math.min(1, Math.max(0, (s - a.s) / span)) : 0
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, rx: a.rx + (b.rx - a.rx) * t, rz: a.rz + (b.rz - a.rz) * t, i }
}

const createBuilder = () => {
  const pos = [], col = [], idx = []
  const vtx = (x, z, lift, rgb) => {
    const id = pos.length / 3
    pos.push(x, peakGrade(x, z) + lift, z)
    col.push(rgb[0], rgb[1], rgb[2])
    return id
  }
  const tri = (a, b, c) => {
    const ax = pos[a * 3], az = pos[a * 3 + 2]
    const ny = (pos[b * 3 + 2] - az) * (pos[c * 3] - ax) - (pos[b * 3] - ax) * (pos[c * 3 + 2] - az)
    if (ny >= 0) idx.push(a, b, c)
    else idx.push(a, c, b)
  }
  const ribbon = (pts, us, lift, rgb) => {
    const cols = us.length
    let i = 0
    while (i < pts.length) {
      const p = pts[i], row = pos.length / 3
      let j = 0
      while (j < cols) { vtx(p.x + p.rx * us[j], p.z + p.rz * us[j], lift, rgb); j++ }
      if (i > 0) {
        const prev = row - cols
        j = 0
        while (j < cols - 1) { tri(prev + j, prev + j + 1, row + j); tri(prev + j + 1, row + j + 1, row + j); j++ }
      }
      i++
    }
  }
  const dashes = (pts, u0, u1, lift, pitch, len, colOrFn) => {
    const total = pts[pts.length - 1].s
    if (total < len) return
    let s = Math.min(pitch * 0.5, total * 0.5), hint = 0, k = 0
    while (s + len * 0.5 <= total) {
      const s0 = Math.max(0, s - len * 0.5), s1 = Math.min(total, s + len * 0.5)
      const steps = Math.max(1, Math.ceil((s1 - s0) / SEG_MAX))
      const rgb = typeof colOrFn === 'function' ? colOrFn(k) : colOrFn
      let ci = hint, prev = -1, j = 0
      while (j <= steps) {
        const a = atArc(pts, s0 + (s1 - s0) * (j / steps), ci)
        ci = a.i
        if (j === 0) hint = ci
        const row = vtx(a.x + a.rx * u0, a.z + a.rz * u0, lift, rgb)
        vtx(a.x + a.rx * u1, a.z + a.rz * u1, lift, rgb)
        if (prev >= 0) { tri(prev, prev + 1, row); tri(prev + 1, row + 1, row) }
        prev = row
        j++
      }
      s += pitch
      k++
    }
  }
  return { pos, col, idx, ribbon, dashes }
}

const sleeperCol = (k, rIdx) => {
  const f = 0.88 + (((k * 37 + rIdx * 13) & 15) / 15) * 0.24
  return [C.sleeper[0] * f, C.sleeper[1] * f, C.sleeper[2] * f]
}

const buildRoute = (b, kind, pts, rIdx) => {
  if (kind === 'tram') {
    b.ribbon(pts, [-0.33, -0.11, 0.11, 0.33], H.base, C.ballast)
    b.dashes(pts, -0.22, 0.22, H.curb, 0.16, 0.048, k => sleeperCol(k, rIdx))
    b.ribbon(pts, [-0.026, 0.026], H.paint, C.groove)
    b.ribbon(pts, [-HG - 0.022, -HG + 0.004], H.paint, C.rail)
    b.ribbon(pts, [HG - 0.004, HG + 0.022], H.paint, C.rail)
    b.ribbon(pts, [-HG - 0.016, -HG], H.rail, C.railCap)
    b.ribbon(pts, [HG, HG + 0.016], H.rail, C.railCap)
  } else if (kind === 'lane') {
    b.ribbon(pts, [-0.58, -0.193, 0.193, 0.58], H.base, C.asphalt)
    b.ribbon(pts, [0.53, 0.58], H.curb, C.laneKerb)
    b.ribbon(pts, [0.47, 0.495], H.paint, C.yellow)
    b.ribbon(pts, [0.42, 0.445], H.paint, C.yellow)
    b.dashes(pts, -0.014, 0.014, H.paint, 1.28, 0.56, C.white)
  } else if (kind === 'foot') {
    b.ribbon(pts, [-0.345, -0.115, 0.115, 0.345], H.base, C.footAsphalt)
    b.ribbon(pts, [-0.345, -0.295], H.curb, C.stoneCurb)
    b.ribbon(pts, [0.295, 0.345], H.curb, C.stoneCurb)
  } else if (kind === 'walk') {
    b.ribbon(pts, [-0.21, 0, 0.21], H.base, C.granite)
    b.dashes(pts, -0.205, 0.205, H.curb, 0.6, 0.022, C.joint)
  }
}


export function peakWays() {
  const b = createBuilder()
  peakPlaza(b, peakGrade)
  let i = 0
  while (i < peakRoutes.length) {
    const [kind, raw] = peakRoutes[i]
    const pts = sampleRoute(raw)
    if (pts.length >= 2) buildRoute(b, kind, pts, i)
    i++
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(b.pos), 3))
  geo.setAttribute('color', new T.BufferAttribute(new Float32Array(b.col), 3))
  const vCount = b.pos.length / 3
  geo.setIndex(new T.BufferAttribute(vCount > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  const mesh = new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true }))
  mesh.receiveShadow = true
  pavedStone(mesh.material)
  mesh.castShadow = false
  mesh.name = 'Peak Tram and summit approaches'
  return mesh
}

import {bedTriangle} from './findlay-road.mjs'
import { finishFindlay } from './findlay-finish.mjs'
import { findlayRows } from './findlay-grade.mjs'
import { findlayWay } from './findlay-way.mjs'
import { summitCut } from './tram-recess.mjs'
import { peakPlaza, pavedStone } from './peak-plaza.mjs'
import { tramLine } from './tram-line.mjs'
import * as T from 'three'
import { junctionGrade, plantationBend } from './findlay-junction.mjs'
import { peakRoutes } from './peak-routes.mjs'

const SEG_MAX = 0.32
const MITER_MAX = 1.8
const H = { base: 0.02, curb: 0.033, paint: 0.045 }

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
  joint: srgb(0x64635e)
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
    pos.push(x, junctionGrade(x, z) + lift, z)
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
    let s = pts[0].s + Math.min(pitch * 0.5, total * 0.5), hint = 0, k = 0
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

const buildRoute = (b, kind, pts) => {
  if (kind === 'lane') {
    b.ribbon(pts, [-0.58, -0.193, 0.193, 0.58], H.base, C.asphalt)
    if (pts[0].x === -307.66 && pts[0].z === 445.25) pts = pts.filter(p=>p.s>2.54)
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
  let pathFinish
  peakPlaza(b, junctionGrade)
  const paving = b.idx.splice(0)
  for (let k = 0; k < paving.length; k += 3) {
    summitCut(b.idx,b.pos,b.col,null,paving[k],paving[k + 1],paving[k + 2])
  }
  // The coarse rail corridor still reserves space in the forest seed.
  for (const [kind, raw] of peakRoutes) {
    if (kind === 'tram') continue
    // The steep Findlay Path follows its full OSM alignment and a level crossfall.
    if (kind === 'walk' && raw[0][0] === -335.46 && raw[0][1] === 441.98) {
      pathFinish=findlayWay(b,findlayRows(),junctionGrade)
      pathFinish.end=b.pos.length/3
      continue
    }
    const pts = sampleRoute(raw)
    if (pts.length >= 2) buildRoute(b, kind, pts)
  }
  const bend = sampleRoute(plantationBend)
  b.ribbon(bend,[-.394,-.22,0,.22,.394],H.base+.006,C.asphalt)
  const inner = bend.filter(p=>p.s>=2.1)
  b.ribbon(inner,[-.394,-.341],H.curb+.005,C.laneKerb)
  b.ribbon(inner,[-.325,-.30],H.paint,C.yellow)
  b.ribbon(bend.filter(p=>p.s<=4.52),[.346,.394],H.curb+.005,C.stoneCurb)
  b.ribbon(bend.filter(p=>p.s>=6.22),[.346,.394],H.curb+.005,C.stoneCurb)
  // Round the shared turnout at the limit of the open road. Its lower continuation passes under the railway.
  const opening = bend[0], apron = []
  for (let i=0;i<=12;i++) {
    const a = Math.PI * (.50 + i/12) + .23
    apron.push({x:opening.x, z:opening.z, rx:Math.cos(a), rz:Math.sin(a)})
  }
  b.ribbon(apron,[0,.53,.58],H.base+.003,C.asphalt)
  b.ribbon(apron,[.53,.58],H.curb+.003,C.laneKerb)
  const start = pathFinish?.start ?? -1, end = pathFinish?.end ?? -1
  const streetFaces = b.idx.splice(0)
  for(let k=0;k<streetFaces.length;k+=3) {
    const a=streetFaces[k], c=streetFaces[k+1], d=streetFaces[k+2]
    // The walk is a solid, raised structure. Constrain the asphalt markings to the grade.
    if ((a >= start && a < end) || !bedTriangle(b.pos,b.col,b.idx,a,c,d,junctionGrade)) b.idx.push(a,c,d)
  }
  const geo = new T.BufferGeometry()
  const weathering = new Float32Array(b.pos.length)
  if (pathFinish) weathering.set(pathFinish.uv,pathFinish.start * 3)
  for(let i=0;i<b.pos.length;i+=3) {
    const x=b.pos[i], z=b.pos[i+2]
    if (x < -309 || x > -296 || z < 444 || z > 454 || (i>=3*start && i<3*end)) continue
    // Dampen the old pavement under the two wooded approaches.
    const fork = Math.min(1,Math.hypot(x+308.1,z-445.0)/1.15)
    const edge = Math.min(1,Math.hypot(x+297.62,z-452.55)/1.72)
    const shade = (.23+.77*fork)*(.075+.925*edge)*(.93+.07*Math.sin(x*11.2-z*2.1))
    b.col[i]*=shade
    b.col[i+1]*=shade
    b.col[i+2]*=shade
    weathering[i]=x+309
    weathering[i+1]=z-444
    weathering[i+2]=4
  }
  geo.setAttribute('findlay',new T.BufferAttribute(weathering,3))
  geo.setAttribute('position', new T.BufferAttribute(new Float32Array(b.pos), 3))
  geo.setAttribute('color', new T.BufferAttribute(new Float32Array(b.col), 3))
  const vCount = b.pos.length / 3
  geo.setIndex(new T.BufferAttribute(vCount > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  const mat = rt?.WebGPU?.MeshLambertNodeMaterial
    ? new rt.WebGPU.MeshLambertNodeMaterial({ vertexColors: false })
    : new T.MeshLambertMaterial({ vertexColors: true })
  const mesh = new T.Mesh(geo, mat)
  mesh.receiveShadow = true
  pavedStone(mesh.material)
  mesh.castShadow = false
  mesh.userData.noReflection = true
  mesh.name = 'Peak Tram and summit approaches'
  const rail = tramLine()
  mesh.add(rail)
  const level = finishFindlay(mesh.material)
  mesh.userData.setQuality = q => {
    level.value=q>1 ? 1 : q>0 ? .25 : 0
    rail.userData.setQuality(q)
  }
  return mesh
}

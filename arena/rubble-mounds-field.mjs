import { chunkById, gridForId } from './chunk-layout.mjs'
import { SINGLE_LAYER_MIN_H } from './destruction.mjs'
import { hasMeasuredPanels } from './wan-chai-support.mjs'
import { isDynamicId } from './dynamic-destructibles.mjs'
import { isStaticPropId } from './static-props.mjs'
import { isRoadCraterId } from './road-craters.mjs'
import { damageRow } from './impact-body.mjs'
import { channels } from './impact-channel.mjs'
import { sectionLost } from './impact-support.mjs'
import { orientation } from './lm-survey.mjs'
import { isLand } from './shore.mjs'

const TAU = 2 * Math.PI
const MIN_PEAK = 1.8
const MAX_PEAK = 7.5
const HEIGHT_RATIO = 0.14
const EMPTY = Object.freeze({
  items: Object.freeze([]),
  minX: Infinity, maxX: -Infinity,
  minZ: Infinity, maxZ: -Infinity,
  minY: Infinity, maxY: -Infinity
})

// Bit-exact match with fx-shapes.mjs seed() without importing Three.js.
export function deterministicSeed(n) {
  let bits = Math.imul(n + 324199, 0x5bd1e995)
  bits = Math.imul(bits ^ (bits >>> 13), 0x85ebca6b)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

// Match destruction.mjs supportedCell & demolition-effects-tower.mjs cellStanding.
export function cellStanding(g, id, damage) {
  const row = damageRow(damage, id)
  if (!row || row[1] < g.hp) return true
  return !!row[2] && !g.site.kind && !sectionLost(chunkById(id), row[2])
}

// Match demolition-effects-tower.mjs footprint().
export function buildingFootprint(g) {
  const site = g.landmark
  if (site) {
    const { cos, sin } = orientation(site)
    return { x: site.x, z: site.z, width: site.w, depth: site.d, cos, sin, yaw: Math.atan2(sin, cos) }
  }
  const width = g.cw * g.nx, depth = g.cd * g.nz
  return { x: g.left + width * 0.5, z: g.back + depth * 0.5, width, depth, cos: 1, sin: 0, yaw: 0 }
}

// Match demolition-effects-tower.mjs tilt() direction so visual fall,
// server collapse hazards and rubble spill all agree 100%.
export function collapseTilt(g, start, damage, x, z) {
  const first = g.base + Math.max(0, start - 1) * g.stride
  let u = 0, v = 0
  for (let i = 0; i < g.stride; i++) {
    if (g.columns?.[i] === 0) continue
    if (cellStanding(g, first + i, damage)) continue
    const row = damageRow(damage, first + i)
    const c = chunkById(first + i)
    if (!c) continue
    if (row?.[2]) {
      for (const a of channels(c, row[2])) {
        u += (a.x - x) * a.radius ** 2
        v += (a.z - z) * a.radius ** 2
      }
    } else {
      u += c.x - x
      v += c.z - z
    }
  }
  return Math.hypot(u, v) > 0.02 ? Math.atan2(v, u) : TAU * deterministicSeed(g.id + 751)
}

// Reusable scratch buffers for O(N) single-pass derivation when damageChunks changes.
let layerFailed = new Uint16Array(64)
let layerDamage = new Float32Array(64)
let layerUncut = new Uint16Array(64)
let colFailed = new Uint16Array(256)
let colTopFailed = new Uint8Array(256)

function ensureScratch(ny, stride) {
  if (ny > layerFailed.length) {
    layerFailed = new Uint16Array(ny)
    layerDamage = new Float32Array(ny)
    layerUncut = new Uint16Array(ny)
  }
  if (stride > colFailed.length) {
    colFailed = new Uint16Array(stride)
    colTopFailed = new Uint8Array(stride)
  }
}

function countActiveCols(g) {
  if (!g.columns) return g.stride
  let n = 0
  for (let i = 0; i < g.stride; i++) if (g.columns[i] !== 0) n++
  return n
}

function evaluateGrid(g, rows, startIdx, endIdx, out) {
  const ny = g.ny, stride = g.stride
  ensureScratch(ny, stride)
  layerFailed.fill(0, 0, ny)
  layerDamage.fill(0, 0, ny)
  layerUncut.fill(0, 0, ny)
  colFailed.fill(0, 0, stride)
  colTopFailed.fill(0, 0, stride)

  const activeCols = countActiveCols(g)
  if (!activeCols) return

  const topLayer = ny - 1
  for (let i = startIdx; i < endIdx; i++) {
    const row = rows[i]
    const id = row[0]
    const dmg = row[1]
    if (!(dmg > 0)) continue
    const k = id - g.base
    const layer = Math.floor(k / stride)
    if (layer < 0 || layer >= ny) continue
    const col = k - layer * stride
    if (g.columns?.[col] === 0) continue

    const cuts = row[2]
    const failed = dmg >= g.hp && (!cuts || sectionLost(chunkById(id), cuts))
    if (failed) {
      layerFailed[layer]++
      layerDamage[layer] += 1
      colFailed[col]++
      if (layer === topLayer) colTopFailed[col] = 1
    } else {
      layerDamage[layer] += Math.min(1, dmg / g.hp)
    }
    if (!cuts) layerUncut[layer]++
  }

  if (ny === 1) {
    if (layerFailed[0] * 3 < activeCols * 2) return
    const eff = Math.min(1, layerDamage[0] / activeCols)
    const collapsedHeight = eff * g.ch
    const peak = Math.min(MAX_PEAK, Math.max(Math.min(1.0, 0.38 * collapsedHeight), 0.18 * collapsedHeight))
    const fp = buildingFootprint(g)
    if (g.ground <= 0 && !isLand(fp.x, fp.z)) return
    const angle = collapseTilt(g, 0, rows, fp.x, fp.z)
    const shift = Math.min(2.2, peak * 0.2)
    const sx = fp.x + Math.cos(angle) * shift
    const sz = fp.z + Math.sin(angle) * shift
    const keepOnLand = g.ground <= 0 && !isLand(sx, sz)
    const mx = keepOnLand ? fp.x : sx
    const mz = keepOnLand ? fp.z : sz
    const spill = Math.min(4.2, Math.max(1.4, peak * 0.62))
    const rx = fp.width * 0.5 + spill
    const rz = fp.depth * 0.5 + spill
    const boundX = Math.abs(fp.cos) * rx + Math.abs(fp.sin) * rz
    const boundZ = Math.abs(fp.sin) * rx + Math.abs(fp.cos) * rz
    out.push({
      id: g.id, x: mx, z: mz, baseY: g.ground, peak, rx, rz,
      cos: fp.cos, sin: fp.sin, boundX, boundZ,
      a: deterministicSeed(g.id * 173 + 11) * TAU,
      b: deterministicSeed(g.id * 173 + 29) * TAU,
      c: deterministicSeed(g.id * 173 + 53) * TAU,
      angle, glass: g.glass ? 1 : 0, collapsedHeight
    })
    return
  }

  // Detect full-storey upper collapse (>= 2/3 of any upper storey failed).
  let failedUpperLayers = 0
  let firstCollapsedLayer = ny
  for (let l = 1; l < ny; l++) {
    if (layerFailed[l] * 3 >= activeCols * 2) {
      failedUpperLayers++
      if (l < firstCollapsedLayer) firstCollapsedLayer = l
    }
  }
  if (failedUpperLayers > 0 && layerFailed[0] * 3 >= activeCols * 2) {
    firstCollapsedLayer = 0
  }

  // Detect partial wing collapse (subset of columns collapsed through roof).
  let wingCols = 0
  if (failedUpperLayers === 0) {
    for (let c = 0; c < stride; c++) {
      if (colTopFailed[c] && colFailed[c] >= 2) wingCols++
    }
  }

  // Detect final WORLD_REPAIR taper when lower storeys have finished repairing
  // and the top storey is healing smoothly toward 0 without direct-hit cuts.
  const topRepairing = failedUpperLayers === 0 && wingCols === 0 &&
    layerUncut[topLayer] * 3 >= activeCols * 2 && layerDamage[topLayer] > 0

  if (failedUpperLayers === 0 && wingCols === 0 && !topRepairing) return

  let peak = 0
  let collapsedHeight = 0
  let mx = 0, mz = 0, width = 0, depth = 0, cos = 1, sin = 0, angle = 0

  if (failedUpperLayers > 0) {
    let effLayers = 0
    for (let l = 0; l < ny; l++) {
      if (layerDamage[l] <= 0) continue
      // Count collapsed upper storeys plus any damaged/repairing storeys
      // directly involved in the collapse.
      if (l >= firstCollapsedLayer || layerFailed[l] > 0 || layerUncut[l] * 3 >= activeCols * 2) {
        effLayers += layerDamage[l] / activeCols
      }
    }
    collapsedHeight = effLayers * g.ch
    peak = Math.min(MAX_PEAK, Math.max(MIN_PEAK, HEIGHT_RATIO * collapsedHeight))
    const fp = buildingFootprint(g)
    width = fp.width
    depth = fp.depth
    cos = fp.cos
    sin = fp.sin
    angle = collapseTilt(g, firstCollapsedLayer, rows, fp.x, fp.z)
    if (g.ground <= 0 && !isLand(fp.x, fp.z)) return
    const shift = Math.min(2.2, peak * 0.2)
    const sx = fp.x + Math.cos(angle) * shift
    const sz = fp.z + Math.sin(angle) * shift
    const keepOnLand = g.ground <= 0 && !isLand(sx, sz)
    mx = keepOnLand ? fp.x : sx
    mz = keepOnLand ? fp.z : sz
  } else if (wingCols > 0) {
    let effLayers = 0
    let minCX = g.nx, maxCX = -1, minCZ = g.nz, maxCZ = -1
    for (let c = 0; c < stride; c++) {
      if (!colTopFailed[c] || colFailed[c] < 2) continue
      effLayers += colFailed[c] / activeCols
      const cx = c % g.nx, cz = Math.floor(c / g.nx)
      if (cx < minCX) minCX = cx
      if (cx > maxCX) maxCX = cx
      if (cz < minCZ) minCZ = cz
      if (cz > maxCZ) maxCZ = cz
    }
    collapsedHeight = effLayers * g.ch
    peak = Math.min(MAX_PEAK, Math.max(MIN_PEAK, HEIGHT_RATIO * collapsedHeight))
    width = (maxCX - minCX + 1) * g.cw
    depth = (maxCZ - minCZ + 1) * g.cd
    mx = g.left + (minCX + maxCX + 1) * 0.5 * g.cw
    mz = g.back + (minCZ + maxCZ + 1) * 0.5 * g.cd
    if (g.ground <= 0 && !isLand(mx, mz)) return
    angle = TAU * deterministicSeed(g.id + 751)
  } else {
    const topRatio = Math.min(1, layerDamage[topLayer] / activeCols)
    collapsedHeight = topRatio * g.ch
    peak = MIN_PEAK * topRatio
    if (peak < 0.05) return
    const fp = buildingFootprint(g)
    width = fp.width
    depth = fp.depth
    cos = fp.cos
    sin = fp.sin
    angle = TAU * deterministicSeed(g.id + 751)
    if (g.ground <= 0 && !isLand(fp.x, fp.z)) return
    const shift = Math.min(2.2, peak * 0.2)
    const sx = fp.x + Math.cos(angle) * shift
    const sz = fp.z + Math.sin(angle) * shift
    const keepOnLand = g.ground <= 0 && !isLand(sx, sz)
    mx = keepOnLand ? fp.x : sx
    mz = keepOnLand ? fp.z : sz
  }

  const spill = Math.min(4.2, Math.max(1.4, peak * 0.62))
  const rx = width * 0.5 + spill
  const rz = depth * 0.5 + spill
  const boundX = Math.abs(cos) * rx + Math.abs(sin) * rz
  const boundZ = Math.abs(sin) * rx + Math.abs(cos) * rz

  out.push({
    id: g.id,
    x: mx,
    z: mz,
    baseY: g.ground,
    peak,
    rx,
    rz,
    cos,
    sin,
    boundX,
    boundZ,
    a: deterministicSeed(g.id * 173 + 11) * TAU,
    b: deterministicSeed(g.id * 173 + 29) * TAU,
    c: deterministicSeed(g.id * 173 + 53) * TAU,
    angle,
    glass: g.glass ? 1 : 0,
    collapsedHeight
  })
}

const moundCache = new WeakMap()
let lastRows = null
let lastResult = EMPTY

function deriveMounds(rows) {
  if (!rows?.length) return EMPTY
  if (rows === lastRows) return lastResult
  const cached = moundCache.get(rows)
  if (cached) {
    lastRows = rows
    lastResult = cached
    return cached
  }

  const items = []
  let i = 0
  const n = rows.length
  let sorted = true
  for (let k = 1; k < n; k++) {
    if (rows[k][0] < rows[k - 1][0]) { sorted = false; break }
  }
  const ordered = sorted ? rows : rows.slice().sort((a, b) => a[0] - b[0])

  while (i < n) {
    const id = ordered[i][0]
    if (isDynamicId(id) || isStaticPropId(id) || isRoadCraterId(id)) {
      i++
      continue
    }
    const g = gridForId(id)
    if (!g) {
      i++
      continue
    }
    let j = i + 1
    while (j < n && ordered[j][0] < g.end) j++
    const elevatedBase = g.site.base !== undefined && g.site.base > 0.1
    if (!g.site.kind && (g.ny >= 2 || (g.ch >= SINGLE_LAYER_MIN_H && !elevatedBase && !hasMeasuredPanels(g.site.lot))) && g.landmark?.key !== 'wheel') {
      evaluateGrid(g, ordered, i, j, items)
    }
    i = j
  }

  let result = EMPTY
  if (items.length) {
    let minX = Infinity, maxX = -Infinity
    let minZ = Infinity, maxZ = -Infinity
    let minY = Infinity, maxY = -Infinity
    for (let k = 0; k < items.length; k++) {
      const m = items[k]
      if (m.x - m.boundX < minX) minX = m.x - m.boundX
      if (m.x + m.boundX > maxX) maxX = m.x + m.boundX
      if (m.z - m.boundZ < minZ) minZ = m.z - m.boundZ
      if (m.z + m.boundZ > maxZ) maxZ = m.z + m.boundZ
      if (m.baseY - 0.5 < minY) minY = m.baseY - 0.5
      if (m.baseY + m.peak > maxY) maxY = m.baseY + m.peak
    }
    result = { items, minX, maxX, minZ, maxZ, minY, maxY }
  }
  moundCache.set(rows, result)
  lastRows = rows
  lastResult = result
  return result
}

// Analytic concrete-heap mound elevation shared 1:1 with the GPU vertex shader.
// Strict properties: equals baseY + peak at center (u=0, v=0), never exceeds
// baseY + peak anywhere, and blends seamlessly to baseY at r=1.
export function moundHeightAt(m, x, z) {
  const dx = x - m.x
  const dz = z - m.z
  const lx = dx * m.cos - dz * m.sin
  const lz = dx * m.sin + dz * m.cos
  const u = lx / m.rx
  const v = lz / m.rz
  const r2 = u * u + v * v
  if (r2 >= 1) return -Infinity
  const s = 1 - r2
  const wave = 1 + 0.14 * r2 * (
    Math.sin(u * 5.2 + m.a) * Math.cos(v * 4.8 + m.b) +
    0.5 * Math.cos(u * 3.4 - v * 3.9 + m.c)
  )
  const h = m.peak * s * (0.42 + 0.58 * s) * wave
  return m.baseY + (h > m.peak ? m.peak : h)
}

export function activeRubbleMounds(damageChunks) {
  return deriveMounds(damageChunks).items
}

// Fast allocation-free elevation query so Gundams can walk, stand and boost on
// persistent rubble piles. Respects elevated podium mounds and bodyHeight=0 probes.
export function rubbleFloorAt(x, z, damageChunks, feetY = Infinity, bodyHeight = 3.2) {
  const set = deriveMounds(damageChunks)
  const items = set.items
  if (!items.length || x < set.minX || x > set.maxX || z < set.minZ || z > set.maxZ) return -Infinity
  let top = -Infinity
  for (let i = 0; i < items.length; i++) {
    const m = items[i]
    if (Math.abs(x - m.x) > m.boundX || Math.abs(z - m.z) > m.boundZ) continue
    if (bodyHeight !== 0 && m.baseY >= feetY + bodyHeight - 1e-6) continue
    const h = moundHeightAt(m, x, z)
    if (h > top && (bodyHeight !== 0 || h <= feetY + 1e-6)) top = h
  }
  return top
}

// Fast allocation-free ray obstruction against active rubble mounds so pilots
// can take solid cover behind collapsed concrete piles.
export function rubbleRay(from, dx, dy, dz, best, damageChunks, pad = 0) {
  const set = deriveMounds(damageChunks)
  const items = set.items
  if (!items.length || best <= 0) return best
  const limit = best < 1 ? best : 1
  const fx = from.x, fy = from.y, fz = from.z
  const ex = fx + dx * limit, ey = fy + dy * limit, ez = fz + dz * limit
  const rMinY = (fy < ey ? fy : ey) - pad
  const rMaxY = (fy > ey ? fy : ey) + pad
  if (rMinY > set.maxY || rMaxY < set.minY) return best
  const rMinX = fx < ex ? fx : ex, rMaxX = fx > ex ? fx : ex
  if (rMaxX < set.minX || rMinX > set.maxX) return best
  const rMinZ = fz < ez ? fz : ez, rMaxZ = fz > ez ? fz : ez
  if (rMaxZ < set.minZ || rMinZ > set.maxZ) return best

  const rayLen = Math.hypot(dx, dy, dz)
  for (let i = 0; i < items.length; i++) {
    const m = items[i]
    let enter = 0, exit = best < 1 ? best : 1
    // X slab
    if (dx === 0) {
      if (Math.abs(fx - m.x) > m.boundX) continue
    } else {
      const inv = 1 / dx
      let t0 = (m.x - m.boundX - fx) * inv
      let t1 = (m.x + m.boundX - fx) * inv
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp }
      if (t0 > enter) enter = t0
      if (t1 < exit) exit = t1
      if (enter > exit) continue
    }
    // Z slab
    if (dz === 0) {
      if (Math.abs(fz - m.z) > m.boundZ) continue
    } else {
      const inv = 1 / dz
      let t0 = (m.z - m.boundZ - fz) * inv
      let t1 = (m.z + m.boundZ - fz) * inv
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp }
      if (t0 > enter) enter = t0
      if (t1 < exit) exit = t1
      if (enter > exit) continue
    }
    // Y slab
    const loY = m.baseY - 0.5
    const hiY = m.baseY + m.peak + pad
    if (dy === 0) {
      if (fy < loY || fy > hiY) continue
    } else {
      const inv = 1 / dy
      let t0 = (loY - fy) * inv
      let t1 = (hiY - fy) * inv
      if (t0 > t1) { const tmp = t0; t0 = t1; t1 = tmp }
      if (t0 > enter) enter = t0
      if (t1 < exit) exit = t1
      if (enter > exit) continue
    }
    if (enter >= best) continue

    // Analytical vertical / degenerate ray path.
    if (dx === 0 && dz === 0) {
      const surf = moundHeightAt(m, fx, fz)
      if (surf === -Infinity) continue
      const yAtEnter = fy + enter * dy - pad
      if (yAtEnter <= surf && yAtEnter >= loY) {
        best = enter
      } else if (dy < 0) {
        const hitT = (surf + pad - fy) / dy
        if (hitT >= enter && hitT <= exit && hitT < best) best = hitT
      }
      continue
    }

    const span = rayLen * (exit - enter)
    const steps = Math.min(96, Math.max(2, Math.ceil(span / 0.35)))
    const dt = (exit - enter) / steps
    for (let s = 0; s <= steps; s++) {
      let hi = enter + s * dt
      if (hi >= best) break
      const py = fy + hi * dy - pad
      if (py < loY) continue
      const surf = moundHeightAt(m, fx + hi * dx, fz + hi * dz)
      if (py > surf) continue
      if (s === 0) {
        best = hi
        break
      }
      let lo = enter + (s - 1) * dt
      for (let b = 0; b < 7; b++) {
        const mid = (lo + hi) * 0.5
        const my = fy + mid * dy - pad
        if (my >= loY && my <= moundHeightAt(m, fx + mid * dx, fz + mid * dz)) hi = mid
        else lo = mid
      }
      if (hi < best) best = hi
      break
    }
  }
  return best
}

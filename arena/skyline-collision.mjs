import { landmarks } from './landmarks.mjs'
import { landmarkLot } from './lm-survey.mjs'
import { summitMasts } from './terrain-height.mjs'
import { sites } from './skyline-sites.mjs'
import { surveyContactDistricts, surveyDistrictOf, surveyContourOf } from './survey-registry.mjs'
import { AABB_MODE_XZ_FOOTPRINT, createAabbSlab, isWasmSimdActive } from './wasm-accel.mjs'

const WASM_CALLS_KEY = Symbol.for('sdg.arena.wasmCalls')
const bumpWasmCalls = () => { globalThis[WASM_CALLS_KEY] = (globalThis[WASM_CALLS_KEY] || 0) + 1 }

const builderGrid = new Map()
const cell = v => Math.floor(v / 12)
const key = (x, z) => x + 1024 * z
export const buildings = []
export const structures = []
export const contactMargin = 1e-9

function insert(box, landmark) {
  if (landmark) box.landmark = landmark
  const buildingIdx = buildings.length
  buildings.push(box)
  const { x, z, w, d } = box
  const endX = cell(x + w / 2), endZ = cell(z + d / 2)
  for (let i = cell(x - w / 2); i <= endX; i++) {
    for (let j = cell(z - d / 2); j <= endZ; j++) {
      const index = key(i, j)
      let list = builderGrid.get(index)
      if (!list) builderGrid.set(index, list = [])
      list.push(buildingIdx)
    }
  }
}

// Tightly fit a few axis-aligned slabs along the longest side of each
// irregular footprint. One bounding box alone would obstruct diagonal roads.
function indexSite(site, landmark) {
  const {x,z,lot,h}=site
  // Match the visible plinth on the downhill side of surveyed buildings.
  // The city mesh sinks nine units below the terrain sample at its centre.
  const base=landmark ? -1 : Math.max(-3,site.ground-9)
  const startBox=buildings.length
  structures.push({site,landmark,start:startBox})

  // Preserve open courtyards and harbour approaches. These measured strips
  // share a single structure and use the same damage columns as the lot.
  const contour=surveyContourOf(lot)
  if (contour) {
    for (const [x0,z0,x1,z1] of contour) {
      insert({ x:(x0+x1)/2000, z:(z0+z1)/2000, w:(x1-x0)/1000+1e-7, d:(z1-z0)/1000+1e-7, h, base },landmark)
    }
    return
  }

  let left = Infinity, right = -Infinity, back = Infinity, front = -Infinity
  let area = 0
  for (let i = 5, j = lot.length - 2; i < lot.length; j = i, i += 2) {
    left = Math.min(left, lot[i])
    right = Math.max(right, lot[i])
    back = Math.min(back, lot[i + 1])
    front = Math.max(front, lot[i + 1])
    area += lot[j] * lot[i + 1] - lot[j + 1] * lot[i]
  }
  const w = right - left, d = front - back
  if (area >= 1.8 * w * d || Math.max(w, d) <= 19) {
    insert({ x: x + (left + right) / 20, z: z + (back + front) / 20, w: w / 10, d: d / 10, h, base }, landmark)
    return
  }
  const alongZ = d > w
  const along = alongZ ? 1 : 0, across = 1 - along
  const start = alongZ ? back : left
  const length = Math.max(w, d)
  const count = landmark ? Math.min(24, Math.ceil(length / 8)) : Math.min(12, Math.ceil(length / 14))
  const step = length / count
  for (let s = 0; s < count; s++) {
    const a = start + s * step, b = a + step
    let lo = Infinity, hi = -Infinity
    for (let i = 5, j = lot.length - 2; i < lot.length; j = i, i += 2) {
      const u = lot[i + along], v = lot[j + along]
      if ((u < a && v < a) || (u > b && v > b)) continue
      const m = lot[i + across], n = lot[j + across]
      const slope = u === v ? 0 : (n - m) / (v - u)
      const r = m + (Math.max(a, Math.min(u, b)) - u) * slope
      const q = n + (Math.max(a, Math.min(v, b)) - v) * slope
      lo = Math.min(lo, r, q)
      hi = Math.max(hi, r, q)
    }
    const center = (a + b) / 20, mid = (lo + hi) / 20
    // Allow a sub-micron overlap. Reconstructing extents from world-space
    // centres can otherwise leave a numerical gap at the exact slab seam.
    const wide = step / 10 + 1e-7, deep = (hi - lo) / 10 + 1e-7
    insert(alongZ
      ? { x: x + mid, z: z + center, w: deep, d: wide, h, base }
      : { x: x + center, z: z + mid, w: wide, d: deep, h, base }, landmark)
  }
}

// Keep the same contact volumes while optional survey textures are streaming.
for (const landmark of landmarks) {
  const site = landmarkLot(landmark)
  if (site) indexSite(site,landmark)
  else {
    structures.push({site:landmark,landmark,start:buildings.length})
    insert(landmark)
  }
}
for (const site of sites) {
  const start = buildings.length
  indexSite(site)
  // Tag Peak proxy slabs only; never changes global building IDs
  const district = surveyDistrictOf(site.lot)
  if (district === 17) {
    for (let i = start; i < buildings.length; i++) buildings[i].peakProxy = true
  } else if (district === 19) {
    for (let i = start; i < buildings.length; i++) buildings[i].peakHomesProxy = true
  }
}
// Contact order fixes multiplayer cell IDs independently of texture load order.
for (const area of surveyContactDistricts) {
  for (const [x,z,w,d,h,ground] of area.boxes) {
    const box = ground === undefined ? {x,z,w,d,h} : {x,z,w,d,h,ground,base:ground}
    structures.push({site:box,start:buildings.length})
    insert(box)
  }
}
for (let i=0;i<structures.length;i++) {
  const structure=structures[i]
  structure.end=structures[i+1]?.start ?? buildings.length
}
for (const mast of summitMasts) insert(mast)

// Freeze the spatial grid into a compact CSR structure and release the temporary Map + arrays.
const gridKeys = new Int32Array(builderGrid.size)
let keyWrite = 0
let totalRefs = 0
for (const [k, list] of builderGrid) {
  gridKeys[keyWrite++] = k
  totalRefs += list.length
}
gridKeys.sort()
const gridOffsets = new Uint32Array(gridKeys.length + 1)
const gridItems = new Uint32Array(totalRefs)
let refWrite = 0
for (let i = 0; i < gridKeys.length; i++) {
  gridOffsets[i] = refWrite
  const list = builderGrid.get(gridKeys[i])
  for (let j = 0; j < list.length; j++) gridItems[refWrite++] = list[j]
}
gridOffsets[gridKeys.length] = refWrite
builderGrid.clear()

function findGridCell(index) {
  let lo = 0, hi = gridKeys.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const k = gridKeys[mid]
    if (k < index) lo = mid + 1
    else if (k > index) hi = mid - 1
    else return mid
  }
  return -1
}

export function nearBuildings(x, z, radius = 5, out = []) {
  out.length = 0
  radius += contactMargin
  const minX = cell(x - radius), minZ = cell(z - radius)
  const maxX = cell(x + radius), maxZ = cell(z + radius)
  for (let i = minX; i <= maxX; i++) {
    for (let j = minZ; j <= maxZ; j++) {
      const slot = findGridCell(key(i, j))
      if (slot < 0) continue
      const start = gridOffsets[slot]
      const end = gridOffsets[slot + 1]
      for (let k = start; k < end; k++) {
        const box = buildings[gridItems[k]]
        if (Math.abs(box.x - x) > radius + box.w / 2 ||
            Math.abs(box.z - z) > radius + box.d / 2) continue
        // Emit each candidate once, in the first shared grid cell.
        if (i > minX && cell(box.x - box.w / 2) < i) continue
        if (j > minZ && cell(box.z - box.d / 2) < j) continue
        out.push(box)
      }
    }
  }
  return out
}

let simdBuildingSlab = null
let simdBuildingCount = 0
function ensureBuildingSlab() {
  if (!isWasmSimdActive() || buildings.length === 0) return null
  if (!simdBuildingSlab || simdBuildingSlab.backend !== 'wasm-simd' || simdBuildingCount !== buildings.length) {
    simdBuildingSlab = createAabbSlab(buildings.length)
    simdBuildingSlab.packBoxes(buildings)
    simdBuildingCount = buildings.length
  }
  return simdBuildingSlab
}

/**
 * Optional WASM SIMD128-accelerated XZ footprint query matching `nearBuildings` 1:1.
 * Automatically falls back to the pure-JS spatial grid when WASM SIMD is inactive (DO/Node).
 */
export function nearBuildingsSimd(x, z, radius = 5, out = []) {
  const slab = ensureBuildingSlab()
  if (!slab) return nearBuildings(x, z, radius, out)
  out.length = 0
  slab.hitTest(x, 0, z, 0, 0, 0, radius, 1, AABB_MODE_XZ_FOOTPRINT)
  bumpWasmCalls()
  const hit = slab.outHit
  const n = buildings.length
  for (let i = 0; i < n; i++) {
    if (hit[i]) out.push(buildings[i])
  }
  return out
}

/**
 * Batch XZ footprint queries returning per-query candidate arrays.
 * Uses WASM SIMD slab when active, exact pure-JS `nearBuildings` fallback otherwise.
 */
export function nearBuildingsBatch(queries, out = []) {
  out.length = queries.length
  const slab = ensureBuildingSlab()
  if (!slab) {
    for (let q = 0; q < queries.length; q++) {
      const item = queries[q]
      out[q] = nearBuildings(item.x, item.z, item.radius ?? 5, out[q] || [])
    }
    return out
  }
  const hit = slab.outHit
  const n = buildings.length
  for (let q = 0; q < queries.length; q++) {
    const item = queries[q]
    const list = out[q] || []
    list.length = 0
    slab.hitTest(item.x, 0, item.z, 0, 0, 0, item.radius ?? 5, 1, AABB_MODE_XZ_FOOTPRINT)
    bumpWasmCalls()
    for (let i = 0; i < n; i++) {
      if (hit[i]) list.push(buildings[i])
    }
    out[q] = list
  }
  return out
}

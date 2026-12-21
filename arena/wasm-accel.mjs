// Zero-COEP / zero-SharedArrayBuffer WASM SIMD hot-path bridge with exact JS fallback.
// Keeps arena/sim.mjs and Cloudflare Durable Objects 100% isomorphic (zero WASM requirement).

export const CONTACT_MARGIN = 1e-9
export const WASM_PAGE_BYTES = 65536
export const INTERP_LINEAR = 0
export const INTERP_HERMITE = 1
export const AABB_MODE_RAY = 0
export const AABB_MODE_SPHERE = 1
export const AABB_MODE_XZ_FOOTPRINT = 2
export const STATE_FLAG_SKIP = 1
export const STATE_FLAG_DEAD_RECKON = 2
export const LOD_CULLED = 255

const TAU_HI = 6.28314208984375 // 0x40c90f00
const TAU_LO = 4.3217337e-5
const INV_TAU = 0.15915494309189535

// Minimal valid WebAssembly module containing a single v128.const opcode to probe SIMD128 support.
const SIMD_PROBE_BYTES = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x16, 0x01, 0x14, 0x00,
  0xfd, 0x0c,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b,
])

const align4 = n => (n + 3) & ~3
const align16 = n => (n + 15) & ~15

function hasWasmSimdSupport() {
  try {
    return typeof WebAssembly === 'object' &&
      typeof WebAssembly.validate === 'function' &&
      WebAssembly.validate(SIMD_PROBE_BYTES)
  } catch {
    return false
  }
}

function wrapAngleRad(turn) {
  const scaled = Math.fround(turn * INV_TAU)
  // Match IEEE round-to-nearest-even (f32x4_nearest).
  const floorVal = Math.floor(scaled + 0.5)
  const k = (scaled + 0.5 - floorVal === 0 && (floorVal & 1) !== 0) ? floorVal - 1 : floorVal
  return (turn - k * TAU_HI) - k * TAU_LO
}

/**
 * Pure-JS reference implementation for batch_aabb_hit_test matching Rust SIMD semantics.
 */
export function batchAabbHitTestJS(
  bx, bz, bhw, bhd, bbase, bh, count,
  ox, oy, oz, dx, dy, dz, radius, maxT, mode,
  outT, outHit,
) {
  const n = count | 0
  if (n <= 0) return mode === AABB_MODE_RAY ? -1 : 0
  const pad = radius + CONTACT_MARGIN

  if (mode === AABB_MODE_RAY) {
    const invDx = dx !== 0 ? 1 / dx : 0
    const invDy = dy !== 0 ? 1 / dy : 0
    const invDz = dz !== 0 ? 1 / dz : 0
    let bestT = maxT
    let bestIdx = -1

    for (let i = 0; i < n; i++) {
      const cx = bx[i]
      const cz = bz[i]
      const hw = bhw[i] + pad
      const hd = bhd[i] + pad
      const loY = bbase[i] - pad
      const hiY = bh[i] + pad
      let tn = 0
      let tf = maxT
      let hit = true

      if (dx === 0) {
        if (ox < cx - hw || ox > cx + hw) hit = false
      } else {
        const t0 = (cx - hw - ox) * invDx
        const t1 = (cx + hw - ox) * invDx
        const lo = t0 < t1 ? t0 : t1
        const hi = t0 > t1 ? t0 : t1
        if (lo > tn) tn = lo
        if (hi < tf) tf = hi
      }
      if (hit) {
        if (dy === 0) {
          if (oy < loY || oy > hiY) hit = false
        } else {
          const t0 = (loY - oy) * invDy
          const t1 = (hiY - oy) * invDy
          const lo = t0 < t1 ? t0 : t1
          const hi = t0 > t1 ? t0 : t1
          if (lo > tn) tn = lo
          if (hi < tf) tf = hi
        }
      }
      if (hit) {
        if (dz === 0) {
          if (oz < cz - hd || oz > cz + hd) hit = false
        } else {
          const t0 = (cz - hd - oz) * invDz
          const t1 = (cz + hd - oz) * invDz
          const lo = t0 < t1 ? t0 : t1
          const hi = t0 > t1 ? t0 : t1
          if (lo > tn) tn = lo
          if (hi < tf) tf = hi
        }
      }

      if (hit && tn <= tf) {
        outT[i] = tn
        outHit[i] = 1
        if (tn < bestT || (tn === bestT && bestIdx < 0)) {
          bestT = tn
          bestIdx = i
        }
      } else {
        outT[i] = Infinity
        outHit[i] = 0
      }
    }
    return bestIdx
  }

  let hitCount = 0
  if (mode === AABB_MODE_SPHERE) {
    const padSq = pad * pad
    for (let i = 0; i < n; i++) {
      const cx0 = bx[i], hw = bhw[i]
      const cz0 = bz[i], hd = bhd[i]
      const loY = bbase[i], hiY = bh[i]
      const minX = cx0 - hw, maxX = cx0 + hw
      const minZ = cz0 - hd, maxZ = cz0 + hd
      const cx = ox < minX ? minX : (ox > maxX ? maxX : ox)
      const cy = oy < loY ? loY : (oy > hiY ? hiY : oy)
      const cz = oz < minZ ? minZ : (oz > maxZ ? maxZ : oz)
      const ex = ox - cx
      const ey = oy - cy
      const ez = oz - cz
      const d2 = ex * ex + ey * ey + ez * ez
      outT[i] = d2
      const hit = d2 <= padSq ? 1 : 0
      outHit[i] = hit
      hitCount += hit
    }
    return hitCount
  }

  // AABB_MODE_XZ_FOOTPRINT matching arena/skyline-collision.mjs nearBuildings.
  for (let i = 0; i < n; i++) {
    const ex = bx[i] - ox
    const ez = bz[i] - oz
    const d2 = ex * ex + ez * ez
    outT[i] = d2
    const hit = (Math.abs(ex) <= pad + bhw[i] && Math.abs(ez) <= pad + bhd[i]) ? 1 : 0
    outHit[i] = hit
    hitCount += hit
  }
  return hitCount
}

/**
 * Pure-JS reference implementation for batch_frustum_distance_lod matching Three.js Frustum.intersectsSphere.
 */
export function batchFrustumDistanceLodJS(
  cx, cy, cz, cr, count, planes,
  camX, camY, camZ, lod0Sq, lod1Sq, lod2Sq,
  outDistSq, outLod,
) {
  const n = count | 0
  if (n <= 0) return 0
  const p0x = planes[0], p0y = planes[1], p0z = planes[2], p0d = planes[3]
  const p1x = planes[4], p1y = planes[5], p1z = planes[6], p1d = planes[7]
  const p2x = planes[8], p2y = planes[9], p2z = planes[10], p2d = planes[11]
  const p3x = planes[12], p3y = planes[13], p3z = planes[14], p3d = planes[15]
  const p4x = planes[16], p4y = planes[17], p4z = planes[18], p4d = planes[19]
  const p5x = planes[20], p5y = planes[21], p5z = planes[22], p5d = planes[23]

  let visibleCount = 0
  for (let i = 0; i < n; i++) {
    const x = cx[i], y = cy[i], z = cz[i], negR = -cr[i]
    const dx = x - camX
    const dy = y - camY
    const dz = z - camZ
    const d2 = dx * dx + dy * dy + dz * dz
    outDistSq[i] = d2

    if (
      p0x * x + p0y * y + p0z * z + p0d < negR ||
      p1x * x + p1y * y + p1z * z + p1d < negR ||
      p2x * x + p2y * y + p2z * z + p2d < negR ||
      p3x * x + p3y * y + p3z * z + p3d < negR ||
      p4x * x + p4y * y + p4z * z + p4d < negR ||
      p5x * x + p5y * y + p5z * z + p5d < negR
    ) {
      outLod[i] = LOD_CULLED
      continue
    }
    outLod[i] = (d2 > lod0Sq ? 1 : 0) + (d2 > lod1Sq ? 1 : 0) + (d2 > lod2Sq ? 1 : 0)
    visibleCount++
  }
  return visibleCount
}

/**
 * Pure-JS reference implementation for batch_interpolate_states matching arena/network-smoothing.mjs.
 */
export function batchInterpolateStatesJS(
  aBase, bBase, stride, frac, flags, count,
  maxJumpSq, dtSpan, mode,
  outBase, outFlags,
) {
  const n = count | 0
  if (n <= 0) return 0
  const s = stride | 0
  const useHermite = mode === INTERP_HERMITE && dtSpan > 1e-6
  const invDt = useHermite ? 1 / dtSpan : 0
  let fallbackCount = 0

  for (let i = 0; i < n; i++) {
    const bx = bBase[i]
    const by = bBase[s + i]
    const bz = bBase[2 * s + i]
    const bvx = bBase[3 * s + i]
    const bvy = bBase[4 * s + i]
    const bvz = bBase[5 * s + i]
    const byaw = bBase[6 * s + i]
    const bpitch = bBase[7 * s + i]
    const fl = flags[i]
    const t = frac[i]

    if (fl & STATE_FLAG_SKIP) {
      outBase[i] = bx
      outBase[s + i] = by
      outBase[2 * s + i] = bz
      outBase[3 * s + i] = bvx
      outBase[4 * s + i] = bvy
      outBase[5 * s + i] = bvz
      outBase[6 * s + i] = byaw
      outBase[7 * s + i] = bpitch
      outFlags[i] = 1
      fallbackCount++
      continue
    }

    if (fl & STATE_FLAG_DEAD_RECKON) {
      const edx = bvx * t
      const edy = bvy * t
      const edz = bvz * t
      if (edx * edx + edy * edy + edz * edz > maxJumpSq) {
        outBase[i] = bx
        outBase[s + i] = by
        outBase[2 * s + i] = bz
        outFlags[i] = 1
        fallbackCount++
      } else {
        outBase[i] = bx + edx
        outBase[s + i] = by + edy
        outBase[2 * s + i] = bz + edz
        outFlags[i] = 0
      }
      outBase[3 * s + i] = bvx
      outBase[4 * s + i] = bvy
      outBase[5 * s + i] = bvz
      outBase[6 * s + i] = byaw
      outBase[7 * s + i] = bpitch
      continue
    }

    const ax = aBase[i]
    const ay = aBase[s + i]
    const az = aBase[2 * s + i]
    const dx = bx - ax
    const dy = by - ay
    const dz = bz - az
    if (dx * dx + dy * dy + dz * dz > maxJumpSq) {
      outBase[i] = bx
      outBase[s + i] = by
      outBase[2 * s + i] = bz
      outBase[3 * s + i] = bvx
      outBase[4 * s + i] = bvy
      outBase[5 * s + i] = bvz
      outBase[6 * s + i] = byaw
      outBase[7 * s + i] = bpitch
      outFlags[i] = 1
      fallbackCount++
      continue
    }

    const avx = aBase[3 * s + i]
    const avy = aBase[4 * s + i]
    const avz = aBase[5 * s + i]
    const ayaw = aBase[6 * s + i]
    const apitch = aBase[7 * s + i]

    if (useHermite) {
      const t2 = t * t
      const t3 = t2 * t
      const h00 = 2 * t3 - 3 * t2 + 1
      const h10 = t3 - 2 * t2 + t
      const h01 = -2 * t3 + 3 * t2
      const h11 = t3 - t2
      const cP = (6 * t2 - 6 * t) * invDt
      const cV0 = 3 * t2 - 4 * t + 1
      const cV1 = 3 * t2 - 2 * t
      outBase[i] = h00 * ax + h01 * bx + dtSpan * (h10 * avx + h11 * bvx)
      outBase[s + i] = h00 * ay + h01 * by + dtSpan * (h10 * avy + h11 * bvy)
      outBase[2 * s + i] = h00 * az + h01 * bz + dtSpan * (h10 * avz + h11 * bvz)
      outBase[3 * s + i] = cV0 * avx + cV1 * bvx + cP * (ax - bx)
      outBase[4 * s + i] = cV0 * avy + cV1 * bvy + cP * (ay - by)
      outBase[5 * s + i] = cV0 * avz + cV1 * bvz + cP * (az - bz)
    } else {
      outBase[i] = ax + dx * t
      outBase[s + i] = ay + dy * t
      outBase[2 * s + i] = az + dz * t
      outBase[3 * s + i] = avx + (bvx - avx) * t
      outBase[4 * s + i] = avy + (bvy - avy) * t
      outBase[5 * s + i] = avz + (bvz - avz) * t
    }
    outBase[6 * s + i] = ayaw + wrapAngleRad(byaw - ayaw) * t
    outBase[7 * s + i] = apitch + (bpitch - apitch) * t
    outFlags[i] = 0
  }
  return fallbackCount
}

const runtime = {
  active: false,
  backend: 'js',
  reason: 'not-initialized',
  version: 0,
  features: 0,
  heapBase: 0,
  exports: null,
  memory: null,
  gen: 0,
  cursor: 0,
  growCount: 0,
  jsBuffer: null,
  jsCursor: 0,
  jsGen: 0,
  scratchAabb: null,
  scratchSphere: null,
  scratchState: null,
}

function resetScratch() {
  runtime.scratchAabb = null
  runtime.scratchSphere = null
  runtime.scratchState = null
}

function ensureWasmBytes(minBytes) {
  const mem = runtime.memory
  const curBytes = mem.buffer.byteLength
  if (minBytes <= curBytes) return
  const target = Math.max(minBytes, curBytes + (curBytes >> 1))
  const deltaPages = Math.ceil((target - curBytes) / WASM_PAGE_BYTES)
  mem.grow(deltaPages)
  runtime.gen++
  runtime.growCount++
}

function ensureJsBytes(minBytes) {
  if (!runtime.jsBuffer) {
    const cap = Math.max(WASM_PAGE_BYTES, align16(minBytes))
    runtime.jsBuffer = new ArrayBuffer(cap)
    runtime.jsGen++
    return
  }
  const curBytes = runtime.jsBuffer.byteLength
  if (minBytes <= curBytes) return
  const nextBytes = align16(Math.max(minBytes, curBytes + (curBytes >> 1)))
  const next = new ArrayBuffer(nextBytes)
  new Uint8Array(next).set(new Uint8Array(runtime.jsBuffer))
  runtime.jsBuffer = next
  runtime.jsGen++
  runtime.growCount++
}

function allocInBackend(backend, byteLength, align = 16) {
  const a = align < 4 ? 4 : align
  if (backend === 'wasm-simd' && runtime.active && runtime.memory) {
    const offset = (runtime.cursor + a - 1) & ~(a - 1)
    const end = offset + byteLength
    ensureWasmBytes(end)
    runtime.cursor = end
    return offset
  }
  const offset = (runtime.jsCursor + a - 1) & ~(a - 1)
  const end = offset + byteLength
  ensureJsBytes(end)
  runtime.jsCursor = end
  return offset
}

function backendBuffer(backend) {
  return backend === 'wasm-simd' && runtime.active && runtime.memory
    ? runtime.memory.buffer
    : runtime.jsBuffer
}

function backendGen(backend) {
  return backend === 'wasm-simd' && runtime.active ? runtime.gen : runtime.jsGen
}

/** Reset accelerator back to pure-JS fallback (primarily for testing and cleanup). */
export function resetWasmAccel(reason = 'reset') {
  runtime.active = false
  runtime.backend = 'js'
  runtime.reason = reason
  runtime.version = 0
  runtime.features = 0
  runtime.heapBase = 0
  runtime.exports = null
  runtime.memory = null
  runtime.cursor = 0
  runtime.gen = 0
  runtime.jsBuffer = null
  runtime.jsCursor = 0
  runtime.jsGen = 0
  runtime.growCount = 0
  resetScratch()
}

/** Returns true when genuine Rust WASM SIMD128 acceleration is loaded and active. */
export function isWasmSimdActive() {
  return runtime.active && runtime.backend === 'wasm-simd'
}

/** Snapshot diagnostics for telemetry and tests. */
export function getWasmAccelInfo() {
  const memoryBytes = runtime.active && runtime.memory
    ? runtime.memory.buffer.byteLength
    : (runtime.jsBuffer?.byteLength ?? 0)
  const allocatedBytes = runtime.active
    ? Math.max(0, runtime.cursor - runtime.heapBase)
    : runtime.jsCursor
  return {
    active: runtime.active,
    backend: runtime.backend,
    reason: runtime.reason,
    version: runtime.version,
    features: runtime.features,
    heapBase: runtime.heapBase,
    memoryBytes,
    allocatedBytes,
    growCount: runtime.growCount,
  }
}

async function instantiateInput(wasmUrlOrBytes) {
  if (wasmUrlOrBytes instanceof WebAssembly.Module) {
    return WebAssembly.instantiate(wasmUrlOrBytes, {})
  }
  if (wasmUrlOrBytes instanceof ArrayBuffer || ArrayBuffer.isView(wasmUrlOrBytes)) {
    const view = wasmUrlOrBytes instanceof ArrayBuffer
      ? wasmUrlOrBytes
      : new Uint8Array(wasmUrlOrBytes.buffer, wasmUrlOrBytes.byteOffset, wasmUrlOrBytes.byteLength)
    const { instance } = await WebAssembly.instantiate(view, {})
    return instance
  }
  if (typeof wasmUrlOrBytes === 'string' || (typeof URL !== 'undefined' && wasmUrlOrBytes instanceof URL)) {
    if (typeof fetch !== 'function') {
      throw new Error('fetch-unavailable')
    }
    const resp = await fetch(wasmUrlOrBytes)
    if (!resp.ok) throw new Error(`http-${resp.status}`)
    if (typeof WebAssembly.instantiateStreaming === 'function') {
      try {
        const { instance } = await WebAssembly.instantiateStreaming(resp.clone(), {})
        return instance
      } catch {
        // Fallback when server omits application/wasm MIME type or streaming fails.
      }
    }
    const bytes = await resp.arrayBuffer()
    const { instance } = await WebAssembly.instantiate(bytes, {})
    return instance
  }
  throw new Error('missing-wasm-source')
}

/**
 * Initialize Rust WASM SIMD128 hot-path accelerator.
 * Accepts a URL string, URL object, ArrayBuffer, TypedArray, or precompiled WebAssembly.Module.
 * Falls back silently to exact pure-JS reference implementations when unavailable or blocked by CSP.
 */
export async function initWasmAccel(wasmUrlOrBytes) {
  if (!wasmUrlOrBytes) {
    resetWasmAccel('no-wasm-source')
    return getWasmAccelInfo()
  }
  if (!hasWasmSimdSupport()) {
    resetWasmAccel('simd128-unsupported')
    return getWasmAccelInfo()
  }
  try {
    const instance = await instantiateInput(wasmUrlOrBytes)
    const ex = instance.exports
    if (
      !ex?.memory ||
      typeof ex.arena_simd_version !== 'function' ||
      typeof ex.arena_simd_features !== 'function' ||
      typeof ex.arena_simd_heap_base !== 'function' ||
      typeof ex.batch_aabb_hit_test !== 'function' ||
      typeof ex.batch_frustum_distance_lod !== 'function' ||
      typeof ex.batch_interpolate_states !== 'function'
    ) {
      resetWasmAccel('invalid-exports')
      return getWasmAccelInfo()
    }
    const features = ex.arena_simd_features() >>> 0
    if ((features & 1) === 0) {
      resetWasmAccel('missing-simd-feature')
      return getWasmAccelInfo()
    }
    const heapBase = align16(ex.arena_simd_heap_base() >>> 0)
    runtime.active = true
    runtime.backend = 'wasm-simd'
    runtime.reason = null
    runtime.version = ex.arena_simd_version() >>> 0
    runtime.features = features
    runtime.heapBase = heapBase
    runtime.exports = ex
    runtime.memory = ex.memory
    runtime.cursor = heapBase
    runtime.gen++
    runtime.growCount = 0
    resetScratch()
    return getWasmAccelInfo()
  } catch (err) {
    resetWasmAccel(err instanceof Error ? err.message : String(err))
    return getWasmAccelInfo()
  }
}

/**
 * Create a persistent zero-copy AABB SoA slab directly in WASM linear memory (or JS ArrayBuffer fallback).
 * Upload once with `packBoxes(boxes)`, then invoke `hitTest(...)` at 60-120 Hz with 0 allocations and 0 copies.
 */
export function createAabbSlab(maxCount) {
  const backend = isWasmSimdActive() ? 'wasm-simd' : 'js'
  const stride = align4(Math.max(4, maxCount | 0))
  const byteLen = (6 * stride * 4) + (stride * 4) + align16(stride)
  const base = allocInBackend(backend, byteLen, 16)

  const offBx = base
  const offBz = offBx + stride * 4
  const offBhw = offBz + stride * 4
  const offBhd = offBhw + stride * 4
  const offBbase = offBhd + stride * 4
  const offBh = offBbase + stride * 4
  const offOutT = offBh + stride * 4
  const offOutHit = offOutT + stride * 4

  let gen = -1
  let bx, bz, bhw, bhd, bbase, bh, outT, outHit
  const rebind = () => {
    const buf = backendBuffer(backend)
    bx = new Float32Array(buf, offBx, stride)
    bz = new Float32Array(buf, offBz, stride)
    bhw = new Float32Array(buf, offBhw, stride)
    bhd = new Float32Array(buf, offBhd, stride)
    bbase = new Float32Array(buf, offBbase, stride)
    bh = new Float32Array(buf, offBh, stride)
    outT = new Float32Array(buf, offOutT, stride)
    outHit = new Uint8Array(buf, offOutHit, stride)
    gen = backendGen(backend)
  }
  rebind()

  const ensureViews = () => {
    if (gen !== backendGen(backend)) rebind()
  }

  let count = 0
  return {
    backend,
    capacity: stride,
    get count() { return count },
    set count(v) {
      if (v < 0 || v > stride) throw new RangeError(`AABB slab count ${v} exceeds capacity ${stride}`)
      count = v | 0
    },
    get bx() { ensureViews(); return bx },
    get bz() { ensureViews(); return bz },
    get bhw() { ensureViews(); return bhw },
    get bhd() { ensureViews(); return bhd },
    get bbase() { ensureViews(); return bbase },
    get bh() { ensureViews(); return bh },
    get outT() { ensureViews(); return outT },
    get outHit() { ensureViews(); return outHit },
    packBoxes(boxes) {
      ensureViews()
      const n = boxes.length
      if (n > stride) throw new RangeError(`Box count ${n} exceeds slab capacity ${stride}`)
      for (let i = 0; i < n; i++) {
        const b = boxes[i]
        bx[i] = b.x
        bz[i] = b.z
        bhw[i] = b.w * 0.5
        bhd[i] = b.d * 0.5
        bbase[i] = b.base ?? -1
        bh[i] = b.h
      }
      count = n
      return this
    },
    hitTest(ox, oy, oz, dx, dy, dz, radius = 0, maxT = 1, mode = AABB_MODE_RAY) {
      ensureViews()
      if (backend === 'wasm-simd' && runtime.active) {
        return runtime.exports.batch_aabb_hit_test(
          offBx, offBz, offBhw, offBhd, offBbase, offBh, count,
          ox, oy, oz, dx, dy, dz, radius, maxT, mode,
          offOutT, offOutHit,
        )
      }
      return batchAabbHitTestJS(
        bx, bz, bhw, bhd, bbase, bh, count,
        ox, oy, oz, dx, dy, dz, radius, maxT, mode,
        outT, outHit,
      )
    },
  }
}

/**
 * Create a persistent zero-copy sphere/frustum/LOD SoA slab directly in WASM linear memory.
 */
export function createSphereSlab(maxCount) {
  const backend = isWasmSimdActive() ? 'wasm-simd' : 'js'
  const stride = align4(Math.max(4, maxCount | 0))
  const byteLen = (4 * stride * 4) + (24 * 4) + (stride * 4) + align16(stride)
  const base = allocInBackend(backend, byteLen, 16)

  const offCx = base
  const offCy = offCx + stride * 4
  const offCz = offCy + stride * 4
  const offCr = offCz + stride * 4
  const offPlanes = offCr + stride * 4
  const offOutDistSq = offPlanes + 24 * 4
  const offOutLod = offOutDistSq + stride * 4

  let gen = -1
  let cx, cy, cz, cr, planes, outDistSq, outLod
  const rebind = () => {
    const buf = backendBuffer(backend)
    cx = new Float32Array(buf, offCx, stride)
    cy = new Float32Array(buf, offCy, stride)
    cz = new Float32Array(buf, offCz, stride)
    cr = new Float32Array(buf, offCr, stride)
    planes = new Float32Array(buf, offPlanes, 24)
    outDistSq = new Float32Array(buf, offOutDistSq, stride)
    outLod = new Uint8Array(buf, offOutLod, stride)
    gen = backendGen(backend)
  }
  rebind()

  const ensureViews = () => {
    if (gen !== backendGen(backend)) rebind()
  }

  let count = 0
  return {
    backend,
    capacity: stride,
    get count() { return count },
    set count(v) {
      if (v < 0 || v > stride) throw new RangeError(`Sphere slab count ${v} exceeds capacity ${stride}`)
      count = v | 0
    },
    get cx() { ensureViews(); return cx },
    get cy() { ensureViews(); return cy },
    get cz() { ensureViews(); return cz },
    get cr() { ensureViews(); return cr },
    get planes() { ensureViews(); return planes },
    get outDistSq() { ensureViews(); return outDistSq },
    get outLod() { ensureViews(); return outLod },
    packSpheres(spheres) {
      ensureViews()
      const n = spheres.length
      if (n > stride) throw new RangeError(`Sphere count ${n} exceeds slab capacity ${stride}`)
      for (let i = 0; i < n; i++) {
        const s = spheres[i]
        cx[i] = s.x ?? s.center?.x ?? 0
        cy[i] = s.y ?? s.center?.y ?? 0
        cz[i] = s.z ?? s.center?.z ?? 0
        cr[i] = s.r ?? s.radius ?? 0
      }
      count = n
      return this
    },
    setPlanes(srcPlanes) {
      ensureViews()
      if (srcPlanes.length === 24) {
        planes.set(srcPlanes)
      } else {
        // Accept Three.js Frustum.planes array ([{ normal: { x, y, z }, constant }]).
        for (let i = 0; i < 6; i++) {
          const p = srcPlanes[i]
          const off = i * 4
          planes[off] = p.normal.x
          planes[off + 1] = p.normal.y
          planes[off + 2] = p.normal.z
          planes[off + 3] = p.constant
        }
      }
      return this
    },
    cullAndLod(camX, camY, camZ, lod0Sq, lod1Sq, lod2Sq) {
      ensureViews()
      if (backend === 'wasm-simd' && runtime.active) {
        return runtime.exports.batch_frustum_distance_lod(
          offCx, offCy, offCz, offCr, count,
          offPlanes, camX, camY, camZ, lod0Sq, lod1Sq, lod2Sq,
          offOutDistSq, offOutLod,
        ) >>> 0
      }
      return batchFrustumDistanceLodJS(
        cx, cy, cz, cr, count, planes,
        camX, camY, camZ, lod0Sq, lod1Sq, lod2Sq,
        outDistSq, outLod,
      )
    },
  }
}

function makeStateViews(buf, baseOff, stride) {
  return {
    raw: new Float32Array(buf, baseOff, stride * 8),
    x: new Float32Array(buf, baseOff, stride),
    y: new Float32Array(buf, baseOff + stride * 4, stride),
    z: new Float32Array(buf, baseOff + 2 * stride * 4, stride),
    vx: new Float32Array(buf, baseOff + 3 * stride * 4, stride),
    vy: new Float32Array(buf, baseOff + 4 * stride * 4, stride),
    vz: new Float32Array(buf, baseOff + 5 * stride * 4, stride),
    yaw: new Float32Array(buf, baseOff + 6 * stride * 4, stride),
    pitch: new Float32Array(buf, baseOff + 7 * stride * 4, stride),
  }
}

/**
 * Create a persistent zero-copy snapshot state SoA slab for batch_interpolate_states.
 * Holds 8 aligned f32 planes (`x, y, z, vx, vy, vz, yaw, pitch`) for `a`, `b`, and `out`.
 */
export function createStateSlab(maxCount) {
  const backend = isWasmSimdActive() ? 'wasm-simd' : 'js'
  const stride = align4(Math.max(4, maxCount | 0))
  const stateBytes = stride * 8 * 4
  const byteLen = stateBytes * 3 + stride * 4 * 3
  const base = allocInBackend(backend, byteLen, 16)

  const offA = base
  const offB = offA + stateBytes
  const offOut = offB + stateBytes
  const offFrac = offOut + stateBytes
  const offFlags = offFrac + stride * 4
  const offOutFlags = offFlags + stride * 4

  let gen = -1
  let a, b, out, frac, flags, outFlags
  const rebind = () => {
    const buf = backendBuffer(backend)
    a = makeStateViews(buf, offA, stride)
    b = makeStateViews(buf, offB, stride)
    out = makeStateViews(buf, offOut, stride)
    frac = new Float32Array(buf, offFrac, stride)
    flags = new Uint32Array(buf, offFlags, stride)
    outFlags = new Uint32Array(buf, offOutFlags, stride)
    gen = backendGen(backend)
  }
  rebind()

  const ensureViews = () => {
    if (gen !== backendGen(backend)) rebind()
  }

  return {
    backend,
    capacity: stride,
    stride,
    get a() { ensureViews(); return a },
    get b() { ensureViews(); return b },
    get out() { ensureViews(); return out },
    get frac() { ensureViews(); return frac },
    get flags() { ensureViews(); return flags },
    get outFlags() { ensureViews(); return outFlags },
    interpolate(count, maxJumpSq = 36, dtSpan = 1 / 60, mode = INTERP_LINEAR) {
      ensureViews()
      const n = count | 0
      if (n > stride) throw new RangeError(`State count ${n} exceeds slab capacity ${stride}`)
      if (backend === 'wasm-simd' && runtime.active) {
        return runtime.exports.batch_interpolate_states(
          offA, offB, offFrac, offFlags, n, stride,
          maxJumpSq, dtSpan, mode, offOut, offOutFlags,
        ) >>> 0
      }
      return batchInterpolateStatesJS(
        a.raw, b.raw, stride, frac, flags, n,
        maxJumpSq, dtSpan, mode, out.raw, outFlags,
      )
    },
  }
}

/**
 * Reusable scratch slab bridge for ad-hoc callers that want zero per-frame allocations
 * without manually managing slab lifetimes.
 */
export function createWasmSlabBridge() {
  return {
    init: initWasmAccel,
    isActive: isWasmSimdActive,
    info: getWasmAccelInfo,
    createAabbSlab,
    createSphereSlab,
    createStateSlab,
  }
}

function getScratchAabb(minCount) {
  if (!runtime.scratchAabb || runtime.scratchAabb.capacity < minCount) {
    runtime.scratchAabb = createAabbSlab(Math.max(minCount, runtime.scratchAabb ? runtime.scratchAabb.capacity * 2 : 64))
  }
  return runtime.scratchAabb
}

function getScratchSphere(minCount) {
  if (!runtime.scratchSphere || runtime.scratchSphere.capacity < minCount) {
    runtime.scratchSphere = createSphereSlab(Math.max(minCount, runtime.scratchSphere ? runtime.scratchSphere.capacity * 2 : 128))
  }
  return runtime.scratchSphere
}

function getScratchState(minCount) {
  if (!runtime.scratchState || runtime.scratchState.capacity < minCount) {
    runtime.scratchState = createStateSlab(Math.max(minCount, runtime.scratchState ? runtime.scratchState.capacity * 2 : 128))
  }
  return runtime.scratchState
}

/** Convenience wrapper reusing a grow-only scratch slab (or accepting a persistent AabbSlab). */
export function batchAabbHitTest(boxesOrSlab, query, opts = {}) {
  const mode = opts.mode ?? AABB_MODE_RAY
  const radius = query.radius ?? opts.radius ?? 0
  const maxT = query.maxT ?? opts.maxT ?? 1
  const slab = typeof boxesOrSlab?.hitTest === 'function'
    ? boxesOrSlab
    : getScratchAabb(boxesOrSlab.length).packBoxes(boxesOrSlab)
  const ret = slab.hitTest(
    query.ox ?? query.x ?? 0,
    query.oy ?? query.y ?? 0,
    query.oz ?? query.z ?? 0,
    query.dx ?? 0,
    query.dy ?? 0,
    query.dz ?? 0,
    radius,
    maxT,
    mode,
  )
  return {
    closestIndex: mode === AABB_MODE_RAY ? ret : -1,
    hitCount: mode === AABB_MODE_RAY ? (ret >= 0 ? 1 : 0) : ret,
    t: slab.outT,
    hit: slab.outHit,
    count: slab.count,
  }
}

/** Convenience wrapper reusing a grow-only scratch slab (or accepting a persistent SphereSlab). */
export function batchFrustumDistanceLod(spheresOrSlab, planes, camX, camY, camZ, lodSq, opts = {}) {
  const slab = typeof spheresOrSlab?.cullAndLod === 'function'
    ? spheresOrSlab
    : getScratchSphere(spheresOrSlab.length).packSpheres(spheresOrSlab)
  if (planes) slab.setPlanes(planes)
  const [lod0Sq, lod1Sq, lod2Sq] = lodSq ?? opts.lodSq ?? [1600, 14400, 102400]
  const visibleCount = slab.cullAndLod(camX, camY, camZ, lod0Sq, lod1Sq, lod2Sq)
  return {
    visibleCount,
    distSq: slab.outDistSq,
    lod: slab.outLod,
    count: slab.count,
  }
}

/** Convenience wrapper reusing a grow-only scratch slab (or accepting a persistent StateSlab). */
export function batchInterpolateStates(a, b, count, opts = {}) {
  const slab = (a && typeof a.interpolate === 'function') ? a : getScratchState(count)
  if (slab !== a) {
    for (let i = 0; i < count; i++) {
      const sa = a[i], sb = b[i]
      slab.a.x[i] = sa.x; slab.a.y[i] = sa.y; slab.a.z[i] = sa.z
      slab.a.vx[i] = sa.vx ?? 0; slab.a.vy[i] = sa.vy ?? 0; slab.a.vz[i] = sa.vz ?? 0
      slab.a.yaw[i] = sa.yaw ?? 0; slab.a.pitch[i] = sa.pitch ?? 0
      slab.b.x[i] = sb.x; slab.b.y[i] = sb.y; slab.b.z[i] = sb.z
      slab.b.vx[i] = sb.vx ?? 0; slab.b.vy[i] = sb.vy ?? 0; slab.b.vz[i] = sb.vz ?? 0
      slab.b.yaw[i] = sb.yaw ?? 0; slab.b.pitch[i] = sb.pitch ?? 0
      slab.frac[i] = opts.fracArray ? opts.fracArray[i] : (opts.frac ?? 0.5)
      slab.flags[i] = opts.flagsArray ? opts.flagsArray[i] : 0
    }
  }
  const fallbackCount = slab.interpolate(
    count,
    opts.maxJumpSq ?? 36,
    opts.dtSpan ?? (1 / 60),
    opts.mode ?? INTERP_LINEAR,
  )
  return {
    fallbackCount,
    out: slab.out,
    outFlags: slab.outFlags,
    count,
  }
}

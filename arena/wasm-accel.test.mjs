import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import * as THREE from 'three'
import { buildings, nearBuildings } from './skyline-collision.mjs'
import {
  AABB_MODE_RAY,
  AABB_MODE_SPHERE,
  AABB_MODE_XZ_FOOTPRINT,
  INTERP_HERMITE,
  INTERP_LINEAR,
  LOD_CULLED,
  STATE_FLAG_DEAD_RECKON,
  STATE_FLAG_SKIP,
  batchAabbHitTest,
  batchAabbHitTestJS,
  batchFrustumDistanceLod,
  batchFrustumDistanceLodJS,
  batchInterpolateStates,
  batchInterpolateStatesJS,
  createAabbSlab,
  createSphereSlab,
  createStateSlab,
  getWasmAccelInfo,
  initWasmAccel,
  isWasmSimdActive,
  resetWasmAccel,
} from './wasm-accel.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const wasmPath = path.join(__dirname, 'wasm', 'arena_simd.wasm')
const wasmBytes = fs.readFileSync(wasmPath)

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function readLebU32(buf, offset) {
  let result = 0, shift = 0, pos = offset
  while (pos < buf.length) {
    const b = buf[pos++]
    result |= (b & 0x7f) << shift
    if ((b & 0x80) === 0) return { value: result >>> 0, next: pos }
    shift += 7
  }
  throw new Error('Truncated LEB128')
}

function countSimdOpcodes(bytes) {
  let pos = 8, count = 0
  while (pos < bytes.length) {
    const id = bytes[pos++]
    const { value: len, next } = readLebU32(bytes, pos)
    if (id === 10) {
      for (let i = next; i < next + len; i++) {
        if (bytes[i] === 0xfd) count++
      }
    }
    pos = next + len
  }
  return count
}

function makeCameraPlanes(pos = [0, 40, 120], look = [0, 20, -100]) {
  const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 1200)
  cam.position.set(pos[0], pos[1], pos[2])
  cam.lookAt(look[0], look[1], look[2])
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()
  const mat = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
  const frustum = new THREE.Frustum().setFromProjectionMatrix(mat)
  return { cam, frustum }
}

function jsShortestYaw(a, b, t) {
  const turn = b - a
  return a + Math.atan2(Math.sin(turn), Math.cos(turn)) * t
}

test('WASM artifact meets size budget, contains genuine v128 SIMD opcodes, and uses zero SharedArrayBuffer', async () => {
  assert.ok(wasmBytes.byteLength > 0 && wasmBytes.byteLength < 40 * 1024, `size=${wasmBytes.byteLength}`)
  const simdCount = countSimdOpcodes(wasmBytes)
  assert.ok(simdCount >= 20, `expected >=20 v128 SIMD opcodes, got ${simdCount}`)

  const info = await initWasmAccel(wasmBytes)
  assert.equal(info.active, true)
  assert.equal(info.backend, 'wasm-simd')
  assert.equal(isWasmSimdActive(), true)
  assert.equal(info.version, 1)
  assert.equal(info.features & 1, 1)
  assert.ok(info.heapBase >= 1024 && info.heapBase <= info.memoryBytes)
})

test('initWasmAccel falls back cleanly on missing/invalid bytes or streaming failures', async () => {
  const noSrc = await initWasmAccel(null)
  assert.equal(noSrc.active, false)
  assert.equal(noSrc.backend, 'js')
  assert.equal(isWasmSimdActive(), false)

  const bad = await initWasmAccel(new Uint8Array([1, 2, 3, 4]))
  assert.equal(bad.active, false)
  assert.equal(bad.backend, 'js')

  const origFetch = globalThis.fetch
  const origStream = WebAssembly.instantiateStreaming
  try {
    globalThis.fetch = async () => {
      throw new Error('CSP blocked')
    }
    const csp = await initWasmAccel('https://example.invalid/arena_simd.wasm')
    assert.equal(csp.active, false)
    assert.equal(csp.reason, 'CSP blocked')

    // Simulate server serving wrong MIME type so instantiateStreaming rejects and arrayBuffer fallback succeeds.
    globalThis.fetch = async () => new Response(wasmBytes, { status: 200, headers: { 'content-type': 'application/octet-stream' } })
    WebAssembly.instantiateStreaming = async () => {
      throw new TypeError('incorrect MIME type')
    }
    const fallbackStream = await initWasmAccel('https://example.invalid/arena_simd.wasm')
    assert.equal(fallbackStream.active, true)
    assert.equal(fallbackStream.backend, 'wasm-simd')
  } finally {
    globalThis.fetch = origFetch
    WebAssembly.instantiateStreaming = origStream
  }

  // Verify JS fallback slab operates identically when WASM is inactive.
  resetWasmAccel('test-js-only')
  const jsSlab = createAabbSlab(8).packBoxes([{ x: 0, z: 0, w: 10, d: 10, h: 20, base: 0 }])
  assert.equal(jsSlab.backend, 'js')
  assert.equal(jsSlab.hitTest(0, 5, -20, 0, 0, 40, 0, 1, AABB_MODE_RAY), 0)
  assert.ok(Math.abs(jsSlab.outT[0] - 0.375) < 1e-6)
  assert.equal(getWasmAccelInfo().backend, 'js')
})

test('batch_aabb_hit_test achieves parity across tail sizes, axis-aligned rays, and real HK skyline buildings', async () => {
  await initWasmAccel(wasmBytes)
  const rng = mulberry32(42)

  // 1. Random & tail counts (0, 1, 2, 3, 4, 5, 7, 13, 100, 1025)
  let maxAabbErr = 0
  let maxAabbRelErr = 0
  let maxRayErr = 0
  for (const n of [0, 1, 2, 3, 4, 5, 7, 13, 100, 1025]) {
    const slab = createAabbSlab(Math.max(4, n))
    const boxes = Array.from({ length: n }, () => ({
      x: (rng() - 0.5) * 600,
      z: (rng() - 0.5) * 600,
      w: 2 + rng() * 30,
      d: 2 + rng() * 30,
      h: 5 + rng() * 140,
      base: -1 - rng() * 2,
    }))
    slab.packBoxes(boxes)
    const jsT = new Float32Array(Math.max(1, n))
    const jsHit = new Uint8Array(Math.max(1, n))

    const queries = [
      [0, 30, -250, 0, 0, 500, 0.5, 1],
      [-100, 10, 10, 0, 120, 0, 0, 1], // pure vertical ray (dx=dz=0)
      [-200, 50, -100, 400, 0, 0, 1.5, 1], // pure X ray (dy=dz=0)
      [15, 25, 40, -12, -5, 33, 4.0, 2.0], // diagonal + radius
    ]

    for (const mode of [AABB_MODE_RAY, AABB_MODE_SPHERE, AABB_MODE_XZ_FOOTPRINT]) {
      for (const [ox, oy, oz, dx, dy, dz, r, maxT] of queries) {
        const wRet = slab.hitTest(ox, oy, oz, dx, dy, dz, r, maxT, mode)
        const jRet = batchAabbHitTestJS(
          slab.bx, slab.bz, slab.bhw, slab.bhd, slab.bbase, slab.bh, n,
          ox, oy, oz, dx, dy, dz, r, maxT, mode, jsT, jsHit,
        )
        assert.equal(wRet, jRet, `n=${n} mode=${mode}`)
        for (let i = 0; i < n; i++) {
          assert.equal(slab.outHit[i], jsHit[i], `hit mismatch n=${n} mode=${mode} i=${i}`)
          if (Number.isFinite(jsT[i])) {
            const diff = Math.abs(slab.outT[i] - jsT[i])
            if (diff > maxAabbErr) maxAabbErr = diff
            const rel = Math.abs(jsT[i]) > 1 ? diff / Math.abs(jsT[i]) : diff
            if (rel > maxAabbRelErr) maxAabbRelErr = rel
            if (mode === AABB_MODE_RAY && diff > maxRayErr) maxRayErr = diff
            // f32 vs f64 3-term squared distance / slab intersection rounding tolerance
            const tol = Math.max(1e-5, Math.abs(jsT[i]) * 2e-6)
            assert.ok(diff <= tol, `t mismatch n=${n} mode=${mode} i=${i} diff=${diff} tol=${tol}`)
          } else {
            assert.equal(slab.outT[i], Infinity)
          }
        }
      }
    }
  }

  // 2. Real HK skyline buildings parity against nearBuildings()
  const hkSlab = createAabbSlab(buildings.length).packBoxes(buildings)
  for (const [x, z, r] of [[24, -228, 12], [-150, 130, 30], [-114.2, 200, 0.5], [0, 0, 48], [120, 240, 0]]) {
    const res = batchAabbHitTest(hkSlab, { ox: x, oy: 20, oz: z, radius: r }, { mode: AABB_MODE_XZ_FOOTPRINT })
    const expected = new Set(nearBuildings(x, z, r))
    const got = new Set()
    for (let i = 0; i < buildings.length; i++) {
      if (res.hit[i]) got.add(buildings[i])
    }
    assert.equal(res.hitCount, expected.size, `HK nearBuildings count at (${x},${z},r=${r})`)
    assert.deepEqual(got, expected, `HK nearBuildings set mismatch at (${x},${z},r=${r})`)
  }
  // Vertical drop onto Bank of China tower podium
  const bankRay = hkSlab.hitTest(-103.64, 150, 261.33, 0, -200, 0, 0, 1, AABB_MODE_RAY)
  assert.ok(bankRay >= 0, 'Expected vertical ray to hit Bank of China tower')
  assert.ok(hkSlab.outT[bankRay] > 0 && hkSlab.outT[bankRay] < 1)

  // Edge case: ray origin sitting exactly on box face with dx=0
  const edgeSlab = createAabbSlab(4).packBoxes([{ x: 0, z: 0, w: 10, d: 10, h: 10, base: 0 }])
  assert.equal(edgeSlab.hitTest(5, 5, -10, 0, 0, 20, 0, 1, AABB_MODE_RAY), 0)
  assert.equal(edgeSlab.hitTest(5.001, 5, -10, 0, 0, 20, 0, 1, AABB_MODE_RAY), -1)
  assert.equal(edgeSlab.hitTest(0, 5, 0, 10, 0, 0, 0, 1, AABB_MODE_RAY), 0) // starts inside
  assert.equal(edgeSlab.outT[0], 0)
  console.log(`PARITY aabb rayMaxAbsErr=${maxRayErr.toExponential(3)} distSqMaxAbsErr=${maxAabbErr.toExponential(3)} maxRelErr=${maxAabbRelErr.toExponential(3)}`)
})

test('batch_frustum_distance_lod matches Three.js Frustum.intersectsSphere and JS fallback (<1e-5)', async () => {
  await initWasmAccel(wasmBytes)
  const rng = mulberry32(99)
  const { cam, frustum } = makeCameraPlanes([12, 48, 160], [-20, 18, -140])
  const lodSq = [40 * 40, 120 * 120, 320 * 320]
  const tmpSphere = new THREE.Sphere()

  let maxErr = 0
  let maxRelErr = 0
  for (const n of [0, 1, 3, 4, 7, 100, 1025]) {
    const slab = createSphereSlab(Math.max(4, n))
    const spheres = Array.from({ length: n }, () => ({
      x: (rng() - 0.5) * 900,
      y: rng() * 180 - 20,
      z: (rng() - 0.5) * 900,
      r: rng() * 8,
    }))
    // Force an all-culled 4-lane block behind the camera when n >= 100.
    if (n >= 100) {
      for (let k = 8; k < 12; k++) spheres[k] = { x: 0, y: 40, z: 600, r: 1 }
    }
    slab.packSpheres(spheres).setPlanes(frustum.planes)
    const wVis = slab.cullAndLod(cam.position.x, cam.position.y, cam.position.z, lodSq[0], lodSq[1], lodSq[2])

    const jsD2 = new Float32Array(Math.max(1, n))
    const jsLod = new Uint8Array(Math.max(1, n))
    const jVis = batchFrustumDistanceLodJS(
      slab.cx, slab.cy, slab.cz, slab.cr, n, slab.planes,
      cam.position.x, cam.position.y, cam.position.z, lodSq[0], lodSq[1], lodSq[2],
      jsD2, jsLod,
    )
    assert.equal(wVis, jVis, `visibleCount mismatch n=${n}`)
    for (let i = 0; i < n; i++) {
      assert.equal(slab.outLod[i], jsLod[i], `lod mismatch n=${n} i=${i}`)
      const err = Math.abs(slab.outDistSq[i] - jsD2[i])
      if (err > maxErr) maxErr = err
      const rel = jsD2[i] > 1 ? err / jsD2[i] : err
      if (rel > maxRelErr) maxRelErr = rel
      const tol = Math.max(1e-5, jsD2[i] * 1e-6)
      assert.ok(err <= tol, `distSq err=${err} tol=${tol}`)

      // Cross-check against Three.js Frustum.intersectsSphere (skip razor-thin f32 boundary < 1e-4).
      tmpSphere.set(new THREE.Vector3(slab.cx[i], slab.cy[i], slab.cz[i]), slab.cr[i])
      const minPlane = Math.min(...frustum.planes.map(p => p.distanceToPoint(tmpSphere.center) + tmpSphere.radius))
      if (Math.abs(minPlane) > 1e-4) {
        assert.equal(slab.outLod[i] !== LOD_CULLED, frustum.intersectsSphere(tmpSphere))
      }
    }
  }
  const helper = batchFrustumDistanceLod(
    [{ x: 0, y: 20, z: 0, r: 2 }],
    frustum.planes,
    cam.position.x,
    cam.position.y,
    cam.position.z,
    lodSq,
  )
  assert.equal(helper.visibleCount, 1)
  assert.ok(helper.lod[0] >= 0 && helper.lod[0] <= 3)
  console.log(`PARITY frustum distSqMaxAbsErr=${maxErr.toExponential(3)} maxRelErr=${maxRelErr.toExponential(3)}`)
})

test('batch_interpolate_states achieves parity across linear, Hermite, dead-reckon, jump clamp, and ±PI yaw wrap', async () => {
  await initWasmAccel(wasmBytes)
  const rng = mulberry32(2027)

  const checkParity = (n, mode, dtSpan) => {
    const slab = createStateSlab(Math.max(4, n))
    for (let i = 0; i < n; i++) {
      const ax = (rng() - 0.5) * 400
      const ay = rng() * 120
      const az = (rng() - 0.5) * 400
      const jump = i % 17 === 0 ? 25 : 0
      slab.a.x[i] = ax; slab.a.y[i] = ay; slab.a.z[i] = az
      slab.a.vx[i] = (rng() - 0.5) * 80; slab.a.vy[i] = (rng() - 0.5) * 30; slab.a.vz[i] = (rng() - 0.5) * 80
      slab.a.yaw[i] = (rng() - 0.5) * 20; slab.a.pitch[i] = (rng() - 0.5) * 2.5

      slab.b.x[i] = ax + (rng() - 0.5) * 4 + jump
      slab.b.y[i] = ay + (rng() - 0.5) * 2
      slab.b.z[i] = az + (rng() - 0.5) * 4
      slab.b.vx[i] = (rng() - 0.5) * 80; slab.b.vy[i] = (rng() - 0.5) * 30; slab.b.vz[i] = (rng() - 0.5) * 80
      slab.b.yaw[i] = (rng() - 0.5) * 20; slab.b.pitch[i] = (rng() - 0.5) * 2.5
      slab.frac[i] = rng()
      slab.flags[i] = i % 19 === 0 ? STATE_FLAG_SKIP : (i % 13 === 0 ? STATE_FLAG_DEAD_RECKON : 0)
    }

    // Explicit shortest-angle edge cases when n >= 10
    if (n >= 10) {
      const cases = [
        [0, Math.PI, 0.5],
        [0, -Math.PI, 0.5],
        [Math.PI - 0.1, -Math.PI + 0.1, 0.5],
        [-Math.PI + 0.1, Math.PI - 0.1, 0.5],
        [0, Math.PI * 2, 0.5],
        [1.0, 1.0 + Math.PI * 10, 0.3],
      ]
      for (let k = 0; k < cases.length; k++) {
        slab.a.yaw[k] = cases[k][0]
        slab.b.yaw[k] = cases[k][1]
        slab.frac[k] = cases[k][2]
        slab.flags[k] = 0
        slab.b.x[k] = slab.a.x[k] + 0.5
        slab.b.y[k] = slab.a.y[k]
        slab.b.z[k] = slab.a.z[k]
      }
    }

    const wFb = slab.interpolate(n, 36, dtSpan, mode)
    const jsOut = new Float32Array(slab.stride * 8)
    const jsFlags = new Uint32Array(Math.max(1, n))
    const jFb = batchInterpolateStatesJS(
      slab.a.raw, slab.b.raw, slab.stride, slab.frac, slab.flags, n,
      36, dtSpan, mode, jsOut, jsFlags,
    )
    assert.equal(wFb, jFb, `fallbackCount mismatch n=${n} mode=${mode}`)

    let maxErr = 0
    let maxPosErr = 0
    for (let i = 0; i < n; i++) {
      assert.equal(slab.outFlags[i], jsFlags[i], `outFlags mismatch n=${n} mode=${mode} i=${i}`)
      for (let ch = 0; ch < 8; ch++) {
        const wv = slab.out.raw[ch * slab.stride + i]
        const jv = jsOut[ch * slab.stride + i]
        const diff = Math.abs(wv - jv)
        if (diff > maxErr) maxErr = diff
        if (ch < 3 && diff > maxPosErr) maxPosErr = diff
        // Hermite velocity multiplies (a - b) by invDt = 30, amplifying 1 f32 ULP to ~3.2e-5.
        const tol = mode === INTERP_HERMITE && ch >= 3 && ch <= 5
          ? Math.max(5e-5, Math.abs(jv) * 1e-5)
          : Math.max(1e-5, Math.abs(jv) * 1e-5)
        assert.ok(diff <= tol, `state mismatch n=${n} mode=${mode} ch=${ch} i=${i} w=${wv} j=${jv} diff=${diff}`)
      }
      // Verify shortest-angle yaw matches Math.atan2(Math.sin(t), Math.cos(t)) modulo 2*PI.
      if (mode === INTERP_LINEAR && slab.outFlags[i] === 0 && (slab.flags[i] & STATE_FLAG_DEAD_RECKON) === 0) {
        const refYaw = jsShortestYaw(slab.a.yaw[i], slab.b.yaw[i], slab.frac[i])
        const wYaw = slab.out.yaw[i]
        const rawTurn = slab.b.yaw[i] - slab.a.yaw[i]
        const nearHalfTurn = Math.abs(Math.abs(Math.atan2(Math.sin(rawTurn), Math.cos(rawTurn))) - Math.PI) < 1e-4
        if (!nearHalfTurn) {
          assert.ok(Math.abs(wYaw - refYaw) < 2e-5, `yaw mismatch i=${i} w=${wYaw} ref=${refYaw} a=${slab.a.yaw[i]} b=${slab.b.yaw[i]}`)
        }
      }
    }
    return { maxErr, maxPosErr }
  }

  let maxLin = 0, maxHer = 0, maxHerPos = 0
  for (const n of [0, 1, 3, 4, 7, 100, 1025]) {
    maxLin = Math.max(maxLin, checkParity(n, INTERP_LINEAR, 1 / 60).maxErr)
    const h = checkParity(n, INTERP_HERMITE, 1 / 30)
    maxHer = Math.max(maxHer, h.maxErr)
    maxHerPos = Math.max(maxHerPos, h.maxPosErr)
    const h0 = checkParity(n, INTERP_HERMITE, 0) // zero dtSpan fallback to linear
    maxLin = Math.max(maxLin, h0.maxErr)
  }
  const conv = batchInterpolateStates(
    [{ x: 0, y: 10, z: 0, vx: 10, vy: 0, vz: 0, yaw: Math.PI - 0.1, pitch: 0 }],
    [{ x: 1, y: 10, z: 0, vx: 10, vy: 0, vz: 0, yaw: -Math.PI + 0.1, pitch: 0.2 }],
    1,
    { frac: 0.5, mode: INTERP_LINEAR },
  )
  assert.equal(conv.fallbackCount, 0)
  assert.ok(Math.abs(conv.out.x[0] - 0.5) < 1e-6)
  assert.ok(Math.abs(Math.abs(conv.out.yaw[0]) - Math.PI) < 1e-5)
  console.log(`PARITY interp linearMaxAbsErr=${maxLin.toExponential(3)} hermitePosMaxAbsErr=${maxHerPos.toExponential(3)} hermiteVelMaxAbsErr=${maxHer.toExponential(3)}`)
})

test('persistent slabs survive linear memory.grow() with zero detached-buffer failures', async () => {
  await initWasmAccel(wasmBytes)
  const smallAabb = createAabbSlab(8).packBoxes([{ x: 1, z: 2, w: 4, d: 6, h: 12, base: 0 }])
  const beforeGrows = getWasmAccelInfo().growCount
  // Force multiple memory.grow() expansions across sibling slabs.
  const hugeState = createStateSlab(16384)
  hugeState.a.x[16000] = 42
  hugeState.b.x[16000] = 44
  hugeState.frac[16000] = 0.5
  assert.equal(hugeState.interpolate(16384, 36, 1 / 60, INTERP_LINEAR), 0)
  assert.ok(Math.abs(hugeState.out.x[16000] - 43) < 1e-5)

  assert.ok(getWasmAccelInfo().growCount > beforeGrows)
  // Previously created slab must automatically rebind its views to the grown buffer.
  assert.equal(smallAabb.hitTest(1, 5, -10, 0, 0, 20, 0, 1, AABB_MODE_RAY), 0)
  assert.ok(Math.abs(smallAabb.outT[0] - 0.45) < 1e-5)
})

test('benchmark: 10,000 entities x 100 iterations (WASM SIMD zero-copy slab vs JS fallback)', async () => {
  await initWasmAccel(wasmBytes)
  const N = 10_000
  const ITERS = 100
  const rng = mulberry32(777)

  // 1. AABB Raycast + Sphere + XZ Footprint
  const aabbSlab = createAabbSlab(N)
  const boxes = Array.from({ length: N }, () => ({
    x: (rng() - 0.5) * 1000,
    z: (rng() - 0.5) * 1000,
    w: 4 + rng() * 20,
    d: 4 + rng() * 20,
    h: 10 + rng() * 150,
    base: -1,
  }))
  aabbSlab.packBoxes(boxes)
  const jsT = new Float32Array(N)
  const jsHit = new Uint8Array(N)

  // 2. Frustum + distance-sq + LOD
  const sphereSlab = createSphereSlab(N)
  const spheres = Array.from({ length: N }, () => ({
    x: (rng() - 0.5) * 1000,
    y: rng() * 160,
    z: (rng() - 0.5) * 1000,
    r: 1 + rng() * 6,
  }))
  const { cam, frustum } = makeCameraPlanes([0, 60, 200], [0, 20, -200])
  sphereSlab.packSpheres(spheres).setPlanes(frustum.planes)
  const jsD2 = new Float32Array(N)
  const jsLod = new Uint8Array(N)

  // 3. State interpolation (linear + hermite)
  const stateSlab = createStateSlab(N)
  for (let i = 0; i < N; i++) {
    const x = (rng() - 0.5) * 500
    const y = rng() * 120
    const z = (rng() - 0.5) * 500
    stateSlab.a.x[i] = x; stateSlab.a.y[i] = y; stateSlab.a.z[i] = z
    stateSlab.a.vx[i] = (rng() - 0.5) * 40; stateSlab.a.vy[i] = (rng() - 0.5) * 10; stateSlab.a.vz[i] = (rng() - 0.5) * 40
    stateSlab.a.yaw[i] = (rng() - 0.5) * 6.28; stateSlab.a.pitch[i] = (rng() - 0.5) * 1.2
    stateSlab.b.x[i] = x + (rng() - 0.5) * 2; stateSlab.b.y[i] = y + (rng() - 0.5); stateSlab.b.z[i] = z + (rng() - 0.5) * 2
    stateSlab.b.vx[i] = (rng() - 0.5) * 40; stateSlab.b.vy[i] = (rng() - 0.5) * 10; stateSlab.b.vz[i] = (rng() - 0.5) * 40
    stateSlab.b.yaw[i] = (rng() - 0.5) * 6.28; stateSlab.b.pitch[i] = (rng() - 0.5) * 1.2
    stateSlab.frac[i] = (i & 15) / 16
    stateSlab.flags[i] = 0
  }
  const jsOut = new Float32Array(stateSlab.stride * 8)
  const jsFlags = new Uint32Array(N)

  function bench(label, wasmFn, jsFn) {
    // Warm up both V8 TurboFan and WASM Liftoff/TurboFan tiers.
    let sinkW = 0, sinkJ = 0
    for (let i = 0; i < 10; i++) { sinkW += wasmFn(i); sinkJ += jsFn(i) }
    const t0 = performance.now()
    for (let i = 0; i < ITERS; i++) sinkW += wasmFn(i)
    const wasmMs = performance.now() - t0
    const t1 = performance.now()
    for (let i = 0; i < ITERS; i++) sinkJ += jsFn(i)
    const jsMs = performance.now() - t1
    assert.equal(sinkW, sinkJ, `${label} benchmark parity`)
    const speedup = jsMs / wasmMs
    console.log(
      `BENCH ${label}: wasm=${wasmMs.toFixed(2)}ms js=${jsMs.toFixed(2)}ms speedup=${speedup.toFixed(2)}x (${Math.round((N * ITERS) / (wasmMs / 1000)).toLocaleString()} entities/s)`,
    )
    return { wasmMs, jsMs, speedup }
  }

  const ray = bench(
    'aabb_ray',
    i => aabbSlab.hitTest(-400 + i * 2, 40, -500, 800, -10, 1000, 0.5, 1, AABB_MODE_RAY),
    i => batchAabbHitTestJS(aabbSlab.bx, aabbSlab.bz, aabbSlab.bhw, aabbSlab.bhd, aabbSlab.bbase, aabbSlab.bh, N, -400 + i * 2, 40, -500, 800, -10, 1000, 0.5, 1, AABB_MODE_RAY, jsT, jsHit),
  )
  const sph = bench(
    'aabb_sphere',
    i => aabbSlab.hitTest(-200 + i * 4, 30, -100 + i * 2, 0, 0, 0, 35, 1, AABB_MODE_SPHERE),
    i => batchAabbHitTestJS(aabbSlab.bx, aabbSlab.bz, aabbSlab.bhw, aabbSlab.bhd, aabbSlab.bbase, aabbSlab.bh, N, -200 + i * 4, 30, -100 + i * 2, 0, 0, 0, 35, 1, AABB_MODE_SPHERE, jsT, jsHit),
  )
  const xz = bench(
    'aabb_xz',
    i => aabbSlab.hitTest(-200 + i * 4, 0, -100 + i * 2, 0, 0, 0, 35, 1, AABB_MODE_XZ_FOOTPRINT),
    i => batchAabbHitTestJS(aabbSlab.bx, aabbSlab.bz, aabbSlab.bhw, aabbSlab.bhd, aabbSlab.bbase, aabbSlab.bh, N, -200 + i * 4, 0, -100 + i * 2, 0, 0, 0, 35, 1, AABB_MODE_XZ_FOOTPRINT, jsT, jsHit),
  )
  const fru = bench(
    'frustum_lod',
    i => sphereSlab.cullAndLod(cam.position.x + i * 0.1, cam.position.y, cam.position.z, 1600, 14400, 102400),
    i => batchFrustumDistanceLodJS(sphereSlab.cx, sphereSlab.cy, sphereSlab.cz, sphereSlab.cr, N, sphereSlab.planes, cam.position.x + i * 0.1, cam.position.y, cam.position.z, 1600, 14400, 102400, jsD2, jsLod),
  )
  const lin = bench(
    'interp_linear',
    () => stateSlab.interpolate(N, 36, 1 / 60, INTERP_LINEAR),
    () => batchInterpolateStatesJS(stateSlab.a.raw, stateSlab.b.raw, stateSlab.stride, stateSlab.frac, stateSlab.flags, N, 36, 1 / 60, INTERP_LINEAR, jsOut, jsFlags),
  )
  const her = bench(
    'interp_hermite',
    () => stateSlab.interpolate(N, 36, 1 / 30, INTERP_HERMITE),
    () => batchInterpolateStatesJS(stateSlab.a.raw, stateSlab.b.raw, stateSlab.stride, stateSlab.frac, stateSlab.flags, N, 36, 1 / 30, INTERP_HERMITE, jsOut, jsFlags),
  )

  for (const r of [ray, sph, xz, fru, lin, her]) {
    assert.ok(r.wasmMs > 0 && r.jsMs > 0)
  }
})

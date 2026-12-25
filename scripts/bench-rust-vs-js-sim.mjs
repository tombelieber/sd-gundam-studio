#!/usr/bin/env node
// Phase 1 Go/No-Go Benchmark Orchestrator (W2)
// Apples-to-apples 36,000-tick (10-min peak combat @ 60Hz, 50 active Wave 0 pilots,
// 53,441 HK buildings, projectiles/DRAGOON pods, chunk destruction, SGF4 delta snapshots):
//   - Baseline:    Current 7d2bc64 V8 JS (arena/sim.mjs + world-interest.mjs + lag-comp.mjs)
//   - Candidate A: Rust wasm32-unknown-unknown +simd128 via zero-copy TypedArray slab
//   - Candidate B: Rust native aarch64-apple-darwin

import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const outputDir = path.join(repoRoot, 'output')
const wpkPath = path.join(outputDir, 'bench-hk.worldpack')
const targetDir = path.join(outputDir, 'rust-bench-target')
const wasmPath = path.join(targetDir, 'wasm32-unknown-unknown', 'release', 'bench_sim_poc.wasm')
const nativeBin = path.join(targetDir, 'aarch64-apple-darwin', 'release', 'bench_native')
const nativeHashesPath = path.join(outputDir, 'native-hashes.bin')
const resultsPath = path.join(outputDir, 'phase1-bench-results.json')

const args = process.argv.slice(2)
function getArg(name, fallback) {
  const idx = args.indexOf(name)
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1]
  return fallback
}
const TICKS = Number(getArg('--ticks', '36000'))
const PILOTS = Number(getArg('--pilots', '50'))
const SEED = Number(getArg('--seed', String(0x5d602027)))

fs.mkdirSync(outputDir, { recursive: true })

function readLebU32(buf, offset) {
  let result = 0
  let shift = 0
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos++]
    result |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value: result >>> 0, next: pos }
    shift += 7
    if (shift > 35) throw new Error('Invalid LEB128 varuint32 in WASM')
  }
  throw new Error('Truncated LEB128 varuint32 in WASM')
}

function inspectSimdOpcodes(bytes) {
  let pos = 8
  let codeBytes = 0
  let simdCount = 0
  while (pos < bytes.length) {
    const id = bytes[pos++]
    const { value: len, next } = readLebU32(bytes, pos)
    const end = next + len
    if (id === 10) {
      codeBytes += len
      for (let i = next; i < end; i++) {
        if (bytes[i] === 0xfd) simdCount++
      }
    }
    pos = end
  }
  return { codeBytes, simdCount }
}

function runNodeSubprocess(nodeFlags, script, label) {
  const res = spawnSync(
    process.execPath,
    [...nodeFlags, '--input-type=module', '-e', script],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      timeout: 300_000,
    },
  )
  if (res.status !== 0) {
    return {
      ok: false,
      status: res.status,
      signal: res.signal,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
      label,
    }
  }
  const lines = res.stdout.trim().split('\n').filter(Boolean)
  const parsed = JSON.parse(lines[lines.length - 1])
  return { ok: true, data: parsed, stderr: res.stderr || '' }
}

console.log(`[Phase 1] Baking real 53,441-building HK WorldPack (WPK1) -> ${path.relative(repoRoot, wpkPath)}`)
const bakeScript = `
  import fs from 'node:fs';
  import { buildings } from './arena/skyline-collision.mjs';
  import { gridOf } from './arena/chunk-layout.mjs';

  const CELL_SIZE = 12.0;
  const slabCount = buildings.length;
  if (slabCount < 53000) throw new Error('Expected >= 53000 HK buildings, got ' + slabCount);

  const grids = [];
  const gridIdByRef = new Map();
  let maxChunkId = 1;
  let minCX = Infinity, maxCX = -Infinity, minCZ = Infinity, maxCZ = -Infinity;

  const slabGridIdx = new Uint16Array(slabCount);
  for (let i = 0; i < slabCount; i++) {
    const b = buildings[i];
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    const c0x = Math.floor((b.x - hw) / CELL_SIZE);
    const c1x = Math.floor((b.x + hw) / CELL_SIZE);
    const c0z = Math.floor((b.z - hd) / CELL_SIZE);
    const c1z = Math.floor((b.z + hd) / CELL_SIZE);
    if (c0x < minCX) minCX = c0x;
    if (c1x > maxCX) maxCX = c1x;
    if (c0z < minCZ) minCZ = c0z;
    if (c1z > maxCZ) maxCZ = c1z;

    const g = gridOf(b);
    if (g) {
      let gid = gridIdByRef.get(g);
      if (gid === undefined) {
        gid = grids.length + 1;
        gridIdByRef.set(g, gid);
        grids.push(g);
        if (g.end > maxChunkId) maxChunkId = g.end;
      }
      slabGridIdx[i] = gid;
    }
  }

  const gridW = maxCX - minCX + 1;
  const gridH = maxCZ - minCZ + 1;
  const cellCount = gridW * gridH;
  const counts = new Uint32Array(cellCount);

  for (let i = 0; i < slabCount; i++) {
    const b = buildings[i];
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    const c0x = Math.floor((b.x - hw) / CELL_SIZE);
    const c1x = Math.floor((b.x + hw) / CELL_SIZE);
    const c0z = Math.floor((b.z - hd) / CELL_SIZE);
    const c1z = Math.floor((b.z + hd) / CELL_SIZE);
    for (let cz = c0z; cz <= c1z; cz++) {
      const row = (cz - minCZ) * gridW;
      for (let cx = c0x; cx <= c1x; cx++) {
        counts[row + (cx - minCX)]++;
      }
    }
  }

  const offsets = new Uint32Array(cellCount + 1);
  let totalEntries = 0;
  for (let c = 0; c < cellCount; c++) {
    offsets[c] = totalEntries;
    totalEntries += counts[c];
  }
  offsets[cellCount] = totalEntries;

  const cursor = new Uint32Array(offsets.subarray(0, cellCount));
  const cellSlabs = new Uint32Array(totalEntries);
  for (let i = 0; i < slabCount; i++) {
    const b = buildings[i];
    const hw = b.w * 0.5;
    const hd = b.d * 0.5;
    const c0x = Math.floor((b.x - hw) / CELL_SIZE);
    const c1x = Math.floor((b.x + hw) / CELL_SIZE);
    const c0z = Math.floor((b.z - hd) / CELL_SIZE);
    const c1z = Math.floor((b.z + hd) / CELL_SIZE);
    for (let cz = c0z; cz <= c1z; cz++) {
      const row = (cz - minCZ) * gridW;
      for (let cx = c0x; cx <= c1x; cx++) {
        const ci = row + (cx - minCX);
        cellSlabs[cursor[ci]++] = i;
      }
    }
  }

  const align4 = n => (n + 3) & ~3;
  const slabsOff = 64;
  const gridsOff = align4(slabsOff + slabCount * 28);
  const csrOff = align4(gridsOff + grids.length * 40);
  const csrIdxOff = align4(csrOff + (cellCount + 1) * 4);
  const totalBytes = align4(csrIdxOff + totalEntries * 4);

  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x314b5057, true); // 'WPK1'
  dv.setUint32(4, 1, true);
  dv.setUint32(8, slabCount, true);
  dv.setUint32(12, grids.length, true);
  dv.setInt32(16, gridW, true);
  dv.setInt32(20, gridH, true);
  dv.setInt32(24, minCX, true);
  dv.setInt32(28, minCZ, true);
  dv.setFloat32(32, CELL_SIZE, true);
  dv.setUint32(36, totalEntries, true);
  dv.setUint32(40, maxChunkId, true);
  dv.setUint32(44, slabsOff, true);
  dv.setUint32(48, gridsOff, true);
  dv.setUint32(52, csrOff, true);
  dv.setUint32(56, csrIdxOff, true);
  dv.setUint32(60, 0, true);

  for (let i = 0; i < slabCount; i++) {
    const b = buildings[i];
    const o = slabsOff + i * 28;
    dv.setFloat32(o, b.x, true);
    dv.setFloat32(o + 4, b.z, true);
    dv.setFloat32(o + 8, b.w * 0.5, true);
    dv.setFloat32(o + 12, b.d * 0.5, true);
    dv.setFloat32(o + 16, b.base ?? -1, true);
    dv.setFloat32(o + 20, b.h, true);
    dv.setUint16(o + 24, slabGridIdx[i], true);
    dv.setUint16(o + 26, 0, true);
  }

  for (let i = 0; i < grids.length; i++) {
    const g = grids[i];
    const o = gridsOff + i * 40;
    dv.setUint32(o, g.base, true);
    dv.setUint32(o + 4, g.end, true);
    dv.setFloat32(o + 8, g.left, true);
    dv.setFloat32(o + 12, g.back, true);
    dv.setFloat32(o + 16, g.ground, true);
    dv.setFloat32(o + 20, g.cw, true);
    dv.setFloat32(o + 24, g.ch, true);
    dv.setFloat32(o + 28, g.cd, true);
    dv.setUint16(o + 32, g.nx, true);
    dv.setUint16(o + 34, g.ny, true);
    dv.setUint16(o + 36, g.nz, true);
    dv.setUint16(o + 38, g.hp, true);
  }

  new Uint32Array(buf, csrOff, cellCount + 1).set(offsets);
  new Uint32Array(buf, csrIdxOff, totalEntries).set(cellSlabs);

  fs.writeFileSync(${JSON.stringify(wpkPath)}, new Uint8Array(buf));
  console.log(JSON.stringify({ slabCount, gridCount: grids.length, cellCount, gridW, gridH, totalEntries, maxChunkId, totalBytes }));
`
const bakeRes = runNodeSubprocess([], bakeScript, 'bake-worldpack')
if (!bakeRes.ok) {
  console.error('WorldPack bake failed:', bakeRes.stderr, bakeRes.stdout)
  process.exit(1)
}
const bakeInfo = bakeRes.data
console.log('[Phase 1] WorldPack baked:', bakeInfo)

console.log('[Phase 1] Compiling Rust bench-sim-poc (native aarch64 + wasm32 +simd128)...')
const manifest = path.join(repoRoot, 'crates', 'bench-sim-poc', 'Cargo.toml')
execFileSync('cargo', ['build', '--manifest-path', manifest, '--release', '--target', 'aarch64-apple-darwin', '--target-dir', targetDir], { stdio: 'inherit', cwd: repoRoot })
execFileSync('cargo', ['build', '--manifest-path', manifest, '--release', '--lib', '--target', 'wasm32-unknown-unknown', '--target-dir', targetDir], {
  stdio: 'inherit',
  cwd: repoRoot,
  env: { ...process.env, RUSTFLAGS: '-C target-feature=+simd128 -C link-arg=-zstack-size=262144' },
})
const wasmBytes = fs.readFileSync(wasmPath)
const simdInfo = inspectSimdOpcodes(wasmBytes)
console.log(`[Phase 1] WASM artifact: ${(wasmBytes.byteLength / 1024).toFixed(1)} KB, codeBytes=${simdInfo.codeBytes}, v128_0xfd_opcodes=${simdInfo.simdCount}`)
if (simdInfo.simdCount < 10) throw new Error(`Expected genuine WASM SIMD128 opcodes, got ${simdInfo.simdCount}`)

console.log('[Phase 1] Stage C: SGF4 Wire-Compatibility Self-Test (Rust WASM -> JS decodeOpenWorldFrame)...')
const wireScript = `
  import fs from 'node:fs';
  import assert from 'node:assert/strict';
  import { decodeOpenWorldFrame } from './arena/network-binary-ow.mjs';

  const wasmBytes = fs.readFileSync(${JSON.stringify(wasmPath)});
  const wpkBytes = fs.readFileSync(${JSON.stringify(wpkPath)});
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {});
  const ex = inst.exports;
  const wpkPtr = ex.poc_alloc(wpkBytes.byteLength);
  new Uint8Array(ex.memory.buffer, wpkPtr, wpkBytes.byteLength).set(wpkBytes);
  const slabs = ex.poc_init_world(wpkPtr, wpkBytes.byteLength);
  assert.ok(slabs >= 53000, 'Expected >= 53000 slabs, got ' + slabs);
  const active = ex.poc_init_room(${SEED}, ${PILOTS});
  assert.equal(active, ${PILOTS});

  let prevDmg = [];
  let prevState = null;
  let totalDecodedUnits = new Set();
  for (let t = 0; t < 12; t++) {
    ex.poc_step_and_encode(t);
    const bufPtr = ex.poc_sgf4_buf_ptr();
    const offPtr = ex.poc_sgf4_offsets_ptr();
    const lenPtr = ex.poc_sgf4_lens_ptr();
    const offsets = new Uint32Array(ex.memory.buffer, offPtr, ${PILOTS});
    const lens = new Uint32Array(ex.memory.buffer, lenPtr, ${PILOTS});
    const frameCopy = new Uint8Array(ex.memory.buffer.slice(bufPtr + offsets[0], bufPtr + offsets[0] + lens[0]));
    const decoded = decodeOpenWorldFrame(frameCopy, prevDmg, prevState);
    assert.equal(decoded.resync, undefined, 'Unexpected resync at tick ' + t);
    assert.equal(decoded.activeCount, ${PILOTS});
    assert.equal(decoded.pvp, true);
    for (const p of decoded.players) {
      if (p && !p.vacant) totalDecodedUnits.add(p.unit);
    }
    prevDmg = decoded.damageChunks;
    prevState = decoded;
  }
  const units = Array.from(totalDecodedUnits).sort();
  assert.deepEqual(units, [0, 1, 2, 3], 'Expected Wave 0 unit IDs [0,1,2,3], got ' + JSON.stringify(units));
  console.log(JSON.stringify({ ok: true, decodedTicks: 12, unitIds: units, damageChunksAfter12: prevDmg.length }));
`
const wireRes = runNodeSubprocess([], wireScript, 'wire-self-test')
if (!wireRes.ok) {
  console.error('SGF4 wire self-test FAILED:', wireRes.stderr, wireRes.stdout)
  process.exit(1)
}
console.log('[Phase 1] SGF4 Wire Self-Test PASS:', wireRes.data)

console.log(`[Phase 1] Stage D: Running Candidate B (Rust Native aarch64, ${TICKS} ticks, ${PILOTS} pilots)...`)
const nativeRaw = execFileSync(nativeBin, ['--worldpack', wpkPath, '--hashes-out', nativeHashesPath, '--ticks', String(TICKS), '--pilots', String(PILOTS), '--seed', String(SEED)], {
  encoding: 'utf8',
  cwd: repoRoot,
  maxBuffer: 8 * 1024 * 1024,
})
const nativeRes = JSON.parse(nativeRaw.trim())
console.log('[Phase 1] Candidate B (Native) done:', { p50: nativeRes.p50Ms, p95: nativeRes.p95Ms, p99: nativeRes.p99Ms, max: nativeRes.maxMs, rssMb: nativeRes.peakRssMb, hash: nativeRes.finalHashHex })

console.log(`[Phase 1] Stage E: Running Candidate A (Rust wasm32 +simd128, --max-old-space-size=96, ${TICKS} ticks, ${PILOTS} pilots)...`)
const wasmScript = `
  import fs from 'node:fs';
  import { performance } from 'node:perf_hooks';

  const TICKS = ${TICKS};
  const PILOTS = ${PILOTS};
  const PLAYER_STRIDE = 52;
  const wasmBytes = fs.readFileSync(${JSON.stringify(wasmPath)});
  const wpkBytes = fs.readFileSync(${JSON.stringify(wpkPath)});
  const nativeRawHashes = fs.readFileSync(${JSON.stringify(nativeHashesPath)});
  const nativeHashes = new BigUint64Array(nativeRawHashes.buffer, nativeRawHashes.byteOffset, nativeRawHashes.byteLength / 8);

  const memAtStart = process.memoryUsage();
  const mod = await WebAssembly.compile(wasmBytes);
  const inst = await WebAssembly.instantiate(mod, {});
  const ex = inst.exports;

  const wpkPtr = ex.poc_alloc(wpkBytes.byteLength);
  new Uint8Array(ex.memory.buffer, wpkPtr, wpkBytes.byteLength).set(wpkBytes);
  const slabCount = ex.poc_init_world(wpkPtr, wpkBytes.byteLength);
  const active = ex.poc_init_room(${SEED}, PILOTS);

  // Release JS copy of worldpack bytes before steady-state measurement.
  global.gc(); global.gc();

  let cachedBuf = null;
  let slabF32 = null;
  let slabU32 = null;
  let sgfOff = null;
  let sgfLen = null;
  let sgfBuf = null;
  const slabPtr = ex.poc_player_slab_ptr();
  const sgfBufPtr = ex.poc_sgf4_buf_ptr();
  const sgfOffPtr = ex.poc_sgf4_offsets_ptr();
  const sgfLenPtr = ex.poc_sgf4_lens_ptr();
  function refreshViews() {
    if (cachedBuf === ex.memory.buffer) return;
    cachedBuf = ex.memory.buffer;
    slabF32 = new Float32Array(cachedBuf, slabPtr, PILOTS * PLAYER_STRIDE);
    slabU32 = new Uint32Array(cachedBuf, slabPtr, PILOTS * PLAYER_STRIDE);
    sgfOff = new Uint32Array(cachedBuf, sgfOffPtr, PILOTS);
    sgfLen = new Uint32Array(cachedBuf, sgfLenPtr, PILOTS);
    sgfBuf = new Uint8Array(cachedBuf, sgfBufPtr, 512 * 1024);
  }
  refreshViews();

  const totalTimes = new Float64Array(TICKS);
  const simTimes = new Float64Array(TICKS);
  const encTimes = new Float64Array(TICKS);
  const viewReadTimes = new Float64Array(TICKS);
  let mismatches = 0;
  let firstMismatchTick = -1;
  let firstMismatchNative = '';
  let firstMismatchWasm = '';
  let rollingHash = 0xcbf29ce484222325n;
  let finalHash = 0n;
  let viewChecksum = 0;
  let totalSgf4Bytes = 0;
  let peakHeapUsed = 0;
  let peakHeapTotal = 0;
  let peakArrayBuffers = 0;
  let peakWasmMem = 0;
  let peakCombinedLive = 0;
  let peakCombinedTotal = 0;
  let peakProj = 0;
  let peakPods = 0;

  // Warm 2 views? No, measure every tick 0..TICKS-1 honestly for 1:1 determinism comparison.
  for (let t = 0; t < TICKS; t++) {
    const t0 = performance.now();
    ex.poc_step_only(t);
    const t1 = performance.now();
    const h = ex.poc_encode_only();
    const t2 = performance.now();

    refreshViews();
    // Zero-copy JS<->WASM TypedArray view read across all 50 pilots (including D8 channels)
    // + all 50 observer SGF4 packet slices.
    let csum = 0;
    for (let i = 0; i < PILOTS; i++) {
      const o = i * PLAYER_STRIDE;
      csum = (csum + slabF32[o] + slabF32[o + 1] + slabF32[o + 2] + slabF32[o + 8] + slabF32[o + 47] + slabF32[o + 48]) | 0;
      csum ^= slabU32[o + 18] ^ slabU32[o + 46] ^ slabU32[o + 51];
      const off = sgfOff[i];
      const len = sgfLen[i];
      if (len >= 4) csum ^= sgfBuf[off] ^ sgfBuf[off + 19] ^ len;
      totalSgf4Bytes += len;
    }
    const t3 = performance.now();
    viewChecksum = (viewChecksum ^ csum) >>> 0;

    simTimes[t] = t1 - t0;
    encTimes[t] = t2 - t1;
    viewReadTimes[t] = t3 - t2;
    totalTimes[t] = t3 - t0;

    const uHash = BigInt.asUintN(64, h);
    finalHash = uHash;
    rollingHash ^= uHash;
    rollingHash = BigInt.asUintN(64, rollingHash * 0x00000100000001b3n);

    if (uHash !== nativeHashes[t]) {
      mismatches++;
      if (firstMismatchTick < 0) {
        firstMismatchTick = t;
        firstMismatchNative = nativeHashes[t].toString(16).padStart(16, '0');
        firstMismatchWasm = uHash.toString(16).padStart(16, '0');
      }
    }

    if (t % 600 === 0 || t === TICKS - 1) {
      const m = process.memoryUsage();
      const wm = ex.memory.buffer.byteLength;
      if (m.heapUsed > peakHeapUsed) peakHeapUsed = m.heapUsed;
      if (m.heapTotal > peakHeapTotal) peakHeapTotal = m.heapTotal;
      if (m.arrayBuffers > peakArrayBuffers) peakArrayBuffers = m.arrayBuffers;
      if (wm > peakWasmMem) peakWasmMem = wm;
      // Note: Node reports WebAssembly.Memory inside arrayBuffers or external depending on V8 version;
      // compute both raw sum and max(arrayBuffers, wm) conservatively.
      const abOnly = Math.max(0, m.arrayBuffers - wm);
      const combLive = m.heapUsed + m.arrayBuffers + (m.arrayBuffers >= wm ? 0 : wm);
      const combTotal = m.heapTotal + m.arrayBuffers + (m.arrayBuffers >= wm ? 0 : wm);
      if (combLive > peakCombinedLive) peakCombinedLive = combLive;
      if (combTotal > peakCombinedTotal) peakCombinedTotal = combTotal;
      const ap = ex.poc_active_projectiles();
      const ad = ex.poc_active_pods();
      if (ap > peakProj) peakProj = ap;
      if (ad > peakPods) peakPods = ad;
    }
  }

  global.gc(); global.gc();
  const postGc = process.memoryUsage();
  const wasmMemBytes = ex.memory.buffer.byteLength;
  const wasmPostGcCombined = postGc.heapUsed + postGc.arrayBuffers + (postGc.arrayBuffers >= wasmMemBytes ? 0 : wasmMemBytes);

  function stats(arr) {
    const s = Float64Array.from(arr).sort();
    let sum = 0;
    for (let i = 0; i < s.length; i++) sum += s[i];
    const at = p => s[Math.min(s.length - 1, Math.round((s.length - 1) * p))];
    return {
      meanMs: sum / s.length,
      p50Ms: at(0.50),
      p95Ms: at(0.95),
      p99Ms: at(0.99),
      p999Ms: at(0.999),
      maxMs: s[s.length - 1],
    };
  }

  const mb = b => b / (1024 * 1024);
  console.log(JSON.stringify({
    target: 'wasm32-unknown-unknown+simd128',
    ticks: TICKS,
    pilots: active,
    slabs: slabCount,
    total: stats(totalTimes),
    sim: stats(simTimes),
    encode: stats(encTimes),
    viewRead: stats(viewReadTimes),
    viewChecksum,
    mismatches,
    firstMismatchTick,
    firstMismatchNative,
    firstMismatchWasm,
    finalHashHex: finalHash.toString(16).padStart(16, '0'),
    rollingHashHex: rollingHash.toString(16).padStart(16, '0'),
    totalSgf4Bytes,
    damageEntries: ex.poc_damage_ledger_len(),
    peakProj,
    peakPods,
    worldAssetBytes: ex.poc_world_asset_bytes(),
    roomStateBytes: ex.poc_room_state_bytes(),
    encoderBytes: ex.poc_encoder_bytes(),
    wasmHeapAllocBytes: ex.poc_heap_allocated_bytes(),
    wasmHeapPeakBytes: ex.poc_heap_peak_bytes(),
    wasmLinearBytes: wasmMemBytes,
    peakHeapUsedMb: mb(peakHeapUsed),
    peakHeapTotalMb: mb(peakHeapTotal),
    peakArrayBuffersMb: mb(peakArrayBuffers),
    peakWasmLinearMb: mb(peakWasmMem),
    peakCombinedLiveMb: mb(peakCombinedLive),
    peakCombinedTotalMb: mb(peakCombinedTotal),
    postGcHeapUsedMb: mb(postGc.heapUsed),
    postGcHeapTotalMb: mb(postGc.heapTotal),
    postGcArrayBuffersMb: mb(postGc.arrayBuffers),
    postGcCombinedLiveMb: mb(wasmPostGcCombined),
    rssMb: mb(postGc.rss),
    wasmMemoryInArrayBuffers: postGc.arrayBuffers >= wasmMemBytes,
    startHeapUsedMb: mb(memAtStart.heapUsed),
  }));
`
const wasmRes = runNodeSubprocess(['--max-old-space-size=96', '--expose-gc'], wasmScript, 'rust-wasm')
if (!wasmRes.ok) {
  console.error('Candidate A (Rust WASM) FAILED:', wasmRes.stderr, wasmRes.stdout)
  process.exit(1)
}
const wasmData = wasmRes.data
console.log('[Phase 1] Candidate A (WASM) done:', {
  p50: +wasmData.total.p50Ms.toFixed(4),
  p95: +wasmData.total.p95Ms.toFixed(4),
  p99: +wasmData.total.p99Ms.toFixed(4),
  max: +wasmData.total.maxMs.toFixed(4),
  viewReadP95: +wasmData.viewRead.p95Ms.toFixed(4),
  peakCombLiveMb: +wasmData.peakCombinedLiveMb.toFixed(2),
  postGcCombLiveMb: +wasmData.postGcCombinedLiveMb.toFixed(2),
  mismatches: wasmData.mismatches,
  hash: wasmData.finalHashHex,
})

function buildJsBaselineScript() {
  return `
    import { performance } from 'node:perf_hooks';
    import { prewarmDynamicDestructibles } from './arena/dynamic-destructibles.mjs';
    import { prewarmStaticProps } from './arena/static-props.mjs';
    import { prewarmRoadCraters } from './arena/road-craters.mjs';
    import { createMatch, join, setPilotLag, step } from './arena/sim.mjs';
    import { createLagComp, recordWorld } from './arena/lag-comp.mjs';
    import { createInterestManager } from './arena/world-interest.mjs';

    const TICKS = ${TICKS};
    const PILOTS = ${PILOTS};
    const SEATS = 100;
    const PI = Math.PI;

    function createRng(seed) {
      let s = (seed >>> 0) || 0x9e3779b9;
      return () => {
        s = (s + 0x9e3779b9) >>> 0;
        let z = s;
        z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
        z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
        return (z ^ (z >>> 16)) >>> 0;
      };
    }

    const wrap = a => {
      let x = (a + PI) % (2 * PI);
      if (x < 0) x += 2 * PI;
      return x - PI;
    };

    prewarmDynamicDestructibles();
    prewarmStaticProps();
    prewarmRoadCraters();

    const state = createMatch('pvp', 0.42, SEATS);
    state.lagComp = createLagComp({ maxSlots: SEATS, historyCap: 16 });
    const interest = createInterestManager(SEATS);
    const views = Array.from({ length: PILOTS }, () => interest.createView());

    const GOLDEN = 2.399963229728653;
    for (let i = 0; i < PILOTS; i++) {
      join(state, i, i % 3, 'P' + String(i).padStart(2, '0'), i % 4);
      const p = state.players[i];
      const ring = Math.floor(i / 12);
      const radius = 32 + ring * 22;
      const angle = i * GOLDEN;
      p.x = 185 + radius * Math.sin(angle);
      p.y = 22 + ring * 7;
      p.z = 24 + radius * Math.cos(angle);
      p.yaw = wrap(-angle);
      p.invuln = 0;
    }
    recordWorld(state.lagComp, state, state.time * 1000);

    const rng = createRng(${SEED});
    const inputs = new Array(SEATS).fill(null);
    const cmdObjs = Array.from({ length: PILOTS }, () => ({
      mx: 0, mz: 0, yaw: 0, pitch: 0, fire: false, boost: false, guard: false,
      weapon: 2, ult: false, modeShift: false, dash: false
    }));
    for (let i = 0; i < PILOTS; i++) inputs[i] = cmdObjs[i];

    const totalTimes = new Float64Array(TICKS);
    const simTimes = new Float64Array(TICKS);
    const encTimes = new Float64Array(TICKS);
    let totalSgf4Bytes = 0;
    let frameChecksum = 0;
    let peakHeapUsed = 0;
    let peakHeapTotal = 0;
    let peakArrayBuffers = 0;
    let peakCombinedLive = 0;
    let peakCombinedTotal = 0;
    let peakProj = 0;
    let peakPods = 0;

    for (let t = 0; t < TICKS; t++) {
      for (let i = 0; i < PILOTS; i++) {
        const r = rng();
        const c = cmdObjs[i];
        c.mx = ((r & 0xff) - 128) / 128;
        c.mz = (((r >>> 8) & 0xff) - 128) / 128;
        const yawDelta = (((r >>> 16) & 0xff) - 128) * 0.0005;
        c.yaw = wrap(state.players[i].yaw + yawDelta);
        c.pitch = Math.max(-1.2, Math.min(1.2, (((r >>> 24) & 0x3f) - 32) * 0.015));
        c.fire = ((t + i) % 6) === 0;
        c.boost = ((t + i * 7) % 45) === 0;
        c.guard = ((t + i * 13) % 90) < 12;
        c.modeShift = ((t + i * 29) % 240) === 0;
        c.ult = ((t + i * 11) % 300) === 0;
        const slot = (Math.floor(t / 60) & 3);
        const u = i & 3;
        c.weapon = u === 0 ? (slot === 0 ? 5 : slot === 1 ? 6 : slot === 2 ? 2 : 7)
          : u === 1 ? (slot === 0 ? 2 : slot === 1 ? 1 : 8)
          : u === 2 ? (slot === 0 ? 1 : 2)
          : (slot === 0 ? 6 : 2);
        setPilotLag(state, i, 40, 25);
      }

      const t0 = performance.now();
      step(state, inputs, 1 / 60);
      recordWorld(state.lagComp, state, state.time * 1000);
      const t1 = performance.now();

      interest.prepare(state);
      for (let obs = 0; obs < PILOTS; obs++) {
        const frame = interest.buildFrame(views[obs], obs, state);
        if (frame) {
          totalSgf4Bytes += frame.byteLength;
          frameChecksum = (frameChecksum ^ frame[0] ^ frame.byteLength) >>> 0;
        }
      }
      state.events.length = 0;
      const t2 = performance.now();

      simTimes[t] = t1 - t0;
      encTimes[t] = t2 - t1;
      totalTimes[t] = t2 - t0;

      if (t % 600 === 0 || t === TICKS - 1) {
        const m = process.memoryUsage();
        if (m.heapUsed > peakHeapUsed) peakHeapUsed = m.heapUsed;
        if (m.heapTotal > peakHeapTotal) peakHeapTotal = m.heapTotal;
        if (m.arrayBuffers > peakArrayBuffers) peakArrayBuffers = m.arrayBuffers;
        const combLive = m.heapUsed + m.arrayBuffers;
        const combTotal = m.heapTotal + m.arrayBuffers;
        if (combLive > peakCombinedLive) peakCombinedLive = combLive;
        if (combTotal > peakCombinedTotal) peakCombinedTotal = combTotal;
        const ap = state.projectiles ? state.projectiles.length : 0;
        const ad = state.dragoonPods ? state.dragoonPods.length : 0;
        if (ap > peakProj) peakProj = ap;
        if (ad > peakPods) peakPods = ad;
      }
    }

    global.gc(); global.gc();
    const postGc = process.memoryUsage();

    function stats(arr) {
      const s = Float64Array.from(arr).sort();
      let sum = 0;
      for (let i = 0; i < s.length; i++) sum += s[i];
      const at = p => s[Math.min(s.length - 1, Math.round((s.length - 1) * p))];
      return {
        meanMs: sum / s.length,
        p50Ms: at(0.50),
        p95Ms: at(0.95),
        p99Ms: at(0.99),
        p999Ms: at(0.999),
        maxMs: s[s.length - 1],
      };
    }

    const mb = b => b / (1024 * 1024);
    console.log(JSON.stringify({
      target: 'v8-js-7d2bc64',
      ticks: TICKS,
      pilots: PILOTS,
      total: stats(totalTimes),
      sim: stats(simTimes),
      encode: stats(encTimes),
      frameChecksum,
      totalSgf4Bytes,
      damageChunks: state.damageChunks.length,
      peakProj,
      peakPods,
      peakHeapUsedMb: mb(peakHeapUsed),
      peakHeapTotalMb: mb(peakHeapTotal),
      peakArrayBuffersMb: mb(peakArrayBuffers),
      peakCombinedLiveMb: mb(peakCombinedLive),
      peakCombinedTotalMb: mb(peakCombinedTotal),
      postGcHeapUsedMb: mb(postGc.heapUsed),
      postGcHeapTotalMb: mb(postGc.heapTotal),
      postGcArrayBuffersMb: mb(postGc.arrayBuffers),
      postGcCombinedLiveMb: mb(postGc.heapUsed + postGc.arrayBuffers),
      rssMb: mb(postGc.rss),
    }));
  `
}

console.log(`[Phase 1] Stage F: Running Baseline (V8 JS 7d2bc64, --max-old-space-size=96, ${TICKS} ticks, ${PILOTS} pilots)...`)
const jsScript = buildJsBaselineScript()
let js96Attempt = runNodeSubprocess(['--max-old-space-size=96', '--expose-gc'], jsScript, 'js-baseline-96')
let jsBaseline = null
let js96Oom = false
let js96Error = ''
if (js96Attempt.ok) {
  jsBaseline = { ...js96Attempt.data, maxOldSpaceMb: 96, oomAt96Mb: false }
  console.log('[Phase 1] Baseline JS (96MB cap) done:', {
    p50: +jsBaseline.total.p50Ms.toFixed(4),
    p95: +jsBaseline.total.p95Ms.toFixed(4),
    p99: +jsBaseline.total.p99Ms.toFixed(4),
    max: +jsBaseline.total.maxMs.toFixed(4),
    peakHeapTotalMb: +jsBaseline.peakHeapTotalMb.toFixed(2),
    postGcHeapUsedMb: +jsBaseline.postGcHeapUsedMb.toFixed(2),
  })
} else {
  js96Oom = true
  js96Error = (js96Attempt.stderr || js96Attempt.stdout || '').slice(0, 800)
  console.log(`[Phase 1] Baseline JS OOM/failed at --max-old-space-size=96 (status=${js96Attempt.status}), retrying at 256MB for complete timing curve...`)
  const js256 = runNodeSubprocess(['--max-old-space-size=256', '--expose-gc'], jsScript, 'js-baseline-256')
  if (!js256.ok) {
    console.error('Baseline JS failed even at 256MB:', js256.stderr, js256.stdout)
    process.exit(1)
  }
  jsBaseline = { ...js256.data, maxOldSpaceMb: 256, oomAt96Mb: true, oomAt96Detail: js96Error }
  console.log('[Phase 1] Baseline JS (256MB fallback) done:', {
    p50: +jsBaseline.total.p50Ms.toFixed(4),
    p95: +jsBaseline.total.p95Ms.toFixed(4),
    p99: +jsBaseline.total.p99Ms.toFixed(4),
    max: +jsBaseline.total.maxMs.toFixed(4),
    peakHeapTotalMb: +jsBaseline.peakHeapTotalMb.toFixed(2),
    postGcHeapUsedMb: +jsBaseline.postGcHeapUsedMb.toFixed(2),
  })
}

const pctDelta = (base, cand) => base > 0 ? +(((cand - base) / base) * 100).toFixed(1) : 0
const speedup = (base, cand) => cand > 0 ? +(base / cand).toFixed(2) : 0

const gate1Pass = wasmData.total.p95Ms < jsBaseline.total.p95Ms && wasmData.total.p99Ms < jsBaseline.total.p99Ms
const gate2Pass = wasmData.postGcCombinedLiveMb <= 24.0 && wasmData.peakCombinedLiveMb <= 24.0 && wasmData.roomStateBytes < 320 * 1024
const gate3Pass = wasmData.mismatches === 0
const gate4Pass = wasmData.viewRead.p95Ms < 0.25

const verdict = gate1Pass && gate2Pass && gate3Pass && gate4Pass ? 'GO' : 'NO-GO'

const report = {
  verdict,
  timestamp: new Date().toISOString(),
  config: { ticks: TICKS, pilots: PILOTS, seed: SEED },
  worldPack: bakeInfo,
  wasmArtifact: { bytes: wasmBytes.byteLength, codeBytes: simdInfo.codeBytes, simdOpcodes: simdInfo.simdCount },
  wireSelfTest: wireRes.data,
  baselineJs: jsBaseline,
  candidateWasm: wasmData,
  candidateNative: nativeRes,
  comparisons: {
    wasmVsJs: {
      p50DeltaPct: pctDelta(jsBaseline.total.p50Ms, wasmData.total.p50Ms),
      p50SpeedupX: speedup(jsBaseline.total.p50Ms, wasmData.total.p50Ms),
      p95DeltaPct: pctDelta(jsBaseline.total.p95Ms, wasmData.total.p95Ms),
      p95SpeedupX: speedup(jsBaseline.total.p95Ms, wasmData.total.p95Ms),
      p99DeltaPct: pctDelta(jsBaseline.total.p99Ms, wasmData.total.p99Ms),
      p99SpeedupX: speedup(jsBaseline.total.p99Ms, wasmData.total.p99Ms),
      p999DeltaPct: pctDelta(jsBaseline.total.p999Ms, wasmData.total.p999Ms),
      maxDeltaPct: pctDelta(jsBaseline.total.maxMs, wasmData.total.maxMs),
      peakLiveMemDeltaPct: pctDelta(jsBaseline.peakCombinedLiveMb, wasmData.peakCombinedLiveMb),
      peakTotalMemDeltaPct: pctDelta(jsBaseline.peakCombinedTotalMb, wasmData.peakCombinedTotalMb),
      postGcLiveMemDeltaPct: pctDelta(jsBaseline.postGcCombinedLiveMb, wasmData.postGcCombinedLiveMb),
    },
    nativeVsJs: {
      p50SpeedupX: speedup(jsBaseline.total.p50Ms, nativeRes.p50Ms),
      p95SpeedupX: speedup(jsBaseline.total.p95Ms, nativeRes.p95Ms),
      p99SpeedupX: speedup(jsBaseline.total.p99Ms, nativeRes.p99Ms),
      maxSpeedupX: speedup(jsBaseline.total.maxMs, nativeRes.maxMs),
    },
  },
  gates: {
    gate1TickCpu: { pass: gate1Pass, jsP95: jsBaseline.total.p95Ms, wasmP95: wasmData.total.p95Ms, nativeP95: nativeRes.p95Ms, jsP99: jsBaseline.total.p99Ms, wasmP99: wasmData.total.p99Ms, nativeP99: nativeRes.p99Ms },
    gate2Memory: { pass: gate2Pass, wasmPeakLiveMb: wasmData.peakCombinedLiveMb, wasmPostGcLiveMb: wasmData.postGcCombinedLiveMb, wasmPeakTotalMb: wasmData.peakCombinedTotalMb, roomStateBytes: wasmData.roomStateBytes, limitMb: 24.0, roomLimitBytes: 320 * 1024 },
    gate3Determinism: { pass: gate3Pass, mismatches: wasmData.mismatches, ticksChecked: TICKS, nativeFinalHash: nativeRes.finalHashHex, wasmFinalHash: wasmData.finalHashHex },
    gate4ViewRead: { pass: gate4Pass, p50Ms: wasmData.viewRead.p50Ms, p95Ms: wasmData.viewRead.p95Ms, p99Ms: wasmData.viewRead.p99Ms },
  },
  js96Oom,
}

fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2))
console.log(`\n=== PHASE 1 BENCH VERDICT: ${verdict} ===`)
console.log(JSON.stringify(report.gates, null, 2))
console.log(`Full JSON written to: ${resultsPath}`)

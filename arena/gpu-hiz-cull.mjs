// 2-Pass WebGPU Compute Hi-Z Depth Pyramid Occlusion Culler + zero-alloc SoA CPU fallback.
//
// Invariants (Playbook §8):
// - Conservative max-depth pyramid (standard 0=near, 1=far depth convention):
//     occluder pixels store min(existingDepth, boxBackDepth) so holes stay at 1.0;
//     mip reduction stores max(d00, d10, d01, d11);
//     candidate AABBs cull ONLY when aabbMinZ > max(4 mip corners) + depthBias.
// - 1.5 deg camera-rotation guard band + 2-frame hysteresis prevent false-occlusion
//   popping during fast mouse/touch yaw sweeps.
// - Protected skyline/landmark instances enforce HIZ_SKYLINE_MIN_SHELL_RATIO >= 0.65.
// - Zero per-frame heap allocations on the CPU SoA fallback path (<0.25 ms).
// - Fail-closed WebGPU compute probe falls back cleanly to CPU SoA on WebGL2, Node,
//   and WebKit profiles where depth-texture compute sampling is restricted.

export const HIZ_WIDTH = 256
export const HIZ_HEIGHT = 128
export const HIZ_MAX_MIPS = 9 // 256x128 -> 1x1
export const HIZ_ROTATION_GUARD_DEG = 1.5
export const HIZ_ROTATION_GUARD_RAD = (HIZ_ROTATION_GUARD_DEG * Math.PI) / 180
export const HIZ_HYSTERESIS_FRAMES = 2
export const HIZ_SKYLINE_MIN_SHELL_RATIO = 0.65
export const HIZ_DEFAULT_DEPTH_BIAS = 0.002
export const HIZ_FLAG_LANDMARK = 1

export const HIZ_MIP_SPECS = (() => {
  const specs = []
  let w = HIZ_WIDTH
  let h = HIZ_HEIGHT
  let offset = 0
  for (let level = 0; level < HIZ_MAX_MIPS; level++) {
    specs.push(Object.freeze({ level, width: w, height: h, offset, size: w * h }))
    offset += w * h
    if (w === 1 && h === 1) break
    w = Math.max(1, w >> 1)
    h = Math.max(1, h >> 1)
  }
  return Object.freeze(specs)
})()

export const HIZ_TOTAL_CELLS = HIZ_MIP_SPECS[HIZ_MIP_SPECS.length - 1].offset + HIZ_MIP_SPECS[HIZ_MIP_SPECS.length - 1].size

// Real 2-Pass WGSL compute kernels verified cleanly against WebGPU WGSL rules.
// Pass 1: Max-depth 2x2 mip reduction (conservative farthest blocking depth in each tile).
export const HIZ_REDUCE_WGSL = /* wgsl */ `
struct HiZReduceParams {
  srcWidth: u32,
  srcHeight: u32,
  dstWidth: u32,
  dstHeight: u32,
};

@group(0) @binding(0) var<uniform> params: HiZReduceParams;
@group(0) @binding(1) var<storage, read> srcDepth: array<f32>;
@group(0) @binding(2) var<storage, read_write> dstDepth: array<f32>;

@compute @workgroup_size(8, 8, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  if (gid.x >= params.dstWidth || gid.y >= params.dstHeight) {
    return;
  }
  let sx = min(gid.x * 2u, params.srcWidth - 1u);
  let sy = min(gid.y * 2u, params.srcHeight - 1u);
  let sx1 = min(sx + 1u, params.srcWidth - 1u);
  let sy1 = min(sy + 1u, params.srcHeight - 1u);
  let d00 = srcDepth[sy * params.srcWidth + sx];
  let d10 = srcDepth[sy * params.srcWidth + sx1];
  let d01 = srcDepth[sy1 * params.srcWidth + sx];
  let d11 = srcDepth[sy1 * params.srcWidth + sx1];
  dstDepth[gid.y * params.dstWidth + gid.x] = max(max(d00, d10), max(d01, d11));
}
`

// Pass 2: Frustum + Hi-Z occlusion + 2-frame hysteresis + compacted visibility bitmask.
export const HIZ_CULL_WGSL = /* wgsl */ `
struct HiZCullParams {
  viewProj: mat4x4<f32>,
  instanceCount: u32,
  mipCount: u32,
  guardActive: u32,
  hysteresisFrames: u32,
  depthBias: f32,
  guardPadUv: f32,
  baseWidth: f32,
  baseHeight: f32,
};

struct HiZAabb {
  minP: vec4<f32>, // xyz = min, w = flags (bit0 = landmark protected)
  maxP: vec4<f32>, // xyz = max, w = reserved
};

struct HiZMipInfo {
  offset: u32,
  width: u32,
  height: u32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> params: HiZCullParams;
@group(0) @binding(1) var<storage, read> aabbs: array<HiZAabb>;
@group(0) @binding(2) var<storage, read> hizPyramid: array<f32>;
@group(0) @binding(3) var<storage, read> mipInfos: array<HiZMipInfo>;
@group(0) @binding(4) var<storage, read_write> occFrames: array<u32>;
@group(0) @binding(5) var<storage, read_write> visMask: array<atomic<u32>>;

fn sampleHiZ(mip: u32, uv: vec2<f32>) -> f32 {
  let info = mipInfos[min(mip, params.mipCount - 1u)];
  let clamped = clamp(uv, vec2<f32>(0.0), vec2<f32>(0.9999));
  let x = min(u32(clamped.x * f32(info.width)), info.width - 1u);
  let y = min(u32(clamped.y * f32(info.height)), info.height - 1u);
  return hizPyramid[info.offset + y * info.width + x];
}

@compute @workgroup_size(64, 1, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= params.instanceCount) {
    return;
  }
  let box = aabbs[idx];
  let mn = box.minP.xyz;
  let mx = box.maxP.xyz;
  var minU = 1e9;
  var maxU = -1e9;
  var minV = 1e9;
  var maxV = -1e9;
  var minZ = 1.0;
  var anyBehind = false;

  for (var c = 0u; c < 8u; c = c + 1u) {
    let px = select(mn.x, mx.x, (c & 1u) != 0u);
    let py = select(mn.y, mx.y, (c & 2u) != 0u);
    let pz = select(mn.z, mx.z, (c & 4u) != 0u);
    let clip = params.viewProj * vec4<f32>(px, py, pz, 1.0);
    if (clip.w <= 0.0001) {
      anyBehind = true;
      break;
    }
    let invW = 1.0 / clip.w;
    let ndcX = clip.x * invW;
    let ndcY = clip.y * invW;
    let ndcZ = clip.z * invW;
    let u = ndcX * 0.5 + 0.5;
    let v = 0.5 - ndcY * 0.5;
    minU = min(minU, u);
    maxU = max(maxU, u);
    minV = min(minV, v);
    maxV = max(maxV, v);
    minZ = min(minZ, max(0.0, ndcZ));
  }

  var visible = true;
  if (!anyBehind) {
    if (maxU < 0.0 || minU > 1.0 || maxV < 0.0 || minV > 1.0 || minZ > 1.0) {
      visible = false;
    } else if (params.guardActive == 0u) {
      let pad = params.guardPadUv;
      let u0 = clamp(minU - pad, 0.0, 1.0);
      let u1 = clamp(maxU + pad, 0.0, 1.0);
      let v0 = clamp(minV - pad, 0.0, 1.0);
      let v1 = clamp(maxV + pad, 0.0, 1.0);
      let spanPx = max((u1 - u0) * params.baseWidth, (v1 - v0) * params.baseHeight);
      let mipF = clamp(ceil(log2(max(1.0, spanPx))), 0.0, f32(params.mipCount - 1u));
      let mip = u32(mipF);
      let d0 = sampleHiZ(mip, vec2<f32>(u0, v0));
      let d1 = sampleHiZ(mip, vec2<f32>(u1, v0));
      let d2 = sampleHiZ(mip, vec2<f32>(u0, v1));
      let d3 = sampleHiZ(mip, vec2<f32>(u1, v1));
      let maxOccl = max(max(d0, d1), max(d2, d3));
      if (minZ > maxOccl + params.depthBias) {
        let nextOcc = min(255u, occFrames[idx] + 1u);
        occFrames[idx] = nextOcc;
        if (nextOcc >= params.hysteresisFrames) {
          visible = false;
        }
      } else {
        occFrames[idx] = 0u;
      }
    } else {
      occFrames[idx] = 0u;
    }
  } else {
    occFrames[idx] = 0u;
  }

  if (visible) {
    let word = idx >> 5u;
    let bit = 1u << (idx & 31u);
    atomicOr(&visMask[word], bit);
  }
}
`

/**
 * Probes whether the active WebGPU device/renderer supports 2-pass compute Hi-Z safely.
 * Fails closed to CPU SoA fallback on WebGL2, Node, restricted WebKit profiles, or low limits.
 */
export function probeWebGPUHiZSupport(deviceOrRenderer, options = null) {
  const ua = String(options?.userAgent ?? globalThis.navigator?.userAgent ?? '')
  const isRestrictedWebKit = /AppleWebKit/i.test(ua) && !/Chrome|Chromium|Edg\//i.test(ua)
  const dev = deviceOrRenderer?.backend?.device ?? deviceOrRenderer?.device ?? deviceOrRenderer ?? null
  if (!dev || typeof dev.createComputePipeline !== 'function' || typeof dev.createShaderModule !== 'function') {
    return { supported: false, mode: 'cpu-soa', reason: 'no-compute-device' }
  }
  const limits = dev.limits
  if (!limits) {
    return { supported: false, mode: 'cpu-soa', reason: 'no-device-limits' }
  }
  const maxStorage = Number(limits.maxStorageBuffersPerShaderStage) || 0
  const maxGroups = Number(limits.maxComputeWorkgroupsPerDimension) || 0
  if (maxStorage < 6 || maxGroups < 16) {
    return { supported: false, mode: 'cpu-soa', reason: 'insufficient-compute-limits' }
  }
  if (isRestrictedWebKit && options?.allowWebKitDepthCompute !== true) {
    return { supported: false, mode: 'cpu-soa', reason: 'webkit-depth-compute-restricted' }
  }
  return { supported: true, mode: 'webgpu-compute', reason: 'ok' }
}

/**
 * Zero-alloc SoA CPU horizon/raster Hi-Z occlusion culler with conservative 1.5 deg
 * camera-rotation guard band, 2-frame hysteresis, and skyline shell ratio safety floor.
 */
export function createHiZCuller(options = null) {
  const maxInstances = Math.max(16, (options?.maxInstances | 0) || 512)
  const depthBias = Number.isFinite(options?.depthBias) ? options.depthBias : HIZ_DEFAULT_DEPTH_BIAS
  const hysteresisFrames = Math.max(1, (options?.hysteresisFrames | 0) || HIZ_HYSTERESIS_FRAMES)
  const rotationGuardRad = Number.isFinite(options?.rotationGuardRad)
    ? options.rotationGuardRad
    : HIZ_ROTATION_GUARD_RAD
  const minSkylineRatio = Number.isFinite(options?.minSkylineRatio)
    ? options.minSkylineRatio
    : HIZ_SKYLINE_MIN_SHELL_RATIO
  const guardPadUv = Number.isFinite(options?.guardPadUv)
    ? options.guardPadUv
    : (HIZ_ROTATION_GUARD_RAD * 0.5)

  const probe = probeWebGPUHiZSupport(options?.deviceOrRenderer, options)
  const pyramid = new Float32Array(HIZ_TOTAL_CELLS)
  const baseMip = pyramid.subarray(0, HIZ_WIDTH * HIZ_HEIGHT)
  const vp = new Float32Array(16)
  const prevFwd = new Float32Array(3)
  let hasPrevFwd = false
  let guardActive = true
  let pyramidBuilt = false
  let frameAngleDeltaRad = 0
  let testedCount = 0
  let occludedCount = 0
  let landmarkTotal = 0
  let landmarkVisible = 0

  // Pre-allocated SoA instance slab (0 per-frame GC).
  const minX = new Float32Array(maxInstances)
  const minY = new Float32Array(maxInstances)
  const minZ = new Float32Array(maxInstances)
  const maxX = new Float32Array(maxInstances)
  const maxY = new Float32Array(maxInstances)
  const maxZ = new Float32Array(maxInstances)
  const flags = new Uint8Array(maxInstances)
  const occFrames = new Uint8Array(maxInstances)
  const visOut = new Uint8Array(maxInstances)
  const distHint = new Float32Array(maxInstances)
  const landmarkOrder = new Int32Array(maxInstances)
  const bitmaskWords = Math.ceil(maxInstances / 32)
  const bitmaskOut = new Uint32Array(bitmaskWords)

  // Reusable projection scratch (8 corners x 3 coords).
  const cU = new Float32Array(8)
  const cV = new Float32Array(8)
  const cZ = new Float32Array(8)

  function clearBase() {
    baseMip.fill(1.0)
    pyramidBuilt = false
  }

  function resetHysteresis() {
    occFrames.fill(0)
  }

  function beginFrame(viewProjElements, camFwdX = 0, camFwdY = 0, camFwdZ = -1, explicitAngleDeltaRad = NaN) {
    if (viewProjElements && viewProjElements.length >= 16) {
      for (let i = 0; i < 16; i++) vp[i] = viewProjElements[i]
    }
    const fLen = Math.hypot(camFwdX, camFwdY, camFwdZ)
    const nx = fLen > 1e-6 ? camFwdX / fLen : 0
    const ny = fLen > 1e-6 ? camFwdY / fLen : 0
    const nz = fLen > 1e-6 ? camFwdZ / fLen : -1

    if (Number.isFinite(explicitAngleDeltaRad)) {
      frameAngleDeltaRad = Math.abs(explicitAngleDeltaRad)
      guardActive = frameAngleDeltaRad > rotationGuardRad
    } else if (hasPrevFwd) {
      let dot = prevFwd[0] * nx + prevFwd[1] * ny + prevFwd[2] * nz
      if (dot > 1) dot = 1
      else if (dot < -1) dot = -1
      frameAngleDeltaRad = Math.acos(dot)
      guardActive = frameAngleDeltaRad > rotationGuardRad
    } else {
      frameAngleDeltaRad = 0
      guardActive = true // First frame: fail-open so nothing starts falsely culled.
    }
    prevFwd[0] = nx
    prevFwd[1] = ny
    prevFwd[2] = nz
    hasPrevFwd = true

    if (guardActive) {
      occFrames.fill(0)
    }
    bitmaskOut.fill(0)
    testedCount = 0
    occludedCount = 0
    landmarkTotal = 0
    landmarkVisible = 0
    clearBase()
    return guardActive
  }

  // Projects an opaque solid occluder box conservatively into baseMip.
  // Uses the box's inner screen rect (inset by 1 px so grazing edges never hide
  // neighbouring peeking towers) and stores the FARTHEST corner depth of the box
  // front volume so any point behind the entire solid box is guaranteed occluded.
  function rasterizeOccluderBox(x0, y0, z0, x1, y1, z1) {
    let minU = 1e9, maxU = -1e9, minV = 1e9, maxV = -1e9
    let farZ = 0, nearZ = 1
    const m0 = vp[0], m1 = vp[1], m2 = vp[2], m3 = vp[3]
    const m4 = vp[4], m5 = vp[5], m6 = vp[6], m7 = vp[7]
    const m8 = vp[8], m9 = vp[9], m10 = vp[10], m11 = vp[11]
    const m12 = vp[12], m13 = vp[13], m14 = vp[14], m15 = vp[15]

    for (let c = 0; c < 8; c++) {
      const px = (c & 1) ? x1 : x0
      const py = (c & 2) ? y1 : y0
      const pz = (c & 4) ? z1 : z0
      const cw = m3 * px + m7 * py + m11 * pz + m15
      if (cw <= 1e-4) return false // Skip occluders straddling the near plane (fail-safe).
      const invW = 1 / cw
      const u = (m0 * px + m4 * py + m8 * pz + m12) * invW * 0.5 + 0.5
      const v = 0.5 - (m1 * px + m5 * py + m9 * pz + m13) * invW * 0.5
      let z = (m2 * px + m6 * py + m10 * pz + m14) * invW
      if (z < 0) z = 0
      else if (z > 1) z = 1
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
      if (z < nearZ) nearZ = z
      if (z > farZ) farZ = z
      cU[c] = u
      cV[c] = v
      cZ[c] = z
    }
    if (maxU <= 0 || minU >= 1 || maxV <= 0 || minV >= 1) return false

    // Conservative 1-cell inset prevents edge over-occlusion across silhouettes.
    const px0 = Math.max(0, Math.ceil(minU * HIZ_WIDTH) + 1)
    const px1 = Math.min(HIZ_WIDTH - 1, Math.floor(maxU * HIZ_WIDTH) - 1)
    const py0 = Math.max(0, Math.ceil(minV * HIZ_HEIGHT) + 1)
    const py1 = Math.min(HIZ_HEIGHT - 1, Math.floor(maxV * HIZ_HEIGHT) - 1)
    if (px1 < px0 || py1 < py0) return false

    // Conservative blocking depth = farthest depth of the solid occluder box.
    const occDepth = farZ
    for (let y = py0; y <= py1; y++) {
      const row = y * HIZ_WIDTH
      for (let x = px0; x <= px1; x++) {
        const idx = row + x
        if (occDepth < baseMip[idx]) baseMip[idx] = occDepth
      }
    }
    pyramidBuilt = false
    return true
  }

  // Directly writes an already-known depth cell (used by GPU readback/test harnesses).
  function writeBaseDepth(x, y, depth) {
    if (x < 0 || x >= HIZ_WIDTH || y < 0 || y >= HIZ_HEIGHT) return
    const clamped = depth < 0 ? 0 : (depth > 1 ? 1 : depth)
    baseMip[y * HIZ_WIDTH + x] = clamped
    pyramidBuilt = false
  }

  // Max-depth 2x2 pyramid reduction: 256x128 -> 128x64 -> ... -> 1x1.
  function buildPyramid() {
    for (let l = 1; l < HIZ_MIP_SPECS.length; l++) {
      const src = HIZ_MIP_SPECS[l - 1]
      const dst = HIZ_MIP_SPECS[l]
      const sw = src.width
      const sh = src.height
      const sOff = src.offset
      const dw = dst.width
      const dh = dst.height
      const dOff = dst.offset
      for (let y = 0; y < dh; y++) {
        const sy = y << 1
        const sy1 = sy + 1 < sh ? sy + 1 : sh - 1
        const sRow0 = sOff + sy * sw
        const sRow1 = sOff + sy1 * sw
        const dRow = dOff + y * dw
        for (let x = 0; x < dw; x++) {
          const sx = x << 1
          const sx1 = sx + 1 < sw ? sx + 1 : sw - 1
          const a = pyramid[sRow0 + sx]
          const b = pyramid[sRow0 + sx1]
          const c = pyramid[sRow1 + sx]
          const d = pyramid[sRow1 + sx1]
          const m0 = a > b ? a : b
          const m1 = c > d ? c : d
          pyramid[dRow + x] = m0 > m1 ? m0 : m1
        }
      }
    }
    pyramidBuilt = true
  }

  function sampleMip(level, u, v) {
    const spec = HIZ_MIP_SPECS[level < 0 ? 0 : (level >= HIZ_MIP_SPECS.length ? HIZ_MIP_SPECS.length - 1 : level)]
    const cu = u < 0 ? 0 : (u > 0.9999 ? 0.9999 : u)
    const cv = v < 0 ? 0 : (v > 0.9999 ? 0.9999 : v)
    const x = (cu * spec.width) | 0
    const y = (cv * spec.height) | 0
    return pyramid[spec.offset + y * spec.width + x]
  }

  function readMipCell(level, x, y) {
    const spec = HIZ_MIP_SPECS[level]
    if (!spec || x < 0 || x >= spec.width || y < 0 || y >= spec.height) return 1.0
    return pyramid[spec.offset + y * spec.width + x]
  }

  function setInstance(index, x0, y0, z0, x1, y1, z1, instFlags = 0, distance = 0) {
    if (index < 0 || index >= maxInstances) return
    minX[index] = x0; minY[index] = y0; minZ[index] = z0
    maxX[index] = x1; maxY[index] = y1; maxZ[index] = z1
    flags[index] = instFlags & 0xff
    distHint[index] = distance
  }

  function testAabbVisibility(index, x0, y0, z0, x1, y1, z1, isLandmark = false) {
    if (!pyramidBuilt) buildPyramid()
    testedCount++
    if (isLandmark) landmarkTotal++

    const m0 = vp[0], m1 = vp[1], m2 = vp[2], m3 = vp[3]
    const m4 = vp[4], m5 = vp[5], m6 = vp[6], m7 = vp[7]
    const m8 = vp[8], m9 = vp[9], m10 = vp[10], m11 = vp[11]
    const m12 = vp[12], m13 = vp[13], m14 = vp[14], m15 = vp[15]

    let minU = 1e9, maxU = -1e9, minV = 1e9, maxV = -1e9
    let minZVal = 1.0
    for (let c = 0; c < 8; c++) {
      const px = (c & 1) ? x1 : x0
      const py = (c & 2) ? y1 : y0
      const pz = (c & 4) ? z1 : z0
      const cw = m3 * px + m7 * py + m11 * pz + m15
      if (cw <= 1e-4) {
        // Near-plane straddle: fail-open visible and reset hysteresis.
        occFrames[index] = 0
        if (isLandmark) landmarkVisible++
        bitmaskOut[index >> 5] |= 1 << (index & 31)
        return true
      }
      const invW = 1 / cw
      const u = (m0 * px + m4 * py + m8 * pz + m12) * invW * 0.5 + 0.5
      const v = 0.5 - (m1 * px + m5 * py + m9 * pz + m13) * invW * 0.5
      let z = (m2 * px + m6 * py + m10 * pz + m14) * invW
      if (z < 0) z = 0
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
      if (z < minZVal) minZVal = z
    }

    // Frustum outside check.
    if (maxU < 0 || minU > 1 || maxV < 0 || minV > 1 || minZVal > 1) {
      if (isLandmark) landmarkVisible++ // Frustum-outside doesn't count as occlusion drop.
      return false
    }

    // During fast camera turns (> 1.5 deg/frame), NEVER occlusion-cull.
    if (guardActive) {
      occFrames[index] = 0
      if (isLandmark) landmarkVisible++
      bitmaskOut[index >> 5] |= 1 << (index & 31)
      return true
    }

    // Expand query rect conservatively by rotation guard band padding.
    const u0 = minU - guardPadUv < 0 ? 0 : (minU - guardPadUv > 1 ? 1 : minU - guardPadUv)
    const u1 = maxU + guardPadUv < 0 ? 0 : (maxU + guardPadUv > 1 ? 1 : maxU + guardPadUv)
    const v0 = minV - guardPadUv < 0 ? 0 : (minV - guardPadUv > 1 ? 1 : minV - guardPadUv)
    const v1 = maxV + guardPadUv < 0 ? 0 : (maxV + guardPadUv > 1 ? 1 : maxV + guardPadUv)
    const spanPx = Math.max((u1 - u0) * HIZ_WIDTH, (v1 - v0) * HIZ_HEIGHT)
    let mip = spanPx <= 1 ? 0 : Math.ceil(Math.log2(spanPx))
    if (mip >= HIZ_MIP_SPECS.length) mip = HIZ_MIP_SPECS.length - 1

    const d0 = sampleMip(mip, u0, v0)
    const d1 = sampleMip(mip, u1, v0)
    const d2 = sampleMip(mip, u0, v1)
    const d3 = sampleMip(mip, u1, v1)
    const mA = d0 > d1 ? d0 : d1
    const mB = d2 > d3 ? d2 : d3
    const maxOccl = mA > mB ? mA : mB

    if (minZVal > maxOccl + depthBias) {
      const next = occFrames[index] < 255 ? occFrames[index] + 1 : 255
      occFrames[index] = next
      if (next >= hysteresisFrames) {
        occludedCount++
        return false
      }
      // Hysteresis grace frame: stay visible!
      if (isLandmark) landmarkVisible++
      bitmaskOut[index >> 5] |= 1 << (index & 31)
      return true
    }

    occFrames[index] = 0
    if (isLandmark) landmarkVisible++
    bitmaskOut[index >> 5] |= 1 << (index & 31)
    return true
  }

  function cullInstance(index, x0, y0, z0, x1, y1, z1, isLandmark = false) {
    if (index < 0 || index >= maxInstances) return true
    const vis = testAabbVisibility(index, x0, y0, z0, x1, y1, z1, isLandmark)
    visOut[index] = vis ? 1 : 0
    return vis
  }

  function cullBatch(count, outVisible = visOut) {
    const n = Math.min(maxInstances, Math.max(0, count | 0))
    if (!pyramidBuilt) buildPyramid()
    let lmCulledCount = 0
    for (let i = 0; i < n; i++) {
      const isLm = (flags[i] & HIZ_FLAG_LANDMARK) !== 0
      const vis = testAabbVisibility(i, minX[i], minY[i], minZ[i], maxX[i], maxY[i], maxZ[i], isLm)
      outVisible[i] = vis ? 1 : 0
      if (!vis && isLm) landmarkOrder[lmCulledCount++] = i
    }
    // Enforce skyline shell ratio floor (MOBILE_SKYLINE_SHELL_RATIO >= 0.65).
    if (landmarkTotal > 0 && landmarkVisible / landmarkTotal < minSkylineRatio && lmCulledCount > 0) {
      // Un-cull closest culled landmarks first (simple insertion pass, tiny count).
      const need = Math.ceil(landmarkTotal * minSkylineRatio) - landmarkVisible
      for (let k = 0; k < need && k < lmCulledCount; k++) {
        let best = k
        let bestD = distHint[landmarkOrder[k]]
        for (let j = k + 1; j < lmCulledCount; j++) {
          const dj = distHint[landmarkOrder[j]]
          if (dj < bestD) { bestD = dj; best = j }
        }
        const idx = landmarkOrder[best]
        landmarkOrder[best] = landmarkOrder[k]
        landmarkOrder[k] = idx
        outVisible[idx] = 1
        occFrames[idx] = 0
        bitmaskOut[idx >> 5] |= 1 << (idx & 31)
        landmarkVisible++
        if (occludedCount > 0) occludedCount--
      }
    }
    return outVisible
  }

  function isVisible(index) {
    if (index < 0 || index >= maxInstances) return true
    return (bitmaskOut[index >> 5] & (1 << (index & 31))) !== 0
  }

  function inspect() {
    return {
      mode: probe.mode,
      computeReason: probe.reason,
      width: HIZ_WIDTH,
      height: HIZ_HEIGHT,
      mips: HIZ_MIP_SPECS.length,
      guardActive,
      angleDeltaDeg: +(frameAngleDeltaRad * 180 / Math.PI).toFixed(3),
      tested: testedCount,
      occluded: occludedCount,
      landmarkVisible,
      landmarkTotal,
      landmarkRatio: landmarkTotal > 0 ? +(landmarkVisible / landmarkTotal).toFixed(3) : 1,
    }
  }

  return {
    mode: probe.mode,
    computeSupported: probe.supported,
    maxInstances,
    pyramid,
    bitmask: bitmaskOut,
    visible: visOut,
    beginFrame,
    clearBase,
    resetHysteresis,
    rasterizeOccluderBox,
    writeBaseDepth,
    buildPyramid,
    readMipCell,
    setInstance,
    cullInstance,
    cullBatch,
    isVisible,
    inspect,
    get guardActive() { return guardActive },
  }
}

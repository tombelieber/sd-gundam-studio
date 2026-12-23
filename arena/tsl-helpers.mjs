import { getTslRuntime, isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'

export function getTSL() {
  return requireTslRuntime()
}

export function isTslNode(value) {
  return Boolean(value && typeof value === 'object' && value.isNode === true)
}

const _sharedDummies = new Map()
export function sharedDummyTexture(WebGPU, kind = 'black') {
  let tex = _sharedDummies.get(kind)
  if (!tex) {
    const rgba = kind === 'gray' ? [128, 128, 128, 255]
      : kind === 'clear' ? [0, 0, 0, 0]
        : kind === 'white' ? [255, 255, 255, 255]
          : kind === 'grayHalf' ? [128, 128, 128, 128]
            : [0, 0, 0, 255]
    tex = new WebGPU.DataTexture(new Uint8Array(rgba), 1, 1)
    tex.userData.shared = true
    tex.needsUpdate = true
    _sharedDummies.set(kind, tex)
  }
  return tex
}

export function safeUniform(value, type) {
  const { TSL, WebGPU } = requireTslRuntime()
  if (isTslNode(value)) return value
  const raw = value && typeof value === 'object' && 'value' in value && !value.isVector2 && !value.isVector3 && !value.isVector4 && !value.isColor && !value.isMatrix3 && !value.isMatrix4 && !value.isTexture
    ? value.value
    : value
  if (type === 'texture' || raw?.isTexture) return TSL.texture(raw?.isTexture ? raw : sharedDummyTexture(WebGPU, 'black'))
  return type ? TSL.uniform(raw, type) : TSL.uniform(raw)
}

export function uniformValue(src, fallback = 0, type) {
  const { TSL } = requireTslRuntime()
  if (isTslNode(src)) return src
  const initial = src && typeof src === 'object' && 'value' in src ? src.value : (src ?? fallback)
  const node = type ? TSL.uniform(initial, type) : TSL.uniform(initial)
  // Keep plain `{ value }` wrapper mirrors synced when callers mutate `src.value` directly.
  if (src && typeof src === 'object' && 'value' in src && !(initial && typeof initial === 'object' && (initial.isVector2 || initial.isVector3 || initial.isVector4 || initial.isColor || initial.isMatrix3 || initial.isMatrix4 || initial.isTexture))) {
    const desc = Object.getOwnPropertyDescriptor(src, 'value')
    if (!desc || desc.configurable) {
      let cur = src.value
      Object.defineProperty(src, 'value', {
        configurable: true,
        enumerable: true,
        get() { return node.value },
        set(v) { cur = v; node.value = v }
      })
      node.value = cur
    }
  }
  return node
}

/**
 * Exposes `material.uniforms` backed directly by live TSL `UniformNode`s so existing
 * arena callers mutating `mat.uniforms.foo.value` drive GPU uniforms with zero extra glue.
 */
export function bindUniformProxy(material, uniformNodes, legacy = {}) {
  const bag = {}
  for (const [k, node] of Object.entries(uniformNodes)) {
    bag[k] = node
  }
  for (const [k, entry] of Object.entries(legacy)) {
    if (!(k in bag)) bag[k] = entry
  }
  material.uniforms = bag
  return bag
}

const MAT_CTORS = {
  base: 'NodeMaterial',
  node: 'NodeMaterial',
  standard: 'MeshStandardNodeMaterial',
  physical: 'MeshPhysicalNodeMaterial',
  basic: 'MeshBasicNodeMaterial',
  points: 'PointsNodeMaterial',
  sprite: 'SpriteNodeMaterial'
}

export function createNodeMaterial(kind = 'base', options = {}) {
  const { WebGPU } = requireTslRuntime()
  const key = MAT_CTORS[kind] || 'NodeMaterial'
  const Ctor = WebGPU[key] || WebGPU.NodeMaterial
  const mat = new Ctor()
  // Three.js 0.185.1 NodeMaterial constructor ignores options; apply via setValues().
  if (options) {
    const { kind: _omit, ...values } = options
    if (Object.keys(values).length) mat.setValues(values)
  }
  return mat
}

export function makeAdditiveNodeMat(options = {}) {
  const { WebGPU } = requireTslRuntime()
  return createNodeMaterial(options.kind || 'base', {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: WebGPU.DoubleSide,
    blending: WebGPU.CustomBlending,
    blendSrc: WebGPU.OneFactor,
    blendDst: WebGPU.OneFactor,
    blendSrcAlpha: WebGPU.ZeroFactor,
    blendDstAlpha: WebGPU.OneFactor,
    toneMapped: false,
    ...options
  })
}

export function makePremulNodeMat(options = {}) {
  const { WebGPU } = requireTslRuntime()
  return createNodeMaterial(options.kind || 'base', {
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: WebGPU.DoubleSide,
    blending: WebGPU.CustomBlending,
    blendSrc: WebGPU.OneFactor,
    blendDst: WebGPU.OneMinusSrcAlphaFactor,
    blendSrcAlpha: WebGPU.OneFactor,
    blendDstAlpha: WebGPU.OneMinusSrcAlphaFactor,
    toneMapped: false,
    ...options
  })
}

export function applyOnBeforeCompileOrTsl(material, { glsl, tsl }) {
  if (!material) return material
  if (material.isNodeMaterial || isActiveWebGPU()) {
    return tsl ? tsl(material, requireTslRuntime()) : material
  }
  return glsl ? glsl(material) : material
}

/**
 * Suppresses Three.js NodeMaterial's automatic `instanceColor.mul(colorNode)` in
 * `setupDiffuseColor` for materials that already sample `instanceColor` selectively
 * in their own vertex/color nodes (preventing double-multiplication and tinting of
 * unpainted trim/glass/roofs).
 */
export function disableAutoInstanceColor(mat) {
  if (!mat || typeof mat.setupDiffuseColor !== 'function') return mat
  const orig = mat.setupDiffuseColor
  mat.setupDiffuseColor = function setupDiffuseColorNoAutoInstance(builder) {
    const obj = builder.object
    const saved = obj?.instanceColor
    if (saved) obj.instanceColor = null
    try {
      return orig.call(this, builder)
    } finally {
      if (saved) obj.instanceColor = saved
    }
  }
  return mat
}

export function tslMix(a, b, t) {
  const { TSL } = requireTslRuntime()
  return TSL.mix(a, b, t)
}

export function tslSmooth(edge0, edge1, x) {
  const { TSL } = requireTslRuntime()
  return TSL.smoothstep(edge0, edge1, x)
}

export function tslSaturate(x) {
  const { TSL } = requireTslRuntime()
  return TSL.clamp(x, 0, 1)
}

export function tslLuma(c) {
  const { TSL } = requireTslRuntime()
  return TSL.dot(c, TSL.vec3(0.2126, 0.7152, 0.0722))
}

export function tslHash11(k) {
  const { TSL } = requireTslRuntime()
  return TSL.fract(TSL.sin(TSL.float(k).mul(67.452).add(12.12)).mul(1713.7304))
}

export function tslSmoothNoise1(x) {
  const { TSL } = requireTslRuntime()
  const v = TSL.float(x)
  const k = TSL.floor(v)
  const f = TSL.fract(v)
  const u = f.mul(f).mul(TSL.float(3).sub(f.mul(2)))
  return TSL.mix(tslHash11(k), tslHash11(k.add(1)), u)
}

export function tslHash21(p) {
  const { TSL } = requireTslRuntime()
  const k0 = TSL.fract(TSL.vec3(p.x, p.y, p.x).mul(TSL.vec3(0.1031, 0.11369, 0.13787)))
  const k = k0.add(TSL.dot(k0, TSL.vec3(k0.y, k0.z, k0.x).add(19.19)))
  return TSL.fract(k.x.add(k.y).mul(k.z))
}

export function tslHash21Field(p) {
  const { TSL } = requireTslRuntime()
  const q0 = TSL.fract(TSL.vec3(p.x, p.y, p.x).mul(TSL.vec3(0.123, 0.137, 0.106)))
  const q = q0.add(TSL.dot(q0, TSL.vec3(q0.y, q0.z, q0.x).add(28.73)))
  return TSL.fract(q.x.add(q.y).mul(q.z))
}

export function tslNoise2(p, hashFn = tslHash21) {
  const { TSL } = requireTslRuntime()
  const i = TSL.floor(p)
  const f = TSL.fract(p)
  const u = f.mul(f).mul(TSL.vec2(3, 3).sub(f.mul(2)))
  return TSL.mix(
    TSL.mix(hashFn(i), hashFn(i.add(TSL.vec2(1, 0))), u.x),
    TSL.mix(hashFn(i.add(TSL.vec2(0, 1))), hashFn(i.add(TSL.vec2(1, 1))), u.x),
    u.y
  )
}

export function tslHash31(p) {
  const { TSL } = requireTslRuntime()
  const q0 = TSL.fract(p.mul(TSL.vec3(0.1031, 0.1030, 0.0973)))
  const q = q0.add(TSL.dot(q0, TSL.vec3(q0.y, q0.x, q0.z).add(33.33)))
  return TSL.fract(q.x.add(q.y).mul(q.z))
}

export function tslNoise3(p) {
  const { TSL } = requireTslRuntime()
  const i = TSL.floor(p)
  const f = TSL.fract(p)
  const u = f.mul(f).mul(TSL.vec3(3, 3, 3).sub(f.mul(2)))
  const a = TSL.mix(
    TSL.mix(tslHash31(i), tslHash31(i.add(TSL.vec3(1, 0, 0))), u.x),
    TSL.mix(tslHash31(i.add(TSL.vec3(0, 1, 0))), tslHash31(i.add(TSL.vec3(1, 1, 0))), u.x),
    u.y
  )
  const b = TSL.mix(
    TSL.mix(tslHash31(i.add(TSL.vec3(0, 0, 1))), tslHash31(i.add(TSL.vec3(1, 0, 1))), u.x),
    TSL.mix(tslHash31(i.add(TSL.vec3(0, 1, 1))), tslHash31(i.add(TSL.vec3(1, 1, 1))), u.x),
    u.y
  )
  return TSL.mix(a, b, u.z)
}

export function tslBand(x, width, blur) {
  const { TSL } = requireTslRuntime()
  const aa = TSL.max(TSL.fwidth(x).mul(0.56), blur)
  return TSL.float(1).sub(TSL.smoothstep(width.sub(aa), width.add(aa), TSL.abs(x)))
}

export function tslSdBox2(p, b, r = 0) {
  const { TSL } = requireTslRuntime()
  const d = TSL.abs(p).sub(b).add(r)
  return TSL.length(TSL.max(d, TSL.vec2(0, 0))).add(TSL.min(TSL.max(d.x, d.y), 0)).sub(r)
}

export function tslSdSeg2(p, a, b) {
  const { TSL } = requireTslRuntime()
  const pa = p.sub(a)
  const ba = b.sub(a)
  const h = TSL.clamp(TSL.dot(pa, ba).div(TSL.max(TSL.dot(ba, ba), 1e-8)), 0, 1)
  return TSL.length(pa.sub(ba.mul(h)))
}

export function tslRotate2(p, angle) {
  const { TSL } = requireTslRuntime()
  const c = TSL.cos(angle)
  const s = TSL.sin(angle)
  return TSL.vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)))
}

export function tslLinearize(c, gamma = 2.18) {
  const { TSL } = requireTslRuntime()
  return TSL.pow(TSL.max(c, TSL.vec3(0, 0, 0)), TSL.vec3(gamma, gamma, gamma))
}

export function tslSafePow(x, e) {
  const { TSL } = requireTslRuntime()
  return TSL.pow(TSL.max(x, 0), e)
}

export function tslSrgbToLin(c) {
  const { TSL } = requireTslRuntime()
  const lo = c.div(12.92)
  const hi = TSL.pow(TSL.max(c.add(0.055), TSL.vec3(0, 0, 0)).div(1.055), TSL.vec3(2.4, 2.4, 2.4))
  return TSL.mix(lo, hi, TSL.step(TSL.vec3(0.04045, 0.04045, 0.04045), c))
}

export function tslMask(x, b, feather) {
  const { TSL } = requireTslRuntime()
  return TSL.float(1).sub(TSL.smoothstep(b.sub(feather), b.add(feather), x))
}

const NORMALIZED_FAMILY_META = new Map([
  [Uint8Array, { key: 'u8', Ctor: Uint8Array, one: 255, bpe: 1 }],
  [Int8Array, { key: 'i8', Ctor: Int8Array, one: 127, bpe: 1 }],
  [Uint16Array, { key: 'u16', Ctor: Uint16Array, one: 65535, bpe: 2 }],
  [Int16Array, { key: 'i16', Ctor: Int16Array, one: 32767, bpe: 2 }],
])

function isFloat16Attr(attr, srcArr) {
  return Boolean(
    attr?.isFloat16BufferAttribute ||
    attr?.constructor?.name === 'Float16BufferAttribute' ||
    (typeof Float16Array !== 'undefined' && srcArr instanceof Float16Array)
  )
}

function compactNormalizedTargetSize(bpe, itemSize) {
  // Hardware-valid 4-byte-aligned WebGPU normalized formats:
  // 8-bit:  snorm8x4 / unorm8x4 (4 bytes/vertex, itemSize 4)
  // 16-bit: snorm16x2 / unorm16x2 (4 bytes/vertex, itemSize 2) or snorm16x4 / unorm16x4 (8 bytes/vertex, itemSize 4)
  if (bpe === 1) return 4
  return itemSize === 2 ? 2 : 4
}

function readNormalizedComponent(srcArr, idx) {
  return srcArr[idx]
}

function packNormalizedGroup(TSLrt, geometry, entries, vertexCount, familyMeta) {
  const { Ctor, one } = familyMeta
  if (entries.length === 1) {
    const { name, attr, srcArr, isInterleaved, itemSize, targetSize } = entries[0]
    const count = attr.count
    const out = new Ctor(count * targetSize)
    const padAlpha = name === 'color' && itemSize === 3 && targetSize === 4 ? one : 0
    if (isInterleaved) {
      const srcStride = attr.data.stride
      const srcOff = attr.offset
      for (let i = 0; i < count; i++) {
        const baseIn = i * srcStride + srcOff
        const baseOut = i * targetSize
        for (let k = 0; k < itemSize; k++) out[baseOut + k] = readNormalizedComponent(srcArr, baseIn + k)
        if (padAlpha) out[baseOut + 3] = padAlpha
      }
    } else {
      for (let i = 0; i < count; i++) {
        const baseIn = i * itemSize
        const baseOut = i * targetSize
        for (let k = 0; k < itemSize; k++) out[baseOut + k] = readNormalizedComponent(srcArr, baseIn + k)
        if (padAlpha) out[baseOut + 3] = padAlpha
      }
    }
    const next = new TSLrt.WebGPU.BufferAttribute(out, targetSize, true)
    if (attr.usage !== undefined && typeof next.setUsage === 'function') next.setUsage(attr.usage)
    next.needsUpdate = true
    geometry.setAttribute(name, next)
    return
  }
  let stride = 0
  for (const entry of entries) {
    entry.offset = stride
    stride += entry.targetSize
  }
  const packed = new Ctor(vertexCount * stride)
  for (const entry of entries) {
    const { name, attr, srcArr, isInterleaved, itemSize, targetSize, offset } = entry
    const count = attr.count
    const padAlpha = name === 'color' && itemSize === 3 && targetSize === 4 ? one : 0
    if (isInterleaved) {
      const srcStride = attr.data.stride
      const srcOff = attr.offset
      for (let i = 0; i < count; i++) {
        const baseIn = i * srcStride + srcOff
        const baseOut = i * stride + offset
        for (let k = 0; k < itemSize; k++) packed[baseOut + k] = readNormalizedComponent(srcArr, baseIn + k)
        if (padAlpha) packed[baseOut + 3] = padAlpha
      }
    } else {
      for (let i = 0; i < count; i++) {
        const baseIn = i * itemSize
        const baseOut = i * stride + offset
        for (let k = 0; k < itemSize; k++) packed[baseOut + k] = readNormalizedComponent(srcArr, baseIn + k)
        if (padAlpha) packed[baseOut + 3] = padAlpha
      }
    }
  }
  const inter = new TSLrt.WebGPU.InterleavedBuffer(packed, stride)
  for (const { name, targetSize, offset } of entries) {
    geometry.setAttribute(name, new TSLrt.WebGPU.InterleavedBufferAttribute(inter, targetSize, offset, true))
  }
}

export function upgradeGeometryForWebGPU(geometry) {
  if (!geometry?.attributes) return geometry
  const TSLrt = getTslRuntime()
  if (!TSLrt?.WebGPU?.BufferAttribute) return geometry
  const attrs = geometry.attributes
  const uniqueBuffers = () => {
    const set = new Set()
    for (const n of Object.keys(attrs)) {
      const a = attrs[n]
      if (a) set.add(a.isInterleavedBufferAttribute ? a.data : a)
    }
    return set.size
  }
  const attrNames = Object.keys(attrs)
  const bufCount = uniqueBuffers()
  const sig = `${attrNames.join(',')}:${bufCount}`
  if (geometry.userData?._wgUpgradedSig === sig) return geometry

  const needsSlotConsolidation = bufCount > 5
  const isAttrInvalidInWebGPU = (attr) => {
    const isInterleaved = attr.isInterleavedBufferAttribute === true
    const srcArr = isInterleaved ? attr.data?.array : attr.array
    if (!srcArr) return false
    if (isFloat16Attr(attr, srcArr)) return attr.itemSize === 1 || attr.itemSize === 3
    const itemSize = attr.itemSize
    const is8Bit = srcArr instanceof Uint8Array || srcArr instanceof Int8Array
    const is16Bit = srcArr instanceof Uint16Array || srcArr instanceof Int16Array
    const is32BitOrFloat = srcArr instanceof Uint32Array || srcArr instanceof Int32Array || srcArr instanceof Float32Array
    if (is8Bit) {
      if (attr.normalized === true) return itemSize === 1 || itemSize === 2 || itemSize === 3
      return itemSize === 1 || itemSize === 3
    }
    if (is16Bit) {
      if (attr.normalized === true) return itemSize === 1 || itemSize === 3
      return itemSize === 1 || itemSize === 3
    }
    return is32BitOrFloat && attr.normalized === true
  }

  const taintedInterleaved = new Set()
  for (const name of attrNames) {
    const attr = attrs[name]
    if (!attr || !attr.isInterleavedBufferAttribute) continue
    if (isAttrInvalidInWebGPU(attr)) taintedInterleaved.add(attr.data)
  }

  // Group normalized 8-/16-bit attributes by typed-array family so they stay in
  // compact hardware formats (snorm8x4 / unorm8x4 / snorm16x4 / unorm16x4 /
  // snorm16x2 / unorm16x2) instead of inflating 2.5x-4x into Float32Array.
  const normGroups = new Map()
  const floatPromotions = []
  let vertexCount = 0

  for (const name of attrNames) {
    const attr = attrs[name]
    if (!attr) continue
    const isInterleaved = attr.isInterleavedBufferAttribute === true
    const srcArr = isInterleaved ? attr.data?.array : attr.array
    if (!srcArr) continue
    const itemSize = attr.itemSize
    const invalid = isAttrInvalidInWebGPU(attr)
    const tainted = isInterleaved && taintedInterleaved.has(attr.data)

    // Keep Float16BufferAttribute compact (never inflate to Float32).
    if (isFloat16Attr(attr, srcArr)) {
      if (!invalid) continue
      const targetSize = itemSize === 1 ? 2 : 4
      const count = attr.count
      const out = new Uint16Array(count * targetSize)
      for (let i = 0; i < count; i++) {
        const baseIn = isInterleaved ? i * attr.data.stride + attr.offset : i * itemSize
        const baseOut = i * targetSize
        for (let k = 0; k < itemSize; k++) out[baseOut + k] = srcArr[baseIn + k]
      }
      const next = new TSLrt.WebGPU.Float16BufferAttribute(out, targetSize)
      if (attr.usage !== undefined && typeof next.setUsage === 'function') next.setUsage(attr.usage)
      next.needsUpdate = true
      geometry.setAttribute(name, next)
      continue
    }

    const familyMeta = attr.normalized === true ? NORMALIZED_FAMILY_META.get(srcArr.constructor) : null
    if (familyMeta) {
      const targetSize = compactNormalizedTargetSize(familyMeta.bpe, itemSize)
      if (attr.isInstancedBufferAttribute) {
        if (!invalid) continue
        const count = attr.count
        const out = new familyMeta.Ctor(count * targetSize)
        const padAlpha = name === 'color' && itemSize === 3 && targetSize === 4 ? familyMeta.one : 0
        for (let i = 0; i < count; i++) {
          const baseIn = i * itemSize
          const baseOut = i * targetSize
          for (let k = 0; k < itemSize; k++) out[baseOut + k] = srcArr[baseIn + k]
          if (padAlpha) out[baseOut + 3] = padAlpha
        }
        const next = new TSLrt.WebGPU.InstancedBufferAttribute(out, targetSize, true, attr.meshPerAttribute ?? 1)
        if (attr.usage !== undefined && typeof next.setUsage === 'function') next.setUsage(attr.usage)
        next.needsUpdate = true
        geometry.setAttribute(name, next)
        continue
      }
      if (!invalid && !tainted && !needsSlotConsolidation) continue
      if (!vertexCount) vertexCount = attr.count
      let list = normGroups.get(familyMeta.Ctor)
      if (!list) {
        list = []
        normGroups.set(familyMeta.Ctor, list)
      }
      list.push({ name, attr, srcArr, isInterleaved, itemSize, targetSize, invalid, tainted })
      continue
    }

    // Only unnormalized 1-/3-component 8-/16-bit tags (e.g. alloy, surfaceClass, exposureSeed)
    // or invalid WebGPU normalized 32-bit ints promote to Float32 (4-byte WebGPU scalar minimum).
    if (!invalid && !tainted) continue
    if (attr.isInstancedBufferAttribute) {
      const count = attr.count
      const out = new Float32Array(count * itemSize)
      const norm = !!attr.normalized
      const inv = !norm ? 1
        : srcArr instanceof Uint32Array ? 1 / 4294967295
          : srcArr instanceof Int32Array ? 1 / 2147483647
            : 1
      const clampMin = (norm && srcArr instanceof Int32Array) ? -1 : -Infinity
      for (let i = 0; i < count * itemSize; i++) {
        const v = norm ? srcArr[i] * inv : srcArr[i]
        out[i] = v < clampMin ? clampMin : v
      }
      const next = new TSLrt.WebGPU.InstancedBufferAttribute(out, itemSize, false, attr.meshPerAttribute ?? 1)
      if (attr.usage !== undefined && typeof next.setUsage === 'function') next.setUsage(attr.usage)
      next.needsUpdate = true
      geometry.setAttribute(name, next)
    } else {
      if (!vertexCount) vertexCount = attr.count
      floatPromotions.push({ name, attr, srcArr, isInterleaved, itemSize })
    }
  }

  // Pack each normalized 8-/16-bit typed-array family into compact 4-byte hardware buffers.
  for (const [Ctor, list] of normGroups) {
    const familyMeta = NORMALIZED_FAMILY_META.get(Ctor)
    const uniqueGroupBufs = new Set(list.map(e => e.isInterleaved ? e.attr.data : e.attr)).size
    const anyNeeded = list.some(e => e.invalid || e.tainted) || (needsSlotConsolidation && uniqueGroupBufs > 1)
    if (!anyNeeded) continue
    const sameCount = vertexCount > 0 && list.every(e => e.attr.count === vertexCount)
    if (sameCount) {
      packNormalizedGroup(TSLrt, geometry, list, vertexCount, familyMeta)
    } else {
      for (const entry of list) {
        if (!entry.invalid && !entry.tainted) continue
        packNormalizedGroup(TSLrt, geometry, [entry], entry.attr.count, familyMeta)
      }
    }
  }

  const readIntoFloat = (entry, target, stride, offset) => {
    const { attr, srcArr, isInterleaved, itemSize } = entry
    const count = attr.count
    const norm = !!attr.normalized
    const inv = !norm ? 1
      : srcArr instanceof Uint8Array ? 1 / 255
        : srcArr instanceof Int8Array ? 1 / 127
          : srcArr instanceof Uint16Array ? 1 / 65535
            : srcArr instanceof Uint32Array ? 1 / 4294967295
              : srcArr instanceof Int32Array ? 1 / 2147483647
                : 1 / 32767
    const clampMin = (norm && (srcArr instanceof Int8Array || srcArr instanceof Int16Array || srcArr instanceof Int32Array)) ? -1 : -Infinity
    if (isInterleaved) {
      const srcStride = attr.data.stride
      const srcOff = attr.offset
      for (let i = 0; i < count; i++) {
        const baseIn = i * srcStride + srcOff
        const baseOut = i * stride + offset
        for (let k = 0; k < itemSize; k++) {
          const raw = srcArr[baseIn + k]
          const v = norm ? raw * inv : raw
          target[baseOut + k] = v < clampMin ? clampMin : v
        }
      }
    } else {
      for (let i = 0; i < count; i++) {
        const baseIn = i * itemSize
        const baseOut = i * stride + offset
        for (let k = 0; k < itemSize; k++) {
          const raw = srcArr[baseIn + k]
          const v = norm ? raw * inv : raw
          target[baseOut + k] = v < clampMin ? clampMin : v
        }
      }
    }
  }

  if (floatPromotions.length > 0 && vertexCount > 0 && floatPromotions.every(e => e.attr.count === vertexCount)) {
    let stride = 0
    for (const entry of floatPromotions) {
      entry.offset = stride
      stride += entry.itemSize
    }
    const packed = new Float32Array(vertexCount * stride)
    for (const entry of floatPromotions) readIntoFloat(entry, packed, stride, entry.offset)
    const inter = new TSLrt.WebGPU.InterleavedBuffer(packed, stride)
    for (const { name, itemSize, offset } of floatPromotions) {
      geometry.setAttribute(name, new TSLrt.WebGPU.InterleavedBufferAttribute(inter, itemSize, offset, false))
    }
  } else {
    for (const entry of floatPromotions) {
      const { name, attr, itemSize } = entry
      const out = new Float32Array(attr.count * itemSize)
      readIntoFloat(entry, out, itemSize, 0)
      const next = new TSLrt.WebGPU.BufferAttribute(out, itemSize, false)
      if (attr.usage !== undefined && typeof next.setUsage === 'function') next.setUsage(attr.usage)
      next.needsUpdate = true
      geometry.setAttribute(name, next)
    }
  }

  // If a mesh still exceeds WebGPU's 8-slot vertex buffer cap, consolidate standalone Float32
  // non-instanced attributes into one interleaved Float32 buffer (keeping compact 8/16-bit buffers intact).
  if (uniqueBuffers() > 7) {
    const f32Candidates = Object.keys(attrs)
      .map(name => ({ name, attr: attrs[name] }))
      .filter(({ name, attr }) => attr && !attr.isInstancedBufferAttribute && !attr.isInterleavedBufferAttribute && name !== 'skinIndex' && attr.array instanceof Float32Array && !attr.normalized && !attr.usage)
    if (f32Candidates.length > 1) {
      const cnt = f32Candidates[0].attr.count
      if (cnt > 0 && f32Candidates.every(e => e.attr.count === cnt)) {
        let stride = 0
        for (const e of f32Candidates) { e.offset = stride; stride += e.attr.itemSize }
        const packed = new Float32Array(cnt * stride)
        for (const { attr, offset } of f32Candidates) {
          const itemSize = attr.itemSize
          for (let i = 0; i < cnt; i++) {
            for (let k = 0; k < itemSize; k++) packed[i * stride + offset + k] = attr.array[i * itemSize + k]
          }
        }
        const inter = new TSLrt.WebGPU.InterleavedBuffer(packed, stride)
        for (const { name, attr, offset } of f32Candidates) {
          geometry.setAttribute(name, new TSLrt.WebGPU.InterleavedBufferAttribute(inter, attr.itemSize, offset, false))
        }
      }
    }
  }

  if (uniqueBuffers() > 7) {
    // Last-resort packing for non-dynamic instanced Float32 attributes sharing count.
    const instCandidates = Object.keys(attrs)
      .map(name => ({ name, attr: attrs[name] }))
      .filter(({ name, attr }) => attr && attr.isInstancedBufferAttribute && !attr.isInterleavedBufferAttribute && name !== 'instanceMatrix' && attr.array instanceof Float32Array && (attr.meshPerAttribute ?? 1) === 1 && !attr.usage)
    if (instCandidates.length > 1) {
      const instCount = instCandidates[0].attr.count
      if (instCount > 0 && instCandidates.every(e => e.attr.count === instCount)) {
        let stride = 0
        for (const e of instCandidates) { e.offset = stride; stride += e.attr.itemSize }
        const packed = new Float32Array(instCount * stride)
        for (const { attr, offset } of instCandidates) {
          const itemSize = attr.itemSize
          for (let i = 0; i < instCount; i++) {
            for (let k = 0; k < itemSize; k++) packed[i * stride + offset + k] = attr.array[i * itemSize + k]
          }
        }
        const inter = new TSLrt.WebGPU.InstancedInterleavedBuffer(packed, stride, 1)
        for (const { name, attr, offset } of instCandidates) {
          geometry.setAttribute(name, new TSLrt.WebGPU.InterleavedBufferAttribute(inter, attr.itemSize, offset, false))
        }
      }
    }
  }
  if (!geometry.userData) geometry.userData = {}
  geometry.userData._wgUpgraded = true
  const finalBufs = uniqueBuffers()
  geometry.userData._wgUpgradedSig = `${Object.keys(attrs).join(',')}:${finalBufs}`
  return geometry
}

export { tslLocalFn } from './tsl-local-fn.mjs'

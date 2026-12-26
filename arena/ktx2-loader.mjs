import * as T from 'three'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import {
  estimateFormatVramBytes,
  estimateTextureVramBytes,
  recordTextureVram
} from './texture-memory.mjs'

export { estimateTextureVramBytes }

export const KTX2_MAGIC = Uint8Array.of(
  0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A
)

export const KTX2_HEADER_BYTES = 80

const SUPERCOMPRESSION_NAMES = Object.freeze({
  0: 'NONE',
  1: 'BASIS_LZ',
  2: 'ZSTANDARD',
  3: 'ZLIB'
})

const DFD_COLOR_MODELS = Object.freeze({
  163: 'ETC1S',
  166: 'UASTC',
  167: 'UASTC_HDR'
})

const TRANSFER_FUNCTIONS = Object.freeze({
  0: 'unspecified',
  1: 'linear',
  2: 'srgb'
})

function toUint8View(input) {
  if (!input) return null
  if (input instanceof Uint8Array) return input
  if (input instanceof ArrayBuffer) return new Uint8Array(input)
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength)
  return null
}

/**
 * Parse a KTX2 80-byte container header (and optional DFD basic block) with zero copies.
 * Returns null if the buffer is too short or does not start with the KTX2 magic identifier.
 */
export function parseKtx2Header(input) {
  const bytes = toUint8View(input)
  if (!bytes || bytes.byteLength < KTX2_HEADER_BYTES) return null
  for (let i = 0; i < KTX2_MAGIC.length; i++) {
    if (bytes[i] !== KTX2_MAGIC[i]) return null
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const vkFormat = dv.getUint32(12, true)
  const typeSize = dv.getUint32(16, true)
  const pixelWidth = dv.getUint32(20, true)
  const pixelHeight = dv.getUint32(24, true)
  const pixelDepth = dv.getUint32(28, true)
  const layerCount = dv.getUint32(32, true)
  const faceCount = dv.getUint32(36, true)
  const levelCount = dv.getUint32(40, true)
  const supercompressionScheme = dv.getUint32(44, true)
  const dfdByteOffset = dv.getUint32(48, true)
  const dfdByteLength = dv.getUint32(52, true)
  const kvdByteOffset = dv.getUint32(56, true)
  const kvdByteLength = dv.getUint32(60, true)
  const sgdByteOffset = Number(dv.getBigUint64(64, true))
  const sgdByteLength = Number(dv.getBigUint64(72, true))

  let colorModel = null
  let transferFunction = 'unspecified'
  let dfdFlags = 0
  let hasAlpha = false
  if (dfdByteOffset >= KTX2_HEADER_BYTES && dfdByteOffset + 24 <= bytes.byteLength) {
    // DFD totalSize (u32), vendorId (u16), descriptorType (u16), version (u16),
    // descriptorBlockSize (u16), colorModel (u8), colorPrimaries (u8), transferFunction (u8), flags (u8)
    const modelCode = dv.getUint8(dfdByteOffset + 12)
    const transferCode = dv.getUint8(dfdByteOffset + 14)
    dfdFlags = dv.getUint8(dfdByteOffset + 15)
    colorModel = DFD_COLOR_MODELS[modelCode] || `unknown(${modelCode})`
    transferFunction = TRANSFER_FUNCTIONS[transferCode] || `unknown(${transferCode})`
    // In Basis UASTC DFD (colorModel 166), sample channelType byte at offset +27 stores 0=RGB, 3=RGBA, 15=A.
    if (dfdByteOffset + 28 <= bytes.byteLength) {
      const channelType = dv.getUint8(dfdByteOffset + 27) & 0x0F
      hasAlpha = modelCode === 166 && (channelType === 3 || channelType === 4 || channelType === 15)
    }
  }

  return {
    vkFormat,
    typeSize,
    pixelWidth,
    pixelHeight,
    pixelDepth,
    layerCount,
    faceCount,
    levelCount,
    supercompressionScheme,
    supercompressionName: SUPERCOMPRESSION_NAMES[supercompressionScheme] || `UNKNOWN(${supercompressionScheme})`,
    dfdByteOffset,
    dfdByteLength,
    kvdByteOffset,
    kvdByteLength,
    sgdByteOffset,
    sgdByteLength,
    colorModel,
    isUastc: colorModel === 'UASTC',
    isEtc1s: colorModel === 'ETC1S',
    transferFunction,
    dfdFlags,
    hasAlpha
  }
}

export function estimateTextureVramComparison(width, height, compressedFormat = T.RGBA_ASTC_4x4_Format, mipmaps = true) {
  const uncompressedBytes = estimateFormatVramBytes(width, height, T.RGBAFormat, { mipmaps })
  const compressedBytes = estimateFormatVramBytes(width, height, compressedFormat, { mipmaps })
  const savingsBytes = Math.max(0, uncompressedBytes - compressedBytes)
  const compressionFactor = compressedBytes > 0 ? +(uncompressedBytes / compressedBytes).toFixed(2) : 0
  return {
    width,
    height,
    compressedFormat,
    uncompressedBytes,
    compressedBytes,
    savingsBytes,
    savingsRatio: uncompressedBytes > 0 ? +(savingsBytes / uncompressedBytes).toFixed(4) : 0,
    savingsPct: uncompressedBytes > 0 ? +((savingsBytes / uncompressedBytes) * 100).toFixed(1) : 0,
    compressionFactor
  }
}

function isLinuxDesktopMesaEmulation() {
  const nav = globalThis.navigator
  if (!nav?.platform || !nav?.userAgent) return false
  return nav.platform.includes('Linux') && !nav.userAgent.includes('Android')
}

function checkWebGpuFeature(renderer, feature) {
  if (typeof renderer?.hasFeature === 'function') {
    try { return !!renderer.hasFeature(feature) } catch { return false }
  }
  const features = renderer?.backend?.device?.features
  if (features && typeof features.has === 'function') {
    try { return !!features.has(feature) } catch { return false }
  }
  return false
}

function checkWebGlExtension(renderer, ext) {
  if (typeof renderer?.extensions?.has === 'function') {
    try { return !!renderer.extensions.has(ext) } catch { return false }
  }
  return false
}

/**
 * Detect hardware-compressed texture capability across both Three.js WebGPU and WebGL2 renderers.
 * Safe to invoke in Node or with null/mock renderers.
 */
export function detectCompressedTextureSupport(renderer) {
  const empty = {
    backend: 'none',
    supported: false,
    astc: false,
    bc: false,
    etc2: false,
    etc1: false,
    s3tc: false,
    pvrtc: false,
    preferredFormat: 'none'
  }
  if (!renderer || typeof renderer !== 'object') return empty

  const isWebGpu = renderer.isWebGPURenderer === true || renderer.backend?.isWebGPUBackend === true
  let astc = false
  let bc = false
  let etc2 = false
  let etc1 = false
  let s3tc = false
  let pvrtc = false
  let backend = 'none'

  if (isWebGpu) {
    backend = 'webgpu'
    astc = checkWebGpuFeature(renderer, 'texture-compression-astc')
    bc = checkWebGpuFeature(renderer, 'texture-compression-bc')
    etc2 = checkWebGpuFeature(renderer, 'texture-compression-etc2')
    etc1 = checkWebGpuFeature(renderer, 'texture-compression-etc1')
    s3tc = checkWebGpuFeature(renderer, 'texture-compression-s3tc')
    pvrtc = checkWebGpuFeature(renderer, 'texture-compression-pvrtc')
  } else if (typeof renderer.extensions?.has === 'function') {
    backend = 'webgl2'
    astc = checkWebGlExtension(renderer, 'WEBGL_compressed_texture_astc')
    bc = checkWebGlExtension(renderer, 'EXT_texture_compression_bptc')
    etc2 = checkWebGlExtension(renderer, 'WEBGL_compressed_texture_etc')
    etc1 = checkWebGlExtension(renderer, 'WEBGL_compressed_texture_etc1')
    s3tc = checkWebGlExtension(renderer, 'WEBGL_compressed_texture_s3tc')
    pvrtc = checkWebGlExtension(renderer, 'WEBGL_compressed_texture_pvrtc') ||
      checkWebGlExtension(renderer, 'WEBKIT_WEBGL_compressed_texture_pvrtc')

    // Match Three.js KTX2Loader guard against Linux Mesa software-emulated ASTC/ETC.
    if (isLinuxDesktopMesaEmulation() && astc && etc2 && bc && s3tc) {
      astc = false
      etc1 = false
      etc2 = false
    }
  } else {
    return empty
  }

  const preferredFormat = astc ? 'astc-4x4'
    : bc ? 'bc7'
      : etc2 ? 'etc2'
        : s3tc ? 'bc1'
          : etc1 ? 'etc1'
            : pvrtc ? 'pvrtc'
              : 'none'
  const supported = preferredFormat !== 'none'
  return { backend, supported, astc, bc, etc2, etc1, s3tc, pvrtc, preferredFormat }
}

let dynamicFunctionAllowed = null

function canUseDynamicFunction() {
  if (dynamicFunctionAllowed !== null) return dynamicFunctionAllowed
  try {
    // Emscripten's basis_transcoder.js embind craftInvokerFunction uses Function(...).
    // Probe once (<0.05ms) so strict CSP pages without 'unsafe-eval' skip KTX2 immediately
    // instead of letting KTX2Loader's Blob Worker throw an unhandled EvalError and hang.
    // eslint-disable-next-line no-new-func
    new Function('')
    dynamicFunctionAllowed = true
  } catch {
    dynamicFunctionAllowed = false
  }
  return dynamicFunctionAllowed
}

function canRunKtx2Transcoder() {
  return typeof globalThis.WebAssembly === 'object' &&
    typeof globalThis.Worker === 'function' &&
    typeof globalThis.URL?.createObjectURL === 'function' &&
    canUseDynamicFunction()
}

function canUseKtx2WorkerProxy(workerUrl, WorkerCtor = globalThis.Worker) {
  return typeof workerUrl === 'string' &&
    workerUrl.length > 0 &&
    typeof WorkerCtor === 'function' &&
    typeof globalThis.WebAssembly === 'object'
}

function createDetectSupportAdapter(renderer, support) {
  if (renderer?.isWebGPURenderer === true || support.backend !== 'webgpu') return renderer
  const featureMap = {
    'texture-compression-astc': support.astc,
    'texture-compression-bc': support.bc,
    'texture-compression-etc2': support.etc2,
    'texture-compression-etc1': support.etc1,
    'texture-compression-s3tc': support.s3tc,
    'texture-compression-pvrtc': support.pvrtc
  }
  return {
    isWebGPURenderer: true,
    hasFeature: name => !!featureMap[name]
  }
}

function abortError(signal) {
  if (signal?.reason) return signal.reason
  const err = new Error('KTX2 texture load aborted')
  err.name = 'AbortError'
  return err
}

function parseKtx2Async(ktx2Loader, arrayBuffer, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null
    const finish = (ok, val) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      if (ok) resolve(val)
      else reject(val)
    }
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        finish(false, Object.assign(new Error(`KTX2 transcode timed out after ${timeoutMs}ms`), {
          code: 'KTX2_TRANSCODE_TIMEOUT'
        }))
      }, timeoutMs)
      timer?.unref?.()
    }
    try {
      ktx2Loader.parse(arrayBuffer, tex => finish(true, tex), err => finish(false, err))
    } catch (err) {
      finish(false, err)
    }
  })
}

export function createKtx2Manager({
  renderer = null,
  transcoderPath = '/sortie/',
  workerUrl = null,
  workerLimit = 2,
  transcodeTimeoutMs = 4500,
  idleTerminateMs = 8000,
  loaderFactory = () => new KTX2Loader(),
  WorkerCtor = globalThis.Worker,
  fetchImpl = globalThis.fetch,
  runtimeCheck = canRunKtx2Transcoder
} = {}) {
  const support = detectCompressedTextureSupport(renderer)
  let loader = null
  let proxyWorker = null
  let proxyNextReqId = 1
  let proxyIdleTimer = null
  const proxyPending = new Map()
  let disposed = false
  let transcoderBroken = false

  function useDirect() {
    return Boolean(runtimeCheck())
  }

  function useProxy() {
    return !useDirect() && canUseKtx2WorkerProxy(workerUrl, WorkerCtor)
  }

  function clearProxyIdleTimer() {
    if (proxyIdleTimer !== null) {
      clearTimeout(proxyIdleTimer)
      proxyIdleTimer = null
    }
  }

  function terminateProxyWorker() {
    clearProxyIdleTimer()
    if (!proxyWorker) return
    const w = proxyWorker
    proxyWorker = null
    try {
      w.onmessage = null
      w.onerror = null
      w.postMessage?.({ type: 'dispose' })
    } catch {}
    try { w.terminate?.() } catch {}
  }

  function rejectAllProxyPending(err) {
    if (!proxyPending.size) return
    for (const entry of proxyPending.values()) {
      if (entry.timer !== null) clearTimeout(entry.timer)
      entry.reject(err)
    }
    proxyPending.clear()
  }

  function scheduleProxyIdleTerminate() {
    clearProxyIdleTimer()
    if (!proxyWorker || proxyPending.size > 0 || !(Number.isFinite(idleTerminateMs) && idleTerminateMs > 0)) return
    proxyIdleTimer = setTimeout(() => {
      proxyIdleTimer = null
      if (proxyPending.size === 0) terminateProxyWorker()
    }, idleTerminateMs)
    proxyIdleTimer?.unref?.()
  }

  function ensureLoader() {
    if (disposed || transcoderBroken || !support.supported || !transcoderPath || !useDirect()) return null
    if (!loader) {
      loader = loaderFactory()
      loader.setTranscoderPath?.(transcoderPath)
      loader.setWorkerLimit?.(workerLimit)
      loader.detectSupport?.(createDetectSupportAdapter(renderer, support))
    }
    return loader
  }

  function ensureProxyWorker() {
    if (disposed || transcoderBroken || !support.supported || !transcoderPath || !useProxy()) return null
    if (!proxyWorker) {
      proxyWorker = new WorkerCtor(workerUrl, { type: 'module', name: 'arena-ktx2-worker' })
      proxyWorker.onmessage = ev => {
        const data = ev?.data
        if (!data || typeof data !== 'object') return
        const entry = proxyPending.get(data.reqId)
        if (!entry) return
        proxyPending.delete(data.reqId)
        if (entry.timer !== null) clearTimeout(entry.timer)
        if (proxyPending.size === 0) scheduleProxyIdleTerminate()
        if (data.ok && Array.isArray(data.mipmaps) && data.mipmaps.length > 0 && data.width > 0 && data.height > 0) {
          const tex = new T.CompressedTexture(data.mipmaps, data.width, data.height, data.format, data.type)
          tex.generateMipmaps = false
          tex.minFilter = data.mipmaps.length > 1 ? T.LinearMipmapLinearFilter : T.LinearFilter
          tex.magFilter = T.LinearFilter
          if (data.premultiplyAlpha) tex.premultiplyAlpha = true
          tex.needsUpdate = true
          entry.resolve(tex)
        } else {
          const err = new Error(data.error || 'KTX2 worker parse failed')
          if (data.isEvalError) err.code = 'KTX2_EVAL_ERROR'
          entry.reject(err)
        }
      }
      proxyWorker.onerror = ev => {
        const err = new Error(ev?.message || 'KTX2 worker failed')
        tripBreaker(err)
      }
    }
    return proxyWorker
  }

  function parseViaProxyWorker(arrayBuffer, timeoutMs = 4500) {
    clearProxyIdleTimer()
    const w = ensureProxyWorker()
    if (!w) return Promise.reject(new Error('KTX2 proxy worker unavailable'))
    return new Promise((resolve, reject) => {
      const reqId = proxyNextReqId++
      const entry = { resolve, reject, timer: null }
      if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          if (!proxyPending.delete(reqId)) return
          if (proxyPending.size === 0) scheduleProxyIdleTerminate()
          reject(Object.assign(new Error(`KTX2 transcode timed out after ${timeoutMs}ms`), {
            code: 'KTX2_TRANSCODE_TIMEOUT'
          }))
        }, timeoutMs)
        entry.timer?.unref?.()
      }
      proxyPending.set(reqId, entry)
      try {
        w.postMessage({
          type: 'parse',
          reqId,
          buffer: arrayBuffer,
          transcoderPath,
          support
        }, [arrayBuffer])
      } catch (err) {
        proxyPending.delete(reqId)
        if (entry.timer !== null) clearTimeout(entry.timer)
        if (proxyPending.size === 0) scheduleProxyIdleTerminate()
        reject(err)
      }
    })
  }

  function tripBreaker(err = new Error('KTX2 transcoder disabled')) {
    transcoderBroken = true
    try { loader?.dispose?.() } catch {}
    loader = null
    rejectAllProxyPending(err)
    terminateProxyWorker()
  }

  async function parseKtx2Buffer(buffer, options = {}) {
    if (disposed || transcoderBroken || !buffer) return null
    const signal = options.signal
    if (signal?.aborted) throw abortError(signal)
    const directMode = useDirect()
    const activeLoader = directMode ? ensureLoader() : null
    const proxyMode = !directMode && useProxy()
    if (!activeLoader && !proxyMode) return null

    const rawBuf = buffer instanceof ArrayBuffer
      ? buffer
      : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    const header = parseKtx2Header(rawBuf)
    if (!header || !header.pixelWidth || !header.pixelHeight) return null

    let tex
    try {
      const effectiveTimeout = Number.isFinite(options.transcodeTimeoutMs) ? options.transcodeTimeoutMs : transcodeTimeoutMs
      tex = activeLoader
        ? await parseKtx2Async(activeLoader, rawBuf, effectiveTimeout)
        : await parseViaProxyWorker(rawBuf, effectiveTimeout)
    } catch (err) {
      const isTimeout = err?.code === 'KTX2_TRANSCODE_TIMEOUT'
      if (
        (isTimeout && !options.noBreakerOnTimeout) ||
        err?.code === 'KTX2_EVAL_ERROR' ||
        err instanceof EvalError ||
        /unsafe-eval|EvalError/i.test(String(err?.message || ''))
      ) {
        tripBreaker(err)
      }
      throw err
    }
    if (!tex) return null
    if (signal?.aborted) {
      tex.dispose?.()
      throw abortError(signal)
    }

    tex.flipY = options.flipY ?? false
    tex.colorSpace = options.colorSpace ?? T.SRGBColorSpace
    if (Number.isFinite(options.anisotropy)) tex.anisotropy = options.anisotropy
    if (options.wrapS != null) tex.wrapS = options.wrapS
    if (options.wrapT != null) tex.wrapT = options.wrapT
    const mipCount = Array.isArray(tex.mipmaps) ? tex.mipmaps.length : header.levelCount
    tex.minFilter = mipCount > 1 ? T.LinearMipmapLinearFilter : T.LinearFilter
    tex.magFilter = T.LinearFilter
    tex.generateMipmaps = false
    if (options.name) tex.name = options.name
    tex.needsUpdate = true

    if (options.recordVram !== false) {
      recordTextureVram(tex, {
        label: options.name || 'ktx2-buffer',
        compressed: !!tex.isCompressedTexture
      })
    }
    if (support.backend === 'webgl2' && Array.isArray(tex.mipmaps) && tex.mipmaps.length > 0) {
      const prevOnUpdate = tex.onUpdate
      tex.onUpdate = updated => {
        tex.onUpdate = null
        prevOnUpdate?.(updated)
        const mips = tex.mipmaps
        if (Array.isArray(mips)) {
          for (let i = 0; i < mips.length; i++) {
            if (mips[i]) mips[i].data = null
          }
        }
      }
    }
    return tex
  }

  async function loadKtx2Texture(url, options = {}) {
    if (disposed || transcoderBroken || !url || typeof fetchImpl !== 'function') return null
    const signal = options.signal
    if (signal?.aborted) throw abortError(signal)
    const directMode = useDirect()
    const activeLoader = directMode ? ensureLoader() : null
    const proxyMode = !directMode && useProxy()
    if (!activeLoader && !proxyMode) return null

    const res = await fetchImpl(url, { mode: 'same-origin', ...(signal ? { signal } : {}) })
    if (!res?.ok) return null
    const buffer = await res.arrayBuffer()
    return parseKtx2Buffer(buffer, { ...options, name: options.name || url })
  }

  function dispose() {
    if (disposed) return
    disposed = true
    loader?.dispose?.()
    loader = null
    rejectAllProxyPending(new Error('KTX2 manager disposed'))
    terminateProxyWorker()
  }

  return {
    support,
    get isSupported() {
      return !disposed && !transcoderBroken && support.supported && !!transcoderPath && (useDirect() || useProxy())
    },
    parseKtx2Buffer,
    loadKtx2Texture,
    dispose
  }
}

let sharedManager = null
let sharedRenderer = null
let sharedPath = null
let sharedWorkerUrl = null

export function getSharedKtx2Manager(renderer, transcoderPath = '/sortie/', workerUrl = null) {
  if (!renderer || !transcoderPath) return null
  if (sharedManager && sharedRenderer === renderer && sharedPath === transcoderPath && sharedWorkerUrl === workerUrl) {
    return sharedManager
  }
  sharedManager?.dispose?.()
  sharedRenderer = renderer
  sharedPath = transcoderPath
  sharedWorkerUrl = workerUrl
  sharedManager = createKtx2Manager({ renderer, transcoderPath, workerUrl })
  return sharedManager
}

export function disposeSharedKtx2Manager() {
  sharedManager?.dispose?.()
  sharedManager = null
  sharedRenderer = null
  sharedPath = null
  sharedWorkerUrl = null
}

/**
 * Load a hardware-compressed KTX2 texture when supported, transparently falling
 * back to the caller's WebP loader on unsupported runtimes or any non-abort error.
 */
export async function loadTextureWithKtx2Fallback({
  ktx2Url,
  webpUrl,
  ktx2Manager = null,
  renderer = null,
  transcoderPath = '/sortie/',
  workerUrl = null,
  options = {},
  loadWebp
} = {}) {
  const signal = options?.signal
  if (ktx2Url) {
    const manager = ktx2Manager ?? (renderer ? getSharedKtx2Manager(renderer, transcoderPath, workerUrl) : null)
    if (manager?.isSupported) {
      try {
        const tex = await manager.loadKtx2Texture(ktx2Url, options)
        if (tex) return tex
      } catch (err) {
        if (signal?.aborted) throw err
        // Fall through to WebP on any decode/transcode/CSP/timeout/network error.
      }
    }
  }
  if (typeof loadWebp !== 'function') return null
  return loadWebp(webpUrl)
}

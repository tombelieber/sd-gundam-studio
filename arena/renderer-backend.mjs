import * as T from 'three'
import { createRenderer, resolveRendererOptions } from './webgl-context.mjs'

// Single shared state across ESM chunk / test-bundle boundaries.
const STATE_KEY = Symbol.for('sdg.arena.tslState')
const state = globalThis[STATE_KEY] || (globalThis[STATE_KEY] = {
  activeWebGPU: false,
  cachedRuntime: null,
  pendingRuntime: null
})

function parseSearch(search) {
  if (typeof search === 'string') return search
  if (globalThis.location?.search) return globalThis.location.search
  return ''
}

/**
 * Resolves the desired rendering engine from URL query params or explicit override.
 * Supports `?engine=webgpu`, `?engine=webgl2`, or default `'auto'`.
 */
export function detectEnginePreference(search) {
  const raw = parseSearch(search)
  if (!raw) return 'auto'
  const qIndex = raw.indexOf('?')
  const query = qIndex >= 0 ? raw.slice(qIndex + 1) : raw
  let engine = ''
  try {
    engine = (new URLSearchParams(query).get('engine') || '').trim().toLowerCase()
  } catch {
    return 'auto'
  }
  if (engine === 'webgpu') return 'webgpu'
  if (engine === 'webgl2' || engine === 'webgl') return 'webgl2'
  return 'auto'
}

export function isWebGPURenderer(renderer) {
  return Boolean(
    renderer && (
      renderer.isWebGPURenderer === true ||
      renderer.backend?.isWebGPUBackend === true ||
      renderer.userData?.backend === 'webgpu'
    )
  )
}

export function isActiveWebGPU() {
  return state.activeWebGPU
}

export function getTslRuntime() {
  return state.cachedRuntime
}

export function requireTslRuntime() {
  if (!state.cachedRuntime) {
    throw new Error('TSL runtime is not initialized. Call ensureTslRuntime() or createArenaRenderer() first.')
  }
  return state.cachedRuntime
}

function syncGlobalRuntime() {
  globalThis.__ARENA_WEBGPU_RUNTIME__ = state.activeWebGPU && state.cachedRuntime
    ? state.cachedRuntime
    : null
}

/**
 * Injects or replaces the cached TSL/WebGPU runtime (primarily for Node unit tests
 * and Worker bootstraps). Returns a restore function to revert cleanly.
 */
function patchWgslBuilderDiagnosticsCompat(WebGPU) {
  let proto = WebGPU?.WGSLNodeBuilder?.prototype
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'registerDeclaration')) {
    proto = Object.getPrototypeOf(proto)
  }
  if (proto && typeof proto.registerDeclaration === 'function' && !proto.__sdgDiagSafe) {
    const orig = proto.registerDeclaration
    proto.registerDeclaration = function registerDeclarationDiagSafe(node) {
      if (this.renderer) {
        if (!this.renderer.debug || typeof this.renderer.debug !== 'object') {
          this.renderer.debug = { checkShaderErrors: false, diagnostics: { keywords: false } }
        } else if (!this.renderer.debug.diagnostics || typeof this.renderer.debug.diagnostics !== 'object') {
          this.renderer.debug.diagnostics = { keywords: false }
        }
      }
      return orig.call(this, node)
    }
    Object.defineProperty(proto, '__sdgDiagSafe', { value: true })
  }
  let texProto = WebGPU?.WGSLNodeBuilder?.prototype
  while (texProto && !Object.prototype.hasOwnProperty.call(texProto, 'generateTextureSize')) {
    texProto = Object.getPrototypeOf(texProto)
  }
  if (texProto && typeof texProto.generateTextureSize === 'function' && !texProto.__sdgTexSizeSafe) {
    const origTexSize = texProto.generateTextureSize
    texProto.generateTextureSize = function generateTextureSizeSafe(texture, textureProperty, levelSnippet) {
      if (!texture) {
        return `textureDimensions( ${textureProperty}, ${levelSnippet} )`
      }
      return origTexSize.call(this, texture, textureProperty, levelSnippet)
    }
    Object.defineProperty(texProto, '__sdgTexSizeSafe', { value: true })
  }
}

export function setTslRuntime(runtime, active = true) {
  if (runtime?.WebGPU) patchWgslBuilderDiagnosticsCompat(runtime.WebGPU)
  const prevRuntime = state.cachedRuntime
  const prevActive = state.activeWebGPU
  state.cachedRuntime = runtime || null
  state.activeWebGPU = Boolean(active && runtime)
  syncGlobalRuntime()
  return () => {
    state.cachedRuntime = prevRuntime
    state.activeWebGPU = prevActive
    syncGlobalRuntime()
  }
}

export function clearTslRuntime() {
  state.cachedRuntime = null
  state.pendingRuntime = null
  state.activeWebGPU = false
  syncGlobalRuntime()
}

/**
 * Lazily imports `three/webgpu`, `three/tsl`, and `BloomNode` only when WebGPU is
 * requested/available so cold-start WebGL2 sessions pay zero TSL parse cost.
 */
function patchReferenceNodeTextureInit(WebGPU, TSL) {
  try {
    const sample = TSL?.materialReference?.('map', 'texture')
    let proto = sample ? Object.getPrototypeOf(sample) : null
    while (proto && !Object.prototype.hasOwnProperty.call(proto, 'setNodeType')) {
      proto = Object.getPrototypeOf(proto)
    }
    if (!proto || proto.__sdgSafeTexturePatched) return
    const origSetNodeType = proto.setNodeType
    const origUpdateValue = proto.updateValue
    let fallbackTex = null
    const getFallbackTex = () => {
      if (!fallbackTex) {
        const TexCtor = WebGPU?.DataTexture || T.DataTexture
        fallbackTex = new TexCtor(new Uint8Array([255, 255, 255, 255]), 1, 1)
        fallbackTex.needsUpdate = true
      }
      return fallbackTex
    }
    proto.setNodeType = function setNodeTypeSafe(uniformType) {
      if (uniformType === 'texture' && this.count === null && !Array.isArray(this.getValueFromReference())) {
        const initial = this.getValueFromReference()
        const valid = initial && initial.isTexture === true ? initial : getFallbackTex()
        const node = TSL.texture(valid)
        if (this.group !== null) node.setGroup(this.group)
        if (this.name !== null) node.setName(this.name)
        this.node = node
        return
      }
      return origSetNodeType.call(this, uniformType)
    }
    if (typeof origUpdateValue === 'function') {
      proto.updateValue = function updateValueSafe() {
        if (this.uniformType === 'texture' && this.count === null) {
          if (this.node === null) this.setNodeType(this.uniformType)
          const val = this.getValueFromReference()
          this.node.value = val && val.isTexture === true ? val : getFallbackTex()
          return
        }
        return origUpdateValue.call(this)
      }
    }
    Object.defineProperty(proto, '__sdgSafeTexturePatched', { value: true })
  } catch {}
}

/**
 * Safari / iOS WebKit / CriOS / Firefox lack `self.scheduler.yield()`.
 * Three.js r185 `yieldToMain()` falls back to `requestAnimationFrame(resolve)` and calls
 * it 10 times per renderObject (`NodeBuilder.buildAsync` 9 stage yields + `compileAsync` 1),
 * turning a ~1.9s Hangar WebGPU shader warmup into a ~40.0s idle VSync sleep on Safari/iOS.
 *
 * Installs a zero-dependency frame-budgeted `MessageChannel` `scheduler.yield()` polyfill
 * when missing: sub-4ms steps yield via `MessageChannel` (~0.03ms macrotask, unref-safe in Node),
 * and once >= 4.0ms of work accumulates on a browser UI thread, yields once via `setTimeout(0)`
 * so Hangar animations stay 60-120Hz smooth while compiling 20x faster.
 */
export function ensureFastSchedulerYield(scope = globalThis, { sliceBudgetMs = 4.0 } = {}) {
  if (!scope || (typeof scope !== 'object' && typeof scope !== 'function')) return false
  if (scope.scheduler && typeof scope.scheduler.yield === 'function') return false

  const nowFn = typeof scope.performance?.now === 'function'
    ? () => scope.performance.now()
    : () => Date.now()
  const isBrowserMainThread = typeof scope.document !== 'undefined' && typeof scope.setTimeout === 'function'
  const budget = Number.isFinite(sliceBudgetMs) && sliceBudgetMs > 0 ? sliceBudgetMs : 4.0
  let ch = null
  const queue = []
  let lastPaintYield = nowFn()

  const postFastMacrotask = typeof scope.MessageChannel === 'function'
    ? resolve => {
        if (!ch) {
          ch = new scope.MessageChannel()
          ch.port2.unref?.()
          ch.port1.onmessage = () => {
            const fn = queue.shift()
            if (!queue.length) ch.port1.unref?.()
            if (fn) fn()
          }
        }
        ch.port1.ref?.()
        queue.push(resolve)
        ch.port2.postMessage(0)
      }
    : resolve => {
        if (typeof scope.setTimeout === 'function') {
          const id = scope.setTimeout(resolve, 0)
          id?.unref?.()
        } else {
          Promise.resolve().then(resolve)
        }
      }

  const yieldFn = () => {
    const t = nowFn()
    if (isBrowserMainThread && t - lastPaintYield >= budget) {
      return new Promise(resolve => {
        const id = scope.setTimeout(() => {
          lastPaintYield = nowFn()
          resolve()
        }, 0)
        id?.unref?.()
      })
    }
    return new Promise(postFastMacrotask)
  }

  const nextScheduler = scope.scheduler && typeof scope.scheduler === 'object'
    ? Object.assign(scope.scheduler, { yield: yieldFn })
    : { yield: yieldFn }
  Object.defineProperty(nextScheduler, '__sdgFastYieldPolyfill', { value: true, configurable: true })
  try {
    Object.defineProperty(scope, 'scheduler', {
      value: nextScheduler,
      configurable: true,
      writable: true,
    })
  } catch {
    try { scope.scheduler = nextScheduler } catch { return false }
  }
  return Boolean(scope.scheduler?.yield === yieldFn)
}

ensureFastSchedulerYield(globalThis)

export async function ensureTslRuntime() {
  ensureFastSchedulerYield(globalThis)
  if (state.cachedRuntime) return state.cachedRuntime
  if (!state.pendingRuntime) {
    state.pendingRuntime = Promise.all([
      import('three/webgpu'),
      import('three/tsl'),
      import('three/addons/tsl/display/BloomNode.js')
    ]).then(([WebGPU, TSL, bloomMod]) => {
      patchReferenceNodeTextureInit(WebGPU, TSL)
      patchWgslBuilderDiagnosticsCompat(WebGPU)
      state.cachedRuntime = {
        WebGPU,
        TSL,
        bloom: bloomMod.bloom,
        BloomNode: bloomMod.default
      }
      return state.cachedRuntime
    }).catch(err => {
      state.pendingRuntime = null
      throw err
    })
  }
  return state.pendingRuntime
}

function withTimeout(promise, timeoutMs, label = 'timeout') {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise
  let timer = null
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), timeoutMs)
      timer?.unref?.()
    })
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer)
  })
}

function sanitizeFallbackError(raw, maxLen = 120) {
  const cap = Math.max(1, Math.min(120, Math.round(Number(maxLen) || 120)))
  const text = typeof raw === 'string' ? raw : (raw?.message || String(raw || ''))
  return text
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/(?:\/[A-Za-z0-9._-]+){2,}/g, '')
    .replace(/[^\x20-\x7E]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap)
}

const WEBGPU_KNOWN_FEATURES = Object.freeze([
  'core-features-and-limits',
  'depth-clip-control',
  'depth32float-stencil8',
  'texture-compression-bc',
  'texture-compression-bc-sliced-3d',
  'texture-compression-etc2',
  'texture-compression-astc',
  'texture-compression-astc-sliced-3d',
  'timestamp-query',
  'indirect-first-instance',
  'shader-f16',
  'rg11b10ufloat-renderable',
  'bgra8unorm-storage',
  'float32-filterable',
  'float32-blendable',
  'clip-distances',
  'dual-source-blending',
  'subgroups',
  'texture-formats-tier1',
  'texture-formats-tier2'
])

function classifyWebGpuFallbackError(err, hasRenderer) {
  const msg = String(err?.message || err || '')
  if (/TSL runtime load timeout/i.test(msg)) return 'tsl_timeout'
  if (/device init timeout/i.test(msg)) return 'device_timeout'
  if (/renderer init timeout/i.test(msg)) return 'init_timeout'
  if (/non-WebGPU backend/i.test(msg)) return 'non_webgpu_backend'
  if (!hasRenderer && /device/i.test(msg)) return 'device_error'
  if (!hasRenderer) return 'tsl_import_error'
  return 'init_error'
}

async function requestSingleWebGpuDevice(adapter, timeoutMs) {
  if (!adapter || typeof adapter.requestDevice !== 'function') return null
  const requiredFeatures = []
  if (adapter.features && typeof adapter.features.has === 'function') {
    for (let i = 0; i < WEBGPU_KNOWN_FEATURES.length; i++) {
      const name = WEBGPU_KNOWN_FEATURES[i]
      if (adapter.features.has(name)) requiredFeatures.push(name)
    }
  }
  const descriptor = requiredFeatures.length ? { requiredFeatures } : undefined
  return withTimeout(adapter.requestDevice(descriptor), timeoutMs, 'WebGPU device init timeout')
}

async function probeWebGPUAdapter(powerPreference, timeoutMs = 2000) {
  const gpu = globalThis.navigator?.gpu
  if (!gpu || typeof gpu.requestAdapter !== 'function') {
    return { adapter: null, reason: 'no_webgpu_api', error: '' }
  }
  const resolvedPower = powerPreference === 'default'
    ? undefined
    : (powerPreference === 'low-power' ? 'low-power' : 'high-performance')
  try {
    const adapter = await withTimeout(
      gpu.requestAdapter(resolvedPower ? { powerPreference: resolvedPower } : undefined),
      timeoutMs,
      'WebGPU adapter probe timeout'
    )
    if (!adapter) return { adapter: null, reason: 'adapter_null', error: '' }
    return { adapter, reason: '', error: '' }
  } catch (err) {
    const msg = sanitizeFallbackError(err)
    const isTimeout = /timeout/i.test(msg)
    return {
      adapter: null,
      reason: isTimeout ? 'adapter_timeout' : 'adapter_error',
      error: msg
    }
  }
}

function configureCommonRenderer(renderer, { isProd = true, toneMapping, isWebGPU = false }) {
  if (isProd !== false && renderer.debug && 'checkShaderErrors' in renderer.debug) {
    renderer.debug.checkShaderErrors = false
  }
  if (toneMapping !== undefined) renderer.toneMapping = toneMapping
  if ('toneMappingExposure' in renderer) renderer.toneMappingExposure = 1
  if (renderer.shadowMap) {
    renderer.shadowMap.autoUpdate = false
    if (isWebGPU) {
      if (renderer.shadowMap.type === undefined || renderer.shadowMap.type === T.PCFSoftShadowMap) {
        renderer.shadowMap.type = T.PCFShadowMap
      }
    } else if (T.PCFSoftShadowMap !== undefined && renderer.shadowMap.type === undefined) {
      renderer.shadowMap.type = T.PCFSoftShadowMap
    }
  }
  if (!renderer.userData || typeof renderer.userData !== 'object') renderer.userData = {}
}

/**
 * Creates either a native `WebGPURenderer` (with lazy TSL runtime initialization)
 * or falls back seamlessly to the battle-tested `WebGL2` renderer via `createRenderer`.
 *
 * Returns `{ renderer, backend, isWebGPU, degraded, desynchronized, tsl, webgpu, bloom, dispose }`.
 */
export async function createArenaRenderer(canvas, opts = {}) {
  const preference = opts.preference || detectEnginePreference(opts.search)
  const coarseMobile = Boolean(opts.coarseMobile)
  const lowGpu = Boolean(opts.lowGpu)
  const isProd = opts.isProd !== false
  const baseOpts = resolveRendererOptions({
    coarseMobile,
    lowGpu,
    userAgent: opts.userAgent
  })
  const preferred = {
    ...baseOpts,
    ...(opts.antialias !== undefined ? { antialias: Boolean(opts.antialias) } : {}),
    ...(opts.alpha !== undefined ? { alpha: Boolean(opts.alpha) } : {}),
    ...(opts.preserveDrawingBuffer !== undefined ? { preserveDrawingBuffer: Boolean(opts.preserveDrawingBuffer) } : {}),
    ...(opts.powerPreference !== undefined ? { powerPreference: opts.powerPreference } : {}),
    ...(opts.desynchronized !== undefined ? { desynchronized: Boolean(opts.desynchronized) } : {})
  }

  let webgpuFailed = false
  let fallbackReason = ''
  let fallbackError = ''
  const shouldTryWebGPU = preference === 'webgpu' || (preference === 'auto' && !lowGpu)

  if (shouldTryWebGPU) {
    const adapterTimeoutMs = Number.isFinite(opts.adapterTimeoutMs) ? opts.adapterTimeoutMs : 2000
    const initTimeoutMs = Number.isFinite(opts.initTimeoutMs) ? opts.initTimeoutMs : 6000
    const tslTimeoutMs = Number.isFinite(opts.tslTimeoutMs) ? opts.tslTimeoutMs : 12000
    const canProbeGpu = Boolean(opts.skipAdapterProbe || typeof globalThis.navigator?.gpu?.requestAdapter === 'function')
    // Overlap dynamic three/webgpu + three/tsl + BloomNode imports with GPU adapter probing
    // so cold-start WebGPU sessions eliminate a full sequential network/parse wave.
    const runtimePromise = (!opts.tslRuntime && canProbeGpu)
      ? withTimeout(ensureTslRuntime(), tslTimeoutMs, 'WebGPU TSL runtime load timeout')
      : null
    if (runtimePromise) runtimePromise.catch(() => {})
    const probe = opts.adapter
      ? { adapter: opts.adapter, reason: '', error: '' }
      : (opts.skipAdapterProbe
        ? { adapter: { info: opts.adapterInfo || null }, reason: '', error: '' }
        : await probeWebGPUAdapter(preferred.powerPreference, adapterTimeoutMs))
    const adapter = probe?.adapter || null
    if (adapter) {
      let renderer = null
      let ownedDevice = null
      try {
        const runtime = opts.tslRuntime || await (runtimePromise || withTimeout(ensureTslRuntime(), tslTimeoutMs, 'WebGPU TSL runtime load timeout'))
        state.cachedRuntime = runtime
        const { WebGPU, TSL, bloom } = runtime
        if (WebGPU?.Node && typeof opts.search === 'string' && opts.search.includes('tsldebug=1')) {
          WebGPU.Node.captureStackTrace = true
        }
        // Also enable TSL's Node.captureStackTrace when debugging in Chrome.
        if (TSL?.Node && typeof opts.search === 'string' && opts.search.includes('tsldebug=1')) {
          TSL.Node.captureStackTrace = true
        }
        const RendererCtor = opts.webgpuRenderer || WebGPU.WebGPURenderer
        // Request a single GPUDevice from the probed adapter and pass via `parameters.device`
        // so Three.js WebGPUBackend.init() skips its redundant internal requestAdapter() call.
        const externalDevice = opts.device || null
        if (!externalDevice && typeof adapter.requestDevice === 'function') {
          ownedDevice = await requestSingleWebGpuDevice(adapter, initTimeoutMs)
        }
        const resolvedDevice = externalDevice || ownedDevice
        const resolvedPower = preferred.powerPreference === 'default'
          ? 'low-power'
          : (preferred.powerPreference === 'low-power' ? 'low-power' : 'high-performance')
        // Keep WebGPU scenePass at constant 1x native high-DPR across ALL quality levels
        // (q=0/1/2) instead of toggling 4x <-> 0x MSAA: switching sampleCount invalidates
        // all ~83 scene GPURenderPipelines (~6.4s Metal PSO recompile freeze), wastes
        // ~80 MB MSAA VRAM, and halves 120Hz fillrate headroom. High-DPR + Composite
        // edge AA keep 1x edges razor-sharp while q=2 <-> q=1 <-> q=0 stays 0-ms.
        renderer = new RendererCtor({
          canvas,
          antialias: false,
          alpha: Boolean(preferred.alpha),
          powerPreference: resolvedPower,
          forceWebGL: false,
          ...(resolvedDevice ? { device: resolvedDevice } : {})
        })
        if (typeof renderer.init === 'function') {
          await withTimeout(renderer.init(), initTimeoutMs, 'WebGPU renderer init timeout')
        }
        // Double-check backend actually resolved to WebGPU unless explicitly injected for tests.
        const realWebGPU = Boolean(
          opts.webgpuRenderer ||
          renderer.backend?.isWebGPUBackend === true
        )
        if (!realWebGPU) {
          throw new Error('WebGPURenderer initialized on non-WebGPU backend')
        }
        // Version-gate WebGPU attribute uploads: Three.js r185 Renderer stores its
        // Attributes manager at `renderer._attributes` (shared by both `_geometries`
        // and `_bindings`) and checks `data.version < bufferAttribute.version ||
        // bufferAttribute.usage === DynamicDrawUsage`, which re-uploads 100% of every
        // DynamicDrawUsage buffer via device.queue.writeBuffer on EVERY pass (Shadow +
        // Mirror + Main) even when unchanged and across sibling InterleavedBufferAttributes.
        // Every dynamic buffer in Arena bumps `.needsUpdate = true`, so gating strictly on
        // `bufferAttribute.version` (plus backend bufferData._sdgUploadedVersion dedup)
        // preserves DynamicDrawUsage while eliminating redundant writeBuffer & CrGpuMain IPC.
        const attrMgr = renderer._attributes || renderer.attributes
        if (attrMgr && typeof attrMgr.update === 'function' && !attrMgr.__sdgVersionGated) {
          const origAttrUpdate = attrMgr.update
          attrMgr.update = function updateVersionGated(attribute, type) {
            const bufferAttribute = this._getBufferAttribute
              ? this._getBufferAttribute(attribute)
              : (attribute.isInterleavedBufferAttribute ? attribute.data : attribute)
            const data = this.get(attribute)
            const bufferData = this.backend?.get?.(bufferAttribute)
            if (data.version === undefined) {
              const hadBuffer = Boolean(bufferData && bufferData.buffer !== undefined)
              const res = origAttrUpdate.call(this, attribute, type)
              if (bufferData) {
                if (!hadBuffer || bufferData._sdgUploadedVersion === undefined) {
                  bufferData._sdgUploadedVersion = bufferAttribute.version
                } else if (bufferData._sdgUploadedVersion < bufferAttribute.version) {
                  this.backend.updateAttribute(attribute)
                  bufferData._sdgUploadedVersion = bufferAttribute.version
                }
              }
              return res
            }
            if (bufferData && bufferData._sdgUploadedVersion !== undefined) {
              if (bufferData._sdgUploadedVersion >= bufferAttribute.version) {
                data.version = bufferAttribute.version
                return
              }
              this.backend.updateAttribute(attribute)
              data.version = bufferAttribute.version
              bufferData._sdgUploadedVersion = bufferAttribute.version
              return
            }
            if (data.version >= bufferAttribute.version) return
            this.backend.updateAttribute(attribute)
            data.version = bufferAttribute.version
          }
          Object.defineProperty(attrMgr, '__sdgVersionGated', { value: true })
        }
        configureCommonRenderer(renderer, {
          isProd,
          toneMapping: WebGPU.ACESFilmicToneMapping ?? T.ACESFilmicToneMapping,
          isWebGPU: true
        })
        const adapterInfo = adapter?.info ? {
          vendor: adapter.info.vendor || '',
          architecture: adapter.info.architecture || '',
          device: adapter.info.device || '',
          description: adapter.info.description || ''
        } : null
        renderer.userData.backend = 'webgpu'
        renderer.userData.desynchronized = false
        renderer.userData.sceneSamples = 0
        renderer.userData.tbdrFriendly = coarseMobile || /Apple|Mali|Adreno/i.test(String(adapter?.info?.vendor || ''))

        // First-class WebGPU health diagnostics + 0-byte GPUBuffer self-healing guard.
        const gpuDiagnostics = {
          uncapturedErrors: 0,
          zeroSizeBufferAttempts: 0,
          deviceLost: '',
          lastError: ''
        }
        renderer.userData.gpuDiagnostics = gpuDiagnostics
        let backendDisposed = false
        const notifyGpuError = (kind, rawMsg) => {
          const msg = String(rawMsg || kind).replace(/\s+/g, ' ').trim().slice(0, 120)
          gpuDiagnostics.lastError = msg
          if (typeof opts.onGpuError === 'function') {
            try {
              opts.onGpuError({
                kind,
                message: msg,
                uncapturedErrors: gpuDiagnostics.uncapturedErrors,
                zeroSizeBufferAttempts: gpuDiagnostics.zeroSizeBufferAttempts,
                deviceLost: gpuDiagnostics.deviceLost
              })
            } catch {}
          }
        }
        const gpuDevice = renderer.backend?.device
        gpuDevice?.addEventListener?.('uncapturederror', (ev) => {
          gpuDiagnostics.uncapturedErrors = Math.min(10000, gpuDiagnostics.uncapturedErrors + 1)
          const msg = ev?.error?.message || ev?.error || 'WebGPU uncapturederror'
          if (Array.isArray(globalThis.__gpuUncapturedErrors)) {
            globalThis.__gpuUncapturedErrors.push(String(msg))
          }
          notifyGpuError('uncapturederror', msg)
        })
        gpuDevice?.lost?.then?.((info) => {
          if (backendDisposed || info?.reason === 'destroyed') return
          const reason = `${info?.reason || 'lost'}: ${info?.message || ''}`.trim().slice(0, 120)
          gpuDiagnostics.deviceLost = reason
          if (globalThis.__gpuDeviceLost !== undefined) globalThis.__gpuDeviceLost = reason
          notifyGpuError('device-lost', reason)
        })
        const attrUtils = renderer.backend?.attributeUtils
        if (attrUtils && typeof attrUtils.createAttribute === 'function' && !attrUtils.__sdgZeroByteGuarded) {
          const origCreateAttr = attrUtils.createAttribute.bind(attrUtils)
          attrUtils.createAttribute = function createAttributeZeroByteGuarded(attribute, usage) {
            const bufAttr = attribute?.isInterleavedBufferAttribute ? attribute.data : attribute
            if (bufAttr && !renderer.backend?.get?.(bufAttr)?.buffer && (!bufAttr.array || bufAttr.array.byteLength === 0)) {
              gpuDiagnostics.zeroSizeBufferAttempts = Math.min(10000, gpuDiagnostics.zeroSizeBufferAttempts + 1)
              if (Array.isArray(globalThis.__gpuZeroSizeBuffers)) {
                globalThis.__gpuZeroSizeBuffers.push(usage ?? -1)
              }
              notifyGpuError('zero-byte-buffer', `WebGPU 0B buffer blocked: ${bufAttr.name || usage || 'attr'}`)
              const Ctor = bufAttr.array?.constructor && bufAttr.array.constructor !== Array ? bufAttr.array.constructor : Uint32Array
              const stride = Math.max(1, bufAttr.stride || bufAttr.itemSize || 1)
              const elemCount = Math.max(4, Math.min(1_048_576, (bufAttr.count || 1) * stride))
              const savedEmpty = bufAttr.array
              bufAttr.array = new Ctor(elemCount)
              try {
                return origCreateAttr(attribute, usage)
              } finally {
                bufAttr.array = savedEmpty || new Ctor(0)
              }
            }
            return origCreateAttr(attribute, usage)
          }
          Object.defineProperty(attrUtils, '__sdgZeroByteGuarded', { value: true })
        }

        state.activeWebGPU = true
        syncGlobalRuntime()
        return {
          renderer,
          backend: 'webgpu',
          isWebGPU: true,
          degraded: false,
          desynchronized: false,
          fallbackReason: '',
          fallbackError: '',
          adapterInfo,
          gpuDiagnostics,
          tsl: TSL,
          webgpu: WebGPU,
          bloom,
          dispose() {
            backendDisposed = true
            state.activeWebGPU = false
            syncGlobalRuntime()
            renderer.dispose?.()
          }
        }
      } catch (err) {
        webgpuFailed = true
        fallbackReason = classifyWebGpuFallbackError(err, Boolean(renderer))
        fallbackError = sanitizeFallbackError(err)
        console.warn('[WebGPU] Falling back to WebGL2:', fallbackReason, fallbackError)
        try { renderer?.dispose?.() } catch {}
        if (ownedDevice && !renderer) {
          try { ownedDevice.destroy?.() } catch {}
        }
        state.activeWebGPU = false
        syncGlobalRuntime()
      }
    } else {
      fallbackReason = probe?.reason || 'adapter_null'
      fallbackError = probe?.error || ''
      if (fallbackReason !== 'no_webgpu_api') {
        console.warn('[WebGPU] Falling back to WebGL2:', fallbackReason, fallbackError)
      }
      if (preference === 'webgpu') {
        webgpuFailed = true
      }
    }
  }

  // Seamless WebGL2 path (cold start pays zero three/webgpu or three/tsl import cost).
  const glResult = createRenderer(canvas, preferred, opts.webglRenderer || T.WebGLRenderer)
  const renderer = glResult.renderer
  configureCommonRenderer(renderer, {
    isProd,
    toneMapping: T.ACESFilmicToneMapping,
    isWebGPU: false
  })
  renderer.userData.backend = 'webgl2'
  state.activeWebGPU = false
  syncGlobalRuntime()
  return {
    renderer,
    backend: 'webgl2',
    isWebGPU: false,
    degraded: Boolean(glResult.degraded || webgpuFailed),
    desynchronized: Boolean(glResult.desynchronized),
    fallbackReason,
    fallbackError,
    gpuDiagnostics: { uncapturedErrors: 0, zeroSizeBufferAttempts: 0, deviceLost: '', lastError: '' },
    tsl: null,
    webgpu: null,
    bloom: null,
    dispose() {
      renderer.dispose?.()
    }
  }
}

import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import {
  CompressedTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  RGBA_ASTC_4x4_Format,
  RGBA_BPTC_Format,
  RGB_ETC2_Format,
  SRGBColorSpace,
  Texture
} from 'three'
import {
  KTX2_MAGIC,
  createKtx2Manager,
  detectCompressedTextureSupport,
  estimateTextureVramBytes,
  estimateTextureVramComparison,
  loadTextureWithKtx2Fallback,
  parseKtx2Header
} from './ktx2-loader.mjs'
import { loadOrthophoto } from './survey-format.mjs'
import {
  clearTextureVramRegistry,
  estimateFormatVramBytes,
  recordTextureVram,
  totalTextureVramMb,
  vramBreakdown
} from './texture-memory.mjs'
import { REPLAY_HUD_CSS } from './replay-hud-styles.mjs'
import { computeKtx2CacheKey, estimateCompressedMipBytes, estimateRgba8MipBytes, hasKtx2Magic } from '../scripts/bake-ktx2.mjs'

function makeFakeKtx2Buffer({
  width = 1024,
  height = 1024,
  levels = 11,
  supercompression = 2,
  colorModel = 166,
  transfer = 2,
  channelType = 0
} = {}) {
  const dfdOffset = 80
  const dfdLength = 44
  const buf = new ArrayBuffer(dfdOffset + dfdLength)
  const u8 = new Uint8Array(buf)
  u8.set(KTX2_MAGIC, 0)
  const dv = new DataView(buf)
  dv.setUint32(12, 0, true) // vkFormat = VK_FORMAT_UNDEFINED (Basis universal)
  dv.setUint32(16, 1, true) // typeSize
  dv.setUint32(20, width, true)
  dv.setUint32(24, height, true)
  dv.setUint32(28, 0, true) // pixelDepth
  dv.setUint32(32, 0, true) // layerCount
  dv.setUint32(36, 1, true) // faceCount
  dv.setUint32(40, levels, true)
  dv.setUint32(44, supercompression, true)
  dv.setUint32(48, dfdOffset, true)
  dv.setUint32(52, dfdLength, true)
  dv.setUint32(56, 0, true)
  dv.setUint32(60, 0, true)
  dv.setBigUint64(64, 0n, true)
  dv.setBigUint64(72, 0n, true)
  // DFD header block
  dv.setUint32(dfdOffset, dfdLength, true)
  dv.setUint8(dfdOffset + 12, colorModel)
  dv.setUint8(dfdOffset + 13, 1) // BT709
  dv.setUint8(dfdOffset + 14, transfer)
  dv.setUint8(dfdOffset + 15, 0) // flags
  dv.setUint8(dfdOffset + 27, channelType)
  return buf
}

test('parseKtx2Header reads magic, dimensions, mip levels, Zstd supercompression, and UASTC sRGB DFD', () => {
  const buf = makeFakeKtx2Buffer({ width: 4096, height: 3264, levels: 13, supercompression: 2, colorModel: 166, transfer: 2, channelType: 0 })
  const header = parseKtx2Header(buf)
  assert.ok(header)
  assert.equal(hasKtx2Magic(buf), true)
  assert.equal(header.vkFormat, 0)
  assert.equal(header.pixelWidth, 4096)
  assert.equal(header.pixelHeight, 3264)
  assert.equal(header.levelCount, 13)
  assert.equal(header.supercompressionScheme, 2)
  assert.equal(header.supercompressionName, 'ZSTANDARD')
  assert.equal(header.colorModel, 'UASTC')
  assert.equal(header.isUastc, true)
  assert.equal(header.transferFunction, 'srgb')
  assert.equal(header.hasAlpha, false)

  // Alpha channel detection in DFD
  const alphaBuf = makeFakeKtx2Buffer({ channelType: 3 })
  assert.equal(parseKtx2Header(alphaBuf).hasAlpha, true)

  // Reject short or non-KTX2 payloads
  assert.equal(parseKtx2Header(new Uint8Array(40)), null)
  assert.equal(parseKtx2Header(new Uint8Array(128)), null)
  assert.equal(parseKtx2Header(null), null)
  assert.equal(hasKtx2Magic(new Uint8Array([1, 2, 3])), false)
})

test('VRAM calculation proves >= 4x savings for ASTC 4x4 and BC7 vs RGBA8 with full mipmaps', () => {
  const sizes = [
    [1344, 756],
    [1024, 1024],
    [4096, 3264],
    [4096, 3300],
    [2048, 2560]
  ]
  for (const [w, h] of sizes) {
    const astc = estimateTextureVramComparison(w, h, RGBA_ASTC_4x4_Format, true)
    const bptc = estimateTextureVramComparison(w, h, RGBA_BPTC_Format, true)
    const etc2 = estimateTextureVramComparison(w, h, RGB_ETC2_Format, true)

    assert.ok(astc.compressionFactor >= 3.9, `${w}x${h} ASTC 4x4 expected ~4x saving, got ${astc.compressionFactor}x`)
    assert.ok(astc.savingsPct >= 74, `${w}x${h} ASTC 4x4 expected >= 74% saving, got ${astc.savingsPct}%`)
    assert.equal(astc.compressedBytes, bptc.compressedBytes)
    assert.ok(etc2.compressionFactor >= 7.8, `${w}x${h} ETC2 RGB expected ~8x saving, got ${etc2.compressionFactor}x`)
    assert.equal(astc.uncompressedBytes, estimateRgba8MipBytes(w, h, true))
    assert.equal(astc.compressedBytes, estimateCompressedMipBytes(w, h, 16, true))
  }

  // Exact mip chain byte sum from CompressedTexture vs regular Texture
  const mips = [
    { data: new Uint8Array(1024 * 1024), width: 1024, height: 1024 },
    { data: new Uint8Array(256 * 256), width: 512, height: 512 }
  ]
  const compTex = new CompressedTexture(mips, 1024, 1024, RGBA_ASTC_4x4_Format)
  assert.equal(estimateTextureVramBytes(compTex), 1024 * 1024 + 256 * 256)

  const rgbaTex = new Texture({ width: 1024, height: 1024 })
  rgbaTex.format = RGBAFormat
  rgbaTex.generateMipmaps = true
  assert.equal(estimateTextureVramBytes(rgbaTex), estimateFormatVramBytes(1024, 1024, RGBAFormat, { mipmaps: true }))
})

test('detectCompressedTextureSupport handles WebGPU, WebGL2, and Node/unsupported runtimes', () => {
  assert.deepEqual(detectCompressedTextureSupport(null), {
    backend: 'none',
    supported: false,
    astc: false,
    bc: false,
    etc2: false,
    etc1: false,
    s3tc: false,
    pvrtc: false,
    preferredFormat: 'none'
  })

  // WebGPU via isWebGPURenderer + hasFeature
  const wgpu = detectCompressedTextureSupport({
    isWebGPURenderer: true,
    hasFeature: f => f === 'texture-compression-astc' || f === 'texture-compression-bc'
  })
  assert.equal(wgpu.backend, 'webgpu')
  assert.equal(wgpu.supported, true)
  assert.equal(wgpu.astc, true)
  assert.equal(wgpu.bc, true)
  assert.equal(wgpu.etc2, false)
  assert.equal(wgpu.preferredFormat, 'astc-4x4')

  // WebGPU via backend.isWebGPUBackend + device.features Set
  const wgpuBackend = detectCompressedTextureSupport({
    backend: {
      isWebGPUBackend: true,
      device: { features: new Set(['texture-compression-bc', 'texture-compression-etc2']) }
    }
  })
  assert.equal(wgpuBackend.backend, 'webgpu')
  assert.equal(wgpuBackend.supported, true)
  assert.equal(wgpuBackend.astc, false)
  assert.equal(wgpuBackend.bc, true)
  assert.equal(wgpuBackend.etc2, true)
  assert.equal(wgpuBackend.preferredFormat, 'bc7')

  // WebGL2 extensions
  const gl = detectCompressedTextureSupport({
    extensions: { has: ext => ext === 'WEBGL_compressed_texture_etc' }
  })
  assert.equal(gl.backend, 'webgl2')
  assert.equal(gl.supported, true)
  assert.equal(gl.etc2, true)
  assert.equal(gl.preferredFormat, 'etc2')

  // WebGL2 with no compression extensions
  const glNone = detectCompressedTextureSupport({ extensions: { has: () => false } })
  assert.equal(glNone.backend, 'webgl2')
  assert.equal(glNone.supported, false)
  assert.equal(glNone.preferredFormat, 'none')
})

test('createKtx2Manager configures KTX2Loader for WebGPU backend, preserves sRGB/flipY/anisotropy, and records VRAM', async () => {
  clearTextureVramRegistry()
  const calls = []
  const fakeMip = { data: new Uint8Array(Math.ceil(1024 / 4) * Math.ceil(1024 / 4) * 16), width: 1024, height: 1024 }
  const fakeTex = new CompressedTexture([fakeMip, { data: new Uint8Array(262144), width: 512, height: 512 }], 1024, 1024, RGBA_ASTC_4x4_Format)
  const ktx2Buf = makeFakeKtx2Buffer({ width: 1024, height: 1024, levels: 2 })

  const mgr = createKtx2Manager({
    renderer: {
      backend: {
        isWebGPUBackend: true,
        device: { features: new Set(['texture-compression-astc']) }
      }
    },
    transcoderPath: '/sortie/',
    runtimeCheck: () => true,
    fetchImpl: async url => {
      calls.push(['fetch', url])
      return { ok: true, arrayBuffer: async () => ktx2Buf.slice(0) }
    },
    loaderFactory: () => ({
      setTranscoderPath(p) { calls.push(['path', p]) },
      setWorkerLimit(n) { calls.push(['limit', n]) },
      detectSupport(r) { calls.push(['detect', r.isWebGPURenderer, r.hasFeature('texture-compression-astc')]) },
      parse(buf, onLoad) { calls.push(['parse', buf.byteLength]); onLoad(fakeTex) },
      dispose() { calls.push(['dispose']) }
    })
  })

  assert.equal(mgr.isSupported, true)
  const tex = await mgr.loadKtx2Texture('/sortie/pavement.ktx2', {
    flipY: false,
    colorSpace: SRGBColorSpace,
    anisotropy: 8,
    name: 'pavement'
  })
  assert.equal(tex, fakeTex)
  assert.equal(tex.flipY, false)
  assert.equal(tex.colorSpace, SRGBColorSpace)
  assert.equal(tex.anisotropy, 8)
  assert.equal(tex.minFilter, LinearMipmapLinearFilter)
  assert.equal(tex.magFilter, LinearFilter)
  assert.equal(tex.generateMipmaps, false)
  assert.deepEqual(calls.slice(0, 4), [
    ['path', '/sortie/'],
    ['limit', 2],
    ['detect', true, true],
    ['fetch', '/sortie/pavement.ktx2']
  ])

  const breakdown = vramBreakdown()
  assert.equal(breakdown.compressedCount, 1)
  assert.equal(breakdown.uncompressedCount, 0)
  assert.ok(breakdown.savedPct >= 70, `expected >= 70% VRAM saving, got ${breakdown.savedPct}%`)
  assert.equal(totalTextureVramMb(), breakdown.totalMb)

  // Disposing texture evicts it from VRAM registry
  tex.dispose()
  assert.equal(vramBreakdown().count, 0)
  assert.equal(totalTextureVramMb(), 0)
  mgr.dispose()
  assert.ok(calls.some(c => c[0] === 'dispose'))
})

test('loadOrthophoto and loadTextureWithKtx2Fallback fall back cleanly to WebP on failure or unsupported runtime', async () => {
  clearTextureVramRegistry()
  const webpTex = new Texture({ width: 16, height: 16 })
  let webpCalls = 0
  const fallback = await loadTextureWithKtx2Fallback({
    ktx2Url: '/map.ktx2',
    webpUrl: '/map.webp',
    ktx2Manager: {
      isSupported: true,
      async loadKtx2Texture() { throw new Error('WASM blocked') }
    },
    loadWebp: async url => { webpCalls++; assert.equal(url, '/map.webp'); return webpTex }
  })
  assert.equal(fallback, webpTex)
  assert.equal(webpCalls, 1)

  // loadOrthophoto prefers KTX2 when supported
  const ktx2Tex = new CompressedTexture([{ data: new Uint8Array(16), width: 4, height: 4 }], 4, 4, RGBA_ASTC_4x4_Format)
  const orthoKtx2 = await loadOrthophoto(
    '/hk.webp',
    null,
    () => assert.fail('WebP decode should not run when KTX2 succeeds'),
    () => assert.fail('WebP fetch should not run when KTX2 succeeds'),
    {
      ktx2Url: '/hk.ktx2',
      ktx2Manager: {
        isSupported: true,
        async loadKtx2Texture(url, opts) {
          assert.equal(url, '/hk.ktx2')
          assert.equal(opts.flipY, true)
          assert.equal(opts.colorSpace, SRGBColorSpace)
          assert.equal(opts.anisotropy, 4)
          return ktx2Tex
        }
      }
    }
  )
  assert.equal(orthoKtx2, ktx2Tex)

  // loadOrthophoto falls back to WebP when KTX2 returns null
  const bitmap = { width: 8, height: 8, close() {} }
  const orthoFallback = await loadOrthophoto(
    '/hk.webp',
    null,
    async () => bitmap,
    async () => ({ ok: true, blob: async () => new Blob(['webp']) }),
    {
      ktx2Url: '/hk.ktx2',
      ktx2Manager: {
        isSupported: true,
        async loadKtx2Texture() { return null }
      }
    }
  )
  assert.equal(orthoFallback.image, bitmap)
  assert.equal(orthoFallback.flipY, true)
  orthoFallback.dispose()

  // Abort must propagate instead of silently triggering WebP fallback
  const ac = new AbortController()
  ac.abort(new Error('cancelled'))
  await assert.rejects(
    loadOrthophoto('/hk.webp', null, () => assert.fail('no fallback on abort'), null, {
      ktx2Url: '/hk.ktx2',
      signal: ac.signal,
      ktx2Manager: {
        isSupported: true,
        async loadKtx2Texture() {
          const e = new Error('aborted')
          e.name = 'AbortError'
          throw e
        }
      }
    })
  )
})

test('recordTextureVram tracks mixed compressed and uncompressed allocations with >= 60% savings proof', () => {
  clearTextureVramRegistry()
  const texA = new CompressedTexture(
    Array.from({ length: 1 }, () => ({ data: new Uint8Array(Math.ceil(4096 / 4) * Math.ceil(3264 / 4) * 16), width: 4096, height: 3264 })),
    4096, 3264, RGBA_ASTC_4x4_Format
  )
  const texB = new CompressedTexture(
    Array.from({ length: 1 }, () => ({ data: new Uint8Array(Math.ceil(1024 / 4) * Math.ceil(1024 / 4) * 16), width: 1024, height: 1024 })),
    1024, 1024, RGBA_BPTC_Format
  )
  recordTextureVram(texA, { label: 'hills', mipmaps: false })
  recordTextureVram(texB, { label: 'pavement', mipmaps: false })
  const stats = vramBreakdown()
  assert.equal(stats.count, 2)
  assert.equal(stats.compressedCount, 2)
  assert.ok(stats.savedPct >= 74, `expected >= 74% VRAM savings, got ${stats.savedPct}%`)
  assert.ok(stats.baselineMb > stats.totalMb * 3.9)
  texA.dispose()
  texB.dispose()
  assert.equal(vramBreakdown().count, 0)
})

test('computeKtx2CacheKey is deterministic and sensitive to encoding profile options', () => {
  const k1 = computeKtx2CacheKey('abc123', { flipY: true, rdoLambda: 1.0 })
  const k2 = computeKtx2CacheKey('abc123', { flipY: true, rdoLambda: 1.0 })
  const k3 = computeKtx2CacheKey('abc123', { flipY: false, rdoLambda: 1.0 })
  const k4 = computeKtx2CacheKey('abc123', { flipY: true, rdoLambda: 2.0 })
  assert.equal(k1, k2)
  assert.notEqual(k1, k3)
  assert.notEqual(k1, k4)
  assert.match(k1, /^[0-9a-f]{64}$/)
})

test('all 6 combat UI stylesheets disable backdrop-filter during active gameplay while keeping Hangar glass and reduced-transparency rules', () => {
  const sheets = [
    {
      name: 'arena/play.css',
      css: fs.readFileSync(new URL('./play.css', import.meta.url), 'utf8'),
      mustDisable: ['.utility button', 'footer button', '#links button', '#drag', '#whatsNew', '#feedbackBtn', '.lang-menu', '#roles button', '.choice button', '#rules', '#kit', '#worldModeSwitch button', '.lobby-strip', '#creatorMark']
    },
    {
      name: 'arena/room-chat.css',
      css: fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8'),
      mustDisable: ['.rchat-status', '.rchat-root.is-open .rchat-log', '.rchat-form', '.rchat-mobile-btn']
    },
    {
      name: 'arena/comm-wheel.css',
      css: fs.readFileSync(new URL('./comm-wheel.css', import.meta.url), 'utf8'),
      mustDisable: ['.cwheel-stage', '.cwheel-mobile-btn']
    },
    {
      name: 'arena/scoreboard.css',
      css: fs.readFileSync(new URL('./scoreboard.css', import.meta.url), 'utf8'),
      mustDisable: ['.stand-allies', '.stand-rivals', '.stand-room', '.stand-live .stand-live-title', '.stand-inspector']
    },
    {
      name: 'arena/panel.css',
      css: fs.readFileSync(new URL('./panel.css', import.meta.url), 'utf8'),
      mustDisable: ['#panel', '#results', '#inviteBanner', '#hudInviteCopy', '#hudInviteShare', '#reconnecting', '.wn-img-pill', 'dialog.wn-lightbox', '#panel::backdrop', 'dialog.wn-lightbox::backdrop']
    },
    {
      name: 'arena/replay-hud-styles.mjs',
      css: REPLAY_HUD_CSS,
      mustDisable: ['.rh-glass']
    }
  ]

  for (const { name, css, mustDisable } of sheets) {
    assert.match(css, /prefers-reduced-transparency\s*:\s*reduce/, `${name} must preserve prefers-reduced-transparency rule`)
    // Every sheet must match both future body classes and current live DOM markers.
    const combatBlocks = [...css.matchAll(/([^{}]*(?:body\.playing|body\.in-combat)[^{}]*)\{([^}]*backdrop-filter\s*:\s*none\s*!important[^}]*)\}/gi)]
    assert.ok(combatBlocks.length >= 1, `${name} must disable backdrop-filter during active gameplay`)
    const combinedSelectors = combatBlocks.map(m => m[1]).join('\n')
    for (const marker of ['body.playing', 'body.in-combat', 'body:has(#hangar[hidden])', 'body:has(#shade.in-game)', 'html.in-game']) {
      assert.ok(combinedSelectors.includes(marker), `${name} combat rule missing marker ${marker}`)
    }
    for (const sel of mustDisable) {
      assert.ok(combinedSelectors.includes(sel), `${name} combat rule missing selector ${sel}`)
    }
    // Check no ::backdrop slipped inside :is(...)
    for (const match of css.matchAll(/:is\(([^)]+)\)/g)) {
      assert.ok(!match[1].includes('::backdrop'), `${name} must not place ::backdrop inside :is(...)`)
    }
  }
})

test('createKtx2Manager trips circuit breaker on transcode timeout/EvalError and falls back to WebP immediately', async () => {
  const ktx2Buf = makeFakeKtx2Buffer({ width: 512, height: 512, levels: 1 })
  let parseCalls = 0
  let disposeCalls = 0
  const mgr = createKtx2Manager({
    renderer: {
      backend: {
        isWebGPUBackend: true,
        device: { features: new Set(['texture-compression-astc']) }
      }
    },
    transcoderPath: '/sortie/',
    transcodeTimeoutMs: 40,
    runtimeCheck: () => true,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => ktx2Buf.slice(0) }),
    loaderFactory: () => ({
      setTranscoderPath() {},
      setWorkerLimit() {},
      detectSupport() {},
      // Simulate KTX2Loader Blob Worker hitting CSP EvalError and never settling parse().
      parse() { parseCalls++ },
      dispose() { disposeCalls++ }
    })
  })

  const webpMarker = { isTexture: true, name: 'webp-fallback' }
  const first = await loadTextureWithKtx2Fallback({
    ktx2Url: '/sortie/sky.ktx2',
    webpUrl: '/sortie/sky.webp',
    ktx2Manager: mgr,
    loadWebp: async () => webpMarker
  })
  assert.equal(first, webpMarker, 'timed-out KTX2 must fall back to WebP on first attempt')
  assert.equal(parseCalls, 1)
  assert.equal(disposeCalls, 1)
  assert.equal(mgr.isSupported, false, 'circuit breaker must disable KTX2 after first transcode timeout')

  // Second texture skips KTX2 instantaneously (0 parse calls).
  const second = await loadTextureWithKtx2Fallback({
    ktx2Url: '/sortie/pavement.ktx2',
    webpUrl: '/sortie/pavement.webp',
    ktx2Manager: mgr,
    loadWebp: async () => webpMarker
  })
  assert.equal(second, webpMarker)
  assert.equal(parseCalls, 1, 'subsequent textures must bypass broken KTX2 transcoder immediately')
})

test('CSP-blocked Main Thread proxies KTX2 transcoding through same-origin ktx2Worker and reconstructs CompressedTexture with zero EvalError', async () => {
  clearTextureVramRegistry()
  const { attachKtx2WorkerHandler } = await import('./ktx2-worker-entry.mjs')
  const ktx2Buf = makeFakeKtx2Buffer({ width: 1024, height: 1024, levels: 2 })
  const workerEvents = []
  let disposedLoaderCalls = 0
  let terminated = false
  let createdWorkerUrl = null
  let createdWorkerOpts = null

  // Wire a real in-process pipe between createKtx2Manager's proxy Worker and attachKtx2WorkerHandler.
  class PipeKtx2Worker {
    constructor(url, opts) {
      createdWorkerUrl = url
      createdWorkerOpts = opts
      this.onmessage = null
      this.onerror = null
      this._workerScope = {
        onmessage: null,
        postMessage: (data, transfer) => {
          workerEvents.push({ dir: 'worker->main', data, transfer })
          queueMicrotask(() => this.onmessage?.({ data }))
        }
      }
      attachKtx2WorkerHandler(this._workerScope, {
        loaderFactory: () => ({
          setTranscoderPath(p) { workerEvents.push({ dir: 'setTranscoderPath', p }) },
          setWorkerLimit(n) { workerEvents.push({ dir: 'setWorkerLimit', n }) },
          detectSupport(adapter) {
            workerEvents.push({
              dir: 'detectSupport',
              isWebGPURenderer: adapter.isWebGPURenderer,
              astc: adapter.hasFeature('texture-compression-astc'),
              bc: adapter.hasFeature('texture-compression-bc'),
            })
          },
          parse(ab, onLoad) {
            assert.ok(ab instanceof ArrayBuffer && ab.byteLength > 0)
            const mip0 = { data: new Uint8Array(Math.ceil(1024 / 4) * Math.ceil(1024 / 4) * 16), width: 1024, height: 1024 }
            const mip1 = { data: new Uint8Array(Math.ceil(512 / 4) * Math.ceil(512 / 4) * 16), width: 512, height: 512 }
            const tex = new CompressedTexture([mip0, mip1], 1024, 1024, RGBA_ASTC_4x4_Format)
            onLoad(tex)
          },
          dispose() { disposedLoaderCalls++ }
        })
      })
    }
    postMessage(data, transfer) {
      workerEvents.push({ dir: 'main->worker', type: data.type, transferLen: transfer?.length || 0 })
      queueMicrotask(() => this._workerScope.onmessage?.({ data }))
    }
    terminate() { terminated = true }
  }

  const mgr = createKtx2Manager({
    renderer: {
      isWebGPURenderer: true,
      hasFeature: f => f === 'texture-compression-astc'
    },
    transcoderPath: '/sortie/',
    workerUrl: '/sortie/fake-ktx2-worker.js',
    idleTerminateMs: 30,
    WorkerCtor: PipeKtx2Worker,
    // Simulate /play strict CSP (no 'unsafe-eval'): direct KTX2Loader unavailable on Main Thread.
    runtimeCheck: () => false,
    fetchImpl: async () => ({ ok: true, arrayBuffer: async () => ktx2Buf.slice(0) }),
    loaderFactory: () => { throw new Error('direct loader must not be invoked under strict CSP') }
  })

  assert.equal(mgr.isSupported, true, 'manager must report supported via same-origin ktx2Worker proxy')
  const tex = await mgr.loadKtx2Texture('/sortie/sky.ktx2', { flipY: true, colorSpace: SRGBColorSpace, name: 'sky' })
  assert.ok(tex instanceof CompressedTexture)
  assert.equal(tex.isCompressedTexture, true)
  assert.equal(tex.format, RGBA_ASTC_4x4_Format)
  assert.equal(tex.image.width, 1024)
  assert.equal(tex.image.height, 1024)
  assert.equal(tex.mipmaps.length, 2)
  assert.equal(tex.generateMipmaps, false)
  assert.equal(tex.minFilter, LinearMipmapLinearFilter)
  assert.equal(tex.magFilter, LinearFilter)
  assert.equal(tex.flipY, true)
  assert.equal(tex.colorSpace, SRGBColorSpace)
  assert.equal(tex.name, 'sky')
  assert.equal(createdWorkerUrl, '/sortie/fake-ktx2-worker.js')
  assert.deepEqual(createdWorkerOpts, { type: 'module', name: 'arena-ktx2-worker' })
  assert.ok(workerEvents.some(e => e.dir === 'setWorkerLimit' && e.n === 1))
  assert.ok(workerEvents.some(e => e.dir === 'detectSupport' && e.isWebGPURenderer && e.astc && !e.bc))
  const reply = workerEvents.find(e => e.dir === 'worker->main')
  assert.equal(reply.transfer.length, 2, 'must transfer mipmap ArrayBuffers zero-copy')
  assert.ok(totalTextureVramMb() > 1.2 && totalTextureVramMb() < 1.5, `expected ASTC VRAM ~1.31MB, got ${totalTextureVramMb()}`)

  // Idle auto-termination cleans up worker + internal loader after idleTerminateMs with 0 inflight jobs.
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(terminated, true, 'idle ktx2 proxy worker must auto-terminate')
  assert.equal(disposedLoaderCalls, 1)

  // Verify zero SharedArrayBuffer/Atomics in ktx2-worker-entry.mjs and pack.mjs wiring.
  const workerEntrySrc = fs.readFileSync(new URL('./ktx2-worker-entry.mjs', import.meta.url), 'utf8')
  const stripped = workerEntrySrc.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.equal(/\bSharedArrayBuffer\b/.test(stripped), false)
  assert.equal(/\bAtomics\b/.test(stripped), false)
  const packSrc = fs.readFileSync(new URL('./pack.mjs', import.meta.url), 'utf8')
  assert.match(packSrc, /ktx2Worker:\s*'arena\/ktx2-worker-entry\.mjs'/)
  assert.match(packSrc, /paths\.ktx2Worker\s*=\s*'\/sortie\/'/)

  tex.dispose()
  mgr.dispose()
})

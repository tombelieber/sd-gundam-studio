// Dedicated same-origin module Worker for KTX2 Basis Universal transcoding when
// the parent HTML document enforces strict CSP without 'unsafe-eval' (e.g. /play
// on Main-Thread WebGPU iOS/iPadOS). Served from /sortie/<hash>.js (no HTML CSP)
// so KTX2Loader's embind transcoder runs cleanly with zero CSP weakening, zero
// SharedArrayBuffer/Atomics, and zero-copy ArrayBuffer transfers.
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'

function createSupportAdapter(support) {
  const s = support || {}
  const features = {
    'texture-compression-astc': Boolean(s.astc),
    'texture-compression-bc': Boolean(s.bc),
    'texture-compression-etc2': Boolean(s.etc2),
    'texture-compression-etc1': Boolean(s.etc1),
    'texture-compression-s3tc': Boolean(s.s3tc),
    'texture-compression-pvrtc': Boolean(s.pvrtc),
  }
  return {
    isWebGPURenderer: true,
    hasFeature: name => !!features[name],
  }
}

function supportKey(transcoderPath, support) {
  const s = support || {}
  return `${transcoderPath || ''}|${s.astc ? 1 : 0}${s.bc ? 1 : 0}${s.etc2 ? 1 : 0}${s.etc1 ? 1 : 0}${s.s3tc ? 1 : 0}${s.pvrtc ? 1 : 0}`
}

export function attachKtx2WorkerHandler(scope, { loaderFactory = () => new KTX2Loader() } = {}) {
  let loader = null
  let activeKey = ''

  function disposeLoader() {
    try { loader?.dispose?.() } catch {}
    loader = null
    activeKey = ''
  }

  function ensureLoader(transcoderPath, support) {
    const key = supportKey(transcoderPath, support)
    if (!loader || activeKey !== key) {
      disposeLoader()
      loader = loaderFactory()
      loader.setTranscoderPath?.(transcoderPath || '/sortie/')
      loader.setWorkerLimit?.(1)
      loader.detectSupport?.(createSupportAdapter(support))
      activeKey = key
    }
    return loader
  }

  scope.onmessage = ev => {
    const msg = ev?.data
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'dispose') {
      disposeLoader()
      return
    }
    if (msg.type !== 'parse') return

    const { reqId, buffer, transcoderPath, support } = msg
    const replyError = err => {
      const message = err?.message || String(err || 'KTX2 worker parse failed')
      const isEvalError = err instanceof EvalError || /unsafe-eval|EvalError/i.test(message)
      try {
        scope.postMessage({ reqId, ok: false, error: message, isEvalError })
      } catch {}
    }

    let ab = null
    if (buffer instanceof ArrayBuffer) {
      ab = buffer
    } else if (ArrayBuffer.isView(buffer)) {
      ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
    }
    if (!ab || ab.byteLength === 0) {
      replyError(new Error('Invalid KTX2 buffer'))
      return
    }

    try {
      const activeLoader = ensureLoader(transcoderPath, support)
      activeLoader.parse(
        ab,
        tex => {
          const rawMips = Array.isArray(tex?.mipmaps) ? tex.mipmaps : []
          if (!rawMips.length) {
            replyError(new Error('KTX2 worker produced no compressed mipmaps'))
            return
          }
          const mipmaps = rawMips.map(m => ({
            data: m.data,
            width: m.width,
            height: m.height,
          }))
          const width = tex?.image?.width || mipmaps[0]?.width || 0
          const height = tex?.image?.height || mipmaps[0]?.height || 0
          if (!(width > 0) || !(height > 0)) {
            replyError(new Error('KTX2 worker produced invalid texture dimensions'))
            return
          }
          const transfer = [...new Set(
            mipmaps.map(m => m?.data?.buffer).filter(b => b instanceof ArrayBuffer)
          )]
          try {
            scope.postMessage({
              reqId,
              ok: true,
              width,
              height,
              format: tex.format,
              type: tex.type,
              premultiplyAlpha: Boolean(tex.premultiplyAlpha),
              mipmaps,
            }, transfer)
          } catch (postErr) {
            replyError(postErr)
          }
        },
        err => replyError(err)
      )
    } catch (err) {
      replyError(err)
    }
  }

  return { dispose: disposeLoader }
}

// Auto-start ONLY inside a dedicated Web Worker global scope (never on import in Node unit tests).
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') {
  attachKtx2WorkerHandler(self)
}

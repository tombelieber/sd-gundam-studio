/* global __SURVEY_WORKER_CODE__ */

const abortedError = signal => signal?.reason ?? new DOMException('Aborted', 'AbortError')

/**
 * Create a lazy off-main-thread decode client over an inline Blob Worker.
 * Automatically disables itself under `worker-src 'none'` (`script[nonce]`)
 * or environments lacking Web Workers / HTTPS, falling back in-thread cleanly.
 */
export function createStreamWorkerClient(env = {}) {
  const WorkerCtor = env.Worker ?? globalThis.Worker
  const BlobCtor = env.Blob ?? globalThis.Blob
  const urlApi = env.URL ?? globalThis.URL
  const getCode = env.getCode ?? (() => (typeof __SURVEY_WORKER_CODE__ === 'string' ? __SURVEY_WORKER_CODE__ : ''))
  const getHref = env.getHref ?? (() => (typeof location === 'object' ? location.href : ''))
  const hasCspNonce = env.hasCspNonce ?? (() => typeof document === 'object' && !!document.querySelector?.('script[nonce]'))

  let worker = null
  let blobUrl = null
  let disabled = false
  let healthy = false
  let nextId = 1
  const pending = new Map()

  function resolveUrl(url) {
    const href = getHref()
    return href ? new URL(url, href).href : url
  }

  function teardown(asUnavailable = false) {
    for (const [reqId, job] of pending) {
      pending.delete(reqId)
      job.cleanup?.()
      job.reject(asUnavailable ? Object.assign(new Error('Stream worker unavailable'), { workerUnavailable: true }) : new Error('Stream worker stopped'))
    }
    try { worker?.terminate?.() } catch {}
    worker = null
    if (blobUrl) {
      try { urlApi.revokeObjectURL(blobUrl) } catch {}
      blobUrl = null
    }
  }

  function ensureWorker() {
    if (disabled) return null
    if (worker) return worker
    const code = getCode()
    const href = getHref()
    if (!code || typeof WorkerCtor !== 'function' || typeof BlobCtor !== 'function' || !urlApi?.createObjectURL) {
      return null
    }
    if (!href || !/^https?:\/\//.test(href) || hasCspNonce()) {
      disabled = true
      return null
    }
    try {
      blobUrl = urlApi.createObjectURL(new BlobCtor([code], { type: 'text/javascript' }))
      worker = new WorkerCtor(blobUrl)
      worker.onmessage = event => {
        healthy = true
        const msg = event.data
        if (!msg || typeof msg !== 'object') return
        const job = pending.get(msg.reqId)
        if (!job) {
          msg.bitmap?.close?.()
          return
        }
        pending.delete(msg.reqId)
        job.cleanup?.()
        if (msg.ok) job.resolve(msg)
        else job.reject(new Error(msg.message || 'Stream decode failed'))
      }
      worker.onerror = () => {
        const unavailable = !healthy
        if (unavailable) disabled = true
        teardown(unavailable)
      }
      return worker
    } catch {
      disabled = true
      teardown(true)
      return null
    }
  }

  function request(payload, signal) {
    if (signal?.aborted) return Promise.reject(abortedError(signal))
    const instance = ensureWorker()
    if (!instance) return null
    const reqId = nextId++
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!pending.delete(reqId)) return
        try { instance.postMessage({ type: 'abort', reqId }) } catch {}
        cleanup()
        reject(abortedError(signal))
      }
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort)
      }
      pending.set(reqId, { resolve, reject, cleanup })
      signal?.addEventListener('abort', onAbort, { once: true })
      try {
        instance.postMessage({ ...payload, reqId })
      } catch {
        pending.delete(reqId)
        cleanup()
        disabled = !healthy
        teardown(!healthy)
        reject(Object.assign(new Error('Stream worker unavailable'), { workerUnavailable: true }))
      }
    })
  }

  return {
    decodeSurvey(url, id, tier, signal, opts = null) {
      const msg = { type: 'survey', url: resolveUrl(url), id, tier }
      if (opts?.webgpu) msg.webgpu = true
      if (opts?.maxResolution > 0) msg.maxResolution = opts.maxResolution
      return request(msg, signal)
    },
    decodeWing(url, maxBytes, width, height, signal) {
      return request({ type: 'wing', url: resolveUrl(url), maxBytes, width, height }, signal)
    },
    decodeCity(url, signal) {
      return request({ type: 'city', url: resolveUrl(url) }, signal)
    },
    dispose() { teardown(false) }
  }
}

const shared = createStreamWorkerClient()
export const decodeSurveyInWorker = (url, id, tier, signal, opts = null) => shared.decodeSurvey(url, id, tier, signal, opts)
export const decodeWingInWorker = (url, maxBytes, width, height, signal) => shared.decodeWing(url, maxBytes, width, height, signal)
export const decodeCityInWorker = (url, signal) => shared.decodeCity(url, signal)

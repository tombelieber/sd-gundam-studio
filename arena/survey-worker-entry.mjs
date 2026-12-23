import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { parseCityContainer, unpackCitySlab } from './city-data-codec.mjs'
import { checked, decodeMeshIntoSlab, promoteSurveyWebGPUSlab, readHeader, unpackBytes } from './survey-header.mjs'
import { surveyPages } from './survey-pages.mjs'

const READY = MeshoptDecoder.ready?.then(() => true, () => false)

/**
 * Bind an isolated Web Worker handler (works under real WebWorker `self` or
 * an in-process test transport) that decodes districts & orthophotos off-thread
 * and returns results via O(1) Transferable `[slab, bitmap]` ownership moves.
 */
export function attachSurveyWorker(port, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch
  const createBitmapFn = deps.createImageBitmap ?? globalThis.createImageBitmap
  const ready = deps.decoderReady ?? READY
  const decoder = deps.decoder ?? MeshoptDecoder
  const inflight = new Map()

  async function handleSurvey({ reqId, url, id, tier, webgpu = false, maxResolution = 0 }, controller) {
    const { signal } = controller
    const response = await fetchFn(url, { signal, mode: 'same-origin' })
    if (!response.ok) throw new Error('District package is unavailable')
    const data = new Uint8Array(await response.arrayBuffer())
    if (signal.aborted) return
    const { h, mesh, atlas } = readHeader(data, id, tier)
    const targetRes = (Number.isInteger(maxResolution) && maxResolution > 0 && h.resolution > maxResolution)
      ? maxResolution
      : h.resolution
    const atlasBlob = new Blob([atlas], { type: 'image/webp' })
    const decodeAtlas = async () => {
      if (targetRes < h.resolution) {
        try {
          return await createBitmapFn(atlasBlob, {
            resizeWidth: targetRes,
            resizeHeight: targetRes,
            resizeQuality: 'medium',
            colorSpaceConversion: 'none',
            premultiplyAlpha: 'none'
          })
        } catch {}
      }
      return createBitmapFn(atlasBlob, {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none'
      })
    }
    const [readyRes, rawRes, bmpRes] = await Promise.allSettled([
      ready,
      unpackBytes(mesh, h.bytes[0] + h.bytes[1] + h.bytes[2]),
      decodeAtlas()
    ])
    const bitmap = bmpRes.status === 'fulfilled' ? bmpRes.value : null
    try {
      if (readyRes.status === 'rejected') throw readyRes.reason
      if (rawRes.status === 'rejected') throw rawRes.reason
      if (bmpRes.status === 'rejected') throw bmpRes.reason
      const ok = readyRes.value, raw = rawRes.value
      if (signal.aborted) {
        bitmap?.close?.()
        return
      }
      checked(ok)
      checked(
        (bitmap.width === h.resolution && bitmap.height === h.resolution) ||
        (bitmap.width === targetRes && bitmap.height === targetRes)
      )
      const { slab, posBytes, indexOffset, u32, posArray, faceArray, indexArray } = decodeMeshIntoSlab(decoder, h, raw)
      const pages=surveyPages(posArray,indexArray)
      if (signal.aborted) {
        bitmap?.close?.()
        return
      }
      if (webgpu) {
        const wg = promoteSurveyWebGPUSlab(h, posArray, faceArray, indexArray)
        port.postMessage(
          {
            reqId,
            ok: true,
            h,
            slab: wg.slab,
            normOffset: wg.normOffset,
            metaOffset: wg.metaOffset,
            indexOffset: wg.indexOffset,
            u32: wg.u32,
            bitmap,
            pages,
            webgpuCompact: true
          },
          pages ? [wg.slab, bitmap, pages.buffer] : [wg.slab, bitmap]
        )
        return
      }
      port.postMessage(
        { reqId, ok: true, h, slab, posBytes, indexOffset, u32, bitmap, pages },
        pages ? [slab, bitmap, pages.buffer] : [slab, bitmap]
      )
    } catch (err) {
      bitmap?.close?.()
      throw err
    }
  }

  async function handleWing({ reqId, url, maxBytes, width, height }, controller) {
    const { signal } = controller
    const response = await fetchFn(url, { signal, mode: 'same-origin' })
    if (!response.ok) throw new Error(`Wing fetch failed (${response.status})`)
    if (Number(response.headers?.get?.('content-length')) > maxBytes) throw new Error('Wing too large')
    const blob = await response.blob()
    if (signal.aborted) return
    if (blob.size > maxBytes || (blob.type && !blob.type.startsWith('image/webp'))) {
      throw new Error('Invalid wing asset')
    }
    const bitmap = await createBitmapFn(blob, {
      imageOrientation: 'flipY',
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none'
    })
    try {
      if (signal.aborted) {
        bitmap.close?.()
        return
      }
      if (bitmap.width !== width || bitmap.height !== height) throw new Error('Invalid wing dimensions')
      port.postMessage({ reqId, ok: true, bitmap }, [bitmap])
    } catch (err) {
      bitmap.close?.()
      throw err
    }
  }

  async function handleCity({ reqId, url }, controller) {
    const { signal } = controller
    const response = await fetchFn(url, { signal, mode: 'same-origin' })
    if (!response.ok) throw new Error('City data package is unavailable')
    const data = new Uint8Array(await response.arrayBuffer())
    if (signal.aborted) return
    const { header, payload } = parseCityContainer(data)
    const slab = await unpackCitySlab(header, payload)
    if (signal.aborted) return
    port.postMessage({ reqId, ok: true, header, slab }, [slab])
  }

  async function dispatch(msg) {
    if (!msg || typeof msg !== 'object') return
    if (msg.type === 'abort') {
      const current = inflight.get(msg.reqId)
      if (current) {
        inflight.delete(msg.reqId)
        current.abort()
      }
      return
    }
    const { reqId, type } = msg
    const controller = new AbortController()
    inflight.set(reqId, controller)
    try {
      if (type === 'survey') await handleSurvey(msg, controller)
      else if (type === 'wing') await handleWing(msg, controller)
      else if (type === 'city') await handleCity(msg, controller)
      else throw new Error('Unknown stream job')
    } catch (err) {
      if (!controller.signal.aborted) {
        port.postMessage({ reqId, ok: false, message: err?.message || 'Worker decode failed' })
      }
    } finally {
      if (inflight.get(reqId) === controller) inflight.delete(reqId)
    }
  }

  port.onmessage = event => { dispatch(event.data) }
  return { dispatch, inflight }
}

if (typeof self !== 'undefined' && typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  attachSurveyWorker(self)
}

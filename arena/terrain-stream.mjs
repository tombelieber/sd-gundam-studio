import { Vector4 } from 'three'
import { loadOrthophoto, surveyAtlas } from './survey-format.mjs'
import { decodeWingInWorker } from './survey-worker.mjs'

const MAX_BYTES = 1650000
const WIDTH = 2048
const HEIGHT = 2560
const ENTER_X = 478
const EXIT_X = 365
const FADE_SECONDS = 0.48
const WEST_RECT = Object.freeze([-800, -8, 256, 320])
const EAST_RECT = Object.freeze([544, -120, 256, 320])

export async function loadWing(spec, signal, ktx2Opts = null) {
  signal?.throwIfAborted()
  if (!spec || typeof spec.url !== 'string' || !spec.url.trim()) throw new TypeError('Invalid wing spec')
  if (ktx2Opts?.ktx2Url && ktx2Opts?.ktx2Manager?.isSupported) {
    try {
      const map = await loadOrthophoto(spec.url, null, undefined, undefined, {
        ktx2Url: ktx2Opts.ktx2Url,
        ktx2Manager: ktx2Opts.ktx2Manager,
        flipY: true,
        signal,
        name: spec.name || 'ortho_wing'
      })
      if (map) return map
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw err
    }
  }
  const workerJob = decodeWingInWorker(spec.url, MAX_BYTES, WIDTH, HEIGHT, signal)
  if (workerJob) {
    try {
      const { bitmap } = await workerJob
      const map = surveyAtlas(bitmap)
      map.flipY = true
      return map
    } catch (error) {
      if (!error?.workerUnavailable) throw error
    }
  }
  const res = await fetch(spec.url, { signal, mode: 'same-origin' })
  if (!res.ok) throw new Error(`Wing fetch failed (${res.status})`)
  if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new Error('Wing too large')
  const blob = await res.blob()
  signal?.throwIfAborted()
  if (blob.size > MAX_BYTES || (blob.type && !blob.type.startsWith('image/webp'))) throw new Error('Invalid wing asset')
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: 'flipY',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none'
  })
  try {
    signal?.throwIfAborted()
    if (bitmap.width !== WIDTH || bitmap.height !== HEIGHT) throw new Error('Invalid wing dimensions')
    const map = surveyAtlas(bitmap)
    // Bitmap is preflipped during decode; flipY metadata keeps Three.js sampling aligned.
    map.flipY = true
    return map
  } catch (err) {
    bitmap.close()
    throw err
  }
}

function parseWing(entry, rect) {
  if (!entry || typeof entry.url !== 'string' || !entry.url.trim()) return null
  const r = entry.rect
  if (!Array.isArray(r) || r.length !== 4 || !rect.every((v, i) => r[i] === v)) return null
  return {
    spec: { url: entry.url, rect: [...rect] },
    bx: rect[0], by: rect[1] + rect[3], bz: 1 / rect[2], bw: -1 / rect[3]
  }
}

export function wingStream(specs, load = loadWing, pacer = null, ktx2Opts = null) {
  if (!specs || typeof specs !== 'object') return null
  const west = parseWing(specs.west, WEST_RECT)
  const east = parseWing(specs.east, EAST_RECT)
  if (!west && !east) return null
  if (west && ktx2Opts?.ktx2Ortho?.west) west.ktx2 = { ktx2Url: ktx2Opts.ktx2Ortho.west, ktx2Manager: ktx2Opts.ktx2Manager, name: 'ortho_west' }
  if (east && ktx2Opts?.ktx2Ortho?.east) east.ktx2 = { ktx2Url: ktx2Opts.ktx2Ortho.east, ktx2Manager: ktx2Opts.ktx2Manager, name: 'ortho_east' }
  const uniforms = { map: { value: null }, bounds: { value: new Vector4() }, weight: { value: 0 } }
  let active = null
  let failed = false
  let pending = null
  let queued = null

  function select(wing) {
    active = wing
    failed = false
    pending?.abort()
    queued?.abort()
    queued = null
    const map = uniforms.map.value
    uniforms.map.value = null
    uniforms.weight.value = 0
    uniforms.bounds.value.set(0, 0, 0, 1)
    map?.dispose?.()
  }

  function activate(wing, map, controller) {
    if (queued === controller) queued = null
    if (controller.signal.aborted || active !== wing) map?.dispose?.()
    else {
      const prev = uniforms.map.value
      uniforms.map.value = map
      if (prev && prev !== map) prev.dispose?.()
      uniforms.bounds.value.set(wing.bx, wing.by, wing.bz, wing.bw)
      uniforms.weight.value = 0
    }
  }

  async function start(wing) {
    const controller = new AbortController()
    pending = controller
    try {
      const map = await load(wing.spec, controller.signal, wing.ktx2 || null)
      if (controller.signal.aborted || active !== wing) map?.dispose?.()
      else if (!map) failed = true
      else if (pacer) {
        queued = controller
        const enqueued = pacer.enqueueTexture(
          map, 4, wing === west ? 1 : 2,
          () => activate(wing, map, controller),
          () => {
            if (queued === controller) queued = null
            if (!controller.signal.aborted && active === wing) failed = true
            map?.dispose?.()
          }
        )
        if (!enqueued && queued === controller) queued = null
      } else {
        activate(wing, map, controller)
      }
    } catch {
      if (!controller.signal.aborted && active === wing) failed = true
    } finally {
      if (pending === controller) pending = null
    }
  }

  function update(x, dt, enabled) {
    if (!enabled || !Number.isFinite(x)) {
      if (active) select(null)
      return
    }
    let target = null
    if (x <= -ENTER_X) target = west
    else if (x >= ENTER_X) target = east
    else if (active === west && x <= -EXIT_X) target = west
    else if (active === east && x >= EXIT_X) target = east
    if (target !== active) select(target)
    if (!target) return
    if (uniforms.map.value) {
      if (uniforms.weight.value < 1 && Number.isFinite(dt) && dt > 0) uniforms.weight.value = Math.min(1, uniforms.weight.value + dt / FADE_SECONDS)
      return
    }
    // Allow only a single pending decode or queued GPU upload (prevents per-frame 2048x2560 VRAM leak).
    if (!pending && !queued && !failed) start(target)
  }

  return { uniforms, update, reset: () => select(null) }
}

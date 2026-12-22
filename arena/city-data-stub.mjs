import { hydrateCityArrays, parseCityContainer, unpackCitySlab } from './city-data-codec.mjs'
import { decodeCityInWorker } from './survey-worker.mjs'

export let outlines = []
export let roadLines = []
export let northernDistricts = ''
export let promenades = []

let ready = false
let inflight = null
let cachedSlab = null

export function isCityDataReady() {
  return ready
}

export function getCachedCitySlab() {
  return cachedSlab
}

export function hydrateCityFromSlab(header, slab) {
  const data = hydrateCityArrays(header, slab)
  outlines = data.outlines
  roadLines = data.roadLines
  northernDistricts = data.northernDistricts
  promenades = data.promenades
  ready = true
  return data
}

async function loadInThread(url, signal) {
  const response = await fetch(url, { signal, mode: 'same-origin' })
  if (!response.ok) throw new Error(`City data fetch failed (${response.status})`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const { header, payload } = parseCityContainer(bytes)
  const slab = await unpackCitySlab(header, payload)
  return { header, slab }
}

export function loadCityData(url, signal) {
  if (ready) return Promise.resolve(true)
  if (inflight) return inflight
  inflight = (async () => {
    let result = null
    try {
      const workerReq = decodeCityInWorker(url, signal)
      if (workerReq) result = await workerReq
    } catch (err) {
      if (signal?.aborted) throw err
      result = null
    }
    if (!result) result = await loadInThread(url, signal)
    cachedSlab = { header: result.header, slab: result.slab }
    hydrateCityFromSlab(result.header, result.slab)
    return true
  })().finally(() => {
    inflight = null
  })
  return inflight
}

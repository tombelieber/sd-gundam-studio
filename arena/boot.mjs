import { loadCityData } from './city-data-stub.mjs'
import { loadLocale } from './locale-loader.mjs'
import { initSimWasm } from './sim-wasm-host.mjs'

function showBootFailure(err) {
  console.error(err)
  const loading = document.getElementById('loading')
  const label = document.getElementById('loadLabel')
  const detail = document.getElementById('loadDetail')
  const retry = document.getElementById('retry')
  const bar = document.querySelector('progress')
  if (loading) {
    loading.hidden = false
    loading.style.opacity = '1'
    loading.ariaBusy = 'false'
  }
  if (label) label.textContent = 'Unable to load harbour data'
  if (detail) {
    detail.textContent = err?.message || 'Check your connection and tap Reload.'
    detail.hidden = false
  }
  if (retry) {
    retry.hidden = false
    retry.onclick = () => location.reload()
  }
  if (bar) bar.hidden = true
}

const pathsNode = document.getElementById('paths')
const paths = pathsNode ? JSON.parse(pathsNode.textContent || '{}') : {}
globalThis.__ARENA_ASSET_PATHS__ = paths
const activeLang = document.documentElement.lang || 'en'

Promise.all([
  paths.city ? loadCityData(paths.city) : Promise.resolve(true),
  paths.simCoreWasm ? initSimWasm(paths.simCoreWasm).catch(() => null) : Promise.resolve(null),
  loadLocale(activeLang).catch(() => activeLang)
])
  .then(() => import('./main.mjs'))
  .catch(showBootFailure)

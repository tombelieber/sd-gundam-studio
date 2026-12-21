import { normalizeLocale } from './locale.mjs'

const dicts = { ja: null, ko: null, th: null }
let zhMod = null
const inflight = new Map()

function bucketFor(rawLang) {
  const code = normalizeLocale(rawLang) || 'en'
  if (code === 'en' || code === 'zh-HK') return null
  return code === 'zh-TW' || code === 'zh-CN' ? 'zh' : code
}

export function registerLocaleDict(bucket, mod) {
  if (bucket === 'zh' || bucket === 'zh-TW' || bucket === 'zh-CN') zhMod = mod
  else if (bucket === 'ja') dicts.ja = mod.JA_DICT ?? mod
  else if (bucket === 'ko') dicts.ko = mod.KO_DICT ?? mod
  else if (bucket === 'th') dicts.th = mod.TH_DICT ?? mod
}

export function getLocaleDict(code) {
  return dicts[code] ?? null
}

export function getZhDict() {
  return zhMod
}

export function isLocaleLoaded(rawLang) {
  const bucket = bucketFor(rawLang)
  if (!bucket) return true
  return bucket === 'zh' ? Boolean(zhMod) : Boolean(dicts[bucket])
}

export function loadLocale(rawLang) {
  const code = normalizeLocale(rawLang) || 'en'
  const bucket = bucketFor(code)
  if (!bucket) return Promise.resolve(code)
  if (bucket === 'zh' ? zhMod : dicts[bucket]) return Promise.resolve(code)
  if (inflight.has(bucket)) return inflight.get(bucket)
  const pending = (
    bucket === 'zh' ? import('./locale-dict-zh.mjs')
      : bucket === 'ja' ? import('./locale-dict-ja.mjs')
        : bucket === 'ko' ? import('./locale-dict-ko.mjs')
          : import('./locale-dict-th.mjs')
  ).then(mod => {
    registerLocaleDict(bucket, mod)
    return code
  }).finally(() => {
    inflight.delete(bucket)
  })
  inflight.set(bucket, pending)
  return pending
}

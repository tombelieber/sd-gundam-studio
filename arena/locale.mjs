export const SUPPORTED_LOCALES = Object.freeze([
  'en',
  'zh-HK',
  'zh-TW',
  'zh-CN',
  'ja',
  'ko',
  'th'
])

export const LOCALE_META = Object.freeze({
  en: Object.freeze({ code: 'en', short: 'EN', native: 'English', htmlLang: 'en' }),
  'zh-HK': Object.freeze({ code: 'zh-HK', short: '繁(港)', native: '繁體中文（香港）', htmlLang: 'zh-HK' }),
  'zh-TW': Object.freeze({ code: 'zh-TW', short: '繁(台)', native: '繁體中文（台灣）', htmlLang: 'zh-TW' }),
  'zh-CN': Object.freeze({ code: 'zh-CN', short: '简中', native: '简体中文', htmlLang: 'zh-CN' }),
  ja: Object.freeze({ code: 'ja', short: '日本語', native: '日本語', htmlLang: 'ja' }),
  ko: Object.freeze({ code: 'ko', short: '한국어', native: '한국어', htmlLang: 'ko' }),
  th: Object.freeze({ code: 'th', short: 'ไทย', native: 'ภาษาไทย', htmlLang: 'th' })
})

export function normalizeLocale(raw) {
  if (typeof raw !== 'string') return null
  const clean = raw.trim().replace(/_/g, '-')
  if (!clean) return null
  const lower = clean.toLowerCase()
  if (lower === 'en' || lower.startsWith('en-')) return 'en'
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja'
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko'
  if (lower === 'th' || lower.startsWith('th-')) return 'th'
  if (lower === 'zh' || lower.startsWith('zh-')) {
    if (lower.includes('-hans') || /^zh-(?:cn|sg)\b/.test(lower)) return 'zh-CN'
    if (/^zh-(?:hant-)?tw\b/.test(lower) || lower === 'zh-tw') return 'zh-TW'
    return 'zh-HK'
  }
  return null
}

export function detectLocaleWithSource({ search = '', stored = null, languages = [], language = '' } = {}) {
  try {
    const qp = search ? new URLSearchParams(search).get('lang') : null
    const matched = normalizeLocale(qp)
    if (matched) return { locale: matched, source: 'query' }
  } catch {}
  const saved = normalizeLocale(stored)
  if (saved) return { locale: saved, source: 'saved' }
  const primary = (Array.isArray(languages) && languages.length ? languages[0] : '') || language || ''
  const detected = normalizeLocale(primary)
  if (detected) return { locale: detected, source: 'browser' }
  return { locale: 'en', source: 'default' }
}

export function detectLocale(opts = {}) {
  return detectLocaleWithSource(opts).locale
}

export function isZhLocale(code) {
  return code === 'zh-HK' || code === 'zh-TW' || code === 'zh-CN'
}

export function isCjkLocale(code) {
  return code === 'zh-HK' || code === 'zh-TW' || code === 'zh-CN' || code === 'ja' || code === 'ko' || code === 'th'
}

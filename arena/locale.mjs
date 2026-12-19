export function detectLocale({ search = '', stored = null, languages = [], language = '' } = {}) {
  try {
    const qp = search ? new URLSearchParams(search).get('lang') : null
    if (qp) {
      if (/^zh/i.test(qp)) return 'zh-HK'
      if (/^en/i.test(qp)) return 'en'
    }
  } catch {}
  if (typeof stored === 'string' && stored) {
    if (/^zh/i.test(stored)) return 'zh-HK'
    if (/^en/i.test(stored)) return 'en'
  }
  const list = Array.isArray(languages) && languages.length ? languages : [language || 'en']
  for (const tag of list) {
    if (typeof tag !== 'string') continue
    if (/^zh\b/i.test(tag)) return 'zh-HK'
    if (/^en\b/i.test(tag)) return 'en'
  }
  return 'en'
}

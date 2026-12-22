import { SUPPORTED_LOCALES, normalizeLocale } from './locale.mjs'

export const RELEASE_NOTES_STORAGE_KEY = 'sdgundam.whatsNewSeen'
export const RELEASE_NOTES_PATH = '/updates'
export const RELEASE_CATEGORIES = Object.freeze(['all', 'combat', 'physics', 'multiplayer', 'performance'])
export const LATEST_RELEASE_ID = '2026-12-22-mobile-retina-sharpness-grounded-skyline'

export const RELEASE_BUTTON_COPY = Object.freeze({
  en: { navLabel: 'Updates', buttonTitle: "What's New", latestChip: 'NEW', loadingLabel: 'Loading updates…', loadErrorLabel: 'Unable to load updates right now.' },
  'zh-HK': { navLabel: '更新', buttonTitle: '最新更新', latestChip: '新', loadingLabel: '載入最新更新中…', loadErrorLabel: '暫時未能載入更新內容。' },
  'zh-TW': { navLabel: '更新', buttonTitle: '最新更新', latestChip: '新', loadingLabel: '正在載入最新更新…', loadErrorLabel: '暫時無法載入更新內容。' },
  'zh-CN': { navLabel: '更新', buttonTitle: '最新更新', latestChip: '新', loadingLabel: '正在加载最新更新…', loadErrorLabel: '暂时无法加载更新内容。' },
  ja: { navLabel: '更新', buttonTitle: 'アップデート', latestChip: 'NEW', loadingLabel: 'アップデートを読み込み中…', loadErrorLabel: '現在アップデートを読み込めません。' },
  ko: { navLabel: '업데이트', buttonTitle: '새 소식', latestChip: 'NEW', loadingLabel: '업데이트 불러오는 중…', loadErrorLabel: '지금은 업데이트를 불러올 수 없습니다.' },
  th: { navLabel: 'อัปเดต', buttonTitle: 'มีอะไรใหม่', latestChip: 'ใหม่', loadingLabel: 'กำลังโหลดรายการอัปเดต…', loadErrorLabel: 'ไม่สามารถโหลดรายการอัปเดตได้ในขณะนี้' }
})

export function getLatestReleaseId() {
  return LATEST_RELEASE_ID
}

export function hasUnreadRelease(storedId, latestId = LATEST_RELEASE_ID) {
  return typeof storedId !== 'string' || storedId.trim() !== latestId
}

export function formatReleaseShareUrl(origin, releaseId = '', locale = '') {
  const base = String(origin || 'https://sd-gundam-studio.tomtang3.ai').replace(/\/+$/, '')
  const url = new URL(RELEASE_NOTES_PATH, base + '/')
  const code = normalizeLocale(locale)
  if (code && SUPPORTED_LOCALES.includes(code) && code !== 'en') {
    url.searchParams.set('lang', code)
  }
  if (releaseId && /^[a-z0-9-]+$/i.test(releaseId)) {
    url.hash = releaseId
  }
  return url.toString()
}

export function resolveReleaseButtonCopy(rawLocale = 'en') {
  const locale = normalizeLocale(rawLocale) || 'en'
  const ui = RELEASE_BUTTON_COPY[locale] ?? RELEASE_BUTTON_COPY.en
  return { locale, latestId: LATEST_RELEASE_ID, ui }
}

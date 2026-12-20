import { isPvp, isFlight, isClash, isRelay } from './network-admission.mjs'

export const battleModes = Object.freeze([false, true, 'clash'])
export const openWorldModes = Object.freeze(['pvp', 'flight'])
export const allModes = Object.freeze(['pvp', 'flight', false, true, 'clash'])
export const isOpenWorldMode = mode => mode === 'flight' || mode === 'pvp'

export function roomMode(room) {
  if (isPvp(room)) return 'pvp'
  if (isFlight(room)) return 'flight'
  if (isClash(room)) return 'clash'
  if (isRelay(room)) return true
  return false
}

export function preferredMode(options) {
  switch (options?.mode) {
    case 'pvp': return 'pvp'
    case 'flight': return 'flight'
    case 'clash': return 'clash'
    case 'relay': return true
    case 'deck': return false
    default: return 'pvp'
  }
}

export function selectMode(options, choice) {
  if (choice === 'flight' || choice === 'pvp' || choice === 'clash') {
    options.mode = choice
  } else if (choice === true || choice === 'relay') {
    options.mode = 'relay'
  } else {
    options.mode = 'deck'
  }
  options.modeVer = 2
  options.relay = choice === true || choice === 'relay'
  if (choice === 'clash') options.clash = true
  else delete options.clash
  return options
}

export function offlineMode(mode) {
  if (mode === 'flight' || mode === 'pvp') return 'flight'
  if (mode === 'clash') return 'clash'
  return mode === true ? 'relay' : 'practice'
}

export function publicMode(mode) {
  if (mode === 'pvp') return 'pvp'
  if (mode === 'flight') return 'flight'
  if (mode === 'clash') return 'clash'
  return mode === true ? 'relay' : 'quick'
}

export function modeName(mode, t) {
  if (mode === 'pvp') return t('Free Flight · PvP', '自由混戰 PvP')
  if (mode === 'flight') return t('Peaceful Flight', '遊覽飛行')
  if (mode === 'clash') return t('Kowloon Clash', '九龍激戰')
  return mode === true ? t('Sky relay', '維港接力') : t('Deck control', '甲板搶點')
}

export function modeShortName(mode, t) {
  if (mode === 'pvp') return t('Open World PvP', '百人混戰 PvP')
  if (mode === 'flight') return t('Peaceful Only', '純遊覽飛行')
  if (mode === 'clash') return t('Kowloon Clash', '九龍激戰')
  return mode === true ? t('Sky relay', '維港接力') : t('Deck control', '甲板搶點')
}

export function modeBadge(mode, t) {
  if (mode === 'pvp') return t('PVP · COMBAT ON', 'PVP · 可互攻')
  if (mode === 'flight') return t('PEACEFUL ONLY · NO PVP', '遊覽模式 · 純和平')
  return t('5V5 MATCH · AI FILL', '5V5 小圖對戰 · AI 補位')
}

export function modeHint(mode, t) {
  if (mode === 'pvp') return t('100-pilot Victoria Harbour PvP　·　Real pilots only (No AI)　·　3.5s respawn', '維港百人大圖自由混戰　·　全真人無 AI　·　可互相攻擊　·　3.5 秒重生')
  if (mode === 'flight') return t('Peaceful sightseeing only (No PvP)　·　Real pilots only　·　Shared destruction', '純遊覽飛行模式（不可互攻）　·　全真人無 AI　·　共享拆樓')
  if (mode === 'clash') return t('5v5 small map　·　3 min knockout　·　AI fills open seats', '5v5 小地圖　·　3 分鐘擊破戰　·　AI 自動補位')
  if (mode === true) return t('5v5 small map　·　3 aerial zones　·　AI fills open seats', '5v5 小地圖　·　3 個空中據點　·　AI 自動補位')
  return t('5v5 small map　·　3 min control　·　AI fills open seats', '5v5 小地圖　·　3 分鐘搶點　·　AI 自動補位')
}

export function modeIndex(mode) {
  if (mode === 'pvp') return 4
  if (mode === 'flight') return 3
  if (mode === 'clash') return 2
  return mode === true ? 1 : 0
}

import { isPvp, isFlight, isClash, isRelay } from './network-admission.mjs'

export const battleModes = Object.freeze([false, true, 'clash'])
export const openWorldModes = Object.freeze(['flight', 'pvp'])
export const allModes = Object.freeze(['flight', 'pvp', false, true, 'clash'])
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
    case 'flight': return 'flight'
    case 'pvp': return 'pvp'
    case 'clash': return 'clash'
    case 'relay': return true
    case 'deck': return false
    default: return 'flight'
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
  if (mode === 'flight') return 'flight'
  if (mode === 'pvp') return 'pvp'
  if (mode === 'clash') return 'clash'
  return mode === true ? 'relay' : 'quick'
}

export function modeName(mode, t) {
  if (mode === 'pvp') return t('Free flight · PvP', '自由混戰')
  if (mode === 'flight') return t('Free flight · Peaceful', '和平飛行')
  if (mode === 'clash') return t('Kowloon Clash', '九龍激戰')
  return mode === true ? t('Sky relay', '維港接力') : t('Deck control', '甲板搶點')
}

export function modeShortName(mode, t) {
  if (mode === 'pvp') return t('Open world PvP', '自由混戰')
  if (mode === 'flight') return t('Open world', '和平世界')
  if (mode === 'clash') return t('Kowloon Clash', '九龍激戰')
  return mode === true ? t('Sky relay', '維港接力') : t('Deck control', '甲板搶點')
}

export function modeHint(mode, t) {
  if (mode === 'pvp') return t('Open world PvP　·　Real pilots only　·　No AI', '公開自由混戰　·　全真人無 AI　·　3.5 秒重生')
  if (mode === 'flight') return t('Open world　·　Real pilots only　·　No AI', '公開世界　·　全真人無 AI　·　共享拆樓')
  if (mode === 'clash') return t('5v5　·　3 min knockout　·　AI fills open seats', '5v5　·　3 分鐘擊破戰　·　AI 自動補位')
  if (mode === true) return t('5v5　·　3 aerial zones　·　AI fills open seats', '5v5　·　3 個空中據點　·　AI 自動補位')
  return t('5v5　·　3 min control　·　AI fills open seats', '5v5　·　3 分鐘搶點　·　AI 自動補位')
}

export function modeIndex(mode) {
  if (mode === 'pvp') return 4
  if (mode === 'flight') return 3
  if (mode === 'clash') return 2
  return mode === true ? 1 : 0
}

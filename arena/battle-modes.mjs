import { isPvp, isFlight, isClash, isRelay } from './network-admission.mjs'

export const battleModes = Object.freeze([false, true, 'clash'])

export function roomMode(room) {
  if (isPvp(room)) return 'pvp'
  if (isFlight(room)) return 'flight'
  if (isClash(room)) return 'clash'
  if (isRelay(room)) return true
  return false
}

export function preferredMode(options) {
  if (options?.clash === true) return 'clash'
  return options?.relay === true
}

export function selectMode(options, choice) {
  options.relay = choice === true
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
  if (mode === 'clash') return 'clash'
  return mode === true ? 'relay' : 'quick'
}

export function modeName(mode, t) {
  if (mode === 'pvp') return t('Free flight · PvP', '自由混戰')
  if (mode === 'flight') return t('Free flight · Peaceful', '和平飛行')
  if (mode === 'clash') return t('Kowloon Clash', '九龍激戰')
  return mode === true ? t('Sky relay', '維港接力') : t('Deck control', '甲板搶點')
}

export function modeHint(mode, t) {
  if (mode === 'pvp') return t('Free-for-all · Respawn after each KO', '自由混戰 · 擊破後自動重生')
  if (mode === 'flight') return t('No timer · No player damage', '不限時 · 玩家互不傷害')
  if (mode === 'clash') return t('3 min knockout match　·　AI fills open seats', '3 分鐘擊破戰　·　AI 自動補位')
  if (mode === true) return t('3 aerial zones　·　AI fills open seats', '3 個空中據點　·　AI 自動補位')
  return t('3 min control　·　AI fills open seats', '3 分鐘搶點　·　AI 自動補位')
}

export function modeIndex(mode) {
  if (mode === 'clash') return 2
  return mode === true ? 1 : 0
}

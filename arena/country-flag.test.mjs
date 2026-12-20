import test from 'node:test'
import assert from 'node:assert/strict'
import {
  coloToCountry,
  normalizeCountryCode,
  countryToFlag,
  countryCodeLabel,
  countryLabel,
  playerFlagInfo,
  pingTone,
  formatPing,
  pingBars,
  pingColor
} from './country-flag.mjs'

test('countryToFlag converts ISO alpha-2 codes and Cloudflare colos into crisp flag emojis', () => {
  assert.equal(countryToFlag('HK'), '🇭🇰')
  assert.equal(countryToFlag('hk'), '🇭🇰')
  assert.equal(countryToFlag('JP'), '🇯🇵')
  assert.equal(countryToFlag('US'), '🇺🇸')
  assert.equal(countryToFlag('TW'), '🇹🇼')
  assert.equal(countryToFlag('SG'), '🇸🇬')
  assert.equal(countryToFlag('GB'), '🇬🇧')
  assert.equal(countryToFlag('KR'), '🇰🇷')
  assert.equal(countryToFlag('CA'), '🇨🇦')
  assert.equal(countryToFlag('AU'), '🇦🇺')
  assert.equal(countryToFlag('DE'), '🇩🇪')
  assert.equal(countryToFlag('FR'), '🇫🇷')

  // Cloudflare colo fallbacks
  assert.equal(coloToCountry('HKG'), 'HK')
  assert.equal(coloToCountry('NRT'), 'JP')
  assert.equal(coloToCountry('KIX'), 'JP')
  assert.equal(coloToCountry('TPE'), 'TW')
  assert.equal(coloToCountry('SIN'), 'SG')
  assert.equal(coloToCountry('LAX'), 'US')
  assert.equal(coloToCountry('SJC'), 'US')
  assert.equal(coloToCountry('SEA'), 'US')
  assert.equal(coloToCountry('LHR'), 'GB')
  assert.equal(coloToCountry('FRA'), 'DE')
  assert.equal(countryToFlag('HKG'), '🇭🇰')
  assert.equal(countryToFlag('nrt'), '🇯🇵')
  assert.equal(countryToFlag('SJC'), '🇺🇸')

  // Invalid / Cloudflare special pseudo-codes rejected cleanly
  assert.equal(normalizeCountryCode('XX'), '')
  assert.equal(normalizeCountryCode('T1'), '')
  assert.equal(normalizeCountryCode('ZZZ'), '')
  assert.equal(normalizeCountryCode(''), '')
  assert.equal(normalizeCountryCode(null), '')
  assert.equal(countryToFlag('XX'), '')
  assert.equal(countryToFlag('123'), '')
})

test('countryLabel and countryCodeLabel return bilingual human labels and ISO codes', () => {
  assert.equal(countryCodeLabel('HKG'), 'HK')
  assert.equal(countryLabel('HK', 'en'), 'Hong Kong')
  assert.equal(countryLabel('HK', 'zh-HK'), '香港')
  assert.equal(countryLabel('NRT', 'en'), 'Japan')
  assert.equal(countryLabel('NRT', 'zh-HK'), '日本')
  assert.equal(countryLabel('US', 'zh-HK'), '美國')
  // Unlisted valid ISO code still falls back cleanly to 2-letter code
  assert.equal(countryLabel('IS', 'en'), 'IS')
  assert.equal(countryToFlag('IS'), '🇮🇸')
})

test('playerFlagInfo resolves human countries, edge fallback, and clean bot badges without faking countries', () => {
  const hkPilot = playerFlagInfo({name: 'Tom', country: 'HK', bot: false}, {lang: 'en'})
  assert.equal(hkPilot.code, 'HK')
  assert.equal(hkPilot.flag, '🇭🇰')
  assert.equal(hkPilot.title, 'HK · Hong Kong')
  assert.equal(hkPilot.isBot, false)

  const fallbackPilot = playerFlagInfo({name: 'Local', bot: false}, {fallback: 'NRT', lang: 'zh-HK'})
  assert.equal(fallbackPilot.code, 'JP')
  assert.equal(fallbackPilot.flag, '🇯🇵')
  assert.equal(fallbackPilot.title, 'JP · 日本')

  const plainBot = playerFlagInfo({name: 'WingBot', bot: true}, {fallback: 'HKG', lang: 'en'})
  assert.equal(plainBot.code, '')
  assert.equal(plainBot.flag, '🤖')
  assert.equal(plainBot.label, 'AI')
  assert.equal(plainBot.isBot, true)

  const regionalBot = playerFlagInfo({name: 'JPBot', bot: true, country: 'JP'}, {lang: 'en'})
  assert.equal(regionalBot.code, 'JP')
  assert.equal(regionalBot.flag, '🇯🇵')
  assert.equal(regionalBot.isBot, true)

  const unknownHuman = playerFlagInfo({name: 'Guest', bot: false})
  assert.equal(unknownHuman.code, '')
  assert.equal(unknownHuman.flag, '')
})

test('pingTone, formatPing, pingBars, and pingColor classify FPS ping cleanly', () => {
  assert.equal(pingTone(18), 'good')
  assert.equal(pingTone(59.9), 'good')
  assert.equal(pingTone(60), 'warn')
  assert.equal(pingTone(130), 'warn')
  assert.equal(pingTone(131), 'bad')
  assert.equal(pingTone(NaN), 'none')
  assert.equal(pingTone(-5), 'none')
  assert.equal(pingTone(20, true), 'bot')

  assert.equal(formatPing(24.4, false), '24ms')
  assert.equal(formatPing(0, false), '0ms')
  assert.equal(formatPing(145.6, false), '146ms')
  assert.equal(formatPing(null, true), 'BOT')
  assert.equal(formatPing(null, false), '—')
  assert.equal(formatPing(undefined, false), '—')

  assert.equal(pingBars(22), 4)
  assert.equal(pingBars(65), 3)
  assert.equal(pingBars(120), 2)
  assert.equal(pingBars(210), 1)
  assert.equal(pingBars(null), 0)
  assert.equal(pingBars(20, true), 0)

  assert.equal(pingColor('good'), '#5ef2a6')
  assert.equal(pingColor('warn'), '#ffd166')
  assert.equal(pingColor('bad'), '#ff6b78')
})

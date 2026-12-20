import {isZhLocale, normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'

// Country/region flag emoji, edge colo fallback, and FPS ping helpers.
// Pure DOM-free module safe for browser, Worker, and Node unit tests.

const INVALID_CODES = new Set(['XX', 'T1', 'A1', 'A2', 'O1', 'ZZ'])

// Cloudflare edge IATA colo -> ISO 3166-1 alpha-2 country code.
const COLO_COUNTRY = Object.freeze({
  // East & Southeast Asia
  HKG: 'HK', MFM: 'MO', TPE: 'TW', KHH: 'TW',
  NRT: 'JP', HND: 'JP', KIX: 'JP', FUK: 'JP', OKA: 'JP', NGO: 'JP',
  ICN: 'KR', GMP: 'KR', PUS: 'KR',
  SIN: 'SG', KUL: 'MY', JHB: 'MY', BKK: 'TH', CNX: 'TH',
  MNL: 'PH', CEB: 'PH', CGK: 'ID', DPS: 'ID', SGN: 'VN', HAN: 'VN', DAD: 'VN',
  PNH: 'KH', VTE: 'LA', RGN: 'MM', BWN: 'BN',
  PVG: 'CN', SHA: 'CN', PEK: 'CN', CAN: 'CN', SZX: 'CN', CTU: 'CN',
  // South Asia & Oceania
  BOM: 'IN', DEL: 'IN', MAA: 'IN', BLR: 'IN', HYD: 'IN', CCU: 'IN',
  CMB: 'LK', DAC: 'BD', KTM: 'NP', KHI: 'PK', ISB: 'PK',
  SYD: 'AU', MEL: 'AU', BNE: 'AU', PER: 'AU', ADL: 'AU', CBR: 'AU', HBA: 'AU',
  AKL: 'NZ', CHC: 'NZ', WLG: 'NZ',
  // North America
  LAX: 'US', SJC: 'US', SFO: 'US', SEA: 'US', PDX: 'US', PHX: 'US', LAS: 'US',
  SLC: 'US', DEN: 'US', SAN: 'US', HNL: 'US', SMF: 'US',
  IAD: 'US', EWR: 'US', JFK: 'US', ORD: 'US', MIA: 'US', BOS: 'US', ATL: 'US',
  DFW: 'US', IAH: 'US', MSP: 'US', DTW: 'US', CLT: 'US', PHL: 'US', BNA: 'US',
  AUS: 'US', MCI: 'US', STL: 'US', RDU: 'US', TPA: 'US', MCO: 'US',
  YVR: 'CA', YYZ: 'CA', YUL: 'CA', YYC: 'CA', YOW: 'CA', YWG: 'CA', YHZ: 'CA',
  MEX: 'MX', GDL: 'MX', MTY: 'MX', QRO: 'MX',
  // South America
  GRU: 'BR', GIG: 'BR', BSB: 'BR', FOR: 'BR', POA: 'BR', CWB: 'BR',
  EZE: 'AR', SCL: 'CL', BOG: 'CO', LIM: 'PE', UIO: 'EC', MVD: 'UY',
  // Europe
  LHR: 'GB', LGW: 'GB', MAN: 'GB', EDI: 'GB',
  CDG: 'FR', MRS: 'FR', LYS: 'FR',
  FRA: 'DE', MUC: 'DE', DUS: 'DE', HAM: 'DE', BER: 'DE', TXL: 'DE', STR: 'DE',
  AMS: 'NL', DUB: 'IE', MAD: 'ES', BCN: 'ES', FCO: 'IT', MXP: 'IT', PMF: 'IT',
  ZRH: 'CH', GVA: 'CH', ARN: 'SE', GOT: 'SE', WAW: 'PL',
  CPH: 'DK', OSL: 'NO', HEL: 'FI', VIE: 'AT', BRU: 'BE', LIS: 'PT',
  PRG: 'CZ', BUD: 'HU', OTP: 'RO', SOF: 'BG', ATH: 'GR', KBP: 'UA', IST: 'TR',
  // Middle East & Africa
  DXB: 'AE', AUH: 'AE', DOH: 'QA', RUH: 'SA', JED: 'SA', DMM: 'SA',
  BAH: 'BH', KWI: 'KW', MCT: 'OM', TLV: 'IL', AMM: 'JO', CAI: 'EG',
  JNB: 'ZA', CPT: 'ZA', DUR: 'ZA', LOS: 'NG', NBO: 'KE', CMN: 'MA'
})

// Bilingual human names for popular regions; other valid ISO codes fall back to the 2-letter code.
const COUNTRY_NAMES = Object.freeze({
  HK: ['Hong Kong', '香港'],
  MO: ['Macau', '澳門'],
  TW: ['Taiwan', '台灣'],
  JP: ['Japan', '日本'],
  KR: ['South Korea', '韓國'],
  SG: ['Singapore', '新加坡'],
  MY: ['Malaysia', '馬來西亞'],
  TH: ['Thailand', '泰國'],
  PH: ['Philippines', '菲律賓'],
  ID: ['Indonesia', '印尼'],
  VN: ['Vietnam', '越南'],
  CN: ['China', '中國'],
  IN: ['India', '印度'],
  AU: ['Australia', '澳洲'],
  NZ: ['New Zealand', '紐西蘭'],
  US: ['United States', '美國'],
  CA: ['Canada', '加拿大'],
  MX: ['Mexico', '墨西哥'],
  BR: ['Brazil', '巴西'],
  AR: ['Argentina', '阿根廷'],
  CL: ['Chile', '智利'],
  GB: ['United Kingdom', '英國'],
  FR: ['France', '法國'],
  DE: ['Germany', '德國'],
  NL: ['Netherlands', '荷蘭'],
  IE: ['Ireland', '愛爾蘭'],
  ES: ['Spain', '西班牙'],
  IT: ['Italy', '意大利'],
  CH: ['Switzerland', '瑞士'],
  SE: ['Sweden', '瑞典'],
  NO: ['Norway', '挪威'],
  DK: ['Denmark', '丹麥'],
  FI: ['Finland', '芬蘭'],
  PL: ['Poland', '波蘭'],
  AT: ['Austria', '奧地利'],
  BE: ['Belgium', '比利時'],
  PT: ['Portugal', '葡萄牙'],
  TR: ['Turkey', '土耳其'],
  AE: ['UAE', '阿聯酋'],
  SA: ['Saudi Arabia', '沙地阿拉伯'],
  ZA: ['South Africa', '南非']
})

const PING_COLORS = Object.freeze({
  good: '#5ef2a6',
  warn: '#ffd166',
  bad: '#ff6b78',
  bot: 'rgba(196,216,232,0.56)',
  none: 'rgba(196,216,232,0.48)'
})

/**
 * Resolve a Cloudflare 3-letter IATA colo (e.g. 'HKG', 'NRT', 'LAX') into a 2-letter ISO country code.
 */
export function coloToCountry(colo) {
  if (typeof colo !== 'string') return ''
  const upper = colo.trim().toUpperCase()
  if (upper.length !== 3) return ''
  return Object.hasOwn(COLO_COUNTRY, upper) ? COLO_COUNTRY[upper] : ''
}

/**
 * Normalize an ISO 3166-1 alpha-2 country code OR a 3-letter Cloudflare colo into an uppercase 2-letter ISO code.
 */
export function normalizeCountryCode(input) {
  if (typeof input !== 'string') return ''
  const upper = input.trim().toUpperCase()
  if (!upper) return ''
  if (/^[A-Z]{2}$/.test(upper)) {
    return INVALID_CODES.has(upper) ? '' : upper
  }
  if (/^[A-Z]{3}$/.test(upper)) {
    return coloToCountry(upper)
  }
  return ''
}

/**
 * Convert a 2-letter ISO country code (or 3-letter Cloudflare colo) into a flag emoji (e.g. 'HK' -> '🇭🇰').
 */
export function countryToFlag(codeOrColo) {
  const code = normalizeCountryCode(codeOrColo)
  if (!code) return ''
  const a = 0x1F1E6 + (code.charCodeAt(0) - 65)
  const b = 0x1F1E6 + (code.charCodeAt(1) - 65)
  return String.fromCodePoint(a, b)
}

/**
 * Return the uppercase 2-letter ISO code label (e.g. 'HK', 'JP', 'US') or ''.
 */
export function countryCodeLabel(codeOrColo) {
  return normalizeCountryCode(codeOrColo)
}

/**
 * Return a localized human country/region label (e.g. 'Hong Kong' / '香港'), falling back to the 2-letter ISO code.
 */
export function countryLabel(codeOrColo, lang = 'en') {
  const code = normalizeCountryCode(codeOrColo)
  if (!code) return ''
  if (Object.hasOwn(COUNTRY_NAMES, code)) {
    const loc = normalizeLocale(lang) || 'en'
    return isZhLocale(loc) ? translate(COUNTRY_NAMES[code][0], COUNTRY_NAMES[code][1], loc) : COUNTRY_NAMES[code][0]
  }
  return code
}

/**
 * Resolve flag, region code, and tooltip label for a player object.
 * Bots without an explicit region get a crisp 🤖 badge instead of a fake country.
 */
export function playerFlagInfo(player, {fallback = '', lang = 'en'} = {}) {
  const isBot = Boolean(player?.bot)
  const raw = player?.country || player?.regionCode || player?.colo || player?.edge || player?.edgeColo || ''
  const code = normalizeCountryCode(raw) || (!isBot ? normalizeCountryCode(fallback) : '')
  if (code) {
    const flag = countryToFlag(code)
    const label = countryLabel(code, lang)
    const title = label && label !== code ? `${code} · ${label}` : code
    return {code, flag, label, title, isBot}
  }
  if (isBot) {
    return {
      code: '',
      flag: '🤖',
      label: 'AI',
      title: translate('AI Pilot', 'AI 機師', lang),
      isBot: true
    }
  }
  return {code: '', flag: '', label: '', title: '', isBot: false}
}

/**
 * Classify ping latency into FPS-style tone buckets:
 *   'good' (<60ms), 'warn' (60..130ms), 'bad' (>130ms), 'bot', or 'none'.
 */
export function pingTone(pingMs, isBot = false) {
  if (isBot) return 'bot'
  if (!Number.isFinite(pingMs) || pingMs < 0) return 'none'
  if (pingMs < 60) return 'good'
  if (pingMs <= 130) return 'warn'
  return 'bad'
}

/**
 * Format a pilot's ping for Tab table / mini-roster display (e.g. '24ms', 'BOT', '—').
 */
export function formatPing(pingMs, isBot = false) {
  if (isBot) return 'BOT'
  if (!Number.isFinite(pingMs) || pingMs < 0) return '—'
  const rounded = Math.min(9999, Math.round(pingMs))
  return `${rounded}ms`
}

/**
 * Map ping latency into 0..4 signal strength bars for FPS scoreboard indicators.
 */
export function pingBars(pingMs, isBot = false) {
  if (isBot || !Number.isFinite(pingMs) || pingMs < 0) return 0
  if (pingMs < 40) return 4
  if (pingMs < 80) return 3
  if (pingMs <= 130) return 2
  return 1
}

/**
 * Return the semantic Liquid Glass color for a ping tone.
 */
export function pingColor(tone) {
  return Object.hasOwn(PING_COLORS, tone) ? PING_COLORS[tone] : PING_COLORS.none
}

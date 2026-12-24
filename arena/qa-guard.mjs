import { hash } from './auth-digest.mjs'

const QA_COOKIE_MAX_AGE = 365 * 24 * 60 * 60
const AUTOMATION_UA_RE = /HeadlessChrome|Playwright|Puppeteer|PhantomJS|Selenium|WebDriver/i
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i

export function qaCookieName(site) {
  return site?.local ? 'Pilot-QA-local' : '__Host-Pilot-QA'
}

export function qaCookieHeader(site, enabled) {
  const name = qaCookieName(site)
  const val = enabled ? '1' : ''
  const ttl = enabled ? QA_COOKIE_MAX_AGE : 0
  return `${name}=${val}; Max-Age=${ttl}; Path=/; HttpOnly; SameSite=Lax${site?.local ? '' : '; Secure'}`
}

export function hasQaCookie(request, site) {
  const raw = request?.headers?.get?.('Cookie')
  if (!raw || raw.length > 16384) return false
  const target = qaCookieName(site)
  for (const part of raw.split(';')) {
    const item = part.trim()
    const eq = item.indexOf('=')
    if (eq <= 0) continue
    const name = item.slice(0, eq).trim()
    if (name !== target) continue
    return item.slice(eq + 1).trim() === '1'
  }
  return false
}

export function isAutomationUserAgent(ua = '') {
  return AUTOMATION_UA_RE.test(String(ua || ''))
}

export async function isQaIpHash(clientIp, env) {
  const rawList = typeof env?.ANALYTICS_QA_IP_HASHES === 'string' ? env.ANALYTICS_QA_IP_HASHES.trim() : ''
  if (!rawList) return false
  const ip = typeof clientIp === 'string' ? clientIp.trim() : ''
  if (!ip || ip === 'local' || ip === 'unknown') return false
  const allowed = new Set(
    rawList.split(/[\s,]+/).map(s => s.trim().toLowerCase()).filter(s => SHA256_HEX_RE.test(s))
  )
  if (allowed.size === 0) return false
  const digest = (await hash('qa-ip:' + ip)).toLowerCase()
  return allowed.has(digest)
}

export async function isServerQaRequest(request, site, env, clientIp, { ignoreCookie = false } = {}) {
  if (!ignoreCookie && hasQaCookie(request, site)) return true
  if (isAutomationUserAgent(request?.headers?.get?.('User-Agent') || '')) return true
  return isQaIpHash(clientIp, env)
}

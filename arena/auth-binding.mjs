import { hash } from './auth-digest.mjs'

// A private signal for detecting a changed login between UI and WS. Neither
// the edge nor the account object accepts it as proof of identity.
const DOMAIN = 'session-tag:v1:'
const DIGEST_RE = /^[0-9a-f]{64}$/
const TAG_RE = /^[0-9a-f]{32}$/

export function validTag(tag) {
  return typeof tag === 'string' && TAG_RE.test(tag)
}

export async function sessionTag(sessionDigest) {
  if (typeof sessionDigest !== 'string' || !DIGEST_RE.test(sessionDigest)) {
    throw new TypeError('Invalid session digest')
  }
  const raw = await hash(`${DOMAIN}${sessionDigest}`)
  const out = typeof raw === 'string' ? raw.toLowerCase() : ''
  if (!DIGEST_RE.test(out)) throw new Error('Invalid hash output')
  return out.slice(0, 32)
}

export function sameLogin(expected, actual) {
  if (expected === undefined) return actual === undefined || validTag(actual)
  if (!validTag(expected) || !validTag(actual)) return false
  let diff = 0
  for (let i = 0; i < 32; i++) diff |= expected.charCodeAt(i) ^ actual.charCodeAt(i)
  return diff === 0
}

import { protocol, parseHello } from './network-wire.mjs'

// Exact comparison rejects duplicate, unknown and encoded parameters.
const joins = [0,1,2].map(role => '?v=' + protocol + '&role=' + role)
const openJoins = new Map()
const regionHints = ['', 'apac', 'wnam', 'enam', 'weur']
for (const role of [0, 1, 2]) {
  for (const region of regionHints) {
    const suffix = region ? '&r=' + region : ''
    openJoins.set('?v=' + protocol + '&role=' + role + '&ow=1' + suffix, {role, openWorld: true, region, slot: null})
    if (region) {
      for (let slot = 0; slot < 8; slot++) {
        openJoins.set(
          '?v=' + protocol + '&role=' + role + '&ow=1&r=' + region + '&s=' + slot,
          {role, openWorld: true, region, slot}
        )
      }
    }
  }
}

export function parseJoin(url, allowOpenWorld = false) {
  if (!url.search) return url.href.includes('?') ? false : null
  const role = joins.indexOf(url.search)
  if (role !== -1) return {role, openWorld: false, region: '', slot: null}
  if (allowOpenWorld) {
    const open = openJoins.get(url.search)
    if (open) return open
  }
  return false
}

export function ingressColo(raw) {
  return typeof raw === 'string' && /^[A-Z]{3}$/.test(raw) ? raw : null
}

export function firstEcho(session, value) {
  const expected = session.echo
  session.echo = null
  return expected != null && parseHello(value)?.role === expected
}

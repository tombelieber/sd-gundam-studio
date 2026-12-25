import { protocol, parseHello } from './network-wire.mjs'

// Exact comparison rejects duplicate, unknown and encoded parameters.
const joins = new Map()
const openJoins = new Map()
const regionHints = ['', 'apac', 'wnam', 'enam', 'weur']
for (const role of [0, 1, 2]) {
  joins.set('?v=' + protocol + '&role=' + role, {role, openWorld: false, region: '', slot: null, reconnect: false})
  joins.set('?v=' + protocol + '&role=' + role + '&reconnect=1', {role, openWorld: false, region: '', slot: null, reconnect: true})
  for (const region of regionHints) {
    const suffix = region ? '&r=' + region : ''
    openJoins.set('?v=' + protocol + '&role=' + role + '&ow=1' + suffix, {role, openWorld: true, region, slot: null, reconnect: false})
    openJoins.set('?v=' + protocol + '&role=' + role + '&ow=1' + suffix + '&reconnect=1', {role, openWorld: true, region, slot: null, reconnect: true})
    if (region) {
      for (let slot = 0; slot < 8; slot++) {
        openJoins.set(
          '?v=' + protocol + '&role=' + role + '&ow=1&r=' + region + '&s=' + slot,
          {role, openWorld: true, region, slot, reconnect: false}
        )
        openJoins.set(
          '?v=' + protocol + '&role=' + role + '&ow=1&r=' + region + '&s=' + slot + '&reconnect=1',
          {role, openWorld: true, region, slot, reconnect: true}
        )
      }
    }
  }
}

export function parseJoin(url, allowOpenWorld = false) {
  if (!url.search) return url.href.includes('?') ? false : null
  const std = joins.get(url.search)
  if (std) return std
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

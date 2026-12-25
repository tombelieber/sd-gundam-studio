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

const UNIT_SUFFIX_RE = /^(.*)&u=(0|[1-9][0-9]{0,4})$/

export function parseJoin(url, allowOpenWorld = false) {
  if (!url.search) return url.href.includes('?') ? false : null
  let search = url.search
  let hasReconnect = false
  if (search.endsWith('&reconnect=1')) {
    search = search.slice(0, -12)
    hasReconnect = true
  }
  let hasUnit = false
  let unit = 0
  if (search.includes('&u=')) {
    const match = UNIT_SUFFIX_RE.exec(search)
    if (!match) return false
    const parsedUnit = Number(match[2])
    if (!Number.isInteger(parsedUnit) || parsedUnit < 0 || parsedUnit > 65535) return false
    search = match[1]
    unit = parsedUnit
    hasUnit = true
  }
  if (hasReconnect) search += '&reconnect=1'
  const std = joins.get(search)
  if (std) {
    return hasUnit ? {...std, unit} : std
  }
  if (allowOpenWorld) {
    const open = openJoins.get(search)
    if (open) return hasUnit ? {...open, unit} : open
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

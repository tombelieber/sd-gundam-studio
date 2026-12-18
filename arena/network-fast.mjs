import { protocol, parseHello } from './network-wire.mjs'

// Exact comparison rejects duplicate, unknown and encoded parameters.
const joins = [0,1,2].map(role => '?v=' + protocol + '&role=' + role)

export function parseJoin(url) {
  if (!url.search) return url.href.includes('?') ? false : null
  const role = joins.indexOf(url.search)
  return role === -1 ? false : {role}
}

export function ingressColo(raw) {
  return typeof raw === 'string' && /^[A-Z]{3}$/.test(raw) ? raw : null
}

export function firstEcho(session, value) {
  const expected = session.echo
  session.echo = null
  return expected != null && parseHello(value)?.role === expected
}

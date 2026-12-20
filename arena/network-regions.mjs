import {isPublicRoom, regionalIndex, validRoom} from './network-admission.mjs'

// The index is part of the immutable invite format. Never reorder it.
// Link affinity depends only on the link. Joining from a different edge
// must not route a friend into a separate match or displace a live room.
const areas = ['apac', 'wnam', 'enam', 'weur']
const pools = [[0, 1, 2, 3], [4, 5], [6], [7]]
const proximity = [[0, 1, 2, 3], [1, 2, 0, 3], [2, 1, 3, 0], [3, 2, 1, 0]]

export function regionPrefix(region) {
  const i = areas.indexOf(region)
  return i < 0 ? '' : 'r' + i + '-'
}

// Only a regional invite fixes a known preference. A public queue can
// overflow to another region, and legacy room names carry no route marker.
export function inviteRegion(room) {
  return areas[regionalIndex(room)] ?? ''
}

// Use only the Worker-supplied cf object, never a query parameter or header.
// Prefer a known ingress over geolocation when a network takes a detour.
export function preferredRegion(cf) {
  const colo = cf?.colo
  if (/^(LAX|SEA|SJC|SFO|PDX|PHX|LAS|SLC|YVR|DEN|SAN|HNL)$/.test(colo)) return 'wnam'
  if (/^(IAD|EWR|JFK|ORD|MIA|BOS|YUL|YYZ|ATL|DFW|IAH|GRU)$/.test(colo)) return 'enam'
  if (/^(LHR|LGW|CDG|FRA|AMS|DUB|MAN|MAD|FCO|ZRH|ARN|WAW)$/.test(colo)) return 'weur'
  if (/^(HKG|TPE|SIN|NRT|KIX|ICN|MNL|SYD|MEL|BOM|BKK)$/.test(colo)) return 'apac'
  switch (cf?.continent) {
    case 'EU': case 'AF': return 'weur'
    case 'NA': return Number(cf?.longitude) < -105 ? 'wnam' : 'enam'
    case 'SA': return 'enam'
    default: return 'apac'
  }
}

export const regions = Object.freeze(['apac', 'wnam', 'enam', 'weur'])
export const validRegion = region => typeof region === 'string' && regions.includes(region)

const COLO_COUNTRY = Object.freeze({
  // APAC
  HKG: 'HK', MFM: 'MO', TPE: 'TW', KHH: 'TW',
  NRT: 'JP', HND: 'JP', KIX: 'JP', OKA: 'JP', FUK: 'JP',
  ICN: 'KR', SIN: 'SG', KUL: 'MY', BKK: 'TH', MNL: 'PH',
  CGK: 'ID', SGN: 'VN', HAN: 'VN',
  SYD: 'AU', MEL: 'AU', BNE: 'AU', PER: 'AU', AKL: 'NZ',
  BOM: 'IN', DEL: 'IN', MAA: 'IN', BLR: 'IN',
  PVG: 'CN', PEK: 'CN', CAN: 'CN', SZX: 'CN',
  // North America
  LAX: 'US', SEA: 'US', SJC: 'US', SFO: 'US', PDX: 'US', PHX: 'US',
  LAS: 'US', SLC: 'US', DEN: 'US', SAN: 'US', HNL: 'US',
  IAD: 'US', EWR: 'US', JFK: 'US', ORD: 'US', MIA: 'US', BOS: 'US',
  ATL: 'US', DFW: 'US', IAH: 'US',
  YVR: 'CA', YYZ: 'CA', YUL: 'CA', YOW: 'CA', MEX: 'MX',
  // South America
  GRU: 'BR', GIG: 'BR', EZE: 'AR', SCL: 'CL', BOG: 'CO',
  // Europe & Middle East & Africa
  LHR: 'GB', LGW: 'GB', MAN: 'GB', EDI: 'GB', DUB: 'IE',
  CDG: 'FR', MRS: 'FR', FRA: 'DE', MUC: 'DE', HAM: 'DE', BER: 'DE',
  AMS: 'NL', BRU: 'BE', MAD: 'ES', BCN: 'ES', LIS: 'PT',
  FCO: 'IT', MXP: 'IT', ZRH: 'CH', VIE: 'AT',
  ARN: 'SE', CPH: 'DK', OSL: 'NO', HEL: 'FI',
  WAW: 'PL', PRG: 'CZ', IST: 'TR', DXB: 'AE', JNB: 'ZA'
})

export function normalizeCountry(code) {
  if (typeof code !== 'string') return ''
  const clean = code.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(clean) || clean === 'XX' || clean === 'T1') return ''
  return clean
}

export function coloToCountry(colo) {
  if (typeof colo !== 'string') return ''
  const key = colo.trim().toUpperCase()
  return Object.hasOwn(COLO_COUNTRY, key) ? COLO_COUNTRY[key] : ''
}

export function resolveCountry(cf, fallbackColo, defaultCountry = 'HK') {
  return normalizeCountry(cf?.country) ||
    coloToCountry(cf?.colo) ||
    coloToCountry(fallbackColo) ||
    defaultCountry
}

export function publicShards(room, region, count = 2, openWorld = false) {
  const area = areas.indexOf(region)
  if (!isPublicRoom(room) || area < 0) throw Error('Invalid queue')
  // Keep free flight inside the local region even when every world fills.
  if (room === 'flight' || room === 'pvp') {
    const n = Math.max(2, Math.min(8, Math.floor(count) || 2))
    const prefix = openWorld || n > 2 ? 'v3/' : 'v2/'
    return Array.from({ length: n }, (_, slot) => prefix + room + '/' + slot + '/' + area)
  }
  const order = proximity[area]
  // Relay and Clash occupy separate named matches in each two-slot
  // regional shard. Existing session revocation keys stay valid on rollback.
  if (room === 'relay' || room === 'clash') return order.map(i => 'v2/relay/' + i)
  return order.flatMap(i => pools[i]).map(i => 'v2/public/' + i)
}

export function publicShardAt(room, region, slot, count = 2, openWorld = false) {
  const area = areas.indexOf(region)
  const n = Math.max(2, Math.min(8, Math.floor(count) || 2))
  const prefix = openWorld || n > 2 ? 'v3/' : 'v2/'
  if ((room !== 'flight' && room !== 'pvp') || area < 0 || !Number.isInteger(slot) || slot < 0 || slot >= n) {
    throw Error('Invalid public shard')
  }
  return prefix + room + '/' + slot + '/' + area
}

export function parsePublicShard(key) {
  if (typeof key !== 'string') return null
  const ow = /^(v[23])\/(flight|pvp)\/([0-7])\/([0-3])$/.exec(key)
  if (ow) {
    const slot = Number(ow[3])
    if (ow[1] === 'v2' && slot > 1) return null
    return {version: ow[1], kind: ow[2], slot, region: areas[Number(ow[4])]}
  }
  const pub = /^v2\/public\/([0-7])$/.exec(key)
  if (pub) {
    const idx = Number(pub[1])
    const areaIdx = pools.findIndex(group => group.includes(idx))
    return {version: 'v2', kind: 'quick', slot: pools[areaIdx].indexOf(idx), region: areas[areaIdx]}
  }
  const rel = /^v2\/relay\/([0-3])$/.exec(key)
  if (rel) {
    return {version: 'v2', kind: 'relay', slot: 0, region: areas[Number(rel[1])]}
  }
  return null
}

export async function roomShard(room) {
  if (!validRoom(room) || isPublicRoom(room)) throw Error('Invalid invite')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(room))
  const byte = new Uint8Array(digest)[0]
  const index = regionalIndex(room)
  if (index < 0) return 'invite/' + byte % 8
  const group = pools[index]
  return 'v2/invite/' + group[byte % group.length]
}

const roomKey = /^(?:v2\/)?(?:(?:invite|public)\/[0-7]|relay\/[0-3])$/
const flightKey = /^v2\/(?:flight|pvp)\/[01]\/[0-3]$/
const openWorldKey = /^v3\/(?:flight|pvp)\/[0-7]\/[0-3]$/
export const validShard = key => typeof key === 'string' && (roomKey.test(key) || flightKey.test(key) || openWorldKey.test(key))
export const validFlightShard = (mode, key) =>
  (mode === 'flight' || mode === 'pvp') && typeof key === 'string' &&
  (flightKey.test(key) || openWorldKey.test(key)) && (key.startsWith('v2/' + mode + '/') || key.startsWith('v3/' + mode + '/'))

export function hintForKey(key) {
  if (!validShard(key)) throw Error('Invalid shard')
  if (!key.startsWith('v2/') && !key.startsWith('v3/')) return 'apac'
  const i = Number(key.at(-1))
  return areas[(flightKey.test(key) || openWorldKey.test(key) || key.startsWith('v2/relay/')) ? i : pools.findIndex(group => group.includes(i))]
}

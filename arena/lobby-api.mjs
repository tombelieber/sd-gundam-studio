import {checkSite, HttpError, reply} from './auth-scope.mjs'
import {isPublicRoom} from './network-admission.mjs'
import {parsePublicShard, preferredRegion, validShard} from './network-regions.mjs'
import {sandboxLimits} from './world-config.mjs'
import {callDoWithRetry} from './do-retry.mjs'
import {mergeWarmLobbyRooms} from './openworld-roster.mjs'

const LOBBY_RETRY_DELAYS_MS = [150, 400]

export function accountsStubForOrigin(env, origin) {
  const ns = env?.PILOTS
  if (!ns) return null
  return ns.get(ns.idFromName('accounts/' + origin), {locationHint: 'apac'})
}

export async function fetchActivePublicRooms(env, origin, options = null) {
  if (!env?.PILOTS) return null
  try {
    return await callDoWithRetry(
      () => accountsStubForOrigin(env, origin),
      stub => (stub && typeof stub.listPublicRooms === 'function' ? stub.listPublicRooms() : null),
      {
        delays: options?.retryDelays ?? LOBBY_RETRY_DELAYS_MS,
        sleep: options?.sleep
      }
    )
  } catch {
    return null
  }
}

export function formatPublicLobbyRooms(rawRooms, yourRegion = 'apac') {
  const list = Array.isArray(rawRooms) ? rawRooms : []
  const formatted = []
  const byMode = {
    pvp: {rooms: 0, players: 0},
    flight: {rooms: 0, players: 0},
    match: {rooms: 0, players: 0}
  }
  let totalPlayers = 0

  for (const r of list) {
    if (!r || !isPublicRoom(r.room) || !validShard(r.shard)) continue
    const players = Math.max(0, Math.floor(Number(r.players) || 0))
    if (players <= 0) continue
    const parsed = parsePublicShard(r.shard)
    if (!parsed) continue
    const slotIndex = parsed.slot
    const region = parsed.region || r.region || 'apac'
    const mode = r.room === 'pvp' ? 'pvp'
      : r.room === 'flight' ? 'flight'
      : r.room === 'clash' ? 'clash'
      : r.room === 'relay' ? 'relay'
      : 'deck'
    const softCap = Math.max(1, Math.floor(Number(r.softCap) || 10))
    const hardCap = Math.max(softCap, Math.floor(Number(r.hardCap) || softCap))
    const damagePct = Math.max(0, Math.min(100, Math.floor(Number(r.damagePct) || 0)))

    totalPlayers += players
    if (mode === 'pvp') {
      byMode.pvp.rooms++
      byMode.pvp.players += players
    } else if (mode === 'flight') {
      byMode.flight.rooms++
      byMode.flight.players += players
    } else {
      byMode.match.rooms++
      byMode.match.players += players
    }

    formatted.push({
      id: `${r.room}-${region}-${slotIndex}`,
      shard: r.shard,
      room: r.room,
      mode,
      region,
      slotIndex,
      slot: slotIndex + 1,
      players,
      softCap,
      hardCap,
      damagePct,
      updated: Number(r.updated) || 0
    })
  }

  formatted.sort((a, b) => {
    const aOpen = a.mode === 'pvp' || a.mode === 'flight' ? 1 : 0
    const bOpen = b.mode === 'pvp' || b.mode === 'flight' ? 1 : 0
    if (bOpen !== aOpen) return bOpen - aOpen
    if (b.players !== a.players) return b.players - a.players
    const aLocal = a.region === yourRegion ? 1 : 0
    const bLocal = b.region === yourRegion ? 1 : 0
    if (bLocal !== aLocal) return bLocal - aLocal
    if (a.mode !== b.mode) return a.mode === 'pvp' ? -1 : b.mode === 'pvp' ? 1 : a.mode.localeCompare(b.mode)
    return a.slotIndex - b.slotIndex
  })

  return {rooms: formatted, totalPlayers, activeRooms: formatted.length, byMode}
}

export async function lobbyRoomsRequest(request, env) {
  if (request.method !== 'GET' || request.headers.has('Upgrade')) {
    return new Response('Method not allowed', {status: 405, headers: {'Cache-Control': 'no-store'}})
  }
  const fetchSite = request.headers.get('Sec-Fetch-Site')
  if (fetchSite && fetchSite !== 'same-origin') {
    return new Response('Forbidden', {status: 403, headers: {'Cache-Control': 'no-store'}})
  }
  let site
  try {
    site = checkSite(request, 'GET', env)
  } catch (err) {
    if (err instanceof HttpError) return reply({error: 'invalid'}, err.status)
    return reply({error: 'unavailable'}, 503)
  }
  if (site.url.search) return reply({error: 'invalid'}, 400)

  const yourRegion = preferredRegion(request.cf)
  const pvpLimits = sandboxLimits('pvp', env)
  const flightLimits = sandboxLimits('flight', env)
  const data = await fetchActivePublicRooms(env, site.url.origin)
  const mergedRooms = mergeWarmLobbyRooms({
    rawRooms: data?.rooms ?? [],
    yourRegion,
    pvpLimits,
    flightLimits,
    env,
    maintenance: data?.maintenance ?? null,
    pauseMatchmaking: !!data?.pauseMatchmaking,
    pausePvp: !!data?.pausePvp,
    now: Date.now()
  })
  const summary = formatPublicLobbyRooms(mergedRooms, yourRegion)

  return reply({
    ...summary,
    yourRegion,
    openWorldCap: {
      pvp: {soft: pvpLimits.soft, hard: pvpLimits.hard, maxShards: pvpLimits.maxShards},
      flight: {soft: flightLimits.soft, hard: flightLimits.hard, maxShards: flightLimits.maxShards}
    },
    maintenance: data?.maintenance ?? {enabled: false, message: ''},
    pauseMatchmaking: !!data?.pauseMatchmaking,
    pausePvp: !!data?.pausePvp,
    updatedAt: data?.updatedAt ?? Date.now()
  })
}

import { preferredRegion, roomShard, publicShards, hintForKey, validRegion } from './network-regions.mjs'
import { isClash, isFlight, isFollow, isPublicRoom } from './network-admission.mjs'
import { sandboxLimits } from './world-config.mjs'
import { followEntry, roomEntry } from './auth.mjs'
import { parseJoin } from './network-fast.mjs'

const MAX_RETRY_MS = 5000

// Only creation can influence placement. Let a Hong Kong edge ask for
// nearby compute on first use of a new APAC shard. Legacy IDs stay intact.
export function roomStub(request, env, key) {
  const hint = hintForKey(key)
  const id = env.ROOMS.idFromName(key)
  if (hint === 'apac' && (key.startsWith('v2/') || key.startsWith('v3/')) && request?.cf?.colo === 'HKG') {
    return env.ROOMS.get(id)
  }
  return env.ROOMS.get(id, {locationHint: hint})
}

export function probeStub(request, env, region) {
  if (!validRegion(region)) throw Error('Invalid region')
  const id = env.ROOMS.idFromName('probe/' + region)
  if (region === 'apac' && request?.cf?.colo === 'HKG') return env.ROOMS.get(id)
  return env.ROOMS.get(id, {locationHint: region})
}

export async function route(request, env, room, rejected) {
  const url = new URL(request.url)
  const flight = isFlight(room)
  const parsed = parseJoin(url, flight)

  // Follow a friend to their exact public world without ever swapping shards.
  if (isFollow(room)) {
    const resolved = await followEntry(request, env, room)
    if (resolved instanceof Response) return resolved
    if (resolved.error) return rejected('World invite expired')
    if (parsed === false) return new Response(null, { status: 400 })
    let res
    try {
      res = await roomStub(request, env, resolved.shard).fetch(resolved.entry)
    } catch {
      console.warn({event: 'room_route_failed', kind: 'follow'})
      return rejected('Server busy. Try again.')
    }
    if (res.status === 423) return rejected('Already playing')
    if (res.status === 409) return rejected('Room full')
    if (res.status === 429) return rejected('Friend rooms are busy. Try again.')
    if (res.status >= 500) return rejected('Server busy. Try again.')
    return res
  }

  const isPublic = isPublicRoom(room)
  const limits = sandboxLimits(room, env)
  const region = isPublic && flight && parsed && parsed.openWorld && validRegion(parsed.region)
    ? parsed.region
    : preferredRegion(request.cf)
  const keys = isPublic
    ? (flight ? publicShards(room, region, limits.maxShards, limits.openWorld) : publicShards(room, region))
    : [await roomShard(room)]
  const deadline = Date.now() + MAX_RETRY_MS
  let attempt = 0
  const softFull = []

  const tryShard = async (key, admission) => {
    const opts = isPublic && flight
      ? { followRoom: room, admission, ...(room === 'flight' && { allowGuest: true }) }
      : undefined
    const entry = opts ? await roomEntry(request, env, key, opts) : await roomEntry(request, env, key)
    if (entry instanceof Response) return entry
    const join = parseJoin(new URL(entry.url), flight)
    if (join === false || (join === null && isClash(room))) {
      return new Response(null, { status: 400 })
    }
    try {
      return await roomStub(request, env, key).fetch(entry)
    } catch {
      console.warn({event: 'room_route_failed', kind: isPublic ? 'public' : 'private'})
      return new Response(null, { status: 503, headers: { 'X-Shard-Error': '1' } })
    }
  }

  let shardErrors = 0
  for (const key of keys) {
    if (attempt > 0 && Date.now() >= deadline) break
    attempt += 1

    const res = await tryShard(key, isPublic && flight && limits.openWorld ? 'soft' : undefined)
    if (res.status === 503 && res.headers?.get?.('X-Shard-Error') === '1') {
      shardErrors += 1
      if (!isPublic) return rejected('Server busy. Try again.')
      continue
    }
    if (res.status === 400 || res.status === 401 || res.status === 503) return res
    if (res.status === 423) return rejected('Already playing')
    if (!isPublic && res.status === 429) return rejected('Friend rooms are busy. Try again.')
    if (!isPublic && res.status === 409) return rejected('Room full')
    if (isPublic && res.status === 409) {
      if (flight && limits.openWorld && res.headers?.get?.('X-Room-Full') === 'soft') {
        softFull.push(key)
      }
      continue
    }
    return res
  }

  // Only if every regional shard has reached its soft population preference,
  // allow ordinary arrivals into soft-full shards within the same region up
  // to the hard limit. Never overflow across regions.
  for (const key of softFull) {
    if (Date.now() >= deadline) break
    const res = await tryShard(key, 'hard')
    if (res.status === 503 && res.headers?.get?.('X-Shard-Error') === '1') {
      shardErrors += 1
      continue
    }
    if (res.status === 400 || res.status === 401 || res.status === 503) return res
    if (res.status === 423) return rejected('Already playing')
    if (res.status === 409) continue
    return res
  }

  return rejected(shardErrors > 0 && softFull.length === 0 ? 'Server busy. Try again.' : 'All matches are busy')
}

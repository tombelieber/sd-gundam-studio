import { preferredRegion, roomShard, publicShards, hintForKey } from './network-regions.mjs'
import { isClash, isPublicRoom } from './network-admission.mjs'
import { roomEntry } from './auth.mjs'
import { parseJoin } from './network-fast.mjs'

const MAX_RETRY_MS = 5000

// Only creation can influence placement. Let a Hong Kong edge ask for
// nearby compute on first use of a new APAC shard. Legacy IDs stay intact.
export function roomStub(request, env, key) {
  const hint = hintForKey(key)
  const id = env.ROOMS.idFromName(key)
  if (hint === 'apac' && key.startsWith('v2/') && request?.cf?.colo === 'HKG') {
    return env.ROOMS.get(id)
  }
  return env.ROOMS.get(id, {locationHint: hint})
}

export async function route(request, env, room, rejected) {
  const isPublic = isPublicRoom(room)
  const keys = isPublic
    ? publicShards(room, preferredRegion(request.cf))
    : [await roomShard(room)]
  const deadline = Date.now() + MAX_RETRY_MS
  let attempt = 0

  for (const key of keys) {
    if (attempt > 0 && Date.now() >= deadline) break
    attempt += 1

    const entry = await roomEntry(request, env, key)
    if (entry instanceof Response) return entry
    const join = parseJoin(new URL(entry.url))
    if (join === false || (join === null && isClash(room))) {
      return new Response(null, { status: 400 })
    }

    const res = await roomStub(request, env, key).fetch(entry)

    if (res.status === 423) return rejected('Already playing')
    if (!isPublic && res.status === 429) return rejected('Friend rooms are busy. Try again.')
    if (!isPublic && res.status === 409) return rejected('Room full')
    if (isPublic && res.status === 409) continue
    return res
  }

  return rejected('All matches are busy')
}

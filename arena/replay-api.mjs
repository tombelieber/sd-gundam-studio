import {isValidReplayCode, normalizeReplayCode} from './replay-format.mjs'
import {createRateWindow} from './rate-window.mjs'
import {callDoWithRetry, DO_RETRY_DELAYS_MS} from './do-retry.mjs'

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff'
}

const PUBLIC_SORTS = new Set(['featured', 'recent', 'kills', 'players', 'damage'])
const PUBLIC_MODES = new Set(['all', 'pvp', 'flight', 'match', 'clash', 'relay', 'deck'])
const REPLAY_IP_WINDOW_MS = 60_000
const REPLAY_IP_LIMIT = 60
const replayIpLimiter = createRateWindow({windowMs: REPLAY_IP_WINDOW_MS, limit: REPLAY_IP_LIMIT, maxKeys: 4096})

function json(data, status = 200, maxAge = 0) {
  const cc = maxAge > 0 ? `public, max-age=${maxAge}` : 'no-store'
  return new Response(JSON.stringify(data), {
    status,
    headers: {...JSON_HEADERS, 'Cache-Control': cc}
  })
}

function accountsStub(env, origin) {
  if (!env?.PILOTS) return null
  return env.PILOTS.get(env.PILOTS.idFromName('accounts/' + origin), {locationHint: 'apac'})
}

export async function replayRequest(request, env, options = null) {
  const url = new URL(request.url)
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return json({error: 'Method not allowed'}, 405)
  }
  const clientIp = (request.headers.get('CF-Connecting-IP') || '').trim() ||
    (url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? 'local' : 'unknown')
  if (!replayIpLimiter.take(clientIp, Date.now())) {
    return new Response(JSON.stringify({error: 'Rate limit exceeded'}), {
      status: 429,
      headers: {...JSON_HEADERS, 'Cache-Control': 'no-store', 'Retry-After': '60'}
    })
  }
  const rest = url.pathname.slice('/api/replays/'.length)
  if (!rest) return json({error: 'Not found'}, 404)

  if (!env?.PILOTS) return json({error: 'Replay service unavailable'}, 503)
  const retryOpts = {
    delays: options?.retryDelays ?? DO_RETRY_DELAYS_MS,
    sleep: options?.sleep
  }
  const callAccounts = fn => callDoWithRetry(() => accountsStub(env, url.origin), fn, retryOpts)

  try {
    if (rest === 'recent') {
      const rawMode = (url.searchParams.get('mode') || 'all').toLowerCase()
      const rawSort = (url.searchParams.get('sort') || 'featured').toLowerCase()
      const rawLimit = Number(url.searchParams.get('limit') || 20)
      const mode = PUBLIC_MODES.has(rawMode) ? rawMode : 'all'
      const sort = PUBLIC_SORTS.has(rawSort) ? rawSort : 'featured'
      const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(30, Math.floor(rawLimit))) : 20
      const replays = await callAccounts(stub => stub.listPublicReplays({mode, sort, limit}))
      return json({replays: Array.isArray(replays) ? replays : [], updatedAt: Date.now()}, 200, 15)
    }

    const parts = rest.split('/').filter(Boolean)
    if (parts.length > 2) return json({error: 'Not found'}, 404)
    const code = normalizeReplayCode(decodeURIComponent(parts[0] || ''))
    if (!isValidReplayCode(code)) {
      return json({error: 'Invalid replay code'}, 400)
    }

    if (parts.length === 1) {
      const replay = await callAccounts(stub => stub.getReplay(code, false))
      if (!replay || !replay.isPublic) return json({error: 'Replay not found or expired'}, 404)
      return json({replay}, 200, 30)
    }

    if (parts[1] === 'data') {
      if (!env?.REPLAYS) return json({error: 'Replay storage unavailable'}, 503)
      const meta = await callAccounts(stub => stub.getReplay(code, false, true))
      if (!meta || !meta.isPublic || !meta.r2Key) return json({error: 'Replay not found or expired'}, 404)
      const obj = await env.REPLAYS.get(meta.r2Key)
      if (!obj) return json({error: 'Replay data missing'}, 404)
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'public, max-age=3600, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `inline; filename="${code}.sgrep"`
      }
      if (request.method === 'HEAD') {
        return new Response(null, {status: 200, headers})
      }
      return new Response(obj.body, {status: 200, headers})
    }

    return json({error: 'Not found'}, 404)
  } catch (error) {
    console.error({
      event: 'replay_request_failed',
      path: String(url.pathname || '').slice(0, 64),
      name: String(error?.name || 'Error').slice(0, 48),
      message: String(error?.message || error).slice(0, 160)
    })
    return json({error: 'Replay service unavailable'}, 503)
  }
}

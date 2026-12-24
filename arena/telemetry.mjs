import { HttpError, readBody, reply } from './auth-scope.mjs'
import { hash } from './auth-digest.mjs'
import { ingressColo } from './network-fast.mjs'
import { callDoWithRetry, DO_RETRY_DELAYS_MS } from './do-retry.mjs'
import { isServerQaRequest } from './qa-guard.mjs'

const KINDS = new Set(['heartbeat', 'freeze-alert', 'session-end', 'crash-recovery', 'contextlost'])
const MODES = new Set(['hangar', 'practice', 'flight', 'circuit', 'relay', 'clash', 'online'])
const DEVICES = new Set(['mobile', 'tablet', 'desktop', 'unknown'])
const CAUSES = new Set([
  'smooth', 'shader-compile', 'texture-upload', 'planar-mirror', 'gpu-driver-stall',
  'world-cpu', 'render-draw', 'hud-audio', 'browser-longtask', 'driver-frame-drop',
  'crash-reload', 'contextlost', 'unknown', 'none'
])
const VERDICTS = new Set([...CAUSES, 'healthy', 'degraded', 'critical'])
const TAG_RE = /^[a-z0-9#-]{0,28}$/
const REV_RE = /^[a-zA-Z0-9._-]{1,24}$/
const SAFE_HOST = /^(?:localhost|127\.0\.0\.1)$/
const PROD_ORIGIN = 'https://sd-gundam-studio.tomtang3.ai'

function telemetryObject(env, origin) {
  const ns = env.PILOTS
  return ns.get(ns.idFromName('telemetry/' + origin), { locationHint: 'apac' })
}

function checkTelemetrySite(request, method, allowCrossSiteNav = false) {
  const url = new URL(request.url)
  const local = url.protocol === 'http:' && SAFE_HOST.test(url.hostname)
  if (!local && url.origin !== PROD_ORIGIN) throw new HttpError(403)
  if (request.method !== method) throw new HttpError(405)
  const site = request.headers.get('Sec-Fetch-Site')
  const origin = request.headers.get('Origin')
  const accessRedirectNav =
    allowCrossSiteNav &&
    method === 'GET' &&
    site === 'cross-site' &&
    origin === null &&
    request.headers.get('Sec-Fetch-Mode') === 'navigate'
  if (site !== null && site !== 'same-origin' && !(method === 'GET' && site === 'none') && !accessRedirectNav) {
    throw new HttpError(403)
  }
  if ((method === 'POST' || origin !== null) && origin !== url.origin) throw new HttpError(403)
  return { url, local }
}

function denyAccess(status) {
  const text = status === 401 ? 'Unauthorized' : status === 503 ? 'Service Unavailable' : 'Forbidden'
  return new Response(text, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    }
  })
}

const intRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
const numRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max

export function validateTelemetryReport(body, colo = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const allowedKeys = 21
  let keys = 0
  for (const k in body) {
    if (++keys > allowedKeys) return null
    if (![
      'kind', 'revision', 'mode', 'quality', 'device', 'frames', 'fps',
      'p50', 'p95', 'p99', 'maxMs', 'hitches33', 'hitches50',
      'freezes120', 'freezes250', 'verdict', 'cause', 'tag', 'programs', 'textures', 'heapMb'
    ].includes(k)) return null
  }
  const { kind, revision = 'dev', mode, quality, device = 'unknown', frames, fps, p50, p95, p99, maxMs,
    hitches33, hitches50, freezes120, freezes250, verdict = 'smooth', cause = verdict, tag = '',
    programs = 0, textures = 0, heapMb = -1 } = body

  if (!KINDS.has(kind) || !MODES.has(mode) || !DEVICES.has(device)) return null
  if (typeof revision !== 'string' || !REV_RE.test(revision)) return null
  if (!intRange(quality, 0, 2) || !intRange(frames, 0, 200_000) || !intRange(fps, 0, 240)) return null
  if (!numRange(p50, 0, 60_000) || !numRange(p95, 0, 60_000) || !numRange(p99, 0, 60_000) || !numRange(maxMs, 0, 60_000)) return null
  if (!intRange(hitches33, 0, 200_000) || !intRange(hitches50, 0, 200_000) ||
      !intRange(freezes120, 0, 200_000) || !intRange(freezes250, 0, 200_000)) return null
  if (typeof verdict !== 'string' || !VERDICTS.has(verdict)) return null
  if (typeof cause !== 'string' || !CAUSES.has(cause)) return null
  if (typeof tag !== 'string' || !TAG_RE.test(tag)) return null
  if (!intRange(programs, 0, 20_000) || !intRange(textures, 0, 20_000) || !intRange(heapMb, -1, 65_536)) return null

  return {
    kind,
    revision,
    mode,
    quality,
    device,
    colo: ingressColo(colo) || 'LOC',
    frames,
    fps,
    p50: Math.round(p50 * 10) / 10,
    p95: Math.round(p95 * 10) / 10,
    p99: Math.round(p99 * 10) / 10,
    maxMs: Math.round(maxMs * 10) / 10,
    hitches33,
    hitches50,
    freezes120,
    freezes250,
    verdict,
    cause,
    tag,
    programs,
    textures,
    heapMb
  }
}

const DO_ATTEMPT_TIMEOUT_MS = 8000

export async function telemetryRequest(request, env, ctxOrOptions = null, maybeOptions = null) {
  const hasWaitUntil = typeof ctxOrOptions?.waitUntil === 'function'
  const ctx = hasWaitUntil ? ctxOrOptions : null
  const options = hasWaitUntil ? maybeOptions : ctxOrOptions
  let path = ''
  try {
    const url = new URL(request.url)
    path = url.pathname

    if (path === '/telemetry/report') {
      const site = checkTelemetrySite(request, 'POST')
      if (site.url.search || request.headers.has('Upgrade')) throw new HttpError(400)
      const rawLength = Number(request.headers.get('content-length') || 0)
      if (rawLength > 4096) throw new HttpError(413)
      const body = await readBody(request)
      const sample = validateTelemetryReport(body, site.local ? null : request.cf?.colo)
      if (!sample) throw new HttpError(400)
      const addr = request.headers.get('CF-Connecting-IP') ?? 'local'
      if (await isServerQaRequest(request, site, env, addr)) {
        return reply({ ok: true, ignored: 'qa' }, 202)
      }
      const clientHash = await hash('telemetry:' + site.url.origin + ':' + addr)
      const sleep = options?.sleep ?? (ms => new Promise(r => setTimeout(r, ms)))
      const delays = options?.retryDelays ?? DO_RETRY_DELAYS_MS
      const attemptTimeoutMs = options?.attemptTimeoutMs ?? DO_ATTEMPT_TIMEOUT_MS
      const runIngest = () => callDoWithRetry(
        () => telemetryObject(env, site.url.origin),
        stub => stub.ingestTelemetry(sample, clientHash),
        {
          delays,
          sleep,
          attemptTimeoutMs,
          timeoutMessage: 'Durable Object telemetry timeout'
        }
      )
      if (ctx) {
        ctx.waitUntil(
          runIngest().catch(error => {
            console.error({
              event: 'telemetry_report_failed',
              path: String(path || '').slice(0, 64),
              name: String(error?.name || 'Error').slice(0, 48),
              message: String(error?.message || error).slice(0, 160)
            })
          })
        )
        return reply({ ok: true, queued: true }, 202)
      }
      const result = await runIngest()
      if (!result?.accepted) return reply({ ok: false, error: result?.error || 'rate' }, 429)
      return reply({ ok: true, id: result.event?.id ?? null }, 202)
    }

    // Read/monitor surfaces moved to the dedicated internal GM portal via DO RPC.
    throw new HttpError(404)
  } catch (error) {
    if (error instanceof HttpError) return reply({ error: 'invalid' }, error.status)
    console.error({
      event: 'telemetry_report_failed',
      path: String(path || '').slice(0, 64),
      name: String(error?.name || 'Error').slice(0, 48),
      message: String(error?.message || error).slice(0, 160)
    })
    return reply({ error: 'unavailable' }, 503)
  }
}

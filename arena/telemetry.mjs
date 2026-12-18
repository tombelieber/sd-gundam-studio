import { HttpError, readBody, reply } from './auth-scope.mjs'
import { hash } from './auth-digest.mjs'
import { ingressColo } from './network-fast.mjs'
import { WINDOWS } from './telemetry-store.mjs'
import { renderMonitorHtml } from './monitor-page.mjs'
import { verifyMonitorAccess } from './telemetry-access.mjs'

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

export async function telemetryRequest(request, env) {
  try {
    const url = new URL(request.url)
    const path = url.pathname

    if (path === '/monitor') {
      const site = checkTelemetrySite(request, 'GET', true)
      const access = await verifyMonitorAccess(request, env, site.local)
      if (!access.ok) return denyAccess(access.status)
      if (site.url.search || request.headers.has('Upgrade')) throw new HttpError(400)
      const bytes = crypto.getRandomValues(new Uint8Array(18))
      const nonce = btoa(String.fromCharCode(...bytes))
      const csp = [
        "default-src 'none'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "script-src 'nonce-" + nonce + "'",
        "style-src 'nonce-" + nonce + "'",
        "connect-src 'self' ws: wss:",
        "img-src 'self' data:",
        "font-src 'self'"
      ].join('; ')
      return new Response(renderMonitorHtml(nonce, site.url.origin), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy': csp
        }
      })
    }

    if (path === '/telemetry/report') {
      const site = checkTelemetrySite(request, 'POST')
      if (site.url.search || request.headers.has('Upgrade')) throw new HttpError(400)
      const rawLength = Number(request.headers.get('content-length') || 0)
      if (rawLength > 4096) throw new HttpError(413)
      const body = await readBody(request)
      const sample = validateTelemetryReport(body, site.local ? null : request.cf?.colo)
      if (!sample) throw new HttpError(400)
      const addr = request.headers.get('CF-Connecting-IP') ?? 'local'
      const clientHash = await hash('telemetry:' + site.url.origin + ':' + addr)
      const result = await telemetryObject(env, site.url.origin).ingestTelemetry(sample, clientHash)
      if (!result?.accepted) return reply({ ok: false, error: result?.error || 'rate' }, 429)
      return reply({ ok: true, id: result.event?.id ?? null }, 202)
    }

    if (path === '/telemetry/summary') {
      const site = checkTelemetrySite(request, 'GET')
      const access = await verifyMonitorAccess(request, env, site.local)
      if (!access.ok) return denyAccess(access.status)
      if (request.headers.has('Upgrade')) throw new HttpError(400)
      const win = site.url.searchParams.get('window') || '24h'
      if (!Object.hasOwn(WINDOWS, win) || site.url.searchParams.size > 1 || (site.url.searchParams.size === 1 && !site.url.searchParams.has('window'))) {
        throw new HttpError(400)
      }
      const data = await telemetryObject(env, site.url.origin).queryTelemetry(win)
      return reply(data, 200)
    }

    if (path === '/telemetry/stream') {
      const site = checkTelemetrySite(request, 'GET')
      const access = await verifyMonitorAccess(request, env, site.local)
      if (!access.ok) return denyAccess(access.status)
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('WebSocket required', { status: 426 })
      }
      if (request.headers.get('Origin') !== site.url.origin) return new Response('Forbidden', { status: 403 })
      const win = site.url.searchParams.get('window') || '24h'
      if (!Object.hasOwn(WINDOWS, win)) throw new HttpError(400)
      return telemetryObject(env, site.url.origin).fetch(request)
    }

    throw new HttpError(404)
  } catch (error) {
    if (error instanceof HttpError) return reply({ error: 'invalid' }, error.status)
    return reply({ error: 'unavailable' }, 503)
  }
}

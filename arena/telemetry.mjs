import { HttpError, isAllowedSiteOrigin, isPreviewSiteOrigin, previewOrigin, readBody, reply } from './auth-scope.mjs'
import { hash } from './auth-digest.mjs'
import { ingressColo } from './network-fast.mjs'
import { callDoWithRetry, DO_RETRY_DELAYS_MS } from './do-retry.mjs'
import { isServerQaRequest } from './qa-guard.mjs'

const KINDS = new Set(['boot-start', 'boot-ready', 'boot-stall', 'boot-error', 'heartbeat', 'freeze-alert', 'session-end', 'crash-recovery', 'contextlost'])
const MODES = new Set(['hangar', 'practice', 'flight', 'circuit', 'relay', 'clash', 'online'])
const DEVICES = new Set(['mobile', 'tablet', 'desktop', 'unknown'])
const VARIANTS = new Set(['preview', 'prod', 'local'])
const BACKENDS = new Set(['webgpu', 'webgl2', 'unknown'])
const OS_LIST = new Set(['ios', 'ipados', 'android', 'macos', 'windows', 'linux', 'unknown'])
const BROWSER_LIST = new Set(['safari', 'chrome', 'edge', 'firefox', 'inapp', 'unknown'])
const CAUSES = new Set([
  'smooth', 'shader-compile', 'texture-upload', 'resource-evict', 'planar-mirror', 'gpu-driver-stall',
  'world-cpu', 'render-draw', 'hud-audio', 'browser-loaf', 'browser-longtask', 'driver-frame-drop',
  'crash-reload', 'contextlost', 'boot-start', 'boot-stall', 'boot-error', 'unknown', 'none'
])
const VERDICTS = new Set([...CAUSES, 'healthy', 'degraded', 'critical'])
const TAG_RE = /^[a-z0-9#-]{0,28}$/
const REV_RE = /^[a-zA-Z0-9._-]{1,24}$/
const SLUG_RE = /^[a-z0-9_-]{0,40}$/
const SAFE_HOST = /^(?:localhost|127\.0\.0\.1)$/

const BASE_TELEMETRY_KEYS = [
  'kind', 'revision', 'mode', 'quality', 'device', 'frames', 'fps',
  'p50', 'p95', 'p99', 'maxMs', 'hitches33', 'hitches50',
  'freezes120', 'freezes250', 'verdict', 'cause', 'tag', 'programs', 'textures', 'heapMb'
]

export const EXTENDED_TELEMETRY_KEYS = [
  'variant', 'backend', 'worker', 'gpuHud', 'wasmSimd', 'ktx2',
  'ios120', 'screenHz', 'targetHz', 'bootMs', 'vramMb', 'jsP95',
  'hudMax', 'dpr', 'vw', 'vh', 'os', 'browser', 'profile',
  'fallback', 'errCount', 'lastErr'
]

const ALLOWED_KEY_SET = new Set([...BASE_TELEMETRY_KEYS, ...EXTENDED_TELEMETRY_KEYS])

function telemetryObject(env, origin) {
  const ns = env.PILOTS
  return ns.get(ns.idFromName('telemetry/' + origin), { locationHint: 'apac' })
}

function checkTelemetrySite(request, method, allowCrossSiteNav = false, env = null) {
  const url = new URL(request.url)
  const local = url.protocol === 'http:' && SAFE_HOST.test(url.hostname)
  if (!isAllowedSiteOrigin(url, env)) throw new HttpError(403)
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

async function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const enc = new TextEncoder()
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b))
  ])
  const ba = new Uint8Array(ha)
  const bb = new Uint8Array(hb)
  let diff = 0
  for (let i = 0; i < ba.length; i++) diff |= ba[i] ^ bb[i]
  return diff === 0
}

function sanitizeErrText(raw) {
  if (typeof raw !== 'string' || raw.length > 512) return null
  return raw
    .replace(/[\u0000-\u001F\u007F]|[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted]')
    .replace(/https?:\/\/\S+/gi, m => m.split(/[?#]/)[0].slice(0, 48))
    .slice(0, 120)
}

const intRange = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
const numRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
const bitFlag = v => v === 0 || v === 1
const round1 = v => Math.round(v * 10) / 10
const round2 = v => Math.round(v * 100) / 100

export function validateTelemetryReport(body, colo = null) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const allowedKeys = 45
  const bodyKeys = Object.keys(body)
  if (bodyKeys.length > allowedKeys) return null
  for (const k of bodyKeys) {
    if (!ALLOWED_KEY_SET.has(k)) return null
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

  const out = {
    kind,
    revision,
    mode,
    quality,
    device,
    colo: ingressColo(colo) || 'LOC',
    frames,
    fps,
    p50: round1(p50),
    p95: round1(p95),
    p99: round1(p99),
    maxMs: round1(maxMs),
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

  const has = k => Object.hasOwn(body, k) && body[k] !== undefined
  if (has('variant')) { if (typeof body.variant !== 'string' || !VARIANTS.has(body.variant)) return null; out.variant = body.variant }
  if (has('backend')) { if (typeof body.backend !== 'string' || !BACKENDS.has(body.backend)) return null; out.backend = body.backend }
  if (has('worker')) { if (!bitFlag(body.worker)) return null; out.worker = body.worker }
  if (has('gpuHud')) { if (!bitFlag(body.gpuHud)) return null; out.gpuHud = body.gpuHud }
  if (has('wasmSimd')) { if (!bitFlag(body.wasmSimd)) return null; out.wasmSimd = body.wasmSimd }
  if (has('ktx2')) { if (!intRange(body.ktx2, 0, 500)) return null; out.ktx2 = body.ktx2 }
  if (has('ios120')) { if (!bitFlag(body.ios120)) return null; out.ios120 = body.ios120 }
  if (has('screenHz')) { if (!intRange(body.screenHz, 0, 360)) return null; out.screenHz = body.screenHz }
  if (has('targetHz')) { if (!intRange(body.targetHz, 0, 360)) return null; out.targetHz = body.targetHz }
  if (has('bootMs')) { if (!intRange(body.bootMs, 0, 120_000)) return null; out.bootMs = body.bootMs }
  if (has('vramMb')) { if (!numRange(body.vramMb, 0, 4096)) return null; out.vramMb = round1(body.vramMb) }
  if (has('jsP95')) { if (!numRange(body.jsP95, 0, 10_000)) return null; out.jsP95 = round1(body.jsP95) }
  if (has('hudMax')) { if (!numRange(body.hudMax, 0, 10_000)) return null; out.hudMax = round1(body.hudMax) }
  if (has('dpr')) { if (!numRange(body.dpr, 0.5, 6)) return null; out.dpr = round2(body.dpr) }
  if (has('vw')) { if (!intRange(body.vw, 0, 16_384)) return null; out.vw = body.vw }
  if (has('vh')) { if (!intRange(body.vh, 0, 16_384)) return null; out.vh = body.vh }
  if (has('os')) { if (typeof body.os !== 'string' || !OS_LIST.has(body.os)) return null; out.os = body.os }
  if (has('browser')) { if (typeof body.browser !== 'string' || !BROWSER_LIST.has(body.browser)) return null; out.browser = body.browser }
  if (has('profile')) { if (typeof body.profile !== 'string' || !SLUG_RE.test(body.profile)) return null; out.profile = body.profile }
  if (has('fallback')) { if (typeof body.fallback !== 'string' || !SLUG_RE.test(body.fallback)) return null; out.fallback = body.fallback }
  if (has('errCount')) { if (!intRange(body.errCount, 0, 10_000)) return null; out.errCount = body.errCount }
  if (has('lastErr')) {
    const cleanErr = sanitizeErrText(body.lastErr)
    if (cleanErr === null) return null
    out.lastErr = cleanErr
  }

  return out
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
      const site = checkTelemetrySite(request, 'POST', false, env)
      if (site.url.search || request.headers.has('Upgrade')) throw new HttpError(400)
      const rawLength = Number(request.headers.get('content-length') || 0)
      if (rawLength > 4096) throw new HttpError(413)
      const body = await readBody(request)
      const sample = validateTelemetryReport(body, site.local ? null : request.cf?.colo)
      if (!sample) throw new HttpError(400)
      if (isPreviewSiteOrigin(site.url, env)) {
        console.log(JSON.stringify({ event: 'preview_telemetry', ts: Date.now(), ...sample }))
      }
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

    if (path === '/telemetry/preview-summary') {
      const configuredPreview = previewOrigin(env)
      if (!configuredPreview) throw new HttpError(404)
      const local = url.protocol === 'http:' && SAFE_HOST.test(url.hostname)
      if (url.origin !== configuredPreview && !local) throw new HttpError(404)
      const site = checkTelemetrySite(request, 'GET', false, env)
      if (request.headers.has('Upgrade')) throw new HttpError(400)
      const expected = typeof env?.PREVIEW_TELEMETRY_TOKEN === 'string' ? env.PREVIEW_TELEMETRY_TOKEN : ''
      if (expected.length < 24) return denyAccess(401)
      const authHeader = request.headers.get('Authorization') || ''
      const match = /^Bearer\s+(\S+)$/.exec(authHeader)
      const provided = match ? match[1] : ''
      if (!provided || !(await timingSafeEqualStr(provided, expected))) return denyAccess(401)
      for (const k of site.url.searchParams.keys()) {
        if (k !== 'limit') throw new HttpError(400)
      }
      let limit = 50
      if (site.url.searchParams.has('limit')) {
        const rawLimit = site.url.searchParams.get('limit') || ''
        if (!/^\d+$/.test(rawLimit)) throw new HttpError(400)
        limit = Number(rawLimit)
        if (!intRange(limit, 1, 200)) throw new HttpError(400)
      }
      const sleep = options?.sleep ?? (ms => new Promise(r => setTimeout(r, ms)))
      const delays = options?.retryDelays ?? DO_RETRY_DELAYS_MS
      const attemptTimeoutMs = options?.attemptTimeoutMs ?? DO_ATTEMPT_TIMEOUT_MS
      const data = await callDoWithRetry(
        () => telemetryObject(env, site.url.origin),
        stub => stub.getPreviewTelemetrySummary(limit),
        {
          delays,
          sleep,
          attemptTimeoutMs,
          timeoutMessage: 'Durable Object preview telemetry timeout'
        }
      )
      return reply({
        ok: true,
        origin: site.url.origin,
        count: data?.count ?? 0,
        summary: data?.summary ?? { overall: { count: 0, medianFps: null, p95FrameMs: null, freezes120: 0, errCount: 0, fallbacks: {} }, byProfile: {}, byOs: {}, byBackend: {} },
        recent: Array.isArray(data?.recent) ? data.recent : []
      }, 200)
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

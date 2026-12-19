const FLUSH_INTERVAL_MS = 1000
const MAX_GROUP_COUNT = 64

function routeTag(pathname) {
  if (pathname === '/api/analytics') return '/api/analytics'
  if (pathname === '/battle/probe') return '/battle/probe'
  if (pathname.startsWith('/battle/')) return '/battle/*'
  if (pathname.startsWith('/auth/')) return pathname
  if (pathname === '/monitor' || pathname.startsWith('/telemetry/')) return pathname
  return 'static'
}

export function createRequestLog() {
  const groups = new Map()
  let timer = 0

  function flush(key, group) {
    groups.delete(key)
    try {
      console.info({event: 'studio_request_group', ...group})
    } catch {}
  }

  function drainAll() {
    timer = 0
    for (const [key, group] of groups) flush(key, group)
  }

  function scheduleDrain(ctx, now) {
    if (timer || !groups.size) return
    timer = now + FLUSH_INTERVAL_MS
    if (typeof ctx?.waitUntil === 'function') {
      ctx.waitUntil(new Promise(resolve => setTimeout(resolve, FLUSH_INTERVAL_MS)).then(drainAll))
    } else {
      drainAll()
    }
  }

  function record(request, url, response, started, ctx) {
    const status = response?.status ?? 500
    const route = routeTag(url.pathname)
    if (route === 'static' && status < 500) return
    const now = Date.now()
    const durationMs = Math.max(0, now - started)
    const ray = request.headers.get('CF-Ray')
    const validRay = /^[a-f0-9]{16}(?:-[a-z0-9]{3,8})?$/i.test(ray ?? '') ? ray : undefined
    const isGrouped = (route === '/battle/*' && status === 101) || (route === '/api/analytics' && status === 204)
    if (isGrouped) {
      const key = `${route}:${status}`
      let group = groups.get(key)
      if (!group) {
        group = {route, status, count: 0, maxMs: 0, startedMs: now, endedMs: now}
        groups.set(key, group)
      }
      group.count++
      group.endedMs = now
      if (durationMs > group.maxMs) group.maxMs = durationMs
      if (group.count >= MAX_GROUP_COUNT) flush(key, group)
      else scheduleDrain(ctx, now)
      return
    }
    if (status >= 500 || (route.startsWith('/auth/') && status >= 400 && status !== 401)) {
      try {
        console.warn({event: 'studio_request_error', route, status, durationMs, ...(validRay && {ray: validRay})})
      } catch {}
    }
  }

  return {record}
}

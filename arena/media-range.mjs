// True HTTP 206 Byte-Range streaming for public video assets.
// Cloudflare Workers `env.ASSETS.fetch()` omits Content-Length and ignores
// Range headers, so Safari/iOS AVFoundation aborts fMP4/HLS segment fetches
// unless we know exact baked byte lengths and slice with FixedLengthStream.

const RANGE_VIDEO_RE = /^(?:\/reel\/[^/]+\.(?:m4s|mp4)|\/trio\/(?:destiny|infinite-justice|legend)\/[^/]+\.mp4)$/
const PROBE_FAST_PATH_BYTES = 65536
const SINGLE_BYTES_RE = /^bytes=(\d*)-(\d*)$/i

export function isRangeMediaPath(pathname) {
  return typeof pathname === 'string' && RANGE_VIDEO_RE.test(pathname)
}

export function mediaContentType(pathname) {
  if (pathname.endsWith('.m4s')) return 'video/iso.segment'
  if (pathname.endsWith('.mp4')) return 'video/mp4'
  return 'application/octet-stream'
}

export function getBakedMediaSize(pathname, env) {
  const fromEnv = env?.MEDIA_SIZES
  if (fromEnv && Object.hasOwn(fromEnv, pathname)) {
    const n = Number(fromEnv[pathname])
    return Number.isInteger(n) && n > 0 ? n : null
  }
  if (typeof __PUBLIC_MEDIA_SIZES__ !== 'undefined' && __PUBLIC_MEDIA_SIZES__ && Object.hasOwn(__PUBLIC_MEDIA_SIZES__, pathname)) {
    const n = Number(__PUBLIC_MEDIA_SIZES__[pathname])
    return Number.isInteger(n) && n > 0 ? n : null
  }
  return null
}

/**
 * Parse a single HTTP `Range: bytes=...` header against a known byte total.
 * Returns:
 *   - `{ kind: 'none' }` when absent, non-bytes, multi-range, or syntactically invalid (serve 200)
 *   - `{ kind: 'unsatisfiable' }` when valid single range falls outside `[0, total - 1]` (serve 416)
 *   - `{ kind: 'ok', start, end }` inclusive when satisfiable (serve 206)
 */
export function parseSingleRange(header, total) {
  if (typeof header !== 'string' || !Number.isInteger(total) || total <= 0) {
    return { kind: 'none' }
  }
  const trimmed = header.trim()
  const m = SINGLE_BYTES_RE.exec(trimmed)
  if (!m) return { kind: 'none' }
  const [, rawStart, rawEnd] = m
  if (!rawStart && !rawEnd) return { kind: 'none' }
  if (!rawStart) {
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: 'unsatisfiable' }
    const start = Math.max(0, total - suffix)
    return { kind: 'ok', start, end: total - 1 }
  }
  const start = Number(rawStart)
  if (!Number.isSafeInteger(start) || start >= total) return { kind: 'unsatisfiable' }
  if (!rawEnd) return { kind: 'ok', start, end: total - 1 }
  const end = Math.min(Number(rawEnd), total - 1)
  if (!Number.isSafeInteger(end) || end < start) return { kind: 'unsatisfiable' }
  return { kind: 'ok', start, end }
}

async function readSliceBytes(body, start, end) {
  const sliceLen = end - start + 1
  const out = new Uint8Array(sliceLen)
  const reader = body.getReader()
  let pos = 0
  let written = 0
  try {
    while (written < sliceLen) {
      const { value, done } = await reader.read()
      if (done) break
      const chunkStart = pos
      const chunkEnd = pos + value.byteLength
      pos = chunkEnd
      if (chunkEnd <= start) continue
      const from = Math.max(0, start - chunkStart)
      const to = Math.min(value.byteLength, end + 1 - chunkStart)
      out.set(value.subarray(from, to), written)
      written += to - from
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return written === sliceLen ? out : out.subarray(0, written)
}

function streamSlice(body, start, end) {
  const sliceLen = end - start + 1
  if (typeof FixedLengthStream === 'function') {
    const { readable, writable } = new FixedLengthStream(sliceLen)
    ;(async () => {
      const reader = body.getReader()
      const writer = writable.getWriter()
      let pos = 0
      let remaining = sliceLen
      try {
        while (remaining > 0) {
          const { value, done } = await reader.read()
          if (done) break
          const chunkStart = pos
          const chunkEnd = pos + value.byteLength
          pos = chunkEnd
          if (chunkEnd <= start) continue
          const from = Math.max(0, start - chunkStart)
          const to = Math.min(value.byteLength, end + 1 - chunkStart)
          await writer.write(value.subarray(from, to))
          remaining -= to - from
        }
        await writer.close()
      } catch (err) {
        writer.abort(err).catch(() => {})
      } finally {
        reader.cancel().catch(() => {})
      }
    })()
    return readable
  }
  return new ReadableStream({
    async start(controller) {
      const bytes = await readSliceBytes(body, start, end)
      controller.enqueue(bytes)
      controller.close()
    }
  })
}

function copyAssetHeaders(asset, pathname) {
  const headers = new Headers(asset.headers)
  const existingType = headers.get('Content-Type')
  if (!existingType || existingType === 'application/octet-stream') {
    headers.set('Content-Type', mediaContentType(pathname))
  }
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'public, max-age=86400')
  }
  return headers
}

export async function handleMediaRange(request, env, url) {
  const method = request.method
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
  }
  const pathname = url.pathname
  const total = getBakedMediaSize(pathname, env)
  const isHead = method === 'HEAD'
  const rangeHeader = request.headers.get('Range')
  const parsed = total ? parseSingleRange(rangeHeader, total) : { kind: 'none' }

  if (parsed.kind === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: {
        'Content-Range': `bytes */${total}`,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=86400'
      }
    })
  }

  // Strip Range/If-Range before calling env.ASSETS so upstream always yields a clean full asset.
  const upstreamHeaders = new Headers(request.headers)
  upstreamHeaders.delete('Range')
  upstreamHeaders.delete('If-Range')
  const upstreamReq = new Request(url.href, { method: isHead ? 'HEAD' : 'GET', headers: upstreamHeaders })
  const asset = await env.ASSETS.fetch(upstreamReq)

  if (asset.status === 304 || asset.status === 404 || !asset.ok) {
    return new Response(isHead ? null : asset.body, asset)
  }

  const headers = copyAssetHeaders(asset, pathname)
  if (!total) {
    headers.delete('Accept-Ranges')
    return new Response(isHead ? null : asset.body, { status: asset.status, headers })
  }

  headers.set('Accept-Ranges', 'bytes')

  if (parsed.kind === 'none') {
    headers.set('Content-Length', String(total))
    return new Response(isHead ? null : asset.body, { status: 200, headers })
  }

  const { start, end } = parsed
  const sliceLen = end - start + 1
  headers.set('Content-Range', `bytes ${start}-${end}/${total}`)
  headers.set('Content-Length', String(sliceLen))

  if (isHead || !asset.body) {
    return new Response(null, { status: 206, headers })
  }

  const body = sliceLen <= PROBE_FAST_PATH_BYTES
    ? await readSliceBytes(asset.body, start, end)
    : streamSlice(asset.body, start, end)

  return new Response(body, { status: 206, headers })
}

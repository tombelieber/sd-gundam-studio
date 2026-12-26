// Edge + Cloudflare R2 Write-Through Tile Proxy for Official HKSAR LandsD 3D-PHOTO
// (3D Tiles 1.1, Dec 2026). Strips b3dm wrappers and patches KHR_texture_basisu
// onto embedded KTX2 textures at the edge so both Browser WebGPU (KTX2Loader)
// and Native Rust wgpu stream identical `.bin` payloads with $0 R2 egress and
// zero API key exposure in client code.
// Attribution: © The Government of the Hong Kong Special Administrative Region,
// Lands Department. Source via CSDI Portal and 3d.map.gov.hk.

const UPSTREAM_BASE = 'https://data.map.gov.hk/api/3d-data/3dtiles/f2/'
const ALLOWED_PATH_RE = /^\/api\/hk3d\/(tileset\.json|[0-9]{1,2}\/tileset\.json|[0-9]{1,2}\/Data\/[A-Za-z0-9_+.-]+(?:\/[A-Za-z0-9_+.-]+)*\.(?:json|bin))$/
const CACHE_CONTROL = 'public, max-age=604800, immutable'

export function parseHk3dPath(pathname) {
  if (typeof pathname !== 'string' || pathname.includes('..') || pathname.includes('//')) return null
  const m = ALLOWED_PATH_RE.exec(pathname)
  if (!m) return null
  const rel = m[1]
  const isBin = rel.endsWith('.bin')
  const upstreamRel = isBin ? rel.slice(0, -4) + '.b3dm' : rel
  return {
    rel,
    r2Key: `f2/${rel}`,
    upstreamRel,
    isBin,
    contentType: isBin ? 'application/octet-stream' : 'application/json; charset=utf-8'
  }
}

/**
 * Pure Web-API binary transformer: strips the 28-byte Cesium b3dm header (+ feature/batch tables)
 * and patches KHR_texture_basisu onto textures referencing image/ktx2 images so standard
 * glTF 2.0 + KTX2 loaders decode GPU-compressed ETC1S textures without extra client copies.
 */
export function patchB3dmToKtx2Binary(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer)
  if (bytes.byteLength < 28) throw new Error('b3dm payload too short')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let glbStart = 0
  // Detect 'b3dm' (0x6d643362 LE) vs raw 'glTF' (0x46546c67 LE)
  const magic = dv.getUint32(0, true)
  if (magic === 0x6d643362) {
    const ftJsonLen = dv.getUint32(12, true)
    const ftBinLen = dv.getUint32(16, true)
    const btJsonLen = dv.getUint32(20, true)
    const btBinLen = dv.getUint32(24, true)
    glbStart = 28 + ftJsonLen + ftBinLen + btJsonLen + btBinLen
  } else if (magic !== 0x46546c67) {
    throw new Error(`unexpected tile magic 0x${magic.toString(16)}`)
  }
  if (glbStart + 20 > bytes.byteLength) throw new Error('truncated embedded glTF container')
  const gdv = new DataView(bytes.buffer, bytes.byteOffset + glbStart, bytes.byteLength - glbStart)
  if (gdv.getUint32(0, true) !== 0x46546c67) throw new Error('embedded payload is not glTF')
  const jsonLen = gdv.getUint32(12, true)
  const jsonStart = glbStart + 20
  const jsonEnd = jsonStart + jsonLen
  if (jsonEnd > bytes.byteLength) throw new Error('truncated glTF JSON chunk')

  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(jsonStart, jsonEnd)))
  let mutated = false
  if (Array.isArray(gltf.textures) && Array.isArray(gltf.images)) {
    for (let i = 0; i < gltf.textures.length; i++) {
      const tex = gltf.textures[i]
      if (typeof tex.source === 'number' && gltf.images[tex.source]?.mimeType === 'image/ktx2') {
        tex.extensions = { ...(tex.extensions || {}), KHR_texture_basisu: { source: tex.source } }
        delete tex.source
        mutated = true
      }
    }
  }
  if (mutated) {
    const used = Array.isArray(gltf.extensionsUsed) ? gltf.extensionsUsed : []
    if (!used.includes('KHR_texture_basisu')) gltf.extensionsUsed = [...used, 'KHR_texture_basisu']
  }

  const binChunk = bytes.subarray(jsonEnd)
  const rawJson = new TextEncoder().encode(JSON.stringify(gltf))
  const pad = (4 - (rawJson.byteLength % 4)) % 4
  const paddedJsonLen = rawJson.byteLength + pad
  const totalLen = 20 + paddedJsonLen + binChunk.byteLength
  const out = new Uint8Array(totalLen)
  const odv = new DataView(out.buffer)
  odv.setUint32(0, 0x46546c67, true)
  odv.setUint32(4, 2, true)
  odv.setUint32(8, totalLen, true)
  odv.setUint32(12, paddedJsonLen, true)
  odv.setUint32(16, 0x4e4f534a, true) // 'JSON'
  out.set(rawJson, 20)
  for (let i = 0; i < pad; i++) out[20 + rawJson.byteLength + i] = 0x20
  out.set(binChunk, 20 + paddedJsonLen)
  return out
}

export async function handleHk3dRequest(request, env, ctx, fetchImpl = globalThis.fetch) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 })
  }
  const url = new URL(request.url)
  const parsed = parseHk3dPath(url.pathname)
  if (!parsed) {
    return new Response('Not found', { status: 404 })
  }

  const baseHeaders = {
    'Content-Type': parsed.contentType,
    'Cache-Control': CACHE_CONTROL,
    'X-HK3D-Attribution': 'HKSAR Lands Department (CSDI / 3d.map.gov.hk)'
  }

  // Tier 1: Edge Cache
  const cache = globalThis.caches?.default
  const cacheReq = new Request(url.origin + url.pathname, { method: 'GET' })
  if (cache) {
    const hit = await cache.match(cacheReq)
    if (hit) {
      return request.method === 'HEAD'
        ? new Response(null, { status: hit.status, headers: hit.headers })
        : hit
    }
  }

  // Tier 2: Cloudflare R2 ($0 egress)
  if (env?.HK3D) {
    try {
      const obj = await env.HK3D.get(parsed.r2Key)
      if (obj) {
        const body = request.method === 'HEAD' ? null : await obj.arrayBuffer()
        const res = new Response(body, {
          status: 200,
          headers: { ...baseHeaders, 'X-HK3D-Source': 'r2' }
        })
        if (cache && body && ctx?.waitUntil) {
          ctx.waitUntil(cache.put(cacheReq, res.clone()))
        }
        return res
      }
    } catch {
      // Fall through to upstream fetch on transient R2 read miss.
    }
  }

  // Tier 3: Cold miss write-through from official HKSAR LandsD 3D Tiles 1.1 API
  const key = env?.CSDI_3D_KEY
  if (!key) {
    return new Response('Tile cache unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  const upstreamUrl = `${UPSTREAM_BASE}${parsed.upstreamRel}?key=${encodeURIComponent(key)}`
  const up = await fetchImpl(upstreamUrl, { method: 'GET' })
  if (!up.ok) {
    return new Response('Upstream tile not found', {
      status: up.status === 404 ? 404 : 502,
      headers: { 'Cache-Control': 'no-store' }
    })
  }

  let payload
  if (parsed.isBin) {
    const raw = await up.arrayBuffer()
    payload = patchB3dmToKtx2Binary(raw)
  } else {
    // Rewrite .b3dm references to .bin so browser client fetches pre-patched KTX2 payloads cleanly.
    const txt = await up.text()
    payload = new TextEncoder().encode(txt.replace(/\.b3dm\b/g, '.bin'))
  }

  const res = new Response(request.method === 'HEAD' ? null : payload, {
    status: 200,
    headers: { ...baseHeaders, 'X-HK3D-Source': 'origin-fill' }
  })

  if (env?.HK3D && ctx?.waitUntil) {
    ctx.waitUntil(
      env.HK3D.put(parsed.r2Key, payload, {
        httpMetadata: { contentType: parsed.contentType, cacheControl: CACHE_CONTROL }
      }).catch(() => {})
    )
  }
  if (cache && ctx?.waitUntil) {
    ctx.waitUntil(cache.put(cacheReq, new Response(payload, { status: 200, headers: { ...baseHeaders, 'X-HK3D-Source': 'edge' } })).catch(() => {}))
  }
  return res
}

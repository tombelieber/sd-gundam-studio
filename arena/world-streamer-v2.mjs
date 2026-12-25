// Quadtree 3-Tier HLOD Streamer for HK-WorldPack v2 (15x12 km Hong Kong Metro).
// Streams collision slabs and Hero Landmark assets on demand by camera distance
// with strict LRU eviction and VRAM budgets (Mobile <=160 MB, Desktop <=280 MB,
// Desktop Ultra q=3 <=420 MB). Keeps programsDelta === 0 (no runtime shader compiles).

export const TIER_BUDGET_BYTES = Object.freeze({
  mobile: 160 * 1024 * 1024,
  desktop: 280 * 1024 * 1024,
  ultra: 420 * 1024 * 1024
})

export const LOD_DISTANCES = Object.freeze({
  lod0: 250,
  lod1: 500,
  landmarkLod0: 350,
  landmarkLod1: 900
})

export function resolveBudgetBytes(quality = 2, isMobile = false) {
  if (isMobile || quality <= 1) return TIER_BUDGET_BYTES.mobile
  if (quality >= 3) return TIER_BUDGET_BYTES.ultra
  return TIER_BUDGET_BYTES.desktop
}

export function createWorldStreamerV2({
  baseUrl = '/world-v2/',
  fetchImpl = globalThis.fetch,
  onTileLoaded = null,
  onTileEvicted = null,
  parseLandmark = null,
  budgetBytes = TIER_BUDGET_BYTES.desktop
} = {}) {
  let manifest = null
  let maxBytes = budgetBytes
  let residentBytes = 0
  let tickSeq = 0
  const resident = new Map() // key -> { key, bytes, lastUsed, kind, data, dispose }
  const inflight = new Set()

  function evictIfNeeded() {
    while (residentBytes > maxBytes && resident.size > 0) {
      let oldestKey = null
      let oldestUsed = Infinity
      for (const [k, entry] of resident) {
        if (entry.lastUsed < oldestUsed) {
          oldestUsed = entry.lastUsed
          oldestKey = k
        }
      }
      if (!oldestKey) break
      const entry = resident.get(oldestKey)
      resident.delete(oldestKey)
      residentBytes = Math.max(0, residentBytes - entry.bytes)
      try { entry.dispose?.() } catch {}
      onTileEvicted?.(entry.key, entry)
    }
  }

  async function loadManifest() {
    if (manifest) return manifest
    if (typeof fetchImpl !== 'function') return null
    const url = baseUrl.replace(/\/+$/, '/') + 'manifest.json'
    const res = await fetchImpl(url)
    if (!res?.ok) return null
    manifest = await res.json()
    return manifest
  }

  async function fetchAsset(key, uri, kind, estBytes) {
    if (resident.has(key) || inflight.has(key) || typeof fetchImpl !== 'function') return
    inflight.add(key)
    try {
      const url = baseUrl.replace(/\/+$/, '/') + uri.replace(/^\/+/, '')
      const res = await fetchImpl(url)
      if (!res?.ok) return
      const buf = await res.arrayBuffer()
      const bytes = Math.max(buf.byteLength, estBytes | 0)
      let object3d = null
      if (kind === 'landmark' && typeof parseLandmark === 'function' && buf.byteLength >= 12) {
        const magic = new DataView(buf).getUint32(0, true)
        if (magic === 0x46546c67) {
          object3d = await parseLandmark(buf, key)
        }
      }
      const entry = {
        key,
        kind,
        uri,
        bytes,
        lastUsed: tickSeq,
        data: buf,
        object3d,
        dispose: () => {
          entry.data = null
          if (entry.object3d) {
            entry.object3d.removeFromParent?.()
            entry.object3d.traverse?.(node => {
              node.geometry?.dispose?.()
              if (Array.isArray(node.material)) node.material.forEach(m => m?.dispose?.())
              else node.material?.dispose?.()
            })
            entry.object3d = null
          }
        }
      }
      resident.set(key, entry)
      residentBytes += bytes
      evictIfNeeded()
      onTileLoaded?.(key, entry)
    } catch {
      // Transient streaming miss stays non-fatal; retried on next camera pass.
    } finally {
      inflight.delete(key)
    }
  }

  function desiredLod(dist, isLandmark = false) {
    const d0 = isLandmark ? LOD_DISTANCES.landmarkLod0 : LOD_DISTANCES.lod0
    const d1 = isLandmark ? LOD_DISTANCES.landmarkLod1 : LOD_DISTANCES.lod1
    if (dist <= d0) return 0
    if (dist <= d1) return 1
    return 2
  }

  function update(camX, camZ) {
    if (!manifest) return { activeTiles: 0, activeLandmarks: 0, residentBytes }
    tickSeq++
    let activeTiles = 0
    let activeLandmarks = 0

    for (let i = 0; i < manifest.tiles.length; i++) {
      const tile = manifest.tiles[i]
      const dist = Math.hypot(tile.cx - camX, tile.cz - camZ)
      const lod = desiredLod(dist, false)
      const key = `tile:${tile.id}`
      const hit = resident.get(key)
      if (hit) {
        hit.lastUsed = tickSeq
        activeTiles++
      } else if (lod <= 1 && tile.collisionUri) {
        fetchAsset(key, tile.collisionUri, 'tile', tile.estBytes || 0)
      }
    }

    for (let i = 0; i < manifest.landmarks.length; i++) {
      const lm = manifest.landmarks[i]
      const dist = Math.hypot(lm.x - camX, lm.z - camZ) - (lm.radius || 0)
      const lod = desiredLod(Math.max(0, dist), true)
      const key = `lm:${lm.slug}`
      const hit = resident.get(key)
      if (hit) {
        hit.lastUsed = tickSeq
        activeLandmarks++
      } else if (lod <= 1 && lm.meshUri) {
        fetchAsset(key, lm.meshUri, 'landmark', 250_000)
      }
    }

    return { activeTiles, activeLandmarks, residentBytes, maxBytes }
  }

  function setBudgetBytes(next) {
    maxBytes = Math.max(1, next)
    evictIfNeeded()
  }

  function setManifest(m) {
    manifest = m
  }

  function dispose() {
    for (const [k, entry] of resident) {
      try { entry.dispose?.() } catch {}
      onTileEvicted?.(k, entry)
    }
    resident.clear()
    inflight.clear()
    residentBytes = 0
  }

  return {
    loadManifest,
    setManifest,
    getManifest: () => manifest,
    update,
    desiredLod,
    setBudgetBytes,
    getStats: () => ({ residentCount: resident.size, inflightCount: inflight.size, residentBytes, maxBytes }),
    setNightFactor: night => {
      const k = Math.max(0.15, Math.min(2.2, 0.25 + night * 1.95))
      for (const entry of resident.values()) {
        if (entry.kind !== 'landmark' || !entry.object3d) continue
        entry.object3d.traverse?.(node => {
          const mat = node.material
          if (!mat) return
          const mats = Array.isArray(mat) ? mat : [mat]
          for (const m of mats) {
            if (m && typeof m.emissiveIntensity === 'number' && m.userData?._baseEmissive !== undefined) {
              m.emissiveIntensity = m.userData._baseEmissive * k
            }
          }
        })
      }
    },
    dispose
  }
}

/**
 * Mount parsed standard binary asset landmarks inside a parent group while
 * recording authored emissive intensities for smooth day/night modulation.
 */
export function attachLandmarkObject(parent, gltfScene, meta) {
  if (!parent || !gltfScene) return null
  gltfScene.name = `HKLandmark:${meta?.slug || 'unknown'}`
  if (meta) {
    gltfScene.position.set(meta.x || 0, meta.y || 0, meta.z || 0)
    gltfScene.rotation.y = meta.yaw || 0
  }
  gltfScene.traverse?.(node => {
    if (!node.material) return
    const mats = Array.isArray(node.material) ? node.material : [node.material]
    for (const m of mats) {
      if (m && typeof m.emissiveIntensity === 'number' && m.userData) {
        if (m.userData._baseEmissive === undefined) m.userData._baseEmissive = m.emissiveIntensity
      }
    }
  })
  parent.add(gltfScene)
  return gltfScene
}

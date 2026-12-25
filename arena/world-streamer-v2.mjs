// Quadtree 3-Tier HLOD Streamer for HK-WorldPack v2 (15x12 km Hong Kong Metro).
// Streams collision slabs and Hero Landmark assets on demand by camera distance
// with strict LRU eviction and VRAM budgets (Mobile <=160 MB, Desktop <=280 MB,
// Desktop Ultra q=3 <=420 MB). Keeps programsDelta === 0 (no runtime shader compiles).
import { createTrafficBubble, MTR_LINES } from './traffic-ai-v2.mjs'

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
  streamTiles = true,
  budgetBytes = TIER_BUDGET_BYTES.desktop
} = {}) {
  let manifest = null
  let maxBytes = budgetBytes
  let residentBytes = 0
  let tickSeq = 0
  let lastNight = NaN
  let lastNightCount = -1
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
              if (Array.isArray(node.material)) node.material.forEach(m => { if (!m?.userData?._sharedPool) m?.dispose?.() })
              else if (!node.material?.userData?._sharedPool) node.material?.dispose?.()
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

    if (streamTiles && Array.isArray(manifest.tiles)) {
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
    setNightFactor: (night, force = false) => {
      if (!force && Math.abs(night - lastNight) < 0.01 && resident.size === lastNightCount) return
      lastNight = night
      lastNightCount = resident.size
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
    invalidateNight: () => { lastNightCount = -1 },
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
  if (typeof gltfScene.updateMatrix === 'function') {
    gltfScene.matrixAutoUpdate = false
    gltfScene.updateMatrix()
    gltfScene.updateMatrixWorld?.(true)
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

/**
 * Zero-dependency binary asset parser for standard 0x46546c67 containers.
 * Decodes JSON + BIN chunks directly into THREE.Group/Mesh with PBR materials
 * and records authored emissives for day/night modulation.
 */
export function parseBinaryGlTF(arrayBuffer, THREE, sharedMats = null) {
  if (!arrayBuffer || arrayBuffer.byteLength < 20 || !THREE) return null
  const dv = new DataView(arrayBuffer)
  if (dv.getUint32(0, true) !== 0x46546c67) return null // 'glTF'
  const totalLen = dv.getUint32(8, true)
  let off = 12
  let json = null
  let bin = null
  while (off + 8 <= Math.min(totalLen, arrayBuffer.byteLength)) {
    const chunkLen = dv.getUint32(off, true)
    const chunkType = dv.getUint32(off + 4, true)
    const start = off + 8
    const end = start + chunkLen
    if (end > arrayBuffer.byteLength) break
    if (chunkType === 0x4e4f534a) {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(arrayBuffer, start, chunkLen)))
    } else if (chunkType === 0x004e4942) {
      bin = new Uint8Array(arrayBuffer, start, chunkLen)
    }
    off = end
  }
  if (!json || !bin) return null

  const accessors = json.accessors || []
  const views = json.bufferViews || []
  const getSharedMat = (bc, metalness, roughness, em, doubleSided) => {
    const key = `${bc[0].toFixed(3)},${bc[1].toFixed(3)},${bc[2].toFixed(3)}|${metalness.toFixed(2)}|${roughness.toFixed(2)}|${em[0].toFixed(3)},${em[1].toFixed(3)},${em[2].toFixed(3)}|${doubleSided ? 1 : 0}`
    if (sharedMats?.has(key)) return sharedMats.get(key)
    const hasEm = em[0] > 0 || em[1] > 0 || em[2] > 0
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(bc[0], bc[1], bc[2]),
      metalness,
      roughness,
      emissive: new THREE.Color(em[0], em[1], em[2]),
      emissiveIntensity: hasEm ? 1.0 : 0.0,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide
    })
    mat.userData._baseEmissive = hasEm ? 1.0 : 0.0
    if (sharedMats) mat.userData._sharedPool = true
    sharedMats?.set(key, mat)
    return mat
  }
  const mats = (json.materials || []).map(m => {
    const pbr = m.pbrMetallicRoughness || {}
    const bc = pbr.baseColorFactor || [0.8, 0.8, 0.8, 1]
    const em = m.emissiveFactor || [0, 0, 0]
    const metalness = typeof pbr.metallicFactor === 'number' ? pbr.metallicFactor : 0.2
    const roughness = typeof pbr.roughnessFactor === 'number' ? pbr.roughnessFactor : 0.6
    return getSharedMat(bc, metalness, roughness, em, Boolean(m.doubleSided))
  })

  function readAccessor(idx) {
    const acc = accessors[idx]
    if (!acc) return null
    const bv = views[acc.bufferView]
    if (!bv) return null
    const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0)
    const compCount = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4
    const len = acc.count * compCount
    if (acc.componentType === 5126) {
      return { array: new Float32Array(bin.buffer.slice(bin.byteOffset + byteOff, bin.byteOffset + byteOff + len * 4)), itemSize: compCount }
    }
    if (acc.componentType === 5123) {
      return { array: new Uint16Array(bin.buffer.slice(bin.byteOffset + byteOff, bin.byteOffset + byteOff + len * 2)), itemSize: compCount }
    }
    if (acc.componentType === 5125) {
      return { array: new Uint32Array(bin.buffer.slice(bin.byteOffset + byteOff, bin.byteOffset + byteOff + len * 4)), itemSize: compCount }
    }
    return null
  }

  const group = new THREE.Group()
  const meshes = json.meshes || []
  const nodes = json.nodes || []
  const defaultMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.6, metalness: 0.2 })

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (typeof n.mesh !== 'number') continue
    const meshDef = meshes[n.mesh]
    if (!meshDef) continue
    const holder = new THREE.Group()
    if (n.name) holder.name = n.name
    if (Array.isArray(n.translation)) holder.position.set(n.translation[0], n.translation[1], n.translation[2])
    if (Array.isArray(n.rotation)) holder.quaternion.set(n.rotation[0], n.rotation[1], n.rotation[2], n.rotation[3])
    if (Array.isArray(n.scale)) holder.scale.set(n.scale[0], n.scale[1], n.scale[2])
    for (let p = 0; p < (meshDef.primitives || []).length; p++) {
      const prim = meshDef.primitives[p]
      const pos = readAccessor(prim.attributes?.POSITION)
      if (!pos) continue
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(pos.array, pos.itemSize))
      const norm = readAccessor(prim.attributes?.NORMAL)
      if (norm) geo.setAttribute('normal', new THREE.BufferAttribute(norm.array, norm.itemSize))
      else geo.computeVertexNormals()
      const idx = typeof prim.indices === 'number' ? readAccessor(prim.indices) : null
      if (idx) geo.setIndex(new THREE.BufferAttribute(idx.array, 1))
      const mat = typeof prim.material === 'number' && mats[prim.material] ? mats[prim.material] : defaultMat
      const meshObj = new THREE.Mesh(geo, mat)
      meshObj.matrixAutoUpdate = false
      meshObj.updateMatrix()
      holder.add(meshObj)
    }
    holder.matrixAutoUpdate = false
    holder.updateMatrix()
    group.add(holder)
  }
  return group
}

/**
 * Live scene controller for HK-WorldPack v2 (10 Blender Hero Landmarks + 3x8-car MTR trains).
 * Mounted lazily ONLY in Free Flight / Open-World; zero overhead in Kowloon 5v5 Clash.
 */
export function createLiveWorldV2(scene, baseUrl, THREE, { budgetBytes = TIER_BUDGET_BYTES.desktop } = {}) {
  const root = new THREE.Group()
  root.name = 'HKWorldV2'
  scene.add(root)

  const landmarkMetaByKey = new Map()
  const matPool = new Map()
  const pendingMounts = []
  let lastCheckX = Infinity
  let lastCheckZ = Infinity
  const streamer = createWorldStreamerV2({
    baseUrl,
    budgetBytes,
    streamTiles: false,
    parseLandmark: async (buf, key) => {
      const obj = parseBinaryGlTF(buf, THREE, matPool)
      const meta = landmarkMetaByKey.get(key)
      if (obj) pendingMounts.push({ obj, meta })
      return obj || null
    }
  })

  // Single instanced draw call for 3 lines x 8-car elevated MTR trains
  const carGeo = new THREE.BoxGeometry(3.1, 0.78, 0.62)
  const carMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.55, roughness: 0.28, emissive: 0x38bdf8, emissiveIntensity: 0.25 })
  const trainMesh = new THREE.InstancedMesh(carGeo, carMat, MTR_LINES.length * 8)
  trainMesh.name = 'MTR8CarTrains'
  trainMesh.frustumCulled = false
  root.add(trainMesh)

  const traffic = createTrafficBubble(32)
  const trainsOut = new Array(MTR_LINES.length)
  const mat4 = new THREE.Matrix4()
  const posV = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scaleV = new THREE.Vector3(1, 1, 1)
  const upAxis = new THREE.Vector3(0, 1, 0)
  let initialized = false
  let initPromise = null

  function ensureInit() {
    if (initialized || initPromise) return initPromise
    initPromise = streamer.loadManifest().then(m => {
      if (m?.landmarks) {
        for (let i = 0; i < m.landmarks.length; i++) {
          const lm = m.landmarks[i]
          landmarkMetaByKey.set(`lm:${lm.slug}`, lm)
        }
      }
      initialized = true
      return m
    }).catch(() => null)
    return initPromise
  }

  function update(camX, camZ, dt = 1 / 60, nightFactor = 0, clockSec = 0) {
    if (!initialized) {
      ensureInit()
      return
    }
    root.visible = true
    // Movement hysteresis prevents camera-orbit boundary thrashing and mid-pan uploads.
    if (Math.hypot(camX - lastCheckX, camZ - lastCheckZ) >= 36) {
      lastCheckX = camX
      lastCheckZ = camZ
      streamer.update(camX, camZ)
    }
    // Pace landmark scene-graph mounts to at most 1 per frame.
    if (pendingMounts.length > 0) {
      const next = pendingMounts.shift()
      attachLandmarkObject(root, next.obj, next.meta)
      streamer.invalidateNight()
    }
    streamer.setNightFactor(nightFactor)
    traffic.step(dt, camX, camZ, trainsOut, clockSec)
    carMat.emissiveIntensity = 0.15 + nightFactor * 0.85
    let slot = 0
    for (let l = 0; l < trainsOut.length; l++) {
      const tr = trainsOut[l]
      if (!tr) continue
      const wp = MTR_LINES[l].waypoints
      const yaw = Math.atan2(-(wp[wp.length - 1][1] - wp[0][1]), wp[wp.length - 1][0] - wp[0][0])
      quat.setFromAxisAngle(upAxis, yaw)
      const dx = Math.cos(yaw) * 3.35
      const dz = -Math.sin(yaw) * 3.35
      for (let c = 0; c < 8; c++) {
        posV.set(tr.x + (c - 3.5) * dx, tr.y, tr.z + (c - 3.5) * dz)
        mat4.compose(posV, quat, scaleV)
        trainMesh.setMatrixAt(slot++, mat4)
      }
    }
    trainMesh.count = slot
    trainMesh.instanceMatrix.needsUpdate = true
  }

  function hide() {
    root.visible = false
  }

  function dispose() {
    pendingMounts.length = 0
    streamer.dispose()
    for (const m of matPool.values()) m?.dispose?.()
    matPool.clear()
    carGeo.dispose()
    carMat.dispose()
    root.removeFromParent()
  }

  return { root, ensureInit, update, hide, dispose, getStats: streamer.getStats }
}

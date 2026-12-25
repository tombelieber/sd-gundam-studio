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
 * Bakes node transforms & PBR base/emissive factors into at most 2 merged
 * vertex-colored BufferGeometries (opaque + emissive) sharing pre-compiled
 * materials so WebGPU never compiles new render pipelines during flight.
 */
export function parseBinaryGlTF(arrayBuffer, THREE, shared = null) {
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
  const matDefs = json.materials || []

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

  const opaquePos = []
  const opaqueNorm = []
  const opaqueCol = []
  const emissivePos = []
  const emissiveNorm = []
  const emissiveCol = []

  const meshes = json.meshes || []
  const nodes = json.nodes || []
  const nodeMat = new THREE.Matrix4()
  const normMat = new THREE.Matrix3()
  const tV = new THREE.Vector3()
  const qV = new THREE.Quaternion()
  const sV = new THREE.Vector3()
  const vPos = new THREE.Vector3()
  const vNrm = new THREE.Vector3()
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const p2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (typeof n.mesh !== 'number') continue
    const meshDef = meshes[n.mesh]
    if (!meshDef) continue
    tV.set(n.translation?.[0] ?? 0, n.translation?.[1] ?? 0, n.translation?.[2] ?? 0)
    qV.set(n.rotation?.[0] ?? 0, n.rotation?.[1] ?? 0, n.rotation?.[2] ?? 0, n.rotation?.[3] ?? 1)
    sV.set(n.scale?.[0] ?? 1, n.scale?.[1] ?? 1, n.scale?.[2] ?? 1)
    nodeMat.compose(tV, qV, sV)
    normMat.getNormalMatrix(nodeMat)

    for (let p = 0; p < (meshDef.primitives || []).length; p++) {
      const prim = meshDef.primitives[p]
      const pos = readAccessor(prim.attributes?.POSITION)
      if (!pos) continue
      const norm = readAccessor(prim.attributes?.NORMAL)
      const idx = typeof prim.indices === 'number' ? readAccessor(prim.indices) : null
      const md = typeof prim.material === 'number' ? (matDefs[prim.material] || {}) : {}
      const bc = md.pbrMetallicRoughness?.baseColorFactor || [0.75, 0.78, 0.82, 1]
      const em = md.emissiveFactor || [0, 0, 0]
      const isEmissive = Math.max(em[0], em[1], em[2]) > 0.05

      // glTF baseColorFactor & emissiveFactor are already linear RGB.
      const r = isEmissive ? Math.min(1, bc[0] * 0.45 + em[0] * 0.95) : Math.min(1, bc[0])
      const g = isEmissive ? Math.min(1, bc[1] * 0.45 + em[1] * 0.95) : Math.min(1, bc[1])
      const b = isEmissive ? Math.min(1, bc[2] * 0.45 + em[2] * 0.95) : Math.min(1, bc[2])
      const outP = isEmissive ? emissivePos : opaquePos
      const outN = isEmissive ? emissiveNorm : opaqueNorm
      const outC = isEmissive ? emissiveCol : opaqueCol

      const triCount = idx ? Math.floor(idx.array.length / 3) : Math.floor(pos.array.length / 9)
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.array[t * 3] : t * 3
        const i1 = idx ? idx.array[t * 3 + 1] : t * 3 + 1
        const i2 = idx ? idx.array[t * 3 + 2] : t * 3 + 2
        const a0 = i0 * 3, a1 = i1 * 3, a2 = i2 * 3
        p0.set(pos.array[a0], pos.array[a0 + 1], pos.array[a0 + 2]).applyMatrix4(nodeMat)
        p1.set(pos.array[a1], pos.array[a1 + 1], pos.array[a1 + 2]).applyMatrix4(nodeMat)
        p2.set(pos.array[a2], pos.array[a2 + 1], pos.array[a2 + 2]).applyMatrix4(nodeMat)

        let fx = 0, fy = 1, fz = 0
        if (!norm) {
          e1.subVectors(p1, p0)
          e2.subVectors(p2, p0)
          vNrm.crossVectors(e1, e2)
          if (vNrm.lengthSq() > 1e-10) vNrm.normalize()
          else vNrm.set(0, 1, 0)
          fx = vNrm.x; fy = vNrm.y; fz = vNrm.z
        }

        outP.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z)
        if (norm) {
          for (const ai of [a0, a1, a2]) {
            vNrm.set(norm.array[ai], norm.array[ai + 1], norm.array[ai + 2]).applyMatrix3(normMat)
            if (vNrm.lengthSq() > 1e-10) vNrm.normalize()
            else vNrm.set(0, 1, 0)
            outN.push(vNrm.x, vNrm.y, vNrm.z)
          }
        } else {
          outN.push(fx, fy, fz, fx, fy, fz, fx, fy, fz)
        }
        outC.push(r, g, b, r, g, b, r, g, b)
      }
    }
  }

  const group = new THREE.Group()
  const makeMerged = (posArr, normArr, colArr, mat, name) => {
    if (!posArr.length) return
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(posArr), 3))
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normArr), 3))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colArr), 3))
    const m = new THREE.Mesh(geo, mat)
    m.name = name
    m.matrixAutoUpdate = false
    m.updateMatrix()
    group.add(m)
  }

  const opaqueMat = shared?.opaqueMat || new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.36, metalness: 0.42, side: THREE.DoubleSide
  })
  const emissiveMat = shared?.emissiveMat || new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide
  })
  if (shared?.opaqueMat) opaqueMat.userData._sharedPool = true
  if (shared?.emissiveMat) emissiveMat.userData._sharedPool = true

  makeMerged(opaquePos, opaqueNorm, opaqueCol, opaqueMat, 'MergedOpaque')
  makeMerged(emissivePos, emissiveNorm, emissiveCol, emissiveMat, 'MergedEmissive')
  return group
}

/**
 * Live scene controller for HK-WorldPack v2 (10 Blender Hero Landmarks + 3x8-car MTR trains).
 * Mounted lazily ONLY in Free Flight / Open-World; zero overhead in Kowloon 5v5 Clash.
 * Uses strictly 2 shared landmark materials + 1 instanced train material pre-compiled
 * inside airspace prepareFlightAsync() for zero mid-flight WebGPU pipeline stalls.
 */
export function createLiveWorldV2(scene, baseUrl, THREE, { budgetBytes = TIER_BUDGET_BYTES.desktop } = {}) {
  const root = new THREE.Group()
  root.name = 'HKWorldV2'
  root.visible = false
  scene.add(root)

  const opaqueMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.36, metalness: 0.42, side: THREE.DoubleSide
  })
  opaqueMat.userData._sharedPool = true
  const emissiveMat = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide
  })
  emissiveMat.userData._sharedPool = true
  const shared = { opaqueMat, emissiveMat }

  // Tiny hidden 1-triangle prewarm meshes keep both shared landmark pipelines
  // compiled into both main and ocean-mirror WebGPU passes before flight starts.
  const makePrewarmTri = (mat, name) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3))
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3))
    const m = new THREE.Mesh(geo, mat)
    m.name = name
    m.position.set(0, -500, 0)
    m.scale.setScalar(0.0001)
    m.frustumCulled = false
    m.matrixAutoUpdate = false
    m.updateMatrix()
    root.add(m)
    return geo
  }
  const prewarmOpaqueGeo = makePrewarmTri(opaqueMat, 'WorldV2PrewarmOpaque')
  const prewarmEmissiveGeo = makePrewarmTri(emissiveMat, 'WorldV2PrewarmEmissive')

  const landmarkMetaByKey = new Map()
  const pendingMounts = []
  let lastCheckX = Infinity
  let lastCheckZ = Infinity
  let lastNight = NaN
  const streamer = createWorldStreamerV2({
    baseUrl,
    budgetBytes,
    streamTiles: false,
    parseLandmark: async (buf, key) => {
      const obj = parseBinaryGlTF(buf, THREE, shared)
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
  const mat4 = new THREE.Matrix4()
  const posV = new THREE.Vector3(0, -500, 0)
  const quat = new THREE.Quaternion()
  const scaleV = new THREE.Vector3(0.0001, 0.0001, 0.0001)
  const upAxis = new THREE.Vector3(0, 1, 0)
  mat4.compose(posV, quat, scaleV)
  trainMesh.setMatrixAt(0, mat4)
  trainMesh.count = 1
  trainMesh.instanceMatrix.needsUpdate = true
  root.add(trainMesh)
  scaleV.set(1, 1, 1)

  const traffic = createTrafficBubble(32)
  const trainsOut = MTR_LINES.map(l => ({ id: l.id, x: 0, y: l.y, z: 0, cars: 8 }))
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
    }
    if (Math.abs(nightFactor - lastNight) >= 0.01) {
      lastNight = nightFactor
      emissiveMat.color.setScalar(0.65 + nightFactor * 0.95)
      carMat.emissiveIntensity = 0.15 + nightFactor * 0.85
    }
    traffic.step(dt, camX, camZ, trainsOut, clockSec)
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
    prewarmOpaqueGeo.dispose()
    prewarmEmissiveGeo.dispose()
    opaqueMat.dispose()
    emissiveMat.dispose()
    carGeo.dispose()
    carMat.dispose()
    root.removeFromParent()
  }

  return { root, prewarmRoots: () => [root], ensureInit, update, hide, dispose, getStats: streamer.getStats }
}

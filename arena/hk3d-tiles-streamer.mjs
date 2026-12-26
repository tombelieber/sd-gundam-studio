// Official Dec 2026 HKSAR Lands Department 3D-PHOTO Adaptive SSE 3D Tiles 1.1 Streamer.
// Streams real photorealistic Hong Kong tiles (Kai Tak Sports Park 2026, AIRSIDE, Cruise
// Terminal, West Kowloon, Central, Victoria Harbour) from /api/hk3d/* (Edge + R2 proxy)
// with Float64 ECEF -> HK game-space alignment, KTX2 ETC1S GPU-compressed textures,
// shared pre-compiled TSL Day/Sunset/Night/Typhoon relighting (programsDelta === 0),
// core destructible CBD exclusion box (liftable via setFullPhotoMode), 1-tile/frame mount
// pacing, and strict VRAM LRU eviction.
// Attribution: © The Government of the Hong Kong Special Administrative Region,
// Lands Department. Source via CSDI Portal and 3d.map.gov.hk.

import {
  createHk3dRelightMaterial,
  createHk3dRelightState,
  disposeHk3dRelightMaterial
} from './hk3d-relight-tsl.mjs'

const WGS84_A = 6378137.0
const WGS84_F = 1 / 298.257223563
const WGS84_E2 = 2 * WGS84_F - WGS84_F * WGS84_F
const RAD2DEG = 180 / Math.PI
const DEG2RAD = Math.PI / 180

// Exact verified atelier-05 HK projection constants (1 game unit = 5 meters)
export const HK_ORIGIN_LON = 114.1665
export const HK_ORIGIN_LAT = 22.291
export const HK_SCALE_LON = 20600
export const HK_SCALE_LAT = 22150
export const HK_SCALE_ALT = 0.2
export const HK_SEA_LEVEL_OFFSET = -1.28

// Core destructible Victoria Harbour CBD exclusion box (disabled when fullPhotoMode=true)
export const CORE_DESTRUCTIBLE_BOX = Object.freeze({
  minX: -248,
  maxX: 248,
  minZ: -308,
  maxZ: 308
})

export const HK3D_BUDGET_BYTES = Object.freeze({
  mobile: 88 * 1024 * 1024,
  desktop: 200 * 1024 * 1024,
  ultra: 380 * 1024 * 1024
})

export function resolveHk3dBudgetBytes(quality = 2, isMobile = false) {
  if (isMobile || quality <= 1) return HK3D_BUDGET_BYTES.mobile
  if (quality >= 3) return HK3D_BUDGET_BYTES.ultra
  return HK3D_BUDGET_BYTES.desktop
}

export function ecefToLonLatAlt(X, Y, Z) {
  const p = Math.hypot(X, Y)
  const lon = Math.atan2(Y, X)
  let lat = Math.atan2(Z, p * (1 - WGS84_E2))
  for (let i = 0; i < 4; i++) {
    const s = Math.sin(lat)
    const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * s * s)
    lat = Math.atan2(Z + WGS84_E2 * N * s, p)
  }
  const s = Math.sin(lat)
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * s * s)
  const c = Math.cos(lat)
  const alt = Math.abs(c) > 1e-6 ? p / c - N : Math.abs(Z) - N * (1 - WGS84_E2)
  return { lonDeg: lon * RAD2DEG, latDeg: lat * RAD2DEG, altM: alt }
}

export function lonLatAltToGame(lonDeg, latDeg, altM) {
  return {
    x: (lonDeg - HK_ORIGIN_LON) * HK_SCALE_LON,
    y: altM * HK_SCALE_ALT + HK_SEA_LEVEL_OFFSET,
    z: (HK_ORIGIN_LAT - latDeg) * HK_SCALE_LAT
  }
}

export function ecefToGame(X, Y, Z) {
  const { lonDeg, latDeg, altM } = ecefToLonLatAlt(X, Y, Z)
  return lonLatAltToGame(lonDeg, latDeg, altM)
}

export function gameToEcef(gx, gy, gz) {
  const lon = (gx / HK_SCALE_LON + HK_ORIGIN_LON) * DEG2RAD
  const lat = (HK_ORIGIN_LAT - gz / HK_SCALE_LAT) * DEG2RAD
  const alt = (gy - HK_SEA_LEVEL_OFFSET) / HK_SCALE_ALT
  const s = Math.sin(lat)
  const c = Math.cos(lat)
  const N = WGS84_A / Math.sqrt(1 - WGS84_E2 * s * s)
  return [
    (N + alt) * c * Math.cos(lon),
    (N + alt) * c * Math.sin(lon),
    (N * (1 - WGS84_E2) + alt) * s
  ]
}

export function mat4Mul(a, b) {
  const out = new Float64Array(16)
  for (let col = 0; col < 4; col++) {
    const c4 = col * 4
    const b0 = b[c4], b1 = b[c4 + 1], b2 = b[c4 + 2], b3 = b[c4 + 3]
    out[c4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
    out[c4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
    out[c4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
    out[c4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
  }
  return out
}

export function mat4Identity() {
  const m = new Float64Array(16)
  m[0] = m[5] = m[10] = m[15] = 1
  return m
}

export function transformPoint4(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14]
  ]
}

export function isInsideCoreDestructible(gx, gz) {
  return (
    gx >= CORE_DESTRUCTIBLE_BOX.minX &&
    gx <= CORE_DESTRUCTIBLE_BOX.maxX &&
    gz >= CORE_DESTRUCTIBLE_BOX.minZ &&
    gz <= CORE_DESTRUCTIBLE_BOX.maxZ
  )
}

export function resolveTilesetRelUri(parentJsonRel, childUri) {
  const clean = String(childUri || '').replace(/\.b3dm\b/g, '.bin').replace(/^\.\//, '')
  if (!clean) return ''
  if (clean.startsWith('/')) return clean.replace(/^\/+/, '')
  const slash = parentJsonRel.lastIndexOf('/')
  const dir = slash >= 0 ? parentJsonRel.slice(0, slash + 1) : ''
  const parts = (dir + clean).split('/')
  const out = []
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (!p || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  return out.join('/')
}

/**
 * Parses a patched HKSAR 3D-PHOTO `.bin` (standard glTF 2.0 binary container with
 * embedded image/ktx2 texture) into a non-indexed Float32 geometry centered around
 * its Float64 HK game-space anchor (zero floating-point jitter 15km from origin),
 * crisp face normals for Day/Sunset/Night/Rain relighting, and the raw KTX2 buffer.
 */
export function parseHk3dBinaryTile(arrayBuffer, worldTransform) {
  if (!arrayBuffer || arrayBuffer.byteLength < 20) return null
  const dv = new DataView(arrayBuffer)
  if (dv.getUint32(0, true) !== 0x46546c67) return null // 'glTF'
  const totalLen = Math.min(dv.getUint32(8, true), arrayBuffer.byteLength)
  let off = 12
  let json = null
  let bin = null
  while (off + 8 <= totalLen) {
    const chunkLen = dv.getUint32(off, true)
    const chunkType = dv.getUint32(off + 4, true)
    const start = off + 8
    const end = start + chunkLen
    if (end > totalLen) break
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
  const readAccessor = idx => {
    const acc = accessors[idx]
    if (!acc) return null
    const bv = views[acc.bufferView]
    if (!bv) return null
    const byteOff = (bv.byteOffset || 0) + (acc.byteOffset || 0)
    const itemSize = acc.type === 'SCALAR' ? 1 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC3' ? 3 : 4
    const len = acc.count * itemSize
    const absOff = bin.byteOffset + byteOff
    const stride = bv.byteStride || 0
    if (acc.componentType === 5126) {
      if (stride && stride !== itemSize * 4) {
        const out = new Float32Array(len)
        const fdv = new DataView(bin.buffer, absOff, acc.count * stride)
        for (let i = 0; i < acc.count; i++) {
          for (let c = 0; c < itemSize; c++) out[i * itemSize + c] = fdv.getFloat32(i * stride + c * 4, true)
        }
        return { array: out, itemSize }
      }
      const arr = (absOff % 4 === 0)
        ? new Float32Array(bin.buffer, absOff, len)
        : new Float32Array(bin.buffer.slice(absOff, absOff + len * 4))
      return { array: arr, itemSize }
    }
    if (acc.componentType === 5123) {
      const arr = (absOff % 2 === 0)
        ? new Uint16Array(bin.buffer, absOff, len)
        : new Uint16Array(bin.buffer.slice(absOff, absOff + len * 2))
      return { array: arr, itemSize }
    }
    if (acc.componentType === 5125) {
      const arr = (absOff % 4 === 0)
        ? new Uint32Array(bin.buffer, absOff, len)
        : new Uint32Array(bin.buffer.slice(absOff, absOff + len * 4))
      return { array: arr, itemSize }
    }
    return null
  }

  // Extract ALL embedded image buffer views (multi-primitive HKSAR tiles carry 1..9 KTX2 images!)
  const images = json.images || []
  const textures = json.textures || []
  const materials = json.materials || []
  const imageBuffers = new Map()
  const getImageBuffer = imgIdx => {
    if (imageBuffers.has(imgIdx)) return imageBuffers.get(imgIdx)
    const img = images[imgIdx]
    let slice = null
    if (img && typeof img.bufferView === 'number') {
      const bv = views[img.bufferView]
      if (bv) {
        const s = bin.byteOffset + (bv.byteOffset || 0)
        slice = bin.buffer.slice(s, s + bv.byteLength)
      }
    }
    imageBuffers.set(imgIdx, slice)
    return slice
  }
  const resolvePrimitiveImageIndex = prim => {
    const matDef = typeof prim.material === 'number' ? materials[prim.material] : null
    const texIdx = matDef?.pbrMetallicRoughness?.baseColorTexture?.index
    const texDef = typeof texIdx === 'number' ? textures[texIdx] : null
    const src = texDef?.extensions?.KHR_texture_basisu?.source ?? texDef?.source
    return typeof src === 'number' ? src : 0
  }

  const meshes = json.meshes || []
  const nodes = json.nodes || []
  const m = worldTransform || mat4Identity()

  // Group draws by resolved KTX2 image index so multi-material hero tiles (e.g. Kai Tak Stadium)
  // bind every primitive to its exact authentic HKSAR photographic texture.
  const drawsByImage = new Map()
  let firstDraw = null
  const visitNode = (nodeIdx, parentLocal) => {
    const n = nodes[nodeIdx]
    if (!n) return
    let localM = parentLocal
    if (Array.isArray(n.matrix) && n.matrix.length === 16) {
      localM = mat4Mul(parentLocal, new Float64Array(n.matrix))
    } else if (n.translation) {
      const t = mat4Identity()
      t[12] = n.translation[0] || 0
      t[13] = n.translation[1] || 0
      t[14] = n.translation[2] || 0
      localM = mat4Mul(parentLocal, t)
    }
    if (typeof n.mesh === 'number' && meshes[n.mesh]) {
      const prims = meshes[n.mesh].primitives || []
      for (let p = 0; p < prims.length; p++) {
        const prim = prims[p]
        const pos = readAccessor(prim.attributes?.POSITION)
        if (!pos) continue
        const uv = typeof prim.attributes?.TEXCOORD_0 === 'number' ? readAccessor(prim.attributes.TEXCOORD_0) : null
        const idx = typeof prim.indices === 'number' ? readAccessor(prim.indices) : null
        const triCount = idx ? Math.floor(idx.array.length / 3) : Math.floor(pos.array.length / 9)
        if (triCount <= 0) continue
        const imgIdx = resolvePrimitiveImageIndex(prim)
        const draw = { pos, uv, idx, triCount, localM, imgIdx }
        if (!firstDraw) firstDraw = draw
        let bucket = drawsByImage.get(imgIdx)
        if (!bucket) {
          bucket = { draws: [], totalVerts: 0 }
          drawsByImage.set(imgIdx, bucket)
        }
        bucket.draws.push(draw)
        bucket.totalVerts += triCount * 3
      }
    }
    if (Array.isArray(n.children)) {
      for (let c = 0; c < n.children.length; c++) visitNode(n.children[c], localM)
    }
  }

  const sceneNodes = json.scenes?.[json.scene ?? 0]?.nodes
  if (Array.isArray(sceneNodes) && sceneNodes.length) {
    for (let i = 0; i < sceneNodes.length; i++) visitNode(sceneNodes[i], mat4Identity())
  } else {
    for (let i = 0; i < nodes.length; i++) visitNode(i, mat4Identity())
  }
  if (!firstDraw) return null

  // Compute exact Float64 world anchor from first vertex to keep all Float32 offsets tiny & jitter-free
  const fi0 = firstDraw.idx ? firstDraw.idx.array[0] : 0
  const fx0 = firstDraw.pos.array[fi0 * 3]
  const fy0 = firstDraw.pos.array[fi0 * 3 + 1]
  const fz0 = firstDraw.pos.array[fi0 * 3 + 2]
  const fl0 = transformPoint4(firstDraw.localM, fx0, fy0, fz0)
  // glTF Y-up -> 3D Tiles Z-up: Rx(+90°) = (x, -z, y)
  const fe0 = transformPoint4(m, fl0[0], -fl0[2], fl0[1])
  const anchor = ecefToGame(fe0[0], fe0[1], fe0[2])
  const cx = anchor.x
  const cy = anchor.y
  const cz = anchor.z

  const parts = []
  let totalTris = 0
  let estBytes = 0
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

  for (const [imgIdx, bucket] of drawsByImage) {
    const positions = new Float32Array(bucket.totalVerts * 3)
    const normals = new Float32Array(bucket.totalVerts * 3)
    const uvs = new Float32Array(bucket.totalVerts * 2)
    let vOut = 0
    let uvOut = 0

    for (let d = 0; d < bucket.draws.length; d++) {
      const { pos, uv, idx, triCount, localM } = bucket.draws[d]
      const pa = pos.array
      const ua = uv ? uv.array : null
      const ia = idx ? idx.array : null
      for (let t = 0; t < triCount; t++) {
        const i0 = ia ? ia[t * 3] : t * 3
        const i1 = ia ? ia[t * 3 + 1] : t * 3 + 1
        const i2 = ia ? ia[t * 3 + 2] : t * 3 + 2

        const p0l = transformPoint4(localM, pa[i0 * 3], pa[i0 * 3 + 1], pa[i0 * 3 + 2])
        const p1l = transformPoint4(localM, pa[i1 * 3], pa[i1 * 3 + 1], pa[i1 * 3 + 2])
        const p2l = transformPoint4(localM, pa[i2 * 3], pa[i2 * 3 + 1], pa[i2 * 3 + 2])

        const e0 = transformPoint4(m, p0l[0], -p0l[2], p0l[1])
        const e1 = transformPoint4(m, p1l[0], -p1l[2], p1l[1])
        const e2 = transformPoint4(m, p2l[0], -p2l[2], p2l[1])

        const g0 = ecefToGame(e0[0], e0[1], e0[2])
        const g1 = ecefToGame(e1[0], e1[1], e1[2])
        const g2 = ecefToGame(e2[0], e2[1], e2[2])

        const x0 = g0.x - cx, y0 = g0.y - cy, z0 = g0.z - cz
        const x1 = g1.x - cx, y1 = g1.y - cy, z1 = g1.z - cz
        const x2 = g2.x - cx, y2 = g2.y - cy, z2 = g2.z - cz

        // Crisp geometric triangle face normal in HK game space
        const ax = x1 - x0, ay = y1 - y0, az = z1 - z0
        const bx = x2 - x0, by = y2 - y0, bz = z2 - z0
        let nx = ay * bz - az * by
        let ny = az * bx - ax * bz
        let nz = ax * by - ay * bx
        const nLen = Math.hypot(nx, ny, nz)
        if (nLen > 1e-8) {
          nx /= nLen; ny /= nLen; nz /= nLen
        } else {
          nx = 0; ny = 1; nz = 0
        }

        // Discard flat sea-level photogrammetry water squares so our real animated
        // Victoria Harbour Fresnel ocean & ferry wakes shine seamlessly up to real seawalls.
        const maxGameY = Math.max(g0.y, g1.y, g2.y)
        if (maxGameY < -0.78 && Math.abs(ny) > 0.90) continue

        positions[vOut] = x0; positions[vOut + 1] = y0; positions[vOut + 2] = z0
        positions[vOut + 3] = x1; positions[vOut + 4] = y1; positions[vOut + 5] = z1
        positions[vOut + 6] = x2; positions[vOut + 7] = y2; positions[vOut + 8] = z2

        normals[vOut] = nx; normals[vOut + 1] = ny; normals[vOut + 2] = nz
        normals[vOut + 3] = nx; normals[vOut + 4] = ny; normals[vOut + 5] = nz
        normals[vOut + 6] = nx; normals[vOut + 7] = ny; normals[vOut + 8] = nz
        vOut += 9

        if (ua) {
          uvs[uvOut] = ua[i0 * 2]; uvs[uvOut + 1] = ua[i0 * 2 + 1]
          uvs[uvOut + 2] = ua[i1 * 2]; uvs[uvOut + 3] = ua[i1 * 2 + 1]
          uvs[uvOut + 4] = ua[i2 * 2]; uvs[uvOut + 5] = ua[i2 * 2 + 1]
        }
        uvOut += 6

        if (x0 < minX) minX = x0; if (x0 > maxX) maxX = x0
        if (y0 < minY) minY = y0; if (y0 > maxY) maxY = y0
        if (z0 < minZ) minZ = z0; if (z0 > maxZ) maxZ = z0
        if (x1 < minX) minX = x1; if (x1 > maxX) maxX = x1
        if (y1 < minY) minY = y1; if (y1 > maxY) maxY = y1
        if (z1 < minZ) minZ = z1; if (z1 > maxZ) maxZ = z1
        if (x2 < minX) minX = x2; if (x2 > maxX) maxX = x2
        if (y2 < minY) minY = y2; if (y2 > maxY) maxY = y2
        if (z2 < minZ) minZ = z2; if (z2 > maxZ) maxZ = z2
      }
    }

    if (vOut === 0) continue
    const finalPositions = vOut === positions.length ? positions : positions.subarray(0, vOut)
    const finalNormals = vOut === normals.length ? normals : normals.subarray(0, vOut)
    const finalUvs = uvOut === uvs.length ? uvs : uvs.subarray(0, uvOut)
    const ktx2Buffer = getImageBuffer(imgIdx)
    const partTris = vOut / 9
    totalTris += partTris
    estBytes += finalPositions.byteLength + finalNormals.byteLength + finalUvs.byteLength + (ktx2Buffer ? ktx2Buffer.byteLength * 3 : 65536)
    parts.push({
      imgIdx,
      positions: finalPositions,
      normals: finalNormals,
      uvs: finalUvs,
      ktx2Buffer,
      triCount: partTris
    })
  }

  if (parts.length === 0) return null
  const primary = parts[0]
  return {
    center: { x: cx, y: cy, z: cz },
    positions: primary.positions,
    normals: primary.normals,
    uvs: primary.uvs,
    ktx2Buffer: primary.ktx2Buffer,
    parts,
    triCount: totalTris,
    bounds: { minX, minY, minZ, maxX, maxY, maxZ },
    estBytes
  }
}

function hydrateNodeMeta(node, parentTransform, parentJsonRel, depth) {
  if (node._hk3dMeta) return node._hk3dMeta
  const worldTransform = Array.isArray(node.transform) && node.transform.length === 16
    ? mat4Mul(parentTransform, new Float64Array(node.transform))
    : parentTransform

  let ecefCenter = null
  let radiusM = 500
  let gameCenter = null
  const box = node.boundingVolume?.box
  if (Array.isArray(box) && box.length === 12) {
    ecefCenter = transformPoint4(worldTransform, box[0], box[1], box[2])
    const r0 = Math.hypot(box[3], box[4], box[5])
    const r1 = Math.hypot(box[6], box[7], box[8])
    const r2 = Math.hypot(box[9], box[10], box[11])
    radiusM = Math.max(10, Math.hypot(r0, r1, r2))
    gameCenter = ecefToGame(ecefCenter[0], ecefCenter[1], ecefCenter[2])
  }

  const rawUri = node.content?.uri || ''
  const resolvedUri = rawUri ? resolveTilesetRelUri(parentJsonRel, rawUri) : ''
  const isExternalJson = resolvedUri.endsWith('.json')
  const isBinTile = resolvedUri.endsWith('.bin')

  const meta = {
    worldTransform,
    parentJsonRel,
    depth,
    ecefCenter,
    radiusM,
    gameCenter,
    resolvedUri,
    isExternalJson,
    isBinTile,
    geometricError: Number.isFinite(node.geometricError) ? node.geometricError : 0,
    jsonLoaded: false,
    jsonLoading: false
  }
  node._hk3dMeta = meta
  return meta
}

export function createHk3dTilesStreamer(scene, THREE, {
  baseUrl = '/api/hk3d/',
  rootTilesets = ['11/tileset.json'],
  ktx2Manager = null,
  fetchImpl = globalThis.fetch,
  budgetBytes = HK3D_BUDGET_BYTES.desktop,
  sseThreshold = 13,
  maxDepth = 28,
  maxVisibleTiles = 180,
  maxConcurrentFetches = 10,
  fullPhotoMode = false,
  upgradeGeometry = null
} = {}) {
  const root = new THREE.Group()
  root.name = 'HK3DPhotoTiles'
  root.visible = false
  scene.add(root)

  const relightState = createHk3dRelightState(THREE)

  // 1-triangle prewarm mesh with identical (position, normal, uv) + DataTexture(SRGB)
  // so WebGPU compiles the single TSL relight pipeline once inside prepareFlightAsync()
  // into both mainHDR and oceanRt (programsDelta === 0, zero mid-flight stalls).
  const prewarmTex = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1)
  prewarmTex.colorSpace = THREE.SRGBColorSpace
  prewarmTex.flipY = false
  prewarmTex.needsUpdate = true
  const prewarmMat = createHk3dRelightMaterial(THREE, prewarmTex, relightState)
  const prewarmGeo = new THREE.BufferGeometry()
  prewarmGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
  prewarmGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
  prewarmGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2))
  if (typeof upgradeGeometry === 'function') upgradeGeometry(prewarmGeo)
  const prewarmMesh = new THREE.Mesh(prewarmGeo, prewarmMat)
  prewarmMesh.name = 'HK3DPrewarmTri'
  prewarmMesh.position.set(0, -600, 0)
  prewarmMesh.scale.setScalar(0.0001)
  prewarmMesh.frustumCulled = false
  prewarmMesh.matrixAutoUpdate = false
  prewarmMesh.updateMatrix()
  root.add(prewarmMesh)

  const roots = [] // parsed root tileset nodes
  const resident = new Map() // uri -> { uri, mesh, geometry, material, texture, bytes, lastUsed, mounted, triCount, center }
  const inflight = new Set()
  const failed = new Set()
  const pendingMounts = []

  let maxBytes = budgetBytes
  let residentBytes = 0
  let tickSeq = 0
  let initialized = false
  let initPromise = null
  let disposed = false
  let photoMode = Boolean(fullPhotoMode)
  let lastCamX = Infinity
  let lastCamY = Infinity
  let lastCamZ = Infinity
  let activeFetchCount = 0
  let activeDecodeCount = 0
  const decodeQueue = []
  function runKtx2Decode(ktx2Buffer, name) {
    return new Promise(resolve => {
      const start = async () => {
        activeDecodeCount++
        try {
          const t = await ktx2Manager.parseKtx2Buffer(ktx2Buffer, {
            flipY: false,
            colorSpace: THREE.SRGBColorSpace,
            anisotropy: 4,
            transcodeTimeoutMs: 15000,
            noBreakerOnTimeout: true,
            name
          })
          resolve(t || null)
        } catch {
          resolve(null)
        } finally {
          activeDecodeCount = Math.max(0, activeDecodeCount - 1)
          if (decodeQueue.length > 0 && activeDecodeCount < 2) {
            const next = decodeQueue.shift()
            next()
          }
        }
      }
      if (activeDecodeCount < 2) start()
      else decodeQueue.push(start)
    })
  }
  let visibleCount = 0
  let totalLoadedTiles = 0
  let evictedCount = 0
  let forceTraverse = true

  const normBase = baseUrl.replace(/\/+$/, '/')

  function disposeEntry(entry) {
    if (!entry) return
    try { entry.mesh?.removeFromParent?.() } catch {}
    if (Array.isArray(entry.geometries)) {
      for (const g of entry.geometries) try { g?.dispose?.() } catch {}
    }
    if (Array.isArray(entry.materials)) {
      for (const m of entry.materials) try { disposeHk3dRelightMaterial(m, relightState) } catch {}
    }
    if (Array.isArray(entry.textures)) {
      for (const t of entry.textures) try { t?.dispose?.() } catch {}
    }
    entry.mesh = null
    entry.geometries = null
    entry.materials = null
    entry.textures = null
  }

  function evictIfNeeded() {
    while (residentBytes > maxBytes && resident.size > 0) {
      let oldestUri = null
      let oldestTick = Infinity
      for (const [uri, entry] of resident) {
        if (entry.mesh?.visible) continue // prefer evicting currently hidden tiles first
        if (entry.lastUsed < oldestTick) {
          oldestTick = entry.lastUsed
          oldestUri = uri
        }
      }
      if (!oldestUri) {
        for (const [uri, entry] of resident) {
          if (entry.lastUsed < oldestTick) {
            oldestTick = entry.lastUsed
            oldestUri = uri
          }
        }
      }
      if (!oldestUri) break
      const entry = resident.get(oldestUri)
      resident.delete(oldestUri)
      residentBytes = Math.max(0, residentBytes - entry.bytes)
      disposeEntry(entry)
      evictedCount++
    }
  }

  async function ensureInit() {
    if (initialized || initPromise || disposed) return initPromise
    if (typeof fetchImpl !== 'function') return null
    initPromise = (async () => {
      for (let i = 0; i < rootTilesets.length; i++) {
        const rel = rootTilesets[i]
        try {
          const res = await fetchImpl(normBase + rel)
          if (!res?.ok) continue
          const json = await res.json()
          if (json?.root) {
            hydrateNodeMeta(json.root, mat4Identity(), rel, 0)
            roots.push(json.root)
          }
        } catch {
          // Non-fatal offline/transient tileset miss
        }
      }
      initialized = roots.length > 0
      forceTraverse = true
      if (!initialized) initPromise = null
      return initialized
    })()
    return initPromise
  }

  function loadExternalTileset(node, meta) {
    if (disposed || meta.jsonLoaded || meta.jsonLoading || failed.has(meta.resolvedUri)) return
    if (activeFetchCount >= maxConcurrentFetches || typeof fetchImpl !== 'function') return
    meta.jsonLoading = true
    activeFetchCount++
    fetchImpl(normBase + meta.resolvedUri)
      .then(res => (res?.ok ? res.json() : null))
      .then(json => {
        if (disposed) return
        if (json?.root) {
          meta.jsonLoaded = true
          if (!Array.isArray(node.children)) node.children = []
          hydrateNodeMeta(json.root, meta.worldTransform, meta.resolvedUri, meta.depth + 1)
          node.children.push(json.root)
          forceTraverse = true
        } else {
          failed.add(meta.resolvedUri)
        }
      })
      .catch(() => {
        failed.add(meta.resolvedUri)
      })
      .finally(() => {
        meta.jsonLoading = false
        activeFetchCount = Math.max(0, activeFetchCount - 1)
        forceTraverse = true
      })
  }

  function fetchBinTile(meta) {
    const uri = meta.resolvedUri
    if (disposed || !uri || resident.has(uri) || inflight.has(uri) || failed.has(uri)) return
    if (activeFetchCount >= maxConcurrentFetches || typeof fetchImpl !== 'function') return
    inflight.add(uri)
    activeFetchCount++
    fetchImpl(normBase + uri)
      .then(res => (res?.ok ? res.arrayBuffer() : null))
      .then(async buf => {
        if (disposed || !buf) {
          if (!buf) failed.add(uri)
          return
        }
        const parsed = parseHk3dBinaryTile(buf, meta.worldTransform)
        if (!parsed) {
          failed.add(uri)
          return
        }
        const tileGroup = new THREE.Group()
        tileGroup.name = `HK3D:${uri}`
        tileGroup.position.set(parsed.center.x, parsed.center.y, parsed.center.z)
        tileGroup.matrixAutoUpdate = false
        tileGroup.updateMatrix()
        tileGroup.visible = false

        // Bounded 2-slot KTX2 decode semaphore prevents Basis worker queue timeout & grey fallbacks
        const decodedTex = await Promise.all(parsed.parts.map(async part => {
          if (part.ktx2Buffer && ktx2Manager?.isSupported && typeof ktx2Manager.parseKtx2Buffer === 'function') {
            const t = await runKtx2Decode(part.ktx2Buffer, `hk3d:${uri}#${part.imgIdx}`)
            if (t) return t
          }
          const fallback = new THREE.DataTexture(new Uint8Array([196, 198, 202, 255]), 1, 1)
          fallback.colorSpace = THREE.SRGBColorSpace
          fallback.flipY = false
          fallback.needsUpdate = true
          return fallback
        }))
        if (disposed) {
          for (const t of decodedTex) t?.dispose?.()
          return
        }

        const geometries = []
        const materials = []
        const textures = []

        for (let p = 0; p < parsed.parts.length; p++) {
          const part = parsed.parts[p]
          const tex = decodedTex[p]
          const geometry = new THREE.BufferGeometry()
          geometry.setAttribute('position', new THREE.BufferAttribute(part.positions, 3))
          geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals, 3))
          geometry.setAttribute('uv', new THREE.BufferAttribute(part.uvs, 2))
          geometry.computeBoundingSphere()
          if (typeof upgradeGeometry === 'function') upgradeGeometry(geometry)

          const material = createHk3dRelightMaterial(THREE, tex, relightState)
          const subMesh = new THREE.Mesh(geometry, material)
          subMesh.name = `HK3DPart:${part.imgIdx}`
          subMesh.matrixAutoUpdate = false
          subMesh.updateMatrix()
          tileGroup.add(subMesh)

          geometries.push(geometry)
          materials.push(material)
          textures.push(tex)
        }

        const entry = {
          uri,
          mesh: tileGroup,
          geometries,
          materials,
          textures,
          bytes: parsed.estBytes,
          triCount: parsed.triCount,
          center: parsed.center,
          lastUsed: tickSeq,
          mounted: false
        }
        resident.set(uri, entry)
        residentBytes += entry.bytes
        totalLoadedTiles++
        pendingMounts.push(entry)
        evictIfNeeded()
        forceTraverse = true
      })
      .catch(() => {
        failed.add(uri)
      })
      .finally(() => {
        inflight.delete(uri)
        activeFetchCount = Math.max(0, activeFetchCount - 1)
        forceTraverse = true
      })
  }

  function traverseAndSelect(camX, camY, camZ, screenHeight = 900, fovDeg = 54) {
    const camEcef = gameToEcef(camX, camY, camZ)
    const tanHalf = Math.tan((fovDeg * DEG2RAD) * 0.5)
    const sseScale = screenHeight / Math.max(0.1, 2 * tanHalf)

    const desiredVisible = new Set()
    const fetchCandidates = [] // { priority, kind, node, meta }

    const visit = (node, parentTransform, parentJsonRel, depth, fallbackVisibleUri) => {
      const meta = hydrateNodeMeta(node, parentTransform, parentJsonRel, depth)
      if (!meta.ecefCenter) return false

      const dx = meta.ecefCenter[0] - camEcef[0]
      const dy = meta.ecefCenter[1] - camEcef[1]
      const dz = meta.ecefCenter[2] - camEcef[2]
      const centerDistM = Math.hypot(dx, dy, dz)
      const surfaceDistM = Math.max(1, centerDistM - meta.radiusM)

      // Frustum/range cull: fine tiles within 2.4km, coarse skyline tiles out to 5.8km
      const maxRangeM = meta.geometricError < 25 ? 2400 : 5800
      if (surfaceDistM > maxRangeM) return false

      // Core destructible CBD exclusion box (when fullPhotoMode is OFF)
      if (!photoMode && meta.gameCenter && meta.radiusM < 260 && isInsideCoreDestructible(meta.gameCenter.x, meta.gameCenter.z)) {
        return false
      }

      const sse = (meta.geometricError * sseScale) / surfaceDistM
      // Strictly gate external sub-tileset JSON opens by SSE (or top-level regional index ge>=40)
      // so live CDN traversal never wastes requests opening hundreds of distant L15/L17 JSONs.
      const wantRefine = depth < maxDepth && (sse > sseThreshold || (meta.isExternalJson && meta.geometricError >= 40 && surfaceDistM < maxRangeM))

      // Track whether this node itself has a mounted resident mesh
      const selfEntry = meta.isBinTile ? resident.get(meta.resolvedUri) : null
      const selfReady = Boolean(selfEntry?.mounted)
      if (selfEntry) selfEntry.lastUsed = tickSeq

      if (wantRefine) {
        if (meta.isExternalJson && !meta.jsonLoaded) {
          if (!failed.has(meta.resolvedUri)) {
            fetchCandidates.push({ priority: surfaceDistM, kind: 'json', node, meta })
          }
          if (selfReady) {
            desiredVisible.add(meta.resolvedUri)
            return true
          }
          return false
        }
        const kids = node.children
        if (Array.isArray(kids) && kids.length > 0) {
          let anyKidReady = false
          for (let i = 0; i < kids.length; i++) {
            const kMeta = hydrateNodeMeta(kids[i], meta.worldTransform, meta.parentJsonRel, depth + 1)
            if (!kMeta.ecefCenter) continue
            const kRange = kMeta.geometricError < 25 ? 2400 : 5800
            const kDist = Math.max(1, Math.hypot(
              kMeta.ecefCenter[0] - camEcef[0],
              kMeta.ecefCenter[1] - camEcef[1],
              kMeta.ecefCenter[2] - camEcef[2]
            ) - kMeta.radiusM)
            if (kDist > kRange) continue
            if (!photoMode && kMeta.gameCenter && kMeta.radiusM < 260 && isInsideCoreDestructible(kMeta.gameCenter.x, kMeta.gameCenter.z)) {
              continue
            }
            const ok = visit(kids[i], meta.worldTransform, meta.parentJsonRel, depth + 1, selfReady ? meta.resolvedUri : fallbackVisibleUri)
            if (ok) anyKidReady = true
          }
          // Strictly REPLACE parent as soon as any finer child is mounted (eliminates parent<->child z-fighting!)
          if (anyKidReady) return true
          if (selfReady) {
            desiredVisible.add(meta.resolvedUri)
            return true
          }
          // Also fetch coarse parent bin tile if close & nothing finer is ready yet (instant <1s silhouette fill)
          if (meta.isBinTile && !resident.has(meta.resolvedUri) && !inflight.has(meta.resolvedUri) && !failed.has(meta.resolvedUri) && surfaceDistM < 1200) {
            fetchCandidates.push({ priority: surfaceDistM * 0.7, kind: 'bin', node, meta })
          }
          return false
        }
      }

      // Leaf or SSE-satisfied tile
      if (meta.isBinTile) {
        if (selfReady) {
          desiredVisible.add(meta.resolvedUri)
          return true
        }
        if (!resident.has(meta.resolvedUri) && !inflight.has(meta.resolvedUri)) {
          fetchCandidates.push({ priority: surfaceDistM < 900 ? surfaceDistM * 0.5 : surfaceDistM, kind: 'bin', node, meta })
        }
        return false
      }
      if (meta.isExternalJson && !meta.jsonLoaded && sse > sseThreshold * 0.6) {
        fetchCandidates.push({ priority: surfaceDistM, kind: 'json', node, meta })
      }
      return false
    }

    for (let i = 0; i < roots.length; i++) {
      visit(roots[i], mat4Identity(), rootTilesets[i], 0, null)
    }

    // Apply visibility atomically (capped at maxVisibleTiles)
    let shown = 0
    for (const [uri, entry] of resident) {
      if (!entry.mounted || !entry.mesh) continue
      const show = desiredVisible.has(uri) && shown < maxVisibleTiles
      entry.mesh.visible = show
      if (show) {
        entry.lastUsed = tickSeq
        shown++
      }
    }
    visibleCount = shown

    // Dispatch closest missing tiles first
    fetchCandidates.sort((a, b) => a.priority - b.priority)
    for (let i = 0; i < fetchCandidates.length && activeFetchCount < maxConcurrentFetches; i++) {
      const c = fetchCandidates[i]
      if (c.kind === 'json') loadExternalTileset(c.node, c.meta)
      else fetchBinTile(c.meta)
    }
  }

  function update(camX, camY, camZ, weather, clockSec = 0, {
    screenHeight = 900,
    fovDeg = 54,
    fogColor = null
  } = {}) {
    if (disposed) return
    relightState.update(weather, clockSec, fogColor)
    if (!initialized) {
      ensureInit()
      return
    }
    root.visible = true
    tickSeq++

    // Pace scene-graph mounts: up to 3/frame during initial area fill, 1/frame in steady flight
    const mountCap = visibleCount < 24 ? 3 : 1
    for (let m = 0; m < mountCap && pendingMounts.length > 0; m++) {
      const next = pendingMounts.shift()
      if (next && next.mesh && resident.has(next.uri)) {
        root.add(next.mesh)
        next.mounted = true
        forceTraverse = true
      }
    }

    // 20u camera movement hysteresis (or freshly loaded tiles/mode toggle)
    const moved = Math.hypot(camX - lastCamX, camY - lastCamY, camZ - lastCamZ)
    if (forceTraverse || moved >= 20) {
      lastCamX = camX
      lastCamY = camY
      lastCamZ = camZ
      forceTraverse = false
      traverseAndSelect(camX, camY, camZ, screenHeight, fovDeg)
    }
  }

  function setFullPhotoMode(enabled) {
    const next = Boolean(enabled)
    if (next === photoMode) return photoMode
    photoMode = next
    forceTraverse = true
    return photoMode
  }

  function setBudgetBytes(next) {
    maxBytes = Math.max(16 * 1024 * 1024, next | 0)
    evictIfNeeded()
  }

  function hide() {
    root.visible = false
  }

  function getStats() {
    return {
      initialized,
      fullPhotoMode: photoMode,
      residentCount: resident.size,
      visibleCount,
      pendingMounts: pendingMounts.length,
      inflightCount: inflight.size,
      totalLoadedTiles,
      evictedCount,
      residentBytes,
      maxBytes,
      night: relightState.night,
      golden: relightState.golden,
      wetness: relightState.wetness
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    pendingMounts.length = 0
    for (const entry of resident.values()) disposeEntry(entry)
    resident.clear()
    inflight.clear()
    failed.clear()
    residentBytes = 0
    prewarmMesh.removeFromParent()
    prewarmGeo.dispose()
    disposeHk3dRelightMaterial(prewarmMat, relightState)
    prewarmTex.dispose()
    root.removeFromParent()
  }

  return {
    root,
    relightState,
    prewarmRoots: () => [root],
    ensureInit,
    update,
    hide,
    setFullPhotoMode,
    get fullPhotoMode() { return photoMode },
    setBudgetBytes,
    getStats,
    dispose
  }
}

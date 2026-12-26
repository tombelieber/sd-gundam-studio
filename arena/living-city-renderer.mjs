// Real Rendered Hong Kong Living City Renderer (<= 7 InstancedMesh draw calls).
// Drives sculpted HK Red Taxis, KMB Double-Decker Buses, Green-Top Minibuses,
// Ding-Ding Trams, 8-Car MTR Trains (traffic-ai-v2.mjs), Cantonese Bilingual Neon
// Signboards, and Rain-Reactive Plaza Umbrellas (hk-street-props.mjs).
// Zero per-frame heap allocation; strictly pre-compiled in prepareFlightAsync()
// so Kowloon 5v5 Clash overhead is 0 and programsDelta === 0.

import { createTrafficBubble, MTR_LINES } from './traffic-ai-v2.mjs'
import {
  createReactiveCrowd,
  EXTENDED_NEON_DISTRICTS,
  UMBRELLA_PALETTE
} from './hk-street-props.mjs'

const NEON_SIGNS = [
  { zh: '啟德體育園', en: 'KAI TAK PARK', bg: '#160b2a', fg: '#ff3fa4', border: '#38f8ff' },
  { zh: '香港茶餐廳', en: 'CAFE & BAKERY', bg: '#1d0d08', fg: '#ffae2b', border: '#ff4848' },
  { zh: '押  大押', en: 'PAWN SHOP', bg: '#200612', fg: '#ff2b78', border: '#ffd54a' },
  { zh: '海鮮酒家', en: 'SEAFOOD HALL', bg: '#071c28', fg: '#2ef5ff', border: '#ff529a' },
  { zh: '九龍城夜市', en: 'KOWLOON NIGHT', bg: '#1b0924', fg: '#ff6bff', border: '#46f7ff' },
  { zh: '中西藥房', en: 'DISPENSARY', bg: '#052116', fg: '#39ff9c', border: '#ffee58' }
]

/**
 * Merges an array of { sx, sy, sz, ox, oy, oz, rgb:[r,g,b] } sculpted box parts
 * into one non-indexed vertex-colored BufferGeometry with crisp normals.
 */
function buildSculptedPartsGeometry(parts, THREE) {
  const triVertsPerBox = 36
  const totalVerts = parts.length * triVertsPerBox
  const pos = new Float32Array(totalVerts * 3)
  const nrm = new Float32Array(totalVerts * 3)
  const col = new Float32Array(totalVerts * 3)
  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const nonIdx = unitBox.index ? unitBox.toNonIndexed() : unitBox
  const bPos = nonIdx.attributes.position.array
  const bNrm = nonIdx.attributes.normal.array

  let out = 0
  for (let p = 0; p < parts.length; p++) {
    const part = parts[p]
    const sx = part.sx, sy = part.sy, sz = part.sz
    const ox = part.ox || 0, oy = part.oy || 0, oz = part.oz || 0
    const r = part.rgb[0], g = part.rgb[1], b = part.rgb[2]
    for (let v = 0; v < triVertsPerBox; v++) {
      const i = v * 3
      pos[out] = bPos[i] * sx + ox
      pos[out + 1] = bPos[i + 1] * sy + oy
      pos[out + 2] = bPos[i + 2] * sz + oz
      nrm[out] = bNrm[i]
      nrm[out + 1] = bNrm[i + 1]
      nrm[out + 2] = bNrm[i + 2]
      col[out] = r
      col[out + 1] = g
      col[out + 2] = b
      out += 3
    }
  }
  unitBox.dispose()
  if (nonIdx !== unitBox) nonIdx.dispose()

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.computeBoundingSphere()
  return geo
}

function createNeonAtlasTexture(THREE) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 512
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#090712'
      ctx.fillRect(0, 0, 512, 512)
      const rowH = Math.floor(512 / NEON_SIGNS.length)
      for (let i = 0; i < NEON_SIGNS.length; i++) {
        const s = NEON_SIGNS[i]
        const y = i * rowH
        ctx.fillStyle = s.bg
        ctx.fillRect(8, y + 6, 496, rowH - 12)
        ctx.strokeStyle = s.border
        ctx.lineWidth = 4
        ctx.strokeRect(12, y + 10, 488, rowH - 20)
        ctx.fillStyle = s.fg
        ctx.font = '900 34px "PingFang HK", "Noto Sans TC", sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(s.zh, 256, y + rowH * 0.42)
        ctx.fillStyle = '#e8f9ff'
        ctx.font = '700 14px system-ui, sans-serif'
        ctx.fillText(s.en, 256, y + rowH * 0.76)
      }
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.needsUpdate = true
      return tex
    }
  }
  const fallback = new THREE.DataTexture(new Uint8Array([255, 64, 170, 255]), 1, 1)
  fallback.colorSpace = THREE.SRGBColorSpace
  fallback.needsUpdate = true
  return fallback
}

function buildUmbrellaGeometry(THREE) {
  const canopy = new THREE.ConeGeometry(0.46, 0.24, 7)
  const nonIdx = canopy.index ? canopy.toNonIndexed() : canopy
  const p = nonIdx.attributes.position.array
  const n = nonIdx.attributes.normal.array
  const pos = new Float32Array(p.length)
  const nrm = new Float32Array(n.length)
  for (let i = 0; i < p.length; i += 3) {
    pos[i] = p[i]
    pos[i + 1] = p[i + 1] + 0.56
    pos[i + 2] = p[i + 2]
    nrm[i] = n[i]
    nrm[i + 1] = n[i + 1]
    nrm[i + 2] = n[i + 2]
  }
  canopy.dispose()
  if (nonIdx !== canopy) nonIdx.dispose()
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3))
  geo.computeBoundingSphere()
  return geo
}

export function createLivingCityRenderer(scene, THREE, {
  maxVehicles = 96,
  maxPedestrians = 96,
  upgradeGeometry = null
} = {}) {
  const root = new THREE.Group()
  root.name = 'HKLivingCity'
  root.visible = false
  scene.add(root)

  // Sculpted Hong Kong vehicle geometries (multi-part silhouettes, not plain cubes)
  const taxiGeo = buildSculptedPartsGeometry([
    { sx: 1.04, sy: 0.22, sz: 0.44, ox: 0, oy: 0.14, oz: 0, rgb: [0.80, 0.08, 0.10] }, // Iconic HK crimson chassis
    { sx: 0.56, sy: 0.18, sz: 0.40, ox: -0.04, oy: 0.34, oz: 0, rgb: [0.88, 0.90, 0.94] }, // Silver cabin roof
    { sx: 0.14, sy: 0.09, sz: 0.20, ox: 0.02, oy: 0.46, oz: 0, rgb: [1.0, 0.96, 0.72] }, // Glowing TAXI dome
    { sx: 0.06, sy: 0.08, sz: 0.36, ox: 0.52, oy: 0.16, oz: 0, rgb: [1.0, 0.95, 0.80] }, // Headlights
    { sx: 0.06, sy: 0.08, sz: 0.36, ox: -0.52, oy: 0.16, oz: 0, rgb: [1.0, 0.16, 0.16] } // Taillights
  ], THREE)

  const busGeo = buildSculptedPartsGeometry([
    { sx: 2.50, sy: 0.44, sz: 0.58, ox: 0, oy: 0.26, oz: 0, rgb: [0.84, 0.11, 0.11] }, // Lower deck KMB crimson
    { sx: 2.46, sy: 0.44, sz: 0.56, ox: 0, oy: 0.70, oz: 0, rgb: [0.92, 0.76, 0.34] }, // Upper deck champagne gold
    { sx: 2.30, sy: 0.22, sz: 0.59, ox: 0, oy: 0.72, oz: 0, rgb: [0.16, 0.24, 0.36] }, // Upper panoramic glazing
    { sx: 0.08, sy: 0.14, sz: 0.46, ox: 1.26, oy: 0.20, oz: 0, rgb: [1.0, 0.94, 0.74] } // Front LED & lamps
  ], THREE)

  const minibusGeo = buildSculptedPartsGeometry([
    { sx: 1.48, sy: 0.34, sz: 0.46, ox: 0, oy: 0.20, oz: 0, rgb: [0.95, 0.93, 0.84] }, // Cream lower body
    { sx: 1.44, sy: 0.14, sz: 0.45, ox: 0, oy: 0.44, oz: 0, rgb: [0.06, 0.62, 0.26] }, // Signature green roof
    { sx: 0.06, sy: 0.10, sz: 0.32, ox: 0.75, oy: 0.36, oz: 0, rgb: [1.0, 0.86, 0.24] } // Route number board
  ], THREE)

  const tramGeo = buildSculptedPartsGeometry([
    { sx: 2.02, sy: 0.46, sz: 0.46, ox: 0, oy: 0.26, oz: 0, rgb: [0.06, 0.44, 0.38] }, // Heritage emerald lower deck
    { sx: 2.00, sy: 0.48, sz: 0.45, ox: 0, oy: 0.73, oz: 0, rgb: [0.08, 0.54, 0.46] }, // Upper deck
    { sx: 1.84, sy: 0.18, sz: 0.47, ox: 0, oy: 0.76, oz: 0, rgb: [0.96, 0.86, 0.52] }, // Warm glowing tram windows
    { sx: 0.52, sy: 0.16, sz: 0.28, ox: 0, oy: 1.05, oz: 0, rgb: [0.76, 0.80, 0.84] } // Pantograph frame
  ], THREE)

  const mtrGeo = buildSculptedPartsGeometry([
    { sx: 3.16, sy: 0.68, sz: 0.64, ox: 0, oy: 0.34, oz: 0, rgb: [0.78, 0.83, 0.89] }, // Stainless MTR car body
    { sx: 3.18, sy: 0.11, sz: 0.66, ox: 0, oy: 0.62, oz: 0, rgb: [0.78, 0.09, 0.16] }, // Signature MTR crimson roof stripe
    { sx: 2.94, sy: 0.22, sz: 0.66, ox: 0, oy: 0.39, oz: 0, rgb: [0.46, 0.86, 1.0] } // Illuminated passenger windows
  ], THREE)

  const neonGeo = new THREE.PlaneGeometry(4.8, 2.2)
  const umbrellaGeo = buildUmbrellaGeometry(THREE)

  if (typeof upgradeGeometry === 'function') {
    for (const g of [taxiGeo, busGeo, minibusGeo, tramGeo, mtrGeo, neonGeo, umbrellaGeo]) {
      upgradeGeometry(g)
    }
  }

  const vehicleMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.38
  })
  const mtrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.24,
    metalness: 0.58,
    emissive: new THREE.Color(0x226688),
    emissiveIntensity: 0.22
  })
  const neonTex = createNeonAtlasTexture(THREE)
  const neonMat = new THREE.MeshBasicMaterial({
    map: neonTex,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.82
  })
  const umbrellaMat = new THREE.MeshStandardMaterial({
    roughness: 0.45,
    metalness: 0.08,
    side: THREE.DoubleSide
  })

  const maxTaxi = Math.max(16, Math.ceil(maxVehicles * 0.45))
  const maxBus = Math.max(16, Math.ceil(maxVehicles * 0.35))
  const maxMinibus = Math.max(16, Math.ceil(maxVehicles * 0.25))
  const maxTram = Math.max(12, Math.ceil(maxVehicles * 0.20))
  const mtrCap = MTR_LINES.length * 8
  const neonCap = EXTENDED_NEON_DISTRICTS.length * 6
  const crowdCap = Math.max(16, maxPedestrians)

  const mat4 = new THREE.Matrix4()
  const posV = new THREE.Vector3(0, -600, 0)
  const quat = new THREE.Quaternion()
  const scaleV = new THREE.Vector3(0.0001, 0.0001, 0.0001)
  const upAxis = new THREE.Vector3(0, 1, 0)
  const tmpCol = new THREE.Color()

  const makePool = (geo, mat, cap, name) => {
    const im = new THREE.InstancedMesh(geo, mat, cap)
    im.name = name
    im.frustumCulled = false
    mat4.compose(posV, quat, scaleV)
    im.setMatrixAt(0, mat4)
    im.count = 1
    im.instanceMatrix.needsUpdate = true
    root.add(im)
    return im
  }

  const taxiMesh = makePool(taxiGeo, vehicleMat, maxTaxi, 'HKRedTaxis')
  const busMesh = makePool(busGeo, vehicleMat, maxBus, 'KMBDoubleDeckers')
  const minibusMesh = makePool(minibusGeo, vehicleMat, maxMinibus, 'HKGreenMinibuses')
  const tramMesh = makePool(tramGeo, vehicleMat, maxTram, 'HKDingDingTrams')
  const mtrMesh = makePool(mtrGeo, mtrMat, mtrCap, 'MTR8CarElevated')
  const neonMesh = makePool(neonGeo, neonMat, neonCap, 'HKCantoneseNeons')
  const umbrellaMesh = makePool(umbrellaGeo, umbrellaMat, crowdCap, 'HKRainUmbrellas')

  // Pre-seed Cantonese neon signboard placements strictly along commercial retail facades
  // (keeping Kai Tak Stadium's open harbourfront lawn completely unobstructed!)
  let neonCount = 0
  scaleV.set(1, 1, 1)
  for (let d = 0; d < EXTENDED_NEON_DISTRICTS.length; d++) {
    const dist = EXTENDED_NEON_DISTRICTS[d]
    // Shift Kai Tak retail signs north onto the Kai Tak Mall / AIRSIDE shopping boulevard
    const baseX = dist.id === 'kai-tak-retail' ? 605 : dist.x
    const baseZ = dist.id === 'kai-tak-retail' ? -768 : dist.z
    for (let k = 0; k < 6 && neonCount < neonCap; k++) {
      const ang = (k / 6) * Math.PI * 2 + d * 0.55
      const rad = 16 + (k % 3) * 14
      const sx = baseX + Math.cos(ang) * rad
      const sz = baseZ + Math.sin(ang) * rad
      const sy = 3.2 + (k % 3) * 1.6
      posV.set(sx, sy, sz)
      quat.setFromAxisAngle(upAxis, ang + Math.PI * 0.5)
      scaleV.set(1.0 + (k % 2) * 0.25, 1.0, 1.0)
      mat4.compose(posV, quat, scaleV)
      neonMesh.setMatrixAt(neonCount++, mat4)
    }
  }
  neonMesh.count = neonCount
  neonMesh.instanceMatrix.needsUpdate = true

  // Pre-color rain umbrellas
  for (let i = 0; i < crowdCap; i++) {
    tmpCol.setHex(UMBRELLA_PALETTE[i % UMBRELLA_PALETTE.length])
    umbrellaMesh.setColorAt(i, tmpCol)
  }
  if (umbrellaMesh.instanceColor) umbrellaMesh.instanceColor.needsUpdate = true

  const traffic = createTrafficBubble(maxVehicles)
  const crowd = createReactiveCrowd(crowdCap)
  const trainsOut = MTR_LINES.map(l => ({ id: l.id, x: 0, y: l.y, z: 0, cars: 8 }))

  // Anchor half the reactive crowd around Kai Tak Sports Park plaza (636, -692) and half around TST/Central
  for (let i = 0; i < crowd.count; i++) {
    const atKaiTak = i % 2 === 0
    const cx = atKaiTak ? 625 : 22
    const cz = atKaiTak ? -668 : -92
    const a = (i / crowd.count) * Math.PI * 2
    const r = 10 + (i % 7) * 5.5
    crowd.posX[i] = cx + Math.cos(a) * r
    crowd.posZ[i] = cz + Math.sin(a) * r
  }

  let lastNight = NaN
  let activeVehicles = 0
  let activeUmbrellas = 0
  let disposed = false

  function update(camX, camZ, dt = 1 / 60, weather = null, clockSec = 0) {
    if (disposed) return
    root.visible = true
    const night = Math.max(0, Math.min(1, Number(weather?.night ?? 0)))
    const rain = Math.max(0, Math.min(1, Number(weather?.rain ?? 0)))

    if (Math.abs(night - lastNight) >= 0.01) {
      lastNight = night
      mtrMat.emissiveIntensity = 0.16 + night * 0.95
      neonMat.opacity = 0.42 + night * 0.56
      neonMat.color.setScalar(0.68 + night * 0.65)
    }

    const stepRes = traffic.step(dt, camX, camZ, trainsOut, clockSec)
    activeVehicles = stepRes.activeInBubble

    scaleV.set(1, 1, 1)
    let nTaxi = 0, nBus = 0, nMini = 0, nTram = 0
    const r2 = 280 * 280
    for (let i = 0; i < traffic.count; i++) {
      const vx = traffic.posX[i]
      const vz = traffic.posZ[i]
      const dx = vx - camX
      const dz = vz - camZ
      if (dx * dx + dz * dz > r2) continue
      const yaw = Math.atan2(-traffic.dirZ[i], traffic.dirX[i])
      quat.setFromAxisAngle(upAxis, yaw)
      posV.set(vx, 0.25, vz)
      mat4.compose(posV, quat, scaleV)
      const k = traffic.kind[i]
      if (k === 0 || k === 1) {
        if (nTaxi < maxTaxi) taxiMesh.setMatrixAt(nTaxi++, mat4)
      } else if (k === 2 || k === 3) {
        if (nBus < maxBus) busMesh.setMatrixAt(nBus++, mat4)
      } else if (k === 4) {
        if (nMini < maxMinibus) minibusMesh.setMatrixAt(nMini++, mat4)
      } else {
        if (nTram < maxTram) tramMesh.setMatrixAt(nTram++, mat4)
      }
    }
    const finalizePool = (im, count) => {
      if (count === 0) {
        posV.set(0, -600, 0)
        scaleV.set(0.0001, 0.0001, 0.0001)
        mat4.compose(posV, quat, scaleV)
        im.setMatrixAt(0, mat4)
        im.count = 1
        scaleV.set(1, 1, 1)
      } else {
        im.count = count
      }
      im.instanceMatrix.needsUpdate = true
    }
    finalizePool(taxiMesh, nTaxi)
    finalizePool(busMesh, nBus)
    finalizePool(minibusMesh, nMini)
    finalizePool(tramMesh, nTram)

    // 3x8-car elevated MTR trains
    let slot = 0
    for (let l = 0; l < trainsOut.length; l++) {
      const tr = trainsOut[l]
      if (!tr) continue
      const wp = MTR_LINES[l].waypoints
      const yaw = Math.atan2(-(wp[wp.length - 1][1] - wp[0][1]), wp[wp.length - 1][0] - wp[0][0])
      quat.setFromAxisAngle(upAxis, yaw)
      const dx = Math.cos(yaw) * 3.35
      const dz = -Math.sin(yaw) * 3.35
      for (let c = 0; c < 8 && slot < mtrCap; c++) {
        posV.set(tr.x + (c - 3.5) * dx, tr.y, tr.z + (c - 3.5) * dz)
        mat4.compose(posV, quat, scaleV)
        mtrMesh.setMatrixAt(slot++, mat4)
      }
    }
    mtrMesh.count = Math.max(1, slot)
    mtrMesh.instanceMatrix.needsUpdate = true

    // Rain-reactive Hong Kong plaza umbrellas
    const crowdRes = crowd.step(dt, rain)
    activeUmbrellas = crowdRes.activeUmbrellas
    if (rain > 0.2) {
      let uCount = 0
      quat.identity()
      for (let i = 0; i < crowd.count && uCount < crowdCap; i++) {
        const ux = crowd.posX[i]
        const uz = crowd.posZ[i]
        const d2 = (ux - camX) * (ux - camX) + (uz - camZ) * (uz - camZ)
        if (d2 > 220 * 220) continue
        posV.set(ux, 0.35, uz)
        mat4.compose(posV, quat, scaleV)
        umbrellaMesh.setMatrixAt(uCount++, mat4)
      }
      finalizePool(umbrellaMesh, uCount)
    } else {
      finalizePool(umbrellaMesh, 0)
    }
  }

  function triggerHazard(x, z, radius = 48) {
    traffic.triggerHazard(x, z, radius)
    crowd.triggerPanic(x, z, radius)
  }

  function hide() {
    root.visible = false
  }

  function getStats() {
    return {
      drawCalls: 7,
      activeVehicles,
      activeUmbrellas,
      mtrTrains: MTR_LINES.length,
      neonSignCount: neonCount
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const g of [taxiGeo, busGeo, minibusGeo, tramGeo, mtrGeo, neonGeo, umbrellaGeo]) g.dispose()
    vehicleMat.dispose()
    mtrMat.dispose()
    neonMat.dispose()
    neonTex.dispose()
    umbrellaMat.dispose()
    root.removeFromParent()
  }

  return {
    root,
    prewarmRoots: () => [root],
    update,
    triggerHazard,
    hide,
    getStats,
    dispose
  }
}

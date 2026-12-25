// 250m GTA Dynamic Living City Bubble — HK Traffic AI v2 & Elevated MTR Trains.
// Zero per-frame heap allocation; strictly active inside the camera bubble in
// Open-World / Ultra so Kowloon 5v5 Clash draw calls stay untouched.

export const BUBBLE_RADIUS = 250
export const PANIC_RADIUS = 48

export const VEHICLE_ARCHETYPES = Object.freeze({
  taxiRed: { id: 0, label: 'HK Taxi (Urban Red)', color: 0xb91c1c, length: 0.92, width: 0.36, height: 0.30, maxSpeed: 9.5 },
  taxiGreen: { id: 1, label: 'HK Taxi (NT Green)', color: 0x15803d, length: 0.92, width: 0.36, height: 0.30, maxSpeed: 9.5 },
  kmbBus: { id: 2, label: 'KMB Double-Decker', color: 0xdc2626, length: 2.35, width: 0.50, height: 0.88, maxSpeed: 6.2 },
  citybus: { id: 3, label: 'Citybus Double-Decker', color: 0xeab308, length: 2.35, width: 0.50, height: 0.88, maxSpeed: 6.4 },
  minibus: { id: 4, label: 'HK Minibus', color: 0x16a34a, length: 1.38, width: 0.42, height: 0.48, maxSpeed: 8.6 },
  dingDing: { id: 5, label: 'Hong Kong Tram (Ding-Ding)', color: 0x0f766e, length: 1.95, width: 0.44, height: 0.92, maxSpeed: 4.1 },
  mtrTrain: { id: 6, label: 'MTR 8-Car Elevated Train', color: 0x64748b, length: 26.0, width: 0.62, height: 0.78, maxSpeed: 18.0 }
})

export const MTR_LINES = Object.freeze([
  { id: 'tuen-ma-kaitak', label: 'Tuen Ma Line (Kai Tak)', y: 5.8, waypoints: [[420, -760], [640, -740], [820, -680], [1080, -620]] },
  { id: 'kwun-tong', label: 'Kwun Tong Line', y: 6.4, waypoints: [[780, -720], [1020, -650], [1220, -560]] },
  { id: 'airport-express', label: 'Airport Express', y: 4.6, waypoints: [[-1100, -480], [-650, -320], [-280, -190]] }
])

export function createTrafficBubble(maxVehicles = 96) {
  const count = Math.max(8, Math.min(256, maxVehicles))
  const posX = new Float32Array(count)
  const posZ = new Float32Array(count)
  const dirX = new Float32Array(count)
  const dirZ = new Float32Array(count)
  const speed = new Float32Array(count)
  const baseSpeed = new Float32Array(count)
  const panicTimer = new Float32Array(count)
  const swerveX = new Float32Array(count)
  const swerveZ = new Float32Array(count)
  const brakeFlag = new Uint8Array(count)
  const kind = new Uint8Array(count)

  // Seed deterministic HK road loop traffic around Central, TST, and Kai Tak
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const ring = 90 + (i % 6) * 85
    posX[i] = (i % 3 === 0 ? 640 : 0) + Math.cos(a) * ring
    posZ[i] = (i % 3 === 0 ? -620 : 0) + Math.sin(a) * ring
    dirX[i] = -Math.sin(a)
    dirZ[i] = Math.cos(a)
    kind[i] = i % 6
    const maxS = i % 6 === 2 ? 6.2 : i % 6 === 5 ? 4.1 : 8.5
    baseSpeed[i] = maxS
    speed[i] = maxS
  }

  function triggerHazard(hx, hz, radius = PANIC_RADIUS) {
    const r2 = radius * radius
    let alerted = 0
    for (let i = 0; i < count; i++) {
      const dx = posX[i] - hx
      const dz = posZ[i] - hz
      const d2 = dx * dx + dz * dz
      if (d2 > r2) continue
      const inv = d2 > 1e-4 ? 1 / Math.sqrt(d2) : 1
      panicTimer[i] = 3.2
      brakeFlag[i] = 1
      swerveX[i] = dx * inv
      swerveZ[i] = dz * inv
      alerted++
    }
    return alerted
  }

  const stepResult = { activeInBubble: 0 }

  function step(dt, camX, camZ, trainsOut = null, clockSec = 0) {
    const d = Math.max(0, Math.min(0.1, dt))
    const r2 = BUBBLE_RADIUS * BUBBLE_RADIUS
    let activeInBubble = 0
    for (let i = 0; i < count; i++) {
      const cdx = posX[i] - camX
      const cdz = posZ[i] - camZ
      if (cdx * cdx + cdz * cdz > r2) continue
      activeInBubble++
      if (panicTimer[i] > 0) {
        panicTimer[i] = Math.max(0, panicTimer[i] - d)
        speed[i] = Math.max(0, speed[i] - 18 * d)
        posX[i] += swerveX[i] * 2.4 * d
        posZ[i] += swerveZ[i] * 2.4 * d
        if (panicTimer[i] === 0) brakeFlag[i] = 0
      } else {
        speed[i] = Math.min(baseSpeed[i], speed[i] + 6 * d)
      }
      posX[i] += dirX[i] * speed[i] * d
      posZ[i] += dirZ[i] * speed[i] * d
    }

    if (trainsOut) {
      for (let l = 0; l < MTR_LINES.length; l++) {
        const line = MTR_LINES[l]
        const wp = line.waypoints
        const segs = wp.length - 1
        const tRaw = (clockSec * 0.08 + l * 0.37) % 2
        const t = tRaw <= 1 ? tRaw : 2 - tRaw
        const f = t * segs
        const idx = Math.min(segs - 1, Math.floor(f))
        const u = f - idx
        const x = wp[idx][0] + (wp[idx + 1][0] - wp[idx][0]) * u
        const z = wp[idx][1] + (wp[idx + 1][1] - wp[idx][1]) * u
        let slot = trainsOut[l]
        if (!slot) {
          slot = { id: line.id, x, y: line.y, z, cars: 8 }
          trainsOut[l] = slot
        } else {
          slot.id = line.id
          slot.x = x
          slot.y = line.y
          slot.z = z
          slot.cars = 8
        }
      }
    }
    stepResult.activeInBubble = activeInBubble
    return stepResult
  }

  return {
    count,
    posX,
    posZ,
    dirX,
    dirZ,
    speed,
    panicTimer,
    brakeFlag,
    kind,
    triggerHazard,
    step
  }
}

// 250m HK Street-Level Props, Extended Cantonese Neon Zones, and Reactive Crowds
// (umbrella deployment during rain/typhoon + radial flee away from combat/falling towers).

export const EXTENDED_NEON_DISTRICTS = Object.freeze([
  { id: 'to-kwa-wan', nameZhHk: '土瓜灣', x: 340, z: -480, density: 0.72 },
  { id: 'hung-hom', nameZhHk: '紅磡', x: 245, z: -315, density: 0.68 },
  { id: 'kai-tak-retail', nameZhHk: '啟德零售館大道', x: 615, z: -690, density: 0.85 },
  { id: 'kwun-tong', nameZhHk: '觀塘', x: 1090, z: -600, density: 0.78 },
  { id: 'north-point', nameZhHk: '北角', x: 640, z: 95, density: 0.80 },
  { id: 'aberdeen', nameZhHk: '香港仔', x: -290, z: 955, density: 0.74 }
])

export const HK_STREET_PROP_SPECS = Object.freeze([
  { kind: 'bamboo-scaffold', label: 'Bamboo Scaffolding + Green Net', color: 0x16a34a, height: 14.0 },
  { kind: 'street-sign', label: 'HK Green/White Street Sign', color: 0x065f46, height: 2.2 },
  { kind: 'footbridge', label: 'Elevated Pedestrian Footbridge', color: 0xd1d5db, height: 3.4 },
  { kind: 'dai-pai-dong', label: 'Dai Pai Dong Stall', color: 0xea580c, height: 1.9 },
  { kind: 'banyan-tree', label: 'HK Banyan Tree', color: 0x166534, height: 4.5 }
])

export const UMBRELLA_PALETTE = Object.freeze([0xef4444, 0xf59e0b, 0x3b82f6, 0xec4899, 0x10b981, 0xf8fafc])

export function createReactiveCrowd(maxPedestrians = 120) {
  const count = Math.max(8, Math.min(320, maxPedestrians))
  const posX = new Float32Array(count)
  const posZ = new Float32Array(count)
  const velX = new Float32Array(count)
  const velZ = new Float32Array(count)
  const fleeTimer = new Float32Array(count)
  const umbrellaOpen = new Uint8Array(count)

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const r = 18 + (i % 9) * 14
    posX[i] = Math.cos(a) * r
    posZ[i] = Math.sin(a) * r
    velX[i] = -Math.sin(a) * 0.9
    velZ[i] = Math.cos(a) * 0.9
  }

  function triggerPanic(hx, hz, radius = 36) {
    const r2 = radius * radius
    let fleeing = 0
    for (let i = 0; i < count; i++) {
      const dx = posX[i] - hx
      const dz = posZ[i] - hz
      const d2 = dx * dx + dz * dz
      if (d2 > r2) continue
      const inv = d2 > 1e-4 ? 1 / Math.sqrt(d2) : 1
      velX[i] = dx * inv * 4.2
      velZ[i] = dz * inv * 4.2
      fleeTimer[i] = 4.0
      fleeing++
    }
    return fleeing
  }

  function step(dt, rainFactor = 0) {
    const d = Math.max(0, Math.min(0.1, dt))
    const openUmbrellas = rainFactor > 0.2 ? 1 : 0
    let activeUmbrellas = 0
    let activeFlee = 0
    for (let i = 0; i < count; i++) {
      umbrellaOpen[i] = openUmbrellas
      activeUmbrellas += openUmbrellas
      if (fleeTimer[i] > 0) {
        fleeTimer[i] = Math.max(0, fleeTimer[i] - d)
        activeFlee++
      }
      posX[i] += velX[i] * d
      posZ[i] += velZ[i] * d
    }
    return { activeUmbrellas, activeFlee }
  }

  return { count, posX, posZ, velX, velZ, fleeTimer, umbrellaOpen, triggerPanic, step }
}

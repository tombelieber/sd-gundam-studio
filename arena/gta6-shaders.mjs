// Shared JS metadata & Symphony of Lights / GTA 6 Ultra (q=3) helpers
// aligned with shaders/wgsl/{parallax_interior,volumetric_sky,wet_asphalt_ssr}.wgsl.

export const QUALITY_GTA6_ULTRA = 3

export const WGSL_SHARED_MODULES = Object.freeze([
  'shaders/wgsl/parallax_interior.wgsl',
  'shaders/wgsl/volumetric_sky.wgsl',
  'shaders/wgsl/wet_asphalt_ssr.wgsl'
])

export const GLASS_IOR = 1.52
export const GLASS_F0 = ((1 - GLASS_IOR) / (1 + GLASS_IOR)) ** 2 // ~0.04258

export const SYMPHONY_OF_LIGHTS_TOWERS = Object.freeze([
  { id: 'ifc2', x: -149, y: 84, z: 126, color: [0.32, 0.78, 1.0] },
  { id: 'boc', x: -64, y: 72, z: 224, color: [0.95, 0.36, 0.68] },
  { id: 'icc', x: -248, y: 94, z: -182, color: [0.46, 0.88, 1.0] },
  { id: 'central-plaza', x: 146, y: 76, z: 228, color: [1.0, 0.74, 0.28] },
  { id: 'kai-tak-stadium', x: 635.88, y: 18, z: -691.64, color: [0.68, 0.38, 1.0] }
])

export function evalSymphonyLaserSweep(towerIndex, timeSec, nightFactor = 1) {
  if (nightFactor <= 0.15) return { yaw: 0, pitch: 0.45, intensity: 0 }
  const phase = timeSec * 0.55 + towerIndex * 1.2566
  return {
    yaw: Math.sin(phase) * 0.85 + towerIndex * 0.62,
    pitch: 0.42 + Math.cos(phase * 0.7) * 0.22,
    intensity: Math.max(0, Math.min(1, (nightFactor - 0.15) / 0.65))
  }
}

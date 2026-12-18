import { outlines } from './skyline-data.mjs'
import { isLand } from './shore.mjs'
import { surveyRoofOf } from './survey-registry.mjs'
import { terrainHeight } from './terrain-height.mjs'

// The surveyed base can include a podium. Follow the sampled terrain on
// slopes, retaining at most ten units of raised foundation above the street.
// One height calculation serves both the rendering and the server simulation.
export const sites = []
for (const lot of outlines) {
  const x = lot[0] / 10, z = lot[1] / 10
  if (!isLand(x, z)) continue
  const ground = terrainHeight(x, z)
  const base = Math.max(ground, Math.min(ground + 10, lot[3] / 10 - 3))
  const h = surveyRoofOf(lot) ?? (base + lot[2] / 10)
  sites.push({ x, z, h, ground, lot })
}

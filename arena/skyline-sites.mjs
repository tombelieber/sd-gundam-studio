import { outlines } from './skyline-data.mjs'
import { isLand } from './shore.mjs'
import { surveyDeckOf, surveyRoofOf } from './survey-registry.mjs'
import { terrainHeight } from './terrain-height.mjs'

// The surveyed base can include a podium. Follow the sampled terrain on
// slopes, retaining at most ten units of raised foundation above the street.
export function originalRoof(lot, ground) {
  const base = Math.max(ground, Math.min(ground + 10, lot[3] / 10 - 3))
  return base + lot[2] / 10
}

export const sites = []
for (const lot of outlines) {
  const x = lot[0] / 10, z = lot[1] / 10
  if (!isLand(x, z)) continue
  // Upper towers start at their measured podium deck when present.
  const ground = surveyDeckOf(lot) ?? terrainHeight(x, z)
  const h = surveyRoofOf(lot) ?? originalRoof(lot, ground)
  sites.push({ x, z, h, ground, lot })
}

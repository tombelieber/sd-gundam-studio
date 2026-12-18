const UNIT_METERS = 5
const MAX_HEIGHT_M = 50
const MAX_SPEED_UNITS = 70
const MIN_JET_MPS = 51
const MAX_LAG_UNITS = 14
const MIN_RADIUS_UNITS = 0.75
const MAX_RADIUS_UNITS = 2.5
const NEAR_GROUND_SCALE_M = 4

// Return the thrust footprint in game units and travel time in seconds.
// The path sampler evaluates that delay along the pilot's recent course.
export function buildDownwashSample(out, y, rawSpeed, sea, boost) {
  const heightUnits = y > sea ? y - sea : 0
  const heightMeters = heightUnits * UNIT_METERS

  const clampedSpeed = rawSpeed > MAX_SPEED_UNITS ? MAX_SPEED_UNITS : rawSpeed
  const speedRatio = clampedSpeed / MAX_SPEED_UNITS

  const engineJetMps = boost
    ? 76 + 24 * speedRatio
    : MIN_JET_MPS + 29 * speedRatio
  const groundSoften = 1 - Math.exp(-heightMeters / NEAR_GROUND_SCALE_M)
  const jetSpeedMps =
    MIN_JET_MPS + (engineJetMps - MIN_JET_MPS) * groundSoften

  const delay = heightMeters / jetSpeedMps

  // Within the pressure footprint the jet and hull throw a single wake.
  // Blend into the delayed flow above the height of one foot.
  const near = Math.min(1,Math.max(0,(heightMeters-2)/9))
  const rawLag = clampedSpeed * delay * near * near * (3-2*near)
  const lagDist = MAX_LAG_UNITS * Math.tanh(rawLag / MAX_LAG_UNITS)
  const lagScale = rawSpeed > 0 ? lagDist / rawSpeed : 0

  let strength = 0
  let radius = MAX_RADIUS_UNITS

  if (heightMeters < MAX_HEIGHT_M) {
    const u = heightMeters / MAX_HEIGHT_M
    const u3 = u * u * u
    const baseEnergy = (1 - u) ** 1.9 * (1 - (0.33 * u3) / (u3 + 0.04))
    strength = boost && baseEnergy > 0 ? baseEnergy ** 0.92 : baseEnergy
    radius =
      MIN_RADIUS_UNITS +
      (MAX_RADIUS_UNITS - MIN_RADIUS_UNITS) * (u * (1.3 - 0.3 * u))
  }

  out.strength = strength
  out.radius = radius
  out.delay = lagScale
  return out
}

import {ease, moment} from '../stage/spectrum-score.js'

// Draw only the Studio colour ribbon for a confirmed instant rifle shot.
// Its flash, filament geometry and reflected light already played at the
// real gun socket on press. This path has no emitter and no impact logic.
export function confirmedRibbon(band, start, end, age, index, scale, inside) {
  const t = Math.max(.061, age * 2.03 + .031)
  const s = moment('mint', t, index ? .329 : .27, index ? .31 : 3.72, 1.09 * scale)
  if (!s || s.tail < .002) return
  const u = band.material.uniforms
  const axis = u.axis.value.subVectors(end, start)
  const length = axis.length()
  if (length < .018) return
  axis.multiplyScalar(1 / length)
  const leaving = ease(s.out, .071, .218) * Math.min(6, length)
  u.origin.value.copy(start).addScaledVector(axis, leaving)
  u.span.value.set(length - leaving, .667 * s.size)
  u.aperture.value = inside ? 1.19 : 1
  u.seed.value = s.seed
  u.scale.value = s.size
  u.edge.value.fromArray(s.edge)
  u.tint.value.fromArray(s.tint)
  u.air.value.set(t, s.out, s.rush, s.ball)
  u.phase.value.set(s.base, 0, 0, 0)
  u.light.value.set(1, s.heat, s.out < 0 ? Math.max(.82, s.tail) : s.tail, s.charge)
  band.visible = true
}

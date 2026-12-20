// Procedural structural collapse voices for Phases 0, 1, and 3.
// All patches stay finite, deterministic, zero-click at onset/tail, and within
// the global 5 MB patch-bank budget.

const clamp = (x, lo = 0, hi = 1) => x < lo ? lo : x > hi ? hi : x

export const collapsePatches = {
  // Phase 0: metallic steel stress groan + dry concrete spalling/rebar crack ticks.
  collapseStrain(s) {
    // Narrow resonant steel girder torsional groans bending down under load.
    s.flow(.004, 8.6, 1.38, [
      [0, 352, 0], [.07, 336, .76], [.26, 294, 1], [.54, 248, .74], [.80, 198, 0]
    ], .22)
    s.flow(.014, 11.4, 1.08, [
      [0, 648, 0], [.09, 612, .84], [.32, 526, .98], [.62, 430, .54], [.82, 352, 0]
    ], .26)
    s.flow(.055, 13.2, .74, [
      [0, 1240, 0], [.11, 1140, .88], [.36, 965, .72], [.72, 790, 0]
    ], .20)
    // Subtle structural tension groan underneath the steel creak.
    s.motor(.016, .18, [
      [0, 74, 0], [.14, 69, .82], [.44, 61, .88], [.78, 53, 0]
    ])
    // Dry stone/concrete fracture cracks and brittle rebar snaps.
    s.grit(.024, .68, 22, .92, .80)
    for (const [at, hz, gain] of [[.036, 1520, .38], [.21, 2140, .32], [.42, 1180, .34], [.58, 1780, .26]]) {
      s.wash(at, .044, gain * 2.5, 5600, 1380, .002)
      s.bell(at + .001, .052, gain, hz, hz * .46, .001, 2.2)
    }
    return .84
  },

  // Phase 1: deep low-frequency shear roar + tearing masonry rumble at base yield.
  collapseYield(s) {
    // Foundation shear fracture snap + initial concrete blowout.
    s.wash(.002, .21, 1.38, 3420, 210, .005)
    s.bell(.003, .54, .88, 162, 42, .005, 2.15)
    // Deep cavity pressure roar as bearing piers give way.
    s.flow(.004, 1.18, 2.04, [
      [0, 210, 0], [.044, 146, .94], [.16, 98, 1], [.46, 68, .86], [.84, 49, .52], [1.09, 36, 0]
    ], .28)
    // Heavy asymmetric low-end tearing rumble (translates to small speakers too).
    s.motor(.012, .56, [
      [0, 78, 0], [.06, 71, .92], [.28, 61, 1], [.68, 49, .66], [1.05, 38, 0]
    ])
    // Tearing masonry & buckling cladding mid-band turbulence.
    s.flow(.032, 1.85, 1.34, [
      [0, 720, 0], [.09, 540, .96], [.34, 320, .86], [.70, 195, .56], [1.08, 112, 0]
    ], .34)
    s.wash(.10, .86, 1.44, 1620, 145, .038)
    s.grit(.022, .92, 34, .88, .66)
    return 1.12
  },

  // Phase 3: monumental sub-bass seismic thud + billowing concrete avalanche roar.
  collapseImpact(s) {
    // Chest-hitting sub-bass seismic hammer blow.
    s.bell(.002, .76, 1.08, 118, 28, .006, 1.85)
    s.bell(.012, .68, .70, 76, 31, .009, 1.38)
    // Wide-band shock compression front.
    s.wash(.002, .24, 1.56, 5200, 230, .004)
    s.wash(.052, .44, 1.82, 2680, 155, .012)
    // Sustained seismic ground-wave pressure bed.
    s.flow(.004, .94, 2.30, [
      [0, 142, 0], [.022, 98, 1], [.13, 66, .96], [.42, 48, .78], [.92, 37, .48], [1.44, 26, 0]
    ], .25)
    s.motor(.014, .64, [
      [0, 58, 0], [.04, 53, 1], [.24, 45, .9], [.72, 38, .58], [1.38, 29, 0]
    ])
    // Billowing concrete avalanche & rolling street dust waves.
    s.flow(.065, 1.58, 1.42, [
      [0, 640, 0], [.10, 420, 1], [.36, 265, .84], [.82, 168, .52], [1.43, 84, 0]
    ], .35)
    s.wash(.11, .78, 1.68, 1420, 128, .036)
    s.wash(.34, .86, 1.48, 940, 96, .054)
    s.wash(.62, .80, 1.12, 620, 78, .064)
    // Crushed concrete slabs & rebar cascade.
    s.grit(.016, 1.18, 42, .94, .61)
    return 1.48
  }
}

export const COLLAPSE_CUE = {
  strain: { patch: 'collapseStrain', key: 'collapse-strain', gap: .36, baseGain: .28, maxDist: 180, refBase: 26, refMass: 22 },
  yield: { patch: 'collapseYield', key: 'collapse-yield', gap: .28, baseGain: .42, maxDist: 260, refBase: 38, refMass: 34 },
  impact: { patch: 'collapseImpact', key: 'collapse-impact', gap: .16, baseGain: .54, maxDist: 280, refBase: 48, refMass: 44 }
}

// Compute headroom-safe gain, mass-scaled pitch, and propagation delay for a
// collapse impulse at the listener's distance. Returns null when below audible floor.
export function collapseAudioParams(impulse, distance, out = null) {
  const spec = COLLAPSE_CUE[impulse?.kind]
  if (!spec || !Number.isFinite(distance) || distance > spec.maxDist) return null
  const mass = impulse.mass, speed = impulse.speed ?? 0
  if (!Number.isFinite(mass + speed) || mass <= 0) return null
  const massScale = clamp((mass / 2000) ** 0.36, 0.14, 1.42)
  const refDist = spec.refBase + spec.refMass * massScale
  const atten = 1 / (1 + (distance / refDist) ** 1.75)
  const speedScale = impulse.kind === 'impact'
    ? clamp(0.42 + 0.58 * Math.min(1.35, Math.max(0, speed) / 26), 0.42, 1.25)
    : impulse.kind === 'yield'
      ? 0.85 + 0.15 * clamp(Math.max(0, speed) / 12, 0, 1.2)
      : 1
  const gain = Math.min(0.56, spec.baseGain * massScale * speedScale * atten)
  if (gain < 0.022) return null
  const pitch = clamp(1.16 - 0.28 * clamp(massScale, 0, 1.35), 0.74, 1.20)
  const delay = Math.min(0.24, distance * 0.0018)
  const target = out ?? { patch: '', key: '', gap: 0, gain: 0, pitch: 1, delay: 0 }
  target.patch = spec.patch
  target.key = spec.key
  target.gap = spec.gap
  target.gain = gain
  target.pitch = pitch
  target.delay = delay
  return target
}

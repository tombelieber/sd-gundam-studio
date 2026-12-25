// One unit = 5 m. A fixed set of travelling directions lets gusts redistribute
// energy without rotating the phase field (and sliding boats across waves).
export const seaLevel = -3
export const MAX_WAVE_RINGS = 8
export const HARBOUR_WAVE_SPEED = 18
export const HARBOUR_WAVE_MAX_AGE = 8

// Zero-allocation deterministic JS mirror of Rust `crates/sim-core/src/harbour.rs`.
// Each ring object: { x, z, ageSec (or birthTick/60), amplitude, wavelength, active/flags }.
export function sampleImpulseWaves(out, x, z, t, rings) {
  let lift = 0, sx = 0, sz = 0, crest = 0
  if (rings && rings.length) {
    const n = Math.min(MAX_WAVE_RINGS, rings.length)
    for (let i = 0; i < n; i++) {
      const rObj = rings[i]
      if (!rObj || (!rObj.active && !(rObj.flags & 1))) continue
      const age = Number.isFinite(rObj.ageSec)
        ? rObj.ageSec
        : Number.isFinite(rObj.birthTime) ? (t - rObj.birthTime)
        : Number.isFinite(rObj.birthTick) ? (t - rObj.birthTick / 60)
        : -1
      if (!(age >= 0 && age < HARBOUR_WAVE_MAX_AGE)) continue
      const dx = x - rObj.x
      const dz = z - rObj.z
      const distSq = dx * dx + dz * dz
      if (distSq > 240 * 240) continue
      const dist = Math.sqrt(distSq)
      const wl = Math.max(2, rObj.wavelength || 8)
      const front = HARBOUR_WAVE_SPEED * age
      const u = (dist - front) / wl
      if (Math.abs(u) >= 2) continue
      const hu = u * 0.5
      const om = 1 - hu * hu
      const env = (om * om) / (1 + 0.45 * age)
      const amp = rObj.amplitude || 0
      const phase = Math.PI * u
      const cs = Math.cos(phase)
      const sn = Math.sin(phase)
      lift += amp * env * cs
      const foam = amp * env * Math.max(0, cs * 0.8 + 0.25 * Math.abs(sn))
      crest += foam
      if (dist > 0.25) {
        const slopeMag = -amp * env * (Math.PI / wl) * sn
        sx += slopeMag * (dx / dist)
        sz += slopeMag * (dz / dist)
      }
    }
  }
  if (out) {
    out.lift = lift
    out.sx = sx
    out.sz = sz
    out.crest = crest
    return out
  }
  return lift
}

const _impTmp = { lift: 0, sx: 0, sz: 0, crest: 0 }

// Length, propagation angle, amplitude in a fresh breeze, phase.
// The small second harmonic sharpens crests while keeping the mean at sea level.
const spectrum = [
  [8.62, 0.36, .079, 0.13],
  [6.34, 3.94, .061, 3.52],
  [5.37, 2.12, .051, 4.32],
  [4.53, 5.44, .046, 1.72],
  [3.75, 1.08, .033, 5.86],
  [2.83, 2.89, .028, 2.51],
  [2.13, 4.81, .021, 0.65],
  [1.67, 6.14, .014, 3.95],
].map(([length, theta, amp, phase]) => {
  const k = 2 * Math.PI / length
  return { dx: Math.cos(theta), dz: Math.sin(theta), k, amp, phase, omega: Math.sqrt(9.81 / 5 * k) }
})

export function waveHeight(x, z, t, weather, rings = null) {
  const u = weather.windX, v = weather.windZ
  const speed = Math.max(.001, Math.hypot(u, v))
  const energy = .47 + .77 * Math.min(1, speed / 15) + .32 * weather.rain
  let y = seaLevel
  for (const { dx, dz, k, amp, phase, omega } of spectrum) {
    const along = Math.max(0, (dx * u + dz * v) / speed)
    const s = Math.sin(k * (dx * x + dz * z) + phase - omega * t)
    y += amp * (.35 + .88 * along * along) * (s + .12 * (2 * s * s - 1)) * energy
  }
  if (rings && rings.length) {
    y += sampleImpulseWaves(_impTmp, x, z, t, rings).lift
  }
  return y
}

// Keep near-field jet pressure and overlaid foam on the same surface.
// Speed spreads the depression and lifts an annular shoulder of displaced water.
export function pilotPressure(out, me) {
  // An observer camera also has xyz. Missing velocity here would propagate
  // through every wave vertex and invalidate the entire sea grid.
  if (!me || !Number.isFinite(me.hp) || me.hp <= 0 || me.y > 2 || me.y < -4 ||
      !Number.isFinite(me.x) || !Number.isFinite(me.y) || !Number.isFinite(me.z) ||
      !Number.isFinite(me.vx) || !Number.isFinite(me.vz)) return out.set(0,0,0,0)
  const clearance = Math.min(1, (2 - me.y) / 4.6)
  const speed = Math.min(1, Math.hypot(me.vx, me.vz) / 67)
  return out.set(me.x,me.z,clearance * clearance * (.62 + .38 * speed),speed)
}

// Generate the GPU coefficients from the same measured units and phase offsets.
// xyzw = absolute elevation, x and z slope, crest compression.
const n = x => x.toFixed(9)
export const waveGLSL = `
float harbourFade(vec2 delta) {
  return 1. - smoothstep(7., 34., length(delta));
}
void waterJet(vec2 wp, vec4 pressure, float now, inout float lift, inout vec2 slope, inout float foam) {
  float s = clamp(pressure.z, 0.0, 1.0);
  if (!(s > 0.0)) return;

  const float R = 3.35;
  const float INV_R2 = 1.0 / (R * R);
  const float K = 4.0;
  const float W = 8.0;

  vec2 d = wp - pressure.xy;
  float r2 = dot(d, d);
  float u = r2 * INV_R2;
  if (!(u < 1.0)) return;

  float spd = clamp(pressure.w, 0.0, 1.0);
  float r = sqrt(r2);
  float m = 1.0 - u;
  float m2 = m * m;

  float baseAmp = 0.205 * s * (1.0 - 0.25 * spd);
  float baseH = baseAmp * m2 * m * (5.0 * u - 1.0);
  float baseGrad = baseAmp * (2.0 * INV_R2) * m2 * (8.0 - 20.0 * u);

  float ripAmp = 0.295 * s * (1.0 - 0.30 * spd);
  float phase = K * r - W * now;
  float sn = sin(phase);
  float cs = cos(phase);
  float ripH = ripAmp * u * m2 * sn;
  float ripGrad = ripAmp * INV_R2 * m * (2.0 * (1.0 - 3.0 * u) * sn + K * r * m * cs);

  lift += baseH + ripH;
  slope += (baseGrad + ripGrad) * d;

  float core = m2 * m;
  float rim = 4.0 * u * m2;
  float crest = 0.5 + 0.5 * sn;
  float jetFoam = s * (0.06 * core + (0.37 + 0.1 * spd) * rim * (0.65 + 0.35 * crest));
  foam += (1.0 - clamp(foam, 0.0, 1.0)) * jetFoam;
}
vec4 harbourJet(vec2 p,vec4 center,float now){
  vec4 sampleJet=vec4(0.);
  waterJet(p,center,now,sampleJet.x,sampleJet.yz,sampleJet.w);
  return sampleJet;
}
vec4 harbourBand(vec2 pos, float t, vec2 dir, vec2 wind, float k, float a, float phase, float omega, float footprint) {
  // Fade bands progressively as a projected pixel covers each wavelength.
  a *= 1. - smoothstep(1.15,3.14,footprint*k);
  float travel = max(0., dot(dir, wind));
  a *= .35 + .88 * travel * travel;
  float angle = k * dot(dir, pos) + phase - omega * t;
  float s = sin(angle), c = cos(angle);
  return a * vec4(s + .12 * (2. * s * s - 1.), dir * (k * c * (1. + .48 * s)), k * s);
}
vec4 harbourSpectrum(vec2 xz, float t, vec2 wind, float rain, float footprint) {
  float speed = max(.001, length(wind));
  float energy = .47 + .77 * min(1., speed / 15.) + .32 * rain;
  vec2 dir = wind / speed;
  vec4 result = vec4(0.);
  ${spectrum.map(({dx, dz, k, amp, phase, omega}) =>
    `result += harbourBand(xz, t, vec2(${n(dx)},${n(dz)}), dir, ${n(k)}, ${n(amp)}, ${n(phase)}, ${n(omega)}, footprint);`
  ).join('\n  ')}
  return vec4(${n(seaLevel)}, 0., 0., 0.) + energy * result;
}
vec4 harbourWave(vec2 xz, float t, vec2 wind, float rain) {
  return harbourSpectrum(xz,t,wind,rain,0.);
}
`

export const harbourImpulseGLSL = `
uniform vec4 uWaveRingPos[8];
uniform vec4 uWaveRingCfg[8];
vec4 harbourImpulse(vec2 wp) {
  float lift = 0.0;
  vec2 slope = vec2(0.0);
  float foam = 0.0;
  for (int i = 0; i < 8; i++) {
    vec4 cfg = uWaveRingCfg[i];
    if (cfg.y < 0.5) continue;
    vec4 pos = uWaveRingPos[i];
    float age = pos.z;
    if (age < 0.0 || age >= 8.0) continue;
    vec2 d = wp - pos.xy;
    float r2 = dot(d, d);
    if (r2 > 57600.0) continue;
    float r = sqrt(r2);
    float wl = max(2.0, cfg.x);
    float front = cfg.z * age;
    float u = (r - front) / wl;
    if (abs(u) >= 2.0) continue;
    float hu = u * 0.5;
    float om = max(0.0, 1.0 - hu * hu);
    float env = (om * om) / (1.0 + 0.45 * age);
    float phase = 3.14159265 * u;
    float cs = cos(phase);
    float sn = sin(phase);
    float ae = pos.w * env;
    lift += ae * cs;
    foam += ae * max(0.0, cs * 0.8 + 0.25 * abs(sn));
    if (r > 0.25) {
      float slopeMag = -ae * (3.14159265 / wl) * sn;
      slope += slopeMag * (d / r);
    }
  }
  return vec4(lift, slope, foam);
}
`

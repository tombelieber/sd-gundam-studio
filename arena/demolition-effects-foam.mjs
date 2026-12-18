// Two phases in the existing dust draw. The vertical spray dies first,
// then the wake mixes into the physical ripple field below.
export const impactShader = `
// The shared dust lookup contains 128 random samples per repeat. Keep
// broad jets coherent while a finer octave breaks droplets off the lip.
float foamNoise(vec2 p){return noise(.028*p);}
vec4 crown(vec2 p, float t, float seed, float skyLight, float sunLight) {
  float h = p.y * 0.5 + 0.5;
  vec2 s = vec2(seed * 13.7, fract(seed * 7.31) * 19.3);
  float ax = p.x + (seed - 0.5) * 0.14 * h;
  float ray = ax / (h + 0.28);
  float rise = 1.0 - (1.0 - t) * (1.0 - t);
  float arc = max(0.0, t * (3.1 - 2.6 * t));
  float grav = 1.35 * t - 0.95 * t * t;
  float n1 = foamNoise(vec2(ray * 2.4 + s.x, h * 1.6 - grav * 1.4 + s.y));
  float n2 = foamNoise(vec2(ray * 6.2 - s.y, h * 3.8 - grav * 2.5 + s.x));
  float n3 = foamNoise(vec2(p.x * 7.5 + s.x, (h - grav * 0.85) * 7.5 + s.y));
  float spread = 0.24 + 0.62 * rise;
  float wingW = spread * (0.38 + 0.72 * h) * (0.68 + 0.65 * n1);
  float xMask = 1.0 - smoothstep(wingW - 0.14, wingW + 0.06, abs(ax));
  float crest = arc * (0.62 + 0.36 * n1 + 0.18 * n2) * (1.0 - 0.38 * ax * ax);
  float yMask = smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(crest - 0.12, crest + 0.04, h));
  float cut = 0.28 + 0.34 * t;
  float streaks = smoothstep(cut, cut + 0.24, n1 * 0.52 + n2 * 0.48) * xMask * yMask;
  float wings = streaks * (0.55 + 0.9 * smoothstep(0.12, 0.52, abs(ray)) * (1.0 - smoothstep(0.08, 0.45, t)));
  float beadZone = xMask * smoothstep(0.12, 0.45, h) * (1.0 - smoothstep(crest - 0.02, crest + 0.16, h));
  float beads = smoothstep(0.64, 0.74, n3 * (0.65 + 0.35 * n2)) * beadZone * (1.0 - smoothstep(0.65, 0.98, t));
  float mistEnv = (1.0 - smoothstep(0.15, spread + 0.28, abs(ax))) * smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(crest * 0.65, crest + 0.24, h));
  float mist = mistEnv * (0.28 + 0.42 * n1) * smoothstep(0.08, 0.32, t) * (1.0 - smoothstep(0.42, 1.0, t));
  float edge = (1.0 - smoothstep(0.84, 1.0, abs(p.x))) * (1.0 - smoothstep(0.86, 1.0, h)) * smoothstep(0.0, 0.05, h);
  float fade = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.68, 1.0, t));
  float alpha = clamp((wings * 0.92 + beads * 0.85 + mist * 0.42) * fade * edge, 0.0, 1.0);
  vec3 foam = mix(vec3(0.24, 0.44, 0.42), vec3(0.76, 0.88, 0.84), smoothstep(0.05, 0.65, h));
  float backLit = (0.35 + 0.65 * smoothstep(0.25, 0.85, h)) * (0.45 + 0.55 * (1.0 - streaks * 0.5));
  float glint = smoothstep(0.72, 0.78, n3 * 0.65 + n2 * 0.35) * (beads + wings * 0.6) * sunLight;
  vec3 rgb = foam * (0.58 * skyLight + 0.48 * sunLight * backLit) + vec3(0.95, 0.98, 0.92) * glint * 1.15;
  return vec4(rgb, alpha);
}

vec4 wash(vec2 p, float t, float seed, float skyLight, float sunLight) {
  float r = length(p);
  vec2 s = vec2(seed * 17.3, fract(seed * 9.17) * 23.1);
  vec2 dir = p / (r + 0.04);
  float n1 = foamNoise(p * 3.1 + s);
  float n2 = foamNoise(dir * 2.2 + p * 3.8 - dir * t * 1.6 + s.yx);
  float n3 = foamNoise(p * 11.5 - dir * t * 2.4 + s);
  float expand = 0.12 + 0.78 * (1.0 - (1.0 - t) * (1.0 - t));
  float rw = r + (n1 - 0.5) * 0.11 + (n2 - 0.5) * 0.045;
  float w1 = 0.035 + 0.045 * t;
  float ring1 = (1.0 - smoothstep(0.0, w1, abs(rw - expand))) * smoothstep(0.32, 0.62, n2 * 0.7 + n3 * 0.3);
  float ring2 = (1.0 - smoothstep(0.0, w1 * 1.15, abs(rw - expand * 0.64))) * smoothstep(0.42, 0.72, n1 * 0.55 + n2 * 0.45) * 0.58 * smoothstep(0.12, 0.38, t);
  float tBand = smoothstep(expand - 0.24 - 0.10 * t, expand - 0.07, rw) * (1.0 - smoothstep(expand - 0.03, expand + 0.02, rw));
  float trough = tBand * (0.45 + 0.55 * n1) * (1.0 - smoothstep(0.35, 0.96, t));
  float rings = clamp(ring1 + ring2, 0.0, 1.0);
  float glint = smoothstep(0.70, 0.77, n3 * 0.68 + n2 * 0.32) * rings * sunLight;
  float edge = 1.0 - smoothstep(0.80, 0.98, r);
  float life = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.62, 1.0, t));
  vec3 troughCol = vec3(0.016, 0.042, 0.052) * skyLight;
  vec3 ringCol = vec3(0.56, 0.72, 0.70) * skyLight + vec3(0.34, 0.36, 0.32) * sunLight;
  vec3 rgb = mix(troughCol, ringCol, rings / (rings + trough * 0.75 + 0.001)) + vec3(1.0, 0.98, 0.90) * glint * 1.25;
  float alpha = clamp((rings * 0.82 + trough * 0.52) * life * edge, 0.0, 1.0);
  return vec4(rgb, alpha);
}
`

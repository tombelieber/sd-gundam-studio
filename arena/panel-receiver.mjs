// Fitted to the rear latch of the bound receiver. The barrel has its own joint frame.
const battery = `
vec3 cellLamp(vec2 p, float ammo) {
  const float HALF_X = 0.028;
  const float HALF_Y = 0.0044;
  const float CAP_X = HALF_X - HALF_Y;
  const float WIDTH = HALF_X * 2.0;
  const float CHUNK = WIDTH * 0.25;

  vec2 q = vec2(max(abs(p.x) - CAP_X, 0.0), p.y);
  float dSlit = length(q) - HALF_Y;
  float aa = max(fwidth(dSlit), 1e-5);
  float slit = 1.0 - smoothstep(-0.5 * aa, 0.5 * aa, dSlit);

  float px = max(fwidth(p.x), 1e-5);
  float a = clamp(ammo, 0.0, 12.0);
  float frac = a / 12.0;
  float u = (p.x + HALF_X) / WIDTH;
  float fu = px / WIDTH;
  float fill = (1.0 - smoothstep(frac - 0.5 * fu, frac + 0.5 * fu, u)) * step(1e-3, a);

  float dGap = min(abs(p.x), abs(abs(p.x) - CHUNK));
  float gapHalf = max(0.00085, 0.32 * px);
  float gapCut = smoothstep(gapHalf - 0.5 * px, gapHalf + 0.5 * px, dGap);
  float resAllow = smoothstep(9.0, 14.0, WIDTH / px);
  float chunks = mix(1.0, mix(0.04, 1.0, gapCut), resAllow);

  float isLow = 1.0 - smoothstep(2.05, 2.35, a);
  float isEmpty = 1.0 - smoothstep(0.0, 0.15, a);

  vec3 loadedCol = vec3(0.17, 2.38, 3.42);
  vec3 lowCol = vec3(2.45, 1.12, 0.10);
  vec3 emptyCol = vec3(1.45, 0.10, 0.07);
  vec3 activeCol = mix(loadedCol, lowCol, isLow);

  float core = mix(0.84, 1.06, 1.0 - smoothstep(0.0, HALF_Y, abs(p.y)));
  float rim = smoothstep(-HALF_Y * 0.65, -HALF_Y * 0.1, dSlit);

  vec3 trough = vec3(0.025, 0.04, 0.05) * chunks;
  vec3 bar = mix(trough, activeCol * core * chunks, fill);
  vec3 emptyGlow = emptyCol * mix(0.18, 1.0, rim) * mix(1.0, 0.55 + 0.45 * gapCut, resAllow);
  vec3 col = mix(bar, emptyGlow, isEmpty);

  return clamp(col * slit, 0.0, 3.5);
}
`;

export const receiver = `
${battery}
float aftSeat(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float aftNotch(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
void nearPlate(inout vec3 albedo, inout float rough, vec3 panel, float part) {
  vec2 p = vec2(panel.x * 1.12, -(panel.z + .505) * .87);
  float aa = clamp(length(fwidth(p)) * 0.7071, 0.0013, 0.0075);
  float aft = 1.0 - smoothstep(0.009, 0.018, abs(panel.y + 0.780));
  float bounds = 1.0 - smoothstep(-0.008, 0.004, aftSeat(p, vec2(0.140, 0.118), 0.016));
  float mask = (1.0 - step(.1, abs(part - 1.))) * aft * bounds;
  vec2 statusPoint=p-vec2(0.0,0.074);
  vec3 lamp=cellLamp(statusPoint,ammo);
  if (mask <= 0.001) return;

  vec3 col = albedo; float rgh = rough;

  // Outer milled insert with 45-deg corner and side chamfer rim cuts
  float boxD = aftSeat(p, vec2(0.122, 0.098), 0.004);
  float diagD = (abs(p.x) + abs(p.y) - 0.204) * 0.7071;
  float sideCut = min(abs(p.x) - 0.117, (abs(p.x) - abs(p.y) - 0.095) * 0.7071);
  float rimD = max(max(boxD, diagD), sideCut);
  float plateIn = 1.0 - smoothstep(-aa, aa, rimD);
  float rimGroove = 1.0 - smoothstep(0.0020 - aa * 0.4, 0.0020 + aa * 0.6, abs(rimD));
  float rimBevel = smoothstep(0.001, 0.001 + aa, rimD) * (1.0 - smoothstep(0.008, 0.008 + aa, rimD));
  float topBias = 0.5 + 0.5 * clamp(p.y / 0.10, -1.0, 1.0);
  col *= mix(1.0, 0.965, plateIn) * mix(1.0, 1.08 + 0.06 * topBias, rimBevel) * mix(1.0, 0.56, rimGroove);
  rgh = mix(mix(rgh, min(rgh + 0.025, 0.92), plateIn), max(rgh - 0.09, 0.16), rimBevel);
  rgh = mix(rgh, min(rgh + 0.18, 0.95), rimGroove);

  // Inner stamped rounded-rectangle pressure groove preserving center negative space
  float pressD = aftSeat(p, vec2(0.072, 0.050), 0.014);
  float innerFlat = 1.0 - smoothstep(-aa, aa, pressD + 0.003);
  float pressGroove = 1.0 - smoothstep(0.0018 - aa * 0.4, 0.0018 + aa * 0.6, abs(pressD));
  float pressLip = smoothstep(0.0020, 0.0020 + aa, pressD) * (1.0 - smoothstep(0.0060, 0.0060 + aa, pressD));
  col *= mix(1.0, 0.97, innerFlat) * mix(1.0, 1.055, pressLip) * mix(1.0, 0.66, pressGroove);
  rgh = mix(mix(rgh, min(rgh + 0.02, 0.92), innerFlat), max(rgh - 0.04, 0.18), pressLip);
  rgh = mix(rgh, min(rgh + 0.14, 0.94), pressGroove);

  // Machined quarter-turn recessed screws in four corner bays
  vec2 sp = abs(p) - vec2(0.098, 0.073); float sr = length(sp);
  vec2 sq = vec2(sp.x + sp.y, sp.y - sp.x) * 0.7071;
  float bore = 1.0 - smoothstep(0.0126 - aa * 0.5, 0.0126 + aa * 0.5, sr);
  float head = 1.0 - smoothstep(0.0090 - aa * 0.5, 0.0090 + aa * 0.5, sr);
  float slotD = min(aftNotch(sq, vec2(-0.0066, 0.0), vec2(0.0066, 0.0)) - 0.0018, length(sq - vec2(0.0, 0.0112)) - 0.0016);
  float slot = 1.0 - smoothstep(-aa * 0.5, aa * 0.5, slotD);
  col = mix(col * mix(1.0, 0.48, bore), mix(albedo * 1.12, vec3(0.46, 0.50, 0.56), 0.26), head) * mix(1.0, 0.38, slot);
  rgh = mix(mix(mix(rgh, min(rgh + 0.20, 0.95), bore), max(rgh - 0.11, 0.20), head), min(rgh + 0.26, 0.96), slot);

  // Frosted sensor slit (upper rail) and tiny chevron notch (lower rail)
  vec2 slp = statusPoint;
  float slD = aftNotch(slp, vec2(-0.028, 0.0), vec2(0.028, 0.0));
  float slBezel = 1.0 - smoothstep(0.0070 - aa * 0.5, 0.0070 + aa * 0.5, slD);
  float slCore = 1.0 - smoothstep(0.0044 - aa * 0.5, 0.0044 + aa * 0.5, slD);
  vec3 frost = mix(albedo * 0.90, lamp, 0.85) * (0.95 + 0.10 * smoothstep(-0.0045, 0.0045, slp.y));
  col = mix(col * mix(1.0, 0.46, slBezel), frost, slCore);
  float chD = aftNotch(vec2(abs(p.x), p.y + 0.074), vec2(0.0, 0.0048), vec2(0.0115, -0.0042));
  float chev = 1.0 - smoothstep(0.0020 - aa * 0.4, 0.0020 + aa * 0.6, chD);
  col *= mix(1.0, 1.06, smoothstep(0.0020, 0.0020 + aa, chD) * (1.0 - smoothstep(0.0048, 0.0048 + aa, chD))) * mix(1.0, 0.52, chev);
  rgh = mix(mix(mix(rgh, min(rgh + 0.18, 0.92), slBezel), 0.68, slCore), min(rgh + 0.18, 0.94), chev);
  albedo = mix(albedo, col, mask); rough = mix(rough, rgh, mask);
}
`;

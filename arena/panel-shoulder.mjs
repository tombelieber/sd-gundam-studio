export const shoulder = `
float shAA(float d, float fw) {
  float aa = max(fw * 0.75, 1.0e-4);
  return 1.0 - smoothstep(-aa, aa, d);
}

float shFade(float w, float fw) {
  float lo = max(w * 0.45, 1.0e-5);
  float hi = max(w * 1.85, lo + 1.0e-5);
  return 1.0 - smoothstep(lo, hi, fw);
}

float shBox(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
}

float shRoundBox(vec2 p, vec2 b, float r) {
  return shBox(p, b - vec2(r)) - r;
}

float shChamferBox(vec2 p, vec2 b, float c) {
  vec2 q = abs(p) - b;
  float dBox = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
  float dCham = (q.x + q.y + c) * 0.70710678;
  return max(dBox, dCham);
}

float shSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1.0e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

void shGroove(
  inout vec3 base,
  inout float rough,
  float d,
  float hw,
  float fw,
  float mask,
  float bias,
  float depth
) {
  float aa = max(fw * 0.75, 1.0e-4);
  float fade = shFade(hw * 2.0, fw) * mask;
  if (fade <= 1.0e-4) return;
  float core = (1.0 - smoothstep(hw - aa, hw + aa, abs(d))) * fade;
  float lipW = max(hw * 1.15, 0.0008);
  float lipOff = hw + lipW * 0.85;
  float lipFade = shFade(lipW * 1.6, fw) * mask;
  float lipPos = (1.0 - smoothstep(0.0, lipW + aa, abs(d - lipOff))) * lipFade;
  float lipNeg = (1.0 - smoothstep(0.0, lipW + aa, abs(d + lipOff))) * lipFade;
  float t = clamp(0.5 + 0.5 * bias, 0.0, 1.0);
  float hi = mix(lipNeg, lipPos, t);
  float lo = mix(lipPos, lipNeg, t);
  vec3 warmRim = min(base * 1.08 + vec3(0.022, 0.020, 0.015), vec3(1.0));
  vec3 coolRim = min(base * 1.035 + vec3(0.008, 0.012, 0.018), vec3(1.0));
  base = mix(base, warmRim, hi * 0.65 * depth);
  base = mix(base, coolRim, lo * 0.48 * depth);
  rough = mix(rough, max(rough * 0.58, 0.18), hi * 0.75 * depth);
  rough = mix(rough, max(rough * 0.74, 0.24), lo * 0.55 * depth);
  base = mix(base, base * vec3(0.56, 0.57, 0.60), core * depth);
  rough = mix(rough, min(rough + 0.28, 0.94), core * depth);
}

void shoulderPaint(inout vec3 base, inout float rough, vec4 panel) {
  vec3 p = panel.xyz;
  vec2 fw2 = fwidth(p.xy);
  float fw = max(length(fw2 * vec2(0.89,0.37)), 1.0e-4);
  float fwY = max(fw2.y, 1.0e-4);
  if (abs(panel.w - 1.0) >= 0.1) return;

  float ax = abs(p.x);
  float mx = 1.0 - smoothstep(0.132, 0.142, ax);
  float my = smoothstep(-0.454, -0.440, p.y) * (1.0 - smoothstep(0.160, 0.174, p.y));
  float mz = 1.0 - smoothstep(-0.766, -0.721, p.z);
  float env = mx * my * mz;
  if (env <= 1.0e-4) return;

  vec2 q = vec2(ax, p.y);
  vec2 lDir = normalize(vec2(p.x < 0.0 ? -0.32 : 0.32, 0.95));

  vec2 mainCtr = vec2(0.087, -0.160);
  float dMain = shChamferBox(q - mainCtr, vec2(0.025, 0.180), 0.010);
  float mainFill = shAA(dMain, fw) * shFade(0.050, fw) * env;
  base = mix(base, base * vec3(0.79, 0.81, 0.88), mainFill);
  rough = mix(rough, min(rough + 0.035, 0.92), mainFill);
  float mainBias = dot(normalize(q - mainCtr + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dMain, 0.0013, fw, env, mainBias, 0.85);

  float seamMid = shAA(abs(q.x - 0.087) - 0.023, fw) * env;
  shGroove(base, rough, q.y + 0.150, 0.0010, fwY, seamMid, lDir.y, 0.72);

  float seamRear = shAA(abs(q.x - 0.1225) - 0.0105, fw) * env;
  shGroove(base, rough, q.y + 0.310, 0.0010, fwY, seamRear, lDir.y, 0.65);

  vec2 subCtr = vec2(0.087, -0.260);
  float dSub = shChamferBox(q - subCtr, vec2(0.016, 0.050), 0.006);
  float subFill = shAA(dSub, fw) * shFade(0.032, fw) * env;
  base = mix(base, base * vec3(0.68, 0.73, 0.77), subFill);
  rough = mix(rough, min(rough + 0.055, 0.92), subFill);
  float subBias = dot(normalize(q - subCtr + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dSub, 0.0011, fw, env, subBias, 0.78);

  vec2 slotCtr = vec2(0.087, -0.045);
  float dSlot = shRoundBox(q - slotCtr, vec2(0.011, 0.025), 0.005);
  float slotFill = shAA(dSlot, fw) * shFade(0.022, fw) * env;
  base = mix(base, base * vec3(0.62, 0.69, 0.74), slotFill);
  rough = mix(rough, min(rough + 0.085, 0.92), slotFill);
  float slotBias = dot(normalize(q - slotCtr + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dSlot, 0.0010, fw, env, slotBias, 0.75);

  vec2 fRel = abs(q - mainCtr) - vec2(0.015, 0.164);
  float dFast = length(fRel) - 0.0024;
  float fastFill = shAA(dFast, fw) * shFade(0.0048, fw) * env;
  base = mix(base, base * vec3(0.910, 0.920, 0.938), fastFill);
  rough = mix(rough, min(rough + 0.060, 0.92), fastFill);
  float fastBias = dot(normalize(fRel + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dFast, 0.0006, fw, env, fastBias, 0.58);

  float dNotchSeg = min(
    shSeg(q, vec2(0.112, 0.128), vec2(0.112, 0.096)),
    shSeg(q, vec2(0.112, 0.128), vec2(0.084, 0.128))
  );
  float dNotch = dNotchSeg - 0.0020;
  float notchFill = shAA(dNotch, fw) * shFade(0.0040, fw) * env;
  base = mix(base, base * vec3(0.600, 0.620, 0.660), notchFill);
  rough = mix(rough, min(rough + 0.240, 0.90), notchFill);
  float notchBias = dot(normalize(q - vec2(0.098, 0.112) + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dNotch, 0.0007, fw, env, notchBias, 0.72);

  vec2 stripeCtr = vec2(0.121, -0.100);
  float dStripe = shChamferBox(q - stripeCtr, vec2(0.009, 0.150), 0.0026);
  float stripeMask = shAA(dStripe, fw) * shFade(0.018, fw) * env;
  float foilSheen = clamp(0.5 + (q.y + 0.100) * 1.4 - (q.x - 0.121) * 45.0, 0.0, 1.0);
  vec3 foilBlue = mix(vec3(0.060, 0.200, 0.480), vec3(0.140, 0.360, 0.700), foilSheen);
  base = mix(base, foilBlue, stripeMask);
  rough = mix(rough, 0.24, stripeMask);
  float stripeBias = dot(normalize(q - stripeCtr + vec2(1.0e-5)), lDir);
  shGroove(base, rough, dStripe, 0.00075, fw, env, stripeBias, 0.45);

  float dTick = shRoundBox(q - vec2(0.121, 0.066), vec2(0.0060, 0.0018), 0.0006);
  float tickMask = shAA(dTick, fw) * shFade(0.0036, max(fwY, fw * 0.7)) * env;
  base = mix(base, vec3(0.680, 0.100, 0.080), tickMask);
  rough = mix(rough, 0.40, tickMask);
}
`;

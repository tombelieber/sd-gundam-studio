export const seals = `
const float handFingerHalfX = 0.055;
const float handFingerLenY = 0.125;
const float handFingerHalfZ = 0.045;
const float handBackHalfX = 0.184;
const float handBackLenY = 0.340;
const float handBackHalfZ = 0.119;
const float handMinPx = 3.0;
const float handMaxPx = 25.0;

float handFade(float px, float lo, float hi) {
  return smoothstep(lo, hi, px);
}

float handBand(float d, float hw, float fw) {
  float e = max(fw, 1e-5) * 0.75;
  return clamp(smoothstep(-hw - e, -hw + e, d) - smoothstep(hw - e, hw + e, d), 0.0, 1.0);
}

float handFill(float d, float radius, float fw) {
  float e = max(fw, 1e-5) * 0.75;
  float cov = 1.0 - smoothstep(-e, e, d);
  float amp = clamp(radius / max(e, 1e-5), 0.0, 1.0);
  return cov * amp;
}

float handBoxSdf(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

float handTriSdf(vec2 p, float r) {
  const float k = 1.7320508;
  p.x = abs(p.x) - r;
  p.y = p.y + r / k;
  if (p.x + k * p.y > 0.0) {
    p = vec2(p.x - k * p.y, -k * p.x - p.y) * 0.5;
  }
  p.x -= clamp(p.x, -2.0 * r, 0.0);
  return -length(p) * sign(p.y);
}

void handMicroEdge(inout vec3 color, inout float roughness, float mask, float strength) {
  float w = clamp(mask * strength, 0.0, 1.0);
  vec3 hi = min(color * 1.18 + vec3(0.024), max(color, vec3(1.0)));
  color = mix(color, hi, w);
  roughness = mix(roughness, max(roughness * 0.72, 0.14), w);
}

void handSeal(
  inout vec3 color,
  inout float roughness,
  float y,
  float sealW,
  float fy,
  float fadeMacro,
  float fadeMicro
) {
  float e = max(fy, 1e-5) * 0.75;
  float body = (1.0 - smoothstep(sealW - e, sealW + e, y)) * smoothstep(-0.04 - e, -0.04 + e, y);
  float groove = handBand(y - sealW, sealW * 0.09, fy);
  float lip = handBand(y - sealW * 1.18, sealW * 0.11, fy);

  vec3 rubber = mix(vec3(0.032, 0.035, 0.040), color * 0.15, 0.25);
  color = mix(color, rubber, body * fadeMacro);
  roughness = mix(roughness, 0.86, body * fadeMacro);

  color = mix(color, color * 0.38, groove * fadeMacro);
  roughness = mix(roughness, 0.88, groove * fadeMacro);

  handMicroEdge(color, roughness, lip * fadeMicro, 0.85);
}

void handRibbon(
  inout vec3 color,
  inout float roughness,
  vec2 p,
  vec2 center,
  vec2 halfSize,
  float radius,
  float fw,
  float mask,
  float fadeMid,
  float fadeMicro
) {
  float weight = mask * fadeMid;
  if (weight <= 0.001) return;

  vec2 q = vec2(abs(p.x), p.y) - center;
  float d = handBoxSdf(q, halfSize, radius);
  float minHalf = min(halfSize.x, halfSize.y);
  float grooveHw = minHalf * 0.16;
  float fill = handFill(d + grooveHw, minHalf, fw);
  float seam = handBand(d + grooveHw * 0.5, grooveHw, fw);
  float bevel = handBand(d - grooveHw * 1.4, grooveHw * 1.1, fw);
  float ny = q.y / max(length(q), 1e-5);

  color = mix(color, color * 0.84, fill * weight);
  roughness = mix(roughness, clamp(roughness + 0.12, 0.28, 0.84), fill * weight);

  color = mix(color, color * 0.46, seam * weight);
  roughness = mix(roughness, 0.78, seam * weight);

  handMicroEdge(color, roughness, bevel * (0.72 + 0.28 * ny) * mask * fadeMicro, 0.85);
}

void handScrew(
  inout vec3 color,
  inout float roughness,
  vec2 p,
  float r,
  float angle,
  float fw,
  float mask,
  float fade
) {
  float weight = mask * fade;
  if (weight <= 0.001) return;

  float d = length(p);
  float ny = p.y / max(d, 1e-5);
  float outerBevel = handBand(d - r, r * 0.14, fw);
  float gap = handBand(d - r * 0.76, r * 0.10, fw);
  float head = handFill(d - r * 0.72, r * 0.72, fw);
  float capBevel = handBand(d - r * 0.62, r * 0.10, fw) * head;

  float cs = cos(angle);
  float sn = sin(angle);
  vec2 sp = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
  float slotD = handBoxSdf(sp, vec2(r * 0.44, r * 0.085), r * 0.04);
  float slot = handFill(slotD, r * 0.085, fw) * head;
  float slotLip = handBand(slotD - r * 0.05, r * 0.045, fw) * head;

  vec3 metal = mix(color * 0.62, vec3(0.28, 0.30, 0.34), 0.45);
  color = mix(color, metal, head * weight);
  roughness = mix(roughness, 0.28, head * weight);

  float darkMask = clamp(gap + slot * 0.92, 0.0, 1.0) * weight;
  color = mix(color, color * 0.26, darkMask);
  roughness = mix(roughness, 0.80, darkMask);

  float hi = clamp(
    outerBevel * (0.65 + 0.35 * ny) +
    capBevel * (0.55 + 0.45 * ny) +
    slotLip * 0.45,
    0.0,
    1.0
  );
  handMicroEdge(color, roughness, hi * weight, 0.95);
}

void handWristInset(
  inout vec3 color,
  inout float roughness,
  vec2 p,
  float fw,
  float mask,
  float fadeMacro,
  float fadeMid,
  float fadeMicro
) {
  float baseWeight = mask * fadeMacro;
  if (baseWeight <= 0.001) return;

  vec2 q = p - vec2(0.0, 0.46);
  float d = handBoxSdf(q, vec2(0.46, 0.20), 0.055);
  float fill = handFill(d + 0.008, 0.20, fw);
  float seam = handBand(d + 0.006, 0.011, fw);
  float bevel = handBand(d - 0.014, 0.013, fw);
  float ny = q.y / max(length(q), 1e-5);

  vec3 satin = color * 0.92 + vec3(0.014);
  color = mix(color, satin, fill * baseWeight);
  roughness = mix(roughness, 0.34, fill * baseWeight);

  float edgeWeight = mask * fadeMid;
  color = mix(color, color * 0.48, seam * edgeWeight);
  roughness = mix(roughness, 0.76, seam * edgeWeight);
  handMicroEdge(color, roughness, bevel * (0.72 + 0.28 * ny) * edgeWeight, 0.90);

  float microWeight = mask * fadeMicro * fill;
  if (microWeight > 0.001) {
    vec2 tp = p - vec2(0.0, 0.45);
    float triR = 0.060;
    float td = handTriSdf(vec2(tp.x, -tp.y), triR);
    float triIn = handFill(td, triR * 0.57735027, fw);
    float triStamp = handBand(td - 0.005, 0.005, fw);
    float triRim = handBand(td - 0.013, 0.006, fw);

    color = mix(color, color * 0.45, triStamp * microWeight);
    roughness = mix(roughness, 0.72, triStamp * microWeight);
    handMicroEdge(color, roughness, triRim * microWeight, 0.65);

    vec3 gold = vec3(0.76, 0.58, 0.22);
    color = mix(color, gold, triIn * microWeight);
    roughness = mix(roughness, 0.24, triIn * microWeight);
  }
}

void handDetail(inout vec3 color, inout float roughness, vec4 local) {
  local.y = -local.y;
  vec3 ddx = dFdx(local.xyz);
  vec3 ddy = dFdy(local.xyz);
  vec3 fw = max(fwidth(local.xyz), vec3(1e-5));
  float pxStep = max(max(length(ddx), length(ddy)), 1e-6);
  float fwXY = max(max(length(ddx.xy), length(ddy.xy)), 1e-5);

  bool isFinger = abs(local.w - 3.0) < 0.5;
  bool isBack = abs(local.w - 5.0) < 0.5;
  if (!isFinger && !isBack) return;

  vec2 segSize = isFinger
    ? vec2(2.0 * handFingerHalfX, handFingerLenY)
    : vec2(2.0 * handBackHalfX, handBackLenY);
  float segSpan = length(segSize) * 0.70710678;
  float pxPerSeg = segSpan / pxStep;
  if (pxPerSeg <= handMinPx) return;

  float fadeMacro = handFade(pxPerSeg, handMinPx, 12.0);
  float fadeMid = handFade(pxPerSeg, 5.0, 17.0);
  float fadeMicro = handFade(pxPerSeg, 9.0, handMaxPx);

  if (isFinger) {
    vec2 p = local.xy / handFingerHalfX;
    float nz = abs(local.z) / handFingerHalfZ;
    float dorsal = smoothstep(0.18, 0.48, nz);
    float fy = fw.y / handFingerHalfX;
    float fxy = fwXY / handFingerHalfX;

    handSeal(color, roughness, p.y, 0.18, fy, fadeMacro, fadeMicro);
    float ax = abs(local.x);
    float padMask = smoothstep(0.14, 0.24, p.y);
    float flank = smoothstep(0.035, 0.055, ax) * padMask * fadeMacro;
    color *= mix(vec3(1.0), vec3(0.58, 0.46, 0.42), flank);
    roughness = mix(roughness, clamp(roughness + 0.16, 0.26, 0.78), flank * 0.75);
    float shoulder = handBand(ax - 0.030, 0.0035, fw.x) * padMask * fadeMid;
    handMicroEdge(color, roughness, shoulder, 0.55);

    handRibbon(
      color,
      roughness,
      p,
      vec2(0.37, 0.76),
      vec2(0.062, 0.36),
      0.032,
      fxy,
      dorsal,
      fadeMid,
      fadeMicro
    );
    handScrew(color, roughness, p - vec2(-0.68, 1.24), 0.098, 0.52, fxy, dorsal, fadeMicro);
    handScrew(color, roughness, p - vec2(0.68, 1.24), 0.098, -0.61, fxy, dorsal, fadeMicro);
  } else {
    vec2 p = local.xy / handBackHalfX;
    float dorsal = smoothstep(0.132, 0.151, -local.z);
    float plateMask = dorsal * 0.25;
    float fy = fw.y / handBackHalfX;
    float fxy = fwXY / handBackHalfX;

    handSeal(color, roughness, p.y, 0.105, fy, fadeMacro, fadeMicro);
    handWristInset(color, roughness, p, fxy, plateMask, fadeMacro, fadeMid, fadeMicro);
    handRibbon(
      color,
      roughness,
      p,
      vec2(0.50, 1.34),
      vec2(0.052, 0.46),
      0.026,
      fxy,
      plateMask,
      fadeMid,
      fadeMicro
    );
    handScrew(color, roughness, p - vec2(-0.76, 1.68), 0.060, 0.42, fxy, plateMask, fadeMicro);
    handScrew(color, roughness, p - vec2(0.76, 1.68), 0.060, -0.68, fxy, plateMask, fadeMicro);

    float ridgeD = p.y - (0.84 + 0.08 * abs(p.x));
    float ridgeMask = dorsal * (1.0 - smoothstep(0.68, 0.94, abs(p.x)));
    float ridgeValley = handBand(ridgeD, 0.016, fxy) * ridgeMask * fadeMid;
    color = mix(color, color * 0.65, ridgeValley * 0.72);
    roughness = mix(roughness, 0.74, ridgeValley * 0.65);
    float ridgeLip = handBand(ridgeD - 0.022, 0.012, fxy) * ridgeMask * fadeMicro;
    handMicroEdge(color, roughness, ridgeLip, 0.70);

    float gasketZ = smoothstep(-0.152, -0.130, local.z) * (1.0 - smoothstep(-0.114, -0.096, local.z));
    float gasketY = smoothstep(0.270, 0.296, local.y) * (1.0 - smoothstep(0.296, 0.355, local.y));
    float gasketX = 1.0 - smoothstep(0.84, 0.98, abs(p.x));
    float gasket = gasketZ * gasketY * gasketX * fadeMacro;
    color *= mix(1.0, 0.57, gasket);
    roughness = mix(roughness, 0.78, gasket * 0.60);
  }

  roughness = clamp(roughness, 0.04, 0.98);
}
`;

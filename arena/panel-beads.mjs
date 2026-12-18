export const droplets = /* glsl */ `
vec4 bdHash(vec3 p) {
  vec4 q = fract(p.xyzx * vec4(0.1031, 0.1030, 0.0973, 0.1099) + vec4(0.31, 0.17, 0.43, 0.29));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
void bdLayer(
  vec3 p, mat3 rot, float cell, vec2 rLim, float occ,
  vec3 uDir, float sGrav, float rain, float px, inout vec3 gP, inout float cov
) {
  vec3 pL = (rot * p) / cell, uL = rot * uDir, base = floor(pL - 0.5), gL = vec3(0.0);
  float wg = 0.28 * sGrav * sGrav, w2 = wg * (2.0 - wg), kSag = 0.18 * sGrav;
  for (int i = 0; i < 8; i++) {
    vec3 cId = base + vec3(float(i & 1), float((i >> 1) & 1), float((i >> 2) & 1));
    vec4 h = bdHash(cId);
    float onset = h.w / occ + 0.04;
    float grow = smoothstep(onset, onset + 0.24, rain * 1.18);
    if (grow <= 0.001) continue;
    float rSeed = fract(dot(h.xyz, vec3(13.7, 29.3, 47.1)));
    float r = mix(rLim.x, rLim.y, rSeed) * mix(0.5, 1.0, grow);
    float rL = r / cell;
    vec3 d = pL - (cId + 0.15 + 0.7 * h.xyz);
    float du = dot(d, uL);
    vec3 de = d - wg * du * uL;
    float u = dot(de, de) / (rL * rL);
    if (u >= 1.0) continue;
    float aa = smoothstep(0.35, 1.25, r / max(px, 1e-5));
    if (aa <= 0.001) continue;
    float v = 1.0 - u, pxR = px / max(r, 1e-4);
    float a = mix(0.045, 0.22, clamp(pxR * 0.5, 0.0, 1.0));
    float va = v + a, inv = inversesqrt(va), inv3 = inv * inv * inv;
    float fv = v * v * inv3, dfv = v * (0.5 * v + 2.0 * a) * inv3 / va;
    float sag = 1.0 - kSag * (1.0 - wg) * (du / rL);
    float amp = 0.36 * grow * aa;
    vec3 gU = (2.0 / rL) * (d - w2 * du * uL);
    gL -= amp * (sag * dfv * gU + fv * kSag * (1.0 - wg) * uL);
    cov = max(cov, smoothstep(0.0, clamp(1.2 * pxR, 0.03, 0.35), v) * grow * aa);
  }
  gP += gL * rot;
}
void beading(inout vec3 normalView, inout float rough, vec4 panel, vec3 viewPos, float rain, vec3 upVS) {
  vec3 pxV = dFdx(viewPos), pyV = dFdy(viewPos);
  vec3 qx = dFdx(panel.xyz), qy = dFdy(panel.xyz);
  float rAmt = clamp(rain, 0.0, 1.0);
  float mask = smoothstep(0.5, 0.58, panel.w);
  vec3 N = normalize(normalView), U = normalize(upVS);
  float expUp = smoothstep(-0.65, 0.2, dot(N, U));
  float wet = rAmt * mask * expUp;
  float q2 = dot(qx, qx) + dot(qy, qy);
  float dArea = length(pxV) * length(pyV);
  if (wet <= 1e-4 || q2 < 1e-16 || dArea < 1e-12) return;
  vec3 r1 = cross(pyV, N), r2 = cross(N, pxV);
  float nDet = dot(pxV, r1) / dArea;
  float safeInv = nDet / (nDet * nDet + 1e-4) / dArea;
  vec3 uq = (dot(U, r1) * qx + dot(U, r2) * qy) * safeInv;
  float uLen = length(uq);
  vec3 uDir = uLen > 1e-6 ? uq / uLen : vec3(0.0, 1.0, 0.0);
  float sGrav = length(U - N * dot(U, N));
  float px = sqrt(0.5 * q2);
  float scaleV = sqrt((dot(pxV, pxV) + dot(pyV, pyV)) / q2);
  const mat3 M1 = mat3(5.0, 10.0, -10.0, -2.0, 11.0, 10.0, 14.0, -2.0, 5.0) * (1.0 / 15.0);
  const mat3 M2 = mat3(-1.0, 4.0, -8.0, -8.0, -4.0, -1.0, -4.0, 7.0, 4.0) * (1.0 / 9.0);
  vec3 gP = vec3(0.0);
  float cov = 0.0;
  bdLayer(panel.xyz, M1, 0.115, vec2(0.015, 0.024), 0.50, uDir, sGrav, rAmt, px, gP, cov);
  bdLayer(panel.xyz + vec3(7.3, 3.1, 5.9), M2, 0.068, vec2(0.0095, 0.0155), 0.24, uDir, sGrav, rAmt, px, gP, cov);
  rough *= mix(1.0, 0.94, wet);
  if (cov > 1e-4) {
    vec3 gV = (dot(gP, qx) * r1 + dot(gP, qy) * r2) * (safeInv * scaleV);
    float gLen = length(gV);
    if (gLen > 2.2) gV *= 2.2 / gLen;
    normalView = normalize(N - gV * (mask * expUp));
    rough = mix(rough, min(rough, 0.04), clamp(cov * mask * expUp, 0.0, 1.0));
  }
}
`;

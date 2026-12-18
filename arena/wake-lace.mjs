export const lace = `
varying vec2 paper;
uniform vec2 wind;
void main() {
  float pulse = clamp(shape.z, 0.0, 1.0);
  float yDist = abs(shape.y);
  float xDist = abs(shape.x);
  float edgeY = 1.0 - smoothstep(0.78, 1.0, yDist);
  float edgeX = mix(1.0 - smoothstep(0.68, 1.0, xDist), 1.0, pulse);
  float hardMask = edgeY * edgeX;

  float wLen = length(wind);
  vec2 wDir = wLen > 1e-4 ? wind / wLen : vec2(1.0, 0.0);

  vec2 dpDx = dFdx(paper);
  vec2 dpDy = dFdy(paper);
  vec2 fwPaper = fwidth(paper);
  float pxPaper = max(max(fwPaper.x, fwPaper.y), 1e-6);
  vec2 jx = dpDx / pxPaper;
  vec2 jy = dpDy / pxPaper;
  float det = jx.x * jy.y - jx.y * jy.x;
  float ja = dot(jx, jx);
  float jb = dot(jy, jy);
  float jc = dot(jx, jy);
  float jTr = ja + jb;
  float jDisc = sqrt(max((ja - jb) * (ja - jb) + 4.0 * jc * jc, 0.0));
  float footMax = pxPaper * sqrt(0.5 * (jTr + jDisc));
  float pxCm = footMax * 500.0;

  vec2 dsy = vec2(dFdx(shape.y), dFdy(shape.y));
  float syScale = max(fwidth(shape.y), 1e-6);
  vec2 nsy = dsy / syScale;
  vec2 gradY = vec2(nsy.x * jy.y - nsy.y * jx.y, jx.x * nsy.y - jy.x * nsy.x);
  float g2Len = dot(gradY, gradY);
  vec2 acrossDir = (abs(det) > 1e-4 && g2Len > 1e-6)
    ? normalize(gradY * (det > 0.0 ? 1.0 : -1.0))
    : wDir;
  vec2 alongDir = vec2(-acrossDir.y, acrossDir.x);
  float windAlong = dot(wDir, alongDir);

  float wake = clamp(0.55 - 0.55 * shape.y, 0.0, 1.0);
  float crest = clamp(shape.w * 2.5 + 0.5, 0.0, 1.0);

  vec2 pAniso = paper;
  float tSlow = fract(clock * 0.031) * 6.2831853;
  float tMed  = fract(clock * 0.067) * 6.2831853;
  float tFast = fract(clock * 0.139) * 6.2831853;

  float g0 = (texture2D(grain, pAniso * 0.62).r - 0.5) * 5.0;
  float g1 = (texture2D(grain, (mat2(0.766, -0.643, 0.643, 0.766) * pAniso) * 1.13 + vec2(0.37, 0.71)).r - 0.5) * 5.0;

  float cS = cos(tSlow);
  float sS = sin(tSlow);
  vec2 eddy = vec2(g0 * cS - g1 * sS, g0 * sS + g1 * cS);

  float tearAmp = mix(0.028, 0.072, wake) * (0.75 + 0.25 * power);
  vec2 pSwirl = paper
    + acrossDir * (eddy.x * tearAmp - 0.022 * abs(eddy.y) * wake)
    + alongDir * ((eddy.y + 0.48 * eddy.x * (0.6 * windAlong + 0.4 * g0)) * tearAmp * 0.85);
  vec2 pSwirlAniso = pSwirl;

  float g2 = (texture2D(grain, (mat2(0.866, -0.5, 0.5, 0.866) * pSwirlAniso) * 2.85).r - 0.5) * 5.0;
  float g3 = (texture2D(grain, (mat2(-0.342, -0.940, 0.940, -0.342) * pSwirlAniso) * 4.35 + vec2(0.19, 0.63)).r - 0.5) * 5.0;

  float cM = cos(tMed + 0.85 * g0);
  float sM = sin(tMed + 0.85 * g0);
  float fA = g2 * cM - g3 * sM;
  float fB = g2 * sM + g3 * cM;

  float bias = 0.22 * g1;
  float u0 = fA + bias;
  float u1 = -0.5 * fA + 0.8660254 * fB - 0.5 * bias;
  float u2 = -0.5 * fA - 0.8660254 * fB - 0.5 * bias;
  float m1 = max(u0, max(u1, u2));
  float m2 = max(min(u0, u1), min(max(u0, u1), u2));
  float m3 = min(u0, min(u1, u2));
  float cellGap = m1 - m2;
  float nodeBoost = 1.0 - smoothstep(0.05, 0.55, m1 - m3);

  vec2 pFine = pSwirlAniso + vec2(fA, fB) * 0.016;
  float g4 = (texture2D(grain, (mat2(0.574, -0.819, 0.819, 0.574) * pFine) * 14.5 + vec2(0.53, 0.29)).r - 0.5) * 5.0;

  float leadFade = 1.0 - smoothstep(0.25, 1.0, shape.y);
  float trailFade = smoothstep(-1.0, 0.30, shape.y);
  float coreBand = sqrt(leadFade) * trailFade * sqrt(trailFade);
  float sideTaper = mix(1.0 - smoothstep(0.15, 1.0, xDist), 1.0, pulse);

  float rib = 0.55 * eddy.x + 0.45 * fA;
  float barb = 0.60 * fB + 0.40 * g4;
  float pinnate = rib * mix(0.32, 0.58, wake) + barb * mix(0.20, 0.36, wake);
  float curBoost = clamp(shape.w * 2.2, -0.35, 0.45);
  float radial = length(vec2(xDist * 1.18, (shape.y + 0.08) * 1.06)) + 0.26 * eddy.x + 0.16 * g1;
  float organicMask = mix(1.0 - smoothstep(0.42, 0.90, radial), 1.0, pulse) * (1.0 - smoothstep(0.68, 1.0, yDist));
  float budget = clamp((power * (1.16 + 0.36 * curBoost) * coreBand * sideTaper + pinnate * power * hardMask * 0.62) * organicMask, 0.0, 1.0);

  float fineLod = 1.0 - smoothstep(1.8, 7.5, pxCm);
  float wallWidth = mix(0.035, 0.24, budget) + 0.11 * nodeBoost * budget;
  float cellMod = max(cellGap - 0.055 * g4 * fineLod, 0.0);
  float aaCell = max(fwidth(cellGap) * 1.15, 0.028);
  float energyKeep = wallWidth / max(wallWidth, aaCell);
  float primaryLace = (1.0 - smoothstep(max(wallWidth - aaCell, 0.0), wallWidth + aaCell, cellMod)) * mix(energyKeep, 1.0, 0.35);

  float subW = mix(0.05, 0.22, budget);
  float aaSub = max(fwidth(g4) * 1.15, 0.05);
  float subEnergy = subW / max(subW, aaSub);
  float subWall = (1.0 - smoothstep(max(subW - aaSub, 0.0), subW + aaSub, abs(g4))) * mix(subEnergy, 1.0, 0.25);
  float nearWall = 1.0 - smoothstep(0.08, 0.62, cellGap);
  float subLace = subWall * nearWall * mix(0.35, 1.0, fineLod) * smoothstep(0.08, 0.55, budget);

  float bubbleLod = 1.0 - smoothstep(0.55, 2.2, pxCm);
  float bubbleMask = 0.0;
  if (bubbleLod > 0.001) {
    vec2 q = mod(pFine, 1.0) * 115.0;
    vec2 qS = q - 0.5;
    vec2 bBase = floor(qS);
    vec2 bFrac = qS - bBase;
    float bHit = 0.0;
    float aaB = max(pxCm * 0.23, 0.025);
    for (int iy = 0; iy < 2; iy++) {
      for (int ix = 0; ix < 2; ix++) {
        vec2 o = vec2(float(ix), float(iy));
        vec2 cid = mod(bBase + o, 115.0);
        vec3 h3 = fract(vec3(cid.xyx) * vec3(0.1031, 0.1030, 0.0973));
        h3 += dot(h3, h3.yzx + 33.33);
        vec3 rnd = fract((h3.xxy + h3.yzz) * h3.zyx);
        vec2 cPos = o + (rnd.xy - 0.5) * 0.44;
        float pulseR = 0.62 + 0.38 * sin(tFast + rnd.z * 6.2831853);
        float rad = (0.16 + 0.24 * rnd.z) * pulseR;
        float d = length(bFrac - cPos);
        float cap = 1.0 - smoothstep(rad - aaB, rad + aaB, d);
        float rim = smoothstep(rad * 0.35, rad * 0.85, d) * cap;
        bHit = max(bHit, cap * (0.65 + 0.35 * rim));
      }
    }
    bubbleMask = bHit;
  }

  float froth = mix(0.22 + 0.14 * g4 * fineLod, bubbleMask, bubbleLod);
  float crestFroth = smoothstep(0.35, 0.95, crest) * smoothstep(-0.25, 0.45, shape.y) * smoothstep(0.35, 0.90, budget);
  float bubblePresence = clamp(primaryLace * 0.85 + nodeBoost * nearWall * 0.55 + subLace * 0.45 + crestFroth * 0.65, 0.0, 1.0);
  float bubbles = froth * bubblePresence * smoothstep(0.06, 0.42, budget);

  float veil = smoothstep(0.05, 0.63, budget + 0.10 * g1) * (0.17 + 0.14 * nearWall) * (0.65 + 0.35 * crest);

  float troughShade = smoothstep(-0.26, 0.16, shape.w);
  float underCrest = (1.0 - smoothstep(-0.35, 0.45, shape.y)) * (1.0 - smoothstep(-0.22, 0.05, shape.w));
  float macroLight = mix(0.38, 1.0, troughShade) * (1.0 - 0.28 * underCrest);

  float surfaceLift = clamp(0.82*budget+primaryLace * 0.69 + subLace * 0.35 + bubbles * 0.85 + nodeBoost * primaryLace * 0.25, 0.0, 1.0);
  vec3 foamTint = mix(vec3(0.36, 0.52, 0.62), vec3(0.84, 0.90, 0.94), smoothstep(0.0, 0.65, surfaceLift));
  foamTint = mix(foamTint, vec3(1.04, 1.05, 1.06), smoothstep(0.25, 0.90, bubbles));
  vec3 troughTint = mix(vec3(0.42, 0.56, 0.66), vec3(1.0), macroLight);
  vec3 rgb = whitewater * foamTint * troughTint;

  float laceAlpha = clamp(primaryLace * 0.78 + subLace * 0.48 + bubbles * 0.68, 0.0, 0.92);
  float alpha = 1.0 - (1.0 - veil) * (1.0 - laceAlpha);
  alpha *= smoothstep(0.0, 0.14, power) * hardMask * organicMask;
  alpha *= smoothstep(0.011, 0.15, budget + 0.12 * primaryLace);
  alpha = clamp(alpha, 0.0, mix(0.76, 0.92, pulse));

  gl_FragColor = vec4(rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

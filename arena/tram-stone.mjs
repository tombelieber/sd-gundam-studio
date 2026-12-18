const RWS_VERT_COMMON = `#include <common>
attribute vec3 masonry;
varying vec3 vRwsMasonry;
varying vec4 vRwsPosDist;
varying vec3 vRwsNrm;`;

const RWS_VERT_PROJECT = `#include <project_vertex>
vRwsMasonry = masonry;
vRwsPosDist = vec4(position, length(mvPosition.xyz));
#ifdef FLAT_SHADED
vRwsNrm = vec3(0.0, 1.0, 0.0);
#else
vRwsNrm = normal;
#endif`;

const RWS_FRAG_COMMON = `#include <common>
uniform float uTrackFinish;
varying vec3 vRwsMasonry;
varying vec4 vRwsPosDist;
varying vec3 vRwsNrm;

#if defined(GL_OES_standard_derivatives) || __VERSION__ >= 300
#define RWS_FW1(x) fwidth(x)
#define RWS_FW3(x) fwidth(x)
#else
#define RWS_FW1(x) max(vRwsPosDist.w * 0.0014, 1e-4)
#define RWS_FW3(x) vec3(max(vRwsPosDist.w * 0.0014, 1e-4))
#endif

float rwsHash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float rwsHash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float rwsNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(rwsHash12(i), rwsHash12(i + vec2(1.0, 0.0)), u.x),
    mix(rwsHash12(i + vec2(0.0, 1.0)), rwsHash12(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float rwsNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n00 = mix(rwsHash13(i), rwsHash13(i + vec3(1.0, 0.0, 0.0)), u.x);
  float n10 = mix(rwsHash13(i + vec3(0.0, 1.0, 0.0)), rwsHash13(i + vec3(1.0, 1.0, 0.0)), u.x);
  float n01 = mix(rwsHash13(i + vec3(0.0, 0.0, 1.0)), rwsHash13(i + vec3(1.0, 0.0, 1.0)), u.x);
  float n11 = mix(rwsHash13(i + vec3(0.0, 1.0, 1.0)), rwsHash13(i + vec3(1.0, 1.0, 1.0)), u.x);
  return mix(mix(n00, n10, u.y), mix(n01, n11, u.y), u.z);
}

vec3 rwsLin(vec3 c) {
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}

float rwsBandAA(float d, float hw, float fw) {
  float f = max(fw, 1e-4);
  return clamp((min(d + 0.5 * f, hw) - max(d - 0.5 * f, -hw)) / f, 0.0, 1.0);
}

float rwsPulseI(float t, float a) {
  return a * floor(t) + min(fract(t), a);
}

float rwsPulseAA(float u, float a, float fw) {
  float f = max(fw, 1e-4);
  float t = fract(u + 0.5 * a);
  return clamp((rwsPulseI(t + 0.5 * f, a) - rwsPulseI(t - 0.5 * f, a)) / f, 0.0, 1.0);
}

float rwsRowY(float r) {
  return r * 0.0945 + (rwsHash12(vec2(r, 7.13)) - 0.5) * 0.0194;
}

float rwsColX(float c, float r) {
  return c * 0.26 + (rwsHash12(vec2(c, r * 1.37 + 3.1)) - 0.5) * 0.06;
}`;

const RWS_FRAG_COLOR = `#include <color_fragment>
{
  if (uTrackFinish > 0.01) {
    float rwsS = vRwsMasonry.x;
    float rwsT = vRwsMasonry.y;
    vec3 rwsW = vRwsPosDist.xyz;
    float rwsDist = vRwsPosDist.w;
    float rwsFwS = max(RWS_FW1(rwsS), 1e-4);
    float rwsFwT = max(RWS_FW1(rwsT), 1e-4);
    vec3 rwsFwW = max(RWS_FW3(rwsW), vec3(1e-4));
    float rwsFwMax = max(rwsFwS, rwsFwT);
    float rwsCls = floor(vRwsMasonry.z + 0.5);

    if (rwsCls > 0.5) {
      float rwsFin = clamp(uTrackFinish, 0.0, 1.0);
      float rwsBroad = smoothstep(0.0, 0.35, rwsFin);
      float rwsNear = (1.0 - smoothstep(23.0, 35.0, rwsDist)) * smoothstep(0.08, 0.55, rwsFin);
      float rwsMicro = (1.0 - smoothstep(14.0, 30.0, rwsDist)) * smoothstep(0.28, 0.85, rwsFin);
      vec3 rwsN = normalize(vRwsNrm + vec3(0.0, 1e-6, 0.0)) * (gl_FrontFacing ? 1.0 : -1.0);
      float rwsWVar = rwsNoise3(rwsW * 0.27 + vec3(1.7, 3.1, 2.3));
      vec3 rwsBase = diffuseColor.rgb;
      vec3 rwsCol = rwsBase;
      vec3 rwsMossC = rwsLin(vec3(0.18, 0.25, 0.13));
      vec3 rwsRustC = rwsLin(vec3(0.27, 0.14, 0.08));
      vec3 rwsDirtC = rwsLin(vec3(0.17, 0.16, 0.14));
      float rwsStoneRef = dot(rwsLin(vec3(0.36, 0.39, 0.38)), vec3(0.3, 0.59, 0.11));
      float rwsConcRef = dot(rwsLin(vec3(0.48, 0.48, 0.46)), vec3(0.3, 0.59, 0.11));

      if (rwsCls < 1.5) {
        float rwsStLum = clamp(dot(rwsBase, vec3(0.3, 0.59, 0.11)) / rwsStoneRef, 0.45, 1.65);
        float rwsStrkA = rwsNoise2(vec2(rwsS * 0.44 + rwsWVar * 0.4, rwsT * 0.12));
        float rwsStrkB = rwsNoise2(vec2(rwsS * 1.55 + 4.1, rwsT * 0.24 + 1.3));
        float rwsStreak = smoothstep(0.46, 0.84, rwsStrkA * 0.65 + rwsStrkB * 0.35);
        float rwsWet = rwsStreak * (0.35 + 0.65 * smoothstep(0.0, 0.9, rwsT));
        float rwsToe = smoothstep(0.95, 2.08, rwsT);
        float rwsSill = 1.0 - smoothstep(0.0, 0.22, rwsT);
        float rwsMoss = clamp(
          (rwsStreak * 0.62 + rwsToe * 0.45 + rwsSill * 0.28 + max(rwsN.y, 0.0) * 0.22) *
            smoothstep(0.30, 0.78, rwsWVar + rwsStrkA * 0.35 - 0.12),
          0.0,
          0.78
        );

        rwsCol *= mix(vec3(0.95, 1.01, 0.99), vec3(1.04, 1.00, 0.94), rwsWVar);
        rwsCol *= mix(1.0, 0.68, rwsWet * 0.75 * rwsBroad);
        rwsCol *= mix(1.0, 0.52, rwsToe * rwsBroad);
        rwsCol = mix(rwsCol, rwsDirtC * rwsStLum, rwsSill * 0.26 * rwsBroad);

        if (rwsDist < 35.0) {
          float rwsR0 = floor(rwsT / 0.0945);
          float rwsRY0 = rwsRowY(rwsR0);
          float rwsRY1 = rwsRowY(rwsR0 + 1.0);
          float rwsRow = rwsR0 + step(rwsRY1, rwsT) - step(rwsT, rwsRY0);
          float rwsY0 = rwsRowY(rwsRow);
          float rwsY1 = rwsRowY(rwsRow + 1.0);
          float rwsRH = max(rwsY1 - rwsY0, 0.06);

          float rwsROff = (mod(rwsRow, 2.0) * 0.5 + (rwsHash12(vec2(rwsRow, 19.7)) - 0.5) * 0.22) * 0.26;
          float rwsSR = rwsS + rwsROff;
          float rwsC0 = floor(rwsSR / 0.26);
          float rwsCX0 = rwsColX(rwsC0, rwsRow);
          float rwsCX1 = rwsColX(rwsC0 + 1.0, rwsRow);
          float rwsColI = rwsC0 + step(rwsCX1, rwsSR) - step(rwsSR, rwsCX0);
          float rwsX0 = rwsColX(rwsColI, rwsRow);
          float rwsX1 = rwsColX(rwsColI + 1.0, rwsRow);
          float rwsCW = max(rwsX1 - rwsX0, 0.16);

          float rwsTopD = rwsT - rwsY0;
          float rwsBotD = rwsY1 - rwsT;
          float rwsDH = min(rwsTopD, rwsBotD);
          float rwsDV = min(rwsSR - rwsX0, rwsX1 - rwsSR);
          float rwsMH = mix(rwsBandAA(rwsDH, 0.0028, rwsFwT), 0.0056 / rwsRH, smoothstep(0.35 * rwsRH, 0.9 * rwsRH, rwsFwT));
          float rwsMV = mix(rwsBandAA(rwsDV, 0.0028, rwsFwS), 0.0056 / rwsCW, smoothstep(0.35 * rwsCW, 0.9 * rwsCW, rwsFwS));
          float rwsMort = max(rwsMH, rwsMV);

          float rwsBVis = rwsNear * (1.0 - smoothstep(0.18, 0.65, max(rwsFwS / 0.26, rwsFwT / 0.0945)));
          float rwsBH1 = rwsHash12(vec2(rwsColI, rwsRow) + 11.3);
          float rwsBH2 = rwsHash12(vec2(rwsColI, rwsRow) + 47.9);
          vec3 rwsBTint = mix(vec3(0.92, 1.03, 1.00), vec3(1.09, 1.01, 0.90), rwsBH2) * mix(0.84, 1.15, rwsBH1);
          rwsCol *= mix(vec3(1.0), rwsBTint, rwsBVis);

          float rwsBevFade = rwsNear * (1.0 - smoothstep(0.008, 0.036, rwsFwT)) * (1.0 - rwsMort);
          float rwsBevH = rwsBandAA(rwsTopD - 0.0066, 0.0038, rwsFwT) * rwsBevFade;
          float rwsBevL = rwsBandAA(rwsBotD - 0.0060, 0.0032, rwsFwT) * rwsBevFade;
          rwsCol *= 1.0 + 0.24 * rwsBevH - 0.16 * rwsBevL;

          float rwsSpkF = rwsMicro / (1.0 + 42.0 * rwsFwMax);
          float rwsSpk = (rwsNoise2(vec2(rwsS, rwsT) * 58.0 + rwsBH1 * 9.0) - 0.5) * 0.16 * rwsSpkF;
          rwsCol *= 1.0 + rwsSpk;

          float rwsMortW = rwsMort * rwsNear;
          rwsCol = mix(rwsCol, rwsDirtC * rwsStLum * 0.42, rwsMortW * 0.85);
          rwsMoss = clamp(rwsMoss + rwsMortW * (0.28 * rwsStreak + 0.22 * rwsToe), 0.0, 0.85);
        }

        rwsCol = mix(rwsCol, rwsMossC * rwsStLum, rwsMoss * 0.68 * rwsBroad);
      } else if (rwsCls < 2.5) {
        float rwsCLum = clamp(dot(rwsBase, vec3(0.3, 0.59, 0.11)) / rwsConcRef, 0.45, 1.65);
        float rwsDRail = abs(abs(rwsT) - 0.1594);
        float rwsRMod = 0.72 + 0.28 * rwsNoise2(vec2(rwsS * 0.34, sign(rwsT) * 2.3 + 1.1));
        float rwsRBand = exp(-rwsDRail * rwsDRail * 1150.0) * rwsRMod;
        float rwsRCore = rwsBandAA(rwsDRail, 0.014, rwsFwT);
        float rwsCtr = exp(-rwsT * rwsT * 1400.0) * (0.65 + 0.35 * rwsNoise2(vec2(rwsS * 0.28, 7.2)));
        float rwsEdge = smoothstep(0.245, 0.33, abs(rwsT));

        rwsCol *= mix(vec3(0.97, 0.99, 1.00), vec3(1.03, 1.00, 0.96), rwsWVar);
        rwsCol = mix(rwsCol, rwsRustC * rwsCLum * 0.95, rwsRBand * 0.38 * rwsBroad);
        rwsCol *= mix(1.0, 0.66, rwsRCore * 0.65 * rwsBroad);
        rwsCol *= mix(1.0, 0.84, rwsCtr * 0.55 * rwsBroad);
        rwsCol = mix(rwsCol, mix(rwsDirtC, rwsMossC, 0.42 * rwsWVar) * rwsCLum, rwsEdge * 0.42 * rwsBroad);

        if (rwsDist < 35.0) {
          float rwsPanU = rwsS / 0.48;
          float rwsPanI = floor(rwsPanU);
          float rwsPVis = rwsNear * (1.0 - smoothstep(0.18, 0.6, rwsFwS / 0.48));
          float rwsPSeam = rwsPulseAA(rwsPanU, 0.0065 / 0.48, rwsFwS / 0.48);
          float rwsPGrime = rwsPulseAA(rwsPanU, 0.044 / 0.48, rwsFwS / 0.48);
          float rwsPBev = rwsPulseAA(rwsPanU - 0.0055 / 0.48, 0.004 / 0.48, rwsFwS / 0.48) * (1.0 - rwsPSeam);
          float rwsPTone = mix(0.955, 1.045, rwsHash12(vec2(rwsPanI, 5.7)));
          rwsCol *= mix(1.0, rwsPTone, rwsPVis);
          rwsCol *= 1.0 - 0.16 * rwsPGrime * rwsNear + 0.10 * rwsPBev * rwsNear;
          rwsCol = mix(rwsCol, rwsDirtC * rwsCLum * 0.46, rwsPSeam * 0.82 * rwsNear);

          float rwsCurb = rwsBandAA(abs(rwsT) - 0.292, 0.0042, rwsFwT) * rwsNear;
          rwsCol *= 1.0 - 0.34 * rwsCurb;

          float rwsChFade = rwsNear * (1.0 - smoothstep(0.18, 0.52, max(rwsFwS / 0.12, rwsFwT / 0.048)));
          float rwsChS = (fract((rwsS + 0.06) / 0.12) - 0.5) * 0.12;
          float rwsChair = rwsBandAA(rwsChS, 0.017, rwsFwS) * rwsBandAA(rwsDRail, 0.024, rwsFwT) * (1.0 - rwsPSeam) * rwsChFade;
          float rwsBolt = rwsBandAA(rwsChS, 0.0045, rwsFwS) * rwsBandAA(abs(rwsDRail - 0.017), 0.0045, rwsFwT) * rwsChFade;
          rwsCol = mix(rwsCol, rwsRustC * rwsCLum * 0.72, rwsChair * 0.45);
          rwsCol *= 1.0 - 0.38 * rwsBolt;

          float rwsCovS = (fract((rwsS - 1.68) / 3.84) - 0.5) * 3.84;
          float rwsCovOut = rwsBandAA(rwsCovS, 0.074, rwsFwS) * rwsBandAA(rwsT, 0.062, rwsFwT);
          float rwsCovIn = rwsBandAA(rwsCovS, 0.064, rwsFwS) * rwsBandAA(rwsT, 0.052, rwsFwT);
          float rwsCovRim = max(rwsCovOut - rwsCovIn, 0.0) * rwsNear;
          float rwsCovRib = rwsPulseAA((rwsCovS + rwsT) * 42.0, 0.26, rwsFwMax * 42.0) * rwsMicro;
          vec3 rwsIronC = rwsLin(vec3(0.31, 0.32, 0.33)) * rwsCLum * (0.94 + 0.14 * rwsCovRib);
          rwsCol = mix(rwsCol, rwsIronC, rwsCovIn * rwsNear);
          rwsCol = mix(rwsCol, rwsDirtC * rwsCLum * 0.38, rwsCovRim * 0.85);

          float rwsGrnF = rwsMicro / (1.0 + 38.0 * rwsFwMax);
          rwsCol *= 1.0 + (rwsNoise2(vec2(rwsS, rwsT) * 46.0) - 0.5) * 0.08 * rwsGrnF;
        }

        float rwsCan1 = rwsNoise2(rwsW.xz * 0.19 + vec2(rwsW.y * 0.06, -rwsW.y * 0.05));
        float rwsCan2 = rwsNoise2(rwsW.xz * 0.47 + vec2(-rwsW.y * 0.11, rwsW.y * 0.09) + 5.3);
        float rwsCan = smoothstep(0.22, 0.78, rwsCan1 * 0.65 + rwsCan2 * 0.35);
        rwsCol *= mix(1.0, mix(0.78, 1.06, rwsCan), rwsBroad);
      } else if (rwsCls < 3.5) {
        float rwsFLum = clamp(dot(rwsBase, vec3(0.3, 0.59, 0.11)) / rwsConcRef, 0.45, 1.65);
        float rwsExp = rwsPulseAA(rwsS / 4.8, 0.015 / 4.8, rwsFwS / 4.8);
        float rwsExpD = rwsPulseAA(rwsS / 4.8, 0.17 / 4.8, rwsFwS / 4.8);
        float rwsPinch = rwsBandAA(rwsT - 0.058, 0.008, rwsFwT);
        float rwsLip = (1.0 - smoothstep(0.032, 0.050, rwsT)) * smoothstep(0.0, 0.015, rwsT);
        float rwsDrip = smoothstep(0.055, 0.085, rwsT) * (1.0 - smoothstep(0.11, 0.27, rwsT));
        float rwsFStrk = smoothstep(0.45, 0.84, rwsNoise2(vec2(rwsS * 0.52 + rwsWVar * 0.35, rwsT * 0.14)));
        float rwsFToe = smoothstep(1.15, 2.08, rwsT);
        float rwsFRust = smoothstep(1.42, 2.08, rwsT) * smoothstep(0.30, 0.78, rwsNoise2(vec2(rwsS * 0.68, 3.7)) + rwsExpD * 0.45);
        float rwsFMoss = clamp((rwsFStrk * 0.50 + rwsFToe * 0.42 + rwsDrip * 0.26) * smoothstep(0.38, 0.80, rwsWVar + rwsFStrk * 0.28), 0.0, 0.65);

        rwsCol *= mix(vec3(0.97, 0.99, 1.00), vec3(1.03, 1.00, 0.95), rwsWVar);
        rwsCol *= 1.0 + 0.12 * rwsLip * rwsBroad;
        rwsCol *= mix(1.0, 0.56, rwsPinch * 0.82 * rwsBroad);
        rwsCol *= mix(1.0, 0.76, (rwsDrip * 0.65 + rwsFStrk * 0.55) * rwsBroad);
        rwsCol = mix(rwsCol, rwsDirtC * rwsFLum * 0.72, rwsExpD * (0.28 + 0.42 * smoothstep(0.0, 1.2, rwsT)) * rwsBroad);
        rwsCol = mix(rwsCol, rwsDirtC * rwsFLum * 0.36, rwsExp * 0.85 * rwsBroad);
        rwsCol *= mix(1.0, 0.60, rwsFToe * rwsBroad);

        if (rwsDist < 35.0) {
          float rwsLift = rwsPulseAA(rwsT / 0.42, 0.0045 / 0.42, rwsFwT / 0.42);
          float rwsLiftB = rwsPulseAA((rwsT - 0.0055) / 0.42, 0.0038 / 0.42, rwsFwT / 0.42) * (1.0 - rwsLift);
          float rwsFVert = rwsPulseAA(rwsS / 0.96, 0.0045 / 0.96, rwsFwS / 0.96);
          float rwsFVis = rwsNear * (1.0 - smoothstep(0.20, 0.65, max(rwsFwS / 0.96, rwsFwT / 0.42)));
          vec2 rwsFId = vec2(floor(rwsS / 0.96), floor(rwsT / 0.42));
          rwsCol *= mix(1.0, mix(0.955, 1.045, rwsHash12(rwsFId + 2.9)), rwsFVis);
          rwsCol *= 1.0 + 0.09 * rwsLiftB * rwsNear;
          rwsCol = mix(rwsCol, rwsDirtC * rwsFLum * 0.54, max(rwsLift, rwsFVert) * 0.68 * rwsNear);

          vec2 rwsTieP = vec2((fract(rwsS / 0.48) - 0.5) * 0.48, (fract(rwsT / 0.21) - 0.5) * 0.21);
          float rwsTieMask = smoothstep(0.09, 0.14, rwsT) * rwsNear;
          float rwsTie = (1.0 - smoothstep(max(0.0085 - 0.7 * rwsFwMax, 0.0), 0.0085 + 0.7 * rwsFwMax, length(rwsTieP))) *
            clamp(0.017 / max(rwsFwMax, 0.017), 0.0, 1.0) * rwsTieMask;
          float rwsTieW = rwsBandAA(rwsTieP.x, 0.0065, rwsFwS) *
            smoothstep(0.0, 0.010, rwsTieP.y) * (1.0 - smoothstep(0.010, 0.068, rwsTieP.y)) * rwsTieMask;
          rwsCol = mix(rwsCol, rwsDirtC * rwsFLum * 0.28, rwsTie * 0.88);
          rwsCol = mix(rwsCol, rwsRustC * rwsFLum * 0.82, rwsTieW * 0.34);

          float rwsFGrn = rwsMicro / (1.0 + 38.0 * rwsFwMax);
          rwsCol *= 1.0 + (rwsNoise2(vec2(rwsS, rwsT) * 44.0) - 0.5) * 0.07 * rwsFGrn;
        }

        rwsCol = mix(rwsCol, rwsRustC * rwsFLum * 0.82, rwsFRust * 0.58 * rwsBroad);
        rwsCol = mix(rwsCol, rwsMossC * rwsFLum, rwsFMoss * 0.58 * rwsBroad);
      } else {
        float rwsROff = abs(abs(rwsT) - 0.1594);
        vec3 rwsView = normalize(cameraPosition - rwsW + vec3(0.0, 1e-6, 0.0));
        vec3 rwsHVec = normalize(rwsView + normalize(vec3(0.22, 0.94, 0.26)));
        float rwsNdotH = max(dot(rwsN, rwsHVec), 0.0);
        float rwsNdotV = abs(dot(rwsN, rwsView));
        float rwsRLum = clamp(dot(rwsBase, vec3(0.3, 0.59, 0.11)) / rwsConcRef, 0.55, 1.65);

        float rwsRustN = 0.65 + 0.35 * rwsNoise2(vec2(rwsS * 1.15, rwsT * 26.0));
        float rwsBaseR = clamp(
          (smoothstep(0.0045, 0.0145, rwsROff) + (1.0 - smoothstep(0.35, 0.85, abs(rwsN.y))) * 0.85) * rwsRustN,
          0.0,
          1.0
        );
        float rwsCrown = 1.0 - smoothstep(0.002, 0.009, rwsROff);
        float rwsEdgeB = rwsBandAA(rwsROff - 0.0038, 0.0022, rwsFwT);

        vec3 rwsSteelC = rwsLin(vec3(0.50, 0.52, 0.54)) * rwsRLum;
        rwsCol = mix(rwsBase, rwsSteelC, 0.68 * rwsBroad);

        float rwsRub = 0.0;
        if (rwsDist < 35.0) {
          float rwsBrushF = rwsMicro / (1.0 + 180.0 * rwsFwT);
          rwsRub = (rwsNoise2(vec2(rwsS * 1.6, rwsT * 240.0)) - 0.5) * 0.22 * rwsBrushF;
          float rwsWeld = rwsPulseAA(rwsS / 3.84, 0.012 / 3.84, rwsFwS / 3.84) * rwsNear;
          rwsCol *= 1.0 + rwsRub - 0.18 * rwsWeld;
        }

        float rwsFres = pow(1.0 - rwsNdotV, 2.4);
        float rwsSpec = pow(rwsNdotH, 14.0);
        float rwsAniso = clamp((rwsSpec * 0.72 + rwsFres * 0.55) * (0.45 + 0.55 * max(rwsCrown, rwsEdgeB)) * (1.0 - rwsBaseR * 0.85), 0.0, 1.0);
        rwsCol += rwsLin(vec3(0.54, 0.56, 0.59)) * rwsAniso * 0.62 * rwsBroad;
        rwsCol = mix(rwsCol, rwsRustC * rwsRLum * 0.68, rwsBaseR * 0.82 * rwsBroad);

        float rwsCan4 = smoothstep(0.22, 0.78, rwsNoise2(rwsW.xz * 0.19 + vec2(rwsW.y * 0.06, -rwsW.y * 0.05)));
        rwsCol *= mix(1.0, mix(0.86, 1.04, rwsCan4), rwsBroad);
      }

      diffuseColor.rgb = max(rwsCol, vec3(0.0));
    }
  }
}`;

export function railwayStone(material) {
  const uTrackFinish = { value: 1 };
  const prevCompile = material.onBeforeCompile;
  const protoKey = Object.getPrototypeOf(material)?.customProgramCacheKey;
  const prevKey = material.customProgramCacheKey;

  material.customProgramCacheKey = () =>
    prevKey && prevKey !== protoKey
      ? `${prevKey.call(material)}|railwayStone_v1`
      : 'railwayStone_v1';

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(material, shader, renderer);
    shader.uniforms.uTrackFinish = uTrackFinish;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', RWS_VERT_COMMON)
      .replace('#include <project_vertex>', RWS_VERT_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', RWS_FRAG_COMMON)
      .replace('#include <color_fragment>', RWS_FRAG_COLOR);
  };

  material.needsUpdate = true;
  return uTrackFinish;
}

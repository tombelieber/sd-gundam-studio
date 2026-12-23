import { tslLocalFn } from './tsl-local-fn.mjs'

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
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null;
  if (rt) {
    const { TSL } = rt;
    const protoKey = Object.getPrototypeOf(material)?.customProgramCacheKey;
    const prevKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () =>
      prevKey && prevKey !== protoKey ? `${prevKey.call(material)}|railwayStone_v1` : 'railwayStone_v1';
    const uFin = TSL.uniform(uTrackFinish.value);
    uFin.onUpdate(() => { uFin.value = uTrackFinish.value; return uFin.value }, TSL.NodeUpdateType.OBJECT);
    const vM = TSL.attribute('masonry', 'vec3').toVarying('vRwsMasonry');
    const vP = TSL.positionGeometry.toVarying('vRwsPos');
    const vD = TSL.length(TSL.positionView).toVarying('vRwsDist');
    const vN = TSL.normalGeometry.toVarying('vRwsNrm');
    const h12 = TSL.Fn(([p]) => { const q = TSL.fract(p.xyx.mul(0.1031)).toVar(); q.addAssign(TSL.dot(q, q.yzx.add(33.33))); return TSL.fract(q.x.add(q.y).mul(q.z)); }).setLayout({ name: 'rwsH12', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
    const h13 = TSL.Fn(([p]) => { const q = TSL.fract(p.mul(0.1031)).toVar(); q.addAssign(TSL.dot(q, q.zyx.add(31.32))); return TSL.fract(q.x.add(q.y).mul(q.z)); }).setLayout({ name: 'rwsH13', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] });
    const n2 = TSL.Fn(([p]) => { const i = TSL.floor(p), f = TSL.fract(p), u = f.mul(f).mul(TSL.float(3).sub(f.mul(2))); return TSL.mix(TSL.mix(h12(i), h12(i.add(TSL.vec2(1, 0))), u.x), TSL.mix(h12(i.add(TSL.vec2(0, 1))), h12(i.add(TSL.vec2(1, 1))), u.x), u.y); }).setLayout({ name: 'rwsN2', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
    const n3 = TSL.Fn(([p]) => {
      const i = TSL.floor(p), f = TSL.fract(p), u = f.mul(f).mul(TSL.float(3).sub(f.mul(2)));
      const a0 = TSL.mix(h13(i), h13(i.add(TSL.vec3(1, 0, 0))), u.x);
      const a1 = TSL.mix(h13(i.add(TSL.vec3(0, 1, 0))), h13(i.add(TSL.vec3(1, 1, 0))), u.x);
      const b0 = TSL.mix(h13(i.add(TSL.vec3(0, 0, 1))), h13(i.add(TSL.vec3(1, 0, 1))), u.x);
      const b1 = TSL.mix(h13(i.add(TSL.vec3(0, 1, 1))), h13(i.add(TSL.vec3(1, 1, 1))), u.x);
      return TSL.mix(TSL.mix(a0, a1, u.y), TSL.mix(b0, b1, u.y), u.z);
    }).setLayout({ name: 'rwsN3', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] });
    const lin = (c) => c.mul(c.mul(c.mul(0.305306011).add(0.682171111)).add(0.012522878));
    const bandAA = TSL.Fn(([d, hw, fw]) => { const f = TSL.max(fw, 1e-4); return TSL.clamp(TSL.min(d.add(f.mul(0.5)), hw).sub(TSL.max(d.sub(f.mul(0.5)), hw.negate())).div(f), 0, 1); }).setLayout({ name: 'rwsBandAA', type: 'float', inputs: [{ name: 'd', type: 'float' }, { name: 'hw', type: 'float' }, { name: 'fw', type: 'float' }] });
    const pulseI = (t, a) => a.mul(TSL.floor(t)).add(TSL.min(TSL.fract(t), a));
    const pulseAA = TSL.Fn(([u, a, fw]) => { const f = TSL.max(fw, 1e-4), t = TSL.fract(u.add(a.mul(0.5))); return TSL.clamp(pulseI(t.add(f.mul(0.5)), a).sub(pulseI(t.sub(f.mul(0.5)), a)).div(f), 0, 1); }).setLayout({ name: 'rwsPulseAA', type: 'float', inputs: [{ name: 'u', type: 'float' }, { name: 'a', type: 'float' }, { name: 'fw', type: 'float' }] });
    const rowY = (r) => r.mul(0.0945).add(h12(TSL.vec2(r, 7.13)).sub(0.5).mul(0.0194));
    const colX = (c, r) => c.mul(0.26).add(h12(TSL.vec2(c, r.mul(1.37).add(3.1))).sub(0.5).mul(0.06));
    const baseCol = material.colorNode || TSL.vertexColor().rgb;
    const rwsEval = tslLocalFn(TSL, ([inCol, mV, pV, dV, nV, fwS, fwT]) => {
      const col = inCol.toVar();
      TSL.If(uFin.greaterThan(0.01), () => {
        const s = mV.x, t = mV.y, cls = TSL.floor(mV.z.add(0.5));
        const fwMax = TSL.max(fwS, fwT);
        const fin = TSL.clamp(uFin, 0, 1);
        const broad = TSL.smoothstep(0, 0.35, fin);
        const near = TSL.float(1).sub(TSL.smoothstep(23, 35, dV)).mul(TSL.smoothstep(0.08, 0.55, fin));
        const micro = TSL.float(1).sub(TSL.smoothstep(14, 30, dV)).mul(TSL.smoothstep(0.28, 0.85, fin));
        const n = TSL.normalize(nV.add(TSL.vec3(0, 1e-6, 0)));
        const wVar = n3(pV.mul(0.27).add(TSL.vec3(1.7, 3.1, 2.3)));
        const mossC = lin(TSL.vec3(0.18, 0.25, 0.13)), rustC = lin(TSL.vec3(0.27, 0.14, 0.08)), dirtC = lin(TSL.vec3(0.17, 0.16, 0.14));
        const stoneRef = 0.123, concRef = 0.197;
        TSL.If(cls.greaterThan(0.5), () => {
          TSL.If(cls.lessThan(1.5), () => {
            const stLum = TSL.clamp(TSL.dot(col, TSL.vec3(0.3, 0.59, 0.11)).div(stoneRef), 0.45, 1.65);
            const strkA = n2(TSL.vec2(s.mul(0.44).add(wVar.mul(0.4)), t.mul(0.12)));
            const strkB = n2(TSL.vec2(s.mul(1.55).add(4.1), t.mul(0.24).add(1.3)));
            const streak = TSL.smoothstep(0.46, 0.84, strkA.mul(0.65).add(strkB.mul(0.35)));
            const wetS = streak.mul(TSL.float(0.35).add(TSL.smoothstep(0, 0.9, t).mul(0.65)));
            const toe = TSL.smoothstep(0.95, 2.08, t);
            const sill = TSL.float(1).sub(TSL.smoothstep(0, 0.22, t));
            const moss = TSL.clamp(streak.mul(0.62).add(toe.mul(0.45)).add(sill.mul(0.28)).add(TSL.max(n.y, 0).mul(0.22)).mul(TSL.smoothstep(0.30, 0.78, wVar.add(strkA.mul(0.35)).sub(0.12))), 0, 0.78).toVar();
            col.mulAssign(TSL.mix(TSL.vec3(0.95, 1.01, 0.99), TSL.vec3(1.04, 1.00, 0.94), wVar));
            col.mulAssign(TSL.mix(1.0, 0.68, wetS.mul(0.75).mul(broad)));
            col.mulAssign(TSL.mix(1.0, 0.52, toe.mul(broad)));
            col.assign(TSL.mix(col, dirtC.mul(stLum), sill.mul(0.26).mul(broad)));
            TSL.If(dV.lessThan(35), () => {
              const r0 = TSL.floor(t.div(0.0945));
              const row = r0.add(TSL.step(rowY(r0.add(1)), t)).sub(TSL.step(t, rowY(r0)));
              const y0 = rowY(row), y1 = rowY(row.add(1)), rh = TSL.max(y1.sub(y0), 0.06);
              const rOff = TSL.mod(row, 2).mul(0.5).add(h12(TSL.vec2(row, 19.7)).sub(0.5).mul(0.22)).mul(0.26);
              const sR = s.add(rOff), c0 = TSL.floor(sR.div(0.26));
              const colI = c0.add(TSL.step(colX(c0.add(1), row), sR)).sub(TSL.step(sR, colX(c0, row)));
              const x0 = colX(colI, row), x1 = colX(colI.add(1), row), cw = TSL.max(x1.sub(x0), 0.16);
              const topD = t.sub(y0), botD = y1.sub(t);
              const mH = TSL.mix(bandAA(TSL.min(topD, botD), TSL.float(0.0028), fwT), TSL.float(0.0056).div(rh), TSL.smoothstep(rh.mul(0.35), rh.mul(0.9), fwT));
              const mV = TSL.mix(bandAA(TSL.min(sR.sub(x0), x1.sub(sR)), TSL.float(0.0028), fwS), TSL.float(0.0056).div(cw), TSL.smoothstep(cw.mul(0.35), cw.mul(0.9), fwS));
              const mort = TSL.max(mH, mV);
              const bVis = near.mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.65, TSL.max(fwS.div(0.26), fwT.div(0.0945)))));
              const bh1 = h12(TSL.vec2(colI, row).add(11.3)), bh2 = h12(TSL.vec2(colI, row).add(47.9));
              col.mulAssign(TSL.mix(TSL.vec3(1), TSL.mix(TSL.vec3(0.92, 1.03, 1.00), TSL.vec3(1.09, 1.01, 0.90), bh2).mul(TSL.mix(0.84, 1.15, bh1)), bVis));
              const bevFade = near.mul(TSL.float(1).sub(TSL.smoothstep(0.008, 0.036, fwT))).mul(TSL.float(1).sub(mort));
              col.mulAssign(TSL.float(1).add(bandAA(topD.sub(0.0066), TSL.float(0.0038), fwT).mul(bevFade).mul(0.24)).sub(bandAA(botD.sub(0.0060), TSL.float(0.0032), fwT).mul(bevFade).mul(0.16)));
              col.mulAssign(TSL.float(1).add(n2(TSL.vec2(s, t).mul(58).add(bh1.mul(9))).sub(0.5).mul(0.16).mul(micro.div(TSL.float(1).add(fwMax.mul(42))))));
              const mortW = mort.mul(near);
              col.assign(TSL.mix(col, dirtC.mul(stLum).mul(0.42), mortW.mul(0.85)));
              moss.assign(TSL.clamp(moss.add(mortW.mul(streak.mul(0.28).add(toe.mul(0.22)))), 0, 0.85));
            });
            col.assign(TSL.mix(col, mossC.mul(stLum), moss.mul(0.68).mul(broad)));
          }).ElseIf(cls.lessThan(2.5), () => {
            const cLum = TSL.clamp(TSL.dot(col, TSL.vec3(0.3, 0.59, 0.11)).div(concRef), 0.45, 1.65);
            const dRail = TSL.abs(TSL.abs(t).sub(0.1594));
            const rMod = TSL.float(0.72).add(n2(TSL.vec2(s.mul(0.34), TSL.sign(t).mul(2.3).add(1.1))).mul(0.28));
            const rBand = TSL.exp(dRail.mul(dRail).mul(-1150)).mul(rMod);
            const rCore = bandAA(dRail, TSL.float(0.014), fwT);
            const ctr = TSL.exp(t.mul(t).mul(-1400)).mul(TSL.float(0.65).add(n2(TSL.vec2(s.mul(0.28), 7.2)).mul(0.35)));
            const edge = TSL.smoothstep(0.245, 0.33, TSL.abs(t));
            col.mulAssign(TSL.mix(TSL.vec3(0.97, 0.99, 1.00), TSL.vec3(1.03, 1.00, 0.96), wVar));
            col.assign(TSL.mix(col, rustC.mul(cLum).mul(0.95), rBand.mul(0.38).mul(broad)));
            col.mulAssign(TSL.mix(1.0, 0.66, rCore.mul(0.65).mul(broad)));
            col.mulAssign(TSL.mix(1.0, 0.84, ctr.mul(0.55).mul(broad)));
            col.assign(TSL.mix(col, TSL.mix(dirtC, mossC, wVar.mul(0.42)).mul(cLum), edge.mul(0.42).mul(broad)));
            TSL.If(dV.lessThan(35), () => {
              const panU = s.div(0.48), panI = TSL.floor(panU);
              const pVis = near.mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.6, fwS.div(0.48))));
              const pSeam = pulseAA(panU, TSL.float(0.0065 / 0.48), fwS.div(0.48));
              const pGrime = pulseAA(panU, TSL.float(0.044 / 0.48), fwS.div(0.48));
              const pBev = pulseAA(panU.sub(0.0055 / 0.48), TSL.float(0.004 / 0.48), fwS.div(0.48)).mul(TSL.float(1).sub(pSeam));
              col.mulAssign(TSL.mix(1.0, TSL.mix(0.955, 1.045, h12(TSL.vec2(panI, 5.7))), pVis));
              col.mulAssign(TSL.float(1).sub(pGrime.mul(near).mul(0.16)).add(pBev.mul(near).mul(0.10)));
              col.assign(TSL.mix(col, dirtC.mul(cLum).mul(0.46), pSeam.mul(near).mul(0.82)));
              col.mulAssign(TSL.float(1).sub(bandAA(TSL.abs(t).sub(0.292), TSL.float(0.0042), fwT).mul(near).mul(0.34)));
              const chFade = near.mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.52, TSL.max(fwS.div(0.12), fwT.div(0.048)))));
              const chS = TSL.fract(s.add(0.06).div(0.12)).sub(0.5).mul(0.12);
              const chair = bandAA(chS, TSL.float(0.017), fwS).mul(bandAA(dRail, TSL.float(0.024), fwT)).mul(TSL.float(1).sub(pSeam)).mul(chFade);
              const bolt = bandAA(chS, TSL.float(0.0045), fwS).mul(bandAA(TSL.abs(dRail.sub(0.017)), TSL.float(0.0045), fwT)).mul(chFade);
              col.assign(TSL.mix(col, rustC.mul(cLum).mul(0.72), chair.mul(0.45)));
              col.mulAssign(TSL.float(1).sub(bolt.mul(0.38)));
              const covS = TSL.fract(s.sub(1.68).div(3.84)).sub(0.5).mul(3.84);
              const covOut = bandAA(covS, TSL.float(0.074), fwS).mul(bandAA(t, TSL.float(0.062), fwT));
              const covIn = bandAA(covS, TSL.float(0.064), fwS).mul(bandAA(t, TSL.float(0.052), fwT));
              const covRim = TSL.max(covOut.sub(covIn), 0).mul(near);
              const covRib = pulseAA(covS.add(t).mul(42), TSL.float(0.26), fwMax.mul(42)).mul(micro);
              col.assign(TSL.mix(col, lin(TSL.vec3(0.31, 0.32, 0.33)).mul(cLum).mul(TSL.float(0.94).add(covRib.mul(0.14))), covIn.mul(near)));
              col.assign(TSL.mix(col, dirtC.mul(cLum).mul(0.38), covRim.mul(0.85)));
              col.mulAssign(TSL.float(1).add(n2(TSL.vec2(s, t).mul(46)).sub(0.5).mul(0.08).mul(micro.div(TSL.float(1).add(fwMax.mul(38))))));
            });
            const can = TSL.smoothstep(0.22, 0.78, n2(pV.xz.mul(0.19).add(TSL.vec2(pV.y.mul(0.06), pV.y.mul(-0.05)))).mul(0.65).add(n2(pV.xz.mul(0.47).add(TSL.vec2(pV.y.mul(-0.11), pV.y.mul(0.09))).add(5.3)).mul(0.35)));
            col.mulAssign(TSL.mix(1.0, TSL.mix(0.78, 1.06, can), broad));
          }).ElseIf(cls.lessThan(3.5), () => {
            const fLum = TSL.clamp(TSL.dot(col, TSL.vec3(0.3, 0.59, 0.11)).div(concRef), 0.45, 1.65);
            const expJ = pulseAA(s.div(4.8), TSL.float(0.015 / 4.8), fwS.div(4.8));
            const expD = pulseAA(s.div(4.8), TSL.float(0.17 / 4.8), fwS.div(4.8));
            const pinch = bandAA(t.sub(0.058), TSL.float(0.008), fwT);
            const lip = TSL.float(1).sub(TSL.smoothstep(0.032, 0.050, t)).mul(TSL.smoothstep(0, 0.015, t));
            const drip = TSL.smoothstep(0.055, 0.085, t).mul(TSL.float(1).sub(TSL.smoothstep(0.11, 0.27, t)));
            const fStrk = TSL.smoothstep(0.45, 0.84, n2(TSL.vec2(s.mul(0.52).add(wVar.mul(0.35)), t.mul(0.14))));
            const fToe = TSL.smoothstep(1.15, 2.08, t);
            const fRust = TSL.smoothstep(1.42, 2.08, t).mul(TSL.smoothstep(0.30, 0.78, n2(TSL.vec2(s.mul(0.68), 3.7)).add(expD.mul(0.45))));
            const fMoss = TSL.clamp(fStrk.mul(0.50).add(fToe.mul(0.42)).add(drip.mul(0.26)).mul(TSL.smoothstep(0.38, 0.80, wVar.add(fStrk.mul(0.28)))), 0, 0.65);
            col.mulAssign(TSL.mix(TSL.vec3(0.97, 0.99, 1.00), TSL.vec3(1.03, 1.00, 0.95), wVar));
            col.mulAssign(TSL.float(1).add(lip.mul(broad).mul(0.12)));
            col.mulAssign(TSL.mix(1.0, 0.56, pinch.mul(0.82).mul(broad)));
            col.mulAssign(TSL.mix(1.0, 0.76, drip.mul(0.65).add(fStrk.mul(0.55)).mul(broad)));
            col.assign(TSL.mix(col, dirtC.mul(fLum).mul(0.72), expD.mul(TSL.float(0.28).add(TSL.smoothstep(0, 1.2, t).mul(0.42))).mul(broad)));
            col.assign(TSL.mix(col, dirtC.mul(fLum).mul(0.36), expJ.mul(0.85).mul(broad)));
            col.mulAssign(TSL.mix(1.0, 0.60, fToe.mul(broad)));
            TSL.If(dV.lessThan(35), () => {
              const lift = pulseAA(t.div(0.42), TSL.float(0.0045 / 0.42), fwT.div(0.42));
              const liftB = pulseAA(t.sub(0.0055).div(0.42), TSL.float(0.0038 / 0.42), fwT.div(0.42)).mul(TSL.float(1).sub(lift));
              const fVert = pulseAA(s.div(0.96), TSL.float(0.0045 / 0.96), fwS.div(0.96));
              const fVis = near.mul(TSL.float(1).sub(TSL.smoothstep(0.20, 0.65, TSL.max(fwS.div(0.96), fwT.div(0.42)))));
              col.mulAssign(TSL.mix(1.0, TSL.mix(0.955, 1.045, h12(TSL.vec2(TSL.floor(s.div(0.96)), TSL.floor(t.div(0.42))).add(2.9))), fVis));
              col.mulAssign(TSL.float(1).add(liftB.mul(near).mul(0.09)));
              col.assign(TSL.mix(col, dirtC.mul(fLum).mul(0.54), TSL.max(lift, fVert).mul(0.68).mul(near)));
              const tieP = TSL.vec2(TSL.fract(s.div(0.48)).sub(0.5).mul(0.48), TSL.fract(t.div(0.21)).sub(0.5).mul(0.21));
              const tieMask = TSL.smoothstep(0.09, 0.14, t).mul(near);
              const tie = TSL.float(1).sub(TSL.smoothstep(TSL.max(TSL.float(0.0085).sub(fwMax.mul(0.7)), 0), TSL.float(0.0085).add(fwMax.mul(0.7)), TSL.length(tieP))).mul(TSL.clamp(TSL.float(0.017).div(TSL.max(fwMax, 0.017)), 0, 1)).mul(tieMask);
              const tieW = bandAA(tieP.x, TSL.float(0.0065), fwS).mul(TSL.smoothstep(0, 0.010, tieP.y)).mul(TSL.float(1).sub(TSL.smoothstep(0.010, 0.068, tieP.y))).mul(tieMask);
              col.assign(TSL.mix(col, dirtC.mul(fLum).mul(0.28), tie.mul(0.88)));
              col.assign(TSL.mix(col, rustC.mul(fLum).mul(0.82), tieW.mul(0.34)));
              col.mulAssign(TSL.float(1).add(n2(TSL.vec2(s, t).mul(44)).sub(0.5).mul(0.07).mul(micro.div(TSL.float(1).add(fwMax.mul(38))))));
            });
            col.assign(TSL.mix(col, rustC.mul(fLum).mul(0.82), fRust.mul(0.58).mul(broad)));
            col.assign(TSL.mix(col, mossC.mul(fLum), fMoss.mul(0.58).mul(broad)));
          }).Else(() => {
            const rLum = TSL.clamp(TSL.dot(col, TSL.vec3(0.3, 0.59, 0.11)).div(concRef), 0.55, 1.65);
            const rOff = TSL.abs(TSL.abs(t).sub(0.1594));
            const view = TSL.normalize(TSL.cameraPosition.sub(pV).add(TSL.vec3(0, 1e-6, 0)));
            const hVec = TSL.normalize(view.add(TSL.normalize(TSL.vec3(0.22, 0.94, 0.26))));
            const rustN = TSL.float(0.65).add(n2(TSL.vec2(s.mul(1.15), t.mul(26))).mul(0.35));
            const baseR = TSL.clamp(TSL.smoothstep(0.0045, 0.0145, rOff).add(TSL.float(1).sub(TSL.smoothstep(0.35, 0.85, TSL.abs(n.y))).mul(0.85)).mul(rustN), 0, 1);
            const crown = TSL.float(1).sub(TSL.smoothstep(0.002, 0.009, rOff));
            const edgeB = bandAA(rOff.sub(0.0038), TSL.float(0.0022), fwT);
            const steel = lin(TSL.vec3(0.50, 0.52, 0.54)).mul(rLum);
            col.assign(TSL.mix(col, steel, broad.mul(0.68)));
            TSL.If(dV.lessThan(35), () => {
              const brushF = micro.div(TSL.float(1).add(fwT.mul(180)));
              const rub = n2(TSL.vec2(s.mul(1.6), t.mul(240))).sub(0.5).mul(0.22).mul(brushF);
              const weld = pulseAA(s.div(3.84), TSL.float(0.012 / 3.84), fwS.div(3.84)).mul(near);
              col.mulAssign(TSL.float(1).add(rub).sub(weld.mul(0.18)));
            });
            const spec = TSL.pow(TSL.max(TSL.dot(n, hVec), 0), 14).mul(0.72).add(TSL.pow(TSL.float(1).sub(TSL.abs(TSL.dot(n, view))), 2.4).mul(0.55));
            col.addAssign(lin(TSL.vec3(0.54, 0.56, 0.59)).mul(TSL.clamp(spec.mul(TSL.float(0.45).add(TSL.max(crown, edgeB).mul(0.55))).mul(TSL.float(1).sub(baseR.mul(0.85))), 0, 1)).mul(0.62).mul(broad));
            col.assign(TSL.mix(col, rustC.mul(rLum).mul(0.68), baseR.mul(0.82).mul(broad)));
            const can4 = TSL.smoothstep(0.22, 0.78, n2(pV.xz.mul(0.19).add(TSL.vec2(pV.y.mul(0.06), pV.y.mul(-0.05)))));
            col.mulAssign(TSL.mix(1.0, TSL.mix(0.86, 1.04, can4), broad));
          });
        });
      });
      return TSL.max(col, TSL.vec3(0));
    }, {
      name: 'rwsEval', type: 'vec3',
      inputs: [
        { name: 'inCol', type: 'vec3' }, { name: 'mV', type: 'vec3' }, { name: 'pV', type: 'vec3' },
        { name: 'dV', type: 'float' }, { name: 'nV', type: 'vec3' }, { name: 'fwS', type: 'float' }, { name: 'fwT', type: 'float' }
      ]
    });
    material.colorNode = rwsEval(TSL.vec3(baseCol), vM, vP, vD, vN, TSL.max(TSL.fwidth(vM.x), 1e-4), TSL.max(TSL.fwidth(vM.y), 1e-4));
    material.vertexColors = false;
    material.userData.uniforms = { ...(material.userData.uniforms || {}), uTrackFinish };
    material.needsUpdate = true;
    return uTrackFinish;
  }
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

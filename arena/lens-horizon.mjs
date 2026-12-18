// Sunlight is masked by the resolved city depth. Shaft integration and
// polygonal aperture highlights run below display resolution, in linear light.
export const horizon = `
uniform sampler2D world,depthMap;
uniform vec2 pixel,sunUv,clipZ;
uniform vec3 tint;
uniform float sunlight;

highp float shaftsLinearDepth(highp float hwDepth) {
    const highp float zNear = 0.14;
    const highp float zFar = 3500.0;
    highp float d = clamp(hwDepth, 0.0, 1.0);
    highp float denom = max(zFar * (1.0 - d) + zNear * d, zNear);
    return (zNear * zFar) / denom;
}

float shaftsPixelJitter() {
    highp vec2 idx = floor(gl_FragCoord.xy);
    return fract(52.9829189 * fract(dot(idx, vec2(0.06711056, 0.00583715))));
}

vec3 shaftsFilmGrade(vec3 c) {
    c = max(c, vec3(0.0));
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float highlightDesat = luma / (luma + 1.8);
    c = mix(c, vec3(luma) * vec3(1.0, 0.95, 0.88), 0.38 * highlightDesat);
    vec3 splitTone = mix(vec3(0.94, 0.98, 1.06), vec3(1.05, 0.99, 0.92), smoothstep(0.05, 0.9, luma));
    c *= splitTone;
    return (c * (c + 0.16)) / (c * (c + 0.82) + 0.22);
}

vec3 shafts(sampler2D depthMap, sampler2D world, vec2 uv, vec2 sunUv, float strength, vec3 tint) {
    if (strength <= 0.0) {
        return vec3(0.0);
    }

    vec2 sunOut = max(abs(sunUv - 0.5) - 0.5, vec2(0.0));
    float sunOffscreen = length(sunOut);
    if (!(sunOffscreen < 0.25)) {
        return vec3(0.0);
    }
    float sunVisibility = 1.0 - smoothstep(0.0, 0.25, sunOffscreen);

    vec2 depthTexel = 1.0 / max(vec2(textureSize(depthMap, 0)), vec2(1.0));
    vec2 qFootprint = 2. * depthTexel;

    highp float dMin = texture(depthMap, uv).r;
    dMin = min(dMin, texture(depthMap, clamp(uv + vec2(-qFootprint.x, -qFootprint.y), 0.0, 1.0)).r);
    dMin = min(dMin, texture(depthMap, clamp(uv + vec2( qFootprint.x, -qFootprint.y), 0.0, 1.0)).r);
    dMin = min(dMin, texture(depthMap, clamp(uv + vec2(-qFootprint.x,  qFootprint.y), 0.0, 1.0)).r);
    dMin = min(dMin, texture(depthMap, clamp(uv + vec2( qFootprint.x,  qFootprint.y), 0.0, 1.0)).r);

    highp float nearZ = shaftsLinearDepth(dMin);
    float fgMask = smoothstep(1.8, 10.0, nearZ);
    if (fgMask <= 0.001) {
        return vec3(0.0);
    }

    vec2 worldRes = max(vec2(textureSize(world, 0)), vec2(1.0));
    vec2 aspectScale = vec2(worldRes.x / worldRes.y, 1.0);
    vec2 rayAspect = (sunUv - uv) * aspectScale;
    float miePhase = 1.0 / (1.0 + 1.8 * dot(rayAspect, rayAspect));

    const int TAPS = 12;
    const float INV_TAPS = 1.0 / 12.0;
    const float HDR_THRESHOLD = 1.0;
    const float HDR_KNEE = 0.5;

    float jitter = shaftsPixelJitter();
    vec3 accum = vec3(0.0);
    float weightSum = 0.0;

    for (int i = 0; i < TAPS; ++i) {
        float t = (float(i) + jitter) * INV_TAPS;
        float decay = exp(-t * 1.25);
        weightSum += decay;

        vec2 sampleUv = mix(uv, sunUv, t);
        if (any(lessThan(sampleUv, vec2(0.0))) || any(greaterThan(sampleUv, vec2(1.0)))) {
            continue;
        }

        highp float sampleZ = shaftsLinearDepth(texture(depthMap, sampleUv).r);
        float skyMask = smoothstep(3100.0, 3380.0, sampleZ);
        if (skyMask <= 0.001) {
            continue;
        }

        vec3 hdr = max(texture(world, sampleUv).rgb, vec3(0.0));
        float luma = dot(hdr, vec3(0.2126, 0.7152, 0.0722));
        float soft = clamp(luma - HDR_THRESHOLD + HDR_KNEE, 0.0, 2.0 * HDR_KNEE);
        float highlight = max(luma - HDR_THRESHOLD, (soft * soft) / (4.0 * HDR_KNEE));
        if (highlight <= 0.0001) {
            continue;
        }

        float hdrWeight = highlight / (1.0 + highlight * 0.16);
        vec3 sunEnergy = hdr * (hdrWeight / max(luma, 0.0001));

        vec2 tapToSun = (sampleUv - sunUv) * aspectScale;
        float sunProximity = exp(-dot(tapToSun, tapToSun) * 4.5);

        vec2 edgeDist = min(sampleUv, 1.0 - sampleUv);
        float borderFade = smoothstep(0.0, 0.025, min(edgeDist.x, edgeDist.y));

        accum += sunEnergy * (skyMask * sunProximity * borderFade * decay);
    }

    vec3 rawShafts = (accum / max(weightSum, 0.0001)) * (fgMask * sunVisibility * miePhase);
    return shaftsFilmGrade(rawShafts * max(tint, vec3(0.0)) * strength);
}
float lgBokeh(vec2 p, vec2 axisDir, float rad, float fieldR, float rot) {
  vec2 q = p + axisDir * (dot(p, axisDir) * 0.24 * min(fieldR, 1.0));
  float r = length(q);
  float a = (r > 1e-5) ? atan(q.y, q.x) + rot : rot;
  float poly = cos(floor(0.5 + a / 0.8975979) * 0.8975979 - a) * r;
  float d = mix(r, poly, mix(0.58, 0.12, clamp(fieldR * 0.85 + rad * 3.5, 0.0, 1.0)));
  float soft = rad * (0.34 + 0.55 * min(fieldR, 1.2) + 2.4 * rad);
  float disc = 1.0 - smoothstep(max(rad - soft * 0.8, 0.0), rad + soft + 1e-4, d);
  float invR = 1.0 / (rad + soft * 0.9 + 1e-4);
  return mix(disc, exp(-1.6 * d * d * invR * invR), clamp(0.32 + 0.45 * fieldR, 0.0, 0.78));
}

vec3 lensGhost(vec2 uv, vec2 sunUv, float aspect, vec3 radiance, float visibility) {
  float vis = clamp(visibility, 0.0, 1.0);
  vec3 rad = max(radiance, vec3(0.0));
  float luma = dot(rad, vec3(0.2126, 0.7152, 0.0722));
  if (vis <= 1e-4 || luma <= 1e-5) return vec3(0.0);
  vec2 corr = vec2(max(aspect, 1e-3), 1.0);
  vec2 sunOff = sunUv - 0.5;
  float frameFade = 1.0 - smoothstep(0.50, 0.88, max(abs(sunOff.x), abs(sunOff.y)));
  if (frameFade <= 1e-4) return vec3(0.0);
  vec2 uvC = (uv - 0.5) * corr, sunC = sunOff * corr;
  float sunEcc = length(sunC);
  vec2 axisDir = (sunEcc > 1e-5) ? (sunC / sunEcc) : vec2(1.0, 0.0);

  const vec4 spec[5] = vec4[5](
    vec4(0.20, 0.022, 0.032, 0.035),
    vec4(0.46, 0.048, 0.024, 0.048),
    vec4(0.76, 0.028, 0.028, 0.056),
    vec4(1.06, 0.074, 0.020, 0.052),
    vec4(1.36, 0.042, 0.022, 0.064)
  );
  const vec3 tint[5] = vec3[5](
    vec3(1.06, 0.89, 0.74),
    vec3(0.76, 0.95, 0.87),
    vec3(0.70, 0.88, 1.04),
    vec3(0.98, 0.81, 0.86),
    vec3(0.68, 0.83, 1.02)
  );
  vec3 ghosts = vec3(0.0);
  float uvR = length(uvC);
  for (int i = 0; i < 5; ++i) {
    vec4 s = spec[i];
    float fieldR = mix(sunEcc * s.x, uvR, 0.35);
    float rot = 0.22 + 0.4488 * float(i);
    float rCh = lgBokeh(uvC + sunC * (s.x * (1.0 + s.w)), axisDir, s.y * 1.04, fieldR, rot);
    float gCh = lgBokeh(uvC + sunC * s.x, axisDir, s.y, fieldR, rot);
    float bCh = lgBokeh(uvC + sunC * (s.x * (1.0 - s.w)), axisDir, s.y * 0.96, fieldR, rot);
    ghosts += vec3(rCh, gCh, bCh) * tint[i] * (s.z / (1.0 + 0.85 * fieldR * fieldR));
  }
  ghosts *= mix(0.35, 1.0, smoothstep(0.02, 0.22, sunEcc));

  vec2 d = uvC - sunC;
  float ax = abs(d.x), ay = abs(d.y);
  float wy1 = 0.0065 + 0.024 * ax, wy2 = 0.022 + 0.070 * ax;
  vec3 hx1 = exp(-ax * vec3(5.6, 5.1, 4.6) - ax * ax * 8.0);
  vec3 hx2 = exp(-ax * vec3(3.8, 3.4, 3.0) - ax * ax * 4.5);
  vec3 streakTint = mix(vec3(1.0, 0.96, 0.90), vec3(0.76, 0.87, 1.04), smoothstep(0.02, 0.32, ax));
  vec3 streak = (exp(-ay * ay / (wy1 * wy1)) * hx1 * 0.055 + exp(-ay * ay / (wy2 * wy2)) * hx2 * 0.022) * streakTint;

  float r = length(d);
  float ang = (r > 1e-5) ? atan(d.y, d.x) : 0.0;
  float spk = cos(3.0 * ang + 0.41); spk *= spk;
  float ciliary = 0.72 + 0.28 * cos(7.0 * ang - 0.9) * cos(11.0 * ang + 0.5);
  float rayShape = mix(spk * spk * spk, spk * 0.42, smoothstep(0.015, 0.17, r)) * ciliary * smoothstep(0.003, 0.024, r);
  float rayLen = mix(0.032, 0.115, vis);
  vec3 rays = exp(-r * vec3(0.92, 1.0, 1.09) / rayLen - r * r * 30.0) * (rayShape * 0.18);
  vec3 veil = exp(-r * vec3(11.0, 12.0, 13.5) - r * r * 16.0) * 0.055;

  vec3 energy = rad / (1.0 + 0.24 * luma);
  return (ghosts + streak + rays + veil) * energy * (vis * frameFade);
}

float clearPixel(vec2 p){
  return smoothstep(.999986,1.,texture2D(depthMap,p).r);
}
vec3 sunlightAt(vec2 p){
  if(sunlight<=0.)return vec3(0.);
  vec2 edge=abs(sunUv-.5);
  float inFrame=1.-smoothstep(.478,.511,max(edge.x,edge.y));
  float blocked=.0;
  if(inFrame>0.){
    vec2 d=pixel*3.;
    blocked=(clearPixel(sunUv)*2.+clearPixel(sunUv+d)+clearPixel(sunUv-d)
      +clearPixel(sunUv+vec2(-d.x,d.y))+clearPixel(sunUv+vec2(d.x,-d.y)))/6.;
  }
  vec3 scatter=shafts(depthMap,world,p,sunUv,sunlight,tint);
  vec3 front=lensGhost(p,sunUv,pixel.y/pixel.x,tint*2.1,blocked*inFrame*sunlight);
  return scatter*.312+front;
}
`

export const airborne = `
varying float heightAtSheet;
varying vec4 edgeControls;
void main() {
  float life = clamp(birth.y, 0.05, 2.0);
  float rawAge = clock - birth.x;
  float t = clamp(rawAge, 0.0, life);
  float u = t / life;
  float energy = clamp(birth.z, 0.0, 1.0);
  float seed = fract(birth.w);
  float rainAmt = clamp(rain, 0.0, 1.0);

  // Kind weights: 0 = single droplet, 1 = mist, 2 = droplet cluster
  float isMist = smoothstep(0.25, 0.75, launch.w) * (1.0 - smoothstep(1.25, 1.75, launch.w));
  float isCluster = smoothstep(1.25, 1.75, launch.w);
  float isDrop = max(1.0 - isMist - isCluster, 0.0);

  // Compress high artist vertical splash speeds (3..16 u/s) into 0.78..4.24 u/s without spikes
  float ay = abs(launch.y);
  float vyMag = min(ay, 4.0) * 0.26 + 3.2 * smoothstep(4.0, 16.0, ay);
  vec3 v0 = vec3(launch.x, launch.y < 0.0 ? -vyMag : vyMag, launch.z);

  // Analytic motion under gravity (1.962 u/s^2, 1u = 5m) and isotropic linear wind drag
  float dragBase = isDrop * 1.45 + isCluster * 2.45 + isMist * 5.2;
  float drag = dragBase * mix(0.88, 1.14, seed) * (1.0 + 0.14 * rainAmt * isMist);
  vec3 gravity = vec3(0.0, -1.962, 0.0);
  vec3 windVel = vec3(wind.x, 0.0, wind.y)*.2;
  vec3 vTerm = windVel + gravity / drag;

  float decay = exp(-drag * t);
  vec3 dv = v0 - vTerm;
  vec3 disp = vTerm * t + dv * ((1.0 - decay) / drag);
  vec3 worldPos = origin.xyz + disp;
  vec3 worldVel = vTerm + dv * decay;

  // View-space transform works cleanly in both world and local/camera-relative setups
  vec3 centerView = (viewMatrix * vec4(worldPos, 1.0)).xyz;
  vec3 viewVel = (viewMatrix * vec4(worldVel, 0.0)).xyz;
  float viewScale = max(length(viewMatrix[0].xyz), 1e-4);

  // Projected velocity on view plane with smooth radial slope bound to prevent spikes
  float safeDepth = max(abs(centerView.z), 0.45 * viewScale);
  vec2 raySlope = centerView.xy / safeDepth;
  raySlope /= (1.0 + 0.5 * length(raySlope));
  float zSign = centerView.z <= 0.0 ? 1.0 : -1.0;
  vec2 projVel = viewVel.xy + raySlope * (viewVel.z * zSign);
  float projSpeed = length(projVel);
  vec2 streakDir = projSpeed > 1e-4 ? (projVel / projSpeed) : vec2(0.0, 1.0);
  vec2 streakPerp = vec2(streakDir.y, -streakDir.x);

  // Coherent streaks for droplets/clusters and soft expanding vapor for mist
  float baseHalf = max(origin.w, 1e-4) * viewScale;
  float growth = isDrop * mix(0.95, 0.72, u)
               + isCluster * mix(0.85, 1.45, u)
               + isMist * mix(0.75, 2.25, sqrt(u)) * mix(1.0, 1.25, rainAmt);
  float halfW = baseHalf * growth * mix(0.85, 1.15, energy);

  float shutter = isDrop * 0.019 + isCluster * 0.012 + isMist * 0.005;
  float maxStretch = halfW * (isDrop * 5.0 + isCluster * 2.8 + isMist * 0.85);
  float blurHalf = 0.5 * projSpeed * shutter;
  float stretch = (blurHalf * maxStretch) / (blurHalf + maxStretch + 1e-4);
  float stretchRatio = stretch / max(halfW, 1e-4);

  float halfL = halfW + stretch;
  float effW = halfW * mix(1.0, 0.78, clamp(stretchRatio * 0.25, 0.0, 1.0) * (1.0 - isMist));

  vec3 cornerView = centerView;
  cornerView.xy += streakPerp * (position.x * effW) + streakDir * (position.y * halfL);
  gl_Position = projectionMatrix * vec4(cornerView, 1.0);

  // Fade the whole droplet against the local horizontal water plane.
  // The softness varies with its physical size and the viewing elevation.
  vec3 crossUp = viewMatrix[1].xyz;
  float crossMist = clamp(isMist, 0.0, 1.0);
  float crossWaterY = origin.y - 0.03;
  float crossCenterH = worldPos.y - crossWaterY;
  vec3 crossOffset = cornerView - centerView;
  heightAtSheet = crossCenterH + dot(crossOffset, crossUp);
  float crossDist = max(length(centerView), 1e-4);
  vec3 crossRay = centerView / crossDist;
  float crossElev = clamp(-dot(crossRay, crossUp), 0.0, 1.0);
  float crossR0 = max(origin.w, 1e-4);
  float crossRTile = sqrt(max(halfW * halfL, 1e-8));
  float crossSpan = length(vec2(crossUp.x * halfW, crossUp.y * halfL));
  float crossMistScale = max(crossR0, max(crossRTile, crossSpan));
  float crossDropScale = min(crossR0, max(min(halfW, halfL), 1e-4));
  float crossMistBand = crossMistScale * mix(0.40, 0.95, crossElev * crossElev);
  float crossDropBand = crossDropScale * 0.22;
  float crossBand = max(mix(crossDropBand, crossMistBand, crossMist), 1e-4);
  float crossDome = crossMist * mix(0.45, 0.65, crossElev);
  float crossBox = crossMist * mix(0.75, 1.0, crossElev);
  float crossInvBand = 1.0 / crossBand;
  edgeControls = vec4(crossInvBand, crossDome, crossBox, crossMist);

  // Eye-only Mie forward scattering and transient tumbling droplet sparkle
  vec3 viewDir = centerView / max(length(centerView), 1e-4);
  vec3 skyAxis = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec3 skyView = skyAxis / max(length(skyAxis), 1e-4);
  vec3 scatterAxis = normalize(vec3(0.0, 0.0, -1.0) + 0.35 * skyView);
  float cosTheta = clamp(dot(viewDir, scatterAxis), -1.0, 1.0);
  float g = mix(0.66, 0.52, isMist);
  float hgDenom = max(1.0 + g * g - 2.0 * g * cosTheta, 0.05);
  float hg = (1.0 - g * g) / (hgDenom * sqrt(hgDenom));
  float hgPeak = (1.0 + g) / ((1.0 - g) * (1.0 - g));
  float forwardScatter = clamp(hg / hgPeak, 0.0, 1.0);

  float tumbleRate = mix(10.0, 19.0, fract(seed * 7.31));
  float glintPhase = seed * 6.2831853 + t * tumbleRate + dot(viewDir.xy, vec2(4.2, 3.6));
  float glint = max(0.0, sin(glintPhase));
  float g2 = glint * glint;
  float g4 = g2 * g2;
  float glintSelect = smoothstep(0.35, 0.9, fract(seed * 13.37));
  float sparkle = g4 * g4 * g2 * glintSelect
                * (isDrop + 0.55 * isCluster + 0.04 * isMist)
                * mix(0.35, 1.0, forwardScatter)
                * mix(1.0, 0.55, rainAmt);

  // Fades only (life envelope, soft below-wave from spawn height, near-camera, blur energy)
  float fadeIn = smoothstep(0.0, mix(0.06, 0.14, isMist), u);
  float fadeOut = 1.0 - smoothstep(mix(0.55, 0.28, isMist), 1.0, u);
  float lifeFade = fadeIn * fadeOut * step(0.0, rawAge) * step(rawAge, life);

  float waveBand = max(0.22, max(origin.w, 1e-4) * 2.5) * mix(1.0, 1.4, isMist);
  float waveFade = smoothstep(-waveBand, 0.02, disp.y);
  float nearFade = smoothstep(0.06 * viewScale, 0.32 * viewScale, -centerView.z);
  float blurAtten = inversesqrt(max(halfL / max(effW, 1e-4), 1.0));

  float baseAlpha = isDrop * 0.92 + isCluster * 0.90 + isMist * 0.55 * mix(1.0, 1.32, rainAmt);
  float scatterLift = mix(0.78, 1.32, forwardScatter) + sparkle * 0.65;
  float energyVis = mix(energy, sqrt(energy), 0.4);

  shape = vec4(position.xy, launch.w, birth.w);
  power = clamp(baseAlpha * scatterLift * energyVis * lifeFade * waveFade * nearFade * blurAtten * (1.-smoothstep(42.,108.,-centerView.z)), 0.0, 1.0);
}
`;

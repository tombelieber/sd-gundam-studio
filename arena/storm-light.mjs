// The cloud shelf and the wave normals sample the same strike as the bolt.
export const stormShelf = /* glsl */`
uniform highp sampler3D cloudField;
float shelfFbm(vec2 p) {
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    float s = 0.55 * n2(p);
    p = rot * p * 2.07 + vec2(13.7, 7.3);
    s += 0.30 * n2(p);
    p = rot * p * 2.03 + vec2(29.1, 19.4);
    return s + 0.15 * n2(p);
}

vec3 shelf(vec3 d, vec3 cam, vec3 strikeBase, float flash, vec2 drift, vec3 oldColor, float cloud) {
    float cov = smoothstep(0.08, 0.96, cloud);
    float hFade = smoothstep(0.0, 0.16, d.y);
    if (cov <= 0.001 || hFade <= 0.001) return oldColor;
    float sy = max(d.y, 0.0);
    float denom = sqrt(sy * sy + 0.014);
    float dy1 = 148.0 - cam.y;
    float dy2 = 178.0 - cam.y;
    float t1 = 0.5 * (dy1 + sqrt(dy1 * dy1 + 324.0)) / denom;
    float t2 = 0.5 * (dy2 + sqrt(dy2 * dy2 + 400.0)) / denom;
    vec2 hit1 = cam.xz + d.xz * t1;
    vec2 p1 = hit1 + drift;
    vec2 p2 = cam.xz + d.xz * t2 + drift * 1.18;
    float baseN = shelfFbm(p1 * 0.0022);
    vec2 warp = vec2(baseN - 0.5, n2(p1 * 0.0037 + vec2(5.3, 11.1)) - 0.5);
    float upperN = shelfFbm(p2 * 0.0031 + warp * 0.42);
    float ridge = mix(baseN, upperN, 0.45) + 0.14 * (baseN - 0.5);
    // The same periodic convection field that shapes the higher cumulus.
    // Shorter wavelengths carve out turbulent gaps beneath the first layer.
    float billow = 0.0;
    if (frontBlend >= 0.0) {
        vec3 uvw = vec3(p1 * .00246 + warp * .42, baseN*.66 + drift.x*.00036);
        vec2 lobes = texture(cloudField, uvw).rg - vec2(.48, .49);
        vec2 erosion = texture(cloudField, uvw.yxz * 3.07 + .21 * lobes.y).rg - .5;
        vec2 wisps = texture(cloudField, uvw * 7.13 + vec3(0., .15, baseN)).rg - .5;
        billow = dot(lobes, vec2(.39,.28)) + dot(erosion, vec2(.24,.12))
                 + dot(wisps, vec2(.10,.066));
        ridge += billow * .32;
    }
    float thresh = mix(0.85, 0.316, cov);
    float dens = smoothstep(thresh, thresh + 0.34, ridge);
    float occ = smoothstep(0.16, 0.86, dens * (0.55 + 0.65 * baseN) * (1.0 - 0.35 * upperN));
    float edge = smoothstep(0.02, 0.28, dens) * (1.0 - smoothstep(0.26, 0.72, dens));
    edge *= (0.65 + 0.65 * (1.0 - occ)) * (0.5 + 0.5 * upperN);
    vec3 backSky = mix(oldColor, vec3(0.071, 0.108, 0.154), cov * hFade * (0.35 + 0.45 * smoothstep(0.06, 0.55, sy)));
    vec3 stormCol = mix(vec3(0.085, 0.14, 0.19), vec3(0.029, 0.048, 0.077), occ);
    stormCol = mix(stormCol, vec3(0.195, 0.264, 0.308), clamp(edge * 1.45, 0.0, 1.0));
    vec2 toStrike = hit1 - strikeBase.xz;
    float r2 = dot(toStrike, toStrike);
    float core = exp(-r2 / 15625.0);
    float pulse = (core + 0.42 * exp(-r2 / 115600.0)) * max(flash, 0.0);
    vec3 lav = mix(vec3(0.42, 0.36, 0.78), vec3(0.74, 0.64, 1.0), core);
    stormCol += lav * pulse * dens * (0.32 + 0.68 * upperN);
    float altFade = 1.0 - 0.62 * smoothstep(134.0, 195.0, cam.y);
    float alpha = clamp(dens * hFade * (0.38 + 0.62 * exp(-t1 * 0.00042)) * altFade, 0.0, 1.0);
    vec3 layer = mix(backSky, stormCol, alpha*.84);
    layer *= 1. - clamp(billow * 1.06, -.46, .38) * cov * smoothstep(.066, .32, d.y) * altFade;
    return layer + lav*pulse*(.09 + .065*edge);
}
`

export const stormGlitter = /* glsl */`
vec3 reflectedStrike(vec3 worldPoint, vec3 normal, vec3 incoming, vec3 strikeBase, float flash) {
    if (flash <= 0.005) return vec3(0.0);
    vec3 N = normal * inversesqrt(max(dot(normal, normal), 1e-8));
    vec3 I = incoming * inversesqrt(max(dot(incoming, incoming), 1e-8));
    float ndv = max(-dot(N, I), 0.0);
    vec3 R = reflect(I, N);
    vec3 dRx = dFdx(R), dRy = dFdy(R);
    float aa = clamp(dot(dRx, dRx) + dot(dRy, dRy), 0.0, 0.35);
    vec2 toStrike = strikeBase.xz - worldPoint.xz;
    float dist2 = max(dot(toStrike, toStrike), 1.0);
    float distXZ = sqrt(dist2);
    vec2 dirXZ = toStrike / distXZ;
    float rHoriz = max(length(R.xz), 1e-4);
    float azCos = dot(R.xz / rHoriz, dirXZ);
    float az2 = 2.0 * max(1.0 - azCos, 0.0);
    float hitY = (worldPoint.y - strikeBase.y) + distXZ * (R.y / rHoriz);
    float vSoft = max(8.0, distXZ * sqrt(aa));
    float vMask = smoothstep(-vSoft, vSoft, hitY) * (1.0 - smoothstep(190.0 - vSoft, 190.0 + vSoft, hitY));
    float hT = clamp(hitY / 190.0, 0.0, 1.0), vProfile = mix(1.0, 0.32, hT * hT);
    float v0 = 0.00035 + 6.25 / dist2, e0 = v0 + aa;
    float v1 = 0.0045 + 196.0 / dist2, e1 = v1 + aa;
    float v2 = 0.045 + 1764.0 / dist2, e2 = v2 + aa;
    float l0 = exp(-0.5 * az2 / e0) * sqrt(v0 / e0);
    float l1 = exp(-0.5 * az2 / e1) * sqrt(v1 / e1);
    float l2 = exp(-0.5 * az2 / e2) * sqrt(v2 / e2);
    float f = 1.0 - min(ndv, 1.0), f2 = f * f, fresnel = 0.02 + 0.98 * f2 * f2 * f;
    float mask = smoothstep(0.0, 0.06, ndv) * smoothstep(0.0, 0.08, N.y) * smoothstep(0.0, 0.02, R.y) * smoothstep(0.0, 0.2, azCos);
    vec3 spec = vec3(0.86, 0.80, 1.0) * (0.55 * l0) + vec3(0.62, 0.50, 0.98) * (0.28 * l1 + 0.08 * l2);
    return spec * (fresnel * vMask * vProfile * mask * max(flash, 0.0) / (1.0 + 4.0e-6 * dist2));
}
`

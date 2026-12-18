// Ambient visibility in screen space. Reconstruct normals using the
// closer neighbour so a pilot crossing a far roof doesn't shade the sky.
export const contactShade = `
float csLinearZ(float d, vec2 clipZ) {
    return (clipZ.x * clipZ.y) / max(mix(clipZ.y, clipZ.x, d), 1e-6);
}

vec3 csViewPos(vec2 uv, float z, vec2 tanHalfFov) {
    return vec3((uv * 2.0 - 1.0) * tanHalfFov * z, -z);
}

float contactShade(sampler2D depthMap, vec2 uv, vec2 pixel, vec2 clipZ, vec2 tanHalfFov) {
    float dC = texture(depthMap, uv).r;
    if (dC >= 0.9999) return 1.0;
    float zC = csLinearZ(dC, clipZ);
    vec3 pC = csViewPos(uv, zC, tanHalfFov);
    vec2 uvMin = pixel * 0.5;
    vec2 uvMax = 1.0 - uvMin;
    vec2 uvR = uv + vec2(pixel.x, 0.0);
    vec2 uvL = uv - vec2(pixel.x, 0.0);
    vec2 uvU = uv + vec2(0.0, pixel.y);
    vec2 uvD = uv - vec2(0.0, pixel.y);
    float zR = csLinearZ(texture(depthMap, min(uvR, uvMax)).r, clipZ);
    float zL = csLinearZ(texture(depthMap, max(uvL, uvMin)).r, clipZ);
    float zU = csLinearZ(texture(depthMap, min(uvU, uvMax)).r, clipZ);
    float zD = csLinearZ(texture(depthMap, max(uvD, uvMin)).r, clipZ);
    bool useR = (uvR.x <= uvMax.x) && (uvL.x < uvMin.x || abs(zR - zC) < abs(zL - zC));
    bool useU = (uvU.y <= uvMax.y) && (uvD.y < uvMin.y || abs(zU - zC) < abs(zD - zC));
    vec3 dX = useR ? csViewPos(uvR, zR, tanHalfFov) - pC : pC - csViewPos(uvL, zL, tanHalfFov);
    vec3 dY = useU ? csViewPos(uvU, zU, tanHalfFov) - pC : pC - csViewPos(uvD, zD, tanHalfFov);
    vec3 nRaw = cross(dX, dY);
    vec3 n = nRaw * inversesqrt(max(dot(nRaw, nRaw), 1e-12));
    float worldR = clamp(0.16 + zC * 0.024, 0.16, 5.5);
    float meterPerPx = 2.0 * zC * tanHalfFov.y * pixel.y;
    float pxR = clamp(worldR / max(meterPerPx, 1e-6), 2.2, 14.0);
    float invMaxDist = 1.0 / max(pxR * meterPerPx * 1.6, 1e-4);
    float sinBias = clamp(0.12 + zC * 2.5e-5, 0.12, 0.22);
    const vec2 taps[8] = vec2[8](
        vec2(0.50, 0.00), vec2(-0.50, 0.00),
        vec2(0.00, 0.50), vec2(0.00, -0.50),
        vec2(0.7071, 0.7071), vec2(-0.7071, 0.7071),
        vec2(0.7071, -0.7071), vec2(-0.7071, -0.7071)
    );
    float occ = 0.0;
    for (int i = 0; i < 8; ++i) {
        vec2 tapUv = uv + taps[i] * pxR * pixel;
        if (any(lessThan(tapUv, uvMin)) || any(greaterThan(tapUv, uvMax))) continue;
        float dS = texture(depthMap, tapUv).r;
        if (dS >= 0.9999) continue;
        vec3 v = csViewPos(tapUv, csLinearZ(dS, clipZ), tanHalfFov) - pC;
        float dist2 = dot(v, v);
        float invDist = inversesqrt(max(dist2, 1e-10));
        float rNorm = (dist2 * invDist) * invMaxDist;
        if (rNorm < 1.0) {
            float elev = max(0.0, dot(n, v) * invDist - sinBias) / (1.0 - sinBias);
            float falloff = 1.0 - rNorm * rNorm;
            occ += elev * falloff * falloff;
        }
    }
    float farFade = 1.0 - smoothstep(clipZ.y * 0.50, clipZ.y * 0.85, zC);
    float ao = clamp(occ * 0.30 * farFade, 0.0, 1.0);
    return 1.0 - 0.43 * ao;
}
`

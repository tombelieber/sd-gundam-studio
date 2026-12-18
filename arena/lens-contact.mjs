// Ambient visibility in screen space. Reconstruct normals using the
// closer neighbour so a pilot crossing a far roof doesn't shade the sky.
export const contactShade = `
float csLinearZ(float d, vec2 clipZ) {
    return (clipZ.x * clipZ.y) / max(mix(clipZ.y, clipZ.x, d), 1e-6);
}

vec3 csViewPos(vec2 uv, float z, vec2 tanHalfFov) {
    return vec3((uv * 2.0 - 1.0) * tanHalfFov * z, -z);
}

// The contact pass uses ceil(extent / 2). Each even source dimension puts
// the destination centre on a texel boundary. Choose the upper texel for
// that tie and the nearest texel for odd dimensions.
ivec2 csSourcePixel(ivec2 extent) {
    ivec2 p = ivec2(gl_FragCoord.xy);
    return clamp(p * 2 + (1 - (extent & 1)), ivec2(0), extent - 1);
}

// Round opposite offsets symmetrically, including exact half-pixel ties.
ivec2 csTapOffset(vec2 tap, float pxRadius) {
    vec2 d = tap * pxRadius;
    vec2 a = abs(d);
    vec2 f = floor(a);
    return ivec2(sign(d) * (f + step(0.5, a - f)));
}

float contactShade(sampler2D depthMap, vec2 uv, vec2 pixel, vec2 clipZ, vec2 tanHalfFov) {
    ivec2 size = textureSize(depthMap, 0);
    ivec2 last = size - ivec2(1);
    ivec2 c = csSourcePixel(size);
    float dC = texelFetch(depthMap, c, 0).r;
    if (dC >= 0.9999) return 1.0;
    float zC = csLinearZ(dC, clipZ);
    vec2 centre = (vec2(c) + 0.5) * pixel;
    vec3 pC = csViewPos(centre, zC, tanHalfFov);
    ivec2 dx = ivec2(1,0), dy = ivec2(0,1);
    float zR = csLinearZ(texelFetch(depthMap, min(c + dx, last), 0).r, clipZ);
    float zL = csLinearZ(texelFetch(depthMap, max(c - dx, ivec2(0)), 0).r, clipZ);
    float zU = csLinearZ(texelFetch(depthMap, min(c + dy, last), 0).r, clipZ);
    float zD = csLinearZ(texelFetch(depthMap, max(c - dy, ivec2(0)), 0).r, clipZ);
    bool useR = c.x < last.x && (c.x == 0 || abs(zR - zC) < abs(zL - zC));
    bool useU = c.y < last.y && (c.y == 0 || abs(zU - zC) < abs(zD - zC));
    vec2 right = vec2(pixel.x, 0.), up = vec2(0., pixel.y);
    vec3 dX = useR ? csViewPos(centre + right, zR, tanHalfFov) - pC : pC - csViewPos(centre - right, zL, tanHalfFov);
    vec3 dY = useU ? csViewPos(centre + up, zU, tanHalfFov) - pC : pC - csViewPos(centre - up, zD, tanHalfFov);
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
        ivec2 tap = c + csTapOffset(taps[i], pxR);
        if (any(lessThan(tap, ivec2(0))) || any(greaterThan(tap, last))) continue;
        float dS = texelFetch(depthMap, tap, 0).r;
        vec2 tapUv = (vec2(tap) + 0.5) * pixel;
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

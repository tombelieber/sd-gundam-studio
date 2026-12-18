export const velocityBlur = `
vec3 refineVelocity(sampler2D hdr, vec2 uv, vec2 aspect, vec2 motion, float dash, vec3 original) {
    vec2 safeAspect = max(aspect, vec2(1e-4));
    vec2 rel = (uv - 0.5) * safeAspect;
    float radius = length(rel);
    float edge = smoothstep(0.18, 0.56, radius);
    float dashAmt = clamp(dash, 0.0, 1.0);
    vec2 radial = rel / max(radius, 1e-4);
    vec2 vel = motion + radial * (dashAmt * 0.5);
    float speed = length(vel);
    float drive = clamp(speed + dashAmt * 0.75, 0.0, 1.0) * edge;
    if (drive <= 1e-4) return original;
    vec2 dir = (speed > 1e-4) ? (vel / speed) : radial;
    vec2 uvDir = dir/safeAspect;
    uvDir *= inversesqrt(max(dot(uvDir,uvDir),1e-6));
    float span = min(0.010, 0.010 * drive);
    vec2 stepUv = uvDir * (span * 0.5);
    const vec3 lumaW = vec3(0.2126, 0.7152, 0.0722);
    vec3 base = max(original, vec3(0.0));
    float baseLuma = dot(base, lumaW);
    float wSum = 0.36 / (1.0 + baseLuma);
    vec3 accum = base * wSum;
    for (int i = 1; i <= 2; ++i) {
        float tapW = (i == 1) ? 0.22 : 0.10;
        vec2 off = stepUv * float(i);
        vec3 sPos = max(texture(hdr, clamp(uv + off, vec2(0.0), vec2(1.0))).rgb, vec3(0.0));
        vec3 sNeg = max(texture(hdr, clamp(uv - off, vec2(0.0), vec2(1.0))).rgb, vec3(0.0));
        float wPos = tapW / (1.0 + dot(sPos, lumaW));
        float wNeg = tapW / (1.0 + dot(sNeg, lumaW));
        accum += sPos * wPos + sNeg * wNeg;
        wSum += wPos + wNeg;
    }
    vec3 smeared = accum / max(wSum, 1e-4);
    return mix(original, smeared, clamp(drive / (1.0 + baseLuma * 0.35), 0.0, 1.0));
}
`

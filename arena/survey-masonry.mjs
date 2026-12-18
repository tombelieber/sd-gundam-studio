export const brickwork = /* glsl */`
vec2 brPulse(vec2 x, vec2 w, vec2 fw) {
    vec2 xf = fract(x), a = xf - 0.5 * fw, b = xf + 0.5 * fw;
    return ((floor(b) * w + min(fract(b), w)) - (floor(a) * w + min(fract(a), w))) / fw;
}
float brNoise(vec2 q) {
    vec2 i = floor(q), f = fract(q);
    f *= f * (3.0 - 2.0 * f);
    vec2 c0 = mod(i, 512.0), c1 = mod(i + 1.0, 512.0);
    float a = mix(hash21(c0), hash21(vec2(c1.x, c0.y)), f.x);
    float b = mix(hash21(vec2(c0.x, c1.y)), hash21(c1), f.x);
    return mix(a, b, f.y);
}
vec3 brickRelief(vec3 base, vec3 albedo, vec3 n, vec3 p, vec3 sun, float wet, float night, float detail, vec3 footprint) {
    vec3 nn = n / max(length(n), 1e-5);
    vec2 hn = nn.xz / max(length(nn.xz), 1e-4);
    vec3 T = vec3(hn.y, 0.0, -hn.x);
    vec2 mp = vec2(dot(p.xz, T.xz), p.y) * 5.0;
    vec2 uv = mp / vec2(0.225, 0.073);
    vec2 fw = max(vec2(dot(footprint.xz,abs(T.xz)),footprint.y) * 5. / vec2(.225, .073), vec2(1e-4));
    float det = clamp(detail, 0.0, 1.0);
    float wWet = clamp(wet, 0.0, 1.0);
    float nht = clamp(night, 0.0, 1.0);
    float r = max(albedo.r, 1e-4);
    float gr = albedo.g / r;
    float br = albedo.b / r;
    float aLum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    float clay = (1.0 - smoothstep(0.12, 0.28, abs(nn.y)))
        * smoothstep(0.02, 0.065, albedo.r)
        * smoothstep(0.016, 0.05, albedo.r - max(albedo.g, albedo.b))
        * smoothstep(0.025, 0.08, gr) * (1.0 - smoothstep(0.43, 0.56, gr))
        * (1.0 - smoothstep(0.36, 0.50, br)) * (1.0 - smoothstep(0.04, 0.14, br - gr))
        * (1.0 - smoothstep(0.22, 0.34, gr - br))
        * (1.0 - smoothstep(0.46, 0.66, albedo.r)) * (1.0 - smoothstep(0.25, 0.40, aLum));
    float lod = (1.0 - smoothstep(0.22, 0.63, fw.x)) * (1.0 - smoothstep(0.22, 0.63, fw.y)) * det;
    float lodFine = (1.0 - smoothstep(0.05, 0.18, max(fw.x * 2.5, fw.y * 1.4))) * det;
    float lodMacro = (1.0 - smoothstep(0.25, 0.85, max(fw.x, fw.y))) * det;
    vec2 uvs = vec2(uv.x + 0.5 * mod(floor(uv.y), 2.0), uv.y);
    vec2 cell = mod(floor(uvs), 512.0);
    vec2 mw = vec2(0.009 / 0.225, 0.009 / 0.073);
    vec2 m = brPulse(uvs, mw, fw);
    float mortar = clamp((m.x + m.y - m.x * m.y) * lod, 0.0, 1.0);
    vec2 edge = (brPulse(uvs + 0.5 * mw, mw, fw) - brPulse(uvs - 0.5 * mw, mw, fw)) * lod * (1.0 - mortar);
    float h1 = hash21(cell) - 0.5;
    float h2 = hash21(cell + vec2(37.1, 17.3)) - 0.5;
    float macro = (brNoise(mp * vec2(1.4, 1.8)) - 0.5) * lodMacro;
    float grain = (brNoise(mp * vec2(16.0, 20.0) + vec2(h1, h2) * 19.0) - 0.5) * lodFine;
    vec3 L = sun / max(length(sun), 1e-4);
    float ndl = max(dot(nn, L), 0.0);
    float sunVis = (1.0 - nht) * smoothstep(0.0, 0.25, ndl);
    float dSun = clamp((edge.x * dot(L, T) + edge.y * L.y) * 0.28 + h2 * 0.03 * lod, -0.32, 0.32);
    float edgeLight = clamp(dSun * sunVis * (0.42 + 0.25 * (1.0 - ndl)) + edge.y * (0.045 + 0.04 * wWet) * (1.0 - 0.7 * nht), -0.16, 0.16);
    float mottle = 1.0 + h1 * 0.24 * lod + macro * (0.16 + 0.04 * wWet) + grain * 0.14;
    vec3 kiln = vec3(1.0 + (h2*.08 + .11)*lod, 1.0 + (.171 - h2*.055)*lod, 1.0 - (.14 + h2*.075)*lod);
    vec3 brickCol = base * mottle * kiln * mix(1.0, 1.04, lod) * (1.0 - 0.04 * wWet * lod) * (1.0 + edgeLight);
    float bLum = dot(base, vec3(0.2126, 0.7152, 0.0722));
    vec3 limeCol = mix(base * 0.45, vec3(bLum) * vec3(1.04, 1., 0.96) * 1.44, .71) * (1.0 - 0.2 * wWet) * (1.0 + macro * 0.18);
    vec3 kilnLight = mix(brickCol, limeCol, mortar);
    float daylight = (1.-nht) * (1.-.44*wWet);
    vec3 porous = vec3(.067,.041,.037) * (.92 + .12*macro+.14*h1*lod);
    vec3 face = p-vec3(-331.06003,0.,77.192215);
    float x = abs(dot(face.xz,vec2(.96612,.25810)))*5.;
    float row = p.y*5.;
    float xBay = abs(x-(x<8.443?6.613:10.27));
    float under = min(abs(row-3.19),abs(row-4.375));
    float shadow = 1. - .23*(1.-smoothstep(.0,.19,under))*(1.-smoothstep(1.18,1.38,xBay));
    shadow *= 1.-.23*(1.-smoothstep(0.,.29,abs(row-7.375)));
    shadow *= .78+.22*smoothstep(.0,.205,abs(x-8.37));
    kilnLight += porous * daylight * lodMacro;
    return mix(base,max(kilnLight,vec3(0.))*mix(1.,shadow,lodMacro*max(dot(nn,vec3(.258,0.,-.966)),0.)),clay);
}

vec3 caseGlass(vec3 base, vec3 albedo, vec3 n, vec3 view, vec3 position, float night, float wet, vec3 fp) {
    vec3 N = normalize(n), fn = vec3(0.258, 0.0, -0.966), t = vec3(0.966, 0.0, 0.258);
    vec2 uv = vec2(dot(position * 5.0, t), position.y * 5.0);
    float aa = 1.0 / (1.0 + 4.0 * length(fp)*5.0), lum = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
    float ch = max(albedo.r, max(albedo.g, albedo.b)) - min(albedo.r, min(albedo.g, albedo.b));
    float m = smoothstep(0.55, 0.85, dot(N, fn)) * (1.0 - smoothstep(0.09, 0.15, lum)) * (1.0 - smoothstep(0.012, 0.032, ch)) * (1.0 - smoothstep(0.004, 0.022, albedo.r - albedo.b));
    if (m <= 0.001) return base;
    vec2 wv = vec2(sin(uv.x * 3.1 + uv.y * 1.7), cos(uv.y * 2.7 - uv.x * 1.9)) * (0.025 * aa);
    vec3 gN = normalize(N + t * wv.x + vec3(0.0, wv.y, 0.0)), R = reflect(view, gN);
    float k = 1.0 - clamp(dot(gN, -view), 0.0, 1.0), fres = mix(0.04 + 0.02 * wet, 1.0, k * k * k * k * k);
    float az = atan(R.z, R.x + .00001), up = smoothstep(-0.08, 0.42, R.y);
    vec3 sky = mix(vec3(0.44, 0.53, 0.61), vec3(0.025, 0.04, 0.075), night) * (0.85 + 0.15 * sin(az * 2.0 + R.y * 3.0));
    float glint = pow(0.5 + 0.49 * sin(az * 7.0 + 1.1), 8.0) * smoothstep(-0.45, -0.05, R.y);
    vec3 st = mix(vec3(.092,.105,.116), vec3(0.28, 0.17, 0.08), (0.3 + 0.7 * night) * glint);
    vec2 cell = floor(uv / vec2(1.5, 2.4)), loc = fract(uv / vec2(1.5, 2.4)) - 0.5;
    float win = step(0.501, hash21(cell)) * (1.0 - smoothstep(0.2, 0.46, abs(loc.x))) * (1.0 - smoothstep(0.2, 0.46, abs(loc.y)));
    return mix(base, base * .66 + vec3(.019,.023,.025)*(1.-night) + vec3(0.22, 0.11, 0.035) * (win * smoothstep(0.15, 0.85, night) * (1.0 - fres) * aa) + mix(st, sky, up) * fres * (0.65 + 0.25 * wet), m);
}
`

// Shared pure WGSL shader: Volumetric Sky, Clouds & God-Rays (Dawn / Day / Golden / Neon Night / Typhoon)
// Consumable identically by Three.js WebGPU (r188+) and native Rust wgpu (crates/native-client).

struct SkyUniforms {
    sun_dir: vec3<f32>,
    time_sec: f32,
    cloud_cover: f32,
    night_factor: f32,
    golden_factor: f32,
    typhoon_factor: f32,
};

fn sky_hash(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(127.1, 311.7))) * 43758.5453123);
}

fn sky_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec2<f32>(3.0) - 2.0 * f);
    let a = sky_hash(i);
    let b = sky_hash(i + vec2<f32>(1.0, 0.0));
    let c = sky_hash(i + vec2<f32>(0.0, 1.0));
    let d = sky_hash(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn sky_fbm(p_in: vec2<f32>) -> f32 {
    var p = p_in;
    var acc = 0.0;
    var amp = 0.5;
    for (var i = 0; i < 4; i = i + 1) {
        acc = acc + sky_noise(p) * amp;
        p = p * 2.03 + vec2<f32>(17.1, 31.7);
        amp = amp * 0.5;
    }
    return acc;
}

fn eval_volumetric_sky(ray_dir: vec3<f32>, u: SkyUniforms) -> vec3<f32> {
    let dir = normalize(ray_dir);
    let sun = normalize(u.sun_dir);
    let elev = clamp(dir.y, 0.0, 1.0);

    // Physically inspired Rayleigh + Golden-Hour + Typhoon palettes
    let day_zenith = vec3<f32>(0.10, 0.28, 0.62);
    let day_horizon = vec3<f32>(0.62, 0.78, 0.94);
    let golden_horizon = vec3<f32>(1.05, 0.48, 0.18);
    let night_zenith = vec3<f32>(0.015, 0.025, 0.055);
    let night_horizon = vec3<f32>(0.06, 0.08, 0.14);

    let zenith = mix(day_zenith, night_zenith, u.night_factor);
    var horizon = mix(day_horizon, golden_horizon, u.golden_factor);
    horizon = mix(horizon, night_horizon, u.night_factor);
    horizon = mix(horizon, vec3<f32>(0.22, 0.26, 0.30), u.typhoon_factor * 0.7);

    var color = mix(horizon, zenith, pow(elev, 0.55));

    // Mie sun halo + god-ray scattering
    let cos_sun = max(0.0, dot(dir, sun));
    let mie = pow(cos_sun, 18.0) * 0.45 + pow(cos_sun, 220.0) * 2.8;
    let sun_tint = mix(vec3<f32>(1.0, 0.96, 0.88), vec3<f32>(1.0, 0.52, 0.22), u.golden_factor);
    color = color + sun_tint * mie * (1.0 - u.night_factor) * (1.0 - u.typhoon_factor * 0.65);

    // Planar ray-marched cloud deck (4 lightweight slices for 120Hz budget)
    if (dir.y > 0.02) {
        let uv_base = dir.xz / max(dir.y, 0.08) * 1.4 + vec2<f32>(u.time_sec * 0.015, u.time_sec * 0.006);
        let density = smoothstep(0.55 - u.cloud_cover * 0.35, 0.88, sky_fbm(uv_base));
        let silver_lining = pow(cos_sun, 6.0) * 0.65 * (1.0 - u.night_factor);
        let cloud_col = mix(
            mix(vec3<f32>(0.92, 0.95, 1.0), vec3<f32>(1.0, 0.64, 0.42), u.golden_factor),
            vec3<f32>(0.10, 0.14, 0.22),
            u.night_factor,
        ) + vec3<f32>(silver_lining);
        color = mix(color, cloud_col, density * smoothstep(0.02, 0.22, dir.y) * 0.82);
    }

    return color;
}

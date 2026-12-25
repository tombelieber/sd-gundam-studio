// Shared pure WGSL shader: Wet Asphalt Puddle Reflections + Concentric Raindrop Ripples
// Consumable identically by Three.js WebGPU (r188+) and native Rust wgpu (crates/native-client).

struct WetRoadUniforms {
    wetness: f32,
    night_factor: f32,
    time_sec: f32,
    neon_strength: f32,
};

fn road_hash(p: vec2<f32>) -> f32 {
    return fract(sin(dot(p, vec2<f32>(41.3, 289.7))) * 15731.743);
}

fn puddle_mask(world_xz: vec2<f32>, wetness: f32) -> f32 {
    let coarse = road_hash(floor(world_xz * 0.18));
    let fine = sin(world_xz.x * 0.42) * cos(world_xz.y * 0.37) * 0.5 + 0.5;
    let pool = smoothstep(0.72 - wetness * 0.45, 0.92 - wetness * 0.35, coarse * 0.45 + fine * 0.55);
    return pool * clamp(wetness, 0.0, 1.0);
}

fn rain_ripple_normal(world_xz: vec2<f32>, time_sec: f32, wetness: f32) -> vec2<f32> {
    if (wetness < 0.15) {
        return vec2<f32>(0.0);
    }
    let cell = floor(world_xz * 1.4);
    let local = fract(world_xz * 1.4) - vec2<f32>(0.5);
    let seed = road_hash(cell);
    let phase = fract(time_sec * 1.25 + seed);
    let dist = length(local);
    let ring = sin((dist - phase * 0.48) * 52.0) * exp(-abs(dist - phase * 0.48) * 18.0) * (1.0 - phase);
    let dir = local / max(dist, 0.001);
    return dir * ring * wetness * 0.22;
}

fn eval_wet_asphalt_ssr(
    base_albedo: vec3<f32>,
    world_xz: vec2<f32>,
    reflect_dir: vec3<f32>,
    neon_sample: vec3<f32>,
    sky_sample: vec3<f32>,
    cos_theta: f32,
    u: WetRoadUniforms,
) -> vec3<f32> {
    let pool = puddle_mask(world_xz, u.wetness);
    let darkened = base_albedo * (1.0 - u.wetness * 0.32 - pool * 0.18);
    let fresnel = 0.04 + 0.96 * pow(1.0 - clamp(cos_theta, 0.0, 1.0), 5.0);
    let refl = mix(sky_sample * 0.45, neon_sample * (1.2 + u.night_factor * 1.1) * u.neon_strength, 0.55 + u.night_factor * 0.35);
    let glint = pool * fresnel * (0.35 + u.wetness * 0.65);
    let sheen = smoothstep(0.35, 0.95, reflect_dir.y) * 0.08 * u.wetness;
    return darkened + refl * glint + sky_sample * sheen;
}

// Shared pure WGSL shader: Photogrammetry Relighting for Official Dec 2026 HKSAR 3D-PHOTO Tiles
// Transforms baked-daylight KTX2 photogrammetry into Day / Golden Sunset / Neon Night / Typhoon Rain
// using geometric screen-space face normals, vertical glass window lighting, and horizontal wet sheen.
// Consumable identically by Three.js WebGPU TSL (arena/hk3d-relight-tsl.mjs) and native Rust wgpu.

struct Hk3dRelightUniforms {
    eye_pos: vec3<f32>,
    time_sec: f32,
    sun_dir: vec3<f32>,
    night_factor: f32,
    fog_color: vec3<f32>,
    golden_factor: f32,
    wetness: f32,
    fog_density: f32,
    _pad0: f32,
    _pad1: f32,
};

fn hk3d_hash21(p: vec2<f32>) -> f32 {
    var q = fract(p * vec2<f32>(123.34, 456.21));
    q = q + vec2<f32>(dot(q, q + vec2<f32>(45.32)));
    return fract(q.x * q.y);
}

fn eval_hk3d_relight(
    albedo: vec3<f32>,
    world_pos: vec3<f32>,
    face_norm_in: vec3<f32>,
    u: Hk3dRelightUniforms,
) -> vec3<f32> {
    let n = normalize(face_norm_in);
    let to_cam = u.eye_pos - world_pos;
    let dist = length(to_cam);
    let view_dir = to_cam / max(dist, 0.001);
    let sun = normalize(u.sun_dir);
    let ndl = max(dot(n, sun), 0.0);

    // 1. Day + Golden Hour directional relighting (preserves photographic facade crispness)
    let day_lift = 0.90 + ndl * 0.22;
    let golden_tint = mix(vec3<f32>(0.84, 0.70, 0.78), vec3<f32>(1.36, 0.84, 0.50), ndl);
    var lit = albedo * mix(vec3<f32>(day_lift), golden_tint, u.golden_factor * 0.90);

    // 2. Neon Night: deep harbour midnight + clean vertical curtain-wall windows (zero ground confetti)
    if (u.night_factor > 0.01) {
        let night_base = albedo * vec3<f32>(0.11, 0.14, 0.24);
        let is_wall = 1.0 - smoothstep(0.12, 0.26, abs(n.y));
        let above_ground = smoothstep(1.8, 4.5, world_pos.y + 1.0);
        let side_u = select(world_pos.x, world_pos.z, abs(n.x) > abs(n.z));
        let win_uv = vec2<f32>(side_u * 1.15, (world_pos.y + 1.0) * 1.35);
        let cell = floor(win_uv);
        let fuv = fract(win_uv);
        let pane = smoothstep(0.12, 0.22, fuv.x) * (1.0 - smoothstep(0.78, 0.88, fuv.x))
                 * smoothstep(0.16, 0.28, fuv.y) * (1.0 - smoothstep(0.72, 0.84, fuv.y));
        let rnd = hk3d_hash21(cell + vec2<f32>(floor(world_pos.x * 0.04), floor(world_pos.z * 0.04)));
        let occupied = step(0.62, rnd);
        let warm_col = vec3<f32>(1.05, 0.74, 0.36);
        let cool_col = vec3<f32>(0.48, 0.84, 1.12);
        let win_col = mix(warm_col, cool_col, step(0.72, fract(rnd * 9.31)));
        let dist_fade = 1.0 - smoothstep(160.0, 520.0, dist);
        let win_mask = mix(0.16, pane * occupied, dist_fade);

        // Broad smooth street-corridor neon wash strictly on true vertical lower facades
        let street_band = smoothstep(0.8, 2.2, world_pos.y + 1.0)
            * (1.0 - smoothstep(3.0, 6.2, world_pos.y + 1.0))
            * is_wall;
        let block_wave = sin(world_pos.x * 0.08 + world_pos.z * 0.06) * 0.5 + 0.5;
        let neon_hue = mix(vec3<f32>(0.95, 0.22, 0.56), vec3<f32>(0.14, 0.82, 1.05), block_wave);
        let neon_spill = neon_hue * street_band * 0.20;

        // Subtle purple-pearl architectural floodlight on Kai Tak Stadium & bright landmarks
        let lum = dot(albedo, vec3<f32>(0.299, 0.587, 0.114));
        let landmark_flood = vec3<f32>(0.32, 0.24, 0.58) * smoothstep(0.36, 0.78, lum) * 0.42;

        let night_col = night_base
            + win_col * is_wall * above_ground * win_mask * 0.78
            + neon_spill
            + landmark_flood;
        lit = mix(lit, night_col, clamp(u.night_factor, 0.0, 1.0));
    }

    // 3. Typhoon Rain: darken horizontal roads/roofs & add Fresnel wet specular sheen
    if (u.wetness > 0.01) {
        let is_horiz = smoothstep(0.60, 0.85, n.y);
        let fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, view_dir), 0.0), 4.0);
        let ripple = sin(world_pos.x * 3.1 + u.time_sec * 4.0) * cos(world_pos.z * 2.9 - u.time_sec * 3.6) * 0.5 + 0.5;
        let wet_dark = mix(1.0, 0.72, u.wetness * is_horiz);
        let spec_col = mix(vec3<f32>(0.62, 0.74, 0.88), vec3<f32>(0.42, 0.64, 0.96), u.night_factor);
        lit = lit * wet_dark + spec_col * is_horiz * fres * u.wetness * (0.45 + 0.25 * ripple);
    }

    // 4. Atmospheric aerial perspective matching Victoria Harbour sky
    let fog_k = 1.0 - exp(-dist * u.fog_density);
    return mix(lit, u.fog_color, clamp(fog_k, 0.0, 0.82));
}

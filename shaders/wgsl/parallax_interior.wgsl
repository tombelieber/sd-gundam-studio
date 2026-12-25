// Shared pure WGSL shader: Single-Pass 3D Parallax Interior Mapping + IOR 1.52 Fresnel Glass
// Consumable identically by Three.js WebGPU (r188+) and native Rust wgpu (crates/native-client).

struct ParallaxUniforms {
    eye_pos: vec3<f32>,
    night_factor: f32,
    sun_dir: vec3<f32>,
    rain_wetness: f32,
    time_sec: f32,
    room_depth: f32,
    ior: f32,
    _pad: f32,
};

fn hash21(p: vec2<f32>) -> f32 {
    var q = fract(p * vec2<f32>(123.34, 456.21));
    q = q + vec2<f32>(dot(q, q + vec2<f32>(45.32)));
    return fract(q.x * q.y);
}

fn schlick_fresnel_glass(cos_theta: f32, ior: f32) -> f32 {
    let r0_sqrt = (1.0 - ior) / (1.0 + ior);
    let r0 = r0_sqrt * r0_sqrt; // ~0.0426 for IOR 1.52 architectural glazing
    let m = clamp(1.0 - clamp(cos_theta, 0.0, 1.0), 0.0, 1.0);
    let m2 = m * m;
    return r0 + (1.0 - r0) * (m2 * m2 * m);
}

fn subtropical_weathering_ao(world_pos: vec3<f32>, normal: vec3<f32>, wetness: f32) -> f32 {
    let streak = sin(world_pos.x * 1.9 + world_pos.z * 1.3) * 0.5 + 0.5;
    let height_ao = clamp(0.68 + world_pos.y * 0.015, 0.68, 1.0);
    let damp_darken = 1.0 - wetness * (0.14 + 0.10 * streak) * (1.0 - abs(normal.y));
    return height_ao * damp_darken;
}

fn eval_parallax_interior(
    uv_window: vec2<f32>,
    tangent_view: vec3<f32>,
    room_seed: vec2<f32>,
    night_factor: f32,
    room_depth: f32,
) -> vec3<f32> {
    let cell_uv = fract(uv_window) * 2.0 - vec2<f32>(1.0);
    let v = normalize(vec3<f32>(tangent_view.x, tangent_view.y, max(0.08, tangent_view.z)));
    let inv_v = vec3<f32>(1.0) / max(abs(v), vec3<f32>(0.0001));
    let signs = sign(v);

    // Distance to unit-box interior walls, floor, ceiling, and rear partition
    let t_walls = (signs * vec3<f32>(1.0, 1.0, room_depth) - vec3<f32>(cell_uv.x, cell_uv.y, 0.0)) * inv_v;
    let t_hit = min(min(max(t_walls.x, 0.0), max(t_walls.y, 0.0)), max(t_walls.z, 0.0));
    let hit_p = vec3<f32>(cell_uv.x, cell_uv.y, 0.0) + v * t_hit;

    let rnd = hash21(room_seed);
    let occupied = step(0.42 - night_factor * 0.25, rnd);
    let warm_office = vec3<f32>(1.0, 0.78, 0.48);
    let cool_led = vec3<f32>(0.68, 0.86, 1.0);
    let lamp_color = mix(warm_office, cool_led, step(0.55, fract(rnd * 7.13)));

    let is_ceiling = smoothstep(0.86, 0.99, hit_p.y);
    let is_floor = smoothstep(-0.86, -0.99, hit_p.y);
    let blinds = step(0.65, fract((cell_uv.y + 1.0) * 6.0)) * step(0.5, fract(rnd * 3.71));

    var interior = vec3<f32>(0.11, 0.12, 0.14);
    interior = mix(interior, vec3<f32>(0.24, 0.23, 0.21), is_floor * 0.6);
    interior = mix(interior, vec3<f32>(0.85, 0.88, 0.92), is_ceiling * 0.35);
    interior = interior + lamp_color * occupied * (0.28 + 0.95 * is_ceiling + 0.35 * night_factor);
    interior = interior * (1.0 - blinds * 0.42);
    return interior * (0.25 + 1.35 * night_factor);
}

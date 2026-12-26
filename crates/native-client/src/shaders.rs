// Embeds and composes the 3 shared pure WGSL shaders consumed by BOTH
// Three.js WebGPU (atelier-05) and native Rust wgpu (crates/native-client).

pub const SHARED_VOLUMETRIC_SKY: &str = include_str!("../../../shaders/wgsl/volumetric_sky.wgsl");
pub const SHARED_PARALLAX_INTERIOR: &str = include_str!("../../../shaders/wgsl/parallax_interior.wgsl");
pub const SHARED_WET_ASPHALT_SSR: &str = include_str!("../../../shaders/wgsl/wet_asphalt_ssr.wgsl");
pub const SHARED_HK3D_RELIGHT: &str = include_str!("../../../shaders/wgsl/hk3d_relight.wgsl");

const CAMERA_UNIFORM_WGSL: &str = r#"
struct FrameUniforms {
    view_proj: mat4x4<f32>,
    inv_view_proj: mat4x4<f32>,
    eye_pos: vec4<f32>,      // xyz = eye, w = time_sec
    sun_dir: vec4<f32>,      // xyz = dir, w = night_factor
    atmosphere: vec4<f32>,   // x = golden, y = typhoon, z = cloud_cover, w = wetness
};

fn aces_tonemap(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn fog_blend(col: vec3<f32>, dist: f32, f: FrameUniforms) -> vec3<f32> {
    let fog_day = vec3<f32>(0.54, 0.68, 0.84);
    let fog_golden = vec3<f32>(0.76, 0.50, 0.36);
    let fog_night = vec3<f32>(0.025, 0.04, 0.09);
    let fc = mix(mix(fog_day, fog_golden, f.atmosphere.x), fog_night, f.sun_dir.w);
    let k = 1.0 - exp(-dist * 0.00042);
    return mix(col, fc, clamp(k, 0.0, 0.62));
}
"#;

pub fn compose_sky_shader() -> String {
    format!(
        r#"{SHARED_VOLUMETRIC_SKY}
{CAMERA_UNIFORM_WGSL}

@group(0) @binding(0)
var<uniform> frame: FrameUniforms;

struct SkyOut {{
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) ndc: vec2<f32>,
}};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> SkyOut {{
    var p = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    var out: SkyOut;
    out.ndc = p[vid];
    out.clip_pos = vec4<f32>(p[vid], 0.9999, 1.0);
    return out;
}}

@fragment
fn fs_main(in: SkyOut) -> @location(0) vec4<f32> {{
    let far_h = frame.inv_view_proj * vec4<f32>(in.ndc, 1.0, 1.0);
    let far_p = far_h.xyz / max(far_h.w, 0.0001);
    let ray_dir = normalize(far_p - frame.eye_pos.xyz);

    var u: SkyUniforms;
    u.sun_dir = frame.sun_dir.xyz;
    u.time_sec = frame.eye_pos.w;
    u.cloud_cover = frame.atmosphere.z;
    u.night_factor = frame.sun_dir.w;
    u.golden_factor = frame.atmosphere.x;
    u.typhoon_factor = frame.atmosphere.y;

    let col = eval_volumetric_sky(ray_dir, u);
    return vec4<f32>(aces_tonemap(col), 1.0);
}}
"#
    )
}

pub fn compose_water_shader() -> String {
    format!(
        r#"{SHARED_VOLUMETRIC_SKY}
{SHARED_WET_ASPHALT_SSR}
{CAMERA_UNIFORM_WGSL}

@group(0) @binding(0)
var<uniform> frame: FrameUniforms;

struct WaterOut {{
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
}};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> WaterOut {{
    let s = 2600.0;
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-s, -s), vec2<f32>(s, -s), vec2<f32>(s, s),
        vec2<f32>(-s, -s), vec2<f32>(s, s), vec2<f32>(-s, s),
    );
    let xz = corners[vid];
    let wp = vec3<f32>(xz.x, -1.0, xz.y);
    var out: WaterOut;
    out.world_pos = wp;
    out.clip_pos = frame.view_proj * vec4<f32>(wp, 1.0);
    return out;
}}

@fragment
fn fs_main(in: WaterOut) -> @location(0) vec4<f32> {{
    let to_cam = frame.eye_pos.xyz - in.world_pos;
    let dist = length(to_cam);
    let view_dir = to_cam / max(dist, 0.001);
    let t = frame.eye_pos.w;

    // Animated harbour swell + rain ripples
    let w1 = sin(in.world_pos.x * 0.12 + t * 1.1) * cos(in.world_pos.z * 0.09 - t * 0.8);
    let w2 = sin(in.world_pos.x * 0.31 - in.world_pos.z * 0.24 + t * 1.7);
    let rip = rain_ripple_normal(in.world_pos.xz, t, frame.atmosphere.w * 0.3);
    let n = normalize(vec3<f32>(w1 * 0.035 + w2 * 0.018 + rip.x, 1.0, w2 * 0.025 + rip.y));

    let refl_dir = reflect(-view_dir, n);
    var su: SkyUniforms;
    su.sun_dir = frame.sun_dir.xyz;
    su.time_sec = t;
    su.cloud_cover = frame.atmosphere.z;
    su.night_factor = frame.sun_dir.w;
    su.golden_factor = frame.atmosphere.x;
    su.typhoon_factor = frame.atmosphere.y;
    let sky_sample = eval_volumetric_sky(vec3<f32>(refl_dir.x, abs(refl_dir.y) + 0.02, refl_dir.z), su);

    // Subtle Kai Tak / Victoria Harbour land apron around stadium & Kowloon shoreline
    let dx_kt = in.world_pos.x - 635.88;
    let dz_kt = in.world_pos.z - (-691.64);
    let in_kaitak_apron = (1.0 - smoothstep(42.0, 56.0, length(vec2<f32>(dx_kt * 0.85, dz_kt * 0.72))));
    let in_kowloon = smoothstep(-340.0, -560.0, in.world_pos.z);
    let land_mask = clamp(max(in_kaitak_apron, in_kowloon * 0.90), 0.0, 1.0);

    var wu: WetRoadUniforms;
    wu.wetness = clamp(0.18 + frame.atmosphere.w * 0.35, 0.0, 1.0);
    wu.night_factor = frame.sun_dir.w;
    wu.time_sec = t;
    wu.neon_strength = 0.25;

    let subtle_city = vec3<f32>(0.26, 0.20, 0.16);
    let sea_base = mix(vec3<f32>(0.015, 0.085, 0.145), vec3<f32>(0.008, 0.025, 0.06), frame.sun_dir.w);
    let fres = 0.06 + 0.94 * pow(1.0 - max(dot(n, view_dir), 0.0), 4.0);
    let sea_col = mix(sea_base, sky_sample * 0.92, fres * 0.72);

    // Clean architectural urban slate with subtle wet asphalt sheen (no checkerboard aliasing)
    let gx = smoothstep(0.46, 0.50, abs(fract(in.world_pos.x * 0.04) - 0.5));
    let gz = smoothstep(0.46, 0.50, abs(fract(in.world_pos.z * 0.04) - 0.5));
    let road_line = max(gx, gz);
    let urban_base = mix(vec3<f32>(0.075, 0.082, 0.095), vec3<f32>(0.038, 0.042, 0.050), road_line);
    let land_col = eval_wet_asphalt_ssr(urban_base, in.world_pos.xz, refl_dir, subtle_city, sky_sample * 0.25, max(dot(n, view_dir), 0.0), wu);

    let final_col = fog_blend(mix(sea_col, land_col, land_mask), dist, frame);
    return vec4<f32>(aces_tonemap(final_col), 1.0);
}}
"#
    )
}

pub fn compose_building_shader() -> String {
    format!(
        r#"{SHARED_PARALLAX_INTERIOR}
{CAMERA_UNIFORM_WGSL}

@group(0) @binding(0)
var<uniform> frame: FrameUniforms;

struct BldIn {{
    @location(0) local_pos: vec3<f32>,
    @location(1) local_norm: vec3<f32>,
    @location(2) center_ground: vec4<f32>, // cx, ground, cz, seed
    @location(3) size_pad: vec4<f32>,      // w, h, d, tint_mix
}};

struct BldOut {{
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_norm: vec3<f32>,
    @location(2) uv_win: vec2<f32>,
    @location(3) seed: f32,
    @location(4) tint_mix: f32,
}};

@vertex
fn vs_main(v: BldIn) -> BldOut {{
    let wp = vec3<f32>(
        v.center_ground.x + v.local_pos.x * v.size_pad.x,
        v.center_ground.y + (v.local_pos.y + 0.5) * v.size_pad.y,
        v.center_ground.z + v.local_pos.z * v.size_pad.z,
    );
    var out: BldOut;
    out.world_pos = wp;
    out.world_norm = normalize(v.local_norm);
    let side_u = select(wp.x, wp.z, abs(v.local_norm.x) > 0.5);
    out.uv_win = vec2<f32>(side_u * 1.85, wp.y * 2.15);
    out.seed = v.center_ground.w;
    out.tint_mix = v.size_pad.w;
    out.clip_pos = frame.view_proj * vec4<f32>(wp, 1.0);
    return out;
}}

@fragment
fn fs_main(in: BldOut) -> @location(0) vec4<f32> {{
    let n = normalize(in.world_norm);
    let to_cam = frame.eye_pos.xyz - in.world_pos;
    let dist = length(to_cam);
    let v = to_cam / max(dist, 0.001);
    let sun = normalize(frame.sun_dir.xyz);
    let ndl = max(dot(n, sun), 0.0);

    let warm_concrete = vec3<f32>(0.42, 0.39, 0.36);
    let blue_glass = vec3<f32>(0.18, 0.28, 0.40);
    let base = mix(warm_concrete, blue_glass, in.tint_mix);
    let ao = subtropical_weathering_ao(in.world_pos, n, frame.atmosphere.w);

    let sun_col = mix(vec3<f32>(1.0, 0.94, 0.86), vec3<f32>(1.0, 0.56, 0.28), frame.atmosphere.x) * (1.0 - frame.sun_dir.w * 0.85);
    let hemi = mix(vec3<f32>(0.14, 0.16, 0.22), vec3<f32>(0.36, 0.44, 0.56), n.y * 0.5 + 0.5);
    var lit = base * (hemi + sun_col * ndl * 1.15) * ao;

    if (abs(n.y) < 0.6) {{
        let fres = schlick_fresnel_glass(max(dot(n, v), 0.0), 1.52);
        let room_seed = floor(in.uv_win) + vec2<f32>(in.seed * 19.3, in.seed * 37.7);
        let tv = vec3<f32>(v.x, v.y, max(abs(v.z), 0.25));
        let interior = eval_parallax_interior(in.uv_win, tv, room_seed, clamp(frame.sun_dir.w + frame.atmosphere.x * 0.48, 0.0, 1.0), 1.2);
        // Subtle architectural curtain-wall mullions
        let mu = smoothstep(0.0, 0.10, abs(fract(in.uv_win.x) - 0.5));
        let mv = smoothstep(0.0, 0.12, abs(fract(in.uv_win.y) - 0.5));
        let pane = (1.0 - max(1.0 - mu, 1.0 - mv) * 0.72);
        let facade = mix(base * (hemi + sun_col * ndl * 0.9), interior * 0.62, 0.34 + fres * 0.28);
        lit = facade * (0.65 + 0.35 * pane) * ao;
    }}

    return vec4<f32>(aces_tonemap(fog_blend(lit, dist, frame)), 1.0);
}}
"#
    )
}

pub fn compose_landmark_shader() -> String {
    format!(
        r#"{CAMERA_UNIFORM_WGSL}

@group(0) @binding(0)
var<uniform> frame: FrameUniforms;

struct LmIn {{
    @location(0) pos_metal: vec4<f32>,
    @location(1) norm_rough: vec4<f32>,
    @location(2) color: vec4<f32>,
    @location(3) emissive: vec4<f32>,
}};

struct LmOut {{
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_norm: vec3<f32>,
    @location(2) color: vec4<f32>,
    @location(3) emissive: vec3<f32>,
    @location(4) metal_rough: vec2<f32>,
}};

@vertex
fn vs_main(v: LmIn) -> LmOut {{
    var out: LmOut;
    out.world_pos = v.pos_metal.xyz;
    out.world_norm = normalize(v.norm_rough.xyz);
    out.color = v.color;
    out.emissive = v.emissive.xyz;
    out.metal_rough = vec2<f32>(v.pos_metal.w, v.norm_rough.w);
    out.clip_pos = frame.view_proj * vec4<f32>(v.pos_metal.xyz, 1.0);
    return out;
}}

@fragment
fn fs_main(in: LmOut) -> @location(0) vec4<f32> {{
    let n = normalize(in.world_norm);
    let to_cam = frame.eye_pos.xyz - in.world_pos;
    let dist = length(to_cam);
    let v = to_cam / max(dist, 0.001);
    let l = normalize(frame.sun_dir.xyz);
    let h = normalize(l + v);

    let ndl = max(dot(n, l), 0.0);
    let ndh = max(dot(n, h), 0.0);
    let ndv = max(dot(n, v), 0.0);
    let rough = clamp(in.metal_rough.y, 0.08, 1.0);
    let metal = clamp(in.metal_rough.x, 0.0, 1.0);

    let sun_col = mix(vec3<f32>(1.0, 0.96, 0.90), vec3<f32>(1.0, 0.58, 0.30), frame.atmosphere.x) * (1.0 - frame.sun_dir.w * 0.72);
    let hemi = mix(vec3<f32>(0.18, 0.22, 0.30), vec3<f32>(0.55, 0.62, 0.78), n.y * 0.5 + 0.5);
    let spec_pow = mix(96.0, 6.0, rough);
    let fres = mix(0.04, 0.85, metal) + (1.0 - mix(0.04, 0.85, metal)) * pow(1.0 - ndv, 5.0);
    let spec = pow(ndh, spec_pow) * fres * sun_col * (1.5 - rough * 0.8);

    let diff = in.color.xyz * (1.0 - metal * 0.55) * (hemi + sun_col * ndl * 1.15);
    let em_boost = 0.75 + frame.sun_dir.w * 1.65 + frame.atmosphere.x * 0.55;
    let lit = diff + spec + in.emissive * em_boost;
    return vec4<f32>(aces_tonemap(fog_blend(lit, dist, frame)), 1.0);
}}
"#
    )
}

pub fn compose_hk3d_photo_shader() -> String {
    format!(
        r#"{SHARED_HK3D_RELIGHT}
{CAMERA_UNIFORM_WGSL}

@group(0) @binding(0)
var<uniform> frame: FrameUniforms;

@group(1) @binding(0)
var photo_tex: texture_2d<f32>;

@group(1) @binding(1)
var photo_samp: sampler;

struct PhotoIn {{
    @location(0) pos: vec3<f32>,
    @location(1) norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
}};

struct PhotoOut {{
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_norm: vec3<f32>,
    @location(2) uv: vec2<f32>,
}};

@vertex
fn vs_main(v: PhotoIn) -> PhotoOut {{
    var out: PhotoOut;
    out.world_pos = v.pos;
    out.world_norm = normalize(v.norm);
    out.uv = v.uv;
    out.clip_pos = frame.view_proj * vec4<f32>(v.pos, 1.0);
    return out;
}}

@fragment
fn fs_main(in: PhotoOut) -> @location(0) vec4<f32> {{
    let albedo = textureSample(photo_tex, photo_samp, in.uv).rgb;
    let fog_day = vec3<f32>(0.56, 0.72, 0.88);
    let fog_golden = vec3<f32>(0.78, 0.46, 0.34);
    let fog_night = vec3<f32>(0.035, 0.06, 0.12);
    let fc = mix(mix(fog_day, fog_golden, frame.atmosphere.x), fog_night, frame.sun_dir.w);

    var u: Hk3dRelightUniforms;
    u.eye_pos = frame.eye_pos.xyz;
    u.time_sec = frame.eye_pos.w;
    u.sun_dir = frame.sun_dir.xyz;
    u.night_factor = frame.sun_dir.w;
    u.fog_color = fc;
    u.golden_factor = frame.atmosphere.x;
    u.wetness = frame.atmosphere.w;
    u.fog_density = select(0.00046, 0.00062, frame.sun_dir.w > 0.5);
    u._pad0 = 0.0;
    u._pad1 = 0.0;

    let lit = eval_hk3d_relight(albedo, in.world_pos, in.world_norm, u);
    return vec4<f32>(aces_tonemap(lit), 1.0);
}}
"#
    )
}

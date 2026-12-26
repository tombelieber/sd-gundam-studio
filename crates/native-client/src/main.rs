mod renderer;
mod shaders;
mod world_pack;

use std::env;
use std::path::PathBuf;

fn parse_arg(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

fn run() -> Result<(), String> {
    let args: Vec<String> = env::args().collect();
    let hk3d_dir = parse_arg(&args, "--hk3d-dir").map(PathBuf::from);
    let world_dir = parse_arg(&args, "--world-dir")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("world-v2"));
    let camera = parse_arg(&args, "--camera").unwrap_or_else(|| "kaitak-hero".to_string());
    let time_preset = parse_arg(&args, "--time-preset").unwrap_or_else(|| "golden".to_string());
    let width: u32 = parse_arg(&args, "--width")
        .and_then(|s| s.parse().ok())
        .unwrap_or(3840);
    let height: u32 = parse_arg(&args, "--height")
        .and_then(|s| s.parse().ok())
        .unwrap_or(2160);
    let screenshot = parse_arg(&args, "--screenshot").map(PathBuf::from);

    let pack = if let Some(ref dir) = hk3d_dir {
        world_pack::load_hk3d_photo_pack(dir)?
    } else {
        world_pack::load_world_pack(&world_dir)?
    };
    // Verify linkage against headless simulation core and 15x12 km world bounds.
    let _sim_ctor: fn(&world_core::WorldAsset, u32) -> sim_core::RoomState = sim_core::RoomState::new;
    let _kt_tile = world_core::WorldBounds::tile_index_15x12(635.88, -691.64);
    let _ = (_sim_ctor, _kt_tile);

    if let Some(out_path) = screenshot {
        renderer::render_screenshot(&pack, &out_path, &camera, &time_preset, width, height)
    } else {
        renderer::run_windowed(&pack, &camera)
    }
}

fn main() {
    if let Err(err) = run() {
        eprintln!("[native-client] error: {err}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::shaders::{
        SHARED_HK3D_RELIGHT, SHARED_PARALLAX_INTERIOR, SHARED_VOLUMETRIC_SKY,
        SHARED_WET_ASPHALT_SSR, compose_building_shader, compose_hk3d_photo_shader,
        compose_landmark_shader, compose_sky_shader, compose_water_shader,
    };
    use super::world_pack::parse_w2c1_bytes;
    use naga::valid::{Capabilities, ValidationFlags, Validator};

    fn validate_wgsl(label: &str, src: &str) {
        let module = naga::front::wgsl::parse_str(src)
            .unwrap_or_else(|e| panic!("{label} WGSL parse failed:\n{}", e.emit_to_string(src)));
        let mut validator = Validator::new(ValidationFlags::all(), Capabilities::all());
        if let Err(e) = validator.validate(&module) {
            panic!("{label} WGSL validation failed: {e:?}");
        }
    }

    #[test]
    fn validate_shared_wgsl_shaders_via_naga() {
        validate_wgsl("shared/volumetric_sky", SHARED_VOLUMETRIC_SKY);
        validate_wgsl("shared/parallax_interior", SHARED_PARALLAX_INTERIOR);
        validate_wgsl("shared/wet_asphalt_ssr", SHARED_WET_ASPHALT_SSR);
        validate_wgsl("shared/hk3d_relight", SHARED_HK3D_RELIGHT);
        validate_wgsl("composed/sky", &compose_sky_shader());
        validate_wgsl("composed/water", &compose_water_shader());
        validate_wgsl("composed/building", &compose_building_shader());
        validate_wgsl("composed/landmark", &compose_landmark_shader());
        validate_wgsl("composed/hk3d_photo", &compose_hk3d_photo_shader());
    }

    #[test]
    fn w2c1_parser_and_sim_world_core_link_check() {
        let mut buf = Vec::new();
        buf.extend_from_slice(&world_core::WPK2_COLLISION_MAGIC.to_le_bytes());
        buf.extend_from_slice(&1u32.to_le_bytes());
        for v in [635.88f32, 0.0, -691.64, 12.0, 28.0, 10.0] {
            buf.extend_from_slice(&v.to_le_bytes());
        }
        let parsed = parse_w2c1_bytes(&buf).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(parsed.len(), 1);
        assert!((parsed[0].center_ground[0] - 635.88).abs() < 0.01);
        assert!((parsed[0].size_pad[1] - 28.0).abs() < 0.01);

        let bounds = world_core::WorldBounds::metro_15x12();
        assert!(bounds.east >= 1500.0 && bounds.west <= -1500.0);
        let (tx, tz) = world_core::WorldBounds::tile_index_15x12(635.88, -691.64);
        assert!(tx <= 5 && tz <= 4);

        let _sim_ctor: fn(&world_core::WorldAsset, u32) -> sim_core::RoomState = sim_core::RoomState::new;
        assert_eq!(sim_core::MAX_SEATS, 100);
        let _ = _sim_ctor;
    }
}

use bytemuck::{Pod, Zeroable};
use glam::{Mat3, Mat4, Quat, Vec3};
use serde::Deserialize;
use std::fs;
use std::path::Path;
use world_core::{WPK2_COLLISION_MAGIC, WorldBounds};

#[derive(Debug, Deserialize)]
pub struct WorldManifest {
    pub tiles: Vec<ManifestTile>,
    pub landmarks: Vec<ManifestLandmark>,
}

#[derive(Debug, Deserialize)]
pub struct ManifestTile {
    pub id: String,
    #[serde(rename = "collisionUri")]
    pub collision_uri: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ManifestLandmark {
    pub slug: String,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: f32,
    pub radius: Option<f32>,
    #[serde(rename = "meshUri")]
    pub mesh_uri: Option<String>,
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct BuildingInstance {
    pub center_ground: [f32; 4], // cx, ground, cz, seed
    pub size_pad: [f32; 4],      // full_w, h, full_d, tint_mix
}

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct LandmarkVertex {
    pub pos: [f32; 3],
    pub _p0: f32,
    pub normal: [f32; 3],
    pub _p1: f32,
    pub color: [f32; 4],
    pub emissive: [f32; 4],
}

pub struct LoadedWorldPack {
    pub bounds: WorldBounds,
    pub buildings: Vec<BuildingInstance>,
    pub landmark_verts: Vec<LandmarkVertex>,
    pub tile_count: usize,
    pub landmark_count: usize,
}

pub fn parse_w2c1_bytes(bytes: &[u8]) -> Result<Vec<BuildingInstance>, String> {
    if bytes.len() < 8 {
        return Err("W2C1 buffer too short".to_string());
    }
    let magic = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    if magic != WPK2_COLLISION_MAGIC {
        return Err(format!("invalid W2C1 magic: 0x{magic:08x}"));
    }
    let count = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
    let expected = 8usize
        .checked_add(count.checked_mul(24).ok_or_else(|| "W2C1 size overflow".to_string())?)
        .ok_or_else(|| "W2C1 total overflow".to_string())?;
    if bytes.len() < expected {
        return Err(format!("W2C1 truncated: {} < {}", bytes.len(), expected));
    }

    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let off = 8 + i * 24;
        let read_f32 = |o: usize| f32::from_le_bytes([bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]]);
        let cx = read_f32(off);
        let ground = read_f32(off + 4);
        let cz = read_f32(off + 8);
        let hw = read_f32(off + 12).max(0.25);
        let h = read_f32(off + 16).max(0.5);
        let hd = read_f32(off + 20).max(0.25);
        if !cx.is_finite() || !cz.is_finite() || !h.is_finite() {
            continue;
        }
        let seed = ((cx * 12.9898 + cz * 78.233).sin() * 43_758.547).fract().abs();
        let tint_mix = ((h / 55.0).clamp(0.0, 1.0) * 0.65 + seed * 0.35).clamp(0.0, 1.0);
        out.push(BuildingInstance {
            center_ground: [cx, ground, cz, seed],
            size_pad: [hw * 2.0, h, hd * 2.0, tint_mix],
        });
    }
    Ok(out)
}

pub fn load_landmark_glb(bytes: &[u8], meta: &ManifestLandmark) -> Result<Vec<LandmarkVertex>, String> {
    let gltf = gltf::Gltf::from_slice(bytes)
        .map_err(|e| format!("gltf parse failed for {}: {e}", meta.slug))?;
    let blob = gltf.blob.as_deref();
    let world_mat = Mat4::from_translation(Vec3::new(meta.x, meta.y, meta.z))
        * Mat4::from_rotation_y(meta.yaw);

    let mut out = Vec::new();
    for node in gltf.nodes() {
        let Some(mesh) = node.mesh() else { continue };
        let local_mat = Mat4::from_cols_array_2d(&node.transform().matrix());
        let xform = world_mat * local_mat;
        let norm_mat = Mat3::from_mat4(xform).inverse().transpose();

        for prim in mesh.primitives() {
            let reader = prim.reader(|_| blob);
            let Some(pos_iter) = reader.read_positions() else { continue };
            let positions: Vec<Vec3> = pos_iter.map(Vec3::from_array).collect();
            let normals: Option<Vec<Vec3>> = reader
                .read_normals()
                .map(|it| it.map(Vec3::from_array).collect());
            let indices: Vec<u32> = match reader.read_indices() {
                Some(it) => it.into_u32().collect(),
                None => (0..positions.len() as u32).collect(),
            };

            let mat = prim.material();
            let pbr = mat.pbr_metallic_roughness();
            let bc = pbr.base_color_factor();
            let metal = pbr.metallic_factor();
            let rough = pbr.roughness_factor();
            let em = mat.emissive_factor();

            for tri in indices.as_chunks::<3>().0 {
                let (i0, i1, i2) = (tri[0] as usize, tri[1] as usize, tri[2] as usize);
                if i0 >= positions.len() || i1 >= positions.len() || i2 >= positions.len() {
                    continue;
                }
                let p0 = xform.transform_point3(positions[i0]);
                let p1 = xform.transform_point3(positions[i1]);
                let p2 = xform.transform_point3(positions[i2]);
                let flat_n = (p1 - p0).cross(p2 - p0).normalize_or_zero();
                let verts = [(i0, p0), (i1, p1), (i2, p2)];
                for (idx, wp) in verts {
                    let n = normals
                        .as_ref()
                        .and_then(|ns| ns.get(idx).copied())
                        .map(|ln| (norm_mat * ln).normalize_or_zero())
                        .filter(|v| v.length_squared() > 0.01)
                        .unwrap_or(if flat_n.length_squared() > 0.01 { flat_n } else { Vec3::Y });
                    out.push(LandmarkVertex {
                        pos: wp.to_array(),
                        _p0: metal,
                        normal: n.to_array(),
                        _p1: rough,
                        color: bc,
                        emissive: [em[0], em[1], em[2], 1.0],
                    });
                }
            }
        }
    }
    let _ = Quat::IDENTITY;
    Ok(out)
}

pub fn load_world_pack(world_dir: &Path) -> Result<LoadedWorldPack, String> {
    let manifest_path = world_dir.join("manifest.json");
    let manifest_raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("failed to read {}: {e}", manifest_path.display()))?;
    let manifest: WorldManifest = serde_json::from_str(&manifest_raw)
        .map_err(|e| format!("failed to parse manifest.json: {e}"))?;

    let mut buildings = Vec::new();
    let mut tile_count = 0usize;
    for tile in &manifest.tiles {
        let Some(ref uri) = tile.collision_uri else { continue };
        let path = world_dir.join(uri.trim_start_matches('/'));
        if !path.is_file() {
            continue;
        }
        let bytes = fs::read(&path)
            .map_err(|e| format!("failed to read tile {}: {e}", tile.id))?;
        let parsed = parse_w2c1_bytes(&bytes)?;
        // Exclude raw HKSAR massing boxes directly inside handcrafted Blender landmark footprints
        // so hero stadiums, tracks, and towers render unobstructed.
        for b in parsed {
            let bx = b.center_ground[0];
            let bz = b.center_ground[2];
            let inside_landmark = manifest.landmarks.iter().any(|lm| {
                let r = lm.radius.unwrap_or(26.0).min(42.0) * 0.92;
                let dx = bx - lm.x;
                let dz = bz - lm.z;
                dx * dx + dz * dz < r * r
            });
            if !inside_landmark {
                buildings.push(b);
            }
        }
        tile_count += 1;
    }

    let mut landmark_verts = Vec::new();
    let mut landmark_count = 0usize;
    for lm in &manifest.landmarks {
        let Some(ref uri) = lm.mesh_uri else { continue };
        let path = world_dir.join(uri.trim_start_matches('/'));
        if !path.is_file() {
            continue;
        }
        let bytes = fs::read(&path)
            .map_err(|e| format!("failed to read landmark {}: {e}", lm.slug))?;
        let verts = load_landmark_glb(&bytes, lm)?;
        landmark_verts.extend(verts);
        landmark_count += 1;
    }

    Ok(LoadedWorldPack {
        bounds: WorldBounds::metro_15x12(),
        buildings,
        landmark_verts,
        tile_count,
        landmark_count,
    })
}

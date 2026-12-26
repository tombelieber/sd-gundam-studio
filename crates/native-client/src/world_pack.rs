use bytemuck::{Pod, Zeroable};
use glam::{DVec3, Mat3, Mat4, Quat, Vec3};
use serde::Deserialize;
use std::collections::BTreeMap;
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

#[repr(C)]
#[derive(Copy, Clone, Debug, Pod, Zeroable)]
pub struct PhotoVertex {
    pub pos: [f32; 3],
    pub norm: [f32; 3],
    pub uv: [f32; 2],
}

pub struct PhotoBatch {
    pub verts: Vec<PhotoVertex>,
    pub tex_rgba: Vec<u8>,
    pub tex_w: u32,
    pub tex_h: u32,
}

pub struct LoadedWorldPack {
    pub bounds: WorldBounds,
    pub buildings: Vec<BuildingInstance>,
    pub landmark_verts: Vec<LandmarkVertex>,
    pub photo_batches: Vec<PhotoBatch>,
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
        photo_batches: Vec::new(),
        tile_count,
        landmark_count,
    })
}

#[derive(Debug, Deserialize)]
struct NativeHk3dManifest {
    tiles: Vec<NativeHk3dTile>,
}

#[derive(Debug, Deserialize)]
struct NativeHk3dTile {
    rel: String,
    mat: [f64; 16],
    textures: BTreeMap<String, String>,
}

fn transform_point_f64(m: &[f64; 16], p: DVec3) -> DVec3 {
    DVec3::new(
        m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12],
        m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13],
        m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14],
    )
}

fn ecef_to_hk_game(ecef: DVec3) -> Vec3 {
    const WGS84_A: f64 = 6_378_137.0;
    const WGS84_F: f64 = 1.0 / 298.257_223_563;
    const WGS84_E2: f64 = 2.0 * WGS84_F - WGS84_F * WGS84_F;
    let p = ecef.x.hypot(ecef.y);
    let lon = ecef.y.atan2(ecef.x);
    let mut lat = ecef.z.atan2(p * (1.0 - WGS84_E2));
    for _ in 0..4 {
        let s = lat.sin();
        let n = WGS84_A / (1.0 - WGS84_E2 * s * s).sqrt();
        lat = (ecef.z + WGS84_E2 * n * s).atan2(p);
    }
    let s = lat.sin();
    let n = WGS84_A / (1.0 - WGS84_E2 * s * s).sqrt();
    let c = lat.cos();
    let alt_m = if c.abs() > 1e-6 {
        p / c - n
    } else {
        ecef.z.abs() - n * (1.0 - WGS84_E2)
    };
    let lon_deg = lon.to_degrees();
    let lat_deg = lat.to_degrees();
    let gx = (lon_deg - 114.1665) * 20_600.0;
    let gy = alt_m * 0.2 - 1.28;
    let gz = (22.291 - lat_deg) * 22_150.0;
    Vec3::new(gx as f32, gy as f32, gz as f32)
}

fn read_f32_vec(bin: &[u8], json: &serde_json::Value, acc_idx: usize, comps: usize) -> Option<Vec<f32>> {
    let acc = json.pointer(&format!("/accessors/{acc_idx}"))?;
    let bv_idx = acc.get("bufferView")?.as_u64()? as usize;
    let count = acc.get("count")?.as_u64()? as usize;
    let bv = json.pointer(&format!("/bufferViews/{bv_idx}"))?;
    let off = bv.get("byteOffset").and_then(serde_json::Value::as_u64).unwrap_or(0) as usize
        + acc.get("byteOffset").and_then(serde_json::Value::as_u64).unwrap_or(0) as usize;
    let stride = bv.get("byteStride").and_then(serde_json::Value::as_u64).unwrap_or(0) as usize;
    let step = if stride >= comps * 4 { stride } else { comps * 4 };
    if off + count * step > bin.len() {
        return None;
    }
    let mut out = Vec::with_capacity(count * comps);
    for i in 0..count {
        let base = off + i * step;
        for c in 0..comps {
            let o = base + c * 4;
            out.push(f32::from_le_bytes([bin[o], bin[o + 1], bin[o + 2], bin[o + 3]]));
        }
    }
    Some(out)
}

fn read_indices_u32(bin: &[u8], json: &serde_json::Value, acc_idx: usize) -> Option<Vec<u32>> {
    let acc = json.pointer(&format!("/accessors/{acc_idx}"))?;
    let bv_idx = acc.get("bufferView")?.as_u64()? as usize;
    let count = acc.get("count")?.as_u64()? as usize;
    let ctype = acc.get("componentType")?.as_u64()?;
    let bv = json.pointer(&format!("/bufferViews/{bv_idx}"))?;
    let off = bv.get("byteOffset").and_then(serde_json::Value::as_u64).unwrap_or(0) as usize
        + acc.get("byteOffset").and_then(serde_json::Value::as_u64).unwrap_or(0) as usize;
    let mut out = Vec::with_capacity(count);
    match ctype {
        5123 => {
            if off + count * 2 > bin.len() {
                return None;
            }
            for i in 0..count {
                let o = off + i * 2;
                out.push(u32::from(u16::from_le_bytes([bin[o], bin[o + 1]])));
            }
        }
        5125 => {
            if off + count * 4 > bin.len() {
                return None;
            }
            for i in 0..count {
                let o = off + i * 4;
                out.push(u32::from_le_bytes([bin[o], bin[o + 1], bin[o + 2], bin[o + 3]]));
            }
        }
        _ => return None,
    }
    Some(out)
}

fn parse_raw_glb_chunks(bytes: &[u8]) -> Option<(serde_json::Value, &[u8])> {
    if bytes.len() < 20 {
        return None;
    }
    if u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) != 0x4654_6c67 {
        return None;
    }
    let total = (u32::from_le_bytes([bytes[8], bytes[9], bytes[10], bytes[11]]) as usize).min(bytes.len());
    let mut off = 12usize;
    let mut json_val = None;
    let mut bin_slice: Option<&[u8]> = None;
    while off + 8 <= total {
        let clen = u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]]) as usize;
        let ctype = u32::from_le_bytes([bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]]);
        let start = off + 8;
        let end = start.saturating_add(clen);
        if end > total {
            break;
        }
        if ctype == 0x4e4f_534a {
            json_val = serde_json::from_slice(&bytes[start..end]).ok();
        } else if ctype == 0x004e_4942 {
            bin_slice = Some(&bytes[start..end]);
        }
        off = end;
    }
    Some((json_val?, bin_slice?))
}

pub fn load_hk3d_photo_pack(hk3d_dir: &Path) -> Result<LoadedWorldPack, String> {
    let manifest_path = hk3d_dir.join("native-kaitak-manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("failed to read {}: {e}", manifest_path.display()))?;
    let manifest: NativeHk3dManifest = serde_json::from_str(&raw)
        .map_err(|e| format!("failed to parse native-kaitak-manifest.json: {e}"))?;

    let mut photo_batches = Vec::new();
    let mut tile_count = 0usize;

    for tile in &manifest.tiles {
        let bin_path = hk3d_dir.join(&tile.rel);
        if !bin_path.is_file() {
            continue;
        }
        let bytes = fs::read(&bin_path)
            .map_err(|e| format!("failed to read {}: {e}", bin_path.display()))?;
        let Some((json_val, bin)) = parse_raw_glb_chunks(&bytes) else { continue };

        let resolve_img_idx = |mat_idx: Option<usize>| -> usize {
            let Some(mi) = mat_idx else { return 0 };
            let tex_idx = json_val
                .pointer(&format!("/materials/{mi}/pbrMetallicRoughness/baseColorTexture/index"))
                .and_then(serde_json::Value::as_u64);
            let Some(ti) = tex_idx else { return 0 };
            json_val
                .pointer(&format!("/textures/{ti}/extensions/KHR_texture_basisu/source"))
                .or_else(|| json_val.pointer(&format!("/textures/{ti}/source")))
                .and_then(serde_json::Value::as_u64)
                .unwrap_or(0) as usize
        };

        let mut verts_by_img: BTreeMap<usize, Vec<PhotoVertex>> = BTreeMap::new();
        let nodes = json_val.get("nodes").and_then(serde_json::Value::as_array);
        let meshes = json_val.get("meshes").and_then(serde_json::Value::as_array);
        if let (Some(nodes), Some(meshes)) = (nodes, meshes) {
            for node in nodes {
                let Some(mesh_idx) = node.get("mesh").and_then(serde_json::Value::as_u64) else { continue };
                let Some(mesh) = meshes.get(mesh_idx as usize) else { continue };
                let local_m = if let Some(arr) = node.get("matrix").and_then(serde_json::Value::as_array) {
                    if arr.len() == 16 {
                        let mut cols = [0.0f32; 16];
                        for (k, v) in arr.iter().enumerate() {
                            cols[k] = v.as_f64().unwrap_or(0.0) as f32;
                        }
                        Mat4::from_cols_array(&cols)
                    } else {
                        Mat4::IDENTITY
                    }
                } else if let Some(t) = node.get("translation").and_then(serde_json::Value::as_array) {
                    Mat4::from_translation(Vec3::new(
                        t.first().and_then(serde_json::Value::as_f64).unwrap_or(0.0) as f32,
                        t.get(1).and_then(serde_json::Value::as_f64).unwrap_or(0.0) as f32,
                        t.get(2).and_then(serde_json::Value::as_f64).unwrap_or(0.0) as f32,
                    ))
                } else {
                    Mat4::IDENTITY
                };

                let Some(prims) = mesh.get("primitives").and_then(serde_json::Value::as_array) else { continue };
                for prim in prims {
                    let Some(pos_acc) = prim.pointer("/attributes/POSITION").and_then(serde_json::Value::as_u64) else { continue };
                    let Some(pos_raw) = read_f32_vec(bin, &json_val, pos_acc as usize, 3) else { continue };
                    let vcount = pos_raw.len() / 3;
                    let uv_raw = prim
                        .pointer("/attributes/TEXCOORD_0")
                        .and_then(serde_json::Value::as_u64)
                        .and_then(|idx| read_f32_vec(bin, &json_val, idx as usize, 2));
                    let indices: Vec<u32> = prim
                        .get("indices")
                        .and_then(serde_json::Value::as_u64)
                        .and_then(|idx| read_indices_u32(bin, &json_val, idx as usize))
                        .unwrap_or_else(|| (0..vcount as u32).collect());
                    let mat_idx = prim.get("material").and_then(serde_json::Value::as_u64).map(|x| x as usize);
                    let img_idx = resolve_img_idx(mat_idx);
                    let out = verts_by_img.entry(img_idx).or_default();

                    for tri in indices.as_chunks::<3>().0 {
                        let (i0, i1, i2) = (tri[0] as usize, tri[1] as usize, tri[2] as usize);
                        if i0 >= vcount || i1 >= vcount || i2 >= vcount {
                            continue;
                        }
                        let l0 = local_m.transform_point3(Vec3::new(pos_raw[i0 * 3], pos_raw[i0 * 3 + 1], pos_raw[i0 * 3 + 2]));
                        let l1 = local_m.transform_point3(Vec3::new(pos_raw[i1 * 3], pos_raw[i1 * 3 + 1], pos_raw[i1 * 3 + 2]));
                        let l2 = local_m.transform_point3(Vec3::new(pos_raw[i2 * 3], pos_raw[i2 * 3 + 1], pos_raw[i2 * 3 + 2]));
                        let e0 = transform_point_f64(&tile.mat, DVec3::new(f64::from(l0.x), f64::from(-l0.z), f64::from(l0.y)));
                        let e1 = transform_point_f64(&tile.mat, DVec3::new(f64::from(l1.x), f64::from(-l1.z), f64::from(l1.y)));
                        let e2 = transform_point_f64(&tile.mat, DVec3::new(f64::from(l2.x), f64::from(-l2.z), f64::from(l2.y)));
                        let g0 = ecef_to_hk_game(e0);
                        let g1 = ecef_to_hk_game(e1);
                        let g2 = ecef_to_hk_game(e2);
                        let mut n = (g1 - g0).cross(g2 - g0).normalize_or_zero();
                        if n.length_squared() < 1e-4 {
                            n = Vec3::Y;
                        }
                        if g0.y.max(g1.y).max(g2.y) < -0.78 && n.y.abs() > 0.90 {
                            continue;
                        }
                        let get_uv = |idx: usize| -> [f32; 2] {
                            uv_raw
                                .as_ref()
                                .and_then(|u| Some([*u.get(idx * 2)?, *u.get(idx * 2 + 1)?]))
                                .unwrap_or([0.0, 0.0])
                        };
                        out.push(PhotoVertex { pos: g0.to_array(), norm: n.to_array(), uv: get_uv(i0) });
                        out.push(PhotoVertex { pos: g1.to_array(), norm: n.to_array(), uv: get_uv(i1) });
                        out.push(PhotoVertex { pos: g2.to_array(), norm: n.to_array(), uv: get_uv(i2) });
                    }
                }
            }
        }

        for (img_idx, verts) in verts_by_img {
            if verts.is_empty() {
                continue;
            }
            let (tex_rgba, tex_w, tex_h) = tile
                .textures
                .get(&img_idx.to_string())
                .and_then(|rel_png| image::open(hk3d_dir.join(rel_png)).ok())
                .map(|img| {
                    let rgba = img.to_rgba8();
                    let (w, h) = rgba.dimensions();
                    (rgba.into_raw(), w, h)
                })
                .unwrap_or_else(|| (vec![196, 198, 202, 255], 1, 1));
            photo_batches.push(PhotoBatch { verts, tex_rgba, tex_w, tex_h });
        }
        tile_count += 1;
    }

    Ok(LoadedWorldPack {
        bounds: WorldBounds::metro_15x12(),
        buildings: Vec::new(),
        landmark_verts: Vec::new(),
        photo_batches,
        tile_count,
        landmark_count: 0,
    })
}

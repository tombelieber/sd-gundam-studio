#![no_std]

use core::arch::wasm32::*;
use core::panic::PanicInfo;

// Exact contact margin matching arena/skyline-collision.mjs.
const CONTACT_MARGIN: f32 = 1e-9;

// Cody-Waite split of TAU = 2 * PI for accurate shortest-angle wrapping in f32x4.
// TAU_HI keeps lower mantissa bits clear so k * TAU_HI stays exact for small integer turns.
const TAU_HI: f32 = 6.283_142; // 0x40c90f00
const TAU_LO: f32 = 4.321_733_7e-5; // (2*PI) - TAU_HI
const INV_TAU: f32 = 0.159_154_94; // 1 / (2*PI)

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    unreachable()
}

#[cfg(not(target_feature = "simd128"))]
compile_error!("arena-simd must be compiled with RUSTFLAGS=\"-C target-feature=+simd128\"");

extern "C" {
    static __heap_base: u8;
}

#[inline(always)]
fn align16(addr: usize) -> usize {
    (addr + 15) & !15
}

#[inline(always)]
fn f32x4_dot3(ax: v128, ay: v128, az: v128, bx: v128, by: v128, bz: v128) -> v128 {
    f32x4_add(f32x4_add(f32x4_mul(ax, bx), f32x4_mul(ay, by)), f32x4_mul(az, bz))
}

#[inline(always)]
fn wrap_angle_f32x4(turn: v128) -> v128 {
    // f32x4_nearest uses round-to-nearest-even so ±PI stays on its own branch (±PI),
    // matching Math.atan2(Math.sin(turn), Math.cos(turn)).
    let k = f32x4_nearest(f32x4_mul(turn, f32x4_splat(INV_TAU)));
    let r = f32x4_sub(turn, f32x4_mul(k, f32x4_splat(TAU_HI)));
    f32x4_sub(r, f32x4_mul(k, f32x4_splat(TAU_LO)))
}

#[inline(always)]
fn wrap_angle_f32(turn: f32) -> f32 {
    let scaled = turn * INV_TAU;
    let floored = f32_floor(scaled + 0.5);
    // Match round-to-nearest-even at exact half integers (±0.5 -> 0.0).
    let diff = scaled + 0.5 - floored;
    let k = if diff == 0.0 && (floored as i32 & 1) != 0 {
        floored - 1.0
    } else {
        floored
    };
    (turn - k * TAU_HI) - k * TAU_LO
}

#[inline(always)]
fn f32_floor(x: f32) -> f32 {
    f32x4_extract_lane::<0>(f32x4_floor(f32x4_splat(x)))
}

#[inline(always)]
fn f32_min(a: f32, b: f32) -> f32 {
    if a < b { a } else { b }
}

#[inline(always)]
fn f32_max(a: f32, b: f32) -> f32 {
    if a > b { a } else { b }
}

#[inline(always)]
fn load_f32x4_unaligned(ptr: *const f32) -> v128 {
    unsafe { v128_load(ptr as *const v128) }
}

#[inline(always)]
fn store_f32x4_unaligned(ptr: *mut f32, v: v128) {
    unsafe { v128_store(ptr as *mut v128, v) }
}

#[inline(always)]
fn store_4_u8(ptr: *mut u8, mask: u32) {
    unsafe {
        *ptr = (mask & 1) as u8;
        *ptr.add(1) = ((mask >> 1) & 1) as u8;
        *ptr.add(2) = ((mask >> 2) & 1) as u8;
        *ptr.add(3) = ((mask >> 3) & 1) as u8;
    }
}

/// API version for runtime handshake.
#[no_mangle]
pub extern "C" fn arena_simd_version() -> u32 {
    1
}

/// Feature flags: bit 0 = wasm simd128 enabled.
#[no_mangle]
pub extern "C" fn arena_simd_features() -> u32 {
    1
}

/// First 16-byte-aligned free address in linear memory after static data and stack.
#[no_mangle]
pub extern "C" fn arena_simd_heap_base() -> usize {
    let raw = unsafe { &__heap_base as *const u8 as usize };
    align16(raw)
}

/// Standard WebAssembly linear memory page size (64 KiB).
#[no_mangle]
pub extern "C" fn arena_simd_page_bytes() -> usize {
    65_536
}

/// Branchless axis slab update for 4-wide SIMD ray-vs-AABB without 0*Inf NaNs.
#[inline(always)]
fn ray_slab_axis(
    origin: v128,
    dir: f32,
    inv_dir: f32,
    lo: v128,
    hi: v128,
    t_near: v128,
    t_far: v128,
    active: v128,
) -> (v128, v128, v128) {
    if dir == 0.0 {
        let in_lo = f32x4_ge(origin, lo);
        let in_hi = f32x4_le(origin, hi);
        (t_near, t_far, v128_and(active, v128_and(in_lo, in_hi)))
    } else {
        let vinv = f32x4_splat(inv_dir);
        let t0 = f32x4_mul(f32x4_sub(lo, origin), vinv);
        let t1 = f32x4_mul(f32x4_sub(hi, origin), vinv);
        let a_min = f32x4_pmin(t0, t1);
        let a_max = f32x4_pmax(t0, t1);
        (f32x4_pmax(t_near, a_min), f32x4_pmin(t_far, a_max), active)
    }
}

/// 4-wide SIMD AABB broadphase matching arena/skyline-collision.mjs box layout.
///
/// Box SoA inputs (each `count` f32s):
/// - `bx`, `bz`: box center X/Z
/// - `bhw`, `bhd`: box half-width / half-depth (`w * 0.5`, `d * 0.5`)
/// - `bbase`, `bh`: box bottom Y / top Y (`base ?? -1`, `h`)
///
/// Modes:
/// - `mode = 0`: Ray vs AABB slab test inflated by `radius + CONTACT_MARGIN`.
///   Writes entry `t` (or `INFINITY`) to `out_t`, `1`/`0` to `out_hit`.
///   Returns closest hit box index (`i32`), or `-1` on miss.
/// - `mode = 1`: 3D sphere vs AABB overlap test (`r = radius + CONTACT_MARGIN`).
///   Writes squared closest-point distance to `out_t`, `1`/`0` to `out_hit`.
///   Returns total hit count.
/// - `mode = 2`: 2D XZ footprint test matching `nearBuildings(ox, oz, radius)`.
///   Writes squared XZ center distance to `out_t`, `1`/`0` to `out_hit`.
///   Returns total hit count.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn batch_aabb_hit_test(
    bx_ptr: *const f32,
    bz_ptr: *const f32,
    bhw_ptr: *const f32,
    bhd_ptr: *const f32,
    bbase_ptr: *const f32,
    bh_ptr: *const f32,
    count: u32,
    ox: f32,
    oy: f32,
    oz: f32,
    dx: f32,
    dy: f32,
    dz: f32,
    radius: f32,
    max_t: f32,
    mode: u32,
    out_t_ptr: *mut f32,
    out_hit_ptr: *mut u8,
) -> i32 {
    let n = count as usize;
    if n == 0 {
        return if mode == 0 { -1 } else { 0 };
    }
    let pad = radius + CONTACT_MARGIN;
    let v_pad = f32x4_splat(pad);
    let v_ox = f32x4_splat(ox);
    let v_oy = f32x4_splat(oy);
    let v_oz = f32x4_splat(oz);
    let v_zero = f32x4_splat(0.0);
    let v_inf = f32x4_splat(f32::INFINITY);

    let mut i = 0usize;
    let simd_end = n & !3;

    if mode == 0 {
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };
        let v_max_t = f32x4_splat(max_t);
        let v_all_ones = i32x4_splat(-1);

        let mut best_t = max_t;
        let mut best_idx: i32 = -1;

        while i < simd_end {
            let bx = load_f32x4_unaligned(unsafe { bx_ptr.add(i) });
            let bz = load_f32x4_unaligned(unsafe { bz_ptr.add(i) });
            let bhw = f32x4_add(load_f32x4_unaligned(unsafe { bhw_ptr.add(i) }), v_pad);
            let bhd = f32x4_add(load_f32x4_unaligned(unsafe { bhd_ptr.add(i) }), v_pad);
            let bbase = f32x4_sub(load_f32x4_unaligned(unsafe { bbase_ptr.add(i) }), v_pad);
            let bh = f32x4_add(load_f32x4_unaligned(unsafe { bh_ptr.add(i) }), v_pad);

            let min_x = f32x4_sub(bx, bhw);
            let max_x = f32x4_add(bx, bhw);
            let min_z = f32x4_sub(bz, bhd);
            let max_z = f32x4_add(bz, bhd);

            let (tn, tf, act) =
                ray_slab_axis(v_ox, dx, inv_dx, min_x, max_x, v_zero, v_max_t, v_all_ones);
            let (tn, tf, act) = ray_slab_axis(v_oy, dy, inv_dy, bbase, bh, tn, tf, act);
            let (tn, tf, act) = ray_slab_axis(v_oz, dz, inv_dz, min_z, max_z, tn, tf, act);

            let valid = v128_and(act, f32x4_le(tn, tf));
            let res_t = v128_bitselect(tn, v_inf, valid);
            store_f32x4_unaligned(unsafe { out_t_ptr.add(i) }, res_t);
            let mask = i32x4_bitmask(valid) as u32;
            store_4_u8(unsafe { out_hit_ptr.add(i) }, mask);

            if mask != 0 {
                let mut lanes = [0.0f32; 4];
                store_f32x4_unaligned(lanes.as_mut_ptr(), res_t);
                for l in 0..4 {
                    if (mask & (1u32 << l)) != 0 && lanes[l] <= best_t {
                        if lanes[l] < best_t || best_idx < 0 {
                            best_t = lanes[l];
                            best_idx = (i + l) as i32;
                        }
                    }
                }
            }
            i += 4;
        }

        while i < n {
            let bx = unsafe { *bx_ptr.add(i) };
            let bz = unsafe { *bz_ptr.add(i) };
            let hw = unsafe { *bhw_ptr.add(i) } + pad;
            let hd = unsafe { *bhd_ptr.add(i) } + pad;
            let lo_y = unsafe { *bbase_ptr.add(i) } - pad;
            let hi_y = unsafe { *bh_ptr.add(i) } + pad;

            let mut tn = 0.0f32;
            let mut tf = max_t;
            let mut hit = true;

            if dx == 0.0 {
                if ox < bx - hw || ox > bx + hw {
                    hit = false;
                }
            } else {
                let t0 = (bx - hw - ox) * inv_dx;
                let t1 = (bx + hw - ox) * inv_dx;
                tn = f32_max(tn, f32_min(t0, t1));
                tf = f32_min(tf, f32_max(t0, t1));
            }
            if hit {
                if dy == 0.0 {
                    if oy < lo_y || oy > hi_y {
                        hit = false;
                    }
                } else {
                    let t0 = (lo_y - oy) * inv_dy;
                    let t1 = (hi_y - oy) * inv_dy;
                    tn = f32_max(tn, f32_min(t0, t1));
                    tf = f32_min(tf, f32_max(t0, t1));
                }
            }
            if hit {
                if dz == 0.0 {
                    if oz < bz - hd || oz > bz + hd {
                        hit = false;
                    }
                } else {
                    let t0 = (bz - hd - oz) * inv_dz;
                    let t1 = (bz + hd - oz) * inv_dz;
                    tn = f32_max(tn, f32_min(t0, t1));
                    tf = f32_min(tf, f32_max(t0, t1));
                }
            }

            if hit && tn <= tf {
                unsafe {
                    *out_t_ptr.add(i) = tn;
                    *out_hit_ptr.add(i) = 1;
                }
                if tn < best_t || (tn == best_t && best_idx < 0) {
                    best_t = tn;
                    best_idx = i as i32;
                }
            } else {
                unsafe {
                    *out_t_ptr.add(i) = f32::INFINITY;
                    *out_hit_ptr.add(i) = 0;
                }
            }
            i += 1;
        }
        return best_idx;
    }

    let mut hit_count: i32 = 0;
    if mode == 1 {
        let pad_sq = pad * pad;
        let v_pad_sq = f32x4_splat(pad_sq);

        while i < simd_end {
            let bx = load_f32x4_unaligned(unsafe { bx_ptr.add(i) });
            let bz = load_f32x4_unaligned(unsafe { bz_ptr.add(i) });
            let bhw = load_f32x4_unaligned(unsafe { bhw_ptr.add(i) });
            let bhd = load_f32x4_unaligned(unsafe { bhd_ptr.add(i) });
            let bbase = load_f32x4_unaligned(unsafe { bbase_ptr.add(i) });
            let bh = load_f32x4_unaligned(unsafe { bh_ptr.add(i) });

            let cx = f32x4_pmax(f32x4_sub(bx, bhw), f32x4_pmin(v_ox, f32x4_add(bx, bhw)));
            let cy = f32x4_pmax(bbase, f32x4_pmin(v_oy, bh));
            let cz = f32x4_pmax(f32x4_sub(bz, bhd), f32x4_pmin(v_oz, f32x4_add(bz, bhd)));

            let ex = f32x4_sub(v_ox, cx);
            let ey = f32x4_sub(v_oy, cy);
            let ez = f32x4_sub(v_oz, cz);
            let d2 = f32x4_dot3(ex, ey, ez, ex, ey, ez);

            store_f32x4_unaligned(unsafe { out_t_ptr.add(i) }, d2);
            let mask = i32x4_bitmask(f32x4_le(d2, v_pad_sq)) as u32;
            store_4_u8(unsafe { out_hit_ptr.add(i) }, mask);
            hit_count += mask.count_ones() as i32;
            i += 4;
        }

        while i < n {
            let bx = unsafe { *bx_ptr.add(i) };
            let bz = unsafe { *bz_ptr.add(i) };
            let hw = unsafe { *bhw_ptr.add(i) };
            let hd = unsafe { *bhd_ptr.add(i) };
            let lo_y = unsafe { *bbase_ptr.add(i) };
            let hi_y = unsafe { *bh_ptr.add(i) };

            let cx = f32_max(bx - hw, f32_min(ox, bx + hw));
            let cy = f32_max(lo_y, f32_min(oy, hi_y));
            let cz = f32_max(bz - hd, f32_min(oz, bz + hd));
            let ex = ox - cx;
            let ey = oy - cy;
            let ez = oz - cz;
            let d2 = ex * ex + ey * ey + ez * ez;
            let hit = (d2 <= pad_sq) as u8;
            unsafe {
                *out_t_ptr.add(i) = d2;
                *out_hit_ptr.add(i) = hit;
            }
            hit_count += hit as i32;
            i += 1;
        }
        return hit_count;
    }

    // mode == 2: exact horizontal XZ footprint test matching skyline-collision.mjs nearBuildings.
    while i < simd_end {
        let bx = load_f32x4_unaligned(unsafe { bx_ptr.add(i) });
        let bz = load_f32x4_unaligned(unsafe { bz_ptr.add(i) });
        let bhw = load_f32x4_unaligned(unsafe { bhw_ptr.add(i) });
        let bhd = load_f32x4_unaligned(unsafe { bhd_ptr.add(i) });

        let ex = f32x4_sub(bx, v_ox);
        let ez = f32x4_sub(bz, v_oz);
        let d2 = f32x4_add(f32x4_mul(ex, ex), f32x4_mul(ez, ez));
        let hit_x = f32x4_le(f32x4_abs(ex), f32x4_add(v_pad, bhw));
        let hit_z = f32x4_le(f32x4_abs(ez), f32x4_add(v_pad, bhd));

        store_f32x4_unaligned(unsafe { out_t_ptr.add(i) }, d2);
        let mask = i32x4_bitmask(v128_and(hit_x, hit_z)) as u32;
        store_4_u8(unsafe { out_hit_ptr.add(i) }, mask);
        hit_count += mask.count_ones() as i32;
        i += 4;
    }

    while i < n {
        let bx = unsafe { *bx_ptr.add(i) };
        let bz = unsafe { *bz_ptr.add(i) };
        let hw = unsafe { *bhw_ptr.add(i) };
        let hd = unsafe { *bhd_ptr.add(i) };
        let ex = bx - ox;
        let ez = bz - oz;
        let d2 = ex * ex + ez * ez;
        let ax = if ex < 0.0 { -ex } else { ex };
        let az = if ez < 0.0 { -ez } else { ez };
        let hit = (ax <= pad + hw && az <= pad + hd) as u8;
        unsafe {
            *out_t_ptr.add(i) = d2;
            *out_hit_ptr.add(i) = hit;
        }
        hit_count += hit as i32;
        i += 1;
    }
    hit_count
}

/// 4-wide SIMD frustum sphere culling + distance-squared + LOD bucket classifier.
///
/// `planes_ptr`: 24 f32s = 6 planes `[nx, ny, nz, d]` with inside `dot(n, c) + d >= -r`,
/// matching Three.js `Frustum.intersectsSphere`.
/// `out_lod`: `0..3` for visible entities, `255` when frustum-culled.
/// Returns visible entity count (`u32`).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn batch_frustum_distance_lod(
    cx_ptr: *const f32,
    cy_ptr: *const f32,
    cz_ptr: *const f32,
    cr_ptr: *const f32,
    count: u32,
    planes_ptr: *const f32,
    cam_x: f32,
    cam_y: f32,
    cam_z: f32,
    lod0_sq: f32,
    lod1_sq: f32,
    lod2_sq: f32,
    out_dist_sq_ptr: *mut f32,
    out_lod_ptr: *mut u8,
) -> u32 {
    let n = count as usize;
    if n == 0 {
        return 0;
    }

    let mut p_nx = [f32x4_splat(0.0); 6];
    let mut p_ny = [f32x4_splat(0.0); 6];
    let mut p_nz = [f32x4_splat(0.0); 6];
    let mut p_d = [f32x4_splat(0.0); 6];
    let mut p_raw = [0.0f32; 24];
    for p in 0..6 {
        let off = p * 4;
        let nx = unsafe { *planes_ptr.add(off) };
        let ny = unsafe { *planes_ptr.add(off + 1) };
        let nz = unsafe { *planes_ptr.add(off + 2) };
        let d = unsafe { *planes_ptr.add(off + 3) };
        p_raw[off] = nx;
        p_raw[off + 1] = ny;
        p_raw[off + 2] = nz;
        p_raw[off + 3] = d;
        p_nx[p] = f32x4_splat(nx);
        p_ny[p] = f32x4_splat(ny);
        p_nz[p] = f32x4_splat(nz);
        p_d[p] = f32x4_splat(d);
    }

    let v_cam_x = f32x4_splat(cam_x);
    let v_cam_y = f32x4_splat(cam_y);
    let v_cam_z = f32x4_splat(cam_z);
    let v_lod0 = f32x4_splat(lod0_sq);
    let v_lod1 = f32x4_splat(lod1_sq);
    let v_lod2 = f32x4_splat(lod2_sq);
    let v_culled = u8x16_splat(255);

    let mut visible_count = 0u32;
    let mut i = 0usize;
    let simd_end = n & !3;

    while i < simd_end {
        let cx = load_f32x4_unaligned(unsafe { cx_ptr.add(i) });
        let cy = load_f32x4_unaligned(unsafe { cy_ptr.add(i) });
        let cz = load_f32x4_unaligned(unsafe { cz_ptr.add(i) });
        let neg_cr = f32x4_neg(load_f32x4_unaligned(unsafe { cr_ptr.add(i) }));

        let dx = f32x4_sub(cx, v_cam_x);
        let dy = f32x4_sub(cy, v_cam_y);
        let dz = f32x4_sub(cz, v_cam_z);
        let d2 = f32x4_dot3(dx, dy, dz, dx, dy, dz);
        store_f32x4_unaligned(unsafe { out_dist_sq_ptr.add(i) }, d2);

        let mut vis = i32x4_splat(-1);
        for p in 0..6 {
            let signed = f32x4_add(f32x4_dot3(p_nx[p], p_ny[p], p_nz[p], cx, cy, cz), p_d[p]);
            vis = v128_and(vis, f32x4_ge(signed, neg_cr));
            if i32x4_bitmask(vis) == 0 {
                break;
            }
        }

        let vis_mask = i32x4_bitmask(vis) as u32;
        if vis_mask == 0 {
            unsafe {
                *(out_lod_ptr.add(i) as *mut u32) = 0xFFFF_FFFF;
            }
        } else {
            // Each f32x4_gt lane is 0 or -1; subtracting accumulates 0..3.
            let m0 = f32x4_gt(d2, v_lod0);
            let m1 = f32x4_gt(d2, v_lod1);
            let m2 = f32x4_gt(d2, v_lod2);
            let lod32 = i32x4_sub(i32x4_sub(i32x4_sub(i32x4_splat(0), m0), m1), m2);
            let lod16 = i16x8_narrow_i32x4(lod32, lod32);
            let lod8 = i8x16_narrow_i16x8(lod16, lod16);
            let vis16 = i16x8_narrow_i32x4(vis, vis);
            let vis8 = i8x16_narrow_i16x8(vis16, vis16);
            let packed = v128_bitselect(lod8, v_culled, vis8);
            let word = u32x4_extract_lane::<0>(packed);
            unsafe {
                *(out_lod_ptr.add(i) as *mut u32) = word;
            }
            visible_count += vis_mask.count_ones();
        }
        i += 4;
    }

    while i < n {
        let cx = unsafe { *cx_ptr.add(i) };
        let cy = unsafe { *cy_ptr.add(i) };
        let cz = unsafe { *cz_ptr.add(i) };
        let neg_cr = -unsafe { *cr_ptr.add(i) };

        let dx = cx - cam_x;
        let dy = cy - cam_y;
        let dz = cz - cam_z;
        let d2 = dx * dx + dy * dy + dz * dz;
        unsafe {
            *out_dist_sq_ptr.add(i) = d2;
        }

        let mut inside = true;
        for p in 0..6 {
            let off = p * 4;
            let signed = p_raw[off] * cx + p_raw[off + 1] * cy + p_raw[off + 2] * cz + p_raw[off + 3];
            if signed < neg_cr {
                inside = false;
                break;
            }
        }
        if inside {
            let lod = (d2 > lod0_sq) as u8 + (d2 > lod1_sq) as u8 + (d2 > lod2_sq) as u8;
            unsafe {
                *out_lod_ptr.add(i) = lod;
            }
            visible_count += 1;
        } else {
            unsafe {
                *out_lod_ptr.add(i) = 255;
            }
        }
        i += 1;
    }
    visible_count
}

/// 4-wide SIMD snapshot state interpolation matching arena/network-smoothing.mjs.
///
/// SoA layout for `a_base`, `b_base`, `out_base`:
/// 8 contiguous planes of length `stride` (`stride >= count`, multiple of 4):
/// `[0] x, [1] y, [2] z, [3] vx, [4] vy, [5] vz, [6] yaw, [7] pitch`.
///
/// `flags_ptr` bits (per entity):
/// - bit 0 (`1`): replaced/skip -> copy `b` verbatim, set `out_flags` bit 0
/// - bit 1 (`2`): dead-reckon velocity extrapolation `b + bv * frac` (clamped by `max_jump_sq`)
///
/// `mode`:
/// - `0`: linear interpolation + shortest-angle yaw
/// - `1`: cubic Hermite position/velocity using `dt_span` tangents + shortest-angle yaw
///
/// Returns number of entities that fell back to `b` (replaced or exceeded `max_jump_sq`).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn batch_interpolate_states(
    a_base: *const f32,
    b_base: *const f32,
    frac_ptr: *const f32,
    flags_ptr: *const u32,
    count: u32,
    stride: u32,
    max_jump_sq: f32,
    dt_span: f32,
    mode: u32,
    out_base: *mut f32,
    out_flags_ptr: *mut u32,
) -> u32 {
    let n = count as usize;
    if n == 0 {
        return 0;
    }
    let s = stride as usize;
    let use_hermite = mode == 1 && dt_span > 1e-6;
    let inv_dt = if use_hermite { 1.0 / dt_span } else { 0.0 };

    let v_max_jump_sq = f32x4_splat(max_jump_sq);
    let v_dt = f32x4_splat(dt_span);
    let v_inv_dt = f32x4_splat(inv_dt);
    let v_one = f32x4_splat(1.0);
    let v_two = f32x4_splat(2.0);
    let v_three = f32x4_splat(3.0);
    let v_four = f32x4_splat(4.0);
    let v_six = f32x4_splat(6.0);
    let v_flag_skip = u32x4_splat(1);
    let v_flag_extrap = u32x4_splat(2);
    let v_zero_i = i32x4_splat(0);

    let mut fallback_count = 0u32;
    let mut i = 0usize;
    let simd_end = n & !3;

    while i < simd_end {
        let ax = load_f32x4_unaligned(unsafe { a_base.add(i) });
        let ay = load_f32x4_unaligned(unsafe { a_base.add(s + i) });
        let az = load_f32x4_unaligned(unsafe { a_base.add(2 * s + i) });
        let avx = load_f32x4_unaligned(unsafe { a_base.add(3 * s + i) });
        let avy = load_f32x4_unaligned(unsafe { a_base.add(4 * s + i) });
        let avz = load_f32x4_unaligned(unsafe { a_base.add(5 * s + i) });
        let ayaw = load_f32x4_unaligned(unsafe { a_base.add(6 * s + i) });
        let apitch = load_f32x4_unaligned(unsafe { a_base.add(7 * s + i) });

        let bx = load_f32x4_unaligned(unsafe { b_base.add(i) });
        let by = load_f32x4_unaligned(unsafe { b_base.add(s + i) });
        let bz = load_f32x4_unaligned(unsafe { b_base.add(2 * s + i) });
        let bvx = load_f32x4_unaligned(unsafe { b_base.add(3 * s + i) });
        let bvy = load_f32x4_unaligned(unsafe { b_base.add(4 * s + i) });
        let bvz = load_f32x4_unaligned(unsafe { b_base.add(5 * s + i) });
        let byaw = load_f32x4_unaligned(unsafe { b_base.add(6 * s + i) });
        let bpitch = load_f32x4_unaligned(unsafe { b_base.add(7 * s + i) });

        let t = load_f32x4_unaligned(unsafe { frac_ptr.add(i) });
        let fl = unsafe { v128_load(flags_ptr.add(i) as *const v128) };
        let skip_mask = i32x4_ne(v128_and(fl, v_flag_skip), v_zero_i);
        let extrap_mask = i32x4_ne(v128_and(fl, v_flag_extrap), v_zero_i);

        let dx = f32x4_sub(bx, ax);
        let dy = f32x4_sub(by, ay);
        let dz = f32x4_sub(bz, az);
        let dist_sq = f32x4_dot3(dx, dy, dz, dx, dy, dz);

        let (mut ox, mut oy, mut oz, mut ovx, mut ovy, mut ovz) = if use_hermite {
            let t2 = f32x4_mul(t, t);
            let t3 = f32x4_mul(t2, t);
            let two_t3 = f32x4_mul(v_two, t3);
            let three_t2 = f32x4_mul(v_three, t2);
            let h00 = f32x4_add(f32x4_sub(two_t3, three_t2), v_one);
            let h10 = f32x4_add(f32x4_sub(t3, f32x4_mul(v_two, t2)), t);
            let h01 = f32x4_sub(three_t2, two_t3);
            let h11 = f32x4_sub(t3, t2);

            let c_p = f32x4_mul(f32x4_sub(f32x4_mul(v_six, t2), f32x4_mul(v_six, t)), v_inv_dt);
            let c_v0 = f32x4_add(f32x4_sub(three_t2, f32x4_mul(v_four, t)), v_one);
            let c_v1 = f32x4_sub(three_t2, f32x4_mul(v_two, t));

            let px = f32x4_add(
                f32x4_add(f32x4_mul(h00, ax), f32x4_mul(h01, bx)),
                f32x4_mul(v_dt, f32x4_add(f32x4_mul(h10, avx), f32x4_mul(h11, bvx))),
            );
            let py = f32x4_add(
                f32x4_add(f32x4_mul(h00, ay), f32x4_mul(h01, by)),
                f32x4_mul(v_dt, f32x4_add(f32x4_mul(h10, avy), f32x4_mul(h11, bvy))),
            );
            let pz = f32x4_add(
                f32x4_add(f32x4_mul(h00, az), f32x4_mul(h01, bz)),
                f32x4_mul(v_dt, f32x4_add(f32x4_mul(h10, avz), f32x4_mul(h11, bvz))),
            );
            let vx = f32x4_add(
                f32x4_add(f32x4_mul(c_v0, avx), f32x4_mul(c_v1, bvx)),
                f32x4_mul(c_p, f32x4_sub(ax, bx)),
            );
            let vy = f32x4_add(
                f32x4_add(f32x4_mul(c_v0, avy), f32x4_mul(c_v1, bvy)),
                f32x4_mul(c_p, f32x4_sub(ay, by)),
            );
            let vz = f32x4_add(
                f32x4_add(f32x4_mul(c_v0, avz), f32x4_mul(c_v1, bvz)),
                f32x4_mul(c_p, f32x4_sub(az, bz)),
            );
            (px, py, pz, vx, vy, vz)
        } else {
            (
                f32x4_add(ax, f32x4_mul(dx, t)),
                f32x4_add(ay, f32x4_mul(dy, t)),
                f32x4_add(az, f32x4_mul(dz, t)),
                f32x4_add(avx, f32x4_mul(f32x4_sub(bvx, avx), t)),
                f32x4_add(avy, f32x4_mul(f32x4_sub(bvy, avy), t)),
                f32x4_add(avz, f32x4_mul(f32x4_sub(bvz, avz), t)),
            )
        };

        let turn = wrap_angle_f32x4(f32x4_sub(byaw, ayaw));
        let mut oyaw = f32x4_add(ayaw, f32x4_mul(turn, t));
        let mut opitch = f32x4_add(apitch, f32x4_mul(f32x4_sub(bpitch, apitch), t));

        // Dead-reckoning lanes: b + bv * t (clamped by max_jump_sq).
        let edx = f32x4_mul(bvx, t);
        let edy = f32x4_mul(bvy, t);
        let edz = f32x4_mul(bvz, t);
        let edist_sq = f32x4_dot3(edx, edy, edz, edx, edy, edz);

        let jump_mask = v128_bitselect(
            f32x4_gt(edist_sq, v_max_jump_sq),
            f32x4_gt(dist_sq, v_max_jump_sq),
            extrap_mask,
        );
        let fallback_mask = v128_or(skip_mask, jump_mask);

        if i32x4_bitmask(extrap_mask) != 0 {
            ox = v128_bitselect(f32x4_add(bx, edx), ox, extrap_mask);
            oy = v128_bitselect(f32x4_add(by, edy), oy, extrap_mask);
            oz = v128_bitselect(f32x4_add(bz, edz), oz, extrap_mask);
            ovx = v128_bitselect(bvx, ovx, extrap_mask);
            ovy = v128_bitselect(bvy, ovy, extrap_mask);
            ovz = v128_bitselect(bvz, ovz, extrap_mask);
            oyaw = v128_bitselect(byaw, oyaw, extrap_mask);
            opitch = v128_bitselect(bpitch, opitch, extrap_mask);
        }

        let fb_bits = i32x4_bitmask(fallback_mask) as u32;
        if fb_bits != 0 {
            ox = v128_bitselect(bx, ox, fallback_mask);
            oy = v128_bitselect(by, oy, fallback_mask);
            oz = v128_bitselect(bz, oz, fallback_mask);
            ovx = v128_bitselect(bvx, ovx, fallback_mask);
            ovy = v128_bitselect(bvy, ovy, fallback_mask);
            ovz = v128_bitselect(bvz, ovz, fallback_mask);
            oyaw = v128_bitselect(byaw, oyaw, fallback_mask);
            opitch = v128_bitselect(bpitch, opitch, fallback_mask);
            fallback_count += fb_bits.count_ones();
        }

        store_f32x4_unaligned(unsafe { out_base.add(i) }, ox);
        store_f32x4_unaligned(unsafe { out_base.add(s + i) }, oy);
        store_f32x4_unaligned(unsafe { out_base.add(2 * s + i) }, oz);
        store_f32x4_unaligned(unsafe { out_base.add(3 * s + i) }, ovx);
        store_f32x4_unaligned(unsafe { out_base.add(4 * s + i) }, ovy);
        store_f32x4_unaligned(unsafe { out_base.add(5 * s + i) }, ovz);
        store_f32x4_unaligned(unsafe { out_base.add(6 * s + i) }, oyaw);
        store_f32x4_unaligned(unsafe { out_base.add(7 * s + i) }, opitch);
        unsafe {
            v128_store(
                out_flags_ptr.add(i) as *mut v128,
                v128_and(fallback_mask, v_flag_skip),
            );
        }
        i += 4;
    }

    while i < n {
        let bx = unsafe { *b_base.add(i) };
        let by = unsafe { *b_base.add(s + i) };
        let bz = unsafe { *b_base.add(2 * s + i) };
        let bvx = unsafe { *b_base.add(3 * s + i) };
        let bvy = unsafe { *b_base.add(4 * s + i) };
        let bvz = unsafe { *b_base.add(5 * s + i) };
        let byaw = unsafe { *b_base.add(6 * s + i) };
        let bpitch = unsafe { *b_base.add(7 * s + i) };
        let fl = unsafe { *flags_ptr.add(i) };
        let t = unsafe { *frac_ptr.add(i) };

        let ax = unsafe { *a_base.add(i) };
        let ay = unsafe { *a_base.add(s + i) };
        let az = unsafe { *a_base.add(2 * s + i) };
        let avx = unsafe { *a_base.add(3 * s + i) };
        let avy = unsafe { *a_base.add(4 * s + i) };
        let avz = unsafe { *a_base.add(5 * s + i) };
        let ayaw = unsafe { *a_base.add(6 * s + i) };
        let apitch = unsafe { *a_base.add(7 * s + i) };

        let (ox, oy, oz, ovx, ovy, ovz, oyaw, opitch, fb) = if (fl & 1) != 0 {
            (bx, by, bz, bvx, bvy, bvz, byaw, bpitch, 1u32)
        } else if (fl & 2) != 0 {
            let edx = bvx * t;
            let edy = bvy * t;
            let edz = bvz * t;
            if edx * edx + edy * edy + edz * edz > max_jump_sq {
                (bx, by, bz, bvx, bvy, bvz, byaw, bpitch, 1u32)
            } else {
                (bx + edx, by + edy, bz + edz, bvx, bvy, bvz, byaw, bpitch, 0u32)
            }
        } else {
            let dx = bx - ax;
            let dy = by - ay;
            let dz = bz - az;
            if dx * dx + dy * dy + dz * dz > max_jump_sq {
                (bx, by, bz, bvx, bvy, bvz, byaw, bpitch, 1u32)
            } else {
                let (px, py, pz, vx, vy, vz) = if use_hermite {
                    let t2 = t * t;
                    let t3 = t2 * t;
                    let h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
                    let h10 = t3 - 2.0 * t2 + t;
                    let h01 = -2.0 * t3 + 3.0 * t2;
                    let h11 = t3 - t2;
                    let c_p = (6.0 * t2 - 6.0 * t) * inv_dt;
                    let c_v0 = 3.0 * t2 - 4.0 * t + 1.0;
                    let c_v1 = 3.0 * t2 - 2.0 * t;
                    (
                        h00 * ax + h01 * bx + dt_span * (h10 * avx + h11 * bvx),
                        h00 * ay + h01 * by + dt_span * (h10 * avy + h11 * bvy),
                        h00 * az + h01 * bz + dt_span * (h10 * avz + h11 * bvz),
                        c_v0 * avx + c_v1 * bvx + c_p * (ax - bx),
                        c_v0 * avy + c_v1 * bvy + c_p * (ay - by),
                        c_v0 * avz + c_v1 * bvz + c_p * (az - bz),
                    )
                } else {
                    (
                        ax + dx * t,
                        ay + dy * t,
                        az + dz * t,
                        avx + (bvx - avx) * t,
                        avy + (bvy - avy) * t,
                        avz + (bvz - avz) * t,
                    )
                };
                let yaw = ayaw + wrap_angle_f32(byaw - ayaw) * t;
                let pitch = apitch + (bpitch - apitch) * t;
                (px, py, pz, vx, vy, vz, yaw, pitch, 0u32)
            }
        };

        unsafe {
            *out_base.add(i) = ox;
            *out_base.add(s + i) = oy;
            *out_base.add(2 * s + i) = oz;
            *out_base.add(3 * s + i) = ovx;
            *out_base.add(4 * s + i) = ovy;
            *out_base.add(5 * s + i) = ovz;
            *out_base.add(6 * s + i) = oyaw;
            *out_base.add(7 * s + i) = opitch;
            *out_flags_ptr.add(i) = fb;
        }
        fallback_count += fb;
        i += 1;
    }
    fallback_count
}

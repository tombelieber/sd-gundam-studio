// Deterministic sparse 12-column skyscraper collapse state & fixed-point Q16.16 hinge physics.
// Zero heap allocations, zero HashMap, zero libm/FMA transcendentals.

pub const MAX_ACTIVE_TOWERS: usize = 64;
pub const TOWER_COL_COUNT: usize = 12; // 8 perimeter (0..8) + 4 core (8..12)
pub const TOWER_INITIAL_COL_HP: u8 = 100;

pub const TOWER_FLAG_ACTIVE: u8 = 1 << 0;
pub const TOWER_FLAG_TILTING: u8 = 1 << 1;
pub const TOWER_FLAG_IMPACTED: u8 = 1 << 2;
pub const TOWER_FLAG_FALLEN: u8 = 1 << 3;
pub const TOWER_FLAG_SECONDARY: u8 = 1 << 4; // cascade depth limiter (max 1 hop)

// Q16.16 fixed-point constants.
pub const Q16_SHIFT: i32 = 16;
pub const Q16_ONE: i32 = 1 << 16; // 65536
pub const Q16_HALF_PI: i32 = 102_944; // (PI / 2) * 65536
pub const Q16_PI: i32 = 205_887; // PI * 65536
pub const Q16_TAU: i32 = 411_775; // 2 * PI * 65536
pub const Q16_DT_60HZ: i32 = 1_092; // 65536 / 60

// Eccentricity threshold in normalized footprint units (Q16): ~0.20 (lost 1 flank).
pub const TOWER_ECC_THRESHOLD_Q16: i32 = 13_107;
// Minimum total remaining HP ratio (Q16) that always triggers collapse: 0.30.
pub const TOWER_MIN_HP_FRAC_Q16: i32 = 19_661;
// Angular angle (rad Q16) at which a falling tower checks neighbor impact (~26 deg).
pub const TOWER_CASCADE_MIN_ANGLE_Q16: i32 = 29_491;
// Angular angle (rad Q16) at which a falling tower triggers water splash (~66 deg).
pub const TOWER_WATER_ANGLE_Q16: i32 = 75_366;
// Default water impact height threshold in world units (Q16): 0.5m -> 0.5 in Q16.
pub const TOWER_WATER_Y_MAX_Q16: i32 = 32_768;

// Normalized Q16 local footprints for the 12 load-bearing columns:
// 0..8 = perimeter ring, 8..12 = structural core.
pub const COL_OFFSETS_Q16: [(i32, i32); TOWER_COL_COUNT] = [
    (65_536, 0),        // 0: East
    (65_536, 65_536),   // 1: South-East
    (0, 65_536),        // 2: South
    (-65_536, 65_536),  // 3: South-West
    (-65_536, 0),       // 4: West
    (-65_536, -65_536), // 5: North-West
    (0, -65_536),       // 6: North
    (65_536, -65_536),  // 7: North-East
    (22_938, 22_938),   // 8: Core SE (+0.35, +0.35)
    (-22_938, 22_938),  // 9: Core SW (-0.35, +0.35)
    (-22_938, -22_938), // 10: Core NW (-0.35, -0.35)
    (22_938, -22_938),  // 11: Core NE (+0.35, -0.35)
];

// Core columns carry 1.4x axial load weight compared to perimeter columns.
pub const COL_WEIGHTS: [i64; TOWER_COL_COUNT] = [
    256, 256, 256, 256, 256, 256, 256, 256, 358, 358, 358, 358,
];

#[inline(always)]
pub const fn q16_from_i32(v: i32) -> i32 {
    v.saturating_mul(Q16_ONE)
}

#[inline(always)]
pub fn q16_from_f32(v: f32) -> i32 {
    let s = v * (Q16_ONE as f32);
    if s >= 2_147_483_520.0 {
        i32::MAX
    } else if s <= -2_147_483_520.0 {
        i32::MIN
    } else if s >= 0.0 {
        (s + 0.5) as i32
    } else {
        (s - 0.5) as i32
    }
}

#[inline(always)]
pub const fn q16_to_f32(v: i32) -> f32 {
    (v as f32) * (1.0 / 65_536.0)
}

#[inline(always)]
pub const fn q16_mul(a: i32, b: i32) -> i32 {
    let p = (a as i64) * (b as i64);
    (p >> Q16_SHIFT) as i32
}

#[inline(always)]
pub const fn q16_div(a: i32, b: i32) -> i32 {
    if b == 0 {
        return 0;
    }
    let n = (a as i64) << Q16_SHIFT;
    (n / (b as i64)) as i32
}

#[inline(always)]
pub const fn iabs_i64(v: i64) -> i64 {
    if v < 0 { -v } else { v }
}

/// Exact integer square root for 64-bit unsigned values (bit-by-bit, 0-bit deterministic).
#[inline(always)]
pub const fn isqrt_u64(n: u64) -> u64 {
    if n <= 1 {
        return n;
    }
    let mut bit = 1u64 << 62;
    while bit > n {
        bit >>= 2;
    }
    let mut rem = n;
    let mut res = 0u64;
    while bit != 0 {
        if rem >= res + bit {
            rem -= res + bit;
            res = (res >> 1) + bit;
        } else {
            res >>= 1;
        }
        bit >>= 2;
    }
    res
}

#[inline(always)]
pub const fn q16_sqrt(x: i32) -> i32 {
    if x <= 0 {
        return 0;
    }
    isqrt_u64((x as u64) << Q16_SHIFT) as i32
}

/// Wrap angle in radians Q16 into `[-PI, PI]`.
#[inline(always)]
pub fn q16_wrap_angle(mut rad: i32) -> i32 {
    while rad > Q16_PI {
        rad -= Q16_TAU;
    }
    while rad < -Q16_PI {
        rad += Q16_TAU;
    }
    rad
}

/// Pure integer Q16.16 sine & cosine (5th-order Horner polynomial, zero floats, 0-bit drift).
#[inline(always)]
pub fn q16_sin_cos(rad_q16: i32) -> (i32, i32) {
    let mut x = q16_wrap_angle(rad_q16);
    let mut cos_sign: i64 = 1;
    if x > Q16_HALF_PI {
        x = Q16_PI - x;
        cos_sign = -1;
    } else if x < -Q16_HALF_PI {
        x = -Q16_PI - x;
        cos_sign = -1;
    }
    let x64 = x as i64;
    let x2 = (x64 * x64) >> Q16_SHIFT;

    // sin(x) ~= x * (1 - x^2/6 + x^4/120)
    let s_inner = Q16_ONE as i64 - ((x2 * 10_923) >> Q16_SHIFT) + ((((x2 * x2) >> Q16_SHIFT) * 546) >> Q16_SHIFT);
    let s = ((x64 * s_inner) >> Q16_SHIFT).clamp(-(Q16_ONE as i64), Q16_ONE as i64) as i32;

    // cos(x) ~= 1 - x^2/2 + x^4/24 - x^6/720
    let x4 = (x2 * x2) >> Q16_SHIFT;
    let x6 = (x4 * x2) >> Q16_SHIFT;
    let c_abs = Q16_ONE as i64 - (x2 >> 1) + ((x4 * 2_731) >> Q16_SHIFT) - ((x6 * 91) >> Q16_SHIFT);
    let c = (cos_sign * c_abs).clamp(-(Q16_ONE as i64), Q16_ONE as i64) as i32;
    (s, c)
}

/// Pure integer Q16.16 atan2(y, x) returning radians Q16 in `[-PI, PI]`.
#[inline(always)]
pub fn q16_atan2(y: i32, x: i32) -> i32 {
    if x == 0 && y == 0 {
        return 0;
    }
    let ax = iabs_i64(x as i64);
    let ay = iabs_i64(y as i64);
    let swap = ay > ax;
    let (num, den) = if swap { (ax, ay) } else { (ay, ax) };
    let z = ((num << Q16_SHIFT) / den.max(1)) as i64;
    let z2 = (z * z) >> Q16_SHIFT;
    // atan(z) ~= z * (0.999866 - 0.3302995*z^2 + 0.180141*z^4 - 0.085133*z^6 + 0.020835*z^8)
    let p = (((((1_365 * z2) >> Q16_SHIFT) - 5_579) * z2) >> Q16_SHIFT) + 11_806;
    let p = (((p * z2) >> Q16_SHIFT) - 21_646) * z2;
    let p = (p >> Q16_SHIFT) + 65_527;
    let mut r = ((z * p) >> Q16_SHIFT) as i32;
    if swap {
        r = Q16_HALF_PI - r;
    }
    if x < 0 {
        r = Q16_PI - r;
    }
    if y < 0 {
        r = -r;
    }
    r
}

/// Check whether `(x, z)` lies inside the open Victoria Harbour water mask.
/// Matches `WorldAsset::floor_at` harbour bounds (excluding the central deck strip).
#[inline(always)]
pub fn is_harbour_water_f32(x: f32, z: f32) -> bool {
    let ax = if x < 0.0 { -x } else { x };
    let az = if z < 0.0 { -z } else { z };
    if ax <= 22.0 && az <= 65.0 {
        return false;
    }
    z >= -70.0 && z <= 78.0 && x >= -270.0 && x <= 290.0
}

#[inline(always)]
pub const fn is_harbour_water_q16(x_q16: i32, z_q16: i32) -> bool {
    let ax = if x_q16 < 0 { -(x_q16 as i64) } else { x_q16 as i64 };
    let az = if z_q16 < 0 { -(z_q16 as i64) } else { z_q16 as i64 };
    if ax <= 22 * Q16_ONE as i64 && az <= 65 * Q16_ONE as i64 {
        return false;
    }
    z_q16 >= -70 * Q16_ONE
        && z_q16 <= 78 * Q16_ONE
        && x_q16 >= -270 * Q16_ONE
        && x_q16 <= 290 * Q16_ONE
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TowerStructureState {
    pub tower_id: u32,
    pub slab_idx: u32,
    pub cx_q16: i32,
    pub cy_q16: i32,
    pub cz_q16: i32,
    pub hw_q16: i32,
    pub hd_q16: i32,
    pub h_q16: i32,
    pub topple_yaw_q16: i32,
    pub topple_angle_q16: i32,
    pub topple_omega_q16: i32,
    pub col_hp: [u8; TOWER_COL_COUNT],
    pub flags: u8,
    pub water_emitted: u8,
    pub cascade_done: u8,
    pub pad: u8,
}

impl TowerStructureState {
    pub const fn empty() -> Self {
        Self {
            tower_id: 0,
            slab_idx: 0,
            cx_q16: 0,
            cy_q16: 0,
            cz_q16: 0,
            hw_q16: 0,
            hd_q16: 0,
            h_q16: 0,
            topple_yaw_q16: 0,
            topple_angle_q16: 0,
            topple_omega_q16: 0,
            col_hp: [TOWER_INITIAL_COL_HP; TOWER_COL_COUNT],
            flags: 0,
            water_emitted: 0,
            cascade_done: 0,
            pad: 0,
        }
    }

    #[inline(always)]
    pub const fn is_active(&self) -> bool {
        (self.flags & TOWER_FLAG_ACTIVE) != 0
    }

    #[inline(always)]
    pub const fn is_tilting(&self) -> bool {
        (self.flags & TOWER_FLAG_TILTING) != 0
    }

    #[inline(always)]
    pub const fn is_fallen(&self) -> bool {
        (self.flags & TOWER_FLAG_FALLEN) != 0
    }

    #[inline(always)]
    pub const fn is_tilted_or_fallen(&self) -> bool {
        self.topple_angle_q16 > 0 || (self.flags & (TOWER_FLAG_TILTING | TOWER_FLAG_FALLEN)) != 0
    }

    #[inline(always)]
    pub const fn total_hp(&self) -> u32 {
        let mut s = 0u32;
        let mut i = 0;
        while i < TOWER_COL_COUNT {
            s += self.col_hp[i] as u32;
            i += 1;
        }
        s
    }

    /// Select the closest load-bearing column index (0..12) to world hit point `(hx, hz)`.
    pub fn pick_column_q16(&self, hx_q16: i32, hz_q16: i32) -> usize {
        let inv_hw_den = self.hw_q16.max(Q16_ONE >> 1);
        let inv_hd_den = self.hd_q16.max(Q16_ONE >> 1);
        let lx = q16_div(hx_q16 - self.cx_q16, inv_hw_den).clamp(-Q16_ONE, Q16_ONE);
        let lz = q16_div(hz_q16 - self.cz_q16, inv_hd_den).clamp(-Q16_ONE, Q16_ONE);

        let mut best_idx = 0usize;
        let mut best_d2 = i64::MAX;
        for (i, &(cx, cz)) in COL_OFFSETS_Q16.iter().enumerate() {
            let dx = (lx - cx) as i64;
            let dz = (lz - cz) as i64;
            let d2 = dx * dx + dz * dz;
            if d2 < best_d2 {
                best_d2 = d2;
                best_idx = i;
            }
        }
        best_idx
    }

    /// Compute the remaining support-polygon centroid shift and return `(fall_dir_x, fall_dir_z, ecc)` in Q16.
    /// Fall direction points opposite to the remaining support centroid (toward weakened columns).
    pub fn support_eccentricity_q16(&self) -> (i32, i32, i32) {
        let mut w_sum = 0i64;
        let mut sx = 0i64;
        let mut sz = 0i64;
        for (i, &(ox, oz)) in COL_OFFSETS_Q16.iter().enumerate() {
            let w = (self.col_hp[i] as i64) * COL_WEIGHTS[i];
            w_sum += w;
            sx += w * (ox as i64);
            sz += w * (oz as i64);
        }
        if w_sum <= 0 {
            return (0, Q16_ONE, Q16_ONE);
        }
        // Remaining support centroid -> overhang vector is opposite sign.
        let ex = (-sx / w_sum) as i32;
        let ez = (-sz / w_sum) as i32;
        let ecc_sq = ((ex as i64) * (ex as i64) + (ez as i64) * (ez as i64)) >> Q16_SHIFT;
        let ecc = isqrt_u64((ecc_sq.max(0) as u64) << Q16_SHIFT) as i32;
        (ex, ez, ecc)
    }

    /// Apply damage to a specific column index and check eccentricity collapse trigger.
    /// Returns `true` if this hit transitioned the tower into `TOWER_FLAG_TILTING`.
    pub fn apply_column_damage(&mut self, col_idx: usize, amount: u8) -> bool {
        if col_idx >= TOWER_COL_COUNT || amount == 0 {
            return false;
        }
        self.col_hp[col_idx] = self.col_hp[col_idx].saturating_sub(amount);
        if (self.flags & (TOWER_FLAG_TILTING | TOWER_FLAG_FALLEN | TOWER_FLAG_IMPACTED)) != 0 {
            return false;
        }
        let (ex, ez, ecc) = self.support_eccentricity_q16();
        let max_hp = (TOWER_COL_COUNT as i64) * (TOWER_INITIAL_COL_HP as i64);
        let hp_frac_q16 = (((self.total_hp() as i64) << Q16_SHIFT) / max_hp) as i32;
        if ecc >= TOWER_ECC_THRESHOLD_Q16 || hp_frac_q16 <= TOWER_MIN_HP_FRAC_Q16 {
            self.flags |= TOWER_FLAG_TILTING;
            // Forward convention in sim-core is (sin(yaw), cos(yaw)).
            self.topple_yaw_q16 = if ex == 0 && ez == 0 {
                0
            } else {
                q16_atan2(ex, ez)
            };
            let excess = (ecc - TOWER_ECC_THRESHOLD_Q16).max(0);
            self.topple_omega_q16 = (16_384 + (excess >> 1)).max(16_384); // >= 0.25 rad/s kick
            if self.topple_angle_q16 < 2_048 {
                self.topple_angle_q16 = 2_048; // ~0.031 rad initial lean
            }
            return true;
        }
        false
    }

    /// Step deterministic Q16 rigid-body hinge topple integration for one fixed 60Hz tick.
    /// Returns `(impacted_now, water_impact_xz_opt)`.
    pub fn step_topple_tick(&mut self) -> (bool, Option<(i32, i32)>) {
        if !self.is_active() || !self.is_tilting() {
            return (false, None);
        }
        let (sin_t, cos_t) = q16_sin_cos(self.topple_angle_q16);
        // Effective rotational gravity factor (3g / 2H) scaled for ~2.5s cinematic topple.
        let h_eff = self.h_q16.max(8 * Q16_ONE);
        let k_grav = q16_div(38 * Q16_ONE, h_eff).clamp(49_152, 196_608); // 0.75..3.0 s^-2
        let alpha = q16_mul(k_grav, sin_t.max(8_192));
        self.topple_omega_q16 = self.topple_omega_q16.saturating_add(q16_mul(alpha, Q16_DT_60HZ));
        self.topple_angle_q16 = self
            .topple_angle_q16
            .saturating_add(q16_mul(self.topple_omega_q16, Q16_DT_60HZ));

        let mut impacted_now = false;
        if self.topple_angle_q16 >= Q16_HALF_PI {
            self.topple_angle_q16 = Q16_HALF_PI;
            self.topple_omega_q16 = 0;
            self.flags = (self.flags & !TOWER_FLAG_TILTING) | TOWER_FLAG_IMPACTED | TOWER_FLAG_FALLEN;
            impacted_now = true;
        }

        let mut water_hit = None;
        if self.water_emitted == 0
            && (impacted_now || self.topple_angle_q16 >= TOWER_WATER_ANGLE_Q16)
        {
            let (sin_y, cos_y) = q16_sin_cos(self.topple_yaw_q16);
            let reach = q16_mul(self.h_q16, sin_t);
            let tip_x = self.cx_q16.saturating_add(q16_mul(sin_y, reach));
            let tip_z = self.cz_q16.saturating_add(q16_mul(cos_y, reach));
            let tip_y = self.cy_q16.saturating_add(q16_mul(self.h_q16, cos_t));
            if tip_y <= TOWER_WATER_Y_MAX_Q16 && is_harbour_water_q16(tip_x, tip_z) {
                self.water_emitted = 1;
                water_hit = Some((tip_x, tip_z));
            } else if impacted_now && is_harbour_water_q16(tip_x, tip_z) {
                self.water_emitted = 1;
                water_hit = Some((tip_x, tip_z));
            }
        }
        (impacted_now, water_hit)
    }

    /// Compute the falling tower's top tip point `(x, y, z)` in world units (`f32`).
    pub fn tip_world_f32(&self) -> [f32; 3] {
        let (sin_y, cos_y) = q16_sin_cos(self.topple_yaw_q16);
        let (sin_t, cos_t) = q16_sin_cos(self.topple_angle_q16);
        let h = q16_to_f32(self.h_q16);
        let sy = q16_to_f32(sin_y);
        let cy = q16_to_f32(cos_y);
        let st = q16_to_f32(sin_t);
        let ct = q16_to_f32(cos_t);
        [
            q16_to_f32(self.cx_q16) + sy * st * h,
            q16_to_f32(self.cy_q16) + ct * h,
            q16_to_f32(self.cz_q16) + cy * st * h,
        ]
    }

    /// Ray-vs-tilted-tower OBB intersection. Returns hit distance `t` along `(dx, dy, dz)` in `[0, max_t]`.
    #[allow(clippy::too_many_arguments)]
    pub fn raycast_obb(
        &self,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
    ) -> Option<f32> {
        if !self.is_active() || max_t <= 0.0 {
            return None;
        }
        let (sin_y_q, cos_y_q) = q16_sin_cos(self.topple_yaw_q16);
        let (sin_t_q, cos_t_q) = q16_sin_cos(self.topple_angle_q16);
        let sy = q16_to_f32(sin_y_q);
        let cy = q16_to_f32(cos_y_q);
        let st = q16_to_f32(sin_t_q);
        let ct = q16_to_f32(cos_t_q);

        // Local orthonormal frame:
        // side  = (cy, 0, -sy)
        // up_t  = (sy*st, ct, cy*st)
        // fwd_t = (sy*ct, -st, cy*ct)
        let ax0 = [cy, 0.0, -sy];
        let ax1 = [sy * st, ct, cy * st];
        let ax2 = [sy * ct, -st, cy * ct];

        let h = q16_to_f32(self.h_q16);
        let hw = q16_to_f32(self.hw_q16);
        let hd = q16_to_f32(self.hd_q16);
        let abs_sy = if sy < 0.0 { -sy } else { sy };
        let abs_cy = if cy < 0.0 { -cy } else { cy };
        let he0 = abs_cy * hw + abs_sy * hd; // side
        let he1 = h * 0.5; // up_t
        let he2 = abs_sy * hw + abs_cy * hd; // fwd_t

        let cx = q16_to_f32(self.cx_q16) + ax1[0] * he1;
        let cy_mid = q16_to_f32(self.cy_q16) + ax1[1] * he1;
        let cz = q16_to_f32(self.cz_q16) + ax1[2] * he1;

        let px = ox - cx;
        let py = oy - cy_mid;
        let pz = oz - cz;

        let axes = [ax0, ax1, ax2];
        let extents = [he0, he1, he2];
        let mut tmin = 0.0f32;
        let mut tmax = max_t;
        for i in 0..3 {
            let a = axes[i];
            let p_l = px * a[0] + py * a[1] + pz * a[2];
            let d_l = dx * a[0] + dy * a[1] + dz * a[2];
            let e = extents[i];
            if (if d_l < 0.0 { -d_l } else { d_l }) < 1e-6 {
                if p_l < -e || p_l > e {
                    return None;
                }
            } else {
                let inv_d = 1.0 / d_l;
                let mut t0 = (-e - p_l) * inv_d;
                let mut t1 = (e - p_l) * inv_d;
                if t0 > t1 {
                    core::mem::swap(&mut t0, &mut t1);
                }
                if t0 > tmin {
                    tmin = t0;
                }
                if t1 < tmax {
                    tmax = t1;
                }
                if tmin > tmax {
                    return None;
                }
            }
        }
        if tmin >= 0.0 && tmin <= max_t {
            Some(tmin)
        } else {
            None
        }
    }

    /// Top surface elevation of a tilted/fallen tower at `(x, z)` if within its projected OBB footprint.
    pub fn top_y_at(&self, x: f32, z: f32, pad: f32) -> Option<f32> {
        if !self.is_active() || !self.is_tilted_or_fallen() {
            return None;
        }
        let (sin_y_q, cos_y_q) = q16_sin_cos(self.topple_yaw_q16);
        let (sin_t_q, cos_t_q) = q16_sin_cos(self.topple_angle_q16);
        let sy = q16_to_f32(sin_y_q);
        let cy = q16_to_f32(cos_y_q);
        let st = q16_to_f32(sin_t_q);
        let ct = q16_to_f32(cos_t_q);

        let rx = x - q16_to_f32(self.cx_q16);
        let rz = z - q16_to_f32(self.cz_q16);
        // Project into (side, u) horizontal basis.
        let along_side = rx * cy - rz * sy;
        let along_u = rx * sy + rz * cy;
        let h = q16_to_f32(self.h_q16);
        let hw = q16_to_f32(self.hw_q16);
        let hd = q16_to_f32(self.hd_q16);
        let abs_sy = if sy < 0.0 { -sy } else { sy };
        let abs_cy = if cy < 0.0 { -cy } else { cy };
        let he_side = abs_cy * hw + abs_sy * hd + pad;
        let he_u = abs_sy * hw + abs_cy * hd + pad;

        if along_side < -he_side || along_side > he_side {
            return None;
        }
        let len_u = h * st + he_u * ct;
        if along_u < -he_u || along_u > len_u + pad {
            return None;
        }
        // Linear envelope height from base to fallen top face.
        let frac = if len_u > 1e-4 {
            (along_u / len_u).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let top_y = q16_to_f32(self.cy_q16) + h * ct * frac + (abs_sy * hw + abs_cy * hd) * st * 0.5;
        Some(top_y)
    }

    /// Test whether a sphere/capsule point `(px, py, pz)` with radius `r` overlaps the tilted OBB.
    pub fn overlaps_sphere(&self, px: f32, py: f32, pz: f32, r: f32) -> bool {
        if !self.is_active() {
            return false;
        }
        let (sin_y_q, cos_y_q) = q16_sin_cos(self.topple_yaw_q16);
        let (sin_t_q, cos_t_q) = q16_sin_cos(self.topple_angle_q16);
        let sy = q16_to_f32(sin_y_q);
        let cy = q16_to_f32(cos_y_q);
        let st = q16_to_f32(sin_t_q);
        let ct = q16_to_f32(cos_t_q);

        let ax0 = [cy, 0.0, -sy];
        let ax1 = [sy * st, ct, cy * st];
        let ax2 = [sy * ct, -st, cy * ct];

        let h = q16_to_f32(self.h_q16);
        let hw = q16_to_f32(self.hw_q16);
        let hd = q16_to_f32(self.hd_q16);
        let abs_sy = if sy < 0.0 { -sy } else { sy };
        let abs_cy = if cy < 0.0 { -cy } else { cy };
        let he0 = abs_cy * hw + abs_sy * hd;
        let he1 = h * 0.5;
        let he2 = abs_sy * hw + abs_cy * hd;

        let cx = q16_to_f32(self.cx_q16) + ax1[0] * he1;
        let cy_mid = q16_to_f32(self.cy_q16) + ax1[1] * he1;
        let cz = q16_to_f32(self.cz_q16) + ax1[2] * he1;

        let dx = px - cx;
        let dy = py - cy_mid;
        let dz = pz - cz;

        let l0 = dx * ax0[0] + dy * ax0[1] + dz * ax0[2];
        let l1 = dx * ax1[0] + dy * ax1[1] + dz * ax1[2];
        let l2 = dx * ax2[0] + dy * ax2[1] + dz * ax2[2];

        let e0 = (if l0 < 0.0 { -l0 } else { l0 } - he0).max(0.0);
        let e1 = (if l1 < 0.0 { -l1 } else { l1 } - he1).max(0.0);
        let e2 = (if l2 < 0.0 { -l2 } else { l2 } - he2).max(0.0);
        e0 * e0 + e1 * e1 + e2 * e2 <= r * r
    }
}

/// Fixed-capacity sparse pool of active damaged skyscrapers inside `WorldState`.
#[derive(Clone, Copy)]
pub struct TowerPool {
    pub slots: [TowerStructureState; MAX_ACTIVE_TOWERS],
    pub active_count: u16,
    pub revision: u16,
}

impl Default for TowerPool {
    fn default() -> Self {
        Self::new()
    }
}

impl TowerPool {
    pub const fn new() -> Self {
        Self {
            slots: [TowerStructureState::empty(); MAX_ACTIVE_TOWERS],
            active_count: 0,
            revision: 0,
        }
    }

    #[inline(always)]
    pub fn reset(&mut self) {
        self.slots = [TowerStructureState::empty(); MAX_ACTIVE_TOWERS];
        self.active_count = 0;
        self.revision = 0;
    }

    #[inline(always)]
    pub fn copy_from(&mut self, other: &TowerPool) {
        self.slots = other.slots;
        self.active_count = other.active_count;
        self.revision = other.revision;
    }

    pub fn find_slot(&self, tower_id: u32) -> Option<usize> {
        let n = (self.active_count as usize).min(MAX_ACTIVE_TOWERS);
        for i in 0..n {
            if self.slots[i].is_active() && self.slots[i].tower_id == tower_id {
                return Some(i);
            }
        }
        None
    }

    /// Register or fetch a sparse tower slot. Returns slot index, or `None` if pool is full.
    #[allow(clippy::too_many_arguments)]
    pub fn register_tower(
        &mut self,
        tower_id: u32,
        slab_idx: u32,
        cx_q16: i32,
        cy_q16: i32,
        cz_q16: i32,
        hw_q16: i32,
        hd_q16: i32,
        h_q16: i32,
    ) -> Option<usize> {
        if let Some(idx) = self.find_slot(tower_id) {
            return Some(idx);
        }
        let n = self.active_count as usize;
        if n >= MAX_ACTIVE_TOWERS {
            return None;
        }
        let mut t = TowerStructureState::empty();
        t.tower_id = tower_id;
        t.slab_idx = slab_idx;
        t.cx_q16 = cx_q16;
        t.cy_q16 = cy_q16;
        t.cz_q16 = cz_q16;
        t.hw_q16 = hw_q16.max(Q16_ONE >> 1);
        t.hd_q16 = hd_q16.max(Q16_ONE >> 1);
        t.h_q16 = h_q16.max(2 * Q16_ONE);
        t.flags = TOWER_FLAG_ACTIVE;
        self.slots[n] = t;
        self.active_count = (n + 1) as u16;
        self.revision = self.revision.wrapping_add(1);
        Some(n)
    }

    /// Damage the closest column of `tower_id` to `(hx_q16, hz_q16)`.
    /// Returns `(slot_idx, col_idx, started_tilting)`.
    pub fn damage_at(
        &mut self,
        tower_id: u32,
        hx_q16: i32,
        hz_q16: i32,
        amount: u8,
    ) -> Option<(usize, usize, bool)> {
        let idx = self.find_slot(tower_id)?;
        let col = self.slots[idx].pick_column_q16(hx_q16, hz_q16);
        let tilted = self.slots[idx].apply_column_damage(col, amount);
        self.revision = self.revision.wrapping_add(1);
        Some((idx, col, tilted))
    }

    /// Step all active tilting towers, apply single-hop secondary neighbor-tower column damage,
    /// and write up to `out_water.len()` water splash impacts `(tip_x_q16, tip_z_q16, height_q16)`.
    /// Returns `(impacted_count, water_event_count)`.
    pub fn step_all_ticks(
        &mut self,
        out_water: &mut [(i32, i32, i32)],
    ) -> (u32, usize) {
        let n = (self.active_count as usize).min(MAX_ACTIVE_TOWERS);
        let mut impacted = 0u32;
        let mut water_n = 0usize;
        let mut changed = false;

        // Collect pending neighbor hits in a small fixed stack array (zero heap alloc, zero cascade loop).
        let mut hits: [(usize, i32, i32); 8] = [(0, 0, 0); 8];
        let mut hit_n = 0usize;

        for i in 0..n {
            if !self.slots[i].is_tilting() {
                continue;
            }
            changed = true;
            let (imp, wh) = self.slots[i].step_topple_tick();
            if imp {
                impacted += 1;
            }
            if let Some((wx, wz)) = wh
                && water_n < out_water.len()
            {
                out_water[water_n] = (wx, wz, self.slots[i].h_q16);
                water_n += 1;
            }

            // Secondary neighbor-tower impact (capped at 1 hop: SECONDARY towers cannot cascade further).
            let src = self.slots[i];
            if src.cascade_done == 0
                && (src.flags & TOWER_FLAG_SECONDARY) == 0
                && src.topple_angle_q16 >= TOWER_CASCADE_MIN_ANGLE_Q16
            {
                let tip = src.tip_world_f32();
                let base_x = q16_to_f32(src.cx_q16);
                let base_y = q16_to_f32(src.cy_q16);
                let base_z = q16_to_f32(src.cz_q16);
                for j in 0..n {
                    if j == i || !self.slots[j].is_active() || self.slots[j].is_fallen() {
                        continue;
                    }
                    let rad = q16_to_f32(self.slots[j].hw_q16.max(self.slots[j].hd_q16)) + 1.5;
                    // Test midpoint & tip samples along the falling tower spine against neighbor OBB.
                    let mut struck = false;
                    let mut sx = tip[0];
                    let mut sz = tip[2];
                    for frac in [0.55f32, 0.78f32, 1.0f32] {
                        let px = base_x + (tip[0] - base_x) * frac;
                        let py = base_y + (tip[1] - base_y) * frac;
                        let pz = base_z + (tip[2] - base_z) * frac;
                        if self.slots[j].overlaps_sphere(px, py, pz, rad * 0.35) {
                            struck = true;
                            sx = px;
                            sz = pz;
                            break;
                        }
                    }
                    if struck && hit_n < hits.len() {
                        hits[hit_n] = (j, q16_from_f32(sx), q16_from_f32(sz));
                        hit_n += 1;
                        self.slots[i].cascade_done = 1;
                        break;
                    }
                }
            }
        }

        // Apply secondary neighbor column damage outside the borrow loop (strictly capped to 1 hop).
        for &(j, hx_q, hz_q) in hits.iter().take(hit_n) {
            let nb = &mut self.slots[j];
            nb.flags |= TOWER_FLAG_SECONDARY;
            let col = nb.pick_column_q16(hx_q, hz_q);
            nb.apply_column_damage(col, 55);
            if col < 8 {
                nb.apply_column_damage((col + 1) & 7, 30);
                nb.apply_column_damage((col + 7) & 7, 30);
            }
            changed = true;
        }

        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
        (impacted, water_n)
    }

    /// Raycast all active tilted/fallen towers for the closest hit strictly nearer than `max_t`.
    #[allow(clippy::too_many_arguments)]
    pub fn raycast_tilted(
        &self,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
    ) -> Option<(usize, u32, f32)> {
        let n = (self.active_count as usize).min(MAX_ACTIVE_TOWERS);
        let mut best_t = max_t;
        let mut best: Option<(usize, u32, f32)> = None;
        for i in 0..n {
            let t = &self.slots[i];
            if !t.is_active() || !t.is_tilted_or_fallen() {
                continue;
            }
            if let Some(hit_t) = t.raycast_obb(ox, oy, oz, dx, dy, dz, best_t)
                && hit_t < best_t
            {
                best_t = hit_t;
                best = Some((i, t.tower_id, hit_t));
            }
        }
        best
    }

    /// Highest surface elevation across active tilted/fallen towers at `(x, z)`.
    pub fn max_floor_at(&self, x: f32, z: f32, pad: f32, feet_y: f32) -> Option<f32> {
        let n = (self.active_count as usize).min(MAX_ACTIVE_TOWERS);
        let mut best: Option<f32> = None;
        for i in 0..n {
            let t = &self.slots[i];
            if !t.is_active() || !t.is_tilted_or_fallen() {
                continue;
            }
            if let Some(y) = t.top_y_at(x, z, pad)
                && y <= feet_y + 24.0
                && best.is_none_or(|b| y > b)
            {
                best = Some(y);
            }
        }
        best
    }

    /// Check if `slab_idx` is currently superseded by a tilting/fallen sparse tower record.
    #[inline(always)]
    pub fn is_slab_tilted(&self, slab_idx: u32) -> bool {
        let n = (self.active_count as usize).min(MAX_ACTIVE_TOWERS);
        for i in 0..n {
            let t = &self.slots[i];
            if t.is_active() && t.is_tilted_or_fallen() && t.slab_idx == slab_idx {
                return true;
            }
        }
        false
    }
}

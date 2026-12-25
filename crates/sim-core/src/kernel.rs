// Zero-copy deterministic WASM combat/defense/kinematics kernels (+simd128).
// Shares a single static KERNEL_SLAB_FLOATS buffer with JS hosts over wasm.memory.buffer
// (zero SharedArrayBuffer, zero COOP/COEP, zero per-tick allocations).

use core::cell::UnsafeCell;
use world_core::math::{PI, det_sin_cos, det_sqrt, f32_clamp, f32_max, f32_min};

use crate::{
    DOWN_VALUE_DECAY_DELAY, DOWN_VALUE_DECAY_RATE, DRAGOON_SWARM_DURATION,
    DRAGOON_SWARM_LAUNCH_SEC, DRAGOON_SWARM_RADIUS, DRAGOON_SWARM_RECALL_SEC,
    JUST_GUARD_WINDOW, MELEE_CLASH_REACH, MELEE_CLASH_WINDOW,
    PARRY_JUST_GUARD_WINDOW, SHIELD_BREAK_COOLDOWN, SHIELD_BREAK_REBOOT_FRAC,
    SHIELD_BREAK_STAGGER, SHIELD_REGEN_DELAY, SHIELD_REGEN_RATE,
};

pub const KERNEL_SLAB_FLOATS: usize = 4096;
pub const GUARD_COUNTER_WINDOW: f32 = 2.0;
pub const JUST_GUARD_BOOST_RESTORE: f32 = 25.0;
pub const AUTO_HEAL_DELAY: f32 = 10.0;
pub const AUTO_HEAL_RATE: f32 = 0.06;

// Strides inside KERNEL_SLAB:
// - Shield step: 8 floats/seat [hp, maxHp, cdUntil, cooldown, broken, lastHitAt, guarding, active]
pub const SHIELD_ROW_FLOATS: usize = 8;
// - DownValue & auto-heal step: 10 floats/seat
//   [hp, maxHp, downValue, lastDownHitAt, knockdownUntil, hitStopUntil, lastCombatAt, autoHealing, damageWear, active]
pub const DOWN_HEAL_ROW_FLOATS: usize = 10;
// - Melee clash step: 9 floats/seat
//   [x, y, z, team, swingAge, dirX, dirY, dirZ, active]
//   Output pairs written starting at offset 2048: [count_bits, a0, b0, a1, b1, ...]
pub const CLASH_ROW_FLOATS: usize = 9;
pub const CLASH_OUT_OFFSET: usize = 2048;

// cos(65°) = 130° active front guard arc
const ACTIVE_FRONT_COS: f32 = 0.422_618_27;
// cos(37.5°) = 75° passive left-front shield arc around 20° left axis
const PASSIVE_HALF_COS: f32 = 0.793_353_3;
const PASSIVE_AXIS_SIN: f32 = 0.342_020_15;
const PASSIVE_AXIS_COS: f32 = 0.939_692_6;

struct SlabCell(UnsafeCell<[f32; KERNEL_SLAB_FLOATS]>);
// SAFETY: WASM execution is single-threaded; native tests serialize per-test slices or use pure helpers.
unsafe impl Sync for SlabCell {}

static KERNEL_SLAB: SlabCell = SlabCell(UnsafeCell::new([0.0; KERNEL_SLAB_FLOATS]));

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_slab_ptr() -> *mut f32 {
    // SAFETY: Returns pointer to static aligned slab for zero-copy JS TypedArray view.
    unsafe { (*KERNEL_SLAB.0.get()).as_mut_ptr() }
}

#[inline(always)]
pub fn step_shields_slice(slab: &mut [f32], count: usize, now: f32, dt: f32) {
    let max_n = count.min(slab.len() / SHIELD_ROW_FLOATS);
    for i in 0..max_n {
        let o = i * SHIELD_ROW_FLOATS;
        if slab[o + 7] == 0.0 {
            continue;
        }
        let max_shd = slab[o + 1];
        if max_shd <= 0.0 {
            continue;
        }
        let cd_until = slab[o + 2];
        if cd_until > now {
            slab[o + 4] = 1.0; // broken
            slab[o + 3] = f32_max(0.0, cd_until - now);
            continue;
        }
        if slab[o + 4] != 0.0 {
            slab[o + 4] = 0.0;
            slab[o + 3] = 0.0;
            slab[o + 2] = 0.0;
            let reboot = (max_shd * SHIELD_BREAK_REBOOT_FRAC + 0.5) as i32 as f32;
            slab[o] = f32_max(slab[o], reboot);
            slab[o + 5] = now - SHIELD_REGEN_DELAY;
        }
        slab[o + 3] = 0.0;
        let guarding = slab[o + 6] != 0.0;
        if !guarding && slab[o] < max_shd && now - slab[o + 5] >= SHIELD_REGEN_DELAY - 1e-6 {
            slab[o] = f32_min(max_shd, slab[o] + max_shd * SHIELD_REGEN_RATE * dt);
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_step_shields(count: u32, now: f32, dt: f32) {
    // SAFETY: Single-threaded WASM kernel call.
    let slab = unsafe { &mut *KERNEL_SLAB.0.get() };
    step_shields_slice(slab, count as usize, now, dt);
}

#[inline(always)]
pub fn is_back_attack_pure(q: [f32; 3], qyaw: f32, qpitch: f32, o: [f32; 3]) -> bool {
    let dx = o[0] - q[0];
    let dy = o[1] - (q[1] + 1.6);
    let dz = o[2] - q[2];
    let dist = det_sqrt(dx * dx + dy * dy + dz * dz);
    if dist < 1e-4 {
        return false;
    }
    let (sy, cy) = det_sin_cos(qyaw);
    let (sp, cp) = det_sin_cos(qpitch);
    let fx = sy * cp;
    let fy = sp;
    let fz = -cy * cp;
    (dx * fx + dy * fy + dz * fz) / dist < -0.5
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_is_back_attack(
    qx: f32,
    qy: f32,
    qz: f32,
    qyaw: f32,
    qpitch: f32,
    ox: f32,
    oy: f32,
    oz: f32,
) -> u32 {
    is_back_attack_pure([qx, qy, qz], qyaw, qpitch, [ox, oy, oz]) as u32
}

#[inline(always)]
fn facing_active(q: [f32; 3], qyaw: f32, qpitch: f32, o: [f32; 3]) -> bool {
    let dx = o[0] - q[0];
    let dy = o[1] - (q[1] + 1.6);
    let dz = o[2] - q[2];
    let dist = det_sqrt(dx * dx + dy * dy + dz * dz);
    if dist < 1e-4 {
        return true;
    }
    let (sy, cy) = det_sin_cos(qyaw);
    let (sp, cp) = det_sin_cos(qpitch);
    let front = (dx * sy - dz * cy) * cp + dy * sp;
    front >= ACTIVE_FRONT_COS * dist
}

#[inline(always)]
fn facing_passive(q: [f32; 3], qyaw: f32, qpitch: f32, o: [f32; 3]) -> bool {
    let dx = o[0] - q[0];
    let dy = o[1] - (q[1] + 1.6);
    let dz = o[2] - q[2];
    let dist = det_sqrt(dx * dx + dy * dy + dz * dz);
    if dist < 1e-4 {
        return true;
    }
    let (sy, cy) = det_sin_cos(qyaw);
    let (sp, cp) = det_sin_cos(qpitch);
    let ax = sy * PASSIVE_AXIS_COS - cy * PASSIVE_AXIS_SIN;
    let az = -cy * PASSIVE_AXIS_COS - sy * PASSIVE_AXIS_SIN;
    let dot = (dx * (ax * cp) + dy * sp + dz * (az * cp)) / dist;
    dot >= PASSIVE_HALF_COS
}

/// Evaluates all 5 Contract v1 defense types over KERNEL_SLAB[0..16] -> outputs [16..26].
/// Inputs [0..16]:
///   0..2: qx, qy, qz | 3: qyaw | 4: qpitch
///   5..7: ox, oy, oz | 8: shieldHp | 9: maxShieldHp
///   10: shieldCooldownUntil | 11: guard (0/1/2/3) | 12: guardRaisedAt
///   13: boost | 14: brokenUntil | 15: staggerUntil
/// Flags bitmask:
///   bit0: barrier | bit1: superArmor | bit2: isSaber | bit3: isPhysicalIncoming
///   bit4: passiveShieldOn | bit5: scopedCritBypass | bit6: hidePassiveSlot
///   bit7: hasCounterCap | bit8: passiveCounterCap
/// Outputs [16..26]:
///   16: scale | 17: shieldHp | 18: shieldBroken | 19: shieldCooldownUntil | 20: shieldCooldown
///   21: brokenUntil | 22: staggerUntil | 23: boost | 24: guardCounterDelta | 25: shieldDrained
/// Return value:
///   bits 0..3: blocked (0/1/2/3) | bit4: justGuard | bit5: shieldBrokenNow | bit6: pierced | bit7: counterReady
pub fn mitigate_slab(
    slab: &mut [f32],
    defense_type: u32,
    weapon: u32,
    flags: u32,
    now: f32,
    power: f32,
    shield_break_mult: f32,
) -> u32 {
    let qx = slab[0];
    let qy = slab[1];
    let qz = slab[2];
    let qyaw = slab[3];
    let qpitch = slab[4];
    let ox = slab[5];
    let oy = slab[6];
    let oz = slab[7];
    let mut shield_hp = slab[8];
    let mut shield_cd_until = slab[10];
    let guard = slab[11] != 0.0;
    let guard_raised_at = slab[12];
    let mut boost = slab[13];
    let mut broken_until = slab[14];
    let mut stagger_until = slab[15];

    let barrier = (flags & 1) != 0;
    let super_armor = (flags & 2) != 0;
    let is_saber = (flags & 4) != 0 || weapon == 1;
    let is_phys_in = (flags & 8) != 0 || weapon == 7;
    let passive_on = (flags & 16) != 0;
    let scoped_crit_bypass = (flags & 32) != 0;
    let hide_passive = (flags & 64) != 0;
    let has_counter = (flags & 128) != 0;
    let passive_counter = (flags & 256) != 0;

    let is_hybrid = defense_type == 1;
    let is_physical = defense_type == 2;
    let is_remote_barrier = defense_type == 4;
    let is_parry_evade = defense_type == 5;

    let base_scale = if barrier { 0.3 } else { 1.0 };
    let scale_sa = if super_armor { base_scale * 0.6 } else { base_scale };
    let shield_intact = is_parry_evade || (shield_cd_until <= now && shield_hp > 0.0);
    let base_break = if weapon == 1 || weapon == 4 || weapon == 7 || weapon == 8 {
        1.5
    } else {
        1.0
    };
    let def_drain_mult = if is_physical && is_phys_in {
        0.75
    } else if is_hybrid && is_phys_in {
        0.85
    } else {
        1.0
    };
    let s_mult = base_break * f32_max(0.01, shield_break_mult) * def_drain_mult;

    let mut shield_broken_now = false;
    let mut shield_drained = 0.0f32;
    let mut counter_ready = false;
    let mut shield_broken_flag = 0.0f32;
    let mut shield_cd_out = f32_max(0.0, shield_cd_until - now);
    let mut guard_counter_set = 0.0f32;

    let mut apply_drain = |dmg: f32| {
        let before = shield_hp;
        let drain = dmg * s_mult;
        shield_hp = f32_max(0.0, before - drain);
        shield_drained = before - shield_hp;
        if shield_hp <= 0.0 {
            shield_hp = 0.0;
            shield_broken_flag = 1.0;
            shield_cd_until = now + SHIELD_BREAK_COOLDOWN;
            shield_cd_out = SHIELD_BREAK_COOLDOWN;
            if !super_armor {
                broken_until = f32_max(broken_until, now + SHIELD_BREAK_STAGGER);
                stagger_until = f32_max(stagger_until, now + SHIELD_BREAK_STAGGER);
            }
            shield_broken_now = true;
        }
    };

    let (out_scale, blocked, just_guard, pierced) = if guard
        && shield_intact
        && (is_remote_barrier || facing_active([qx, qy, qz], qyaw, qpitch, [ox, oy, oz]))
    {
        let jg_win = if is_parry_evade {
            PARRY_JUST_GUARD_WINDOW
        } else {
            JUST_GUARD_WINDOW
        };
        if now - guard_raised_at <= jg_win {
            boost = f32_min(100.0, boost + JUST_GUARD_BOOST_RESTORE);
            if has_counter && (passive_counter || is_parry_evade) {
                guard_counter_set = now + GUARD_COUNTER_WINDOW;
                counter_ready = true;
            }
            (0.0, 2u32, true, false)
        } else if is_parry_evade {
            let dr = if super_armor { 0.55 * 0.6 } else { 0.55 };
            (f32_min(scale_sa, dr), 1u32, false, false)
        } else {
            apply_drain(power);
            if !shield_broken_now && has_counter && passive_counter {
                guard_counter_set = now + GUARD_COUNTER_WINDOW;
                counter_ready = true;
            }
            if is_saber {
                (scale_sa, 0u32, false, true)
            } else {
                let active_dr = if is_remote_barrier {
                    0.35
                } else if is_hybrid && is_phys_in {
                    0.20
                } else {
                    0.25
                };
                let dr = if super_armor { active_dr * 0.6 } else { active_dr };
                (f32_min(scale_sa, dr), 1u32, false, false)
            }
        }
    } else if !scoped_crit_bypass
        && !is_parry_evade
        && !hide_passive
        && passive_on
        && !guard
        && shield_intact
        && (is_remote_barrier || facing_passive([qx, qy, qz], qyaw, qpitch, [ox, oy, oz]))
    {
        apply_drain(power);
        if !shield_broken_now && has_counter && passive_counter {
            guard_counter_set = now + GUARD_COUNTER_WINDOW;
            counter_ready = true;
        }
        if is_saber {
            (scale_sa, 0u32, false, true)
        } else {
            let passive_dr = if is_remote_barrier {
                0.60
            } else if is_physical && is_phys_in {
                0.42
            } else {
                0.50
            };
            let dr = if super_armor { passive_dr * 0.6 } else { passive_dr };
            (f32_min(scale_sa, dr), 3u32, false, false)
        }
    } else {
        (scale_sa, if barrier { 1u32 } else { 0u32 }, false, false)
    };

    slab[16] = out_scale;
    slab[17] = shield_hp;
    slab[18] = shield_broken_flag;
    slab[19] = shield_cd_until;
    slab[20] = shield_cd_out;
    slab[21] = broken_until;
    slab[22] = stagger_until;
    slab[23] = boost;
    slab[24] = guard_counter_set;
    slab[25] = shield_drained;

    blocked
        | ((just_guard as u32) << 4)
        | ((shield_broken_now as u32) << 5)
        | ((pierced as u32) << 6)
        | ((counter_ready as u32) << 7)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_mitigate(
    defense_type: u32,
    weapon: u32,
    flags: u32,
    now: f32,
    power: f32,
    shield_break_mult: f32,
) -> u32 {
    // SAFETY: Single-threaded WASM kernel call.
    let slab = unsafe { &mut *KERNEL_SLAB.0.get() };
    mitigate_slab(slab, defense_type, weapon, flags, now, power, shield_break_mult)
}

pub fn step_down_and_heal_slice(slab: &mut [f32], count: usize, now: f32, dt: f32) {
    let max_n = count.min(slab.len() / DOWN_HEAL_ROW_FLOATS);
    for i in 0..max_n {
        let o = i * DOWN_HEAL_ROW_FLOATS;
        if slab[o + 9] == 0.0 || slab[o] <= 0.0 {
            slab[o + 7] = 0.0;
            continue;
        }
        let max_hp = slab[o + 1];
        if slab[o + 2] > 0.0 && now - slab[o + 3] >= DOWN_VALUE_DECAY_DELAY - 1e-6 {
            slab[o + 2] = f32_max(0.0, slab[o + 2] - DOWN_VALUE_DECAY_RATE * dt);
        }
        if slab[o + 4] > 0.0 && now >= slab[o + 4] {
            slab[o + 4] = 0.0;
        }
        if slab[o + 5] > 0.0 && now >= slab[o + 5] {
            slab[o + 5] = 0.0;
        }
        let out_sec = f32_max(0.0, now - slab[o + 6]);
        if slab[o] < max_hp && out_sec >= AUTO_HEAL_DELAY - 1e-6 {
            let next_hp = slab[o] + max_hp * AUTO_HEAL_RATE * dt;
            if next_hp >= max_hp - 1e-6 {
                slab[o] = max_hp;
                slab[o + 7] = 0.0;
            } else {
                slab[o] = next_hp;
                slab[o + 7] = 1.0;
            }
        } else {
            slab[o + 7] = 0.0;
        }
        if max_hp > 0.0 {
            slab[o + 8] = f32_clamp(1.0 - slab[o] / max_hp, 0.0, 1.0);
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_step_down_and_heal(count: u32, now: f32, dt: f32) {
    // SAFETY: Single-threaded WASM kernel call.
    let slab = unsafe { &mut *KERNEL_SLAB.0.get() };
    step_down_and_heal_slice(slab, count as usize, now, dt);
}

pub fn resolve_clashes_slice(slab: &mut [f32], count: usize) -> u32 {
    let n = count.min(CLASH_OUT_OFFSET / CLASH_ROW_FLOATS);
    let mut pairs = 0usize;
    let mut used = [false; 100];
    let n_cap = n.min(100);
    for i in 0..n_cap {
        let oi = i * CLASH_ROW_FLOATS;
        if used[i] || slab[oi + 8] == 0.0 || slab[oi + 4] > MELEE_CLASH_WINDOW {
            continue;
        }
        for j in (i + 1)..n_cap {
            let oj = j * CLASH_ROW_FLOATS;
            if used[j]
                || slab[oj + 8] == 0.0
                || slab[oj + 3] == slab[oi + 3]
                || slab[oj + 4] > MELEE_CLASH_WINDOW
            {
                continue;
            }
            let dx = slab[oj] - slab[oi];
            let dy = slab[oj + 1] - slab[oi + 1];
            let dz = slab[oj + 2] - slab[oi + 2];
            let dist = det_sqrt(dx * dx + dy * dy + dz * dz);
            if dist > MELEE_CLASH_REACH {
                continue;
            }
            let inv_d = if dist > 1e-4 { 1.0 / dist } else { 1.0 };
            let ux = dx * inv_d;
            let uy = dy * inv_d;
            let uz = dz * inv_d;
            let dot_a = slab[oi + 5] * ux + slab[oi + 6] * uy + slab[oi + 7] * uz;
            let dot_b = slab[oj + 5] * (-ux) + slab[oj + 6] * (-uy) + slab[oj + 7] * (-uz);
            if dot_a < 0.25 || dot_b < 0.25 {
                continue;
            }
            used[i] = true;
            used[j] = true;
            let out_idx = CLASH_OUT_OFFSET + pairs * 2;
            if out_idx + 1 < KERNEL_SLAB_FLOATS {
                slab[out_idx] = i as f32;
                slab[out_idx + 1] = j as f32;
                pairs += 1;
            }
            break;
        }
    }
    pairs as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_resolve_clashes(count: u32) -> u32 {
    // SAFETY: Single-threaded WASM kernel call.
    let slab = unsafe { &mut *KERNEL_SLAB.0.get() };
    resolve_clashes_slice(slab, count as usize)
}

#[inline(always)]
pub fn dist_seg_sq_pure(p: [f32; 3], a: [f32; 3], b: [f32; 3]) -> (f32, f32) {
    let abx = b[0] - a[0];
    let aby = b[1] - a[1];
    let abz = b[2] - a[2];
    let len_sq = abx * abx + aby * aby + abz * abz;
    let mut t = 0.0f32;
    if len_sq > 1e-8 {
        t = f32_clamp(
            ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / len_sq,
            0.0,
            1.0,
        );
    }
    let cx = a[0] + abx * t - p[0];
    let cy = a[1] + aby * t - p[1];
    let cz = a[2] + abz * t - p[2];
    (cx * cx + cy * cy + cz * cz, t)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_dist_seg_sq(
    px: f32,
    py: f32,
    pz: f32,
    ax: f32,
    ay: f32,
    az: f32,
    bx: f32,
    by: f32,
    bz: f32,
) -> f32 {
    let (d2, t) = dist_seg_sq_pure([px, py, pz], [ax, ay, az], [bx, by, bz]);
    // SAFETY: Single-threaded WASM kernel call writes clamped segment parameter t to slab[0].
    unsafe {
        (*KERNEL_SLAB.0.get())[0] = t;
    }
    d2
}

/// Computes DRAGOON Swarm 3-phase pod target position into KERNEL_SLAB[0..3]
/// (`phase`: 0=LAUNCH, 1=ORBIT, 2=RECALL) or Ready Above shoulder offset (`phase=3`).
/// Inputs in KERNEL_SLAB[0..12]:
///   0..2: startX/Y/Z | 3..5: targetX/Y/Z | 6: angle | 7: elevPhase
///   8: u (0..1) | 9: arcSide (-1/+1) | 10: arcLift | 11: index
#[unsafe(no_mangle)]
pub extern "C" fn sim_kernel_step_pod_orbit(phase: u32, pod_count: u32) {
    // SAFETY: Single-threaded WASM kernel call.
    let s = unsafe { &mut *KERNEL_SLAB.0.get() };
    let sx = s[0];
    let sy = s[1];
    let sz = s[2];
    let tx = s[3];
    let ty = s[4];
    let tz = s[5];
    let ang = s[6];
    let elev = s[7];
    let u = f32_clamp(s[8], 0.0, 1.0);
    let arc_side = s[9];
    let arc_lift = s[10];
    let idx = s[11];

    if phase == 3 {
        // Ready Above follow offset (tx/ty/tz = owner xyz, ang = owner yaw)
        let n = pod_count.max(1) as f32;
        let half = ((n * 0.5) + 0.499_9) as i32 as f32;
        let side = if idx < half { -1.0 } else { 1.0 };
        let slot = idx % half;
        let lat = side * (0.68 + slot * 0.28);
        let up = 2.05 + (half - 1.0 - slot) * 0.32;
        let back = 0.35 + slot * 0.14;
        let (sin_y, cos_y) = det_sin_cos(ang);
        s[0] = tx + cos_y * lat - sin_y * back;
        s[1] = ty + up;
        s[2] = tz + sin_y * lat + cos_y * back;
        return;
    }

    let (sin_a, cos_a) = det_sin_cos(ang);
    let (sin_e, _) = det_sin_cos(ang * 1.7 + elev);
    let dx_orb = tx + cos_a * DRAGOON_SWARM_RADIUS;
    let dy_orb = ty + sin_e * 1.3;
    let dz_orb = tz + sin_a * DRAGOON_SWARM_RADIUS;

    if phase == 1 {
        s[0] = dx_orb;
        s[1] = dy_orb;
        s[2] = dz_orb;
        s[3] = DRAGOON_SWARM_DURATION;
        return;
    }
    let (sin_bow, _) = det_sin_cos(u * PI);
    if phase == 2 {
        let ease = u * u * (3.0 - 2.0 * u);
        s[0] = sx + (tx - sx) * ease;
        s[1] = sy + (ty - sy) * ease + 1.8 * sin_bow;
        s[2] = sz + (tz - sz) * ease;
        s[3] = DRAGOON_SWARM_RECALL_SEC;
        return;
    }
    // Phase 0: LAUNCH (approximates 1 - (1-u)^2.2 with zero libm via (1-u)^2.25)
    let one_m = 1.0 - u;
    let ease = 1.0 - one_m * one_m * det_sqrt(det_sqrt(one_m));
    let flx = dx_orb - sx;
    let flz = dz_orb - sz;
    let flen = det_sqrt(flx * flx + flz * flz).max(1.0);
    let px = (-flz / flen) * arc_side;
    let pz = (flx / flen) * arc_side;
    let idx_mod = ((idx as u32) % 4) as f32;
    let spread = f32_min(6.0, 2.2 + flen * 0.10) * (0.75 + idx_mod * 0.14);
    s[0] = sx + (dx_orb - sx) * ease + px * spread * sin_bow;
    s[1] = sy + (dy_orb - sy) * ease + arc_lift * sin_bow;
    s[2] = sz + (dz_orb - sz) * ease + pz * spread * sin_bow;
    s[3] = DRAGOON_SWARM_LAUNCH_SEC;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mitigate_covers_just_guard_saber_pierce_and_all_def_types() {
        let mut slab = [0.0f32; KERNEL_SLAB_FLOATS];
        // Defender at origin facing -Z (yaw=0), attack from (0, 1.6, -10).
        slab[5] = 0.0;
        slab[6] = 1.6;
        slab[7] = -10.0;
        slab[8] = 180.0;
        slab[9] = 180.0;
        slab[11] = 1.0; // guarding
        slab[12] = 1.0; // raised at t=1.0
        slab[13] = 50.0;

        // Just Guard at t=1.1 (within 0.22s window): 0 dmg, +25 boost.
        let r_jg = mitigate_slab(&mut slab, 0, 2, 16 | 128, 1.1, 40.0, 1.0);
        assert_eq!(r_jg & 0x0f, 2);
        assert_ne!(r_jg & (1 << 4), 0);
        assert_eq!(slab[16], 0.0);
        assert_eq!(slab[23], 75.0);

        // Saber active guard pierce: full hull DR, 1.5x shield drain.
        let r_saber = mitigate_slab(&mut slab, 0, 1, 4 | 16, 2.0, 60.0, 1.0);
        assert_eq!(r_saber & 0x0f, 0);
        assert_ne!(r_saber & (1 << 6), 0);
        assert_eq!(slab[16], 1.0);
        assert_eq!(slab[17], 90.0);

        // Remote barrier passive 360° block from behind (oz=+10).
        slab[7] = 10.0;
        slab[8] = 180.0;
        slab[11] = 0.0;
        let r_rb = mitigate_slab(&mut slab, 4, 2, 16, 2.0, 40.0, 1.0);
        assert_eq!(r_rb & 0x0f, 3);
        assert!((slab[16] - 0.60).abs() < 1e-5);
    }

    #[test]
    fn down_value_decay_and_seg_distance() {
        let mut slab = [0.0f32; KERNEL_SLAB_FLOATS];
        slab[0] = 300.0;
        slab[1] = 450.0;
        slab[2] = 70.0;
        slab[3] = 0.0;
        slab[6] = 0.0;
        slab[9] = 1.0;

        step_down_and_heal_slice(&mut slab, 1, 2.0, 0.5);
        assert_eq!(slab[2], 70.0);
        step_down_and_heal_slice(&mut slab, 1, 3.0, 0.5);
        assert!((slab[2] - 50.0).abs() < 1e-4);

        let (d2, t) = dist_seg_sq_pure([5.0, 3.0, 0.0], [0.0, 0.0, 0.0], [10.0, 0.0, 0.0]);
        assert!((d2 - 9.0).abs() < 1e-5);
        assert!((t - 0.5).abs() < 1e-5);
    }

    #[test]
    fn back_attack_and_clash_detection() {
        assert!(is_back_attack_pure([0.0, 0.0, 0.0], 0.0, 0.0, [0.0, 1.6, 10.0]));
        assert!(!is_back_attack_pure([0.0, 0.0, 0.0], 0.0, 0.0, [0.0, 1.6, -10.0]));

        let mut slab = [0.0f32; KERNEL_SLAB_FLOATS];
        // Pilot 0 at z=3 facing -Z; Pilot 1 at z=0 facing +Z
        slab[2] = 3.0;
        slab[3] = 0.0;
        slab[4] = 0.05;
        slab[7] = -1.0;
        slab[8] = 1.0;

        let o1 = CLASH_ROW_FLOATS;
        slab[o1 + 2] = 0.0;
        slab[o1 + 3] = 1.0;
        slab[o1 + 4] = 0.05;
        slab[o1 + 7] = 1.0;
        slab[o1 + 8] = 1.0;
        assert_eq!(resolve_clashes_slice(&mut slab, 2), 1);
        assert_eq!(slab[CLASH_OUT_OFFSET], 0.0);
        assert_eq!(slab[CLASH_OUT_OFFSET + 1], 1.0);
    }
}

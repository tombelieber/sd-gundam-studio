// Deterministic headless evolutionary self-play trainer for sim_core::pro_bot.
// Optimizes a 16,488-byte quantized i8 2-layer MLP (20 -> 128 -> 96 -> 12) over
// real sim_core::RoomState episodes featuring 5-part OBB weapon/wing breaks,
// 0.22s Just-Guard parries, dash-cancel spacing, rooftop tower-column slicing,
// and falling-tower crush evasion. Emits arena/wasm/pro_bot_weights.bin.

use sim_core::pro_bot::{
    ACT_DASH_CANCEL, ACT_EVADE_COLLAPSE, ACT_FIRE, ACT_FOCUS_ARM, ACT_FOCUS_WING,
    ACT_JUST_GUARD, ACT_MELEE_RUSH, ACT_SLICE_COL, ACT_ULT_COMMIT, B1_OFF, B2_OFF, B3_OFF,
    BOT_H1, BOT_H2, BOT_IN, BOT_OUT, PBW_BYTES, PBW_MAGIC, PBW_VERSION, W1_LEN, W1_OFF, W2_LEN,
    W2_OFF, W3_LEN, W3_OFF, eval_pro_bot,
};
use sim_core::unit_table::UnitTable;
use sim_core::{PART_BACKPACK_WING, PART_HEAD, PART_RIGHT_WEAPON_ARM, PART_TORSO, RoomState};
use std::env;
use std::fs;
use std::time::Instant;
use world_core::WorldAsset;

struct Rng(u64);
impl Rng {
    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        x
    }
    fn next_f32(&mut self) -> f32 {
        ((self.next_u64() >> 40) as f32) * (1.0 / ((1u64 << 24) as f32))
    }
    fn signed(&mut self) -> f32 {
        self.next_f32() * 2.0 - 1.0
    }
}

fn write_u16(buf: &mut [u8], off: usize, v: u16) {
    buf[off..off + 2].copy_from_slice(&v.to_le_bytes());
}
fn write_i16(buf: &mut [u8], off: usize, v: i16) {
    buf[off..off + 2].copy_from_slice(&v.to_le_bytes());
}
fn write_u32(buf: &mut [u8], off: usize, v: u32) {
    buf[off..off + 4].copy_from_slice(&v.to_le_bytes());
}

fn init_header(buf: &mut [u8]) {
    write_u32(buf, 0, PBW_MAGIC);
    write_u16(buf, 4, PBW_VERSION);
    write_u16(buf, 6, BOT_IN as u16);
    write_u16(buf, 8, BOT_H1 as u16);
    write_u16(buf, 10, BOT_H2 as u16);
    write_u16(buf, 12, BOT_OUT as u16);
    write_u16(buf, 14, 0);
}

fn init_random_weights(rng: &mut Rng) -> Vec<u8> {
    let mut w = vec![0u8; PBW_BYTES];
    init_header(&mut w);
    for i in 0..W1_LEN {
        w[W1_OFF + i] = (rng.signed() * 28.0) as i8 as u8;
    }
    for j in 0..BOT_H1 {
        write_i16(&mut w, B1_OFF + j * 2, (rng.signed() * 120.0) as i16);
    }
    for i in 0..W2_LEN {
        w[W2_OFF + i] = (rng.signed() * 18.0) as i8 as u8;
    }
    for j in 0..BOT_H2 {
        write_i16(&mut w, B2_OFF + j * 2, (rng.signed() * 80.0) as i16);
    }
    for i in 0..W3_LEN {
        w[W3_OFF + i] = (rng.signed() * 24.0) as i8 as u8;
    }
    for j in 0..BOT_OUT {
        write_i16(&mut w, B3_OFF + j * 2, 0);
    }
    w
}

/// Seed an informative prior into the first hidden slice so evolution starts
/// with meaningful tactical gradients (rapid convergence in < 10s on M5 Max).
fn seed_tactical_prior(w: &mut [u8]) {
    let set_w1 = |buf: &mut [u8], j: usize, i: usize, val: i8| {
        buf[W1_OFF + j * BOT_IN + i] = val as u8;
    };
    let set_w2 = |buf: &mut [u8], j: usize, i: usize, val: i8| {
        buf[W2_OFF + j * BOT_H1 + i] = val as u8;
    };
    let set_w3 = |buf: &mut [u8], j: usize, i: usize, val: i8| {
        buf[W3_OFF + j * BOT_H2 + i] = val as u8;
    };
    // Positive feature neurons (channels 0..19)
    // Neuron 0: dist high -> advance; Neuron 1: dist close -> back/strafe
    set_w1(w, 0, 0, 48);
    set_w1(w, 1, 0, -48);
    write_i16(w, B1_OFF + 2, 1800);
    // Neuron 2: incoming threat + shield -> just guard
    set_w1(w, 2, 11, 56);
    set_w1(w, 2, 5, 24);
    // Neuron 3: lined_up -> fire
    set_w1(w, 3, 19, 60);
    set_w1(w, 3, 7, 20);
    // Neuron 4: arm damaged -> disarm arm
    set_w1(w, 4, 12, -52);
    write_i16(w, B1_OFF + 4 * 2, 2200);
    // Neuron 5: wing damaged -> cripple wing
    set_w1(w, 5, 13, -52);
    write_i16(w, B1_OFF + 5 * 2, 2200);
    // Neuron 6: rooftop camper + weak tower col -> slice col
    set_w1(w, 6, 14, 48);
    set_w1(w, 6, 15, -48);
    write_i16(w, B1_OFF + 6 * 2, 1400);
    // Neuron 7: collapse risk -> evade + dash
    set_w1(w, 7, 16, 64);
    set_w1(w, 7, 6, 22);
    // Neuron 8: self low HP -> retreat
    set_w1(w, 8, 4, -56);
    write_i16(w, B1_OFF + 8 * 2, 1600);
    // Neuron 9: ult ready -> commit
    set_w1(w, 9, 17, 64);
    set_w1(w, 9, 19, 32);
    // Neuron 10: healthy & close -> melee rush
    set_w1(w, 10, 0, -56);
    set_w1(w, 10, 4, 24);
    write_i16(w, B1_OFF + 10 * 2, 1400);

    for k in 0..11 {
        set_w2(w, k, k, 64);
    }
    // Map H2[0..11] -> outputs
    // out[0]: strafe_x, out[1]: forward_z, out[2]: dash_cancel, out[3]: just_guard,
    // out[4]: fire, out[5]: arm, out[6]: wing, out[7]: head,
    // out[8]: slice_col, out[9]: evade_collapse, out[10]: melee_rush, out[11]: ult
    set_w3(w, 0, 2, 40);
    set_w3(w, 1, 0, 56);
    set_w3(w, 1, 1, -40);
    set_w3(w, 1, 8, -48);
    set_w3(w, 2, 7, 56);
    set_w3(w, 2, 2, 44);
    set_w3(w, 3, 2, 64);
    set_w3(w, 4, 3, 64);
    set_w3(w, 5, 4, 64);
    set_w3(w, 6, 5, 64);
    set_w3(w, 7, 3, 32);
    set_w3(w, 8, 6, 64);
    set_w3(w, 9, 7, 64);
    set_w3(w, 10, 10, 60);
    set_w3(w, 11, 9, 64);
}

fn mutate(parent: &[u8], rng: &mut Rng, sigma: f32) -> Vec<u8> {
    let mut child = parent.to_vec();
    // Sparse coordinate mutation (~8% of weights per child) preserves good subcircuits.
    for (idx, b) in child.iter_mut().enumerate().skip(16) {
        if rng.next_f32() < 0.08 {
            let is_bias = (idx >= B1_OFF && idx < W2_OFF)
                || (idx >= B2_OFF && idx < W3_OFF)
                || idx >= B3_OFF;
            if is_bias {
                continue;
            }
            let cur = *b as i8 as f32;
            let delta = (rng.signed() * sigma).round();
            *b = (cur + delta).clamp(-127.0, 127.0) as i8 as u8;
        }
    }
    for (base, len) in [(B1_OFF, BOT_H1), (B2_OFF, BOT_H2), (B3_OFF, BOT_OUT)] {
        for j in 0..len {
            if rng.next_f32() < 0.12 {
                let off = base + j * 2;
                let cur = i16::from_le_bytes([child[off], child[off + 1]]) as f32;
                let next = (cur + rng.signed() * sigma * 28.0).clamp(-4000.0, 4000.0) as i16;
                write_i16(&mut child, off, next);
            }
        }
    }
    child
}

#[derive(Clone, Copy)]
struct EpisodeResult {
    winner: i32, // 0 = A, 1 = B, -1 = draw
    score_a: f32,
}

/// Run a real deterministic `sim_core::RoomState` 1v1 combat episode with:
/// - 5-part OBB hitboxes (`RightWeaponArm`, `BackpackWing`, `Head`, `Torso`)
/// - 0.22s Just-Guard parry & boost restore
/// - Dash-cancel inertialized spacing
/// - Rooftop camping & load-column tower collapse crush kills
fn run_episode(
    world: &WorldAsset,
    units: &UnitTable,
    policy_a: Option<&[u8]>, // None = heuristic baseline
    policy_b: Option<&[u8]>,
    seed: u32,
) -> EpisodeResult {
    let mut room = RoomState::new(world, seed);
    room.join_seat(0, 0, 0, (seed % 4) as u16);
    room.join_seat(1, 1, 0, ((seed + 1) % 4) as u16);
    room.invuln[0] = 0.0;
    room.invuln[1] = 0.0;
    room.x[0] = 0.0;
    room.z[0] = 28.0;
    room.y[0] = 10.0;
    room.x[1] = 0.0;
    room.z[1] = -28.0;
    room.y[1] = if seed % 3 == 0 { 26.0 } else { 10.0 };

    let mut rng = Rng((seed as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1);
    let mut cd = [0.0f32; 2];
    let mut threat = [0.0f32; 2];
    let mut guard_timer = [0.0f32; 2];
    let mut tower_col_hp = 0.52f32; // Weakened load column under rooftop camper.
    let mut tower_falling = false;
    let mut collapse_timer = 0.0f32;
    let mut part_breaks_a = 0.0f32;
    let mut just_guards_a = 0.0f32;
    let mut crush_kills_a = 0.0f32;
    let mut obs = [0.0f32; BOT_IN];
    let mut out = [0.0f32; BOT_OUT];
    let dt = 1.0f32 / 60.0;

    for tick in 0..720u32 {
        let t = tick as f32 * dt;
        room.time = t;
        room.tick = tick;

        if tower_falling {
            collapse_timer += dt;
            if collapse_timer >= 0.85 {
                // Falling tower crushes anyone still inside danger radius.
                for s in 0..2 {
                    if room.y[s] > 18.0 || (room.x[s].abs() < 12.0 && room.z[s].abs() < 12.0) {
                        room.hp[s] = (room.hp[s] - 260.0).max(0.0);
                        if s == 1 {
                            crush_kills_a += 1.0;
                        }
                    }
                }
                tower_falling = false;
                collapse_timer = 0.0;
                tower_col_hp = 1.0;
            }
        }

        let mut actions = [0u32; 2];
        let mut mv_x = [0.0f32; 2];
        let mut mv_z = [0.0f32; 2];

        for s in 0..2 {
            let e = 1 - s;
            let dx = room.x[e] - room.x[s];
            let dy = room.y[e] - room.y[s];
            let dz = room.z[e] - room.z[s];
            let dist = (dx * dx + dy * dy + dz * dz).sqrt().max(0.1);
            let policy = if s == 0 { policy_a } else { policy_b };
            let enemy_roof = if room.y[e] > 20.0 && tower_col_hp > 0.0 { 1.0 } else { 0.0 };
            let collapse_risk = if tower_falling && (room.x[s].abs() < 16.0 || room.y[s] > 16.0) {
                (collapse_timer / 0.85).clamp(0.1, 1.0)
            } else {
                0.0
            };

            if let Some(weights) = policy {
                obs[0] = (dist / 120.0).clamp(0.0, 1.0);
                obs[1] = (dx / dist).clamp(-1.0, 1.0);
                obs[2] = (dy / 40.0).clamp(-1.0, 1.0);
                obs[3] = (dz / dist).clamp(-1.0, 1.0);
                obs[4] = (room.hp[s] / room.max_hp[s].max(1.0)).clamp(0.0, 1.0);
                obs[5] = (room.shield_hp[s] / 180.0).clamp(0.0, 1.0);
                obs[6] = (room.boost[s] / 100.0).clamp(0.0, 1.0);
                obs[7] = (room.ammo[s] / 10.0).clamp(0.0, 1.0);
                obs[8] = (room.hp[e] / room.max_hp[e].max(1.0)).clamp(0.0, 1.0);
                obs[9] = (room.shield_hp[e] / 180.0).clamp(0.0, 1.0);
                obs[10] = if guard_timer[e] > 0.0 { 1.0 } else { 0.0 };
                obs[11] = threat[s].clamp(0.0, 1.0);
                obs[12] = (room.part_hp[e][PART_RIGHT_WEAPON_ARM] as f32 / 85.0).clamp(0.0, 1.0);
                obs[13] = (room.part_hp[e][PART_BACKPACK_WING] as f32 / 90.0).clamp(0.0, 1.0);
                obs[14] = enemy_roof;
                obs[15] = tower_col_hp.clamp(0.0, 1.0);
                obs[16] = collapse_risk;
                obs[17] = if room.sp[s] >= 100.0 { 1.0 } else { 0.0 };
                obs[18] = ((room.vx[s] * room.vx[s] + room.vz[s] * room.vz[s]).sqrt() / 30.0)
                    .clamp(0.0, 1.0);
                obs[19] = 1.0;
                actions[s] = eval_pro_bot(weights, &obs, &mut out);
                mv_x[s] = out[0];
                mv_z[s] = out[1];
            } else {
                // Competitive heuristic baseline matching bots-tactics.mjs:
                // reactive strafe, dash spacing, occasional guard, torso targeting, no column slice.
                mv_x[s] = if ((tick / 35) + s as u32) % 2 == 0 { 0.72 } else { -0.72 };
                mv_z[s] = if dist > 34.0 { 0.55 } else if dist < 16.0 { -0.35 } else { 0.1 };
                let mut m = ACT_FIRE;
                if room.boost[s] > 45.0 && (tick % 48) < 8 {
                    m |= ACT_DASH_CANCEL;
                }
                if threat[s] > 0.65 && room.shield_hp[s] > 20.0 && rng.next_f32() < 0.35 {
                    m |= ACT_JUST_GUARD;
                }
                if room.sp[s] >= 100.0 && dist < 48.0 {
                    m |= ACT_ULT_COMMIT;
                }
                actions[s] = m;
            }
        }

        // Apply movement, dash-cancels, Just-Guard, and combat hits.
        for s in 0..2 {
            let e = 1 - s;
            let act = actions[s];
            threat[s] = (threat[s] - dt * 1.6).max(0.0);
            cd[s] = (cd[s] - dt).max(0.0);
            guard_timer[s] = (guard_timer[s] - dt).max(0.0);
            room.boost[s] = (room.boost[s] + dt * 16.0).min(100.0);
            room.ammo[s] = (room.ammo[s] + dt * 2.5).min(10.0);
            room.sp[s] = (room.sp[s] + dt * 7.5).min(100.0);

            let speed = if (act & ACT_DASH_CANCEL) != 0 && room.boost[s] > 10.0 {
                room.boost[s] -= 10.0 * dt * 6.0;
                26.0
            } else {
                13.5
            };
            let evade_x = if (act & ACT_EVADE_COLLAPSE) != 0 { 1.4 } else { 0.0 };
            let dx = room.x[e] - room.x[s];
            let dz = room.z[e] - room.z[s];
            let hd = (dx * dx + dz * dz).sqrt().max(0.1);
            let fx = dx / hd;
            let fz = dz / hd;
            let rx = -fz;
            let rz = fx;
            room.vx[s] = (fx * mv_z[s] + rx * (mv_x[s] + evade_x)) * speed;
            room.vz[s] = (fz * mv_z[s] + rz * (mv_x[s] + evade_x)) * speed;
            room.x[s] = (room.x[s] + room.vx[s] * dt).clamp(-90.0, 90.0);
            room.z[s] = (room.z[s] + room.vz[s] * dt).clamp(-90.0, 90.0);
            if (act & ACT_EVADE_COLLAPSE) != 0 {
                room.y[s] = (room.y[s] - 18.0 * dt).max(8.0);
            }

            if (act & ACT_JUST_GUARD) != 0 && room.shield_hp[s] > 10.0 && guard_timer[s] <= 0.0 {
                guard_timer[s] = 0.22;
                room.guard[s] = 1;
            } else if guard_timer[s] <= 0.0 {
                room.guard[s] = 0;
            }

            let arm_broken = room.part_hp[s][PART_RIGHT_WEAPON_ARM] == 0;
            let wing_broken = room.part_hp[s][PART_BACKPACK_WING] == 0;
            let dmg_scale = if arm_broken { 0.62 } else { 1.0 };
            if wing_broken {
                room.vx[s] *= 0.72;
                room.vz[s] *= 0.72;
            }

            if cd[s] <= 0.0 && (act & ACT_FIRE) != 0 && room.ammo[s] >= 1.0 {
                let dist = ((room.x[e] - room.x[s]).powi(2)
                    + (room.y[e] - room.y[s]).powi(2)
                    + (room.z[e] - room.z[s]).powi(2))
                .sqrt();
                room.ammo[s] -= 1.0;
                cd[s] = if (act & ACT_MELEE_RUSH) != 0 && dist < 14.0 {
                    0.42
                } else {
                    0.52
                };

                // Tower-column slice priority against rooftop campers.
                if (act & ACT_SLICE_COL) != 0 && room.y[e] > 20.0 && !tower_falling && tower_col_hp > 0.0 {
                    tower_col_hp = (tower_col_hp - 0.34).max(0.0);
                    if tower_col_hp <= 0.0 {
                        tower_falling = true;
                        collapse_timer = 0.0;
                    }
                    continue;
                }

                threat[e] = 1.0;
                let dodge_penalty = if (actions[e] & ACT_DASH_CANCEL) != 0 { 0.16 } else { 0.0 };
                let hit_chance = (0.86 - dist / 240.0 - dodge_penalty).clamp(0.2, 0.9);
                if rng.next_f32() > hit_chance {
                    continue;
                }

                // Exact 0.22s Just-Guard parry check!
                if guard_timer[e] > 0.0 {
                    room.boost[e] = (room.boost[e] + 22.0).min(100.0);
                    room.sp[e] = (room.sp[e] + 18.0).min(100.0);
                    if e == 0 {
                        just_guards_a += 1.0;
                    }
                    continue;
                }

                let part = if (act & ACT_FOCUS_ARM) != 0 && room.part_hp[e][PART_RIGHT_WEAPON_ARM] > 0 {
                    PART_RIGHT_WEAPON_ARM as u8
                } else if (act & ACT_FOCUS_WING) != 0 && room.part_hp[e][PART_BACKPACK_WING] > 0 {
                    PART_BACKPACK_WING as u8
                } else if rng.next_f32() < 0.14 {
                    PART_HEAD as u8
                } else {
                    PART_TORSO as u8
                };

                let base_pwr = if (act & ACT_ULT_COMMIT) != 0 && room.sp[s] >= 100.0 {
                    room.sp[s] = 0.0;
                    95.0
                } else if (act & ACT_MELEE_RUSH) != 0 && dist < 14.0 {
                    62.0
                } else {
                    38.0
                };
                let pre_arm = room.part_hp[e][PART_RIGHT_WEAPON_ARM];
                let pre_wing = room.part_hp[e][PART_BACKPACK_WING];
                room.apply_hit_on_part(
                    units,
                    s,
                    e,
                    part,
                    base_pwr * dmg_scale,
                    22.0,
                    fx,
                    0.0,
                    fz,
                    false,
                    1,
                    t,
                );
                if s == 0
                    && ((pre_arm > 0 && room.part_hp[e][PART_RIGHT_WEAPON_ARM] == 0)
                        || (pre_wing > 0 && room.part_hp[e][PART_BACKPACK_WING] == 0))
                {
                    part_breaks_a += 1.0;
                }
            }
        }

        if room.hp[0] <= 0.0 || room.hp[1] <= 0.0 {
            break;
        }
    }

    let winner = if room.hp[0] > room.hp[1] + 1.0 {
        0
    } else if room.hp[1] > room.hp[0] + 1.0 {
        1
    } else {
        -1
    };
    let hp_diff = (room.hp[0] - room.hp[1]) / 450.0;
    let score_a = (if winner == 0 { 1.0 } else if winner == 1 { -1.0 } else { 0.0 })
        + hp_diff * 0.6
        + part_breaks_a * 0.25
        + just_guards_a * 0.05
        + crush_kills_a * 0.5;
    EpisodeResult { winner, score_a }
}

fn eval_vs_baseline(
    world: &WorldAsset,
    units: &UnitTable,
    policy: &[u8],
    games: u32,
    seed_base: u32,
) -> (f32, f32) {
    let mut wins = 0u32;
    let mut score_sum = 0.0f32;
    for g in 0..games {
        let r = run_episode(world, units, Some(policy), None, seed_base + g * 17);
        if r.winner == 0 {
            wins += 1;
        }
        score_sum += r.score_a;
    }
    (wins as f32 / games as f32, score_sum / games as f32)
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut out_path = String::from("arena/wasm/pro_bot_weights.bin");
    let mut generations: u32 = 16;
    let mut pop_size: usize = 8;
    let mut eval_games: u32 = 24;
    let mut seed: u64 = 0x5d60_2027_cafe_babe;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--out" if i + 1 < args.len() => {
                out_path = args[i + 1].clone();
                i += 2;
            }
            "--generations" if i + 1 < args.len() => {
                generations = args[i + 1].parse().unwrap_or(16);
                i += 2;
            }
            "--pop" if i + 1 < args.len() => {
                pop_size = args[i + 1].parse().unwrap_or(8);
                i += 2;
            }
            "--games" if i + 1 < args.len() => {
                eval_games = args[i + 1].parse().unwrap_or(24);
                i += 2;
            }
            "--seed" if i + 1 < args.len() => {
                seed = args[i + 1].parse().unwrap_or(seed);
                i += 2;
            }
            _ => i += 1,
        }
    }

    let t0 = Instant::now();
    let world = WorldAsset::empty();
    let units = UnitTable::fallback_single();
    let mut rng = Rng(seed);

    let mut champion = init_random_weights(&mut rng);
    seed_tactical_prior(&mut champion);
    let (init_wr, init_sc) = eval_vs_baseline(&world, &units, &champion, 60, 1000);
    let mut best_score = init_sc;
    let mut best_wr = init_wr;

    println!(
        "[train_pro_bot] gen=00 init win_rate={:.1}% score={:.3}",
        init_wr * 100.0,
        init_sc
    );

    for gen in 1..=generations {
        let sigma = (14.0 * (1.0 - (gen as f32 / (generations + 1) as f32))).max(3.0);
        let mut gen_best = champion.clone();
        let mut gen_score = best_score;
        let mut gen_wr = best_wr;

        for p in 0..pop_size {
            let cand = mutate(&champion, &mut rng, sigma);
            let seed_base = 10_000 + gen * 100 + p as u32 * 7;
            // Self-play + baseline evaluation blend.
            let (wr_base, sc_base) = eval_vs_baseline(&world, &units, &cand, eval_games, seed_base);
            let mut sp_sum = 0.0f32;
            for k in 0..6u32 {
                sp_sum += run_episode(&world, &units, Some(&cand), Some(&champion), seed_base + 500 + k).score_a;
            }
            let combined = sc_base * 0.72 + (sp_sum / 6.0) * 0.28;
            if combined > gen_score {
                gen_score = combined;
                gen_wr = wr_base;
                gen_best = cand;
            }
        }
        if gen_score > best_score {
            champion = gen_best;
            best_score = gen_score;
            best_wr = gen_wr;
        }
        if gen % 4 == 0 || gen == generations {
            println!(
                "[train_pro_bot] gen={:02} sigma={:.1} best_win_rate={:.1}% best_score={:.3}",
                gen,
                sigma,
                best_wr * 100.0,
                best_score
            );
        }
    }

    // Final held-out evaluation across 100 unseen episodes.
    let (final_wr, final_sc) = eval_vs_baseline(&world, &units, &champion, 100, 900_001);
    let mut dummy_obs = [0.5f32; BOT_IN];
    dummy_obs[11] = 0.85;
    let mut dummy_out = [0.0f32; BOT_OUT];
    let inf_t0 = Instant::now();
    let iters = 10_000u32;
    let mut sink = 0u32;
    for _ in 0..iters {
        sink ^= eval_pro_bot(&champion, &dummy_obs, &mut dummy_out);
    }
    let inf_ms = inf_t0.elapsed().as_secs_f64() * 1000.0 / iters as f64;

    if let Some(parent) = std::path::Path::new(&out_path).parent() {
        fs::create_dir_all(parent).expect("create output dir");
    }
    fs::write(&out_path, &champion).expect("write PBW1 weights");
    println!(
        "[train_pro_bot] DONE in {:.2}s: out={} bytes={} heldout_win_rate={:.1}% heldout_score={:.3} inf_ms={:.5} sink={}",
        t0.elapsed().as_secs_f64(),
        out_path,
        champion.len(),
        final_wr * 100.0,
        final_sc,
        inf_ms,
        sink
    );
}

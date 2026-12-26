// 60Hz deterministic SoA combat simulation matching Wave 0 4-Gundam baseline
// with D8 4-channel reactive state (statusBits, damageWear, hitImpulseDir, partBreakMask),
// 250ms SoA Lag-Comp ring, up to 256 active projectiles + 2-phase DRAGOON pods,
// and zero-copy PLAYER_STRIDE = 52 export slab.

use alloc::vec;
use alloc::vec::Vec;
use crate::math::{
    det_sin_cos, det_sqrt, f32_clamp, f32_max, f32_min,
    fnv1a_mix_f32, fnv1a_mix_u32, fnv1a_mix_u64, wrap_angle_f32, PI, SplitMix32,
};
use crate::world::{WorldAsset, WorldState};

pub const MAX_SEATS: usize = 100;
pub const MAX_PROJ: usize = 256;
pub const MAX_PODS: usize = 256;
pub const MAX_EVENTS: usize = 256;
pub const LAG_HISTORY_CAP: usize = 16; // 16 ticks @ 60Hz = 266ms >= 250ms rewind window
pub const PLAYER_STRIDE: usize = 52;   // D8 extended render/JS TypedArray slab stride (208 bytes/pilot)
pub const DT: f32 = 1.0 / 60.0;

// D8 StatusEffectRegistry open bit flags (bits 0..9 built-in, 10..31 open).
pub const STATUS_STAGGER: u32 = 1 << 0;
pub const STATUS_KNOCKDOWN: u32 = 1 << 1;
pub const STATUS_WAKEUP_INVULN: u32 = 1 << 2;
pub const STATUS_SHIELD_BROKEN: u32 = 1 << 3;
pub const STATUS_GUARD_IMPACT: u32 = 1 << 4;
pub const STATUS_OVERDRIVE: u32 = 1 << 5;
pub const STATUS_CLOAK: u32 = 1 << 6;
pub const STATUS_ARMOR_DEPLETED: u32 = 1 << 7;
pub const STATUS_EMP_JAMMED: u32 = 1 << 8;
pub const STATUS_BURNING: u32 = 1 << 9;

// Event codes mirroring network-binary-ow.mjs EVENT_TYPES.
pub const EV_SHOT: u8 = 0;
pub const EV_HIT: u8 = 1;
pub const EV_PRIME: u8 = 2;
pub const EV_SLASH: u8 = 3;
pub const EV_BURST: u8 = 5;
pub const EV_SHIELD: u8 = 7;
pub const EV_FRACTURE: u8 = 8;
pub const EV_SPAWN: u8 = 10;
pub const EV_DASH: u8 = 11;
pub const EV_KILL: u8 = 13;

#[derive(Clone, Copy)]
pub struct SimEvent {
    pub kind: u8,
    pub id: u8,
    pub target: i8,
    pub weapon: u8,
    pub flags: u8, // bit 0: blocked, bit 1: crit, bit 2: scoped
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub amount: i16,
    pub combo: u8,
}

#[derive(Clone, Copy)]
pub struct DecodedInput {
    pub seq: u16,
    pub buttons: u16,
    pub mx: f32,
    pub mz: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub weapon: u8,
}

pub struct RoomState {
    pub time: f32,
    pub tick: u32,
    pub active_pilots: usize,
    pub rng: SplitMix32,
    pub world: WorldState,

    // SoA Pilot state (MAX_SEATS = 100)
    pub occupied: [u8; MAX_SEATS],
    pub team: [u8; MAX_SEATS],
    pub role: [u8; MAX_SEATS],
    pub unit_id: [u16; MAX_SEATS],
    pub weapon: [u8; MAX_SEATS],
    pub form: [u8; MAX_SEATS],
    pub guard: [u8; MAX_SEATS],
    pub dashing: [u8; MAX_SEATS],
    pub target: [i8; MAX_SEATS],
    pub part_break_mask: [u8; MAX_SEATS],
    pub x: [f32; MAX_SEATS],
    pub y: [f32; MAX_SEATS],
    pub z: [f32; MAX_SEATS],
    pub vx: [f32; MAX_SEATS],
    pub vy: [f32; MAX_SEATS],
    pub vz: [f32; MAX_SEATS],
    pub yaw: [f32; MAX_SEATS],
    pub pitch: [f32; MAX_SEATS],
    pub hp: [f32; MAX_SEATS],
    pub max_hp: [f32; MAX_SEATS],
    pub shield_hp: [f32; MAX_SEATS],
    pub max_shield_hp: [f32; MAX_SEATS],
    pub boost: [f32; MAX_SEATS],
    pub ammo: [f32; MAX_SEATS],
    pub sp: [f32; MAX_SEATS],
    pub respawn: [f32; MAX_SEATS],
    pub invuln: [f32; MAX_SEATS],
    pub fire_cd: [f32; MAX_SEATS],
    pub down_value: [f32; MAX_SEATS],
    pub damage_wear: [f32; MAX_SEATS],
    pub hit_imp_x: [f32; MAX_SEATS],
    pub hit_imp_y: [f32; MAX_SEATS],
    pub hit_imp_z: [f32; MAX_SEATS],
    pub status_bits: [u32; MAX_SEATS],
    pub status_timer: [f32; MAX_SEATS],
    pub kills: [u16; MAX_SEATS],
    pub deaths: [u16; MAX_SEATS],
    pub assists: [u16; MAX_SEATS],
    pub damage_dealt: [u32; MAX_SEATS],
    pub simd_probe_acc: u64,

    // Zero-copy TypedArray export slab for JS/Renderer (100 * 52 * 4B = 20.8 KB)
    pub player_slab: [f32; MAX_SEATS * PLAYER_STRIDE],

    // 250ms SoA Lag-Comp Hitbox Ring (100 * 16 ticks, 7 fields * 4B = 44.8 KB)
    pub lag_head: usize,
    pub lag_x: Vec<f32>,
    pub lag_y: Vec<f32>,
    pub lag_z: Vec<f32>,
    pub lag_yaw: Vec<f32>,

    // Up to 256 active projectiles (SoA)
    pub proj_active: [u8; MAX_PROJ],
    pub proj_owner: [u8; MAX_PROJ],
    pub proj_weapon: [u8; MAX_PROJ],
    pub proj_ttl: [f32; MAX_PROJ],
    pub proj_x: [f32; MAX_PROJ],
    pub proj_y: [f32; MAX_PROJ],
    pub proj_z: [f32; MAX_PROJ],
    pub proj_vx: [f32; MAX_PROJ],
    pub proj_vy: [f32; MAX_PROJ],
    pub proj_vz: [f32; MAX_PROJ],
    pub proj_cursor: usize,

    // Up to 256 active 2-phase DRAGOON pods (PodDeploy -> Orbit/Aim -> PodFire -> Recall)
    pub pod_active: [u8; MAX_PODS],
    pub pod_owner: [u8; MAX_PODS],
    pub pod_phase: [u8; MAX_PODS], // 0: launch, 1: orbit+fire, 2: recall
    pub pod_target: [i8; MAX_PODS],
    pub pod_age: [f32; MAX_PODS],
    pub pod_fire_cd: [f32; MAX_PODS],
    pub pod_angle: [f32; MAX_PODS],
    pub pod_x: [f32; MAX_PODS],
    pub pod_y: [f32; MAX_PODS],
    pub pod_z: [f32; MAX_PODS],
    pub pod_cursor: usize,

    // Per-tick combat events
    pub events: Vec<SimEvent>,
    // Raw 16-byte 0xb3 input commands (for parity with network-binary.mjs)
    pub cmd_buf: [u8; MAX_SEATS * 16],
}

const ROLE_HP: [f32; 3] = [450.0, 550.0, 400.0];
const ROLE_SHIELD: [f32; 3] = [220.0, 320.0, 180.0];

impl RoomState {
    pub fn new(world: &WorldAsset, seed: u32, active_pilots: usize) -> Self {
        let count = active_pilots.min(MAX_SEATS);
        let mut s = Self {
            time: 0.0,
            tick: 0,
            active_pilots: count,
            rng: SplitMix32::new(seed),
            world: WorldState::new(world.max_chunk_id),

            occupied: [0; MAX_SEATS],
            team: [0; MAX_SEATS],
            role: [0; MAX_SEATS],
            unit_id: [0; MAX_SEATS],
            weapon: [2; MAX_SEATS],
            form: [0; MAX_SEATS],
            guard: [0; MAX_SEATS],
            dashing: [0; MAX_SEATS],
            target: [-1; MAX_SEATS],
            part_break_mask: [0; MAX_SEATS],
            x: [0.0; MAX_SEATS],
            y: [0.0; MAX_SEATS],
            z: [0.0; MAX_SEATS],
            vx: [0.0; MAX_SEATS],
            vy: [0.0; MAX_SEATS],
            vz: [0.0; MAX_SEATS],
            yaw: [0.0; MAX_SEATS],
            pitch: [0.0; MAX_SEATS],
            hp: [0.0; MAX_SEATS],
            max_hp: [450.0; MAX_SEATS],
            shield_hp: [0.0; MAX_SEATS],
            max_shield_hp: [220.0; MAX_SEATS],
            boost: [100.0; MAX_SEATS],
            ammo: [12.0; MAX_SEATS],
            sp: [0.0; MAX_SEATS],
            respawn: [0.0; MAX_SEATS],
            invuln: [0.0; MAX_SEATS],
            fire_cd: [0.0; MAX_SEATS],
            down_value: [0.0; MAX_SEATS],
            damage_wear: [0.0; MAX_SEATS],
            hit_imp_x: [0.0; MAX_SEATS],
            hit_imp_y: [0.0; MAX_SEATS],
            hit_imp_z: [0.0; MAX_SEATS],
            status_bits: [0; MAX_SEATS],
            status_timer: [0.0; MAX_SEATS],
            kills: [0; MAX_SEATS],
            deaths: [0; MAX_SEATS],
            assists: [0; MAX_SEATS],
            damage_dealt: [0; MAX_SEATS],
            simd_probe_acc: 0,

            player_slab: [0.0; MAX_SEATS * PLAYER_STRIDE],

            lag_head: 0,
            lag_x: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_y: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_z: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_yaw: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],

            proj_active: [0; MAX_PROJ],
            proj_owner: [0; MAX_PROJ],
            proj_weapon: [2; MAX_PROJ],
            proj_ttl: [0.0; MAX_PROJ],
            proj_x: [0.0; MAX_PROJ],
            proj_y: [0.0; MAX_PROJ],
            proj_z: [0.0; MAX_PROJ],
            proj_vx: [0.0; MAX_PROJ],
            proj_vy: [0.0; MAX_PROJ],
            proj_vz: [0.0; MAX_PROJ],
            proj_cursor: 0,

            pod_active: [0; MAX_PODS],
            pod_owner: [0; MAX_PODS],
            pod_phase: [0; MAX_PODS],
            pod_target: [-1; MAX_PODS],
            pod_age: [0.0; MAX_PODS],
            pod_fire_cd: [0.0; MAX_PODS],
            pod_angle: [0.0; MAX_PODS],
            pod_x: [0.0; MAX_PODS],
            pod_y: [0.0; MAX_PODS],
            pod_z: [0.0; MAX_PODS],
            pod_cursor: 0,

            events: Vec::with_capacity(MAX_EVENTS),
            cmd_buf: [0; MAX_SEATS * 16],
        };

        // Distribute 50 active pilots across HK harbour & skyline hotspots + 4 Wave 0 units.
        const GOLDEN: f32 = 2.399_963_2;
        for i in 0..count {
            let role = (i % 3) as usize;
            let unit = (i % 4) as u16;
            let ring = (i / 12) as f32;
            let radius = 32.0 + ring * 22.0;
            let angle = (i as f32) * GOLDEN;
            let (sa, ca) = det_sin_cos(angle);
            s.occupied[i] = 1;
            s.team[i] = i as u8;
            s.role[i] = role as u8;
            s.unit_id[i] = unit;
            s.weapon[i] = if unit > 0 { 1 } else { 5 };
            s.form[i] = (i & 1) as u8;
            s.x[i] = 185.0 + radius * sa;
            s.y[i] = 22.0 + ring * 7.0;
            s.z[i] = 24.0 + radius * ca;
            s.yaw[i] = wrap_angle_f32(-angle);
            s.pitch[i] = 0.0;
            s.max_hp[i] = ROLE_HP[role];
            s.hp[i] = ROLE_HP[role];
            s.max_shield_hp[i] = ROLE_SHIELD[role];
            s.shield_hp[i] = ROLE_SHIELD[role];
            s.boost[i] = 100.0;
            s.ammo[i] = 12.0;
            s.sp[i] = (i % 100) as f32;
            s.invuln[i] = 0.0;
            s.target[i] = ((i + 1) % count) as i8;
        }
        s.record_lag_ring();
        s.sync_player_slab();
        s
    }

    pub fn approx_bytes(&self) -> usize {
        core::mem::size_of::<RoomState>()
            + self.world.approx_bytes()
            + (self.lag_x.len() + self.lag_y.len() + self.lag_z.len() + self.lag_yaw.len()) * 4
            + self.events.capacity() * core::mem::size_of::<SimEvent>()
    }

    #[inline(always)]
    pub fn record_lag_ring(&mut self) {
        let base = self.lag_head * MAX_SEATS;
        for i in 0..self.active_pilots {
            self.lag_x[base + i] = self.x[i];
            self.lag_y[base + i] = self.y[i];
            self.lag_z[base + i] = self.z[i];
            self.lag_yaw[base + i] = self.yaw[i];
        }
        self.lag_head = (self.lag_head + 1) & (LAG_HISTORY_CAP - 1);
    }

    /// Generate deterministic 16-byte 0xb3 command packets for all 50 active pilots.
    pub fn generate_tick_inputs(&mut self, tick: u32) {
        let n = self.active_pilots;
        for i in 0..n {
            let r = self.rng.next_u32();
            let mx_i16 = (((r & 0xff) as i32) - 128) * 255;
            let mz_i16 = ((((r >> 8) & 0xff) as i32) - 128) * 255;
            let yaw_delta = ((((r >> 16) & 0xff) as f32) - 128.0) * 0.0005;
            let yaw = wrap_angle_f32(self.yaw[i] + yaw_delta);
            let pitch = f32_clamp(((((r >> 24) & 0x3f) as f32) - 32.0) * 0.015, -1.2, 1.2);
            let yaw_i16 = (yaw * (32767.0 / PI)) as i16;
            let pitch_i16 = (pitch * (32767.0 / (PI * 0.5))) as i16;
            let fire = ((tick + i as u32) % 6 == 0) as u16;
            let dash = ((tick + i as u32 * 7) % 45 == 0) as u16;
            let guard = ((tick + i as u32 * 13) % 90 < 12) as u16;
            let mode_shift = ((tick + i as u32 * 29) % 240 == 0) as u16;
            let ult = ((tick + i as u32 * 11) % 300 == 0) as u16;
            let buttons = fire | (dash << 1) | (guard << 2) | (mode_shift << 3) | (ult << 4);
            let weapon = match (i & 3, (tick / 60) & 3) {
                (0, 0) => 5u8, // SF sniper
                (0, 1) => 6u8, // SF DRAGOON
                (0, 2) => 2u8, // SF twin rifles
                (0, _) => 7u8, // SF railguns
                (1, 0) => 2u8, // Destiny cannon
                (1, 1) => 1u8, // Destiny Arondight
                (1, _) => 8u8, // Destiny Palma
                (2, 0) => 1u8, // IJ saber
                (2, _) => 2u8, // IJ rifle/edge
                (_, 0) => 6u8, // Legend DRAGOON
                (_, _) => 2u8, // Legend rifle
            };
            let o = i * 16;
            self.cmd_buf[o] = 0xb3;
            self.cmd_buf[o + 1] = weapon;
            let seq = (tick & 0xffff) as u16;
            self.cmd_buf[o + 2..o + 4].copy_from_slice(&seq.to_le_bytes());
            self.cmd_buf[o + 4..o + 6].copy_from_slice(&buttons.to_le_bytes());
            self.cmd_buf[o + 6..o + 8].copy_from_slice(&(mx_i16 as i16).to_le_bytes());
            self.cmd_buf[o + 8..o + 10].copy_from_slice(&(mz_i16 as i16).to_le_bytes());
            self.cmd_buf[o + 10..o + 12].copy_from_slice(&yaw_i16.to_le_bytes());
            self.cmd_buf[o + 12..o + 14].copy_from_slice(&pitch_i16.to_le_bytes());
            self.cmd_buf[o + 14..o + 16].copy_from_slice(&0u16.to_le_bytes());
        }
    }

    #[inline(always)]
    fn decode_cmd(&self, i: usize) -> DecodedInput {
        let o = i * 16;
        let b = &self.cmd_buf[o..o + 16];
        let weapon = b[1];
        let seq = u16::from_le_bytes([b[2], b[3]]);
        let buttons = u16::from_le_bytes([b[4], b[5]]);
        let mx_i16 = i16::from_le_bytes([b[6], b[7]]);
        let mz_i16 = i16::from_le_bytes([b[8], b[9]]);
        let yaw_i16 = i16::from_le_bytes([b[10], b[11]]);
        let pitch_i16 = i16::from_le_bytes([b[12], b[13]]);
        DecodedInput {
            seq,
            buttons,
            mx: (mx_i16 as f32) * (1.0 / 32767.0),
            mz: (mz_i16 as f32) * (1.0 / 32767.0),
            yaw: (yaw_i16 as f32) * (PI / 32767.0),
            pitch: (pitch_i16 as f32) * ((PI * 0.5) / 32767.0),
            weapon,
        }
    }

    #[inline(always)]
    fn push_event(&mut self, ev: SimEvent) {
        if self.events.len() < MAX_EVENTS {
            self.events.push(ev);
        }
    }

    #[inline(always)]
    fn spawn_projectile(&mut self, owner: usize, weapon: u8, dx: f32, dy: f32, dz: f32, speed: f32) {
        let idx = self.proj_cursor;
        self.proj_cursor = (self.proj_cursor + 1) & (MAX_PROJ - 1);
        self.proj_active[idx] = 1;
        self.proj_owner[idx] = owner as u8;
        self.proj_weapon[idx] = weapon;
        self.proj_ttl[idx] = 2.4;
        self.proj_x[idx] = self.x[owner] + dx * 1.6;
        self.proj_y[idx] = self.y[owner] + 1.7 + dy * 1.6;
        self.proj_z[idx] = self.z[owner] + dz * 1.6;
        self.proj_vx[idx] = dx * speed;
        self.proj_vy[idx] = dy * speed;
        self.proj_vz[idx] = dz * speed;
    }

    #[inline(always)]
    fn spawn_pod_pair(&mut self, owner: usize, target: i8) {
        let base_ang = self.yaw[owner];
        for p in 0..2 {
            let idx = self.pod_cursor;
            self.pod_cursor = (self.pod_cursor + 1) & (MAX_PODS - 1);
            let ang = base_ang + (p as f32) * PI;
            let (sa, ca) = det_sin_cos(ang);
            self.pod_active[idx] = 1;
            self.pod_owner[idx] = owner as u8;
            self.pod_phase[idx] = 0; // launch
            self.pod_target[idx] = target;
            self.pod_age[idx] = 0.0;
            self.pod_fire_cd[idx] = 0.25 + (p as f32) * 0.15;
            self.pod_angle[idx] = ang;
            self.pod_x[idx] = self.x[owner] + sa * 2.5;
            self.pod_y[idx] = self.y[owner] + 2.4;
            self.pod_z[idx] = self.z[owner] + ca * 2.5;
        }
    }

    fn apply_pilot_hit(&mut self, attacker: usize, victim: usize, dmg: f32, ix: f32, iy: f32, iz: f32, crit: bool) {
        if self.occupied[victim] == 0 || self.hp[victim] <= 0.0 || self.invuln[victim] > 0.0 {
            return;
        }
        let mut remaining = dmg;
        let blocked = self.guard[victim] > 0 && self.shield_hp[victim] > 0.0;
        if blocked {
            let absorbed = f32_min(self.shield_hp[victim], remaining * 0.72);
            self.shield_hp[victim] -= absorbed;
            remaining -= absorbed;
            self.status_bits[victim] |= STATUS_GUARD_IMPACT;
            if self.shield_hp[victim] <= 0.0 {
                self.status_bits[victim] |= STATUS_SHIELD_BROKEN;
                self.part_break_mask[victim] |= 1; // shield broken
                self.status_timer[victim] = 0.55;
            }
        }
        self.hp[victim] = f32_max(0.0, self.hp[victim] - remaining);
        self.damage_dealt[attacker] = self.damage_dealt[attacker].saturating_add(remaining as u32);
        self.sp[attacker] = f32_min(100.0, self.sp[attacker] + remaining * 0.12);
        let hp_frac = self.hp[victim] / self.max_hp[victim];
        self.damage_wear[victim] = f32_clamp(1.0 - hp_frac, 0.0, 1.0);
        self.hit_imp_x[victim] = ix;
        self.hit_imp_y[victim] = iy;
        self.hit_imp_z[victim] = iz;
        if hp_frac < 0.35 {
            self.status_bits[victim] |= STATUS_ARMOR_DEPLETED;
        }
        self.down_value[victim] += if crit { 42.0 } else { 22.0 };
        if self.down_value[victim] >= 100.0 {
            self.down_value[victim] = 0.0;
            self.status_bits[victim] |= STATUS_KNOCKDOWN;
            self.status_timer[victim] = 1.1;
        } else {
            self.status_bits[victim] |= STATUS_STAGGER;
            self.status_timer[victim] = 0.12;
        }

        self.push_event(SimEvent {
            kind: EV_HIT,
            id: attacker as u8,
            target: victim as i8,
            weapon: self.weapon[attacker],
            flags: (blocked as u8) | ((crit as u8) << 1),
            x: self.x[victim],
            y: self.y[victim] + 1.6,
            z: self.z[victim],
            amount: remaining as i16,
            combo: 0,
        });

        if self.hp[victim] <= 0.0 {
            self.deaths[victim] = self.deaths[victim].saturating_add(1);
            self.kills[attacker] = self.kills[attacker].saturating_add(1);
            self.respawn[victim] = 3.5;
            self.push_event(SimEvent {
                kind: EV_KILL,
                id: attacker as u8,
                target: victim as i8,
                weapon: self.weapon[attacker],
                flags: 0,
                x: self.x[victim],
                y: self.y[victim] + 1.6,
                z: self.z[victim],
                amount: 0,
                combo: 0,
            });
        }
    }

    pub fn step_tick(&mut self, world: &WorldAsset, tick: u32) {
        self.tick = tick;
        self.time = (tick + 1) as f32 * DT;
        self.events.clear();
        self.generate_tick_inputs(tick);

        let n = self.active_pilots;

        // 1. Pilot kinematics, collision against 53,441 HK buildings, abilities, and firing.
        for i in 0..n {
            if self.occupied[i] == 0 {
                continue;
            }
            if self.hp[i] <= 0.0 {
                self.respawn[i] = f32_max(0.0, self.respawn[i] - DT);
                if self.respawn[i] <= 0.0 {
                    self.hp[i] = self.max_hp[i];
                    self.shield_hp[i] = self.max_shield_hp[i];
                    self.damage_wear[i] = 0.0;
                    self.part_break_mask[i] = 0;
                    self.status_bits[i] = STATUS_WAKEUP_INVULN;
                    self.invuln[i] = 2.0;
                    let ang = (i as f32) * 2.399_963_2 + (self.deaths[i] as f32) * 1.13;
                    let (sa, ca) = det_sin_cos(ang);
                    self.x[i] = 185.0 + 48.0 * sa;
                    self.y[i] = 28.0;
                    self.z[i] = 24.0 + 48.0 * ca;
                    self.push_event(SimEvent {
                        kind: EV_SPAWN,
                        id: i as u8,
                        target: -1,
                        weapon: 0,
                        flags: 0,
                        x: self.x[i],
                        y: self.y[i],
                        z: self.z[i],
                        amount: 0,
                        combo: 0,
                    });
                }
                continue;
            }

            let cmd = self.decode_cmd(i);
            self.weapon[i] = cmd.weapon;
            self.yaw[i] = cmd.yaw;
            self.pitch[i] = cmd.pitch;
            self.invuln[i] = f32_max(0.0, self.invuln[i] - DT);
            self.fire_cd[i] = f32_max(0.0, self.fire_cd[i] - DT);
            if self.status_timer[i] > 0.0 {
                self.status_timer[i] = f32_max(0.0, self.status_timer[i] - DT);
                if self.status_timer[i] <= 0.0 {
                    self.status_bits[i] &= !(STATUS_STAGGER | STATUS_KNOCKDOWN | STATUS_GUARD_IMPACT);
                }
            }
            self.down_value[i] = f32_max(0.0, self.down_value[i] - 10.0 * DT);
            self.sp[i] = f32_min(100.0, self.sp[i] + 1.5 * DT);
            self.guard[i] = if (cmd.buttons & 4) != 0 { 1 } else { 0 };
            if (cmd.buttons & 8) != 0 {
                self.form[i] ^= 1;
            }

            let dash_cmd = (cmd.buttons & 2) != 0 && self.boost[i] >= 18.0;
            self.dashing[i] = dash_cmd as u8;
            if dash_cmd {
                self.boost[i] = f32_max(0.0, self.boost[i] - 18.0);
                self.status_bits[i] |= STATUS_OVERDRIVE;
            } else {
                self.boost[i] = f32_min(100.0, self.boost[i] + 24.0 * DT);
            }

            let (sy, cy) = det_sin_cos(self.yaw[i]);
            let (sp, cp) = det_sin_cos(self.pitch[i]);
            let move_speed = if dash_cmd { 46.0 } else if self.form[i] == 1 { 26.0 } else { 21.0 };
            // Gently orbit combat ring around HK Victoria Harbour so all 50 pilots stay engaged.
            let to_cx = 185.0 - self.x[i];
            let to_cz = 24.0 - self.z[i];
            let pull_x = f32_clamp(to_cx * 0.08, -1.0, 1.0);
            let pull_z = f32_clamp(to_cz * 0.08, -1.0, 1.0);
            let tvx = ((cmd.mx * cy + cmd.mz * sy) + pull_x * 0.35) * move_speed;
            let tvz = ((cmd.mx * sy - cmd.mz * cy) + pull_z * 0.35) * move_speed;
            let tvy = sp * 10.0 + (26.0 - self.y[i]) * 0.4;

            self.vx[i] += (tvx - self.vx[i]) * 0.16;
            self.vy[i] += (tvy - self.vy[i]) * 0.16;
            self.vz[i] += (tvz - self.vz[i]) * 0.16;

            let nx = f32_clamp(self.x[i] + self.vx[i] * DT, -300.0, 520.0);
            let nz = f32_clamp(self.z[i] + self.vz[i] * DT, -260.0, 260.0);
            let floor_y = world.floor_at(&self.world, nx, nz, 0.92, self.y[i]);
            if self.y[i] + 0.3 >= floor_y {
                self.x[i] = nx;
                self.z[i] = nz;
            } else {
                self.vx[i] = -self.vx[i] * 0.25;
                self.vz[i] = -self.vz[i] * 0.25;
            }
            self.y[i] = f32_clamp(self.y[i] + self.vy[i] * DT, f32_max(floor_y, 2.0), 125.0);

            // Firing logic: hitscan sniper / projectiles / 2-phase DRAGOON pods / melee.
            if (cmd.buttons & 1) != 0 && self.fire_cd[i] <= 0.0 {
                let fx = sy * cp;
                let fy = sp;
                let fz = -cy * cp;
                let tgt_idx = ((i + 1 + (tick as usize % (n - 1))) % n) as usize;
                self.target[i] = tgt_idx as i8;

                // Rewind target position from 250ms LagCompRing (3 ticks back).
                let rewind_slot = (self.lag_head + LAG_HISTORY_CAP - 3) & (LAG_HISTORY_CAP - 1);
                let tx = self.lag_x[rewind_slot * MAX_SEATS + tgt_idx];
                let ty = self.lag_y[rewind_slot * MAX_SEATS + tgt_idx] + 1.6;
                let tz = self.lag_z[rewind_slot * MAX_SEATS + tgt_idx];
                let dx = tx - self.x[i];
                let dy = ty - (self.y[i] + 1.6);
                let dz = tz - self.z[i];
                let d2 = dx * dx + dy * dy + dz * dz;
                let inv_d = if d2 > 1e-4 { 1.0 / det_sqrt(d2) } else { 0.0 };
                let rdx = dx * inv_d;
                let rdy = dy * inv_d;
                let rdz = dz * inv_d;

                self.fire_cd[i] = if cmd.weapon == 5 { 0.55 } else { 0.22 };
                self.ammo[i] = if self.ammo[i] <= 1.0 { 12.0 } else { self.ammo[i] - 1.0 };

                if cmd.weapon == 6 {
                    self.spawn_pod_pair(i, tgt_idx as i8);
                } else if cmd.weapon == 5 || (cmd.buttons & 16) != 0 {
                    // Hitscan raycast occluded against all 53,441 HK buildings via 2D DDA CSR grid.
                    let hit_dist = f32_min(180.0, det_sqrt(d2));
                    if let Some((cid, _t, hx, hy, hz)) = world.raycast_segment(
                        &self.world,
                        self.x[i],
                        self.y[i] + 1.6,
                        self.z[i],
                        rdx,
                        rdy,
                        rdz,
                        hit_dist,
                    ) {
                        let (_, broke) = self.world.apply_damage(world, cid, 45);
                        if broke {
                            self.push_event(SimEvent {
                                kind: EV_FRACTURE,
                                id: i as u8,
                                target: -1,
                                weapon: cmd.weapon,
                                flags: 0,
                                x: hx,
                                y: hy,
                                z: hz,
                                amount: cid as i16,
                                combo: 0,
                            });
                        }
                    } else {
                        self.apply_pilot_hit(i, tgt_idx, if cmd.weapon == 5 { 54.0 } else { 32.0 }, rdx, rdy, rdz, cmd.weapon == 5);
                    }
                    self.push_event(SimEvent {
                        kind: EV_SHOT,
                        id: i as u8,
                        target: tgt_idx as i8,
                        weapon: cmd.weapon,
                        flags: (1 << 2),
                        x: self.x[i],
                        y: self.y[i] + 1.6,
                        z: self.z[i],
                        amount: 0,
                        combo: 0,
                    });
                } else {
                    self.spawn_projectile(i, cmd.weapon, if d2 > 1e-4 { rdx } else { fx }, if d2 > 1e-4 { rdy } else { fy }, if d2 > 1e-4 { rdz } else { fz }, 195.0);
                    self.push_event(SimEvent {
                        kind: EV_SHOT,
                        id: i as u8,
                        target: tgt_idx as i8,
                        weapon: cmd.weapon,
                        flags: 0,
                        x: self.x[i],
                        y: self.y[i] + 1.6,
                        z: self.z[i],
                        amount: 0,
                        combo: 0,
                    });
                }
            }
        }

        // Run one 4-wide SIMD v128 broadphase sweep per tick over a rotating 64-slab window
        // of the 53,441 HK buildings so wasm32 SIMD128 execution stays hot & verified.
        let win_start = ((tick as usize) * 64) % (world.slab_count.saturating_sub(64).max(1));
        let (pidx, _pt) = world.simd_batch_probe(185.0, 26.0, 24.0, 0.7071, -0.05, 0.7071, 220.0, win_start, win_start + 64);
        self.simd_probe_acc = self.simd_probe_acc.wrapping_add((pidx + 2) as u64);

        // 2. Step up to 256 active projectiles against HK buildings + pilots.
        for k in 0..MAX_PROJ {
            if self.proj_active[k] == 0 {
                continue;
            }
            self.proj_ttl[k] -= DT;
            if self.proj_ttl[k] <= 0.0 {
                self.proj_active[k] = 0;
                continue;
            }
            let ox = self.proj_x[k];
            let oy = self.proj_y[k];
            let oz = self.proj_z[k];
            let dx = self.proj_vx[k] * DT;
            let dy = self.proj_vy[k] * DT;
            let dz = self.proj_vz[k] * DT;

            if let Some((cid, _t, hx, hy, hz)) = world.raycast_segment(&self.world, ox, oy, oz, dx, dy, dz, 1.0) {
                let owner = self.proj_owner[k] as usize;
                let (_, broke) = self.world.apply_damage(world, cid, 24);
                if broke {
                    self.push_event(SimEvent {
                        kind: EV_FRACTURE,
                        id: owner as u8,
                        target: -1,
                        weapon: self.proj_weapon[k],
                        flags: 0,
                        x: hx,
                        y: hy,
                        z: hz,
                        amount: cid as i16,
                        combo: 0,
                    });
                }
                self.proj_active[k] = 0;
                continue;
            }

            let nx = ox + dx;
            let ny = oy + dy;
            let nz = oz + dz;
            self.proj_x[k] = nx;
            self.proj_y[k] = ny;
            self.proj_z[k] = nz;

            // Check pilot collision sphere (r = 1.55)
            let owner = self.proj_owner[k] as usize;
            let mut hit_pilot = None;
            for p in 0..n {
                if p == owner || self.hp[p] <= 0.0 {
                    continue;
                }
                let ex = nx - self.x[p];
                let ey = ny - (self.y[p] + 1.6);
                let ez = nz - self.z[p];
                if ex * ex + ey * ey + ez * ez <= 1.55 * 1.55 {
                    hit_pilot = Some(p);
                    break;
                }
            }
            if let Some(p) = hit_pilot {
                self.apply_pilot_hit(owner, p, 22.0, dx * 0.3, dy * 0.3, dz * 0.3, false);
                self.proj_active[k] = 0;
            }
        }

        // 3. Step up to 256 active 2-phase DRAGOON pods (PodDeploy -> Orbit/Fire -> Recall).
        for k in 0..MAX_PODS {
            if self.pod_active[k] == 0 {
                continue;
            }
            let owner = self.pod_owner[k] as usize;
            if self.hp[owner] <= 0.0 {
                self.pod_active[k] = 0;
                continue;
            }
            self.pod_age[k] += DT;
            let age = self.pod_age[k];
            if age > 5.5 {
                self.pod_active[k] = 0;
                continue;
            } else if age > 4.9 {
                self.pod_phase[k] = 2;
            } else if age > 0.45 {
                self.pod_phase[k] = 1;
            }

            let tgt = self.pod_target[k] as usize;
            let (ax, ay, az) = if tgt < n && self.hp[tgt] > 0.0 {
                (self.x[tgt], self.y[tgt] + 1.6, self.z[tgt])
            } else {
                (self.x[owner], self.y[owner] + 2.4, self.z[owner])
            };
            self.pod_angle[k] = wrap_angle_f32(self.pod_angle[k] + 2.2 * DT);
            let (sa, ca) = det_sin_cos(self.pod_angle[k]);
            let r = if self.pod_phase[k] == 0 { 3.2 } else { 4.4 };
            let tx = ax + sa * r;
            let ty = ay + 1.8;
            let tz = az + ca * r;
            self.pod_x[k] += (tx - self.pod_x[k]) * 0.14;
            self.pod_y[k] += (ty - self.pod_y[k]) * 0.14;
            self.pod_z[k] += (tz - self.pod_z[k]) * 0.14;

            if self.pod_phase[k] == 1 {
                self.pod_fire_cd[k] -= DT;
                if self.pod_fire_cd[k] <= 0.0 {
                    self.pod_fire_cd[k] = 0.85;
                    let dx = ax - self.pod_x[k];
                    let dy = ay - self.pod_y[k];
                    let dz = az - self.pod_z[k];
                    if let Some((cid, _, _, _, _)) = world.raycast_segment(
                        &self.world,
                        self.pod_x[k],
                        self.pod_y[k],
                        self.pod_z[k],
                        dx,
                        dy,
                        dz,
                        1.0,
                    ) {
                        self.world.apply_damage(world, cid, 12);
                    } else if tgt < n && self.hp[tgt] > 0.0 {
                        self.apply_pilot_hit(owner, tgt, 9.0, dx * 0.1, dy * 0.1, dz * 0.1, false);
                    }
                    // Free-aim parity: always emit pod shot event even if target == -1.
                    self.push_event(SimEvent {
                        kind: EV_SHOT,
                        id: owner as u8,
                        target: self.pod_target[k],
                        weapon: 6,
                        flags: 0,
                        x: self.pod_x[k],
                        y: self.pod_y[k],
                        z: self.pod_z[k],
                        amount: 9,
                        combo: 0,
                    });
                }
            }
        }

        // 4. Record 250ms LagCompRing & populate zero-copy PLAYER_STRIDE = 52 export slab.
        self.record_lag_ring();
        self.sync_player_slab();
    }

    #[inline(always)]
    pub fn sync_player_slab(&mut self) {
        for i in 0..self.active_pilots {
            let o = i * PLAYER_STRIDE;
            let s = &mut self.player_slab[o..o + PLAYER_STRIDE];
            s[0] = self.x[i];
            s[1] = self.y[i];
            s[2] = self.z[i];
            s[3] = self.vx[i];
            s[4] = self.vy[i];
            s[5] = self.vz[i];
            s[6] = self.yaw[i];
            s[7] = self.pitch[i];
            s[8] = self.hp[i];
            s[9] = self.max_hp[i];
            s[10] = self.boost[i];
            s[11] = self.ammo[i];
            s[12] = self.sp[i];
            s[13] = self.shield_hp[i];
            s[14] = self.max_shield_hp[i];
            s[15] = self.respawn[i];
            s[16] = self.invuln[i];
            s[17] = self.down_value[i];
            // Packed integer & flag lanes
            s[18] = f32::from_bits(self.unit_id[i] as u32);
            s[19] = f32::from_bits((self.role[i] as u32) | ((self.team[i] as u32) << 8) | ((self.weapon[i] as u32) << 16) | ((self.form[i] as u32) << 24));
            s[20] = f32::from_bits((self.guard[i] as u32) | ((self.dashing[i] as u32) << 8) | ((self.occupied[i] as u32) << 16));
            s[21] = f32::from_bits((self.kills[i] as u32) | ((self.deaths[i] as u32) << 16));
            s[22] = f32::from_bits(self.damage_dealt[i]);
            s[23] = f32::from_bits((self.target[i] as i32) as u32);
            // D8 4-channel reactive state lanes (slots 46..51)
            s[46] = f32::from_bits(self.status_bits[i]);
            s[47] = self.damage_wear[i];
            s[48] = self.hit_imp_x[i];
            s[49] = self.hit_imp_y[i];
            s[50] = self.hit_imp_z[i];
            s[51] = f32::from_bits(self.part_break_mask[i] as u32);
        }
    }

    pub fn state_hash64(&self, sgf4_total_bytes: usize, sgf4_checksum: u32) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325u64;
        h = fnv1a_mix_u32(h, self.tick);
        h = fnv1a_mix_f32(h, self.time);
        h = fnv1a_mix_u64(h, self.simd_probe_acc);
        for i in 0..self.active_pilots {
            h = fnv1a_mix_f32(h, self.x[i]);
            h = fnv1a_mix_f32(h, self.y[i]);
            h = fnv1a_mix_f32(h, self.z[i]);
            h = fnv1a_mix_f32(h, self.vx[i]);
            h = fnv1a_mix_f32(h, self.vy[i]);
            h = fnv1a_mix_f32(h, self.vz[i]);
            h = fnv1a_mix_f32(h, self.yaw[i]);
            h = fnv1a_mix_f32(h, self.pitch[i]);
            h = fnv1a_mix_f32(h, self.hp[i]);
            h = fnv1a_mix_f32(h, self.shield_hp[i]);
            h = fnv1a_mix_f32(h, self.boost[i]);
            h = fnv1a_mix_f32(h, self.damage_wear[i]);
            h = fnv1a_mix_u32(h, self.status_bits[i]);
            h = fnv1a_mix_u32(h, (self.unit_id[i] as u32) | ((self.part_break_mask[i] as u32) << 16));
            h = fnv1a_mix_u32(h, (self.kills[i] as u32) | ((self.deaths[i] as u32) << 16));
        }
        for k in 0..MAX_PROJ {
            if self.proj_active[k] != 0 {
                h = fnv1a_mix_u32(h, k as u32);
                h = fnv1a_mix_f32(h, self.proj_x[k]);
                h = fnv1a_mix_f32(h, self.proj_y[k]);
                h = fnv1a_mix_f32(h, self.proj_z[k]);
            }
        }
        for k in 0..MAX_PODS {
            if self.pod_active[k] != 0 {
                h = fnv1a_mix_u32(h, k as u32);
                h = fnv1a_mix_u32(h, self.pod_phase[k] as u32);
                h = fnv1a_mix_f32(h, self.pod_x[k]);
                h = fnv1a_mix_f32(h, self.pod_y[k]);
                h = fnv1a_mix_f32(h, self.pod_z[k]);
            }
        }
        h = fnv1a_mix_u32(h, self.world.dmg_len as u32);
        for d in 0..self.world.dmg_len {
            h = fnv1a_mix_u32(h, self.world.dmg_ids[d]);
            h = fnv1a_mix_u32(h, self.world.dmg_vals[d] as u32);
        }
        h = fnv1a_mix_u32(h, sgf4_total_bytes as u32);
        h = fnv1a_mix_u32(h, sgf4_checksum);
        h
    }
}

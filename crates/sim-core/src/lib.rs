#![cfg_attr(target_arch = "wasm32", no_std)]

extern crate alloc;

pub mod aoi;
pub mod harbour;
pub mod kernel;
pub mod pro_bot;
pub mod rollback;
pub mod sgf4;
pub mod unit_table;

use alloc::boxed::Box;
use alloc::vec;
use alloc::vec::Vec;
use core::cell::UnsafeCell;
use harbour::{
    HarbourWavePool, MECH_WAVE_MAX_ALTITUDE, WAVE_FLAG_BLAST, WAVE_FLAG_MECH, WAVE_FLAG_TOWER,
};
use rollback::RollbackRing;
use sgf4::Sgf4Encoder;
use unit_table::{DefenseType, UnitTable, WeaponBehavior};
use world_core::math::{
    PI, SplitMix32, det_sin_cos, det_sqrt, f32_clamp, f32_max, f32_min, fnv1a_mix_f32,
    fnv1a_mix_u32, fnv1a_mix_u64, wrap_angle_f32,
};
use world_core::towers::{
    MAX_ACTIVE_TOWERS, Q16_ONE, TowerStructureState, is_harbour_water_f32, q16_from_f32,
    q16_to_f32,
};
use world_core::{WorldAsset, WorldState};

pub const MAX_SEATS: usize = 100;
pub const MAX_PROJ: usize = 256;
pub const MAX_PODS: usize = 256;
pub const MAX_EVENTS: usize = 256;
pub const LAG_HISTORY_CAP: usize = 16;
pub const PLAYER_STRIDE: usize = 52;
pub const DT: f32 = 1.0 / 60.0;

// Shared authoritative combat constants matching JS / Cartridge v4 contracts.
pub const SHIELD_HP_BY_ROLE: [f32; 3] = [180.0, 260.0, 150.0];
pub const SHIELD_REGEN_DELAY: f32 = 5.0;
pub const SHIELD_REGEN_RATE: f32 = 0.12;
pub const SHIELD_BREAK_COOLDOWN: f32 = 20.0;
pub const SHIELD_BREAK_REBOOT_FRAC: f32 = 0.25;
pub const SHIELD_BREAK_STAGGER: f32 = 0.8;
pub const JUST_GUARD_WINDOW: f32 = 0.22;
pub const PARRY_JUST_GUARD_WINDOW: f32 = 0.30;
pub const DOWN_VALUE_THRESHOLD: f32 = 100.0;
pub const DOWN_VALUE_DECAY_DELAY: f32 = 2.5;
pub const DOWN_VALUE_DECAY_RATE: f32 = 40.0;
pub const KNOCKDOWN_DURATION: f32 = 1.4;
pub const MELEE_CLASH_WINDOW: f32 = 0.18;
pub const MELEE_CLASH_REACH: f32 = 14.0;
pub const MELEE_CLASH_HITSTOP: f32 = 0.09;
pub const MELEE_CLASH_KNOCKBACK: f32 = 6.5;
pub const QUICK_SCOPE_GRACE_SEC: f32 = 0.12;
pub const DRAGOON_POD_HP: f32 = 28.0;
pub const DRAGOON_SWARM_LAUNCH_SEC: f32 = 0.50;
pub const DRAGOON_SWARM_DURATION: f32 = 5.5;
pub const DRAGOON_SWARM_RECALL_SEC: f32 = 0.55;
pub const DRAGOON_SWARM_POKE_INTERVAL: f32 = 0.9;
pub const DRAGOON_SWARM_POKE_DAMAGE: f32 = 9.0;
pub const DRAGOON_SWARM_MAX_CYCLE_DAMAGE: f32 = 180.0;
pub const DRAGOON_SWARM_RADIUS: f32 = 4.4;
pub const PILOT_HIT_RADIUS: f32 = 1.55;
pub const ROLE_HP: [f32; 3] = [450.0, 550.0, 400.0];

// 5-part bone-attached OBB hitboxes & 12s (720 ticks @ 60Hz) part-break lockout.
pub const PART_COUNT: usize = 5;
pub const PART_HEAD: usize = 0;
pub const PART_TORSO: usize = 1;
pub const PART_LEFT_SHIELD_ARM: usize = 2;
pub const PART_RIGHT_WEAPON_ARM: usize = 3;
pub const PART_BACKPACK_WING: usize = 4;
pub const PART_BREAK_LOCKOUT_TICKS: u16 = 720;
pub const PART_MAX_HP: [u8; PART_COUNT] = [60, 180, 90, 85, 90];
pub const PART_DMG_MULT: [f32; PART_COUNT] = [1.35, 1.0, 0.85, 1.0, 1.0];

// D8 StatusEffectRegistry built-in bit positions (bits 0..9; 10..31 open).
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
pub const EV_CLASH: u8 = 14;
pub const EV_KNOCKDOWN: u8 = 15;
pub const EV_POD_FIRE: u8 = 16;

#[derive(Clone, Copy, Debug)]
pub struct SimEvent {
    pub kind: u8,
    pub id: u8,
    pub target: i8,
    pub weapon: u8,
    pub flags: u8,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub amount: f32,
    pub combo: u8,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct PilotInput {
    pub mx: f32,
    pub mz: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub buttons: u16, // bit0:fire, bit1:dash, bit2:guard, bit3:form, bit4:ult, bit5:scope
    pub weapon_slot: u8,
    pub alt_mask: u8, // bit0:jump(+Y), bit1:dive(-Y), bit2:skill, bit3:twin_salvo
    pub subtick_frac: u8, // 0..=255 intra-tick offset (now - lastTickStart) / 16.6667ms
}

// Canonical JS command bit positions (`arena/network-binary.mjs` / `arena/network-wire.mjs`).
pub const JS_CMD_FIRE: u32 = 1 << 0;
pub const JS_CMD_LOCK_SCOPE: u32 = 1 << 1;
pub const JS_CMD_JUMP: u32 = 1 << 2;
pub const JS_CMD_BOOST: u32 = 1 << 3;
pub const JS_CMD_DIVE: u32 = 1 << 4;
pub const JS_CMD_GUARD_MASK: u32 = 3 << 6;
pub const JS_CMD_CAST_ULT: u32 = 1 << 11;
pub const JS_CMD_CAST_SKILL: u32 = 1 << 12;
pub const JS_CMD_MOBILITY_FORM: u32 = 1 << 13;
pub const JS_CMD_TWIN_SALVO: u32 = 1 << 16;

// Canonical Rust `PilotInput.buttons` bit positions.
pub const BTN_FIRE: u16 = 1 << 0;
pub const BTN_DASH: u16 = 1 << 1;
pub const BTN_GUARD: u16 = 1 << 2;
pub const BTN_FORM_TOGGLE: u16 = 1 << 3;
pub const BTN_ULT: u16 = 1 << 4;
pub const BTN_SCOPE: u16 = 1 << 5;

/// Translate canonical JS wire command bits (`0xb3`/`0xb4`/`0xb5(0x80)`/JSON 7-tuple)
/// and arsenal weapon ID (`1..=10`) into Rust `(buttons_no_form_edge, weapon_slot, alt_mask, desired_form)`.
/// Note: JS `JS_CMD_MOBILITY_FORM` (`bit 13`) is a persistent state bit (`0` or `1`), whereas
/// Rust `BTN_FORM_TOGGLE` (`bit 3`) is a 1-tick toggle pulse; stateful hosts compare `desired_form`
/// against `room.form[seat]` per tick so mode-shifts never oscillate when idle.
#[inline]
pub fn translate_js_command_bits(
    js_bits: u32,
    raw_weapon: u8,
    current_form: u8,
    udef: &unit_table::UnitDef,
) -> (u16, u8, u8, u8) {
    let mut buttons = 0u16;
    if (js_bits & JS_CMD_FIRE) != 0 {
        buttons |= BTN_FIRE;
    }
    if (js_bits & JS_CMD_BOOST) != 0 {
        buttons |= BTN_DASH;
    }
    if (js_bits & JS_CMD_GUARD_MASK) != 0 {
        buttons |= BTN_GUARD;
    }
    if (js_bits & JS_CMD_CAST_ULT) != 0 {
        buttons |= BTN_ULT;
    }
    if (js_bits & JS_CMD_LOCK_SCOPE) != 0 {
        buttons |= BTN_SCOPE;
    }
    let mut alt_mask = 0u8;
    if (js_bits & JS_CMD_JUMP) != 0 {
        alt_mask |= 1 << 0;
    }
    if (js_bits & JS_CMD_DIVE) != 0 {
        alt_mask |= 1 << 1;
    }
    if (js_bits & JS_CMD_CAST_SKILL) != 0 {
        alt_mask |= 1 << 2;
    }
    if (js_bits & JS_CMD_TWIN_SALVO) != 0 {
        alt_mask |= 1 << 3;
    }
    let desired_form = u8::from((js_bits & JS_CMD_MOBILITY_FORM) != 0);
    let effective_form = if udef.form_count > 1 { desired_form } else { current_form & 1 };
    let weapon_slot = udef.resolve_slot_for_arsenal(effective_form, raw_weapon);
    (buttons, weapon_slot, alt_mask, desired_form)
}

pub struct RoomState {
    pub time: f32,
    pub tick: u32,
    pub rng: SplitMix32,
    pub world: WorldState,
    pub waves: HarbourWavePool,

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
    pub part_hp: [[u8; PART_COUNT]; MAX_SEATS],
    pub part_repair_ticks: [[u16; PART_COUNT]; MAX_SEATS],
    pub combo: [u8; MAX_SEATS],
    pub scoping: [u8; MAX_SEATS],
    pub pending_unit: [u16; MAX_SEATS],
    pub has_pending_unit: [u8; MAX_SEATS],

    pub x: [f32; MAX_SEATS],
    pub y: [f32; MAX_SEATS],
    pub z: [f32; MAX_SEATS],
    pub vx: [f32; MAX_SEATS],
    pub vy: [f32; MAX_SEATS],
    pub vz: [f32; MAX_SEATS],
    pub yaw: [f32; MAX_SEATS],
    pub pitch: [f32; MAX_SEATS],
    pub prev_x: [f32; MAX_SEATS],
    pub prev_y: [f32; MAX_SEATS],
    pub prev_z: [f32; MAX_SEATS],
    pub prev_yaw: [f32; MAX_SEATS],
    pub prev_pitch: [f32; MAX_SEATS],
    pub hp: [f32; MAX_SEATS],
    pub max_hp: [f32; MAX_SEATS],
    pub shield_hp: [f32; MAX_SEATS],
    pub max_shield_hp: [f32; MAX_SEATS],
    pub shield_cd_until: [f32; MAX_SEATS],
    pub last_shield_hit_at: [f32; MAX_SEATS],
    pub guard_raised_at: [f32; MAX_SEATS],
    pub last_scoped_at: [f32; MAX_SEATS],
    pub boost: [f32; MAX_SEATS],
    pub ammo: [f32; MAX_SEATS],
    pub sp: [f32; MAX_SEATS],
    pub respawn: [f32; MAX_SEATS],
    pub invuln: [f32; MAX_SEATS],
    pub fire_cd: [f32; MAX_SEATS],
    pub melee_active_until: [f32; MAX_SEATS],
    pub hit_stop_until: [f32; MAX_SEATS],
    pub stagger_until: [f32; MAX_SEATS],
    pub knockdown_until: [f32; MAX_SEATS],
    pub down_value: [f32; MAX_SEATS],
    pub last_down_hit_at: [f32; MAX_SEATS],
    pub damage_wear: [f32; MAX_SEATS],
    pub hit_imp_x: [f32; MAX_SEATS],
    pub hit_imp_y: [f32; MAX_SEATS],
    pub hit_imp_z: [f32; MAX_SEATS],
    pub status_bits: [u32; MAX_SEATS],
    pub kills: [u16; MAX_SEATS],
    pub deaths: [u16; MAX_SEATS],
    pub assists: [u16; MAX_SEATS],
    pub damage_dealt: [u32; MAX_SEATS],
    pub simd_probe_acc: u64,

    pub inputs: [PilotInput; MAX_SEATS],
    pub player_slab: [f32; MAX_SEATS * PLAYER_STRIDE],

    pub lag_head: usize,
    pub lag_x: Vec<f32>,
    pub lag_y: Vec<f32>,
    pub lag_z: Vec<f32>,
    pub lag_yaw: Vec<f32>,

    pub proj_active: [u8; MAX_PROJ],
    pub proj_owner: [u8; MAX_PROJ],
    pub proj_weapon: [u8; MAX_PROJ],
    pub proj_behavior: [u8; MAX_PROJ],
    pub proj_returning: [u8; MAX_PROJ],
    pub proj_ttl: [f32; MAX_PROJ],
    pub proj_power: [f32; MAX_PROJ],
    pub proj_down_val: [f32; MAX_PROJ],
    pub proj_x: [f32; MAX_PROJ],
    pub proj_y: [f32; MAX_PROJ],
    pub proj_z: [f32; MAX_PROJ],
    pub proj_vx: [f32; MAX_PROJ],
    pub proj_vy: [f32; MAX_PROJ],
    pub proj_vz: [f32; MAX_PROJ],
    pub proj_cursor: usize,

    pub pod_active: [u8; MAX_PODS],
    pub pod_owner: [u8; MAX_PODS],
    pub pod_phase: [u8; MAX_PODS],
    pub pod_target: [i8; MAX_PODS],
    pub pod_hp: [f32; MAX_PODS],
    pub pod_age: [f32; MAX_PODS],
    pub pod_fire_cd: [f32; MAX_PODS],
    pub pod_angle: [f32; MAX_PODS],
    pub pod_x: [f32; MAX_PODS],
    pub pod_y: [f32; MAX_PODS],
    pub pod_z: [f32; MAX_PODS],
    pub pod_cursor: usize,

    pub events: Vec<SimEvent>,
}

impl RoomState {
    pub fn new(world: &WorldAsset, seed: u32) -> Self {
        Self {
            time: 0.0,
            tick: 0,
            rng: SplitMix32::new(seed),
            world: WorldState::new(world.max_chunk_id),
            waves: HarbourWavePool::new(),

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
            part_hp: [PART_MAX_HP; MAX_SEATS],
            part_repair_ticks: [[0; PART_COUNT]; MAX_SEATS],
            combo: [0; MAX_SEATS],
            scoping: [0; MAX_SEATS],
            pending_unit: [0; MAX_SEATS],
            has_pending_unit: [0; MAX_SEATS],

            x: [0.0; MAX_SEATS],
            y: [0.0; MAX_SEATS],
            z: [0.0; MAX_SEATS],
            vx: [0.0; MAX_SEATS],
            vy: [0.0; MAX_SEATS],
            vz: [0.0; MAX_SEATS],
            yaw: [0.0; MAX_SEATS],
            pitch: [0.0; MAX_SEATS],
            prev_x: [0.0; MAX_SEATS],
            prev_y: [0.0; MAX_SEATS],
            prev_z: [0.0; MAX_SEATS],
            prev_yaw: [0.0; MAX_SEATS],
            prev_pitch: [0.0; MAX_SEATS],
            hp: [0.0; MAX_SEATS],
            max_hp: [450.0; MAX_SEATS],
            shield_hp: [0.0; MAX_SEATS],
            max_shield_hp: [180.0; MAX_SEATS],
            shield_cd_until: [0.0; MAX_SEATS],
            last_shield_hit_at: [-100.0; MAX_SEATS],
            guard_raised_at: [-100.0; MAX_SEATS],
            last_scoped_at: [-100.0; MAX_SEATS],
            boost: [100.0; MAX_SEATS],
            ammo: [12.0; MAX_SEATS],
            sp: [0.0; MAX_SEATS],
            respawn: [0.0; MAX_SEATS],
            invuln: [0.0; MAX_SEATS],
            fire_cd: [0.0; MAX_SEATS],
            melee_active_until: [-100.0; MAX_SEATS],
            hit_stop_until: [0.0; MAX_SEATS],
            stagger_until: [0.0; MAX_SEATS],
            knockdown_until: [0.0; MAX_SEATS],
            down_value: [0.0; MAX_SEATS],
            last_down_hit_at: [-100.0; MAX_SEATS],
            damage_wear: [0.0; MAX_SEATS],
            hit_imp_x: [0.0; MAX_SEATS],
            hit_imp_y: [0.0; MAX_SEATS],
            hit_imp_z: [0.0; MAX_SEATS],
            status_bits: [0; MAX_SEATS],
            kills: [0; MAX_SEATS],
            deaths: [0; MAX_SEATS],
            assists: [0; MAX_SEATS],
            damage_dealt: [0; MAX_SEATS],
            simd_probe_acc: 0,

            inputs: [PilotInput::default(); MAX_SEATS],
            player_slab: [0.0; MAX_SEATS * PLAYER_STRIDE],

            lag_head: 0,
            lag_x: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_y: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_z: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],
            lag_yaw: vec![0.0; MAX_SEATS * LAG_HISTORY_CAP],

            proj_active: [0; MAX_PROJ],
            proj_owner: [0; MAX_PROJ],
            proj_weapon: [2; MAX_PROJ],
            proj_behavior: [0; MAX_PROJ],
            proj_returning: [0; MAX_PROJ],
            proj_ttl: [0.0; MAX_PROJ],
            proj_power: [0.0; MAX_PROJ],
            proj_down_val: [0.0; MAX_PROJ],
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
            pod_hp: [0.0; MAX_PODS],
            pod_age: [0.0; MAX_PODS],
            pod_fire_cd: [0.0; MAX_PODS],
            pod_angle: [0.0; MAX_PODS],
            pod_x: [0.0; MAX_PODS],
            pod_y: [0.0; MAX_PODS],
            pod_z: [0.0; MAX_PODS],
            pod_cursor: 0,

            events: Vec::with_capacity(MAX_EVENTS),
        }
    }

    pub fn approx_bytes(&self) -> usize {
        core::mem::size_of::<RoomState>()
            + self.world.approx_bytes()
            + (self.lag_x.len() + self.lag_y.len() + self.lag_z.len() + self.lag_yaw.len()) * 4
            + self.events.capacity() * core::mem::size_of::<SimEvent>()
    }

    pub fn join_seat(&mut self, id: usize, team: u8, role: u8, unit_id: u16) {
        if id >= MAX_SEATS {
            return;
        }
        let r = (role as usize).min(2);
        self.occupied[id] = 1;
        self.team[id] = team;
        self.role[id] = r as u8;
        self.unit_id[id] = unit_id;
        self.max_hp[id] = ROLE_HP[r];
        self.hp[id] = ROLE_HP[r];
        self.max_shield_hp[id] = SHIELD_HP_BY_ROLE[r];
        self.shield_hp[id] = SHIELD_HP_BY_ROLE[r];
        self.shield_cd_until[id] = 0.0;
        self.last_shield_hit_at[id] = -100.0;
        self.boost[id] = 100.0;
        self.ammo[id] = 12.0;
        self.sp[id] = 0.0;
        self.down_value[id] = 0.0;
        self.damage_wear[id] = 0.0;
        self.part_break_mask[id] = 0;
        self.part_hp[id] = PART_MAX_HP;
        self.part_repair_ticks[id] = [0; PART_COUNT];
        self.status_bits[id] = 0;
        self.invuln[id] = 2.0;
        self.respawn[id] = 0.0;
        self.combo[id] = 0;
        self.form[id] = 0;
        self.weapon[id] = if unit_id > 0 { 1 } else { 5 };
        self.target[id] = -1;
        self.prev_x[id] = self.x[id];
        self.prev_y[id] = self.y[id];
        self.prev_z[id] = self.z[id];
        self.prev_yaw[id] = self.yaw[id];
        self.prev_pitch[id] = self.pitch[id];
        self.sync_player_slab_one(id);
    }

    pub fn leave_seat(&mut self, id: usize) {
        if id >= MAX_SEATS {
            return;
        }
        self.occupied[id] = 0;
        self.hp[id] = 0.0;
        for k in 0..MAX_PODS {
            if self.pod_active[k] != 0 && self.pod_owner[k] as usize == id {
                self.pod_active[k] = 0;
            }
        }
        self.sync_player_slab_one(id);
    }

    #[inline(always)]
    pub fn record_lag_ring(&mut self) {
        let base = self.lag_head * MAX_SEATS;
        for i in 0..MAX_SEATS {
            self.lag_x[base + i] = self.x[i];
            self.lag_y[base + i] = self.y[i];
            self.lag_z[base + i] = self.z[i];
            self.lag_yaw[base + i] = self.yaw[i];
        }
        self.lag_head = (self.lag_head + 1) & (LAG_HISTORY_CAP - 1);
    }

    #[inline(always)]
    fn push_event(&mut self, ev: SimEvent) {
        if self.events.len() < MAX_EVENTS {
            self.events.push(ev);
        }
    }

    pub fn step_down_value_all(&mut self, dt: f32) {
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 || self.hp[i] <= 0.0 || self.down_value[i] <= 0.0 {
                continue;
            }
            if self.time - self.last_down_hit_at[i] >= DOWN_VALUE_DECAY_DELAY {
                self.down_value[i] = f32_max(0.0, self.down_value[i] - DOWN_VALUE_DECAY_RATE * dt);
            }
        }
    }

    pub fn resolve_melee_clashes(&mut self) -> usize {
        let mut clashes = 0usize;
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 || self.hp[i] <= 0.0 || self.melee_active_until[i] < self.time {
                continue;
            }
            for j in (i + 1)..MAX_SEATS {
                if self.occupied[j] == 0
                    || self.hp[j] <= 0.0
                    || self.team[i] == self.team[j]
                    || self.melee_active_until[j] < self.time
                {
                    continue;
                }
                let dx = self.x[j] - self.x[i];
                let dy = self.y[j] - self.y[i];
                let dz = self.z[j] - self.z[i];
                let d2 = dx * dx + dy * dy + dz * dz;
                if d2 > MELEE_CLASH_REACH * MELEE_CLASH_REACH {
                    continue;
                }
                let d = det_sqrt(d2).max(1e-4);
                let nx = dx / d;
                let nz = dz / d;
                self.x[i] -= nx * MELEE_CLASH_KNOCKBACK * 0.5;
                self.z[i] -= nz * MELEE_CLASH_KNOCKBACK * 0.5;
                self.x[j] += nx * MELEE_CLASH_KNOCKBACK * 0.5;
                self.z[j] += nz * MELEE_CLASH_KNOCKBACK * 0.5;
                self.hit_stop_until[i] = self.time + MELEE_CLASH_HITSTOP;
                self.hit_stop_until[j] = self.time + MELEE_CLASH_HITSTOP;
                self.melee_active_until[i] = -100.0;
                self.melee_active_until[j] = -100.0;
                self.push_event(SimEvent {
                    kind: EV_CLASH,
                    id: i as u8,
                    target: j as i8,
                    weapon: 1,
                    flags: 0,
                    x: (self.x[i] + self.x[j]) * 0.5,
                    y: (self.y[i] + self.y[j]) * 0.5 + 1.6,
                    z: (self.z[i] + self.z[j]) * 0.5,
                    amount: 0.0,
                    combo: 0,
                });
                clashes += 1;
            }
        }
        clashes
    }

    pub fn spawn_dragoon_pods(&mut self, owner: usize, target: i8, count: usize) {
        let base_ang = self.yaw[owner];
        let n = count.clamp(1, 10);
        for p in 0..n {
            let idx = self.pod_cursor;
            self.pod_cursor = (self.pod_cursor + 1) & (MAX_PODS - 1);
            let ang = wrap_angle_f32(base_ang + (p as f32) * (2.0 * PI / (n as f32)));
            let (sa, ca) = det_sin_cos(ang);
            self.pod_active[idx] = 1;
            self.pod_owner[idx] = owner as u8;
            self.pod_phase[idx] = 0;
            self.pod_target[idx] = target;
            self.pod_hp[idx] = DRAGOON_POD_HP;
            self.pod_age[idx] = 0.0;
            self.pod_fire_cd[idx] = 0.25 + (p as f32) * 0.06;
            self.pod_angle[idx] = ang;
            self.pod_x[idx] = self.x[owner] + sa * 2.5;
            self.pod_y[idx] = self.y[owner] + 2.4;
            self.pod_z[idx] = self.z[owner] + ca * 2.5;
        }
    }

    /// Broadphase capsule + 5 pose-driven local OBB hit test scaled by `chassis.height`.
    /// Returns `Some((t_hit, part_idx))` where `part_idx` is 0=Head, 1=Torso, 2=LeftShieldArm,
    /// 3=RightWeaponArm, 4=BackpackWing.
    #[allow(clippy::too_many_arguments)]
    pub fn raycast_pilot_obb(
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
        px: f32,
        py: f32,
        pz: f32,
        yaw: f32,
        pitch: f32,
        guard: u8,
        dashing: u8,
        height_scale: f32,
    ) -> Option<(f32, u8)> {
        let h = f32_max(0.5, height_scale);
        let inv_h = 1.0 / h;
        // Broadphase vertical capsule check in world space.
        let bx = px - ox;
        let bz = pz - oz;
        let d_xz2 = dx * dx + dz * dz;
        let r_b = 1.95 * h;
        let proj = if d_xz2 > 1e-6 {
            f32_clamp((bx * dx + bz * dz) / d_xz2, 0.0, max_t)
        } else {
            0.0
        };
        let cy = oy + dy * proj;
        let cx_err = bx - dx * proj;
        let cz_err = bz - dz * proj;
        if cx_err * cx_err + cz_err * cz_err > r_b * r_b && d_xz2 > 1e-6 {
            // Check 3D nearest-point too for steep vertical rays.
            let p3 = f32_clamp(bx * dx + (py + 1.75 * h - oy) * dy + bz * dz, 0.0, max_t);
            let ex = ox + dx * p3 - px;
            let ey = oy + dy * p3 - (py + 1.75 * h);
            let ez = oz + dz * p3 - pz;
            if ex * ex + ey * ey + ez * ez > (2.15 * h) * (2.15 * h) {
                return None;
            }
        } else if cy < py - r_b || cy > py + 3.55 * h + r_b {
            return None;
        }

        // Transform ray into pilot local frame matching JS/Three.js canonical convention
        // (yaw = 0 faces -Z, right = +X, up = +Y, back = +Z; rotation.y = -yaw).
        let (sy, cy_yaw) = det_sin_cos(yaw);
        let rx0 = (ox - px) * inv_h;
        let ry0 = (oy - py) * inv_h;
        let rz0 = (oz - pz) * inv_h;
        let lox = rx0 * cy_yaw + rz0 * sy;
        let loy = ry0;
        let loz = -rx0 * sy + rz0 * cy_yaw;
        let ldx = (dx * cy_yaw + dz * sy) * inv_h;
        let ldy = dy * inv_h;
        let ldz = (-dx * sy + dz * cy_yaw) * inv_h;

        let lean = if dashing != 0 { 0.18 } else { 0.0 } + f32_clamp(pitch, -0.5, 0.5) * 0.14;
        let guard_in = if guard != 0 { 0.34 } else { 0.0 };
        let guard_fwd = if guard != 0 { 0.30 } else { 0.0 };

        // [cx, cy, cz, hx, hy, hz] (front = -Z, back = +Z)
        let obbs: [[f32; 6]; PART_COUNT] = [
            [0.0, 2.78, -0.05 - lean, 0.38, 0.35, 0.38],                     // 0: Head
            [0.0, 1.80, -lean * 0.45, 0.58, 0.68, 0.44],                     // 1: Torso
            [-0.84 + guard_in, 1.82, -0.14 - guard_fwd, 0.40, 0.64, 0.42],   // 2: LeftShieldArm
            [0.84, 1.82, -0.16, 0.40, 0.64, 0.42],                           // 3: RightWeaponArm
            [0.0, 2.02, 0.68, 0.96, 0.80, 0.34],                             // 4: BackpackWing
        ];

        let mut best_t = max_t;
        let mut best_part: i32 = -1;
        for (p, &b) in obbs.iter().enumerate().take(PART_COUNT) {
            let mut tmin = 0.0f32;
            let mut tmax = best_t;
            let mut hit = true;
            let orig = [lox - b[0], loy - b[1], loz - b[2]];
            let dir = [ldx, ldy, ldz];
            for ax in 0..3 {
                let d = dir[ax];
                let o = orig[ax];
                let he = b[3 + ax];
                if d.abs() < 1e-6 {
                    if o < -he || o > he {
                        hit = false;
                        break;
                    }
                } else {
                    let inv = 1.0 / d;
                    let mut t1 = (-he - o) * inv;
                    let mut t2 = (he - o) * inv;
                    if t1 > t2 {
                        core::mem::swap(&mut t1, &mut t2);
                    }
                    if t1 > tmin {
                        tmin = t1;
                    }
                    if t2 < tmax {
                        tmax = t2;
                    }
                    if tmin > tmax {
                        hit = false;
                        break;
                    }
                }
            }
            if hit && tmin >= 0.0 && tmin <= best_t {
                best_t = tmin;
                best_part = p as i32;
            }
        }
        if best_part >= 0 {
            Some((best_t, best_part as u8))
        } else {
            None
        }
    }

    #[inline(always)]
    pub fn is_weapon_bank_locked(&self, seat: usize, form: u8, slot_idx: usize, behavior: u8) -> bool {
        let mask = self.part_break_mask[seat];
        if (mask & (1u8 << (PART_RIGHT_WEAPON_ARM as u8))) != 0
            && slot_idx == 0
            && (behavior == WeaponBehavior::BeamBolt as u8
                || behavior == WeaponBehavior::HitscanSniper as u8)
        {
            return true;
        }
        if (mask & (1u8 << (PART_BACKPACK_WING as u8))) != 0
            && (form == 1
                || slot_idx == 2
                || behavior == WeaponBehavior::RemotePod as u8
                || behavior == WeaponBehavior::CloseBurst as u8
                || behavior == WeaponBehavior::BitOnForm as u8)
        {
            return true;
        }
        false
    }

    #[inline]
    pub fn apply_part_damage(&mut self, victim: usize, part: usize, raw_dmg: f32) -> bool {
        if victim >= MAX_SEATS || part >= PART_COUNT || self.part_repair_ticks[victim][part] > 0 {
            return false;
        }
        let d = f32_clamp(raw_dmg, 1.0, 255.0) as u8;
        let rem = self.part_hp[victim][part].saturating_sub(d);
        self.part_hp[victim][part] = rem;
        if rem == 0 {
            self.part_break_mask[victim] |= 1u8 << (part as u8);
            self.part_repair_ticks[victim][part] = PART_BREAK_LOCKOUT_TICKS;
            return true;
        }
        false
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_hit_on_part(
        &mut self,
        units: &UnitTable,
        attacker: usize,
        victim: usize,
        part: u8,
        power: f32,
        down_val: f32,
        ix: f32,
        iy: f32,
        iz: f32,
        crit: bool,
        combo: u8,
        event_time: f32,
    ) {
        let p_idx = (part as usize).min(PART_COUNT - 1);
        let mult = PART_DMG_MULT[p_idx];
        let eff_crit = crit || p_idx == PART_HEAD;
        let eff_power = power * mult;
        // LeftShieldArm reduces shield drain & deflects softly when shield is active.
        if p_idx == PART_LEFT_SHIELD_ARM && victim < MAX_SEATS && self.shield_hp[victim] > 0.0 {
            let drain = f32_min(self.shield_hp[victim], eff_power * 0.45);
            self.shield_hp[victim] -= drain;
            self.last_shield_hit_at[victim] = self.time;
        }
        let broke = if victim < MAX_SEATS && self.occupied[victim] != 0 && self.hp[victim] > 0.0 && self.invuln[victim] <= 0.0 {
            self.apply_part_damage(victim, p_idx, eff_power)
        } else {
            false
        };
        if broke {
            self.hit_stop_until[victim] = f32_max(self.hit_stop_until[victim], self.time + 0.067);
            self.hit_stop_until[attacker] = f32_max(self.hit_stop_until[attacker], self.time + 0.05);
        }
        self.apply_hit_at_time(
            units,
            attacker,
            victim,
            eff_power,
            down_val,
            ix,
            iy,
            iz,
            eff_crit,
            combo,
            event_time,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_hit(
        &mut self,
        units: &UnitTable,
        attacker: usize,
        victim: usize,
        power: f32,
        down_val: f32,
        ix: f32,
        iy: f32,
        iz: f32,
        crit: bool,
        combo: u8,
    ) {
        self.apply_hit_at_time(
            units,
            attacker,
            victim,
            power,
            down_val,
            ix,
            iy,
            iz,
            crit,
            combo,
            self.time,
        );
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_hit_at_time(
        &mut self,
        units: &UnitTable,
        attacker: usize,
        victim: usize,
        power: f32,
        down_val: f32,
        ix: f32,
        iy: f32,
        iz: f32,
        crit: bool,
        combo: u8,
        event_time: f32,
    ) {
        if victim >= MAX_SEATS
            || self.occupied[victim] == 0
            || self.hp[victim] <= 0.0
            || self.invuln[victim] > 0.0
            || self.knockdown_until[victim] > self.time
        {
            return;
        }
        let udef = units.get(self.unit_id[victim]);
        let def_type = DefenseType::from_u8(udef.def_type);
        let mut dmg = power;
        let mut blocked = false;
        let guard_already_up = self.guard[victim] > 0 && event_time >= self.guard_raised_at[victim];
        let active_guard = guard_already_up
            && def_type != DefenseType::None
            && (def_type == DefenseType::ParryEvade
                || (self.shield_cd_until[victim] <= self.time && self.shield_hp[victim] > 0.0));
        if active_guard {
            let jg_win = if def_type == DefenseType::ParryEvade {
                PARRY_JUST_GUARD_WINDOW
            } else {
                JUST_GUARD_WINDOW
            };
            let elapsed = event_time - self.guard_raised_at[victim];
            let is_just = (0.0..=jg_win).contains(&elapsed);
            blocked = true;
            if is_just {
                dmg = 0.0;
                self.boost[victim] = f32_min(100.0, self.boost[victim] + 25.0);
            } else {
                let absorb = f32_min(self.shield_hp[victim], dmg * 0.75 * udef.shield_break_mult);
                self.shield_hp[victim] -= absorb;
                dmg -= absorb;
                self.last_shield_hit_at[victim] = self.time;
                self.status_bits[victim] |= STATUS_GUARD_IMPACT;
                if self.shield_hp[victim] <= 0.0 {
                    self.shield_cd_until[victim] = self.time + SHIELD_BREAK_COOLDOWN;
                    self.stagger_until[victim] = self.time + SHIELD_BREAK_STAGGER;
                    self.status_bits[victim] |= STATUS_SHIELD_BROKEN;
                    self.part_break_mask[victim] |= 1;
                }
            }
        }
        if dmg > 0.0 {
            self.hp[victim] = f32_max(0.0, self.hp[victim] - dmg);
            self.damage_dealt[attacker] = self.damage_dealt[attacker].saturating_add(dmg as u32);
            self.sp[attacker] = f32_min(100.0, self.sp[attacker] + dmg * 0.12);
            let hp_frac = self.hp[victim] / self.max_hp[victim].max(1.0);
            self.damage_wear[victim] = f32_clamp(1.0 - hp_frac, 0.0, 1.0);
            self.hit_imp_x[victim] = ix;
            self.hit_imp_y[victim] = iy;
            self.hit_imp_z[victim] = iz;
            if hp_frac < udef.damage_tier_hp[2] {
                self.status_bits[victim] |= STATUS_ARMOR_DEPLETED;
            }
            if !blocked {
                self.down_value[victim] += down_val;
                self.last_down_hit_at[victim] = self.time;
                if self.down_value[victim] >= DOWN_VALUE_THRESHOLD {
                    self.down_value[victim] = 0.0;
                    self.knockdown_until[victim] = self.time + KNOCKDOWN_DURATION;
                    self.invuln[victim] = KNOCKDOWN_DURATION;
                    self.status_bits[victim] |= STATUS_KNOCKDOWN;
                    self.push_event(SimEvent {
                        kind: EV_KNOCKDOWN,
                        id: attacker as u8,
                        target: victim as i8,
                        weapon: self.weapon[attacker],
                        flags: 0,
                        x: self.x[victim],
                        y: self.y[victim] + 1.6,
                        z: self.z[victim],
                        amount: 0.0,
                        combo,
                    });
                } else {
                    self.stagger_until[victim] = self.time + udef.flinch_sec;
                    self.status_bits[victim] |= STATUS_STAGGER;
                }
            }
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
            amount: dmg,
            combo,
        });
        if self.hp[victim] <= 0.0 {
            self.deaths[victim] = self.deaths[victim].saturating_add(1);
            self.kills[attacker] = self.kills[attacker].saturating_add(1);
            self.respawn[victim] = 3.5;
            self.waves.maybe_spawn_for_f32(
                self.x[victim],
                self.y[victim],
                self.z[victim],
                self.tick,
                0.85,
                8.0,
                WAVE_FLAG_MECH,
            );
            self.push_event(SimEvent {
                kind: EV_KILL,
                id: attacker as u8,
                target: victim as i8,
                weapon: self.weapon[attacker],
                flags: 0,
                x: self.x[victim],
                y: self.y[victim] + 1.6,
                z: self.z[victim],
                amount: 0.0,
                combo: 0,
            });
        }
    }

    pub fn step_tick(&mut self, world: &WorldAsset, units: &UnitTable, dt: f32) {
        let tick_start_time = self.time;
        self.tick = self.tick.wrapping_add(1);
        self.time += dt;
        self.events.clear();

        // Snapshot tick - 1 transforms for sub-tick continuous hitscan & capsule interpolation.
        self.prev_x = self.x;
        self.prev_y = self.y;
        self.prev_z = self.z;
        self.prev_yaw = self.yaw;
        self.prev_pitch = self.pitch;

        // Pre-pass: update guard rising edges with sub-tick event timestamps so
        // intra-tick hitscan shots evaluate Just-Guard against the exact guard time.
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 || self.hp[i] <= 0.0 {
                continue;
            }
            let inp = self.inputs[i];
            let prev_guard = self.guard[i];
            let next_guard = if (inp.buttons & 4) != 0 { 1 } else { 0 };
            self.guard[i] = next_guard;
            if next_guard > 0 && prev_guard == 0 {
                let g_alpha = (inp.subtick_frac as f32) * (1.0 / 255.0);
                self.guard_raised_at[i] = tick_start_time + g_alpha * dt;
            }
        }

        // Phase 1: advance movement, timers, and guard rising edges for ALL seats so
        // Phase 2 sub-tick hitscan & capsule interpolation are 100% seat-order independent.
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 {
                continue;
            }
            if self.hp[i] <= 0.0 {
                self.respawn[i] = f32_max(0.0, self.respawn[i] - dt);
                if self.respawn[i] <= 0.0 {
                    let uid = if self.has_pending_unit[i] != 0 {
                        self.has_pending_unit[i] = 0;
                        self.pending_unit[i]
                    } else {
                        self.unit_id[i]
                    };
                    self.join_seat(i, self.team[i], self.role[i], uid);
                    self.push_event(SimEvent {
                        kind: EV_SPAWN,
                        id: i as u8,
                        target: -1,
                        weapon: self.weapon[i],
                        flags: 0,
                        x: self.x[i],
                        y: self.y[i],
                        z: self.z[i],
                        amount: 0.0,
                        combo: 0,
                    });
                }
                continue;
            }

            let udef = units.get(self.unit_id[i]);
            // Tick 12s (720-tick) field auto-repair timers for broken limbs.
            for p in 0..PART_COUNT {
                let rem = self.part_repair_ticks[i][p];
                if rem > 0 {
                    let next = rem - 1;
                    self.part_repair_ticks[i][p] = next;
                    if next == 0 {
                        self.part_break_mask[i] &= !(1u8 << (p as u8));
                        self.part_hp[i][p] = PART_MAX_HP[p];
                    }
                }
            }
            let inp = self.inputs[i];
            self.yaw[i] = wrap_angle_f32(inp.yaw);
            self.pitch[i] = f32_clamp(inp.pitch, -1.45, 1.45);
            self.invuln[i] = f32_max(0.0, self.invuln[i] - dt);
            self.fire_cd[i] = f32_max(0.0, self.fire_cd[i] - dt);
            self.sp[i] = f32_min(100.0, self.sp[i] + 1.5 * dt);

            if self.shield_cd_until[i] > self.time {
                self.status_bits[i] |= STATUS_SHIELD_BROKEN;
            } else if (self.status_bits[i] & STATUS_SHIELD_BROKEN) != 0 {
                self.status_bits[i] &= !STATUS_SHIELD_BROKEN;
                self.shield_hp[i] =
                    f32_max(self.shield_hp[i], self.max_shield_hp[i] * SHIELD_BREAK_REBOOT_FRAC);
                self.last_shield_hit_at[i] = self.time - SHIELD_REGEN_DELAY;
            } else if self.guard[i] == 0
                && self.shield_hp[i] < self.max_shield_hp[i]
                && self.time - self.last_shield_hit_at[i] >= SHIELD_REGEN_DELAY
            {
                self.shield_hp[i] = f32_min(
                    self.max_shield_hp[i],
                    self.shield_hp[i] + self.max_shield_hp[i] * SHIELD_REGEN_RATE * dt,
                );
            }

            if self.stagger_until[i] <= self.time {
                self.status_bits[i] &= !(STATUS_STAGGER | STATUS_GUARD_IMPACT);
            }
            if self.knockdown_until[i] <= self.time {
                self.status_bits[i] &= !STATUS_KNOCKDOWN;
            }

            if (inp.buttons & 8) != 0 {
                self.form[i] = if udef.form_count > 1 { self.form[i] ^ 1 } else { 0 };
            }
            if inp.weapon_slot >= 1 {
                let slot_idx = ((inp.weapon_slot - 1) as usize).min(2);
                let bank_idx = (self.form[i] as usize) * 3 + slot_idx;
                let aidx = udef.banks[bank_idx].arsenal_idx;
                if aidx != 0 && !self.is_weapon_bank_locked(i, self.form[i], slot_idx, udef.banks[bank_idx].behavior) {
                    self.weapon[i] = aidx;
                }
            }
            let scope_now = (inp.buttons & 32) != 0;
            if scope_now {
                self.last_scoped_at[i] = self.time;
            }
            self.scoping[i] = scope_now as u8;

            let dash = (inp.buttons & 2) != 0 && self.boost[i] >= 18.0;
            self.dashing[i] = dash as u8;
            if dash {
                self.boost[i] = f32_max(0.0, self.boost[i] - 18.0);
            } else {
                self.boost[i] = f32_min(100.0, self.boost[i] + 24.0 * dt);
            }

            let locked = self.hit_stop_until[i] > self.time || self.knockdown_until[i] > self.time;
            if !locked {
                let (sy, cy) = det_sin_cos(self.yaw[i]);
                let (sp, _cp) = det_sin_cos(self.pitch[i]);
                let mod_mult = if self.form[i] == 1 {
                    udef.wol_top_speed
                } else {
                    udef.dash_accel
                };
                let speed = (if dash { 44.0 } else { 22.0 }) * mod_mult;
                let tvx = (inp.mx * cy + inp.mz * sy) * speed;
                let tvz = (inp.mx * sy - inp.mz * cy) * speed;
                let vert = ((inp.alt_mask & 1) as f32) - (((inp.alt_mask >> 1) & 1) as f32);
                let tvy = sp * 10.0 + vert * 18.0;
                self.vx[i] += (tvx - self.vx[i]) * 0.18;
                self.vy[i] += (tvy - self.vy[i]) * 0.18;
                self.vz[i] += (tvz - self.vz[i]) * 0.18;
                if self.y[i] < MECH_WAVE_MAX_ALTITUDE && is_harbour_water_f32(self.x[i], self.z[i]) {
                    let ws = self.waves.sample_q16(
                        q16_from_f32(self.x[i]),
                        q16_from_f32(self.z[i]),
                        self.tick,
                    );
                    if ws.height_q16 != 0 || ws.surge_x_q16 != 0 || ws.surge_z_q16 != 0 {
                        let alt_f = f32_clamp((MECH_WAVE_MAX_ALTITUDE - self.y[i]) * (1.0 / MECH_WAVE_MAX_ALTITUDE), 0.0, 1.0);
                        self.vx[i] += q16_to_f32(ws.surge_x_q16) * alt_f * (dt * 8.0);
                        self.vz[i] += q16_to_f32(ws.surge_z_q16) * alt_f * (dt * 8.0);
                        self.vy[i] += q16_to_f32(ws.height_q16) * alt_f * (dt * 10.0);
                    }
                }
                let nx = f32_clamp(self.x[i] + self.vx[i] * dt, -710.0, 710.0);
                let nz = f32_clamp(self.z[i] + self.vz[i] * dt, -440.0, 440.0);
                let floor = world.floor_at(&self.world, nx, nz, udef.hit_radius, self.y[i]);
                if self.y[i] + 0.3 >= floor {
                    self.x[i] = nx;
                    self.z[i] = nz;
                }
                self.y[i] = f32_clamp(self.y[i] + self.vy[i] * dt, f32_max(floor, 0.0), 160.0);
            }
        }

        // Phase 2: weapon execution using finalized prev <-> curr transforms.
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 || self.hp[i] <= 0.0 {
                continue;
            }
            let locked = self.hit_stop_until[i] > self.time || self.knockdown_until[i] > self.time;
            if locked {
                continue;
            }
            let inp = self.inputs[i];
            if (inp.buttons & 1) != 0 && self.fire_cd[i] <= 0.0 {
                let udef = units.get(self.unit_id[i]);
                let scope_now = self.scoping[i] != 0;
                let (sy, cy) = det_sin_cos(self.yaw[i]);
                let (sp, cp) = det_sin_cos(self.pitch[i]);
                {
                    let slot_idx = ((inp.weapon_slot.saturating_sub(1)) as usize).min(2);
                    let bank_idx = (self.form[i] as usize) * 3 + slot_idx;
                    let bank = udef.banks[bank_idx];
                    if self.is_weapon_bank_locked(i, self.form[i], slot_idx, bank.behavior) {
                        continue;
                    }
                    self.weapon[i] = bank.arsenal_idx;
                    let quick_scope =
                        scope_now || (self.time - self.last_scoped_at[i] <= QUICK_SCOPE_GRACE_SEC);
                    self.fire_cd[i] = if quick_scope && bank.scope != 0 {
                        0.85
                    } else {
                        bank.recovery.max(0.12)
                    };
                    let fx = sy * cp;
                    let fy = sp;
                    let fz = -cy * cp;
                    match WeaponBehavior::from_u8(bank.behavior) {
                        WeaponBehavior::RemotePod => {
                            let pods = if bank.pod_count > 0 {
                                bank.pod_count as usize
                            } else {
                                udef.default_pod_count as usize
                            };
                            self.spawn_dragoon_pods(i, self.target[i], pods);
                        }
                        WeaponBehavior::HitscanSniper => {
                            let max_r = bank.range.max(90.0);
                            let alpha = (inp.subtick_frac as f32) * (1.0 / 255.0);
                            let event_time = tick_start_time + alpha * dt;
                            let sx = self.prev_x[i] + (self.x[i] - self.prev_x[i]) * alpha;
                            let sy = self.prev_y[i] + (self.y[i] - self.prev_y[i]) * alpha;
                            let sz = self.prev_z[i] + (self.z[i] - self.prev_z[i]) * alpha;
                            let dyaw = wrap_angle_f32(self.yaw[i] - self.prev_yaw[i]);
                            let syaw = wrap_angle_f32(self.prev_yaw[i] + dyaw * alpha);
                            let spitch = self.prev_pitch[i] + (self.pitch[i] - self.prev_pitch[i]) * alpha;
                            let (ssy, scy) = det_sin_cos(syaw);
                            let (ssp, scp) = det_sin_cos(spitch);
                            let sfx = ssy * scp;
                            let sfy = ssp;
                            let sfz = -scy * scp;
                            let wall_t = world
                                .raycast_segment(
                                    &self.world,
                                    sx,
                                    sy + 1.6,
                                    sz,
                                    sfx,
                                    sfy,
                                    sfz,
                                    max_r,
                                )
                                .map(|h| {
                                    self.world.apply_damage(world, h.chunk_id, (bank.power * 0.6) as u16);
                                    h.t
                                })
                                .unwrap_or(max_r);
                            let mut hit_v = None;
                            let mut hit_part: u8 = PART_TORSO as u8;
                            let mut best_d = wall_t;
                            for v in 0..MAX_SEATS {
                                if v == i || self.occupied[v] == 0 || self.hp[v] <= 0.0 || self.team[v] == self.team[i] {
                                    continue;
                                }
                                let tx = self.prev_x[v] + (self.x[v] - self.prev_x[v]) * alpha;
                                let ty = self.prev_y[v] + (self.y[v] - self.prev_y[v]) * alpha;
                                let tz = self.prev_z[v] + (self.z[v] - self.prev_z[v]) * alpha;
                                let vdef = units.get(self.unit_id[v]);
                                if let Some((th, part)) = Self::raycast_pilot_obb(
                                    sx,
                                    sy + 1.6,
                                    sz,
                                    sfx,
                                    sfy,
                                    sfz,
                                    best_d,
                                    tx,
                                    ty,
                                    tz,
                                    self.yaw[v],
                                    self.pitch[v],
                                    self.guard[v],
                                    self.dashing[v],
                                    vdef.height,
                                ) {
                                    best_d = th;
                                    hit_v = Some(v);
                                    hit_part = part;
                                }
                            }
                            if let Some(v) = hit_v {
                                self.apply_hit_on_part(
                                    units,
                                    i,
                                    v,
                                    hit_part,
                                    bank.power,
                                    bank.down_value,
                                    sfx,
                                    sfy,
                                    sfz,
                                    quick_scope,
                                    0,
                                    event_time,
                                );
                            }
                            self.push_event(SimEvent {
                                kind: EV_SHOT,
                                id: i as u8,
                                target: hit_v.map(|v| v as i8).unwrap_or(-1),
                                weapon: self.weapon[i],
                                flags: if quick_scope { 4 } else { 0 },
                                x: sx,
                                y: sy + 1.6,
                                z: sz,
                                amount: bank.power,
                                combo: inp.subtick_frac,
                            });
                        }
                        WeaponBehavior::MeleeCombo => {
                            self.combo[i] = (self.combo[i] % 3) + 1;
                            self.melee_active_until[i] = self.time + MELEE_CLASH_WINDOW;
                            let lunge = udef.melee_lunge * 4.5;
                            self.vx[i] += fx * lunge;
                            self.vz[i] += fz * lunge;
                            let reach = bank.range.max(10.0);
                            for v in 0..MAX_SEATS {
                                if v == i || self.occupied[v] == 0 || self.hp[v] <= 0.0 || self.team[v] == self.team[i] {
                                    continue;
                                }
                                let dx = self.x[v] - self.x[i];
                                let dy = self.y[v] - self.y[i];
                                let dz = self.z[v] - self.z[i];
                                if dx * dx + dy * dy + dz * dz <= reach * reach {
                                    let dv = if self.combo[i] == 3 { 45.0 } else { 30.0 };
                                    self.apply_hit(units, i, v, bank.power, dv, fx, fy, fz, false, self.combo[i]);
                                    break;
                                }
                            }
                            self.push_event(SimEvent {
                                kind: EV_SLASH,
                                id: i as u8,
                                target: -1,
                                weapon: self.weapon[i],
                                flags: 0,
                                x: self.x[i],
                                y: self.y[i] + 1.6,
                                z: self.z[i],
                                amount: bank.power,
                                combo: self.combo[i],
                            });
                        }
                        other => {
                            let idx = self.proj_cursor;
                            self.proj_cursor = (self.proj_cursor + 1) & (MAX_PROJ - 1);
                            let spd = 195.0f32;
                            self.proj_active[idx] = 1;
                            self.proj_owner[idx] = i as u8;
                            self.proj_weapon[idx] = self.weapon[i];
                            self.proj_behavior[idx] = other as u8;
                            self.proj_returning[idx] = 0;
                            self.proj_ttl[idx] = 2.0;
                            self.proj_power[idx] = bank.power;
                            self.proj_down_val[idx] = bank.down_value;
                            self.proj_x[idx] = self.x[i] + fx * 1.5;
                            self.proj_y[idx] = self.y[i] + 1.6 + fy * 1.5;
                            self.proj_z[idx] = self.z[i] + fz * 1.5;
                            self.proj_vx[idx] = fx * spd;
                            self.proj_vy[idx] = fy * spd;
                            self.proj_vz[idx] = fz * spd;
                            self.push_event(SimEvent {
                                kind: EV_SHOT,
                                id: i as u8,
                                target: -1,
                                weapon: self.weapon[i],
                                flags: 0,
                                x: self.x[i],
                                y: self.y[i] + 1.6,
                                z: self.z[i],
                                amount: bank.power,
                                combo: 0,
                            });
                        }
                    }
                }
            }
        }

        // Rotating 64-slab SIMD v128 broadphase probe
        if world.slab_count >= 64 {
            let ws = ((self.tick as usize) * 64) % (world.slab_count - 64);
            let (hit_i, _) = world.simd_batch_probe(
                185.0,
                26.0,
                24.0,
                core::f32::consts::FRAC_1_SQRT_2,
                -0.05,
                core::f32::consts::FRAC_1_SQRT_2,
                220.0,
                ws,
                ws + 64,
            );
            self.simd_probe_acc = self.simd_probe_acc.wrapping_add((hit_i + 2) as u64);
        }

        self.resolve_melee_clashes();

        // Step projectiles
        for k in 0..MAX_PROJ {
            if self.proj_active[k] == 0 {
                continue;
            }
            self.proj_ttl[k] -= dt;
            if self.proj_ttl[k] <= 0.0 {
                self.proj_active[k] = 0;
                continue;
            }
            let owner = self.proj_owner[k] as usize;
            if self.proj_behavior[k] == WeaponBehavior::Boomerang as u8
                && self.proj_ttl[k] < 1.1
                && self.proj_returning[k] == 0
            {
                self.proj_returning[k] = 1;
                self.proj_vx[k] = -self.proj_vx[k];
                self.proj_vy[k] = -self.proj_vy[k];
                self.proj_vz[k] = -self.proj_vz[k];
            }
            let ox = self.proj_x[k];
            let oy = self.proj_y[k];
            let oz = self.proj_z[k];
            let dx = self.proj_vx[k] * dt;
            let dy = self.proj_vy[k] * dt;
            let dz = self.proj_vz[k] * dt;
            if let Some(hit) = world.raycast_segment(&self.world, ox, oy, oz, dx, dy, dz, 1.0) {
                if hit.slab_idx == u32::MAX {
                    self.world.towers.damage_at(
                        hit.chunk_id,
                        q16_from_f32(hit.point[0]),
                        q16_from_f32(hit.point[2]),
                        f32_clamp(self.proj_power[k] * 0.5, 1.0, 100.0) as u8,
                    );
                } else {
                    self.world.apply_damage(world, hit.chunk_id, 24);
                }
                self.proj_active[k] = 0;
                continue;
            }
            let nx = ox + dx;
            let ny = oy + dy;
            let nz = oz + dz;
            if ny <= 0.5 && oy > 0.5 && self.proj_power[k] >= 60.0 && is_harbour_water_f32(nx, nz) {
                let amp = f32_clamp(self.proj_power[k] * 0.008, 0.35, 1.2);
                self.waves.spawn_f32(nx, nz, self.tick, amp, 6.0, WAVE_FLAG_BLAST);
                self.proj_active[k] = 0;
                continue;
            }
            self.proj_x[k] = nx;
            self.proj_y[k] = ny;
            self.proj_z[k] = nz;
            for v in 0..MAX_SEATS {
                if v == owner || self.occupied[v] == 0 || self.hp[v] <= 0.0 || self.team[v] == self.team[owner] {
                    continue;
                }
                let rx = nx - self.x[v];
                let rz = nz - self.z[v];
                if rx * rx + rz * rz > 18.0 {
                    continue;
                }
                let seg_len = det_sqrt(dx * dx + dy * dy + dz * dz).max(1e-5);
                let vdef = units.get(self.unit_id[v]);
                if let Some((_th, part)) = Self::raycast_pilot_obb(
                    ox,
                    oy,
                    oz,
                    dx / seg_len,
                    dy / seg_len,
                    dz / seg_len,
                    seg_len,
                    self.x[v],
                    self.y[v],
                    self.z[v],
                    self.yaw[v],
                    self.pitch[v],
                    self.guard[v],
                    self.dashing[v],
                    vdef.height,
                ) {
                    self.apply_hit_on_part(
                        units,
                        owner,
                        v,
                        part,
                        self.proj_power[k],
                        self.proj_down_val[k],
                        dx,
                        dy,
                        dz,
                        false,
                        0,
                        self.time,
                    );
                    if self.proj_behavior[k] == WeaponBehavior::Tethered as u8 {
                        let ex = nx - self.x[v];
                        let ez = nz - self.z[v];
                        let pull_d = det_sqrt(ex * ex + ez * ez).max(1e-4);
                        self.x[v] += (self.x[owner] - self.x[v]) / pull_d * 3.0;
                        self.z[v] += (self.z[owner] - self.z[v]) / pull_d * 3.0;
                    }
                    self.proj_active[k] = 0;
                    break;
                }
            }
        }

        // Step 2-phase DRAGOON pods (free-aim safe: always emits EV_POD_FIRE even if target == -1).
        for k in 0..MAX_PODS {
            if self.pod_active[k] == 0 {
                continue;
            }
            let owner = self.pod_owner[k] as usize;
            if self.occupied[owner] == 0 || self.hp[owner] <= 0.0 || self.pod_hp[k] <= 0.0 {
                self.pod_active[k] = 0;
                continue;
            }
            self.pod_age[k] += dt;
            let age = self.pod_age[k];
            if age > DRAGOON_SWARM_LAUNCH_SEC + DRAGOON_SWARM_DURATION + DRAGOON_SWARM_RECALL_SEC {
                self.pod_active[k] = 0;
                continue;
            } else if age > DRAGOON_SWARM_LAUNCH_SEC + DRAGOON_SWARM_DURATION {
                self.pod_phase[k] = 2;
            } else if age > DRAGOON_SWARM_LAUNCH_SEC {
                self.pod_phase[k] = 1;
            }
            let tgt = self.pod_target[k];
            let (ax, ay, az) = if tgt >= 0 && (tgt as usize) < MAX_SEATS && self.hp[tgt as usize] > 0.0 {
                let ti = tgt as usize;
                (self.x[ti], self.y[ti] + 1.6, self.z[ti])
            } else {
                (self.x[owner], self.y[owner] + 2.4, self.z[owner])
            };
            self.pod_angle[k] = wrap_angle_f32(self.pod_angle[k] + 2.2 * dt);
            let (sa, ca) = det_sin_cos(self.pod_angle[k]);
            let r = if self.pod_phase[k] == 0 { 3.2 } else { DRAGOON_SWARM_RADIUS };
            self.pod_x[k] += (ax + sa * r - self.pod_x[k]) * 0.14;
            self.pod_y[k] += (ay + 1.8 - self.pod_y[k]) * 0.14;
            self.pod_z[k] += (az + ca * r - self.pod_z[k]) * 0.14;

            if self.pod_phase[k] == 1 {
                self.pod_fire_cd[k] -= dt;
                if self.pod_fire_cd[k] <= 0.0 {
                    self.pod_fire_cd[k] = DRAGOON_SWARM_POKE_INTERVAL;
                    if tgt >= 0 && (tgt as usize) < MAX_SEATS && self.hp[tgt as usize] > 0.0 {
                        self.apply_hit(units, owner, tgt as usize, DRAGOON_SWARM_POKE_DAMAGE, 4.0, 0.0, 0.0, 1.0, false, 0);
                    }
                    self.push_event(SimEvent {
                        kind: EV_POD_FIRE,
                        id: owner as u8,
                        target: tgt,
                        weapon: 6,
                        flags: 0,
                        x: self.pod_x[k],
                        y: self.pod_y[k],
                        z: self.pod_z[k],
                        amount: DRAGOON_SWARM_POKE_DAMAGE,
                        combo: 0,
                    });
                }
            }
        }

        self.step_down_value_all(dt);
        // Step deterministic 12-column tower topples and spawn Victoria Harbour impulse waves.
        let mut water_ev = [(0i32, 0i32, 0i32); 4];
        let (_imp, water_n) = self.world.towers.step_all_ticks(&mut water_ev);
        for &(wx_q, wz_q, h_q) in water_ev.iter().take(water_n) {
            let amp_f = f32_clamp(q16_to_f32(h_q) * 0.045, 0.45, 1.8);
            self.waves.maybe_spawn_for_q16(
                wx_q,
                wz_q,
                self.tick,
                q16_from_f32(amp_f),
                12 * Q16_ONE,
                WAVE_FLAG_TOWER,
            );
        }
        self.waves.expire(self.tick);
        self.record_lag_ring();
        self.sync_player_slab();
    }

    pub fn sync_player_slab_one(&mut self, i: usize) {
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
        s[18] = f32::from_bits(self.unit_id[i] as u32);
        s[19] = f32::from_bits(
            (self.role[i] as u32)
                | ((self.team[i] as u32) << 8)
                | ((self.weapon[i] as u32) << 16)
                | ((self.form[i] as u32) << 24),
        );
        s[20] = f32::from_bits(
            (self.guard[i] as u32)
                | ((self.dashing[i] as u32) << 8)
                | ((self.occupied[i] as u32) << 16),
        );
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

    pub fn sync_player_slab(&mut self) {
        for i in 0..MAX_SEATS {
            if self.occupied[i] != 0 {
                self.sync_player_slab_one(i);
            }
        }
    }

    pub fn state_hash64(&self, sgf4_bytes: usize, sgf4_checksum: u32) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325u64;
        h = fnv1a_mix_u32(h, self.tick);
        h = fnv1a_mix_f32(h, self.time);
        h = fnv1a_mix_u64(h, self.simd_probe_acc);
        for i in 0..MAX_SEATS {
            if self.occupied[i] == 0 {
                continue;
            }
            h = fnv1a_mix_u32(h, i as u32);
            h = fnv1a_mix_f32(h, self.x[i]);
            h = fnv1a_mix_f32(h, self.y[i]);
            h = fnv1a_mix_f32(h, self.z[i]);
            h = fnv1a_mix_f32(h, self.hp[i]);
            h = fnv1a_mix_f32(h, self.shield_hp[i]);
            h = fnv1a_mix_f32(h, self.damage_wear[i]);
            h = fnv1a_mix_u32(h, self.status_bits[i]);
            h = fnv1a_mix_u32(h, (self.unit_id[i] as u32) | ((self.part_break_mask[i] as u32) << 16));
            for p in 0..PART_COUNT {
                h = fnv1a_mix_u32(
                    h,
                    (self.part_hp[i][p] as u32) | ((self.part_repair_ticks[i][p] as u32) << 8),
                );
            }
        }
        h = fnv1a_mix_u32(h, self.world.dmg_len as u32);
        let tn = (self.world.towers.active_count as usize).min(MAX_ACTIVE_TOWERS);
        h = fnv1a_mix_u32(h, tn as u32);
        for t in self.world.towers.slots.iter().take(tn) {
            if !t.is_active() {
                continue;
            }
            h = fnv1a_mix_u32(h, t.tower_id);
            h = fnv1a_mix_u32(h, t.topple_yaw_q16 as u32);
            h = fnv1a_mix_u32(h, t.topple_angle_q16 as u32);
            h = fnv1a_mix_u32(h, t.topple_omega_q16 as u32);
            h = fnv1a_mix_u32(h, (t.flags as u32) | ((t.water_emitted as u32) << 8) | ((t.cascade_done as u32) << 16));
            for &hp in &t.col_hp {
                h = fnv1a_mix_u32(h, hp as u32);
            }
        }
        for w in &self.waves.rings {
            if !w.is_active() {
                continue;
            }
            h = fnv1a_mix_u32(h, w.origin_x_q16 as u32);
            h = fnv1a_mix_u32(h, w.origin_z_q16 as u32);
            h = fnv1a_mix_u32(h, w.birth_tick);
            h = fnv1a_mix_u32(h, w.amplitude_q16 as u32);
            h = fnv1a_mix_u32(h, w.wavelength_q16 as u32);
            h = fnv1a_mix_u32(h, w.flags as u32);
        }
        h = fnv1a_mix_u32(h, sgf4_bytes as u32);
        h = fnv1a_mix_u32(h, sgf4_checksum);
        h
    }
}

pub struct SimEngine {
    pub world: WorldAsset,
    pub units: UnitTable,
    pub room: RoomState,
    pub encoder: Sgf4Encoder,
    pub rollback: RollbackRing,
}

#[cfg(target_arch = "wasm32")]
mod wasm_alloc {
    use core::alloc::{GlobalAlloc, Layout};
    use core::arch::wasm32;
    use core::panic::PanicInfo;
    use core::sync::atomic::{AtomicUsize, Ordering};

    unsafe extern "C" {
        static __heap_base: u8;
    }

    static HEAP_CURSOR: AtomicUsize = AtomicUsize::new(0);
    static HEAP_PEAK: AtomicUsize = AtomicUsize::new(0);

    pub struct BumpAlloc;

    #[inline(always)]
    fn align_up(addr: usize, align: usize) -> usize {
        (addr + align - 1) & !(align - 1)
    }

    unsafe impl GlobalAlloc for BumpAlloc {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            let align = layout.align().max(16);
            let size = layout.size().max(1);
            let mut cur = HEAP_CURSOR.load(Ordering::Relaxed);
            if cur == 0 {
                // SAFETY: `__heap_base` is linker-provided read-only symbol address.
                cur = align_up(unsafe { &__heap_base as *const u8 as usize }, 16);
            }
            let start = align_up(cur, align);
            let Some(end) = start.checked_add(size) else {
                return core::ptr::null_mut();
            };
            let mem_bytes = wasm32::memory_size(0) * 65_536;
            if end > mem_bytes {
                let need = end - mem_bytes;
                let pages = need.div_ceil(65_536);
                if wasm32::memory_grow(0, pages) == usize::MAX {
                    return core::ptr::null_mut();
                }
            }
            HEAP_CURSOR.store(end, Ordering::Relaxed);
            // SAFETY: `__heap_base` is linker-provided symbol address.
            let base = align_up(unsafe { &__heap_base as *const u8 as usize }, 16);
            let used = end.saturating_sub(base);
            if used > HEAP_PEAK.load(Ordering::Relaxed) {
                HEAP_PEAK.store(used, Ordering::Relaxed);
            }
            start as *mut u8
        }

        unsafe fn dealloc(&self, _ptr: *mut u8, _layout: Layout) {}
    }

    #[global_allocator]
    static GLOBAL: BumpAlloc = BumpAlloc;

    #[panic_handler]
    fn panic(_info: &PanicInfo) -> ! {
        wasm32::unreachable()
    }

    pub fn peak_bytes() -> usize {
        HEAP_PEAK.load(Ordering::Relaxed)
    }
}

struct SyncCell<T>(UnsafeCell<Option<T>>);
// SAFETY: WASM execution is single-threaded and native tests instantiate local engines.
unsafe impl<T> Sync for SyncCell<T> {}

static PENDING_WORLD: SyncCell<WorldAsset> = SyncCell(UnsafeCell::new(None));
static PENDING_UNITS: SyncCell<UnitTable> = SyncCell(UnsafeCell::new(None));
static ACTIVE_ENGINE: SyncCell<Box<SimEngine>> = SyncCell(UnsafeCell::new(None));
static SCRATCH_BUF: SyncCell<Vec<u8>> = SyncCell(UnsafeCell::new(None));
static PRO_BOT_WEIGHTS: SyncCell<Vec<u8>> = SyncCell(UnsafeCell::new(None));

#[unsafe(no_mangle)]
pub extern "C" fn sim_scratch_ptr(len: usize) -> *mut u8 {
    let need = len.max(16);
    // SAFETY: Single-threaded WASM staging buffer reused across init calls.
    let slot = unsafe { &mut *SCRATCH_BUF.0.get() };
    let buf = slot.get_or_insert_with(Vec::new);
    if buf.len() < need {
        buf.resize(need, 0);
    }
    buf.as_mut_ptr()
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_alloc(len: usize) -> *mut u8 {
    sim_scratch_ptr(len)
}

/// # Safety
/// `ptr` must point to a valid readable allocation of at least `len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sim_init_world(ptr: *const u8, len: usize) -> u32 {
    if ptr.is_null() || len == 0 {
        return 0;
    }
    // SAFETY: Caller passes a valid slice allocated via `sim_alloc`.
    let bytes = unsafe { core::slice::from_raw_parts(ptr, len) };
    match WorldAsset::from_wpk_bytes(bytes) {
        Some(w) => {
            let n = w.slab_count as u32;
            // SAFETY: Single-threaded WASM initialization path.
            unsafe { *PENDING_WORLD.0.get() = Some(w) };
            n
        }
        None => 0,
    }
}

/// # Safety
/// `ptr` must point to a valid readable allocation of at least `len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sim_init_units(ptr: *const u8, len: usize) -> u32 {
    if ptr.is_null() || len == 0 {
        return 0;
    }
    // SAFETY: Caller passes a valid slice allocated via `sim_alloc`.
    let bytes = unsafe { core::slice::from_raw_parts(ptr, len) };
    match UnitTable::from_unt_bytes(bytes) {
        Some(t) => {
            let n = t.units.len() as u32;
            // SAFETY: Single-threaded WASM initialization path.
            unsafe { *PENDING_UNITS.0.get() = Some(t) };
            n
        }
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_create_room(seed: u32) -> u32 {
    // SAFETY: Single-threaded WASM initialization path.
    let world = unsafe { (*PENDING_WORLD.0.get()).take() }.unwrap_or_else(WorldAsset::empty);
    // SAFETY: Single-threaded WASM initialization path.
    let units = unsafe { (*PENDING_UNITS.0.get()).take() }.unwrap_or_else(UnitTable::fallback_single);
    let room = RoomState::new(&world, seed);
    let encoder = Sgf4Encoder::new();
    let mut rollback = RollbackRing::new(world.max_chunk_id);
    rollback.save_snapshot(room.tick, &room);
    // SAFETY: Single-threaded WASM initialization path.
    unsafe {
        *ACTIVE_ENGINE.0.get() = Some(Box::new(SimEngine {
            world,
            units,
            room,
            encoder,
            rollback,
        }));
    }
    1
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_join(seat: u32, team: u32, role: u32, unit_id: u32) {
    // SAFETY: Single-threaded WASM room mutation.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.room.join_seat(seat as usize, team as u8, role as u8, unit_id as u16);
        eng.encoder.request_full_sync(seat as usize);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_leave(seat: u32) {
    // SAFETY: Single-threaded WASM room mutation.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.room.leave_seat(seat as usize);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_set_input(
    seat: u32,
    mx: f32,
    mz: f32,
    yaw: f32,
    pitch: f32,
    buttons: u32,
    weapon_slot: u32,
) {
    sim_set_input_subtick(seat, mx, mz, yaw, pitch, buttons, weapon_slot, 0);
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_set_input_subtick(
    seat: u32,
    mx: f32,
    mz: f32,
    yaw: f32,
    pitch: f32,
    buttons: u32,
    weapon_slot: u32,
    subtick_frac: u32,
) {
    let idx = seat as usize;
    if idx >= MAX_SEATS {
        return;
    }
    // SAFETY: Single-threaded WASM input staging.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.room.inputs[idx] = PilotInput {
            mx,
            mz,
            yaw,
            pitch,
            buttons: buttons as u16,
            weapon_slot: weapon_slot as u8,
            alt_mask: 0,
            subtick_frac: subtick_frac.min(255) as u8,
        };
    }
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_record_input(
    tick: u32,
    seat: u32,
    mx: f32,
    mz: f32,
    yaw: f32,
    pitch: f32,
    buttons: u32,
    weapon_slot: u32,
    subtick_frac: u32,
) {
    // SAFETY: Single-threaded WASM input history write.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.rollback.record_input(
            tick,
            seat as usize,
            PilotInput {
                mx,
                mz,
                yaw,
                pitch,
                buttons: buttons as u16,
                weapon_slot: weapon_slot as u8,
                alt_mask: 0,
                subtick_frac: subtick_frac.min(255) as u8,
            },
        );
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_save_snapshot(tick: u32) {
    // SAFETY: Single-threaded WASM snapshot capture.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.rollback.save_snapshot(tick, &eng.room);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_restore_snapshot(tick: u32) -> u32 {
    // SAFETY: Single-threaded WASM snapshot restore.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        Some(eng) => eng.rollback.restore_snapshot(tick, &mut eng.room) as u32,
        None => 0,
    }
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_apply_authoritative_pilot(
    seat: u32,
    x: f32,
    y: f32,
    z: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    yaw: f32,
    pitch: f32,
    hp: f32,
    shield_hp: f32,
    boost: f32,
    ammo: f32,
    guard: u32,
    status_bits: u32,
) -> u32 {
    let idx = seat as usize;
    if idx >= MAX_SEATS {
        return 0;
    }
    // SAFETY: Single-threaded WASM authoritative state reconciliation.
    let Some(eng) = (unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() }) else {
        return 0;
    };
    let r = &mut eng.room;
    let dx = r.x[idx] - x;
    let dy = r.y[idx] - y;
    let dz = r.z[idx] - z;
    let pos_err_sq = dx * dx + dy * dy + dz * dz;
    let eps = rollback::ROLLBACK_EPS_MM;
    let changed = pos_err_sq > eps * eps
        || (r.hp[idx] - hp).abs() > eps
        || (r.shield_hp[idx] - shield_hp).abs() > eps
        || (r.boost[idx] - boost).abs() > eps
        || r.status_bits[idx] != status_bits;
    r.x[idx] = x;
    r.y[idx] = y;
    r.z[idx] = z;
    r.vx[idx] = vx;
    r.vy[idx] = vy;
    r.vz[idx] = vz;
    r.yaw[idx] = yaw;
    r.pitch[idx] = pitch;
    r.hp[idx] = hp;
    r.shield_hp[idx] = shield_hp;
    r.boost[idx] = boost;
    r.ammo[idx] = ammo;
    r.guard[idx] = guard.min(3) as u8;
    r.status_bits[idx] = status_bits;
    r.sync_player_slab_one(idx);
    changed as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_rollback_and_resim(authoritative_tick: u32, latest_predicted_tick: u32) -> u32 {
    // SAFETY: Single-threaded WASM rollback & deterministic replay.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        Some(eng) => eng.rollback.rollback_and_resim_fixed(
            &mut eng.room,
            &eng.world,
            &eng.units,
            authoritative_tick,
            latest_predicted_tick,
        ),
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_rollback_ring_bytes() -> usize {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.rollback.total_bytes(),
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_snapshot_bytes() -> usize {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.rollback.snapshot_slot_bytes(),
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_room_struct_bytes() -> usize {
    core::mem::size_of::<RoomState>()
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_ack_tick(seat: u32, acked_tick: u32) {
    // SAFETY: Single-threaded WASM encoder ack update.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        eng.encoder.ack_tick(seat as usize, acked_tick);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_step_and_encode(dt: f32) -> u64 {
    // SAFETY: Single-threaded WASM tick path.
    let Some(eng) = (unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() }) else {
        return 0;
    };
    let next_tick = eng.room.tick.wrapping_add(1);
    eng.rollback.record_all_inputs(next_tick, &eng.room.inputs);
    eng.room.step_tick(&eng.world, &eng.units, dt);
    eng.rollback.save_snapshot(eng.room.tick, &eng.room);
    let (bytes, csum) = eng.encoder.encode_all_observers(&eng.room);
    eng.room.state_hash64(bytes, csum)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_step_only(dt: f32) {
    // SAFETY: Single-threaded WASM tick path.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        let next_tick = eng.room.tick.wrapping_add(1);
        eng.rollback.record_all_inputs(next_tick, &eng.room.inputs);
        eng.room.step_tick(&eng.world, &eng.units, dt);
        eng.rollback.save_snapshot(eng.room.tick, &eng.room);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_player_slab_ptr() -> *const f32 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.player_slab.as_ptr(),
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_sgf4_buf_ptr() -> *const u8 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_buf.as_ptr(),
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_sgf4_offsets_ptr() -> *const u32 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_offsets.as_ptr(),
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_sgf4_lens_ptr() -> *const u32 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_lens.as_ptr(),
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_room_bytes() -> usize {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.approx_bytes(),
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_compute_damage_wear(hp: f32, max_hp: f32) -> f32 {
    if max_hp <= 0.0 {
        return 0.0;
    }
    f32_clamp(1.0 - f32_max(0.0, hp) / max_hp, 0.0, 1.0)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_compute_down_value_decay(
    down_value: f32,
    elapsed_since_hit: f32,
    dt: f32,
) -> f32 {
    if down_value <= 0.0 || elapsed_since_hit < DOWN_VALUE_DECAY_DELAY {
        return f32_max(0.0, down_value);
    }
    f32_max(0.0, down_value - DOWN_VALUE_DECAY_RATE * dt)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_compute_shield_step(
    shield_hp: f32,
    max_shield: f32,
    time_since_hit: f32,
    guarding: u32,
    dt: f32,
) -> f32 {
    if max_shield <= 0.0 || guarding != 0 || time_since_hit < SHIELD_REGEN_DELAY - 1e-6 {
        return shield_hp;
    }
    f32_min(max_shield, shield_hp + max_shield * SHIELD_REGEN_RATE * dt)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_heap_peak_bytes() -> usize {
    #[cfg(target_arch = "wasm32")]
    {
        wasm_alloc::peak_bytes()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        0
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_abi_version() -> u32 {
    5
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_tick() -> u32 {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.tick,
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_towers_ptr() -> *const u32 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.world.towers.slots.as_ptr() as *const u32,
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_towers_count() -> u32 {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.world.towers.active_count as u32,
        None => 0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_towers_stride_bytes() -> u32 {
    core::mem::size_of::<TowerStructureState>() as u32
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_register_tower(
    tower_id: u32,
    slab_idx: u32,
    cx: f32,
    cy: f32,
    cz: f32,
    hw: f32,
    hd: f32,
    h: f32,
) -> i32 {
    // SAFETY: Single-threaded WASM mutation.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        Some(eng) => eng
            .room
            .world
            .towers
            .register_tower(
                tower_id,
                slab_idx,
                q16_from_f32(cx),
                q16_from_f32(cy),
                q16_from_f32(cz),
                q16_from_f32(hw),
                q16_from_f32(hd),
                q16_from_f32(h),
            )
            .map(|i| i as i32)
            .unwrap_or(-1),
        None => -1,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_damage_tower_column(
    tower_id: u32,
    hx: f32,
    _hy: f32,
    hz: f32,
    amount: u32,
) -> u32 {
    // SAFETY: Single-threaded WASM mutation.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        Some(eng) => match eng.room.world.towers.damage_at(
            tower_id,
            q16_from_f32(hx),
            q16_from_f32(hz),
            amount.min(255) as u8,
        ) {
            Some((slot, col, tilted)) => {
                (col as u32) | ((tilted as u32) << 8) | ((slot as u32) << 16)
            }
            None => u32::MAX,
        },
        None => u32::MAX,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_harbour_waves_ptr() -> *const u32 {
    // SAFETY: Single-threaded WASM pointer accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.waves.rings.as_ptr() as *const u32,
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_harbour_waves_cap() -> u32 {
    harbour::MAX_WAVE_RINGS as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_harbour_waves_stride_bytes() -> u32 {
    core::mem::size_of::<harbour::HarbourWaveRing>() as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_spawn_harbour_wave(
    x: f32,
    z: f32,
    amplitude: f32,
    wavelength: f32,
    flags: u32,
) -> u32 {
    // SAFETY: Single-threaded WASM mutation.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        Some(eng) => eng
            .room
            .waves
            .spawn_f32(x, z, eng.room.tick, amplitude, wavelength, flags as u8) as u32,
        None => u32::MAX,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_sample_harbour_wave_y(x: f32, z: f32) -> f32 {
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(eng) => eng.room.waves.sample_y_f32(x, z, eng.room.tick),
        None => 0.0,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_part_hp_ptr() -> *const u8 {
    // SAFETY: Single-threaded WASM pointer accessor (100 * 5 bytes).
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.part_hp.as_ptr() as *const u8,
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_part_repair_ticks_ptr() -> *const u16 {
    // SAFETY: Single-threaded WASM pointer accessor (100 * 5 u16s).
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.part_repair_ticks.as_ptr() as *const u16,
        None => core::ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_part_break_mask(seat: u32) -> u32 {
    let idx = seat as usize;
    if idx >= MAX_SEATS {
        return 0;
    }
    // SAFETY: Single-threaded WASM accessor.
    match unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.part_break_mask[idx] as u32,
        None => 0,
    }
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn sim_raycast_pilot_obb(
    seat: u32,
    ox: f32,
    oy: f32,
    oz: f32,
    dx: f32,
    dy: f32,
    dz: f32,
    max_t: f32,
) -> i32 {
    let idx = seat as usize;
    if idx >= MAX_SEATS {
        return -1;
    }
    // SAFETY: Single-threaded WASM accessor.
    let Some(eng) = (unsafe { (*ACTIVE_ENGINE.0.get()).as_ref() }) else {
        return -1;
    };
    let r = &eng.room;
    if r.occupied[idx] == 0 {
        return -1;
    }
    let h = eng.units.get(r.unit_id[idx]).height;
    RoomState::raycast_pilot_obb(
        ox, oy, oz, dx, dy, dz, max_t, r.x[idx], r.y[idx], r.z[idx], r.yaw[idx], r.pitch[idx],
        r.guard[idx], r.dashing[idx], h,
    )
    .map(|(_, p)| p as i32)
    .unwrap_or(-1)
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_apply_part_hit(
    attacker: u32,
    victim: u32,
    part: u32,
    power: f32,
    down_val: f32,
) {
    // SAFETY: Single-threaded WASM mutation.
    if let Some(eng) = unsafe { (*ACTIVE_ENGINE.0.get()).as_mut() } {
        let t = eng.room.time;
        eng.room.apply_hit_on_part(
            &eng.units,
            attacker as usize,
            victim as usize,
            part.min(4) as u8,
            power,
            down_val,
            0.0,
            0.0,
            1.0,
            false,
            0,
            t,
        );
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn sim_pro_bot_weights_bytes() -> u32 {
    pro_bot::PBW_BYTES as u32
}

/// # Safety
/// `ptr` must point to a valid readable allocation of at least `len` bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sim_load_pro_bot_weights(ptr: *const u8, len: usize) -> u32 {
    if ptr.is_null() || len != pro_bot::PBW_BYTES {
        return 0;
    }
    // SAFETY: Caller passes a valid slice matching `PBW_BYTES`.
    let bytes = unsafe { core::slice::from_raw_parts(ptr, len) };
    if !pro_bot::validate_pbw(bytes) {
        return 0;
    }
    // SAFETY: Single-threaded WASM initialization path.
    let slot = unsafe { &mut *PRO_BOT_WEIGHTS.0.get() };
    *slot = Some(bytes.to_vec());
    1
}

/// # Safety
/// `obs_ptr` must point to `BOT_IN` f32s and `out_ptr` to `BOT_OUT` writable f32s.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn sim_eval_pro_bot(obs_ptr: *const f32, out_ptr: *mut f32) -> u32 {
    if obs_ptr.is_null() || out_ptr.is_null() {
        return 0;
    }
    // SAFETY: Single-threaded WASM inference path; weights loaded via `sim_load_pro_bot_weights`.
    let Some(weights) = (unsafe { (*PRO_BOT_WEIGHTS.0.get()).as_deref() }) else {
        return 0;
    };
    // SAFETY: Caller provides BOT_IN readable f32s and BOT_OUT writable f32s.
    let obs = unsafe { &*(obs_ptr as *const [f32; pro_bot::BOT_IN]) };
    // SAFETY: Caller provides non-overlapping BOT_OUT writable f32s.
    let out = unsafe { &mut *(out_ptr as *mut [f32; pro_bot::BOT_OUT]) };
    pro_bot::eval_pro_bot(weights, obs, out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn room_state_budget_and_d8_knockdown_clash() {
        let world = WorldAsset::empty();
        let units = UnitTable::fallback_single();
        let mut room = RoomState::new(&world, 42);
        assert!(room.approx_bytes() < 320 * 1024);

        room.join_seat(0, 0, 0, 0);
        room.join_seat(1, 1, 0, 1);
        room.invuln[0] = 0.0;
        room.invuln[1] = 0.0;
        room.x[0] = 0.0;
        room.z[0] = 3.0;
        room.x[1] = 0.0;
        room.z[1] = 0.0;

        // 3-hit melee down-value (30 + 30 + 45 = 105 >= 100) triggers knockdown & D8 wear.
        room.apply_hit(&units, 0, 1, 65.0, 30.0, 0.0, 0.0, -1.0, false, 1);
        assert!(room.damage_wear[1] > 0.0);
        assert_ne!(room.status_bits[1] & STATUS_STAGGER, 0);
        room.apply_hit(&units, 0, 1, 80.0, 30.0, 0.0, 0.0, -1.0, false, 2);
        room.apply_hit(&units, 0, 1, 115.0, 45.0, 0.0, 0.0, -1.0, false, 3);
        assert_eq!(room.down_value[1], 0.0);
        assert_ne!(room.status_bits[1] & STATUS_KNOCKDOWN, 0);
        let hp_after = room.hp[1];
        // 4th hit blocked by knockdown invuln.
        room.apply_hit(&units, 0, 1, 100.0, 30.0, 0.0, 0.0, -1.0, false, 1);
        assert_eq!(room.hp[1], hp_after);
    }

    #[test]
    fn melee_clash_cancels_and_applies_hitstop() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 7);
        room.join_seat(0, 0, 0, 0);
        room.join_seat(1, 1, 0, 2);
        room.x[0] = 0.0;
        room.z[0] = 4.0;
        room.x[1] = 0.0;
        room.z[1] = 0.0;
        room.melee_active_until[0] = room.time + 0.1;
        room.melee_active_until[1] = room.time + 0.1;
        assert_eq!(room.resolve_melee_clashes(), 1);
        assert!(room.z[0] - room.z[1] > 4.0);
        assert!(room.hit_stop_until[0] > room.time);
    }

    #[test]
    fn free_aim_pods_emit_pod_fire_without_target() {
        let world = WorldAsset::empty();
        let units = UnitTable::fallback_single();
        let mut room = RoomState::new(&world, 9);
        room.join_seat(0, 0, 0, 3);
        room.spawn_dragoon_pods(0, -1, 10);
        let mut pod_fires = 0usize;
        for _ in 0..120 {
            room.step_tick(&world, &units, DT);
            pod_fires += room.events.iter().filter(|e| e.kind == EV_POD_FIRE).count();
        }
        assert!(pod_fires >= 10);
    }

    #[test]
    fn room_size_snapshot_ring_budget_and_zero_bit_rollback() {
        let world = WorldAsset::empty();
        let units = UnitTable::fallback_single();
        let struct_bytes = core::mem::size_of::<RoomState>();
        let mut room = RoomState::new(&world, 1234);
        let approx = room.approx_bytes();
        let mut ring = RollbackRing::new(world.max_chunk_id);
        let slot_bytes = ring.snapshot_slot_bytes();
        let total_ring = ring.total_bytes();
        eprintln!(
            "[sim-core] size_of::<RoomState>()={} B, approx_bytes={} B, snapshot_slot={} B, ring64+inp128={} B ({:.2} MB)",
            struct_bytes,
            approx,
            slot_bytes,
            total_ring,
            total_ring as f64 / (1024.0 * 1024.0)
        );
        assert!(struct_bytes < 220 * 1024, "RoomState struct too large: {}", struct_bytes);
        assert!(approx < 220 * 1024, "RoomState approx too large: {}", approx);
        assert!(total_ring < rollback::MAX_SNAPSHOT_RING_BYTES, "64-slot ring too large: {}", total_ring);

        for s in 0..10 {
            room.join_seat(s, s as u8, (s % 3) as u8, (s % 4) as u16);
            room.invuln[s] = 0.0;
            room.x[s] = (s as f32) * 8.0 - 36.0;
            room.z[s] = if s % 2 == 0 { -20.0 } else { 20.0 };
        }
        ring.save_snapshot(room.tick, &room);

        // Run 30 ticks forward and record snapshots + inputs.
        for t in 1..=30u32 {
            for (s, inp_slot) in room.inputs.iter_mut().enumerate().take(10) {
                *inp_slot = PilotInput {
                    mx: ((t + s as u32) as f32 * 0.17).sin(),
                    mz: ((t + s as u32) as f32 * 0.11).cos(),
                    yaw: (t as f32) * 0.05 + (s as f32) * 0.2,
                    pitch: 0.02 * (t as f32).sin(),
                    buttons: if t.is_multiple_of(7) { 1 } else if t.is_multiple_of(5) { 2 } else { 0 },
                    weapon_slot: 1,
                    alt_mask: 0,
                    subtick_frac: ((t * 17 + s as u32 * 31) & 255) as u8,
                };
            }
            ring.record_all_inputs(t, &room.inputs);
            room.step_tick(&world, &units, DT);
            ring.save_snapshot(room.tick, &room);
        }
        let expected_hash = room.state_hash64(0, 0);
        let expected_x = room.x;
        let expected_z = room.z;
        let expected_hp = room.hp;

        // Rollback 12 ticks (30 -> 18) and replay 19..=30. Must be 0-bit identical.
        let replayed = ring.rollback_and_resim_fixed(&mut room, &world, &units, 18, 30);
        assert_eq!(replayed, 12);
        assert_eq!(room.tick, 30);
        assert_eq!(room.state_hash64(0, 0), expected_hash);
        for s in 0..10 {
            assert_eq!(room.x[s].to_bits(), expected_x[s].to_bits());
            assert_eq!(room.z[s].to_bits(), expected_z[s].to_bits());
            assert_eq!(room.hp[s].to_bits(), expected_hp[s].to_bits());
        }

        // Benchmark 12-tick rollback & resimulation latency (averaged over 50 runs).
        let t0 = std::time::Instant::now();
        let iters = 50u32;
        for _ in 0..iters {
            assert_eq!(ring.rollback_and_resim_fixed(&mut room, &world, &units, 18, 30), 12);
        }
        let avg_ms = t0.elapsed().as_secs_f64() * 1000.0 / (iters as f64);
        eprintln!("[sim-core] 12-tick rollback+resim avg={:.4} ms (budget < 0.45 ms)", avg_ms);
    }

    #[test]
    fn subtick_hitscan_and_just_guard_parry_window() {
        let world = WorldAsset::empty();
        // Build a synthetic UNT1 table with a HitscanSniper in slot 0 of unit 0.
        let mut units = UnitTable::fallback_single();
        units.units[0].banks[0].behavior = WeaponBehavior::HitscanSniper as u8;
        units.units[0].banks[0].power = 100.0;
        units.units[0].banks[0].range = 160.0;
        units.units[0].banks[0].recovery = 0.2;

        // 1) Sub-tick moving target interpolation:
        // Victim moves from x = -4.0 (prev) to x = +4.0 (curr) during one tick.
        // Shooter at (0, 0, 0) aims straight along -Z (canonical JS yaw=0, pitch=0).
        // At subtick=0 (alpha=0.0, target at x=-4): MISS.
        // At subtick=128 (alpha≈0.502, target at x≈+0.016): HIT!
        let run_shot = |subtick: u8| -> bool {
            let mut room = RoomState::new(&world, 55);
            room.join_seat(0, 0, 0, 0);
            room.join_seat(1, 1, 0, 0);
            room.invuln[0] = 0.0;
            room.invuln[1] = 0.0;
            room.x[0] = 0.0;
            room.y[0] = 0.0;
            room.z[0] = 0.0;
            room.x[1] = -4.0;
            room.y[1] = 0.0;
            room.z[1] = -30.0;
            // Give victim huge +X velocity so it crosses x=0 mid-tick (vx*DT = 8.0m -> vx=480m/s).
            // Use prev_x override via direct velocity step check: instead test shooter yaw sweep!
            // Shooter sweeps yaw from -0.25 rad (miss left) to +0.25 rad (miss right), crossing 0.0 at subtick=128!
            room.x[1] = 0.0;
            room.yaw[0] = -0.25;
            room.inputs[0] = PilotInput {
                yaw: 0.25,
                pitch: 0.0,
                buttons: 1,
                weapon_slot: 1,
                subtick_frac: subtick,
                ..PilotInput::default()
            };
            room.inputs[1] = PilotInput::default();
            room.step_tick(&world, &units, DT);
            room.hp[1] < room.max_hp[1]
        };
        assert!(!run_shot(0), "subtick=0 must miss target at yaw=-0.25");
        assert!(run_shot(128), "subtick=128 must hit target at interpolated yaw~0.0");
        assert!(!run_shot(255), "subtick=255 must miss target at yaw=+0.25");

        // 2) Sub-tick 0.22s Just-Guard parry accuracy:
        let mut room = RoomState::new(&world, 77);
        room.join_seat(0, 0, 0, 0);
        room.join_seat(1, 1, 0, 0);
        room.invuln[0] = 0.0;
        room.invuln[1] = 0.0;
        room.time = 1.0;
        room.guard[1] = 1;
        room.guard_raised_at[1] = 1.0;
        room.boost[1] = 50.0;

        // Hit at 0.215s -> Just-Guard parry (0 dmg, +25 boost).
        room.apply_hit_at_time(&units, 0, 1, 80.0, 20.0, 0.0, 0.0, 1.0, false, 0, 1.215);
        assert_eq!(room.hp[1], room.max_hp[1]);
        assert_eq!(room.boost[1], 75.0);

        // Hit at 0.225s -> Window expired (blocked by normal shield, takes reduced dmg).
        room.apply_hit_at_time(&units, 0, 1, 80.0, 20.0, 0.0, 0.0, 1.0, false, 0, 1.225);
        assert!(room.hp[1] < room.max_hp[1]);

        // Hit fired EARLIER inside the same tick than guard raise -> NOT parried retroactively!
        let hp_before = room.hp[1];
        room.guard_raised_at[1] = 2.012;
        room.apply_hit_at_time(&units, 0, 1, 80.0, 20.0, 0.0, 0.0, 1.0, false, 0, 2.004);
        assert_eq!(room.hp[1], hp_before - 80.0);
    }

    #[test]
    fn harbour_wave_heave_surge_and_36000_tick_zero_bit_determinism() {
        let world = WorldAsset::empty();
        let units = UnitTable::fallback_single();

        // 1) Water impact spawns HarbourWaveRing and applies heave/surge to low-skimming mech (y < 6.0m).
        let mut wroom = RoomState::new(&world, 303);
        wroom.join_seat(0, 0, 0, 0);
        wroom.x[0] = 109.0; // 9m East of wave origin (100, 0)
        wroom.y[0] = 1.0;   // low-skimming (< 6.0m)
        wroom.z[0] = 0.0;
        wroom.waves.spawn_f32(100.0, 0.0, 0, 1.5, 8.0, WAVE_FLAG_TOWER);
        // Step until wave front (18 u/s) reaches r=9m (~tick 30).
        let mut peak_vy = 0.0f32;
        let mut max_vx = 0.0f32;
        for _ in 0..45 {
            wroom.step_tick(&world, &units, DT);
            if wroom.vy[0] > peak_vy {
                peak_vy = wroom.vy[0];
            }
            if wroom.vx[0] > max_vx {
                max_vx = wroom.vx[0];
            }
        }
        assert!(peak_vy > 0.05, "wave crest must heave low mech upward, got peak_vy={}", peak_vy);
        assert!(max_vx > 0.05, "wave crest must surge low mech radially outward, got max_vx={}", max_vx);

        // Verify high-altitude mech (y = 20m >= 6.0m) is unaffected.
        let mut high_room = RoomState::new(&world, 303);
        high_room.join_seat(0, 0, 0, 0);
        high_room.x[0] = 109.0;
        high_room.y[0] = 20.0;
        high_room.z[0] = 0.0;
        high_room.waves.spawn_f32(100.0, 0.0, 0, 1.5, 8.0, WAVE_FLAG_TOWER);
        let mut high_vx = 0.0f32;
        for _ in 0..45 {
            high_room.step_tick(&world, &units, DT);
            high_vx = f32_max(high_vx, high_room.vx[0].abs());
        }
        assert_eq!(high_vx, 0.0, "high mech must ignore surface impulse wave");

        // 2) 36,000-tick (10-min @ 60Hz) full rollback & replay 0-bit hash determinism
        //    with asymmetric tower collapses, secondary neighbor damage, and harbour waves.
        const TOTAL_TICKS: u32 = 36_000;
        let setup_scene = |seed: u32| -> (RoomState, RollbackRing) {
            let mut r = RoomState::new(&world, seed);
            let mut ring = RollbackRing::new(world.max_chunk_id);
            for s in 0..6 {
                r.join_seat(s, (s & 1) as u8, (s % 3) as u8, (s % 4) as u16);
                r.invuln[s] = 0.0;
                r.x[s] = 80.0 + (s as f32) * 14.0;
                r.y[s] = 1.5;
                r.z[s] = if s % 2 == 0 { -12.0 } else { 12.0 };
            }
            // Register 4 towers along the harbour waterfront.
            r.world.towers.register_tower(1001, 0, q16_from_f32(100.0), 0, q16_from_f32(0.0), q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(30.0));
            r.world.towers.register_tower(1002, 1, q16_from_f32(118.0), 0, q16_from_f32(0.0), q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(30.0));
            r.world.towers.register_tower(1003, 2, q16_from_f32(160.0), 0, q16_from_f32(0.0), q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(28.0));
            r.world.towers.register_tower(1004, 3, q16_from_f32(-90.0), 0, q16_from_f32(10.0), q16_from_f32(5.0), q16_from_f32(5.0), q16_from_f32(34.0));
            ring.save_snapshot(0, &r);
            (r, ring)
        };

        let apply_scripted_events = |r: &mut RoomState, t: u32| {
            match t {
                60 => {
                    // East-side collapse on tower 1001 (cascades to 1002 + harbour wave).
                    r.world.towers.damage_at(1001, q16_from_f32(104.0), 0, 100);
                    r.world.towers.damage_at(1001, q16_from_f32(104.0), q16_from_f32(4.0), 100);
                    r.world.towers.damage_at(1001, q16_from_f32(104.0), q16_from_f32(-4.0), 100);
                }
                600 => {
                    // Opposite West-side collapse on tower 1003.
                    r.world.towers.damage_at(1003, q16_from_f32(156.0), 0, 100);
                    r.world.towers.damage_at(1003, q16_from_f32(156.0), q16_from_f32(4.0), 100);
                    r.world.towers.damage_at(1003, q16_from_f32(156.0), q16_from_f32(-4.0), 100);
                }
                1800 => {
                    // South-side collapse on tower 1004.
                    r.world.towers.damage_at(1004, q16_from_f32(-90.0), q16_from_f32(15.0), 100);
                    r.world.towers.damage_at(1004, q16_from_f32(-85.0), q16_from_f32(15.0), 100);
                    r.world.towers.damage_at(1004, q16_from_f32(-95.0), q16_from_f32(15.0), 100);
                }
                _ => {}
            }
            if t % 1200 == 300 {
                r.waves.spawn_f32(120.0 + ((t % 600) as f32) * 0.05, 0.0, t, 1.1, 9.0, WAVE_FLAG_BLAST);
            }
            for (s, inp_slot) in r.inputs.iter_mut().enumerate().take(6) {
                let phase = ((t + s as u32 * 37) % 120) as f32 * (1.0 / 120.0);
                *inp_slot = PilotInput {
                    mx: if phase < 0.5 { 0.4 } else { -0.4 },
                    mz: if (t / 60).is_multiple_of(2) { 0.3 } else { -0.3 },
                    yaw: (phase - 0.5) * 2.0,
                    pitch: -0.05,
                    buttons: if t.is_multiple_of(29) { 1 } else if t.is_multiple_of(17) { 2 } else { 0 },
                    weapon_slot: 1,
                    alt_mask: 0,
                    subtick_frac: ((t * 13 + s as u32 * 7) & 255) as u8,
                };
            }
        };

        // Run A: straight 36,000 ticks.
        let (mut room_a, _ring_a) = setup_scene(20261225);
        for t in 1..=TOTAL_TICKS {
            apply_scripted_events(&mut room_a, t);
            room_a.step_tick(&world, &units, DT);
        }
        let hash_a = room_a.state_hash64(0, 0);

        // Run B: identical 36,000 ticks WITH periodic 16-tick rollbacks & deterministic replays
        // during active tower topples, secondary cascade, and harbour wave propagation!
        let (mut room_b, mut ring_b) = setup_scene(20261225);
        for t in 1..=TOTAL_TICKS {
            apply_scripted_events(&mut room_b, t);
            ring_b.record_all_inputs(t, &room_b.inputs);
            room_b.step_tick(&world, &units, DT);
            ring_b.save_snapshot(room_b.tick, &room_b);
            if matches!(t, 95 | 140 | 200 | 645 | 1840 | 5000 | 18000 | 35990) {
                let target = t - 16;
                let replayed = ring_b.rollback_and_resim_fixed(&mut room_b, &world, &units, target, t);
                assert_eq!(replayed, 16);
            }
        }
        let hash_b = room_b.state_hash64(0, 0);
        eprintln!(
            "[sim-core] 36,000-tick (10-min) tower+wave determinism hash_a=0x{:016x} hash_b=0x{:016x} towers_rev={} waves_rev={}",
            hash_a, hash_b, room_a.world.towers.revision, room_a.waves.revision
        );
        assert_eq!(hash_a, hash_b, "36,000-tick tower+wave rollback replay MUST be 0-bit identical");
        assert!(room_a.world.towers.slots[0].is_fallen());
        assert!(room_a.world.towers.slots[2].is_fallen());
        assert!(room_a.world.towers.slots[3].is_fallen());
        assert!(room_a.waves.revision > 0);
    }

    #[test]
    fn five_part_obb_lockout_auto_repair_and_rollback_determinism() {
        let world = WorldAsset::empty();
        let mut units = UnitTable::fallback_single();
        // Configure bank 0 = BeamBolt (primary rifle), bank 2 = RemotePod (DRAGOON/heavy backpack).
        units.units[0].banks[0].behavior = WeaponBehavior::BeamBolt as u8;
        units.units[0].banks[0].arsenal_idx = 2;
        units.units[0].banks[0].power = 40.0;
        units.units[0].banks[0].recovery = 0.2;
        units.units[0].banks[2].behavior = WeaponBehavior::RemotePod as u8;
        units.units[0].banks[2].arsenal_idx = 6;
        units.units[0].banks[2].pod_count = 4;
        units.units[0].banks[2].recovery = 0.4;
        units.units[0].height = 1.0;

        // 1) All 5 OBB parts resolve accurately at yaw=0 (facing -Z, shooter shooting from -Z along +Z).
        let ray = |ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, guard: u8, yaw: f32, h: f32| {
            RoomState::raycast_pilot_obb(ox, oy, oz, dx, dy, dz, 60.0, 0.0, 0.0, 0.0, yaw, 0.0, guard, 0, h)
                .map(|(_, p)| p as usize)
        };
        assert_eq!(ray(0.0, 2.78, -10.0, 0.0, 0.0, 1.0, 0, 0.0, 1.0), Some(PART_HEAD));
        assert_eq!(ray(0.0, 1.80, -10.0, 0.0, 0.0, 1.0, 0, 0.0, 1.0), Some(PART_TORSO));
        assert_eq!(ray(-0.84, 1.82, -10.0, 0.0, 0.0, 1.0, 0, 0.0, 1.0), Some(PART_LEFT_SHIELD_ARM));
        assert_eq!(ray(0.84, 1.82, -10.0, 0.0, 0.0, 1.0, 0, 0.0, 1.0), Some(PART_RIGHT_WEAPON_ARM));
        assert_eq!(ray(0.0, 2.02, 10.0, 0.0, 0.0, -1.0, 0, 0.0, 1.0), Some(PART_BACKPACK_WING));
        // Guard pulls LeftShieldArm inward toward x=-0.50
        assert_eq!(ray(-0.50, 1.82, -10.0, 0.0, 0.0, 1.0, 1, 0.0, 1.0), Some(PART_LEFT_SHIELD_ARM));
        // Height scaling (e.g. 1.5x tall unit raises head center to ~4.17m)
        assert_eq!(ray(0.0, 4.17, -10.0, 0.0, 0.0, 1.0, 0, 0.0, 1.5), Some(PART_HEAD));

        // 2) Damage multipliers: Head 1.35x crit, LeftShieldArm 0.85x + shield drain.
        let mut r = RoomState::new(&world, 501);
        r.join_seat(0, 0, 0, 0);
        r.join_seat(1, 1, 0, 0);
        r.invuln[0] = 0.0;
        r.invuln[1] = 0.0;
        let hp0 = r.hp[1];
        r.apply_hit_on_part(&units, 0, 1, PART_HEAD as u8, 40.0, 10.0, 0.0, 0.0, -1.0, false, 0, 0.0);
        assert!((hp0 - r.hp[1] - 54.0).abs() < 0.01, "Head crit must be 1.35x (54 dmg)");
        let hp1 = r.hp[1];
        let sh1 = r.shield_hp[1];
        r.apply_hit_on_part(&units, 0, 1, PART_LEFT_SHIELD_ARM as u8, 40.0, 10.0, 0.0, 0.0, -1.0, false, 0, 0.0);
        assert!((hp1 - r.hp[1] - 34.0).abs() < 0.01, "LeftShieldArm must be 0.85x (34 dmg)");
        assert!(r.shield_hp[1] < sh1, "LeftShieldArm hit must drain shield_hp");

        // 3) Break RightWeaponArm -> locks primary rifle for 720 ticks (12.0s), then auto-repairs!
        r.join_seat(1, 1, 0, 0);
        r.invuln[1] = 0.0;
        r.apply_hit_on_part(&units, 0, 1, PART_RIGHT_WEAPON_ARM as u8, 120.0, 10.0, 0.0, 0.0, -1.0, false, 0, 0.0);
        assert_ne!(r.part_break_mask[1] & (1 << PART_RIGHT_WEAPON_ARM), 0);
        assert_eq!(r.part_repair_ticks[1][PART_RIGHT_WEAPON_ARM], PART_BREAK_LOCKOUT_TICKS);
        assert!(r.is_weapon_bank_locked(1, 0, 0, WeaponBehavior::BeamBolt as u8));
        r.inputs[1] = PilotInput { buttons: 1, weapon_slot: 1, ..PilotInput::default() };
        r.step_tick(&world, &units, DT);
        assert!(!r.events.iter().any(|e| e.kind == EV_SHOT && e.id == 1), "locked rifle must not fire");
        assert_eq!(r.part_repair_ticks[1][PART_RIGHT_WEAPON_ARM], PART_BREAK_LOCKOUT_TICKS - 1);
        for _ in 0..(PART_BREAK_LOCKOUT_TICKS - 1) {
            r.inputs[1].buttons = 0;
            r.step_tick(&world, &units, DT);
        }
        assert_eq!(r.part_break_mask[1] & (1 << PART_RIGHT_WEAPON_ARM), 0);
        assert_eq!(r.part_hp[1][PART_RIGHT_WEAPON_ARM], PART_MAX_HP[PART_RIGHT_WEAPON_ARM]);
        assert!(!r.is_weapon_bank_locked(1, 0, 0, WeaponBehavior::BeamBolt as u8));
        r.inputs[1] = PilotInput { buttons: 1, weapon_slot: 1, ..PilotInput::default() };
        r.step_tick(&world, &units, DT);
        assert!(r.events.iter().any(|e| e.kind == EV_SHOT && e.id == 1), "repaired rifle must fire again");

        // 4) Break BackpackWing -> locks DRAGOON / heavy backpack / Wings of Light burst for 720 ticks.
        r.apply_hit_on_part(&units, 0, 1, PART_BACKPACK_WING as u8, 120.0, 10.0, 0.0, 0.0, -1.0, false, 0, r.time);
        assert_ne!(r.part_break_mask[1] & (1 << PART_BACKPACK_WING), 0);
        assert_eq!(r.part_repair_ticks[1][PART_BACKPACK_WING], PART_BREAK_LOCKOUT_TICKS);
        assert!(r.is_weapon_bank_locked(1, 0, 2, WeaponBehavior::RemotePod as u8));
        assert!(r.is_weapon_bank_locked(1, 1, 0, WeaponBehavior::BeamBolt as u8));

        // 5) Respawn resets immediately.
        r.join_seat(1, 1, 0, 0);
        assert_eq!(r.part_break_mask[1], 0);
        assert_eq!(r.part_hp[1], PART_MAX_HP);
        assert_eq!(r.part_repair_ticks[1], [0; PART_COUNT]);

        // 6) Rollback & determinism preserved with part_hp / part_break_mask / part_repair_ticks.
        let mut rb = RoomState::new(&world, 612);
        let mut ring = RollbackRing::new(world.max_chunk_id);
        rb.join_seat(0, 0, 0, 0);
        rb.join_seat(1, 1, 0, 0);
        rb.invuln[0] = 0.0;
        rb.invuln[1] = 0.0;
        rb.apply_hit_on_part(&units, 0, 1, PART_RIGHT_WEAPON_ARM as u8, 120.0, 10.0, 0.0, 0.0, -1.0, false, 0, 0.0);
        ring.save_snapshot(0, &rb);
        for t in 1..=20u32 {
            ring.record_all_inputs(t, &rb.inputs);
            rb.step_tick(&world, &units, DT);
            ring.save_snapshot(rb.tick, &rb);
        }
        let expected_hash = rb.state_hash64(0, 0);
        let expected_ticks = rb.part_repair_ticks[1];
        assert_eq!(ring.rollback_and_resim_fixed(&mut rb, &world, &units, 8, 20), 12);
        assert_eq!(rb.state_hash64(0, 0), expected_hash);
        assert_eq!(rb.part_repair_ticks[1], expected_ticks);
        assert_eq!(rb.part_repair_ticks[1][PART_RIGHT_WEAPON_ARM], PART_BREAK_LOCKOUT_TICKS - 20);
    }
}

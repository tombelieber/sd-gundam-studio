// Pre-allocated 64-slot RoomState snapshot ring & 128-tick PilotInput command history.
// Strictly zero heap allocations after construction (critical for wasm32 BumpAlloc).

use alloc::vec;
use alloc::vec::Vec;
use world_core::{WorldAsset, WorldState};

use crate::harbour::HarbourWavePool;
use crate::unit_table::UnitTable;
use crate::{DT, LAG_HISTORY_CAP, MAX_PODS, MAX_PROJ, MAX_SEATS, PilotInput, RoomState};

pub const SNAPSHOT_RING_CAP: usize = 64;
pub const SNAPSHOT_RING_MASK: usize = SNAPSHOT_RING_CAP - 1;
pub const INPUT_RING_CAP: usize = 128;
pub const INPUT_RING_MASK: usize = INPUT_RING_CAP - 1;
pub const ROLLBACK_EPS_MM: f32 = 0.002; // 2 mm fixed-point reconciliation threshold
pub const MAX_SNAPSHOT_RING_BYTES: usize = 14 * 1024 * 1024;

pub struct RoomSnapshot {
    pub has_value: bool,
    pub valid_tick: u32,

    pub time: f32,
    pub tick: u32,
    pub rng_state: u32,
    pub simd_probe_acc: u64,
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
    pub part_hp: [[u8; 5]; MAX_SEATS],
    pub part_repair_ticks: [[u16; 5]; MAX_SEATS],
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
    pub inputs: [PilotInput; MAX_SEATS],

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
}

impl RoomSnapshot {
    pub fn new(max_chunk_id: u32) -> Self {
        let lag_len = MAX_SEATS * LAG_HISTORY_CAP;
        Self {
            has_value: false,
            valid_tick: 0,
            time: 0.0,
            tick: 0,
            rng_state: 0,
            simd_probe_acc: 0,
            world: WorldState::new(max_chunk_id),
            waves: HarbourWavePool::new(),

            occupied: [0; MAX_SEATS],
            team: [0; MAX_SEATS],
            role: [0; MAX_SEATS],
            unit_id: [0; MAX_SEATS],
            weapon: [0; MAX_SEATS],
            form: [0; MAX_SEATS],
            guard: [0; MAX_SEATS],
            dashing: [0; MAX_SEATS],
            target: [-1; MAX_SEATS],
            part_break_mask: [0; MAX_SEATS],
            part_hp: [crate::PART_MAX_HP; MAX_SEATS],
            part_repair_ticks: [[0; 5]; MAX_SEATS],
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
            max_hp: [0.0; MAX_SEATS],
            shield_hp: [0.0; MAX_SEATS],
            max_shield_hp: [0.0; MAX_SEATS],
            shield_cd_until: [0.0; MAX_SEATS],
            last_shield_hit_at: [-100.0; MAX_SEATS],
            guard_raised_at: [-100.0; MAX_SEATS],
            last_scoped_at: [-100.0; MAX_SEATS],
            boost: [0.0; MAX_SEATS],
            ammo: [0.0; MAX_SEATS],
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
            inputs: [PilotInput::default(); MAX_SEATS],

            lag_head: 0,
            lag_x: vec![0.0; lag_len],
            lag_y: vec![0.0; lag_len],
            lag_z: vec![0.0; lag_len],
            lag_yaw: vec![0.0; lag_len],

            proj_active: [0; MAX_PROJ],
            proj_owner: [0; MAX_PROJ],
            proj_weapon: [0; MAX_PROJ],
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
        }
    }

    pub fn approx_bytes(&self) -> usize {
        core::mem::size_of::<RoomSnapshot>()
            + self.world.approx_bytes()
            + (self.lag_x.len() + self.lag_y.len() + self.lag_z.len() + self.lag_yaw.len()) * 4
    }

    #[inline]
    pub fn capture_from(&mut self, tick: u32, r: &RoomState) {
        self.has_value = true;
        self.valid_tick = tick;
        self.time = r.time;
        self.tick = r.tick;
        self.rng_state = r.rng.state;
        self.simd_probe_acc = r.simd_probe_acc;
        self.world.copy_from(&r.world);
        self.waves.copy_from(&r.waves);

        self.occupied = r.occupied;
        self.team = r.team;
        self.role = r.role;
        self.unit_id = r.unit_id;
        self.weapon = r.weapon;
        self.form = r.form;
        self.guard = r.guard;
        self.dashing = r.dashing;
        self.target = r.target;
        self.part_break_mask = r.part_break_mask;
        self.part_hp = r.part_hp;
        self.part_repair_ticks = r.part_repair_ticks;
        self.combo = r.combo;
        self.scoping = r.scoping;
        self.pending_unit = r.pending_unit;
        self.has_pending_unit = r.has_pending_unit;

        self.x = r.x;
        self.y = r.y;
        self.z = r.z;
        self.vx = r.vx;
        self.vy = r.vy;
        self.vz = r.vz;
        self.yaw = r.yaw;
        self.pitch = r.pitch;
        self.prev_x = r.prev_x;
        self.prev_y = r.prev_y;
        self.prev_z = r.prev_z;
        self.prev_yaw = r.prev_yaw;
        self.prev_pitch = r.prev_pitch;

        self.hp = r.hp;
        self.max_hp = r.max_hp;
        self.shield_hp = r.shield_hp;
        self.max_shield_hp = r.max_shield_hp;
        self.shield_cd_until = r.shield_cd_until;
        self.last_shield_hit_at = r.last_shield_hit_at;
        self.guard_raised_at = r.guard_raised_at;
        self.last_scoped_at = r.last_scoped_at;
        self.boost = r.boost;
        self.ammo = r.ammo;
        self.sp = r.sp;
        self.respawn = r.respawn;
        self.invuln = r.invuln;
        self.fire_cd = r.fire_cd;
        self.melee_active_until = r.melee_active_until;
        self.hit_stop_until = r.hit_stop_until;
        self.stagger_until = r.stagger_until;
        self.knockdown_until = r.knockdown_until;
        self.down_value = r.down_value;
        self.last_down_hit_at = r.last_down_hit_at;
        self.damage_wear = r.damage_wear;
        self.hit_imp_x = r.hit_imp_x;
        self.hit_imp_y = r.hit_imp_y;
        self.hit_imp_z = r.hit_imp_z;
        self.status_bits = r.status_bits;
        self.kills = r.kills;
        self.deaths = r.deaths;
        self.assists = r.assists;
        self.damage_dealt = r.damage_dealt;
        self.inputs = r.inputs;

        self.lag_head = r.lag_head;
        let ln = self.lag_x.len().min(r.lag_x.len());
        self.lag_x[..ln].copy_from_slice(&r.lag_x[..ln]);
        self.lag_y[..ln].copy_from_slice(&r.lag_y[..ln]);
        self.lag_z[..ln].copy_from_slice(&r.lag_z[..ln]);
        self.lag_yaw[..ln].copy_from_slice(&r.lag_yaw[..ln]);

        self.proj_active = r.proj_active;
        self.proj_owner = r.proj_owner;
        self.proj_weapon = r.proj_weapon;
        self.proj_behavior = r.proj_behavior;
        self.proj_returning = r.proj_returning;
        self.proj_ttl = r.proj_ttl;
        self.proj_power = r.proj_power;
        self.proj_down_val = r.proj_down_val;
        self.proj_x = r.proj_x;
        self.proj_y = r.proj_y;
        self.proj_z = r.proj_z;
        self.proj_vx = r.proj_vx;
        self.proj_vy = r.proj_vy;
        self.proj_vz = r.proj_vz;
        self.proj_cursor = r.proj_cursor;

        self.pod_active = r.pod_active;
        self.pod_owner = r.pod_owner;
        self.pod_phase = r.pod_phase;
        self.pod_target = r.pod_target;
        self.pod_hp = r.pod_hp;
        self.pod_age = r.pod_age;
        self.pod_fire_cd = r.pod_fire_cd;
        self.pod_angle = r.pod_angle;
        self.pod_x = r.pod_x;
        self.pod_y = r.pod_y;
        self.pod_z = r.pod_z;
        self.pod_cursor = r.pod_cursor;
    }

    #[inline]
    pub fn restore_into(&self, r: &mut RoomState) {
        r.time = self.time;
        r.tick = self.tick;
        r.rng.state = self.rng_state;
        r.simd_probe_acc = self.simd_probe_acc;
        r.world.copy_from(&self.world);
        r.waves.copy_from(&self.waves);

        r.occupied = self.occupied;
        r.team = self.team;
        r.role = self.role;
        r.unit_id = self.unit_id;
        r.weapon = self.weapon;
        r.form = self.form;
        r.guard = self.guard;
        r.dashing = self.dashing;
        r.target = self.target;
        r.part_break_mask = self.part_break_mask;
        r.part_hp = self.part_hp;
        r.part_repair_ticks = self.part_repair_ticks;
        r.combo = self.combo;
        r.scoping = self.scoping;
        r.pending_unit = self.pending_unit;
        r.has_pending_unit = self.has_pending_unit;

        r.x = self.x;
        r.y = self.y;
        r.z = self.z;
        r.vx = self.vx;
        r.vy = self.vy;
        r.vz = self.vz;
        r.yaw = self.yaw;
        r.pitch = self.pitch;
        r.prev_x = self.prev_x;
        r.prev_y = self.prev_y;
        r.prev_z = self.prev_z;
        r.prev_yaw = self.prev_yaw;
        r.prev_pitch = self.prev_pitch;

        r.hp = self.hp;
        r.max_hp = self.max_hp;
        r.shield_hp = self.shield_hp;
        r.max_shield_hp = self.max_shield_hp;
        r.shield_cd_until = self.shield_cd_until;
        r.last_shield_hit_at = self.last_shield_hit_at;
        r.guard_raised_at = self.guard_raised_at;
        r.last_scoped_at = self.last_scoped_at;
        r.boost = self.boost;
        r.ammo = self.ammo;
        r.sp = self.sp;
        r.respawn = self.respawn;
        r.invuln = self.invuln;
        r.fire_cd = self.fire_cd;
        r.melee_active_until = self.melee_active_until;
        r.hit_stop_until = self.hit_stop_until;
        r.stagger_until = self.stagger_until;
        r.knockdown_until = self.knockdown_until;
        r.down_value = self.down_value;
        r.last_down_hit_at = self.last_down_hit_at;
        r.damage_wear = self.damage_wear;
        r.hit_imp_x = self.hit_imp_x;
        r.hit_imp_y = self.hit_imp_y;
        r.hit_imp_z = self.hit_imp_z;
        r.status_bits = self.status_bits;
        r.kills = self.kills;
        r.deaths = self.deaths;
        r.assists = self.assists;
        r.damage_dealt = self.damage_dealt;
        r.inputs = self.inputs;

        r.lag_head = self.lag_head;
        let ln = self.lag_x.len().min(r.lag_x.len());
        r.lag_x[..ln].copy_from_slice(&self.lag_x[..ln]);
        r.lag_y[..ln].copy_from_slice(&self.lag_y[..ln]);
        r.lag_z[..ln].copy_from_slice(&self.lag_z[..ln]);
        r.lag_yaw[..ln].copy_from_slice(&self.lag_yaw[..ln]);

        r.proj_active = self.proj_active;
        r.proj_owner = self.proj_owner;
        r.proj_weapon = self.proj_weapon;
        r.proj_behavior = self.proj_behavior;
        r.proj_returning = self.proj_returning;
        r.proj_ttl = self.proj_ttl;
        r.proj_power = self.proj_power;
        r.proj_down_val = self.proj_down_val;
        r.proj_x = self.proj_x;
        r.proj_y = self.proj_y;
        r.proj_z = self.proj_z;
        r.proj_vx = self.proj_vx;
        r.proj_vy = self.proj_vy;
        r.proj_vz = self.proj_vz;
        r.proj_cursor = self.proj_cursor;

        r.pod_active = self.pod_active;
        r.pod_owner = self.pod_owner;
        r.pod_phase = self.pod_phase;
        r.pod_target = self.pod_target;
        r.pod_hp = self.pod_hp;
        r.pod_age = self.pod_age;
        r.pod_fire_cd = self.pod_fire_cd;
        r.pod_angle = self.pod_angle;
        r.pod_x = self.pod_x;
        r.pod_y = self.pod_y;
        r.pod_z = self.pod_z;
        r.pod_cursor = self.pod_cursor;

        r.events.clear();
        r.sync_player_slab();
    }
}

pub struct InputRingEntry {
    pub has_value: bool,
    pub tick: u32,
    pub inputs: [PilotInput; MAX_SEATS],
}

impl InputRingEntry {
    fn empty() -> Self {
        Self {
            has_value: false,
            tick: 0,
            inputs: [PilotInput::default(); MAX_SEATS],
        }
    }
}

pub struct RollbackRing {
    pub snapshots: Vec<RoomSnapshot>,
    pub inputs: Vec<InputRingEntry>,
}

impl RollbackRing {
    pub fn new(max_chunk_id: u32) -> Self {
        let mut snapshots = Vec::with_capacity(SNAPSHOT_RING_CAP);
        for _ in 0..SNAPSHOT_RING_CAP {
            snapshots.push(RoomSnapshot::new(max_chunk_id));
        }
        let mut inputs = Vec::with_capacity(INPUT_RING_CAP);
        for _ in 0..INPUT_RING_CAP {
            inputs.push(InputRingEntry::empty());
        }
        Self { snapshots, inputs }
    }

    pub fn snapshot_slot_bytes(&self) -> usize {
        self.snapshots.first().map(|s| s.approx_bytes()).unwrap_or(0)
    }

    pub fn total_bytes(&self) -> usize {
        let snap_bytes = self.snapshots.iter().map(|s| s.approx_bytes()).sum::<usize>();
        let inp_bytes = self.inputs.len() * core::mem::size_of::<InputRingEntry>();
        snap_bytes + inp_bytes
    }

    #[inline]
    pub fn save_snapshot(&mut self, tick: u32, room: &RoomState) {
        let slot = (tick as usize) & SNAPSHOT_RING_MASK;
        self.snapshots[slot].capture_from(tick, room);
    }

    #[inline]
    pub fn has_snapshot(&self, tick: u32) -> bool {
        let slot = (tick as usize) & SNAPSHOT_RING_MASK;
        let snap = &self.snapshots[slot];
        snap.has_value && snap.valid_tick == tick
    }

    #[inline]
    pub fn restore_snapshot(&self, tick: u32, room: &mut RoomState) -> bool {
        let slot = (tick as usize) & SNAPSHOT_RING_MASK;
        let snap = &self.snapshots[slot];
        if !snap.has_value || snap.valid_tick != tick {
            return false;
        }
        snap.restore_into(room);
        true
    }

    #[inline]
    pub fn snapshot_pilot_pos(&self, tick: u32, seat: usize) -> Option<[f32; 3]> {
        if seat >= MAX_SEATS {
            return None;
        }
        let slot = (tick as usize) & SNAPSHOT_RING_MASK;
        let snap = &self.snapshots[slot];
        if !snap.has_value || snap.valid_tick != tick {
            return None;
        }
        Some([snap.x[seat], snap.y[seat], snap.z[seat]])
    }

    #[inline]
    pub fn record_input(&mut self, tick: u32, seat: usize, input: PilotInput) {
        if seat >= MAX_SEATS {
            return;
        }
        let slot = (tick as usize) & INPUT_RING_MASK;
        let entry = &mut self.inputs[slot];
        if !entry.has_value || entry.tick != tick {
            entry.has_value = true;
            entry.tick = tick;
        }
        entry.inputs[seat] = input;
    }

    #[inline]
    pub fn record_all_inputs(&mut self, tick: u32, inputs: &[PilotInput; MAX_SEATS]) {
        let slot = (tick as usize) & INPUT_RING_MASK;
        let entry = &mut self.inputs[slot];
        entry.has_value = true;
        entry.tick = tick;
        entry.inputs = *inputs;
    }

    /// Restore `authoritative_tick`, replay stored `PilotInput`s for
    /// `(authoritative_tick + 1)..=latest_predicted_tick`, and refresh snapshots.
    /// Returns the number of replayed ticks (0 if snapshot missing or invalid range).
    pub fn rollback_and_resim(
        &mut self,
        room: &mut RoomState,
        world: &WorldAsset,
        units: &UnitTable,
        authoritative_tick: u32,
        latest_predicted_tick: u32,
        dt: f32,
    ) -> u32 {
        let delta = latest_predicted_tick.wrapping_sub(authoritative_tick);
        if delta >= SNAPSHOT_RING_CAP as u32 {
            return 0;
        }
        if !self.restore_snapshot(authoritative_tick, room) {
            return 0;
        }
        let mut replayed = 0u32;
        for step_off in 1..=delta {
            let t = authoritative_tick.wrapping_add(step_off);
            let islot = (t as usize) & INPUT_RING_MASK;
            let entry = &self.inputs[islot];
            if entry.has_value && entry.tick == t {
                room.inputs = entry.inputs;
            }
            room.step_tick(world, units, dt);
            self.save_snapshot(room.tick, room);
            replayed += 1;
        }
        replayed
    }

    /// Default fixed-step 60Hz wrapper matching WASM ABI `sim_rollback_and_resim`.
    pub fn rollback_and_resim_fixed(
        &mut self,
        room: &mut RoomState,
        world: &WorldAsset,
        units: &UnitTable,
        authoritative_tick: u32,
        latest_predicted_tick: u32,
    ) -> u32 {
        self.rollback_and_resim(room, world, units, authoritative_tick, latest_predicted_tick, DT)
    }
}

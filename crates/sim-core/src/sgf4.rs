// Zero-allocation SGF4 (0x53474634) binary delta snapshot encoder matching
// arena/network-binary-ow.mjs decodeOpenWorldFrame() byte-for-byte,
// including sf bit 7 (128) -> u16 unitId LE trailer.

use alloc::vec;
use alloc::vec::Vec;
use crate::aoi::{
    AoiSelection, INITIAL_LAST_SENT, SNIPER_WIRE_HAND, STATE_ACTIVE, STATE_VACANT,
    commit_emitted, commit_vacated_and_distant, is_scoped_sniper_shot, select_for_observer,
};
use crate::{EV_FRACTURE, MAX_SEATS, RoomState};

pub const BINARY_OW_MAGIC: u32 = 0x5347_4634; // 'SGF4'
pub const QUIC_DELTA_MAGIC: u32 = 0x5144_4c31; // 'QDL1'
pub const TOWER_WAVE_MAGIC: u32 = 0x5457_5631; // 'TWV1'
pub const QUIC_DELTA_FLAG_KEYFRAME: u8 = 1;
pub const QUIC_DELTA_FLAG_HAS_EVENTS: u8 = 2;
pub const ACK_BASELINE_WINDOW: u32 = 32;
const TAG_ZERO: u32 = 0;
const TAG_U16: u32 = 1;
const TAG_M16: u32 = 2;
const TAG_F32: u32 = 3;

const SLICE_CAP: usize = 112;
pub const SGF4_OUT_CAP: usize = 512 * 1024;

#[inline(always)]
fn classify_field(v: f32) -> u32 {
    if v == 0.0 {
        return TAG_ZERO;
    }
    if v > 0.0 && v <= 65_535.0 {
        let iv = v as i32;
        if (iv as f32) == v {
            return TAG_U16;
        }
    }
    let scaled = v * 1000.0;
    if (-32_768.0..=32_767.0).contains(&scaled) {
        let q = if scaled >= 0.0 {
            (scaled + 0.5) as i32
        } else {
            (scaled - 0.5) as i32
        };
        let diff = v - (q as f32) * 0.001;
        if (-0.0005..=0.0005).contains(&diff) && (-32_768..=32_767).contains(&q) {
            return TAG_M16;
        }
    }
    TAG_F32
}

#[inline(always)]
fn write_val(dst: &mut [u8], off: &mut usize, tag: u32, v: f32) {
    match tag {
        TAG_U16 => {
            let b = (v as u16).to_le_bytes();
            dst[*off] = b[0];
            dst[*off + 1] = b[1];
            *off += 2;
        }
        TAG_M16 => {
            let s = v * 1000.0;
            let q = if s >= 0.0 {
                (s + 0.5) as i32
            } else {
                (s - 0.5) as i32
            };
            let b = (q as i16).to_le_bytes();
            dst[*off] = b[0];
            dst[*off + 1] = b[1];
            *off += 2;
        }
        TAG_F32 => {
            let b = v.to_bits().to_le_bytes();
            dst[*off..*off + 4].copy_from_slice(&b);
            *off += 4;
        }
        _ => {}
    }
}

pub struct Sgf4Encoder {
    pub slice_no_name: Vec<u8>,
    pub slice_no_name_len: [u8; MAX_SEATS],
    pub slice_with_name: Vec<u8>,
    pub slice_with_name_len: [u8; MAX_SEATS],
    pub obs_seq: [u32; MAX_SEATS],
    pub obs_full_sync: [u8; MAX_SEATS],
    pub obs_dmg_rev: [u32; MAX_SEATS],
    pub obs_last_acked_tick: [u32; MAX_SEATS],
    pub obs_ack_mask: [u32; MAX_SEATS],
    pub obs_twv_rev: [u32; MAX_SEATS],
    pub obs_known: Vec<u8>,
    pub obs_last_sent: Vec<i32>,
    pub out_buf: Vec<u8>,
    pub out_offsets: [u32; MAX_SEATS],
    pub out_lens: [u32; MAX_SEATS],
    pub total_bytes_last_tick: usize,
    pub checksum_last_tick: u32,
    pub pvp_mode: bool,
}

impl Default for Sgf4Encoder {
    fn default() -> Self {
        Self::new()
    }
}

impl Sgf4Encoder {
    pub fn new() -> Self {
        Self {
            slice_no_name: vec![0u8; MAX_SEATS * SLICE_CAP],
            slice_no_name_len: [0; MAX_SEATS],
            slice_with_name: vec![0u8; MAX_SEATS * SLICE_CAP],
            slice_with_name_len: [0; MAX_SEATS],
            obs_seq: [0; MAX_SEATS],
            obs_full_sync: [1; MAX_SEATS],
            obs_dmg_rev: [0; MAX_SEATS],
            obs_last_acked_tick: [0; MAX_SEATS],
            obs_ack_mask: [0; MAX_SEATS],
            obs_twv_rev: [0; MAX_SEATS],
            obs_known: vec![STATE_VACANT; MAX_SEATS * MAX_SEATS],
            obs_last_sent: vec![INITIAL_LAST_SENT; MAX_SEATS * MAX_SEATS],
            out_buf: vec![0u8; SGF4_OUT_CAP],
            out_offsets: [0; MAX_SEATS],
            out_lens: [0; MAX_SEATS],
            total_bytes_last_tick: 0,
            checksum_last_tick: 0,
            pvp_mode: true,
        }
    }

    #[inline]
    pub fn set_pvp_mode(&mut self, pvp: bool) {
        self.pvp_mode = pvp;
    }

    pub fn request_full_sync(&mut self, obs: usize) {
        if obs < MAX_SEATS {
            self.obs_full_sync[obs] = 1;
            self.obs_last_acked_tick[obs] = 0;
            self.obs_ack_mask[obs] = 0;
            self.obs_twv_rev[obs] = 0;
            let base = obs * MAX_SEATS;
            self.obs_known[base..base + MAX_SEATS].fill(STATE_VACANT);
            self.obs_last_sent[base..base + MAX_SEATS].fill(INITIAL_LAST_SENT);
        }
    }

    #[inline]
    pub fn ack_tick(&mut self, obs: usize, acked_tick: u32) {
        if obs >= MAX_SEATS || acked_tick == 0 {
            return;
        }
        let prev = self.obs_last_acked_tick[obs];
        if prev == 0 {
            self.obs_last_acked_tick[obs] = acked_tick;
            self.obs_ack_mask[obs] = 1;
            return;
        }
        let diff = acked_tick.wrapping_sub(prev) as i32;
        if diff > 0 {
            let shift = diff as u32;
            self.obs_ack_mask[obs] = if shift >= 32 {
                1
            } else {
                (self.obs_ack_mask[obs] << shift) | 1
            };
            self.obs_last_acked_tick[obs] = acked_tick;
        } else if diff < 0 && (-diff) < 32 {
            self.obs_ack_mask[obs] |= 1u32 << ((-diff) as u32);
        }
    }

    #[inline]
    pub fn has_recent_ack(&self, obs: usize, current_tick: u32) -> bool {
        if obs >= MAX_SEATS {
            return false;
        }
        let ack = self.obs_last_acked_tick[obs];
        ack != 0 && current_tick.wrapping_sub(ack) < ACK_BASELINE_WINDOW
    }

    fn encode_pilot_slice(state: &RoomState, id: usize, include_name: bool, dst: &mut [u8]) -> usize {
        let fields: [f32; 22] = [
            state.x[id],
            state.y[id],
            state.z[id],
            state.vx[id],
            state.vy[id],
            state.vz[id],
            state.yaw[id],
            state.pitch[id],
            state.hp[id],
            state.max_hp[id],
            state.boost[id],
            state.ammo[id],
            0.0,
            state.sp[id],
            state.respawn[id],
            0.0,
            state.invuln[id],
            state.damage_dealt[id] as f32,
            0.0,
            state.kills[id] as f32,
            state.deaths[id] as f32,
            state.assists[id] as f32,
        ];
        let mut lo = 0u32;
        let mut hi = 0u32;
        let mut tags = [0u32; 22];
        for k in 0..22 {
            let t = classify_field(fields[k]);
            tags[k] = t;
            if k < 16 {
                lo |= t << (k * 2);
            } else {
                hi |= t << ((k - 16) * 2);
            }
        }
        let unit = state.unit_id[id];
        let mut off = 0usize;
        dst[off] = id as u8;
        off += 1;
        dst[off] = state.team[id];
        off += 1;
        dst[off] = state.role[id];
        off += 1;
        let sf = ((state.dashing[id] & 1) << 1)
            | ((state.guard[id] & 3) << 2)
            | (if include_name { 32 } else { 0 })
            | (if unit > 0 { 128 } else { 0 });
        dst[off] = sf;
        off += 1;
        dst[off] = state.target[id] as u8;
        off += 1;
        dst[off] = state.weapon[id];
        off += 1;
        dst[off..off + 4].copy_from_slice(&lo.to_le_bytes());
        off += 4;
        dst[off..off + 2].copy_from_slice(&(hi as u16).to_le_bytes());
        off += 2;
        for k in 0..22 {
            write_val(dst, &mut off, tags[k], fields[k]);
        }
        if include_name {
            dst[off] = 3;
            dst[off + 1] = b'P';
            dst[off + 2] = b'0' + ((id / 10) as u8);
            dst[off + 3] = b'0' + ((id % 10) as u8);
            off += 4;
        }
        if unit > 0 {
            dst[off..off + 2].copy_from_slice(&unit.to_le_bytes());
            off += 2;
        }
        off
    }

    pub fn encode_all_observers(&mut self, state: &RoomState) -> (usize, u32) {
        let mut active_count = 0usize;
        for id in 0..MAX_SEATS {
            if state.occupied[id] == 0 {
                continue;
            }
            active_count += 1;
            let s0 = id * SLICE_CAP;
            self.slice_no_name_len[id] =
                Self::encode_pilot_slice(state, id, false, &mut self.slice_no_name[s0..s0 + SLICE_CAP]) as u8;
            self.slice_with_name_len[id] =
                Self::encode_pilot_slice(state, id, true, &mut self.slice_with_name[s0..s0 + SLICE_CAP]) as u8;
        }

        let tick = state.tick;
        let mut cursor = 0usize;
        let mut checksum = 0u32;
        let mut sel = AoiSelection::new();

        for obs in 0..MAX_SEATS {
            if state.occupied[obs] == 0 {
                self.out_offsets[obs] = 0;
                self.out_lens[obs] = 0;
                continue;
            }
            let full_sync = self.obs_full_sync[obs] != 0;
            let base_seq = if full_sync { 0 } else { self.obs_seq[obs] };
            let next_seq = self.obs_seq[obs].wrapping_add(1).max(1);
            self.obs_seq[obs] = next_seq;
            self.obs_full_sync[obs] = 0;

            let frame_start = cursor;
            if frame_start + 26 >= self.out_buf.len() {
                self.out_offsets[obs] = 0;
                self.out_lens[obs] = 0;
                continue;
            }
            let mut off = frame_start + 26;
            let know_base = obs * MAX_SEATS;
            let known_slice = &mut self.obs_known[know_base..know_base + MAX_SEATS];
            let last_sent_slice = &mut self.obs_last_sent[know_base..know_base + MAX_SEATS];

            select_for_observer(state, obs, full_sync, known_slice, last_sent_slice, &mut sel);
            commit_vacated_and_distant(full_sync, obs, &sel, known_slice, last_sent_slice);

            let mut updated_count = 0u8;
            for i in 0..sel.emit_count {
                let id = sel.emit_ids[i] as usize;
                let need_name = sel.emit_need_name[i];
                let src = if need_name {
                    &self.slice_with_name
                } else {
                    &self.slice_no_name
                };
                let slen = if need_name {
                    self.slice_with_name_len[id] as usize
                } else {
                    self.slice_no_name_len[id] as usize
                };
                if off + slen >= self.out_buf.len() {
                    break;
                }
                let s0 = id * SLICE_CAP;
                self.out_buf[off..off + slen].copy_from_slice(&src[s0..s0 + slen]);
                off += slen;
                updated_count = updated_count.saturating_add(1);
                commit_emitted(id, tick, known_slice, last_sent_slice);
            }

            let mut vacated_written = 0u8;
            for &vid in &sel.vacated_ids[..sel.vacated_count] {
                if off < self.out_buf.len() {
                    self.out_buf[off] = vid;
                    off += 1;
                    vacated_written = vacated_written.saturating_add(1);
                }
            }

            let mut distant_written = 0u8;
            for &did in &sel.distant_ids[..sel.distant_count] {
                if off < self.out_buf.len() {
                    self.out_buf[off] = did;
                    off += 1;
                    distant_written = distant_written.saturating_add(1);
                }
            }

            let mut ev_count = 0u16;
            for &ev_idx in &sel.event_indices[..sel.event_count] {
                let ev = &state.events[ev_idx as usize];
                let scoped_sniper = is_scoped_sniper_shot(ev);
                let has_amount = ev.kind == EV_FRACTURE || ev.kind == crate::EV_HIT;
                let has_combo = ev.kind == crate::EV_SLASH && ev.combo > 0;
                let has_weapon = scoped_sniper || ev.weapon > 0;
                let need = 23
                    + if has_amount { 4 } else { 0 }
                    + if has_combo { 4 } else { 0 }
                    + if has_weapon { 4 } else { 0 }
                    + if scoped_sniper { 8 } else { 0 };
                if off + need >= self.out_buf.len() {
                    break;
                }
                self.out_buf[off] = ev.kind;
                off += 1;
                let mut mask: u16 = 0x001f;
                if has_amount {
                    mask |= 1 << 5; // amount
                }
                if has_combo {
                    mask |= 1 << 6; // combo
                }
                if has_weapon {
                    mask |= 1 << 7; // weapon
                }
                if scoped_sniper {
                    mask |= (1 << 8) | (1 << 12); // hand, scoped
                }
                self.out_buf[off..off + 2].copy_from_slice(&mask.to_le_bytes());
                off += 2;
                self.out_buf[off..off + 4].copy_from_slice(&(ev.id as i32).to_le_bytes());
                off += 4;
                self.out_buf[off..off + 4].copy_from_slice(&(ev.target as i32).to_le_bytes());
                off += 4;
                self.out_buf[off..off + 4].copy_from_slice(&ev.x.to_bits().to_le_bytes());
                off += 4;
                self.out_buf[off..off + 4].copy_from_slice(&ev.y.to_bits().to_le_bytes());
                off += 4;
                self.out_buf[off..off + 4].copy_from_slice(&ev.z.to_bits().to_le_bytes());
                off += 4;
                if has_amount {
                    let amt_i32 = ev.amount as i32;
                    self.out_buf[off..off + 4].copy_from_slice(&amt_i32.to_le_bytes());
                    off += 4;
                }
                if has_combo {
                    self.out_buf[off..off + 4].copy_from_slice(&(ev.combo as i32).to_le_bytes());
                    off += 4;
                }
                if has_weapon {
                    self.out_buf[off..off + 4].copy_from_slice(&(ev.weapon as i32).to_le_bytes());
                    off += 4;
                }
                if scoped_sniper {
                    self.out_buf[off..off + 4].copy_from_slice(&SNIPER_WIRE_HAND.to_le_bytes());
                    off += 4;
                    self.out_buf[off..off + 4].copy_from_slice(&1i32.to_le_bytes());
                    off += 4;
                }
                ev_count += 1;
            }

            let mut dmg_pairs = 0u16;
            if (full_sync || self.obs_dmg_rev[obs] != state.world.dmg_revision)
                && state.world.dmg_len > 0
            {
                let send_len = if full_sync {
                    state.world.dmg_len.min(64)
                } else {
                    state.world.dmg_len.min(16)
                };
                let start_idx = state.world.dmg_len - send_len;
                let mut last_id = 0u32;
                for d in start_idx..state.world.dmg_len {
                    if off + 6 >= self.out_buf.len() {
                        break;
                    }
                    let cid = state.world.dmg_ids[d];
                    if cid <= last_id {
                        continue;
                    }
                    let gap = cid - last_id;
                    last_id = cid;
                    let val = state.world.dmg_vals[d];
                    self.out_buf[off..off + 4].copy_from_slice(&gap.to_le_bytes());
                    self.out_buf[off + 4..off + 6].copy_from_slice(&val.to_le_bytes());
                    off += 6;
                    dmg_pairs += 1;
                }
                self.obs_dmg_rev[obs] = state.world.dmg_revision;
            }

            let h = &mut self.out_buf[frame_start..frame_start + 26];
            h[0..4].copy_from_slice(&BINARY_OW_MAGIC.to_le_bytes());
            h[4..8].copy_from_slice(&next_seq.to_le_bytes());
            h[8..12].copy_from_slice(&base_seq.to_le_bytes());
            h[12..16].copy_from_slice(&state.time.to_bits().to_le_bytes());
            h[16] = u8::from(self.pvp_mode) | (if full_sync { 2 } else { 0 });
            h[17] = MAX_SEATS as u8;
            h[18] = active_count as u8;
            h[19] = updated_count;
            h[20] = vacated_written;
            h[21] = distant_written;
            h[22..24].copy_from_slice(&ev_count.to_le_bytes());
            h[24..26].copy_from_slice(&dmg_pairs.to_le_bytes());

            let frame_len = off - frame_start;
            self.out_offsets[obs] = frame_start as u32;
            self.out_lens[obs] = frame_len as u32;
            checksum = checksum
                .wrapping_mul(31)
                .wrapping_add(frame_len as u32)
                .wrapping_add(self.out_buf[frame_start + 19] as u32);
            cursor = off;
        }

        self.total_bytes_last_tick = cursor;
        self.checksum_last_tick = checksum;
        (cursor, checksum)
    }
    /// Stateful observer-scoped `QDL1` encoder sharing `Sgf4Encoder`'s canonical
    /// per-observer AOI state (`obs_known`, `obs_last_sent`, `obs_full_sync`).
    #[allow(clippy::too_many_arguments)]
    pub fn encode_quic_delta_aoi_for_observer(
        &mut self,
        state: &RoomState,
        observer_seat: usize,
        baseline: Option<&[QuicPilotState; MAX_SEATS]>,
        base_tick: u32,
        subtick_frac: u8,
        max_bytes: usize,
        dst: &mut [u8],
    ) -> usize {
        self.encode_quic_delta_aoi_for_observer_tracked(
            state,
            observer_seat,
            baseline,
            base_tick,
            subtick_frac,
            max_bytes,
            None,
            dst,
        )
    }

    /// Stateful observer-scoped `QDL1` encoder that also writes the observer's exact
    /// post-packet client pilot snapshot into `out_client_view`, guaranteeing bit-identical
    /// server/client XOR baselines across AOI transitions, 20Hz/6Hz skips, and MTU caps.
    #[allow(clippy::too_many_arguments)]
    pub fn encode_quic_delta_aoi_for_observer_tracked(
        &mut self,
        state: &RoomState,
        observer_seat: usize,
        baseline: Option<&[QuicPilotState; MAX_SEATS]>,
        base_tick: u32,
        subtick_frac: u8,
        max_bytes: usize,
        out_client_view: Option<&mut [QuicPilotState; MAX_SEATS]>,
        dst: &mut [u8],
    ) -> usize {
        if observer_seat >= MAX_SEATS {
            return 0;
        }
        let keyframe = baseline.is_none() || base_tick == 0 || self.obs_full_sync[observer_seat] != 0;
        self.obs_full_sync[observer_seat] = 0;
        let know_base = observer_seat * MAX_SEATS;
        encode_quic_delta_aoi_with_state_tracked(
            state,
            observer_seat,
            baseline,
            base_tick,
            subtick_frac,
            max_bytes,
            keyframe,
            &mut self.obs_known[know_base..know_base + MAX_SEATS],
            &mut self.obs_last_sent[know_base..know_base + MAX_SEATS],
            out_client_view,
            dst,
        )
    }
}

/// Compact quantized pilot snapshot for unreliable QUIC datagram XOR/bitmask deltas (`QDL1`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct QuicPilotState {
    pub x_mm: i32,
    pub y_mm: i32,
    pub z_mm: i32,
    pub vx_cms: i16,
    pub vy_cms: i16,
    pub vz_cms: i16,
    pub yaw_q: i16,
    pub pitch_q: i16,
    pub hp_q: u16,
    pub shield_q: u16,
    pub boost_q: u8,
    pub ammo_q: u8,
    pub state_bits: u16, // weapon(4) | guard(2) | dashing(1) | scoping(1) | form(1) | occupied(1) | part_break(5)
}

impl QuicPilotState {
    #[inline(always)]
    pub fn from_room(state: &RoomState, seat: usize) -> Self {
        let q_mm = |v: f32| -> i32 {
            let s = v * 1000.0;
            if s >= 0.0 { (s + 0.5) as i32 } else { (s - 0.5) as i32 }
        };
        let q_cms = |v: f32| -> i16 {
            let s = (v * 100.0).clamp(-32_767.0, 32_767.0);
            if s >= 0.0 { (s + 0.5) as i16 } else { (s - 0.5) as i16 }
        };
        let yaw_q = ((state.yaw[seat] / core::f32::consts::PI).clamp(-1.0, 1.0) * 32_767.0) as i16;
        let pitch_q = ((state.pitch[seat] / core::f32::consts::FRAC_PI_2).clamp(-1.0, 1.0) * 32_767.0) as i16;
        let hp_q = state.hp[seat].clamp(0.0, 65_535.0) as u16;
        let shield_q = state.shield_hp[seat].clamp(0.0, 65_535.0) as u16;
        let boost_q = state.boost[seat].clamp(0.0, 255.0) as u8;
        let ammo_q = state.ammo[seat].clamp(0.0, 255.0) as u8;
        let state_bits = (state.weapon[seat] as u16 & 0x0f)
            | (((state.guard[seat] & 3) as u16) << 4)
            | (((state.dashing[seat] & 1) as u16) << 6)
            | (((state.scoping[seat] & 1) as u16) << 7)
            | (((state.form[seat] & 1) as u16) << 8)
            | (((state.occupied[seat] & 1) as u16) << 9)
            | (((state.part_break_mask[seat] & 0x1f) as u16) << 10);
        Self {
            x_mm: q_mm(state.x[seat]),
            y_mm: q_mm(state.y[seat]),
            z_mm: q_mm(state.z[seat]),
            vx_cms: q_cms(state.vx[seat]),
            vy_cms: q_cms(state.vy[seat]),
            vz_cms: q_cms(state.vz[seat]),
            yaw_q,
            pitch_q,
            hp_q,
            shield_q,
            boost_q,
            ammo_q,
            state_bits,
        }
    }

    #[inline(always)]
    fn field_xor_mask(self, base: Self) -> u16 {
        let mut m = 0u16;
        if self.x_mm != base.x_mm { m |= 1 << 0; }
        if self.y_mm != base.y_mm { m |= 1 << 1; }
        if self.z_mm != base.z_mm { m |= 1 << 2; }
        if self.vx_cms != base.vx_cms { m |= 1 << 3; }
        if self.vy_cms != base.vy_cms { m |= 1 << 4; }
        if self.vz_cms != base.vz_cms { m |= 1 << 5; }
        if self.yaw_q != base.yaw_q { m |= 1 << 6; }
        if self.pitch_q != base.pitch_q { m |= 1 << 7; }
        if self.hp_q != base.hp_q { m |= 1 << 8; }
        if self.shield_q != base.shield_q { m |= 1 << 9; }
        if self.boost_q != base.boost_q { m |= 1 << 10; }
        if self.ammo_q != base.ammo_q { m |= 1 << 11; }
        if self.state_bits != base.state_bits { m |= 1 << 12; }
        m
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct QuicDeltaHeader {
    pub tick: u32,
    pub base_tick: u32,
    pub time: f32,
    pub flags: u8,
    pub subtick_frac: u8,
    pub changed_pilots: u8,
    pub event_count: u8,
}

/// Exact encoded byte size for a single pilot's `QDL1` XOR delta record.
#[inline(always)]
fn pilot_delta_encoded_bytes(fmask: u16) -> usize {
    let mut n = 2usize; // u16 field mask
    if (fmask & (1 << 0)) != 0 { n += 4; }
    if (fmask & (1 << 1)) != 0 { n += 4; }
    if (fmask & (1 << 2)) != 0 { n += 4; }
    if (fmask & (1 << 3)) != 0 { n += 2; }
    if (fmask & (1 << 4)) != 0 { n += 2; }
    if (fmask & (1 << 5)) != 0 { n += 2; }
    if (fmask & (1 << 6)) != 0 { n += 2; }
    if (fmask & (1 << 7)) != 0 { n += 2; }
    if (fmask & (1 << 8)) != 0 { n += 2; }
    if (fmask & (1 << 9)) != 0 { n += 2; }
    if (fmask & (1 << 10)) != 0 { n += 1; }
    if (fmask & (1 << 11)) != 0 { n += 1; }
    if (fmask & (1 << 12)) != 0 { n += 2; }
    n
}

#[inline(always)]
fn write_pilot_delta_fields(
    dst: &mut [u8],
    off: &mut usize,
    fmask: u16,
    curr: QuicPilotState,
    base: QuicPilotState,
) {
    dst[*off..*off + 2].copy_from_slice(&fmask.to_le_bytes());
    *off += 2;
    if (fmask & (1 << 0)) != 0 {
        dst[*off..*off + 4].copy_from_slice(&(curr.x_mm ^ base.x_mm).to_le_bytes());
        *off += 4;
    }
    if (fmask & (1 << 1)) != 0 {
        dst[*off..*off + 4].copy_from_slice(&(curr.y_mm ^ base.y_mm).to_le_bytes());
        *off += 4;
    }
    if (fmask & (1 << 2)) != 0 {
        dst[*off..*off + 4].copy_from_slice(&(curr.z_mm ^ base.z_mm).to_le_bytes());
        *off += 4;
    }
    if (fmask & (1 << 3)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.vx_cms ^ base.vx_cms).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 4)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.vy_cms ^ base.vy_cms).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 5)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.vz_cms ^ base.vz_cms).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 6)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.yaw_q ^ base.yaw_q).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 7)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.pitch_q ^ base.pitch_q).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 8)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.hp_q ^ base.hp_q).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 9)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.shield_q ^ base.shield_q).to_le_bytes());
        *off += 2;
    }
    if (fmask & (1 << 10)) != 0 {
        dst[*off] = curr.boost_q ^ base.boost_q;
        *off += 1;
    }
    if (fmask & (1 << 11)) != 0 {
        dst[*off] = curr.ammo_q ^ base.ammo_q;
        *off += 1;
    }
    if (fmask & (1 << 12)) != 0 {
        dst[*off..*off + 2].copy_from_slice(&(curr.state_bits ^ base.state_bits).to_le_bytes());
        *off += 2;
    }
}

/// Encode a single unreliable QUIC datagram (`QDL1`) using per-client acked baseline
/// XOR + 128-bit seat bitmask delta encoding. Zero heap allocations.
/// Pass `baseline = None` (or `base_tick = 0`) to emit a keyframe.
pub fn encode_quic_delta(
    state: &RoomState,
    baseline: Option<&[QuicPilotState; MAX_SEATS]>,
    base_tick: u32,
    subtick_frac: u8,
    dst: &mut [u8],
) -> usize {
    if dst.len() < 36 {
        return 0;
    }
    let keyframe = baseline.is_none() || base_tick == 0;
    let zero_base = QuicPilotState::default();
    let mut seat_mask = [0u8; 16];
    let mut off = 36usize;
    let mut changed_pilots = 0u8;

    for seat in 0..MAX_SEATS {
        if state.occupied[seat] == 0 {
            continue;
        }
        let curr = QuicPilotState::from_room(state, seat);
        let base = if keyframe {
            zero_base
        } else {
            baseline.map(|b| b[seat]).unwrap_or(zero_base)
        };
        let fmask = curr.field_xor_mask(base);
        if fmask == 0 {
            continue;
        }
        let need = pilot_delta_encoded_bytes(fmask);
        if off + need > dst.len() {
            break;
        }
        seat_mask[seat >> 3] |= 1u8 << (seat & 7);
        write_pilot_delta_fields(dst, &mut off, fmask, curr, base);
        changed_pilots = changed_pilots.saturating_add(1);
    }

    let flags = if keyframe { QUIC_DELTA_FLAG_KEYFRAME } else { 0 };
    dst[0..4].copy_from_slice(&QUIC_DELTA_MAGIC.to_le_bytes());
    dst[4..8].copy_from_slice(&state.tick.to_le_bytes());
    dst[8..12].copy_from_slice(&(if keyframe { 0 } else { base_tick }).to_le_bytes());
    dst[12..16].copy_from_slice(&state.time.to_bits().to_le_bytes());
    dst[16] = flags;
    dst[17] = subtick_frac;
    dst[18] = changed_pilots;
    dst[19] = 0;
    dst[20..36].copy_from_slice(&seat_mask);
    off
}

/// Recommended `QDL1` datagram budget (bytes) to stay safely below QUIC MTU/cwnd
/// collapse knees in 100-player rooms under 2-5% wireless packet loss.
pub const QDL1_AOI_BUDGET_BYTES: usize = 580;

/// Observer-scoped, AOI-prioritized `QDL1` datagram encoder (zero heap allocations,
/// 100% wire-compatible with `decode_quic_delta`), sharing the canonical `sim_core::aoi`
/// ruleset (`95/240/490/520/900u`, sniper cone `0.84`/`0.985`, threat promotion,
/// staleness rotation, `MAX_NEAR=14`, `MAX_MID=8`, `MAX_FAR=5`).
///
/// Guarantees:
/// 1. `observer_seat` is ALWAYS encoded first when changed (never starved by lower seat IDs).
/// 2. Remote pilots follow the exact same canonical priority & cadence as `SGF4`.
/// 3. Total output never exceeds `max_bytes.min(dst.len())` (e.g. `QDL1_AOI_BUDGET_BYTES`),
///    and selected seats are emitted in ascending seat order to match `seat_mask`.
#[allow(clippy::too_many_arguments)]
pub fn encode_quic_delta_aoi_with_state(
    state: &RoomState,
    observer_seat: usize,
    baseline: Option<&[QuicPilotState; MAX_SEATS]>,
    base_tick: u32,
    subtick_frac: u8,
    max_bytes: usize,
    keyframe: bool,
    obs_known: &mut [u8],
    obs_last_sent: &mut [i32],
    dst: &mut [u8],
) -> usize {
    encode_quic_delta_aoi_with_state_tracked(
        state,
        observer_seat,
        baseline,
        base_tick,
        subtick_frac,
        max_bytes,
        keyframe,
        obs_known,
        obs_last_sent,
        None,
        dst,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn encode_quic_delta_aoi_with_state_tracked(
    state: &RoomState,
    observer_seat: usize,
    baseline: Option<&[QuicPilotState; MAX_SEATS]>,
    base_tick: u32,
    subtick_frac: u8,
    max_bytes: usize,
    keyframe: bool,
    obs_known: &mut [u8],
    obs_last_sent: &mut [i32],
    out_client_view: Option<&mut [QuicPilotState; MAX_SEATS]>,
    dst: &mut [u8],
) -> usize {
    let budget = dst.len().min(max_bytes);
    if budget < 36 || observer_seat >= MAX_SEATS {
        return 0;
    }
    let zero_base = QuicPilotState::default();
    let mut sel = AoiSelection::new();
    select_for_observer(state, observer_seat, keyframe, obs_known, obs_last_sent, &mut sel);
    commit_vacated_and_distant(keyframe, observer_seat, &sel, obs_known, obs_last_sent);

    let mut currs = [QuicPilotState::default(); MAX_SEATS];
    let mut bases = [QuicPilotState::default(); MAX_SEATS];
    let mut fmasks = [0u16; MAX_SEATS];
    let mut selected = [false; MAX_SEATS];
    let mut used = 36usize;

    // 1. Always reserve observer seat first if changed, then evict any disconnected or
    //    outside-AOI seat that is still marked occupied (bit 9) in the client's acked
    //    baseline (self-healing under UDP packet loss so zero ghost clones ever persist).
    if !keyframe
        && let Some(base_arr) = baseline
    {
        for seat in 0..MAX_SEATS {
            if seat == observer_seat || obs_known[seat] == STATE_ACTIVE {
                continue;
            }
            let base = base_arr[seat];
            if (base.state_bits & (1 << 9)) == 0 {
                continue;
            }
            let fmask = zero_base.field_xor_mask(base);
            if fmask == 0 {
                continue;
            }
            let need = pilot_delta_encoded_bytes(fmask);
            if used + need > budget {
                break;
            }
            currs[seat] = zero_base;
            bases[seat] = base;
            fmasks[seat] = fmask;
            selected[seat] = true;
            used += need;
        }
    }

    // 2. Pack active candidates in canonical AOI priority order (self -> threats ->
    //    re-enter/near -> rotated near -> mid/outer-cone -> far).
    for &raw_id in sel.emit_ids.iter().take(sel.emit_count) {
        let seat = raw_id as usize;
        if state.occupied[seat] == 0 || selected[seat] {
            continue;
        }
        let curr = QuicPilotState::from_room(state, seat);
        let base = if keyframe {
            zero_base
        } else {
            baseline.map(|b| b[seat]).unwrap_or(zero_base)
        };
        let fmask = curr.field_xor_mask(base);
        if fmask == 0 {
            commit_emitted(seat, state.tick, obs_known, obs_last_sent);
            continue;
        }
        let need = pilot_delta_encoded_bytes(fmask);
        if used + need > budget {
            break;
        }
        currs[seat] = curr;
        bases[seat] = base;
        fmasks[seat] = fmask;
        selected[seat] = true;
        used += need;
        commit_emitted(seat, state.tick, obs_known, obs_last_sent);
    }

    if let Some(view) = out_client_view {
        if keyframe {
            view.fill(zero_base);
        } else if let Some(base_arr) = baseline {
            *view = *base_arr;
        } else {
            view.fill(zero_base);
        }
        for seat in 0..MAX_SEATS {
            if selected[seat] {
                view[seat] = currs[seat];
            }
        }
    }

    // Emit selected seats in ascending seat order to match `seat_mask` decoding.
    let mut seat_mask = [0u8; 16];
    let mut off = 36usize;
    let mut changed_pilots = 0u8;
    for seat in 0..MAX_SEATS {
        if !selected[seat] {
            continue;
        }
        seat_mask[seat >> 3] |= 1u8 << (seat & 7);
        write_pilot_delta_fields(dst, &mut off, fmasks[seat], currs[seat], bases[seat]);
        changed_pilots = changed_pilots.saturating_add(1);
    }

    // Append AOI-filtered combat events (`18 B` base + optional `4 B` amount) within remaining MTU budget.
    let mut emitted_events = 0u8;
    for &ev_idx in &sel.event_indices[..sel.event_count] {
        let ev = &state.events[ev_idx as usize];
        let scoped_sniper = is_scoped_sniper_shot(ev);
        let has_amount = ev.kind == EV_FRACTURE || ev.kind == crate::EV_HIT;
        let need = 18 + if has_amount { 4 } else { 0 };
        if off + need > budget || emitted_events == u8::MAX {
            break;
        }
        let mut eflags = 0u8;
        if has_amount {
            eflags |= 1 << 0;
        }
        if scoped_sniper {
            eflags |= 1 << 1;
        }
        if (ev.flags & 1) != 0 {
            eflags |= 1 << 2; // crit
        }
        if (ev.flags & 2) != 0 {
            eflags |= 1 << 3; // blocked
        }
        dst[off] = ev.kind;
        dst[off + 1] = eflags;
        dst[off + 2] = ev.id;
        dst[off + 3] = ev.target as u8;
        dst[off + 4] = ev.weapon;
        dst[off + 5] = if scoped_sniper { SNIPER_WIRE_HAND as u8 } else { ev.combo };
        dst[off + 6..off + 10].copy_from_slice(&ev.x.to_bits().to_le_bytes());
        dst[off + 10..off + 14].copy_from_slice(&ev.y.to_bits().to_le_bytes());
        dst[off + 14..off + 18].copy_from_slice(&ev.z.to_bits().to_le_bytes());
        off += 18;
        if has_amount {
            dst[off..off + 4].copy_from_slice(&(ev.amount as i32).to_le_bytes());
            off += 4;
        }
        emitted_events += 1;
    }

    let flags = if keyframe { QUIC_DELTA_FLAG_KEYFRAME } else { 0 };
    dst[0..4].copy_from_slice(&QUIC_DELTA_MAGIC.to_le_bytes());
    dst[4..8].copy_from_slice(&state.tick.to_le_bytes());
    dst[8..12].copy_from_slice(&(if keyframe { 0 } else { base_tick }).to_le_bytes());
    dst[12..16].copy_from_slice(&state.time.to_bits().to_le_bytes());
    dst[16] = flags;
    dst[17] = subtick_frac;
    dst[18] = changed_pilots;
    dst[19] = emitted_events;
    dst[20..36].copy_from_slice(&seat_mask);
    off
}

/// Stateless convenience wrapper around `encode_quic_delta_aoi_with_state` sharing the
/// exact same canonical `sim_core::aoi` selector. Stateful servers should prefer
/// `Sgf4Encoder::encode_quic_delta_aoi_for_observer` to preserve `490u` hysteresis and
/// staleness rotation across ticks.
pub fn encode_quic_delta_aoi(
    state: &RoomState,
    observer_seat: usize,
    baseline: Option<&[QuicPilotState; MAX_SEATS]>,
    base_tick: u32,
    subtick_frac: u8,
    max_bytes: usize,
    dst: &mut [u8],
) -> usize {
    let keyframe = baseline.is_none() || base_tick == 0;
    let mut known = if keyframe {
        [STATE_VACANT; MAX_SEATS]
    } else {
        [STATE_ACTIVE; MAX_SEATS]
    };
    let mut last_sent = if keyframe {
        [INITIAL_LAST_SENT; MAX_SEATS]
    } else {
        [(state.tick as i32).saturating_sub(1); MAX_SEATS]
    };
    encode_quic_delta_aoi_with_state(
        state,
        observer_seat,
        baseline,
        base_tick,
        subtick_frac,
        max_bytes,
        keyframe,
        &mut known,
        &mut last_sent,
        dst,
    )
}

/// Decode a `QDL1` XOR/bitmask datagram into `out` against `baseline`.
pub fn decode_quic_delta(
    src: &[u8],
    baseline: Option<&[QuicPilotState; MAX_SEATS]>,
    out: &mut [QuicPilotState; MAX_SEATS],
) -> Option<QuicDeltaHeader> {
    if src.len() < 36 {
        return None;
    }
    let magic = u32::from_le_bytes([src[0], src[1], src[2], src[3]]);
    if magic != QUIC_DELTA_MAGIC {
        return None;
    }
    let tick = u32::from_le_bytes([src[4], src[5], src[6], src[7]]);
    let base_tick = u32::from_le_bytes([src[8], src[9], src[10], src[11]]);
    let time = f32::from_bits(u32::from_le_bytes([src[12], src[13], src[14], src[15]]));
    let flags = src[16];
    let subtick_frac = src[17];
    let changed_pilots = src[18];
    let event_count = src[19];
    let keyframe = (flags & QUIC_DELTA_FLAG_KEYFRAME) != 0 || base_tick == 0;
    if keyframe {
        out.fill(QuicPilotState::default());
    } else {
        *out = *(baseline?);
    }

    let mut off = 36usize;
    for seat in 0..MAX_SEATS {
        let bit = (src[20 + (seat >> 3)] >> (seat & 7)) & 1;
        if bit == 0 {
            continue;
        }
        if off + 2 > src.len() {
            return None;
        }
        let fmask = u16::from_le_bytes([src[off], src[off + 1]]);
        off += 2;
        let s = &mut out[seat];
        if (fmask & (1 << 0)) != 0 {
            if off + 4 > src.len() { return None; }
            s.x_mm ^= i32::from_le_bytes([src[off], src[off + 1], src[off + 2], src[off + 3]]);
            off += 4;
        }
        if (fmask & (1 << 1)) != 0 {
            if off + 4 > src.len() { return None; }
            s.y_mm ^= i32::from_le_bytes([src[off], src[off + 1], src[off + 2], src[off + 3]]);
            off += 4;
        }
        if (fmask & (1 << 2)) != 0 {
            if off + 4 > src.len() { return None; }
            s.z_mm ^= i32::from_le_bytes([src[off], src[off + 1], src[off + 2], src[off + 3]]);
            off += 4;
        }
        if (fmask & (1 << 3)) != 0 {
            if off + 2 > src.len() { return None; }
            s.vx_cms ^= i16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 4)) != 0 {
            if off + 2 > src.len() { return None; }
            s.vy_cms ^= i16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 5)) != 0 {
            if off + 2 > src.len() { return None; }
            s.vz_cms ^= i16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 6)) != 0 {
            if off + 2 > src.len() { return None; }
            s.yaw_q ^= i16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 7)) != 0 {
            if off + 2 > src.len() { return None; }
            s.pitch_q ^= i16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 8)) != 0 {
            if off + 2 > src.len() { return None; }
            s.hp_q ^= u16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 9)) != 0 {
            if off + 2 > src.len() { return None; }
            s.shield_q ^= u16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
        if (fmask & (1 << 10)) != 0 {
            if off + 1 > src.len() { return None; }
            s.boost_q ^= src[off];
            off += 1;
        }
        if (fmask & (1 << 11)) != 0 {
            if off + 1 > src.len() { return None; }
            s.ammo_q ^= src[off];
            off += 1;
        }
        if (fmask & (1 << 12)) != 0 {
            if off + 2 > src.len() { return None; }
            s.state_bits ^= u16::from_le_bytes([src[off], src[off + 1]]);
            off += 2;
        }
    }

    Some(QuicDeltaHeader {
        tick,
        base_tick,
        time,
        flags,
        subtick_frac,
        changed_pilots,
        event_count,
    })
}

/// Compact zero-allocation wire block (`TWV1`) for sparse active tower collapses
/// and 2.5D Victoria Harbour radial wave rings.
/// Header: magic(4) + tick(4) + tower_rev(2) + wave_rev(2) + tower_count(1) + wave_count(1) + reserved(2) = 16 B.
/// Each active tower record: 36 B (id, yaw, angle, omega, flags, col_hp[12], cx, cz, h_q16?).
/// Actually we store compact 40 B: id(4)+cx(4)+cz(4)+h(4)+yaw(4)+angle(4)+omega(4)+col_hp(12)=40? Wait flags+pad: 44 B!
/// Each active wave ring: 20 B (slot:1, flags:1, pad:2, birth_tick:4, ox:4, oz:4, amp:2, wl:2 -> 20 B).
pub fn encode_tower_wave_block(state: &RoomState, dst: &mut [u8]) -> usize {
    use world_core::towers::MAX_ACTIVE_TOWERS;
    use crate::harbour::MAX_WAVE_RINGS;

    if dst.len() < 16 {
        return 0;
    }
    let mut off = 16usize;
    let mut tower_count = 0u8;
    let tn = (state.world.towers.active_count as usize).min(MAX_ACTIVE_TOWERS);
    for (i, t) in state.world.towers.slots.iter().enumerate().take(tn) {
        if !t.is_active() {
            continue;
        }
        if off + 44 > dst.len() {
            break;
        }
        dst[off..off + 4].copy_from_slice(&t.tower_id.to_le_bytes());
        dst[off + 4..off + 8].copy_from_slice(&t.cx_q16.to_le_bytes());
        dst[off + 8..off + 12].copy_from_slice(&t.cz_q16.to_le_bytes());
        dst[off + 12..off + 16].copy_from_slice(&t.h_q16.to_le_bytes());
        dst[off + 16..off + 20].copy_from_slice(&t.topple_yaw_q16.to_le_bytes());
        dst[off + 20..off + 24].copy_from_slice(&t.topple_angle_q16.to_le_bytes());
        dst[off + 24..off + 28].copy_from_slice(&t.topple_omega_q16.to_le_bytes());
        dst[off + 28..off + 40].copy_from_slice(&t.col_hp);
        dst[off + 40] = t.flags;
        dst[off + 41] = t.water_emitted;
        dst[off + 42] = t.cascade_done;
        dst[off + 43] = i as u8;
        off += 44;
        tower_count = tower_count.saturating_add(1);
    }

    let mut wave_count = 0u8;
    for (i, w) in state.waves.rings.iter().enumerate().take(MAX_WAVE_RINGS) {
        if !w.is_active() {
            continue;
        }
        if off + 24 > dst.len() {
            break;
        }
        dst[off] = i as u8;
        dst[off + 1] = w.flags;
        dst[off + 2] = 0;
        dst[off + 3] = 0;
        dst[off + 4..off + 8].copy_from_slice(&w.birth_tick.to_le_bytes());
        dst[off + 8..off + 12].copy_from_slice(&w.origin_x_q16.to_le_bytes());
        dst[off + 12..off + 16].copy_from_slice(&w.origin_z_q16.to_le_bytes());
        dst[off + 16..off + 20].copy_from_slice(&w.amplitude_q16.to_le_bytes());
        dst[off + 20..off + 24].copy_from_slice(&w.wavelength_q16.to_le_bytes());
        off += 24;
        wave_count = wave_count.saturating_add(1);
    }

    dst[0..4].copy_from_slice(&TOWER_WAVE_MAGIC.to_le_bytes());
    dst[4..8].copy_from_slice(&state.tick.to_le_bytes());
    dst[8..10].copy_from_slice(&state.world.towers.revision.to_le_bytes());
    dst[10..12].copy_from_slice(&state.waves.revision.to_le_bytes());
    dst[12] = tower_count;
    dst[13] = wave_count;
    dst[14] = 0;
    dst[15] = 0;
    off
}

/// Decode a `TWV1` tower/wave wire block into `state`. Returns `(tower_count, wave_count)`.
pub fn decode_tower_wave_block(src: &[u8], state: &mut RoomState) -> Option<(u8, u8)> {
    use world_core::towers::{MAX_ACTIVE_TOWERS, TowerStructureState};
    use crate::harbour::{HarbourWaveRing, MAX_WAVE_RINGS};

    if src.len() < 16 {
        return None;
    }
    let magic = u32::from_le_bytes([src[0], src[1], src[2], src[3]]);
    if magic != TOWER_WAVE_MAGIC {
        return None;
    }
    let tower_rev = u16::from_le_bytes([src[8], src[9]]);
    let wave_rev = u16::from_le_bytes([src[10], src[11]]);
    let tower_count = src[12];
    let wave_count = src[13];
    let mut off = 16usize;

    for _ in 0..tower_count {
        if off + 44 > src.len() {
            return None;
        }
        let tower_id = u32::from_le_bytes([src[off], src[off + 1], src[off + 2], src[off + 3]]);
        let cx_q16 = i32::from_le_bytes([src[off + 4], src[off + 5], src[off + 6], src[off + 7]]);
        let cz_q16 = i32::from_le_bytes([src[off + 8], src[off + 9], src[off + 10], src[off + 11]]);
        let h_q16 = i32::from_le_bytes([src[off + 12], src[off + 13], src[off + 14], src[off + 15]]);
        let topple_yaw_q16 = i32::from_le_bytes([src[off + 16], src[off + 17], src[off + 18], src[off + 19]]);
        let topple_angle_q16 = i32::from_le_bytes([src[off + 20], src[off + 21], src[off + 22], src[off + 23]]);
        let topple_omega_q16 = i32::from_le_bytes([src[off + 24], src[off + 25], src[off + 26], src[off + 27]]);
        let mut col_hp = [0u8; 12];
        col_hp.copy_from_slice(&src[off + 28..off + 40]);
        let flags = src[off + 40];
        let water_emitted = src[off + 41];
        let cascade_done = src[off + 42];
        let slot = src[off + 43] as usize;
        if slot < MAX_ACTIVE_TOWERS {
            let mut t = state.world.towers.slots[slot];
            if t.tower_id == 0 {
                t = TowerStructureState::empty();
            }
            t.tower_id = tower_id;
            t.cx_q16 = cx_q16;
            t.cz_q16 = cz_q16;
            t.h_q16 = h_q16;
            t.topple_yaw_q16 = topple_yaw_q16;
            t.topple_angle_q16 = topple_angle_q16;
            t.topple_omega_q16 = topple_omega_q16;
            t.col_hp = col_hp;
            t.flags = flags;
            t.water_emitted = water_emitted;
            t.cascade_done = cascade_done;
            state.world.towers.slots[slot] = t;
            if slot + 1 > state.world.towers.active_count as usize {
                state.world.towers.active_count = (slot + 1) as u16;
            }
        }
        off += 44;
    }
    state.world.towers.revision = tower_rev;

    for _ in 0..wave_count {
        if off + 24 > src.len() {
            return None;
        }
        let slot = src[off] as usize;
        let flags = src[off + 1];
        let birth_tick = u32::from_le_bytes([src[off + 4], src[off + 5], src[off + 6], src[off + 7]]);
        let origin_x_q16 = i32::from_le_bytes([src[off + 8], src[off + 9], src[off + 10], src[off + 11]]);
        let origin_z_q16 = i32::from_le_bytes([src[off + 12], src[off + 13], src[off + 14], src[off + 15]]);
        let amplitude_q16 = i32::from_le_bytes([src[off + 16], src[off + 17], src[off + 18], src[off + 19]]);
        let wavelength_q16 = i32::from_le_bytes([src[off + 20], src[off + 21], src[off + 22], src[off + 23]]);
        if slot < MAX_WAVE_RINGS {
            state.waves.rings[slot] = HarbourWaveRing {
                origin_x_q16,
                origin_z_q16,
                birth_tick,
                amplitude_q16,
                wavelength_q16,
                flags,
                pad: [0; 3],
            };
        }
        off += 24;
    }
    state.waves.revision = wave_rev;
    Some((tower_count, wave_count))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use world_core::WorldAsset;

    #[test]
    fn ack_tick_and_quic_delta_roundtrip_and_compression() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 123);
        let mut enc = Sgf4Encoder::new();
        for s in 0..10 {
            room.join_seat(s, s as u8, 0, (s % 4) as u16);
            room.x[s] = (s as f32) * 5.0;
            room.z[s] = 10.0;
        }
        enc.ack_tick(0, 10);
        enc.ack_tick(0, 12);
        assert_eq!(enc.obs_last_acked_tick[0], 12);
        assert_eq!(enc.obs_ack_mask[0] & 0b101, 0b101);
        assert!(enc.has_recent_ack(0, 20));
        assert!(!enc.has_recent_ack(0, 60));

        // Keyframe encode + decode
        let mut key_buf = [0u8; 1200];
        room.tick = 1;
        let key_len = encode_quic_delta(&room, None, 0, 0, &mut key_buf);
        assert!(key_len > 36 && key_len < 1200);
        let mut baseline = [QuicPilotState::default(); MAX_SEATS];
        let kh = decode_quic_delta(&key_buf[..key_len], None, &mut baseline).unwrap();
        assert_eq!(kh.tick, 1);
        assert_eq!(kh.base_tick, 0);
        assert_eq!(kh.changed_pilots, 10);

        // Move only seat 3; XOR delta packet must be far smaller than keyframe and round-trip exact!
        room.tick = 2;
        room.x[3] += 1.25;
        room.yaw[3] = 0.75;
        let mut d_buf = [0u8; 1200];
        let d_len = encode_quic_delta(&room, Some(&baseline), 1, 128, &mut d_buf);
        assert!(d_len < key_len / 3, "delta {} should beat keyframe {}", d_len, key_len);
        let mut decoded = [QuicPilotState::default(); MAX_SEATS];
        let dh = decode_quic_delta(&d_buf[..d_len], Some(&baseline), &mut decoded).unwrap();
        assert_eq!(dh.tick, 2);
        assert_eq!(dh.base_tick, 1);
        assert_eq!(dh.subtick_frac, 128);
        assert_eq!(dh.changed_pilots, 1);
        for s in 0..MAX_SEATS {
            if room.occupied[s] != 0 {
                assert_eq!(decoded[s], QuicPilotState::from_room(&room, s));
            }
        }
    }

    #[test]
    fn quic_delta_aoi_100p_prioritizes_observer_and_nearest_within_budget() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 777);
        room.tick = 6;
        // Fill all 100 seats: seats 0..90 far away (2000m+), observer at seat 95,
        // and nearby enemy at seat 96 right next to observer.
        for s in 0..MAX_SEATS {
            room.join_seat(s, (s & 1) as u8, 0, (s % 4) as u16);
            if s == 95 {
                room.x[s] = 100.0;
                room.z[s] = 100.0;
            } else if s == 96 {
                room.x[s] = 105.0;
                room.z[s] = 100.0;
            } else if s >= 90 {
                room.x[s] = 100.0 + ((s - 89) as f32) * 10.0;
                room.z[s] = 100.0;
            } else {
                // Distant pilots (>520u = >2.6km away) must be culled by AOI.
                room.x[s] = 900.0 + (s as f32) * 5.0;
                room.z[s] = 900.0;
            }
        }

        let mut buf = [0u8; 1200];
        let n = encode_quic_delta_aoi(&room, 95, None, 0, 0, QDL1_AOI_BUDGET_BYTES, &mut buf);
        assert!(n > 36 && n <= QDL1_AOI_BUDGET_BYTES, "len {} must stay <= {}", n, QDL1_AOI_BUDGET_BYTES);

        let mut decoded = [QuicPilotState::default(); MAX_SEATS];
        let hdr = decode_quic_delta(&buf[..n], None, &mut decoded).unwrap();
        assert_eq!(hdr.tick, 6);
        // Observer (seat 95) and nearest threat (seat 96) MUST both be present and exact!
        assert_eq!(decoded[95], QuicPilotState::from_room(&room, 95));
        assert_eq!(decoded[96], QuicPilotState::from_room(&room, 96));
        // Distant seat 0 (>2.6km away) must NOT consume datagram budget.
        assert_eq!(decoded[0], QuicPilotState::default());
    }

    #[test]
    fn twv1_tower_and_harbour_wave_roundtrip() {
        use world_core::towers::q16_from_f32;
        use crate::harbour::WAVE_FLAG_TOWER;

        let world = WorldAsset::empty();
        let mut src = RoomState::new(&world, 99);
        src.tick = 42;
        src.world.towers.register_tower(7, 0, q16_from_f32(100.0), 0, q16_from_f32(0.0), q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(30.0));
        src.world.towers.damage_at(7, q16_from_f32(104.0), 0, 100);
        src.waves.spawn_f32(120.0, 0.0, 42, 1.2, 10.0, WAVE_FLAG_TOWER);

        let mut buf = [0u8; 512];
        let n = encode_tower_wave_block(&src, &mut buf);
        assert_eq!(n, 16 + 44 + 24);

        let mut dst = RoomState::new(&world, 99);
        let (tc, wc) = decode_tower_wave_block(&buf[..n], &mut dst).unwrap();
        assert_eq!(tc, 1);
        assert_eq!(wc, 1);
        assert_eq!(dst.world.towers.slots[0].tower_id, 7);
        assert_eq!(dst.world.towers.slots[0].col_hp, src.world.towers.slots[0].col_hp);
        assert_eq!(dst.waves.rings[0], src.waves.rings[0]);
    }

    type Sgf4EventRow = (u8, u16, i32, i32, i32, i32, i32);
    type Sgf4Summary = (Vec<u8>, Vec<u8>, Vec<u8>, Vec<Sgf4EventRow>);

    /// Minimal SGF4 frame reader for verifying encoded seat IDs, distant IDs, and events.
    fn parse_sgf4_summary(buf: &[u8]) -> Sgf4Summary {
        assert!(buf.len() >= 26);
        assert_eq!(u32::from_le_bytes([buf[0], buf[1], buf[2], buf[3]]), BINARY_OW_MAGIC);
        let updated_n = buf[19] as usize;
        let vacated_n = buf[20] as usize;
        let distant_n = buf[21] as usize;
        let ev_n = u16::from_le_bytes([buf[22], buf[23]]) as usize;
        let mut off = 26usize;
        let mut updated = Vec::new();
        for _ in 0..updated_n {
            let id = buf[off];
            updated.push(id);
            let sf = buf[off + 3];
            let lo = u32::from_le_bytes([buf[off + 6], buf[off + 7], buf[off + 8], buf[off + 9]]);
            let hi = u16::from_le_bytes([buf[off + 10], buf[off + 11]]);
            off += 12;
            for k in 0..22 {
                let tag = if k < 16 { (lo >> (k * 2)) & 3 } else { ((hi >> ((k - 16) * 2)) & 3) as u32 };
                off += match tag {
                    TAG_U16 | TAG_M16 => 2,
                    TAG_F32 => 4,
                    _ => 0,
                };
            }
            if (sf & 32) != 0 {
                let nlen = buf[off] as usize;
                off += 1 + nlen;
            }
            if (sf & 128) != 0 {
                off += 2;
            }
        }
        let vacated = buf[off..off + vacated_n].to_vec();
        off += vacated_n;
        let distant = buf[off..off + distant_n].to_vec();
        off += distant_n;
        let mut events = Vec::new();
        for _ in 0..ev_n {
            let kind = buf[off];
            let mask = u16::from_le_bytes([buf[off + 1], buf[off + 2]]);
            off += 3;
            let mut ev_id = -1i32;
            let mut weapon = -1i32;
            let mut hand = -1i32;
            let mut scoped = 0i32;
            let mut amount = -1i32;
            for k in 0..14 {
                if (mask & (1 << k)) == 0 {
                    continue;
                }
                let val_i32 = i32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]]);
                off += 4;
                match k {
                    0 => ev_id = val_i32,
                    5 => amount = val_i32,
                    7 => weapon = val_i32,
                    8 => hand = val_i32,
                    12 => scoped = val_i32,
                    _ => {}
                }
            }
            events.push((kind, mask, ev_id, weapon, hand, scoped, amount));
        }
        (updated, vacated, distant, events)
    }

    #[test]
    fn sgf4_and_qdl1_sniper_cone_700u_global_shot_and_distance_sorting() {
        use crate::SimEvent;
        use crate::{EV_FRACTURE, EV_SHOT};

        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 12345);
        let mut enc = Sgf4Encoder::new();

        // Shooter at (0, 90, 350) aiming along -Z (yaw = 0, pitch = 0) with Weapon 5 scoped.
        room.join_seat(0, 0, 0, 0);
        room.x[0] = 0.0;
        room.y[0] = 90.0;
        room.z[0] = 350.0;
        room.yaw[0] = 0.0;
        room.pitch[0] = 0.0;
        room.weapon[0] = 5;
        room.scoping[0] = 1;

        // Victim 700u away directly in shooter's inner reticle cone (cos = 1.0 >= 0.985).
        room.join_seat(1, 1, 0, 0);
        room.x[1] = 0.0;
        room.y[1] = 90.0;
        room.z[1] = -350.0;

        // Distant harbour bystander (460u from impact, >460u from shooter).
        room.join_seat(2, 1, 0, 0);
        room.x[2] = 300.0;
        room.y[2] = 90.0;
        room.z[2] = 0.0;

        room.tick = 1;
        room.events.push(SimEvent {
            kind: EV_SHOT,
            id: 0,
            target: 1,
            weapon: 5,
            flags: 4, // scoped
            x: 0.0,
            y: 91.6,
            z: -350.0,
            amount: 210.0,
            combo: 0,
        });
        // Distant collapse cue (amount = 0) 850u away in XZ reaches bystander globally.
        room.events.push(SimEvent {
            kind: EV_FRACTURE,
            id: 1,
            target: -1,
            weapon: 0,
            flags: 0,
            x: 300.0,
            y: 20.0,
            z: -850.0,
            amount: 0.0,
            combo: 0,
        });

        enc.encode_all_observers(&room);

        // Sniper (seat 0) sees 700u victim (seat 1) as active, NOT distant.
        let s0 = &enc.out_buf[enc.out_offsets[0] as usize..(enc.out_offsets[0] + enc.out_lens[0]) as usize];
        let (u0, _, d0, _) = parse_sgf4_summary(s0);
        assert!(u0.contains(&1), "scoping sniper must see 700u inner-cone target");
        assert!(!d0.contains(&1));

        // Bystander (seat 2) receives global scoped sniper shot WITH weapon=5, hand=3, scoped=1
        // AND secondary collapse fracture (amount == 0) at 850u.
        let s2 = &enc.out_buf[enc.out_offsets[2] as usize..(enc.out_offsets[2] + enc.out_lens[2]) as usize];
        let (u2, _, _, ev2) = parse_sgf4_summary(s2);
        assert!(ev2.iter().any(|&(k, _, id, w, h, sc, _)| k == EV_SHOT && id == 0 && w == 5 && h == 3 && sc == 1));
        assert!(ev2.iter().any(|&(k, _, _, _, _, _, amt)| k == EV_FRACTURE && amt == 0));
        assert!(u2.contains(&0), "scoped sniper shooter promoted as threat for bystander");

        // On subsequent delta ticks (no events), victim stays synced at 60Hz while scoped!
        room.events.clear();
        for t in 2..=5u32 {
            room.tick = t;
            enc.encode_all_observers(&room);
            let st = &enc.out_buf[enc.out_offsets[0] as usize..(enc.out_offsets[0] + enc.out_lens[0]) as usize];
            let (ut, _, dt, _) = parse_sgf4_summary(st);
            assert!(ut.contains(&1), "700u inner-cone target must stay 60Hz on tick {}", t);
            assert!(!dt.contains(&1));
        }

        // Unscope -> victim at 700u is immediately culled into distant_ids!
        room.scoping[0] = 0;
        room.tick = 6;
        enc.encode_all_observers(&room);
        let su = &enc.out_buf[enc.out_offsets[0] as usize..(enc.out_offsets[0] + enc.out_lens[0]) as usize];
        let (uu, _, du, _) = parse_sgf4_summary(su);
        assert!(!uu.contains(&1));
        assert!(du.contains(&1), "700u target must cull when unscoped");

        // Verify QDL1 parity: 700u inner-cone target synced when scoped, culled when unscoped.
        room.scoping[0] = 1;
        let mut qenc = Sgf4Encoder::new();
        let mut qbuf = [0u8; 1200];
        let mut decoded = [QuicPilotState::default(); MAX_SEATS];
        let qn1 = qenc.encode_quic_delta_aoi_for_observer(&room, 0, None, 0, 0, QDL1_AOI_BUDGET_BYTES, &mut qbuf);
        assert!(qn1 <= QDL1_AOI_BUDGET_BYTES);
        decode_quic_delta(&qbuf[..qn1], None, &mut decoded).unwrap();
        assert_eq!(decoded[1], QuicPilotState::from_room(&room, 1), "QDL1 must include 700u target when scoped");

        room.scoping[0] = 0;
        let mut qenc2 = Sgf4Encoder::new();
        let qn2 = qenc2.encode_quic_delta_aoi_for_observer(&room, 0, None, 0, 0, QDL1_AOI_BUDGET_BYTES, &mut qbuf);
        decode_quic_delta(&qbuf[..qn2], None, &mut decoded).unwrap();
        assert_eq!(decoded[1], QuicPilotState::default(), "QDL1 must cull 700u target when unscoped");

        // Verify SGF4 distance sorting: seats 0..20 at 90u must NOT beat seat 95 at 5u from observer 96.
        let mut room2 = RoomState::new(&world, 999);
        let mut enc2 = Sgf4Encoder::new();
        room2.join_seat(96, 0, 0, 0);
        room2.x[96] = 0.0;
        room2.z[96] = 0.0;
        room2.join_seat(95, 1, 0, 0);
        room2.x[95] = 5.0;
        room2.z[95] = 0.0;
        for s in 0..20 {
            room2.join_seat(s, 1, 0, 0);
            room2.x[s] = 90.0;
            room2.z[s] = (s as f32) * 0.1;
        }
        room2.tick = 1;
        enc2.encode_all_observers(&room2); // full sync
        room2.tick = 2;
        enc2.encode_all_observers(&room2); // steady-state MAX_NEAR_60HZ = 14
        let sf = &enc2.out_buf[enc2.out_offsets[96] as usize..(enc2.out_offsets[96] + enc2.out_lens[96]) as usize];
        let (uf, _, _, _) = parse_sgf4_summary(sf);
        assert!(uf.contains(&95), "closest seat 95 (5u) must always beat farther low-ID seats 0..19 (90u)");
    }

    #[test]
    fn qdl1_tracked_baseline_evicts_unscoped_ghost_under_packet_loss_and_packs_events() {
        use crate::{EV_HIT, EV_SHOT, SimEvent};

        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 777);
        let mut enc = Sgf4Encoder::new();

        // Seat 0 scoping along -Z at Seat 1 (700u away).
        room.join_seat(0, 0, 0, 0);
        room.x[0] = 0.0;
        room.y[0] = 80.0;
        room.z[0] = 350.0;
        room.yaw[0] = 0.0;
        room.weapon[0] = 5;
        room.scoping[0] = 1;

        room.join_seat(1, 1, 0, 0);
        room.x[1] = 0.0;
        room.y[1] = 80.0;
        room.z[1] = -350.0;

        let mut buf = [0u8; 1200];
        let mut srv_tick1_view = [QuicPilotState::default(); MAX_SEATS];
        let mut cli_tick1_view = [QuicPilotState::default(); MAX_SEATS];

        // Tick 1 (keyframe): Seat 1 is in 900u sniper cone -> synced + scoped shot event packed!
        room.tick = 1;
        room.events.push(SimEvent {
            kind: EV_SHOT,
            id: 0,
            target: 1,
            weapon: 5,
            flags: 4, // scoped
            x: 0.0,
            y: 81.6,
            z: 350.0,
            amount: 210.0,
            combo: 0,
        });
        room.events.push(SimEvent {
            kind: EV_HIT,
            id: 0,
            target: 1,
            weapon: 5,
            flags: 1, // crit
            x: 0.0,
            y: 81.6,
            z: -350.0,
            amount: 210.0,
            combo: 0,
        });
        let n1 = enc.encode_quic_delta_aoi_for_observer_tracked(
            &room,
            0,
            None,
            0,
            128,
            QDL1_AOI_BUDGET_BYTES,
            Some(&mut srv_tick1_view),
            &mut buf,
        );
        let hdr1 = decode_quic_delta(&buf[..n1], None, &mut cli_tick1_view).unwrap();
        assert_eq!(hdr1.event_count, 2, "both EV_SHOT and EV_HIT must pack inside QDL1");
        assert_eq!(srv_tick1_view, cli_tick1_view);
        assert_ne!(cli_tick1_view[1].state_bits & (1 << 9), 0, "Seat 1 active while scoped");

        // Tick 2: Observer 0 unscopes, AND UDP datagram for tick 2 is LOST in transit!
        room.events.clear();
        room.scoping[0] = 0;
        room.tick = 2;
        let mut srv_tick2_dropped = [QuicPilotState::default(); MAX_SEATS];
        let _n2_lost = enc.encode_quic_delta_aoi_for_observer_tracked(
            &room,
            0,
            Some(&srv_tick1_view),
            1,
            0,
            QDL1_AOI_BUDGET_BYTES,
            Some(&mut srv_tick2_dropped),
            &mut buf,
        );

        // Tick 3: Client still only acked tick 1 (`srv_tick1_view`), while `obs_known[1]` is already DISTANT!
        // Server MUST still detect `(srv_tick1_view[1].state_bits & (1 << 9)) != 0` and re-emit zero_base eviction!
        room.tick = 3;
        let mut srv_tick3_view = [QuicPilotState::default(); MAX_SEATS];
        let mut cli_tick3_view = [QuicPilotState::default(); MAX_SEATS];
        let n3 = enc.encode_quic_delta_aoi_for_observer_tracked(
            &room,
            0,
            Some(&srv_tick1_view),
            1,
            0,
            QDL1_AOI_BUDGET_BYTES,
            Some(&mut srv_tick3_view),
            &mut buf,
        );
        decode_quic_delta(&buf[..n3], Some(&cli_tick1_view), &mut cli_tick3_view).unwrap();
        assert_eq!(srv_tick3_view, cli_tick3_view);
        assert_eq!(
            cli_tick3_view[1],
            QuicPilotState::default(),
            "Seat 1 ghost clone must self-heal to vacant/distant even after tick 2 UDP loss"
        );
    }
}

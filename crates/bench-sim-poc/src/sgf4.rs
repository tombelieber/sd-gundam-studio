// Zero-allocation SGF4 (0x53474634) binary delta snapshot encoder matching
// arena/network-binary-ow.mjs decodeOpenWorldFrame() byte-for-byte,
// including Sibling 1 (a4af999) sf bit 7 (128) -> u16 unitId LE trailer.

use alloc::vec;
use alloc::vec::Vec;
use crate::sim::{MAX_SEATS, RoomState};

pub const BINARY_OW_MAGIC: u32 = 0x5347_4634; // 'SGF4'
const TAG_ZERO: u32 = 0;
const TAG_U16: u32 = 1;
const TAG_M16: u32 = 2;
const TAG_F32: u32 = 3;

const NEAR_R2: f32 = 95.0 * 95.0;
const MID_R2: f32 = 240.0 * 240.0;
const FAR_R2: f32 = 520.0 * 520.0;
const EVENT_R2: f32 = 220.0 * 220.0;
const MAX_NEAR: usize = 14;
const MAX_MID: usize = 8;
const MAX_FAR: usize = 5;
const MAX_EVENTS_PER_FRAME: usize = 36;
const SLICE_CAP: usize = 112;
const SGF4_OUT_CAP: usize = 512 * 1024; // 512 KB shared staging buffer for all 50 observer frames

#[inline(always)]
fn classify_field(v: f32) -> u32 {
    if v == 0.0 {
        return TAG_ZERO;
    }
    if v > 0.0 && v <= 65535.0 {
        let iv = v as i32;
        if (iv as f32) == v {
            return TAG_U16;
        }
    }
    let scaled = v * 1000.0;
    if scaled >= -32768.0 && scaled <= 32767.0 {
        let q = if scaled >= 0.0 { (scaled + 0.5) as i32 } else { (scaled - 0.5) as i32 };
        let diff = v - (q as f32) * 0.001;
        if diff >= -0.0005 && diff <= 0.0005 && q >= -32768 && q <= 32767 {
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
            let q = if s >= 0.0 { (s + 0.5) as i32 } else { (s - 0.5) as i32 };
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
    pub obs_known: Vec<u8>, // MAX_SEATS * MAX_SEATS
    pub out_buf: Vec<u8>,
    pub out_offsets: [u32; MAX_SEATS],
    pub out_lens: [u32; MAX_SEATS],
    pub total_bytes_last_tick: usize,
    pub checksum_last_tick: u32,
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
            obs_known: vec![0u8; MAX_SEATS * MAX_SEATS],
            out_buf: vec![0u8; SGF4_OUT_CAP],
            out_offsets: [0; MAX_SEATS],
            out_lens: [0; MAX_SEATS],
            total_bytes_last_tick: 0,
            checksum_last_tick: 0,
        }
    }

    pub fn approx_bytes(&self) -> usize {
        self.slice_no_name.len()
            + self.slice_with_name.len()
            + self.obs_known.len()
            + self.out_buf.len()
            + core::mem::size_of::<Self>()
    }

    #[inline(always)]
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
            0.0, // skill
            state.sp[id],
            state.respawn[id],
            0.0, // shield legacy
            state.invuln[id],
            state.damage_dealt[id] as f32,
            0.0, // healing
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
        let sf = (0u8) // wireBot = 0
            | ((state.dashing[id] & 1) << 1)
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
            // Deterministic short ASCII callsign "P00".."P49" (3 bytes).
            dst[off] = 3;
            dst[off + 1] = b'P';
            dst[off + 2] = b'0' + ((id / 10) as u8);
            dst[off + 3] = b'0' + ((id % 10) as u8);
            off += 4;
        }
        if unit > 0 {
            let ub = unit.to_le_bytes();
            dst[off] = ub[0];
            dst[off + 1] = ub[1];
            off += 2;
        }
        off
    }

    pub fn encode_all_observers(&mut self, state: &RoomState) -> (usize, u32) {
        let n = state.active_pilots;
        // 1. Pre-encode each active pilot slice once per tick (no-name + name variant).
        for id in 0..n {
            let s0 = id * SLICE_CAP;
            let l0 = Self::encode_pilot_slice(state, id, false, &mut self.slice_no_name[s0..s0 + SLICE_CAP]);
            self.slice_no_name_len[id] = l0 as u8;
            let l1 = Self::encode_pilot_slice(state, id, true, &mut self.slice_with_name[s0..s0 + SLICE_CAP]);
            self.slice_with_name_len[id] = l1 as u8;
        }

        let tick = state.tick;
        let mut cursor = 0usize;
        let mut checksum = 0u32;

        // 2. Encode each observer's AOI-filtered SGF4 frame into contiguous out_buf.
        for obs in 0..n {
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
            let ox = state.x[obs];
            let oy = state.y[obs];
            let oz = state.z[obs];

            // Always emit self first.
            let mut updated_count = 0u8;
            let mut distant_ids = [0u8; MAX_SEATS];
            let mut distant_count = 0usize;
            let know_base = obs * MAX_SEATS;

            {
                let src = if full_sync { &self.slice_with_name } else { &self.slice_no_name };
                let slen = if full_sync { self.slice_with_name_len[obs] as usize } else { self.slice_no_name_len[obs] as usize };
                let s0 = obs * SLICE_CAP;
                self.out_buf[off..off + slen].copy_from_slice(&src[s0..s0 + slen]);
                off += slen;
                updated_count += 1;
                self.obs_known[know_base + obs] = 1;
            }

            let mut near_sent = 0usize;
            let mut mid_sent = 0usize;
            let mut far_sent = 0usize;
            for id in 0..n {
                if id == obs {
                    continue;
                }
                let dx = state.x[id] - ox;
                let dy = state.y[id] - oy;
                let dz = state.z[id] - oz;
                let d2 = dx * dx + dy * dy + dz * dz;
                let known = self.obs_known[know_base + id];
                let emit = if d2 > FAR_R2 {
                    if full_sync || known != 2 {
                        distant_ids[distant_count] = id as u8;
                        distant_count += 1;
                        self.obs_known[know_base + id] = 2;
                    }
                    false
                } else if full_sync || known != 1 {
                    true
                } else if d2 <= NEAR_R2 {
                    if near_sent < MAX_NEAR {
                        near_sent += 1;
                        true
                    } else {
                        false
                    }
                } else if d2 <= MID_R2 {
                    if mid_sent < MAX_MID && ((tick as usize + id) % 3 == 0) {
                        mid_sent += 1;
                        true
                    } else {
                        false
                    }
                } else if far_sent < MAX_FAR && ((tick as usize + id) % 10 == 0) {
                    far_sent += 1;
                    true
                } else {
                    false
                };

                if emit && off + SLICE_CAP < self.out_buf.len() {
                    let need_name = full_sync || known != 1;
                    let src = if need_name { &self.slice_with_name } else { &self.slice_no_name };
                    let slen = if need_name { self.slice_with_name_len[id] as usize } else { self.slice_no_name_len[id] as usize };
                    let s0 = id * SLICE_CAP;
                    self.out_buf[off..off + slen].copy_from_slice(&src[s0..s0 + slen]);
                    off += slen;
                    updated_count += 1;
                    self.obs_known[know_base + id] = 1;
                }
            }

            // Distant seat IDs
            for d in 0..distant_count {
                if off < self.out_buf.len() {
                    self.out_buf[off] = distant_ids[d];
                    off += 1;
                }
            }

            // Relevant combat events (compatible with network-binary-ow.mjs EVENT_EXTRA_KEYS).
            // EVENT_EXTRA_KEYS indices: 0=id, 1=target, 2=x, 3=y, 4=z
            let mut ev_count = 0u16;
            for ev in state.events.iter() {
                if ev_count as usize >= MAX_EVENTS_PER_FRAME || off + 24 >= self.out_buf.len() {
                    break;
                }
                let touches = ev.id as usize == obs || ev.target == obs as i8;
                let dx = ev.x - ox;
                let dy = ev.y - oy;
                let dz = ev.z - oz;
                if !touches && ev.kind != 13 && dx * dx + dy * dy + dz * dz > EVENT_R2 {
                    continue;
                }
                self.out_buf[off] = ev.kind;
                off += 1;
                let mask: u16 = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4);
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
                ev_count += 1;
            }

            // Authoritative world damage ledger delta (sent on fullSync or revision change).
            let mut dmg_pairs = 0u16;
            if (full_sync || self.obs_dmg_rev[obs] != state.world.dmg_revision) && state.world.dmg_len > 0 {
                // On steady ticks send changed/recent slice so frame stays compact for WS/QUIC MTU.
                let send_len = if full_sync {
                    state.world.dmg_len.min(64)
                } else {
                    state.world.dmg_len.min(16)
                };
                // network-damage.mjs expects strictly ascending gap > 0 IDs.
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

            // Write 26-byte SGF4 header.
            let h = &mut self.out_buf[frame_start..frame_start + 26];
            h[0..4].copy_from_slice(&BINARY_OW_MAGIC.to_le_bytes());
            h[4..8].copy_from_slice(&next_seq.to_le_bytes());
            h[8..12].copy_from_slice(&base_seq.to_le_bytes());
            h[12..16].copy_from_slice(&state.time.to_bits().to_le_bytes());
            h[16] = 1u8 | (if full_sync { 2 } else { 0 }); // pvp=1, fullSync
            h[17] = MAX_SEATS as u8;
            h[18] = n as u8;
            h[19] = updated_count;
            h[20] = 0; // vacatedCount
            h[21] = distant_count as u8;
            h[22..24].copy_from_slice(&ev_count.to_le_bytes());
            h[24..26].copy_from_slice(&dmg_pairs.to_le_bytes());

            let frame_len = off - frame_start;
            self.out_offsets[obs] = frame_start as u32;
            self.out_lens[obs] = frame_len as u32;
            checksum = checksum.wrapping_mul(31).wrapping_add(frame_len as u32).wrapping_add(self.out_buf[frame_start + 19] as u32);
            cursor = off;
        }

        self.total_bytes_last_tick = cursor;
        self.checksum_last_tick = checksum;
        (cursor, checksum)
    }
}

// Canonical zero-allocation `no_std` Area-of-Interest (AOI) selector matching
// `arena/world-interest.mjs` and `arena/sniper-scope.mjs` across all Rust
// transports (`SGF4`, `QDL1`, and `dedicated-server`).
//
// Canonical forward vector matches JS (`arena/sim-aim.mjs`, `arena/sniper-scope.mjs`)
// and `crates/sim-core/src/kernel.rs`: `yaw = 0, pitch = 0` faces `-Z`, right = `+X`.

use crate::{EV_FRACTURE, EV_KILL, EV_SHOT, MAX_EVENTS, MAX_SEATS, RoomState, SimEvent};
use world_core::math::{det_sin_cos, det_sqrt};

// Spatial relevance radii (world units; 1 unit = 5 m in HUD scale).
pub const NEAR_RADIUS: f32 = 95.0;
pub const MID_RADIUS: f32 = 240.0;
pub const FAR_RADIUS: f32 = 520.0;
pub const REENTER_RADIUS: f32 = 490.0; // 30-unit approach hysteresis
pub const EVENT_RADIUS: f32 = 220.0;
pub const FRACTURE_RADIUS: f32 = 260.0;
pub const SNIPER_INTEREST_RANGE: f32 = 900.0;

pub const NEAR_R2: f32 = NEAR_RADIUS * NEAR_RADIUS;
pub const MID_R2: f32 = MID_RADIUS * MID_RADIUS;
pub const FAR_R2: f32 = FAR_RADIUS * FAR_RADIUS;
pub const REENTER_R2: f32 = REENTER_RADIUS * REENTER_RADIUS;
pub const EVENT_R2: f32 = EVENT_RADIUS * EVENT_RADIUS;
pub const FRACTURE_R2: f32 = FRACTURE_RADIUS * FRACTURE_RADIUS;
pub const SNIPER_INTEREST_R2: f32 = SNIPER_INTEREST_RANGE * SNIPER_INTEREST_RANGE;

// Sniper optic cone override constants (`arena/sniper-scope.mjs`, `arena/world-interest.mjs`).
pub const SNIPER_WEAPON: u8 = 5;
pub const SNIPER_OUTER_CONE_COS: f32 = 0.84;
pub const SNIPER_INNER_CONE_COS: f32 = 0.985;
pub const EV_SHOT_SCOPED_FLAG: u8 = 4;
pub const SNIPER_WIRE_HAND: i32 = 3;

// Per-tier budgets & cadences.
pub const MAX_NEAR_60HZ: usize = 14;
pub const MAX_CLUSTER_ROTATE: usize = 12;
pub const MAX_MID_PER_TICK: usize = 8;
pub const MAX_FAR_PER_TICK: usize = 5;
pub const MAX_EVENTS_PER_TICK: usize = 36;
pub const MAX_URGENT_KILLS: usize = 16;
pub const MAX_URGENT_SNIPER_SHOTS: usize = 24;
pub const INITIAL_LAST_SENT: i32 = -1000;

// Observer per-seat knowledge state (matches `world-interest.mjs`).
pub const STATE_VACANT: u8 = 0;
pub const STATE_ACTIVE: u8 = 1;
pub const STATE_DISTANT: u8 = 2;

/// Canonical forward unit vector matching `arena/sim-aim.mjs` & `arena/sniper-scope.mjs`
/// (`yaw = 0, pitch = 0` faces `-Z`, right = `+X`).
#[inline]
pub fn forward_vec(yaw: f32, pitch: f32) -> [f32; 3] {
    let (sy, cy) = det_sin_cos(yaw);
    let (sp, cp) = det_sin_cos(pitch);
    [sy * cp, sp, -cy * cp]
}

/// 3D angular cone check matching `inSniperCone()` in `arena/sniper-scope.mjs`.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn in_sniper_cone(
    ox: f32,
    oy: f32,
    oz: f32,
    yaw: f32,
    pitch: f32,
    tx: f32,
    ty: f32,
    tz: f32,
    min_cos: f32,
) -> bool {
    let dx = tx - ox;
    let dy = ty - oy;
    let dz = tz - oz;
    let dist = det_sqrt(dx * dx + dy * dy + dz * dz);
    if dist < 1e-4 {
        return true;
    }
    let [fx, fy, fz] = forward_vec(yaw, pitch);
    (dx * fx + dy * fy + dz * fz) / dist >= min_cos
}

#[inline(always)]
pub fn observer_is_scoping(state: &RoomState, obs: usize) -> bool {
    obs < MAX_SEATS && state.scoping[obs] != 0 && state.weapon[obs] == SNIPER_WEAPON
}

#[inline(always)]
pub fn is_scoped_sniper_shot(ev: &SimEvent) -> bool {
    ev.kind == EV_SHOT && ev.weapon == SNIPER_WEAPON && (ev.flags & EV_SHOT_SCOPED_FLAG) != 0
}

#[derive(Clone, Copy, Debug)]
struct PilotCand {
    id: u8,
    d2: f32,
    stale: i32,
}

const EMPTY_CAND: PilotCand = PilotCand {
    id: 0,
    d2: 0.0,
    stale: 0,
};

/// Stack-only selection result for a single observer tick. Zero heap allocations.
pub struct AoiSelection {
    pub emit_ids: [u8; MAX_SEATS],
    pub emit_need_name: [bool; MAX_SEATS],
    pub emit_count: usize,
    pub vacated_ids: [u8; MAX_SEATS],
    pub vacated_count: usize,
    pub distant_ids: [u8; MAX_SEATS],
    pub distant_count: usize,
    pub event_indices: [u16; MAX_EVENTS_PER_TICK],
    pub event_count: usize,
}

impl Default for AoiSelection {
    fn default() -> Self {
        Self::new()
    }
}

impl AoiSelection {
    pub const fn new() -> Self {
        Self {
            emit_ids: [0; MAX_SEATS],
            emit_need_name: [false; MAX_SEATS],
            emit_count: 0,
            vacated_ids: [0; MAX_SEATS],
            vacated_count: 0,
            distant_ids: [0; MAX_SEATS],
            distant_count: 0,
            event_indices: [0; MAX_EVENTS_PER_TICK],
            event_count: 0,
        }
    }

    #[inline(always)]
    fn push_emit(&mut self, id: u8, need_name: bool) {
        if self.emit_count < MAX_SEATS {
            self.emit_ids[self.emit_count] = id;
            self.emit_need_name[self.emit_count] = need_name;
            self.emit_count += 1;
        }
    }
}

#[inline(always)]
fn cand_before(a: PilotCand, b: PilotCand, by_stale: bool) -> bool {
    if by_stale && a.stale != b.stale {
        return a.stale > b.stale;
    }
    if a.d2 != b.d2 {
        return a.d2 < b.d2;
    }
    a.id < b.id
}

/// Compact `no_std` Shellsort (avoids ~25 KB of Rust `ipnsort` wasm32 monomorphization bloat
/// while staying `O(N log^2 N)` for `N <= MAX_SEATS`).
fn sort_cands(slice: &mut [PilotCand], by_stale: bool) {
    let len = slice.len();
    if len < 2 {
        return;
    }
    for gap in [57usize, 23, 10, 4, 1] {
        if gap >= len {
            continue;
        }
        for i in gap..len {
            let tmp = slice[i];
            let mut j = i;
            while j >= gap && cand_before(tmp, slice[j - gap], by_stale) {
                slice[j] = slice[j - gap];
                j -= gap;
            }
            slice[j] = tmp;
        }
    }
}

fn sort_events_by_dist(slice: &mut [(u16, f32)]) {
    let len = slice.len();
    if len < 2 {
        return;
    }
    for gap in [57usize, 23, 10, 4, 1] {
        if gap >= len {
            continue;
        }
        for i in gap..len {
            let tmp = slice[i];
            let mut j = i;
            while j >= gap && tmp.1 < slice[j - gap].1 {
                slice[j] = slice[j - gap];
                j -= gap;
            }
            slice[j] = tmp;
        }
    }
}

/// Filter `state.events` for observer `obs`, populating `threat_set` with
/// attackers/victims touching `obs` and shooters of global scoped sniper shots.
/// Matches `filterEvents()` in `arena/world-interest.mjs`.
pub fn filter_events(
    state: &RoomState,
    obs: usize,
    observer_scoping: bool,
    threat_set: &mut [bool; MAX_SEATS],
    out_indices: &mut [u16; MAX_EVENTS_PER_TICK],
) -> usize {
    let raw = &state.events;
    if raw.is_empty() {
        return 0;
    }
    let ox = state.x[obs];
    let oy = state.y[obs];
    let oz = state.z[obs];
    let oyaw = state.yaw[obs];
    let opitch = state.pitch[obs];

    let mut urgent = [0u16; MAX_EVENTS];
    let mut urgent_len = 0usize;
    let mut nearby = [(0u16, 0.0f32); MAX_EVENTS];
    let mut nearby_len = 0usize;

    for (idx, ev) in raw.iter().enumerate() {
        let idx_u16 = idx as u16;
        let is_fracture = ev.kind == EV_FRACTURE;
        let ev_id = ev.id as usize;
        let touches_self = ev_id == obs || (!is_fracture && ev.target == obs as i8);
        if touches_self {
            if urgent_len < MAX_EVENTS {
                urgent[urgent_len] = idx_u16;
                urgent_len += 1;
            }
            if ev_id < MAX_SEATS && ev_id != obs {
                threat_set[ev_id] = true;
            }
            if !is_fracture && ev.target >= 0 {
                let tid = ev.target as usize;
                if tid < MAX_SEATS && tid != obs {
                    threat_set[tid] = true;
                }
            }
            continue;
        }
        if ev.kind == EV_KILL {
            if urgent_len < MAX_URGENT_KILLS {
                urgent[urgent_len] = idx_u16;
                urgent_len += 1;
            }
            continue;
        }
        if is_scoped_sniper_shot(ev) {
            if urgent_len < MAX_URGENT_SNIPER_SHOTS {
                urgent[urgent_len] = idx_u16;
                urgent_len += 1;
                if ev_id < MAX_SEATS && ev_id != obs {
                    threat_set[ev_id] = true;
                }
            }
            continue;
        }
        let dx = ev.x - ox;
        let dz = ev.z - oz;
        if is_fracture {
            let h2 = dx * dx + dz * dz;
            let limit = if ev.amount == 0.0
                || (observer_scoping
                    && in_sniper_cone(
                        ox,
                        oy,
                        oz,
                        oyaw,
                        opitch,
                        ev.x,
                        ev.y,
                        ev.z,
                        SNIPER_OUTER_CONE_COS,
                    ))
            {
                SNIPER_INTEREST_R2
            } else {
                FRACTURE_R2
            };
            if h2 <= limit && nearby_len < MAX_EVENTS {
                nearby[nearby_len] = (idx_u16, h2);
                nearby_len += 1;
            }
        } else {
            let dy = ev.y - oy;
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 <= EVENT_R2 && nearby_len < MAX_EVENTS {
                nearby[nearby_len] = (idx_u16, d2);
                nearby_len += 1;
            }
        }
    }

    if urgent_len >= MAX_EVENTS_PER_TICK {
        let mut kept_fracture: Option<u16> = None;
        if urgent_len > MAX_EVENTS_PER_TICK {
            let mut i = urgent_len;
            while i > MAX_EVENTS_PER_TICK {
                i -= 1;
                let ev = &raw[urgent[i] as usize];
                if ev.kind == EV_FRACTURE && ev.amount == 0.0 {
                    kept_fracture = Some(urgent[i]);
                    break;
                }
            }
        }
        out_indices.copy_from_slice(&urgent[..MAX_EVENTS_PER_TICK]);
        if let Some(fidx) = kept_fracture {
            out_indices[MAX_EVENTS_PER_TICK - 1] = fidx;
        }
        return MAX_EVENTS_PER_TICK;
    }

    out_indices[..urgent_len].copy_from_slice(&urgent[..urgent_len]);
    if nearby_len == 0 {
        return urgent_len;
    }
    let avail = MAX_EVENTS_PER_TICK - urgent_len;
    let take = if nearby_len > avail {
        sort_events_by_dist(&mut nearby[..nearby_len]);
        avail
    } else {
        nearby_len
    };
    for k in 0..take {
        out_indices[urgent_len + k] = nearby[k].0;
    }
    urgent_len + take
}

/// Pure, read-only canonical AOI selection for `obs` (does NOT mutate `obs_known` or `obs_last_sent`).
/// Callers commit only the pilots they actually emit (crucial when a byte budget like `QDL1_AOI_BUDGET_BYTES`
/// skips tail entries so they remain stale/unseen and get prioritized next tick).
pub fn select_for_observer(
    state: &RoomState,
    obs: usize,
    full_sync: bool,
    obs_known: &[u8],
    obs_last_sent: &[i32],
    out: &mut AoiSelection,
) {
    out.emit_count = 0;
    out.vacated_count = 0;
    out.distant_count = 0;
    out.event_count = 0;
    if obs >= MAX_SEATS || state.occupied[obs] == 0 {
        return;
    }

    let ox = state.x[obs];
    let oy = state.y[obs];
    let oz = state.z[obs];
    let oyaw = state.yaw[obs];
    let opitch = state.pitch[obs];
    let tick_i32 = state.tick as i32;
    let tick_usize = state.tick as usize;
    let observer_scoping = observer_is_scoping(state, obs);

    let mut threat_set = [false; MAX_SEATS];
    let my_tgt = state.target[obs];
    if my_tgt >= 0 && (my_tgt as usize) < MAX_SEATS {
        threat_set[my_tgt as usize] = true;
    }
    out.event_count = filter_events(
        state,
        obs,
        observer_scoping,
        &mut threat_set,
        &mut out.event_indices,
    );

    // 1. Always emit self first at 60 Hz.
    out.push_emit(obs as u8, full_sync || obs_known[obs] != STATE_ACTIVE);

    // 2. Detect newly vacated seats on delta frames.
    if !full_sync {
        for id in 0..MAX_SEATS {
            if state.occupied[id] == 0 && obs_known[id] != STATE_VACANT {
                out.vacated_ids[out.vacated_count] = id as u8;
                out.vacated_count += 1;
            }
        }
    }

    // 3. Bucket remote occupied seats by 3D distance, threat status, hysteresis, and sniper optic cone.
    let mut threat_list = [EMPTY_CAND; MAX_SEATS];
    let mut threat_len = 0usize;
    let mut reenter_list = [EMPTY_CAND; MAX_SEATS];
    let mut reenter_len = 0usize;
    let mut promo_near = [EMPTY_CAND; MAX_SEATS];
    let mut promo_near_len = 0usize;
    let mut promo_mid = [EMPTY_CAND; MAX_SEATS];
    let mut promo_mid_len = 0usize;
    let mut promo_far = [EMPTY_CAND; MAX_SEATS];
    let mut promo_far_len = 0usize;
    let mut near_list = [EMPTY_CAND; MAX_SEATS];
    let mut near_len = 0usize;
    let mut mid_list = [EMPTY_CAND; MAX_SEATS];
    let mut mid_len = 0usize;
    let mut far_list = [EMPTY_CAND; MAX_SEATS];
    let mut far_len = 0usize;

    for id in 0..MAX_SEATS {
        if id == obs || state.occupied[id] == 0 {
            continue;
        }
        let tx = state.x[id];
        let ty = state.y[id];
        let tz = state.z[id];
        let dx = tx - ox;
        let dy = ty - oy;
        let dz = tz - oz;
        let d2 = dx * dx + dy * dy + dz * dz;
        let prev_known = if full_sync {
            STATE_VACANT
        } else {
            obs_known[id]
        };
        let is_threat = threat_set[id] || state.target[id] == obs as i8;
        let was_distant = prev_known == STATE_DISTANT;
        let in_optic = observer_scoping
            && d2 <= SNIPER_INTEREST_R2
            && in_sniper_cone(
                ox,
                oy,
                oz,
                oyaw,
                opitch,
                tx,
                ty,
                tz,
                SNIPER_OUTER_CONE_COS,
            );
        let range_limit = if was_distant { REENTER_R2 } else { FAR_R2 };
        let in_range = is_threat || in_optic || d2 <= range_limit;

        if !in_range {
            if full_sync || prev_known != STATE_DISTANT {
                out.distant_ids[out.distant_count] = id as u8;
                out.distant_count += 1;
            }
            continue;
        }

        let stale = tick_i32.saturating_sub(obs_last_sent[id]);
        let cand = PilotCand {
            id: id as u8,
            d2,
            stale,
        };
        let is_near = d2 <= NEAR_R2
            || (in_optic
                && in_sniper_cone(
                    ox,
                    oy,
                    oz,
                    oyaw,
                    opitch,
                    tx,
                    ty,
                    tz,
                    SNIPER_INNER_CONE_COS,
                ));
        let is_mid = !is_near && (d2 <= MID_R2 || in_optic);

        if is_threat {
            threat_list[threat_len] = cand;
            threat_len += 1;
            continue;
        }
        if was_distant || prev_known == STATE_VACANT {
            if full_sync {
                // On full sync, keep Near/Inner-Cone ahead of Mid/Outer-Cone ahead of Far
                // (sorted nearest-first) so byte-capped QDL1 keyframes never starve close pilots.
                if is_near {
                    promo_near[promo_near_len] = cand;
                    promo_near_len += 1;
                } else if is_mid {
                    promo_mid[promo_mid_len] = cand;
                    promo_mid_len += 1;
                } else {
                    promo_far[promo_far_len] = cand;
                    promo_far_len += 1;
                }
            } else {
                reenter_list[reenter_len] = cand;
                reenter_len += 1;
            }
            continue;
        }

        if is_near {
            near_list[near_len] = cand;
            near_len += 1;
        } else if is_mid {
            mid_list[mid_len] = cand;
            mid_len += 1;
        } else {
            far_list[far_len] = cand;
            far_len += 1;
        }
    }

    // Priority 1: Active threats (nearest first) & immediate re-entry / newly spotted promotions.
    sort_cands(&mut threat_list[..threat_len], false);
    for c in &threat_list[..threat_len] {
        out.push_emit(c.id, true);
    }
    if full_sync {
        sort_cands(&mut promo_near[..promo_near_len], false);
        for c in &promo_near[..promo_near_len] {
            out.push_emit(c.id, true);
        }
        sort_cands(&mut promo_mid[..promo_mid_len], false);
        for c in &promo_mid[..promo_mid_len] {
            out.push_emit(c.id, true);
        }
        sort_cands(&mut promo_far[..promo_far_len], false);
        for c in &promo_far[..promo_far_len] {
            out.push_emit(c.id, true);
        }
    } else {
        sort_cands(&mut reenter_list[..reenter_len], false);
        for c in &reenter_list[..reenter_len] {
            out.push_emit(c.id, true);
        }
    }

    // Priority 2: Near tier (60 Hz closest MAX_NEAR_60HZ + staleness rotation MAX_CLUSTER_ROTATE).
    sort_cands(&mut near_list[..near_len], false);
    if near_len <= MAX_NEAR_60HZ {
        for c in &near_list[..near_len] {
            out.push_emit(c.id, false);
        }
    } else {
        for c in &near_list[..MAX_NEAR_60HZ] {
            out.push_emit(c.id, false);
        }
        let rest = &mut near_list[MAX_NEAR_60HZ..near_len];
        sort_cands(rest, true);
        let extra = rest.len().min(MAX_CLUSTER_ROTATE);
        for c in &rest[..extra] {
            out.push_emit(c.id, false);
        }
    }

    // Priority 3: Mid tier (20 Hz staggered, bounded to MAX_MID_PER_TICK).
    if mid_len > 0 {
        sort_cands(&mut mid_list[..mid_len], false);
        let mut sent_mid = 0usize;
        for c in &mid_list[..mid_len] {
            if sent_mid >= MAX_MID_PER_TICK {
                break;
            }
            if c.stale >= 3 || (tick_usize + c.id as usize).is_multiple_of(3) {
                out.push_emit(c.id, false);
                sent_mid += 1;
            }
        }
    }

    // Priority 4: Far tier (6 Hz staggered, bounded to MAX_FAR_PER_TICK).
    if far_len > 0 {
        sort_cands(&mut far_list[..far_len], false);
        let mut sent_far = 0usize;
        for c in &far_list[..far_len] {
            if sent_far >= MAX_FAR_PER_TICK {
                break;
            }
            if c.stale >= 10 || (tick_usize + c.id as usize).is_multiple_of(10) {
                out.push_emit(c.id, false);
                sent_far += 1;
            }
        }
    }
}

/// Commit vacated & distant state transitions for an observer tick.
#[inline]
pub fn commit_vacated_and_distant(
    full_sync: bool,
    obs: usize,
    sel: &AoiSelection,
    obs_known: &mut [u8],
    obs_last_sent: &mut [i32],
) {
    if full_sync {
        for s in 0..MAX_SEATS {
            obs_known[s] = STATE_VACANT;
            obs_last_sent[s] = INITIAL_LAST_SENT;
        }
        if obs < MAX_SEATS {
            obs_known[obs] = STATE_ACTIVE;
        }
    } else {
        for &vid in &sel.vacated_ids[..sel.vacated_count] {
            let s = vid as usize;
            obs_known[s] = STATE_VACANT;
            obs_last_sent[s] = INITIAL_LAST_SENT;
        }
    }
    for &did in &sel.distant_ids[..sel.distant_count] {
        obs_known[did as usize] = STATE_DISTANT;
    }
}

/// Mark a single pilot as actively emitted on `tick`.
#[inline(always)]
pub fn commit_emitted(seat: usize, tick: u32, obs_known: &mut [u8], obs_last_sent: &mut [i32]) {
    if seat < MAX_SEATS {
        obs_known[seat] = STATE_ACTIVE;
        obs_last_sent[seat] = tick as i32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::unit_table::{UnitTable, WeaponBehavior};
    use crate::{DT, EV_HIT, PilotInput};
    use world_core::WorldAsset;

    fn run_select(
        state: &RoomState,
        obs: usize,
        full_sync: bool,
        known: &mut [u8; MAX_SEATS],
        last_sent: &mut [i32; MAX_SEATS],
    ) -> AoiSelection {
        let mut sel = AoiSelection::new();
        select_for_observer(state, obs, full_sync, known, last_sent, &mut sel);
        commit_vacated_and_distant(full_sync, obs, &sel, known, last_sent);
        for &id in sel.emit_ids.iter().take(sel.emit_count) {
            commit_emitted(id as usize, state.tick, known, last_sent);
        }
        sel
    }

    fn emitted_has(sel: &AoiSelection, id: u8) -> bool {
        sel.emit_ids[..sel.emit_count].contains(&id)
    }

    fn distant_has(sel: &AoiSelection, id: u8) -> bool {
        sel.distant_ids[..sel.distant_count].contains(&id)
    }

    #[test]
    fn forward_vec_and_sniper_hitscan_agree_on_negative_z() {
        let f0 = forward_vec(0.0, 0.0);
        assert!(f0[0].abs() < 1e-5 && f0[1].abs() < 1e-5 && (f0[2] - (-1.0)).abs() < 1e-5);
        let f_east = forward_vec(core::f32::consts::FRAC_PI_2, 0.0);
        assert!((f_east[0] - 1.0).abs() < 1e-4 && f_east[2].abs() < 1e-4);
        let f_south = forward_vec(core::f32::consts::PI, 0.0);
        assert!(f_south[0].abs() < 1e-4 && (f_south[2] - 1.0).abs() < 1e-4);

        // Matches arena/sniper-scope.test.mjs: shooter at (0,90,350), victim at (0,90,-350), yaw=0.
        assert!(in_sniper_cone(
            0.0,
            90.0,
            350.0,
            0.0,
            0.0,
            0.0,
            90.0,
            -350.0,
            SNIPER_INNER_CONE_COS
        ));

        // End-to-end hitscan sniper along -Z hits the exact pilot kept in the AOI sniper cone!
        let world = WorldAsset::empty();
        let mut units = UnitTable::fallback_single();
        units.units[0].banks[0].behavior = WeaponBehavior::HitscanSniper as u8;
        units.units[0].banks[0].arsenal_idx = SNIPER_WEAPON;
        units.units[0].banks[0].scope = 1;
        units.units[0].banks[0].power = 120.0;
        units.units[0].banks[0].range = 850.0;
        units.units[0].banks[0].recovery = 0.85;

        let mut room = RoomState::new(&world, 17);
        room.join_seat(0, 0, 0, 0);
        room.join_seat(1, 1, 0, 0);
        room.invuln[0] = 0.0;
        room.invuln[1] = 0.0;
        room.x[0] = 0.0;
        room.y[0] = 90.0;
        room.z[0] = 350.0;
        room.x[1] = 0.0;
        room.y[1] = 90.0;
        room.z[1] = -350.0;
        room.weapon[0] = SNIPER_WEAPON;
        room.scoping[0] = 1;
        room.inputs[0] = PilotInput {
            yaw: 0.0,
            pitch: 0.0,
            buttons: 1 | 32, // fire + scope
            weapon_slot: 1,
            ..PilotInput::default()
        };
        room.step_tick(&world, &units, DT);
        assert!(room.hp[1] < room.max_hp[1], "scoped hitscan along -Z must hit 700u target");
        let mut known = [STATE_VACANT; MAX_SEATS];
        let mut last_sent = [INITIAL_LAST_SENT; MAX_SEATS];
        let sel = run_select(&room, 0, true, &mut known, &mut last_sent);
        assert!(emitted_has(&sel, 1), "AOI sniper cone must retain the 700u hitscan target");
    }

    #[test]
    fn sniper_cone_outer_20hz_inner_60hz_and_fracture_900u() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 21);
        room.join_seat(0, 0, 0, 0);
        room.x[0] = 0.0;
        room.y[0] = 90.0;
        room.z[0] = 350.0;
        room.yaw[0] = 0.0;
        room.pitch[0] = 0.0;
        room.weapon[0] = SNIPER_WEAPON;
        room.scoping[0] = 1;

        // Inner cone (cos = 1.0 >= 0.985), 700u away -> 60 Hz Near tier.
        room.join_seat(1, 1, 0, 0);
        room.x[1] = 0.0;
        room.y[1] = 90.0;
        room.z[1] = -350.0;

        // Outer cone (cos ≈ 0.9417 in [0.84, 0.985)), >740u away -> 20 Hz Mid tier.
        room.join_seat(2, 1, 0, 0);
        room.x[2] = 250.0;
        room.y[2] = 90.0;
        room.z[2] = -350.0;

        // Outside outer cone (cos ≈ 0.8137 < 0.84) -> culled.
        room.join_seat(3, 1, 0, 0);
        room.x[3] = 500.0;
        room.y[3] = 90.0;
        room.z[3] = -350.0;

        let mut known = [STATE_VACANT; MAX_SEATS];
        let mut last_sent = [INITIAL_LAST_SENT; MAX_SEATS];
        room.tick = 1;
        let s1 = run_select(&room, 0, true, &mut known, &mut last_sent);
        assert!(emitted_has(&s1, 1));
        assert!(emitted_has(&s1, 2));
        assert!(distant_has(&s1, 3));

        let mut outer_hits = 0usize;
        for t in 2..=7u32 {
            room.tick = t;
            let st = run_select(&room, 0, false, &mut known, &mut last_sent);
            assert!(emitted_has(&st, 1), "inner cone must emit every tick (60Hz)");
            assert!(!distant_has(&st, 2), "outer cone must never be culled while scoping");
            if emitted_has(&st, 2) {
                outer_hits += 1;
            }
            assert!(!emitted_has(&st, 3));
        }
        assert_eq!(outer_hits, 2, "outer cone must emit at 20Hz (2 of 6 ticks)");

        // Fracture inside active sniper cone (700u horizontal XZ, amount > 0) is kept while scoping.
        room.events.push(SimEvent {
            kind: EV_FRACTURE,
            id: 1,
            target: -1,
            weapon: 0,
            flags: 0,
            x: 0.0,
            y: 12.0,
            z: -350.0,
            amount: 50.0,
            combo: 0,
        });
        room.tick = 8;
        let sf_scoped = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert_eq!(sf_scoped.event_count, 1, "active sniper cone extends fracture range to 900u");

        // Unscope -> 700u fracture & both 700u+ targets are culled.
        room.scoping[0] = 0;
        room.tick = 9;
        let sf_unscoped = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert_eq!(sf_unscoped.event_count, 0, "primary fracture >260u culled when unscoped");
        assert!(distant_has(&sf_unscoped, 1));
        assert!(distant_has(&sf_unscoped, 2));
    }

    #[test]
    fn reenter_hysteresis_490u_and_threat_promotion() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 33);
        room.join_seat(0, 0, 0, 0);
        room.join_seat(1, 1, 0, 0);
        room.join_seat(2, 1, 0, 0);
        room.x[0] = 0.0;
        room.z[0] = 0.0;
        room.x[1] = 530.0; // > FAR_RADIUS (520)
        room.x[2] = 800.0; // far threat

        let mut known = [STATE_VACANT; MAX_SEATS];
        let mut last_sent = [INITIAL_LAST_SENT; MAX_SEATS];
        room.tick = 1;
        let s1 = run_select(&room, 0, true, &mut known, &mut last_sent);
        assert!(distant_has(&s1, 1));
        assert!(distant_has(&s1, 2));

        // 505u is inside 520u but outside REENTER_RADIUS (490u) -> MUST stay distant!
        room.x[1] = 505.0;
        room.tick = 2;
        let s2 = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert!(!emitted_has(&s2, 1));
        assert_eq!(known[1], STATE_DISTANT);

        // 489u crosses <= 490u -> immediate promotion with name!
        room.x[1] = 489.0;
        room.tick = 3;
        let s3 = run_select(&room, 0, false, &mut known, &mut last_sent);
        let pos1 = s3.emit_ids[..s3.emit_count].iter().position(|&id| id == 1);
        assert!(pos1.is_some());
        if let Some(idx) = pos1 {
            assert!(s3.emit_need_name[idx]);
        }

        // Drifting back out to 505u while active MUST stay active (<= 520u).
        room.x[1] = 505.0;
        room.tick = 4;
        let s4 = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert!(!distant_has(&s4, 1));
        assert_eq!(known[1], STATE_ACTIVE);

        // Threat promotion: seat 2 at 800u targets observer -> promoted immediately!
        room.target[2] = 0;
        room.tick = 5;
        let s5 = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert!(emitted_has(&s5, 2), "pilot targeting observer promotes past 520u");

        // Threat promotion via EV_HIT touching observer.
        room.target[2] = -1;
        room.x[2] = 850.0;
        room.tick = 6;
        let _ = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert_eq!(known[2], STATE_DISTANT);
        room.events.push(SimEvent {
            kind: EV_HIT,
            id: 2,
            target: 0,
            weapon: 2,
            flags: 0,
            x: 0.0,
            y: 1.6,
            z: 0.0,
            amount: 35.0,
            combo: 0,
        });
        room.tick = 7;
        let s7 = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert!(emitted_has(&s7, 2), "attacker hitting observer promotes immediately");
    }

    #[test]
    fn mega_cluster_staleness_rotation_has_zero_starvation() {
        let world = WorldAsset::empty();
        let mut room = RoomState::new(&world, 44);
        room.join_seat(0, 0, 0, 0);
        // 30 remote pilots packed within 50u of observer (exceeds MAX_NEAR_60HZ=14 + MAX_CLUSTER_ROTATE=12 = 26).
        for s in 1..=30usize {
            room.join_seat(s, 1, 0, 0);
            room.x[s] = 10.0 + (s as f32) * 1.2;
            room.z[s] = 0.0;
        }
        let mut known = [STATE_VACANT; MAX_SEATS];
        let mut last_sent = [INITIAL_LAST_SENT; MAX_SEATS];
        room.tick = 1;
        let _ = run_select(&room, 0, true, &mut known, &mut last_sent);

        room.tick = 2;
        let s2 = run_select(&room, 0, false, &mut known, &mut last_sent);
        // 1 self + 14 closest + 12 rotated = 27 emitted; 4 skipped.
        assert_eq!(s2.emit_count, 1 + MAX_NEAR_60HZ + MAX_CLUSTER_ROTATE);
        let mut skipped = [0u8; 4];
        let mut sk_n = 0usize;
        for s in 1..=30u8 {
            if !emitted_has(&s2, s) {
                skipped[sk_n] = s;
                sk_n += 1;
            }
        }
        assert_eq!(sk_n, 4);

        // Tick 3: all 4 previously skipped pilots have highest staleness and MUST be emitted!
        room.tick = 3;
        let s3 = run_select(&room, 0, false, &mut known, &mut last_sent);
        assert_eq!(s3.emit_count, 1 + MAX_NEAR_60HZ + MAX_CLUSTER_ROTATE);
        for &sid in &skipped {
            assert!(emitted_has(&s3, sid), "stale pilot {} must rotate in on next tick", sid);
        }
    }
}

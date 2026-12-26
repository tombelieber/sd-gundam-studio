#![cfg_attr(target_arch = "wasm32", no_std)]

extern crate alloc;

pub mod math;
pub mod towers;

use alloc::vec;
use alloc::vec::Vec;
use math::{det_floor, f32_abs, f32_clamp, f32_max, f32_min};
use towers::TowerPool;

pub const WPK_MAGIC: u32 = 0x314b_5057; // 'WPK1' LE
pub const WPK_VERSION: u32 = 1;
pub const WPK2_MAGIC: u32 = 0x324b_5057; // 'WPK2' LE (15x12 km HK Metro quadtree)
pub const WPK2_COLLISION_MAGIC: u32 = 0x3143_3257; // 'W2C1' LE
pub const WPK_HEADER_BYTES: usize = 64;
pub const CONTACT_MARGIN: f32 = 1e-9;
pub const MAX_DAMAGE_ENTRIES: usize = 4096;
pub const DEFAULT_METERS_PER_UNIT: f32 = 5.0;

#[inline(always)]
fn read_u32(bytes: &[u8], off: usize) -> Option<u32> {
    let b = bytes.get(off..off.checked_add(4)?)?;
    Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

#[inline(always)]
fn read_i32(bytes: &[u8], off: usize) -> Option<i32> {
    read_u32(bytes, off).map(|v| v as i32)
}

#[inline(always)]
fn read_u16(bytes: &[u8], off: usize) -> Option<u16> {
    let b = bytes.get(off..off.checked_add(2)?)?;
    Some(u16::from_le_bytes([b[0], b[1]]))
}

#[inline(always)]
fn read_f32(bytes: &[u8], off: usize) -> Option<f32> {
    read_u32(bytes, off).map(f32::from_bits)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ImpactKind {
    Kinetic = 0,
    ThermalCut = 1,
    Explosive = 2,
    Crush = 3,
}

#[derive(Clone, Copy, Debug)]
pub struct WorldImpact {
    pub origin: [f32; 3],
    pub target: [f32; 3],
    pub impulse: f32,
    pub splash_radius: f32,
    pub kind: ImpactKind,
    pub source_tag: u16,
}

#[derive(Clone, Copy, Debug)]
pub struct RayHit {
    pub chunk_id: u32,
    pub slab_idx: u32,
    pub t: f32,
    pub point: [f32; 3],
}

#[derive(Clone, Copy, Debug)]
pub struct WorldBounds {
    pub west: f32,
    pub east: f32,
    pub north: f32,
    pub south: f32,
    pub ceiling: f32,
}

impl Default for WorldBounds {
    fn default() -> Self {
        Self {
            west: -710.0,
            east: 710.0,
            north: -440.0,
            south: 440.0,
            ceiling: 220.0,
        }
    }
}

impl WorldBounds {
    /// Full 15 x 12 km Hong Kong Metro bounds (Stonecutters -> Kai Tak -> Kwun Tong -> Aberdeen).
    #[inline(always)]
    pub const fn metro_15x12() -> Self {
        Self {
            west: -1500.0,
            east: 1500.0,
            north: -1200.0,
            south: 1200.0,
            ceiling: 220.0,
        }
    }

    #[inline(always)]
    pub fn tile_index_15x12(x: f32, z: f32) -> (u8, u8) {
        let tx = f32_clamp((x + 1500.0) / 500.0, 0.0, 5.999) as u8;
        let tz = f32_clamp((z + 1200.0) / 500.0, 0.0, 4.999) as u8;
        (tx, tz)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct QuadTileRef {
    pub tx: u8,
    pub tz: u8,
    pub lod: u8,
    pub flags: u8,
    pub cx: f32,
    pub cz: f32,
    pub half: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct ChunkGrid {
    pub base_id: u32,
    pub end_id: u32,
    pub left: f32,
    pub back: f32,
    pub ground: f32,
    pub cw: f32,
    pub ch: f32,
    pub cd: f32,
    pub nx: u16,
    pub ny: u16,
    pub nz: u16,
    pub hp: u16,
}

/// Read-only static world geometry shared across rooms in one isolate/process.
pub struct WorldAsset {
    pub meters_per_unit: f32,
    pub slab_count: usize,
    pub padded_slabs: usize,
    pub bx: Vec<f32>,
    pub bz: Vec<f32>,
    pub bhw: Vec<f32>,
    pub bhd: Vec<f32>,
    pub bbase: Vec<f32>,
    pub bh: Vec<f32>,
    pub slab_grid: Vec<u16>,

    pub grid_min_x: i32,
    pub grid_min_z: i32,
    pub grid_w: i32,
    pub grid_h: i32,
    pub cell_size: f32,
    pub inv_cell_size: f32,
    pub cell_offsets: Vec<u32>,
    pub cell_slabs: Vec<u32>,

    pub grids: Vec<ChunkGrid>,
    pub max_chunk_id: u32,
    pub raw_bytes: usize,
}

impl WorldAsset {
    /// Minimal empty flat world useful for headless combat tests when no WPK1 is loaded.
    pub fn empty() -> Self {
        Self {
            meters_per_unit: DEFAULT_METERS_PER_UNIT,
            slab_count: 0,
            padded_slabs: 0,
            bx: Vec::new(),
            bz: Vec::new(),
            bhw: Vec::new(),
            bhd: Vec::new(),
            bbase: Vec::new(),
            bh: Vec::new(),
            slab_grid: Vec::new(),
            grid_min_x: 0,
            grid_min_z: 0,
            grid_w: 0,
            grid_h: 0,
            cell_size: 12.0,
            inv_cell_size: 1.0 / 12.0,
            cell_offsets: Vec::new(),
            cell_slabs: Vec::new(),
            grids: Vec::new(),
            max_chunk_id: 4096,
            raw_bytes: 0,
        }
    }

    pub fn from_wpk_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < WPK_HEADER_BYTES {
            return None;
        }
        if read_u32(bytes, 0)? != WPK_MAGIC || read_u32(bytes, 4)? != WPK_VERSION {
            return None;
        }
        let slab_count = read_u32(bytes, 8)? as usize;
        let grid_count = read_u32(bytes, 12)? as usize;
        let grid_w = read_i32(bytes, 16)?;
        let grid_h = read_i32(bytes, 20)?;
        let grid_min_x = read_i32(bytes, 24)?;
        let grid_min_z = read_i32(bytes, 28)?;
        let cell_size = read_f32(bytes, 32)?;
        if grid_w < 0 || grid_h < 0 || cell_size <= 0.0 {
            return None;
        }
        let cell_entry_count = read_u32(bytes, 36)? as usize;
        let max_chunk_id = read_u32(bytes, 40)?;
        let slabs_off = read_u32(bytes, 44)? as usize;
        let grids_off = read_u32(bytes, 48)? as usize;
        let csr_off = read_u32(bytes, 52)? as usize;
        let csr_idx_off = read_u32(bytes, 56)? as usize;
        let meters_per_unit = match read_f32(bytes, 60) {
            Some(v) if v > 0.0 && v.is_finite() => v,
            _ => DEFAULT_METERS_PER_UNIT,
        };

        let slabs_end = slabs_off.checked_add(slab_count.checked_mul(28)?)?;
        let grids_end = grids_off.checked_add(grid_count.checked_mul(40)?)?;
        let cell_count = (grid_w as usize).checked_mul(grid_h as usize)?;
        let csr_end = csr_off.checked_add(cell_count.checked_add(1)?.checked_mul(4)?)?;
        let csr_idx_end = csr_idx_off.checked_add(cell_entry_count.checked_mul(4)?)?;
        if slabs_end > bytes.len()
            || grids_end > bytes.len()
            || csr_end > bytes.len()
            || csr_idx_end > bytes.len()
        {
            return None;
        }

        let padded_slabs = (slab_count + 3) & !3;
        let mut bx = vec![0.0f32; padded_slabs];
        let mut bz = vec![0.0f32; padded_slabs];
        let mut bhw = vec![0.0f32; padded_slabs];
        let mut bhd = vec![0.0f32; padded_slabs];
        let mut bbase = vec![-10_000.0f32; padded_slabs];
        let mut bh = vec![-10_000.0f32; padded_slabs];
        let mut slab_grid = vec![0u16; padded_slabs];

        for i in 0..slab_count {
            let o = slabs_off + i * 28;
            bx[i] = read_f32(bytes, o)?;
            bz[i] = read_f32(bytes, o + 4)?;
            bhw[i] = read_f32(bytes, o + 8)?;
            bhd[i] = read_f32(bytes, o + 12)?;
            bbase[i] = read_f32(bytes, o + 16)?;
            bh[i] = read_f32(bytes, o + 20)?;
            slab_grid[i] = read_u16(bytes, o + 24)?;
        }

        let mut grids = Vec::with_capacity(grid_count);
        for i in 0..grid_count {
            let o = grids_off + i * 40;
            grids.push(ChunkGrid {
                base_id: read_u32(bytes, o)?,
                end_id: read_u32(bytes, o + 4)?,
                left: read_f32(bytes, o + 8)?,
                back: read_f32(bytes, o + 12)?,
                ground: read_f32(bytes, o + 16)?,
                cw: read_f32(bytes, o + 20)?,
                ch: read_f32(bytes, o + 24)?,
                cd: read_f32(bytes, o + 28)?,
                nx: read_u16(bytes, o + 32)?,
                ny: read_u16(bytes, o + 34)?,
                nz: read_u16(bytes, o + 36)?,
                hp: read_u16(bytes, o + 38)?,
            });
        }

        let mut cell_offsets = Vec::with_capacity(cell_count + 1);
        for i in 0..=cell_count {
            cell_offsets.push(read_u32(bytes, csr_off + i * 4)?);
        }
        let mut cell_slabs = Vec::with_capacity(cell_entry_count);
        for i in 0..cell_entry_count {
            cell_slabs.push(read_u32(bytes, csr_idx_off + i * 4)?);
        }

        Some(Self {
            meters_per_unit,
            slab_count,
            padded_slabs,
            bx,
            bz,
            bhw,
            bhd,
            bbase,
            bh,
            slab_grid,
            grid_min_x,
            grid_min_z,
            grid_w,
            grid_h,
            cell_size,
            inv_cell_size: 1.0 / cell_size,
            cell_offsets,
            cell_slabs,
            grids,
            max_chunk_id: max_chunk_id.max(1),
            raw_bytes: bytes.len(),
        })
    }

    #[inline(always)]
    pub fn approx_heap_bytes(&self) -> usize {
        self.padded_slabs * (6 * 4 + 2)
            + self.cell_offsets.len() * 4
            + self.cell_slabs.len() * 4
            + self.grids.len() * core::mem::size_of::<ChunkGrid>()
    }

    #[inline(always)]
    fn cell_coord(&self, v: f32) -> i32 {
        det_floor(v * self.inv_cell_size) as i32
    }

    #[inline(always)]
    pub fn floor_at(&self, state: &WorldState, x: f32, z: f32, pad: f32, feet_y: f32) -> f32 {
        let mut top = if f32_abs(x) <= 22.0 && f32_abs(z) <= 65.0 {
            0.0
        } else if z > 78.0 || z < -70.0 || x > 290.0 || x < -270.0 {
            -1.0
        } else {
            -2.6
        };
        if self.slab_count == 0 || self.grid_w <= 0 || self.grid_h <= 0 {
            return top;
        }
        let cx = self.cell_coord(x);
        let cz = self.cell_coord(z);
        if cx < self.grid_min_x
            || cz < self.grid_min_z
            || cx >= self.grid_min_x + self.grid_w
            || cz >= self.grid_min_z + self.grid_h
        {
            return top;
        }
        let cell_idx = ((cx - self.grid_min_x) + (cz - self.grid_min_z) * self.grid_w) as usize;
        if cell_idx + 1 >= self.cell_offsets.len() {
            return top;
        }
        let start = self.cell_offsets[cell_idx] as usize;
        let end = (self.cell_offsets[cell_idx + 1] as usize).min(self.cell_slabs.len());
        let p = pad + CONTACT_MARGIN;
        for k in start..end {
            let bi = self.cell_slabs[k] as usize;
            if bi >= self.slab_count {
                continue;
            }
            if state.towers.is_slab_tilted(bi as u32) {
                continue;
            }
            let h = self.bh[bi];
            if h <= top {
                continue;
            }
            if f32_abs(x - self.bx[bi]) <= self.bhw[bi] + p
                && f32_abs(z - self.bz[bi]) <= self.bhd[bi] + p
            {
                let gid = self.slab_grid[bi] as usize;
                if gid > 0 && gid <= self.grids.len() {
                    let g = &self.grids[gid - 1];
                    if state.has_broken_in_range(g.base_id, g.end_id) {
                        let stride = (g.nx as u32) * (g.nz as u32);
                        let top_cell = g.base_id + (g.ny as u32).saturating_sub(1) * stride;
                        if state.is_chunk_broken(top_cell) {
                            let reduced = f32_max(g.ground, h - g.ch);
                            if reduced > top && reduced <= feet_y + 24.0 {
                                top = reduced;
                            }
                            continue;
                        }
                    }
                }
                if h <= feet_y + 4.0 || feet_y > 1e6 {
                    top = h;
                }
            }
        }
        if let Some(ty) = state.towers.max_floor_at(x, z, pad, feet_y)
            && ty > top
        {
            top = ty;
        }
        top
    }

    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    pub fn ray_hit_slab(
        &self,
        bi: usize,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        inv_dx: f32,
        inv_dy: f32,
        inv_dz: f32,
        pad: f32,
        max_t: f32,
    ) -> f32 {
        let bx = self.bx[bi];
        let bz = self.bz[bi];
        let hw = self.bhw[bi] + pad;
        let hd = self.bhd[bi] + pad;
        let lo_y = self.bbase[bi] - pad;
        let hi_y = self.bh[bi] + pad;

        let mut tn = 0.0f32;
        let mut tf = max_t;
        if dx == 0.0 {
            if ox < bx - hw || ox > bx + hw {
                return f32::INFINITY;
            }
        } else {
            let t0 = (bx - hw - ox) * inv_dx;
            let t1 = (bx + hw - ox) * inv_dx;
            tn = f32_max(tn, f32_min(t0, t1));
            tf = f32_min(tf, f32_max(t0, t1));
        }
        if dy == 0.0 {
            if oy < lo_y || oy > hi_y {
                return f32::INFINITY;
            }
        } else {
            let t0 = (lo_y - oy) * inv_dy;
            let t1 = (hi_y - oy) * inv_dy;
            tn = f32_max(tn, f32_min(t0, t1));
            tf = f32_min(tf, f32_max(t0, t1));
        }
        if dz == 0.0 {
            if oz < bz - hd || oz > bz + hd {
                return f32::INFINITY;
            }
        } else {
            let t0 = (bz - hd - oz) * inv_dz;
            let t1 = (bz + hd - oz) * inv_dz;
            tn = f32_max(tn, f32_min(t0, t1));
            tf = f32_min(tf, f32_max(t0, t1));
        }
        if tn <= tf { tn } else { f32::INFINITY }
    }

    #[cfg(target_arch = "wasm32")]
    #[allow(clippy::too_many_arguments)]
    pub fn simd_batch_probe(
        &self,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
        start: usize,
        end: usize,
    ) -> (i32, f32) {
        use core::arch::wasm32::*;
        let end = end.min(self.slab_count);
        if start >= end {
            return (-1, max_t);
        }
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };
        let v_ox = f32x4_splat(ox);
        let v_oy = f32x4_splat(oy);
        let v_oz = f32x4_splat(oz);
        let v_inv_dx = f32x4_splat(inv_dx);
        let v_inv_dy = f32x4_splat(inv_dy);
        let v_inv_dz = f32x4_splat(inv_dz);
        let v_zero = f32x4_splat(0.0);
        let v_max = f32x4_splat(max_t);
        let v_pad = f32x4_splat(CONTACT_MARGIN);
        let mut best_t = max_t;
        let mut best_idx = -1i32;

        let mut i = start;
        let simd_end = start + ((end - start) & !3);
        while i < simd_end {
            // SAFETY: `padded_slabs` is rounded up to a multiple of 4 and `i + 4 <= simd_end <= end <= slab_count <= padded_slabs`.
            unsafe {
                let bx = v128_load(self.bx.as_ptr().add(i) as *const v128);
                let bz = v128_load(self.bz.as_ptr().add(i) as *const v128);
                let bhw = f32x4_add(v128_load(self.bhw.as_ptr().add(i) as *const v128), v_pad);
                let bhd = f32x4_add(v128_load(self.bhd.as_ptr().add(i) as *const v128), v_pad);
                let bbase = f32x4_sub(v128_load(self.bbase.as_ptr().add(i) as *const v128), v_pad);
                let bh = f32x4_add(v128_load(self.bh.as_ptr().add(i) as *const v128), v_pad);

                let mut tn = v_zero;
                let mut tf = v_max;
                let mut act = i32x4_splat(-1);

                if dx == 0.0 {
                    act = v128_and(
                        act,
                        v128_and(
                            f32x4_ge(v_ox, f32x4_sub(bx, bhw)),
                            f32x4_le(v_ox, f32x4_add(bx, bhw)),
                        ),
                    );
                } else {
                    let t0 = f32x4_mul(f32x4_sub(f32x4_sub(bx, bhw), v_ox), v_inv_dx);
                    let t1 = f32x4_mul(f32x4_sub(f32x4_add(bx, bhw), v_ox), v_inv_dx);
                    tn = f32x4_pmax(tn, f32x4_pmin(t0, t1));
                    tf = f32x4_pmin(tf, f32x4_pmax(t0, t1));
                }
                if dy == 0.0 {
                    act = v128_and(act, v128_and(f32x4_ge(v_oy, bbase), f32x4_le(v_oy, bh)));
                } else {
                    let t0 = f32x4_mul(f32x4_sub(bbase, v_oy), v_inv_dy);
                    let t1 = f32x4_mul(f32x4_sub(bh, v_oy), v_inv_dy);
                    tn = f32x4_pmax(tn, f32x4_pmin(t0, t1));
                    tf = f32x4_pmin(tf, f32x4_pmax(t0, t1));
                }
                if dz == 0.0 {
                    act = v128_and(
                        act,
                        v128_and(
                            f32x4_ge(v_oz, f32x4_sub(bz, bhd)),
                            f32x4_le(v_oz, f32x4_add(bz, bhd)),
                        ),
                    );
                } else {
                    let t0 = f32x4_mul(f32x4_sub(f32x4_sub(bz, bhd), v_oz), v_inv_dz);
                    let t1 = f32x4_mul(f32x4_sub(f32x4_add(bz, bhd), v_oz), v_inv_dz);
                    tn = f32x4_pmax(tn, f32x4_pmin(t0, t1));
                    tf = f32x4_pmin(tf, f32x4_pmax(t0, t1));
                }
                let valid = v128_and(act, f32x4_le(tn, tf));
                let mask = i32x4_bitmask(valid) as u32;
                if mask != 0 {
                    let mut lanes = [0.0f32; 4];
                    v128_store(lanes.as_mut_ptr() as *mut v128, tn);
                    for (l, &lt) in lanes.iter().enumerate() {
                        if (mask & (1u32 << l)) != 0
                            && (lt < best_t || (lt == best_t && best_idx < 0))
                        {
                            best_t = lt;
                            best_idx = (i + l) as i32;
                        }
                    }
                }
            }
            i += 4;
        }
        while i < end {
            let t = self.ray_hit_slab(
                i, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t,
            );
            if t < best_t || (t == best_t && best_idx < 0) {
                best_t = t;
                best_idx = i as i32;
            }
            i += 1;
        }
        (best_idx, best_t)
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[allow(clippy::too_many_arguments)]
    pub fn simd_batch_probe(
        &self,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
        start: usize,
        end: usize,
    ) -> (i32, f32) {
        let end = end.min(self.slab_count);
        if start >= end {
            return (-1, max_t);
        }
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };
        let mut best_t = max_t;
        let mut best_idx = -1i32;
        for i in start..end {
            let t = self.ray_hit_slab(
                i, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t,
            );
            if t < best_t || (t == best_t && best_idx < 0) {
                best_t = t;
                best_idx = i as i32;
            }
        }
        (best_idx, best_t)
    }

    #[inline(always)]
    fn chunk_id_at(&self, slab_idx: usize, hx: f32, hy: f32, hz: f32) -> u32 {
        let gid = self.slab_grid[slab_idx] as usize;
        if gid == 0 || gid > self.grids.len() {
            return 1;
        }
        let g = &self.grids[gid - 1];
        if g.cw <= 0.0 || g.ch <= 0.0 || g.cd <= 0.0 {
            return g.base_id;
        }
        let ix = f32_clamp(det_floor((hx - g.left) / g.cw), 0.0, (g.nx.saturating_sub(1)) as f32) as u32;
        let iz = f32_clamp(det_floor((hz - g.back) / g.cd), 0.0, (g.nz.saturating_sub(1)) as f32) as u32;
        let iy = f32_clamp(det_floor((hy - g.ground) / g.ch), 0.0, (g.ny.saturating_sub(1)) as f32) as u32;
        let cid = g.base_id + iy * (g.nx as u32 * g.nz as u32) + iz * (g.nx as u32) + ix;
        if cid < g.end_id { cid } else { g.base_id }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn raycast_segment(
        &self,
        state: &WorldState,
        ox: f32,
        oy: f32,
        oz: f32,
        dx: f32,
        dy: f32,
        dz: f32,
        max_t: f32,
    ) -> Option<RayHit> {
        if max_t <= 0.0 {
            return None;
        }
        let tilted_hit = state.towers.raycast_tilted(ox, oy, oz, dx, dy, dz, max_t);
        if self.slab_count == 0 || self.grid_w <= 0 || self.grid_h <= 0 {
            return tilted_hit.map(|(_slot, tower_id, t)| RayHit {
                chunk_id: tower_id,
                slab_idx: u32::MAX,
                t,
                point: [ox + dx * t, oy + dy * t, oz + dz * t],
            });
        }
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };

        let x1 = ox + dx * max_t;
        let z1 = oz + dz * max_t;
        let min_cx = self.grid_min_x;
        let max_cx = self.grid_min_x + self.grid_w - 1;
        let min_cz = self.grid_min_z;
        let max_cz = self.grid_min_z + self.grid_h - 1;
        let cx0 = self.cell_coord(f32_min(ox, x1)).max(min_cx);
        let cx1 = self.cell_coord(f32_max(ox, x1)).min(max_cx);
        let cz0 = self.cell_coord(f32_min(oz, z1)).max(min_cz);
        let cz1 = self.cell_coord(f32_max(oz, z1)).min(max_cz);
        if cx0 > cx1 || cz0 > cz1 {
            return tilted_hit.map(|(_slot, tower_id, t)| RayHit {
                chunk_id: tower_id,
                slab_idx: u32::MAX,
                t,
                point: [ox + dx * t, oy + dy * t, oz + dz * t],
            });
        }

        let mut best_t = tilted_hit.map(|(_, _, t)| t).unwrap_or(max_t);
        let mut best_slab: i32 = -1;
        let mut best_tower: Option<u32> = tilted_hit.map(|(_, tid, _)| tid);
        let mut cur_cx = self.cell_coord(ox);
        let mut cur_cz = self.cell_coord(oz);
        let step_x = if dx > 0.0 { 1 } else if dx < 0.0 { -1 } else { 0 };
        let step_z = if dz > 0.0 { 1 } else if dz < 0.0 { -1 } else { 0 };
        let t_delta_x = if step_x != 0 { f32_abs(self.cell_size * inv_dx) } else { f32::INFINITY };
        let t_delta_z = if step_z != 0 { f32_abs(self.cell_size * inv_dz) } else { f32::INFINITY };
        let mut t_max_x = if step_x > 0 {
            (((cur_cx + 1) as f32) * self.cell_size - ox) * inv_dx
        } else if step_x < 0 {
            ((cur_cx as f32) * self.cell_size - ox) * inv_dx
        } else {
            f32::INFINITY
        };
        let mut t_max_z = if step_z > 0 {
            (((cur_cz + 1) as f32) * self.cell_size - oz) * inv_dz
        } else if step_z < 0 {
            ((cur_cz as f32) * self.cell_size - oz) * inv_dz
        } else {
            f32::INFINITY
        };

        let mut steps = 0u32;
        while steps < 48 {
            steps += 1;
            if cur_cx >= cx0 && cur_cx <= cx1 && cur_cz >= cz0 && cur_cz <= cz1 {
                let ci = ((cur_cx - self.grid_min_x) + (cur_cz - self.grid_min_z) * self.grid_w) as usize;
                if ci + 1 < self.cell_offsets.len() {
                    let s0 = self.cell_offsets[ci] as usize;
                    let s1 = (self.cell_offsets[ci + 1] as usize).min(self.cell_slabs.len());
                    for k in s0..s1 {
                        let bi = self.cell_slabs[k] as usize;
                        if bi >= self.slab_count || state.towers.is_slab_tilted(bi as u32) {
                            continue;
                        }
                        let t = self.ray_hit_slab(
                            bi, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t,
                        );
                        if t < best_t || (t == best_t && best_slab < 0 && best_tower.is_none()) {
                            let gid = self.slab_grid[bi] as usize;
                            if gid > 0 && gid <= self.grids.len() {
                                let g = &self.grids[gid - 1];
                                if state.has_broken_in_range(g.base_id, g.end_id) {
                                    let cid = self.chunk_id_at(bi, ox + dx * t, oy + dy * t, oz + dz * t);
                                    if state.is_chunk_broken(cid) {
                                        continue;
                                    }
                                }
                            }
                            best_t = t;
                            best_slab = bi as i32;
                            best_tower = None;
                        }
                    }
                }
            }
            let next_t = f32_min(t_max_x, t_max_z);
            if next_t > best_t || next_t > max_t {
                break;
            }
            if t_max_x <= t_max_z {
                cur_cx += step_x;
                t_max_x += t_delta_x;
            } else {
                cur_cz += step_z;
                t_max_z += t_delta_z;
            }
        }

        if best_slab < 0 {
            return best_tower.map(|tower_id| RayHit {
                chunk_id: tower_id,
                slab_idx: u32::MAX,
                t: best_t,
                point: [ox + dx * best_t, oy + dy * best_t, oz + dz * best_t],
            });
        }
        let hx = ox + dx * best_t;
        let hy = oy + dy * best_t;
        let hz = oz + dz * best_t;
        let chunk_id = self.chunk_id_at(best_slab as usize, hx, hy, hz);
        Some(RayHit {
            chunk_id,
            slab_idx: best_slab as u32,
            t: best_t,
            point: [hx, hy, hz],
        })
    }

    pub fn apply_impact(&self, state: &mut WorldState, impact: &WorldImpact) -> Option<(RayHit, bool)> {
        let dx = impact.target[0] - impact.origin[0];
        let dy = impact.target[1] - impact.origin[1];
        let dz = impact.target[2] - impact.origin[2];
        let hit = self.raycast_segment(
            state,
            impact.origin[0],
            impact.origin[1],
            impact.origin[2],
            dx,
            dy,
            dz,
            1.0,
        )?;
        let mult = match impact.kind {
            ImpactKind::Kinetic => 1.0,
            ImpactKind::ThermalCut => 1.25,
            ImpactKind::Explosive => 1.45,
            ImpactKind::Crush => 1.6,
        };
        let amount = f32_clamp(impact.impulse * mult, 1.0, 65_535.0) as u16;
        let (_, broke) = state.apply_damage(self, hit.chunk_id, amount);
        Some((hit, broke))
    }

    pub fn chunk_hp(&self, chunk_id: u32) -> u16 {
        let mut lo = 0usize;
        let mut hi = self.grids.len();
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let g = &self.grids[mid];
            if chunk_id < g.base_id {
                hi = mid;
            } else if chunk_id >= g.end_id {
                lo = mid + 1;
            } else {
                return g.hp.max(1);
            }
        }
        110
    }
}

/// Compact mutable per-room destruction state (~32 KB total, strictly `< 320 KB`).
pub struct WorldState {
    pub chunk_bits: Vec<u32>,
    pub dmg_ids: Vec<u32>,
    pub dmg_vals: Vec<u16>,
    pub dmg_len: usize,
    pub dmg_revision: u32,
    pub towers: TowerPool,
}

impl WorldState {
    pub fn new(max_chunk_id: u32) -> Self {
        let words = ((max_chunk_id as usize + 16) >> 4).max(1);
        Self {
            chunk_bits: vec![0u32; words],
            dmg_ids: vec![0u32; MAX_DAMAGE_ENTRIES],
            dmg_vals: vec![0u16; MAX_DAMAGE_ENTRIES],
            dmg_len: 0,
            dmg_revision: 0,
            towers: TowerPool::new(),
        }
    }

    #[inline(always)]
    pub fn reset(&mut self) {
        self.chunk_bits.fill(0);
        self.dmg_len = 0;
        self.dmg_revision = 0;
        self.towers.reset();
    }

    #[inline(always)]
    pub fn copy_from(&mut self, other: &WorldState) {
        let cb_len = self.chunk_bits.len().min(other.chunk_bits.len());
        self.chunk_bits[..cb_len].copy_from_slice(&other.chunk_bits[..cb_len]);
        let n = other.dmg_len.min(self.dmg_ids.len()).min(self.dmg_vals.len());
        if n > 0 {
            self.dmg_ids[..n].copy_from_slice(&other.dmg_ids[..n]);
            self.dmg_vals[..n].copy_from_slice(&other.dmg_vals[..n]);
        }
        self.dmg_len = n;
        self.dmg_revision = other.dmg_revision;
        self.towers.copy_from(&other.towers);
    }

    #[inline(always)]
    pub fn approx_bytes(&self) -> usize {
        self.chunk_bits.len() * 4
            + self.dmg_ids.len() * 4
            + self.dmg_vals.len() * 2
            + 16
            + core::mem::size_of::<TowerPool>()
    }

    #[inline(always)]
    pub fn get_chunk_state(&self, id: u32) -> u32 {
        let word = (id >> 4) as usize;
        if word >= self.chunk_bits.len() {
            return 0;
        }
        let shift = (id & 15) << 1;
        (self.chunk_bits[word] >> shift) & 3
    }

    #[inline(always)]
    pub fn set_chunk_state(&mut self, id: u32, st: u32) {
        let word = (id >> 4) as usize;
        if word >= self.chunk_bits.len() {
            return;
        }
        let shift = (id & 15) << 1;
        self.chunk_bits[word] = (self.chunk_bits[word] & !(3u32 << shift)) | ((st & 3) << shift);
    }

    #[inline(always)]
    pub fn is_chunk_broken(&self, id: u32) -> bool {
        self.get_chunk_state(id) >= 2
    }

    #[inline(always)]
    pub fn has_broken_in_range(&self, base_id: u32, end_id: u32) -> bool {
        if self.dmg_len == 0 || end_id <= base_id {
            return false;
        }
        let w0 = (base_id >> 4) as usize;
        if w0 >= self.chunk_bits.len() {
            return false;
        }
        let w1 = (((end_id - 1) >> 4) as usize).min(self.chunk_bits.len() - 1);
        for &word in self.chunk_bits.iter().take(w1 + 1).skip(w0) {
            if (word & 0xaaaa_aaaa) != 0 {
                return true;
            }
        }
        false
    }

    pub fn apply_damage(&mut self, world: &WorldAsset, chunk_id: u32, amount: u16) -> (u16, bool) {
        if chunk_id == 0 || chunk_id > world.max_chunk_id || amount == 0 {
            return (0, false);
        }
        let mut lo = 0usize;
        let mut hi = self.dmg_len;
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let cur = self.dmg_ids[mid];
            if cur < chunk_id {
                lo = mid + 1;
            } else if cur > chunk_id {
                hi = mid;
            } else {
                let hp = world.chunk_hp(chunk_id);
                let prev = self.dmg_vals[mid];
                let next = prev.saturating_add(amount).min(hp.max(prev));
                if next == prev {
                    return (next, false);
                }
                self.dmg_vals[mid] = next;
                self.set_chunk_state(chunk_id, if next >= hp { 2 } else { 1 });
                self.dmg_revision = self.dmg_revision.wrapping_add(1);
                return (next, prev < hp && next >= hp);
            }
        }
        if self.dmg_len >= MAX_DAMAGE_ENTRIES {
            return (0, false);
        }
        for i in (lo..self.dmg_len).rev() {
            self.dmg_ids[i + 1] = self.dmg_ids[i];
            self.dmg_vals[i + 1] = self.dmg_vals[i];
        }
        let hp = world.chunk_hp(chunk_id);
        let next = amount.min(hp);
        self.dmg_ids[lo] = chunk_id;
        self.dmg_vals[lo] = next;
        self.dmg_len += 1;
        self.set_chunk_state(chunk_id, if next >= hp { 2 } else { 1 });
        self.dmg_revision = self.dmg_revision.wrapping_add(1);
        (next, next >= hp)
    }

    pub fn get_damage(&self, chunk_id: u32) -> u16 {
        let mut lo = 0usize;
        let mut hi = self.dmg_len;
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let cur = self.dmg_ids[mid];
            if cur < chunk_id {
                lo = mid + 1;
            } else if cur > chunk_id {
                hi = mid;
            } else {
                return self.dmg_vals[mid];
            }
        }
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_single_slab_world() -> WorldAsset {
        // 1 slab centered at (0, 0, 10) size 4x20x4, chunk grid base=1..3, hp=100
        let mut buf = vec![0u8; 64 + 28 + 40 + 8 + 4];
        buf[0..4].copy_from_slice(&WPK_MAGIC.to_le_bytes());
        buf[4..8].copy_from_slice(&WPK_VERSION.to_le_bytes());
        buf[8..12].copy_from_slice(&1u32.to_le_bytes());
        buf[12..16].copy_from_slice(&1u32.to_le_bytes());
        buf[16..20].copy_from_slice(&1i32.to_le_bytes());
        buf[20..24].copy_from_slice(&1i32.to_le_bytes());
        buf[24..28].copy_from_slice(&0i32.to_le_bytes());
        buf[28..32].copy_from_slice(&0i32.to_le_bytes());
        buf[32..36].copy_from_slice(&12.0f32.to_le_bytes());
        buf[36..40].copy_from_slice(&1u32.to_le_bytes());
        buf[40..44].copy_from_slice(&4u32.to_le_bytes());
        buf[44..48].copy_from_slice(&64u32.to_le_bytes());
        buf[48..52].copy_from_slice(&92u32.to_le_bytes());
        buf[52..56].copy_from_slice(&132u32.to_le_bytes());
        buf[56..60].copy_from_slice(&140u32.to_le_bytes());
        buf[60..64].copy_from_slice(&5.0f32.to_le_bytes());
        // slab at x=4, z=4, hw=2, hd=2, base=0, h=20, grid=1
        buf[64..68].copy_from_slice(&4.0f32.to_le_bytes());
        buf[68..72].copy_from_slice(&4.0f32.to_le_bytes());
        buf[72..76].copy_from_slice(&2.0f32.to_le_bytes());
        buf[76..80].copy_from_slice(&2.0f32.to_le_bytes());
        buf[80..84].copy_from_slice(&0.0f32.to_le_bytes());
        buf[84..88].copy_from_slice(&20.0f32.to_le_bytes());
        buf[88..90].copy_from_slice(&1u16.to_le_bytes());
        // grid: base=1, end=3, left=2, back=2, ground=0, cw=4, ch=10, cd=4, nx=1, ny=2, nz=1, hp=100
        buf[92..96].copy_from_slice(&1u32.to_le_bytes());
        buf[96..100].copy_from_slice(&3u32.to_le_bytes());
        buf[100..104].copy_from_slice(&2.0f32.to_le_bytes());
        buf[104..108].copy_from_slice(&2.0f32.to_le_bytes());
        buf[108..112].copy_from_slice(&0.0f32.to_le_bytes());
        buf[112..116].copy_from_slice(&4.0f32.to_le_bytes());
        buf[116..120].copy_from_slice(&10.0f32.to_le_bytes());
        buf[120..124].copy_from_slice(&4.0f32.to_le_bytes());
        buf[124..126].copy_from_slice(&1u16.to_le_bytes());
        buf[126..128].copy_from_slice(&2u16.to_le_bytes());
        buf[128..130].copy_from_slice(&1u16.to_le_bytes());
        buf[130..132].copy_from_slice(&100u16.to_le_bytes());
        // csr offsets [0, 1], csr slabs [0]
        buf[132..136].copy_from_slice(&0u32.to_le_bytes());
        buf[136..140].copy_from_slice(&1u32.to_le_bytes());
        buf[140..144].copy_from_slice(&0u32.to_le_bytes());
        WorldAsset::from_wpk_bytes(&buf).unwrap_or_else(WorldAsset::empty)
    }

    #[test]
    fn world_state_stays_under_320kb_and_breach_opens_ray() {
        let world = make_single_slab_world();
        assert_eq!(world.slab_count, 1);
        let mut st = WorldState::new(30_349);
        assert!(st.approx_bytes() < 320 * 1024);

        let hit = world.raycast_segment(&st, 0.0, 5.0, 4.0, 10.0, 0.0, 0.0, 1.0);
        assert!(hit.is_some());
        if let Some(h) = hit {
            assert_eq!(h.chunk_id, 1);
            let (_, broke) = st.apply_damage(&world, h.chunk_id, 120);
            assert!(broke);
            assert!(st.is_chunk_broken(1));
        }
        // Breached chunk now lets rays pass through.
        let after = world.raycast_segment(&st, 0.0, 5.0, 4.0, 10.0, 0.0, 0.0, 1.0);
        assert!(after.is_none());
    }

    #[test]
    #[allow(clippy::unwrap_used)]
    fn tower_asymmetric_topple_opposite_direction_and_tilted_obb() {
        use towers::{Q16_HALF_PI, TOWER_FLAG_FALLEN, TOWER_FLAG_SECONDARY, TowerStructureState, q16_from_f32, q16_sin_cos, q16_to_f32};
        assert_eq!(core::mem::size_of::<TowerStructureState>(), 60);

        let world = WorldAsset::empty();
        let mut st_east = WorldState::new(4096);
        st_east.towers.register_tower(
            10, 0,
            q16_from_f32(100.0), 0, q16_from_f32(0.0),
            q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(30.0),
        ).unwrap();
        // Destroy East columns (0, 1, 7) -> topple must lean EAST (+X).
        st_east.towers.damage_at(10, q16_from_f32(104.0), q16_from_f32(0.0), 100);
        st_east.towers.damage_at(10, q16_from_f32(104.0), q16_from_f32(4.0), 100);
        st_east.towers.damage_at(10, q16_from_f32(104.0), q16_from_f32(-4.0), 100);
        assert!(st_east.towers.slots[0].is_tilting());
        let (sy_e, _cy_e) = q16_sin_cos(st_east.towers.slots[0].topple_yaw_q16);
        assert!(q16_to_f32(sy_e) > 0.85, "east damage must topple toward +X, got sin_yaw={}", q16_to_f32(sy_e));

        // Opposite damage: destroy West columns (3, 4, 5) -> topple must lean WEST (-X).
        let mut st_west = WorldState::new(4096);
        st_west.towers.register_tower(
            11, 0,
            q16_from_f32(100.0), 0, q16_from_f32(0.0),
            q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(30.0),
        ).unwrap();
        st_west.towers.damage_at(11, q16_from_f32(96.0), q16_from_f32(0.0), 100);
        st_west.towers.damage_at(11, q16_from_f32(96.0), q16_from_f32(4.0), 100);
        st_west.towers.damage_at(11, q16_from_f32(96.0), q16_from_f32(-4.0), 100);
        assert!(st_west.towers.slots[0].is_tilting());
        let (sy_w, _cy_w) = q16_sin_cos(st_west.towers.slots[0].topple_yaw_q16);
        assert!(q16_to_f32(sy_w) < -0.85, "west damage must topple toward -X, got sin_yaw={}", q16_to_f32(sy_w));

        // Step East tower until fallen and verify tilted OBB raycast & water splash.
        let mut water_ev = [(0i32, 0i32, 0i32); 4];
        let mut saw_water = false;
        for _ in 0..300 {
            let (_imp, wn) = st_east.towers.step_all_ticks(&mut water_ev);
            if wn > 0 {
                saw_water = true;
            }
        }
        assert!(saw_water, "falling harbour tower must emit water impact");
        assert_eq!(st_east.towers.slots[0].topple_angle_q16, Q16_HALF_PI);
        assert_ne!(st_east.towers.slots[0].flags & TOWER_FLAG_FALLEN, 0);

        // Ray firing vertically down onto x=118 (where fallen tower lies East of x=100) must HIT!
        let fallen_hit = world.raycast_segment(&st_east, 118.0, 20.0, 0.0, 0.0, -1.0, 0.0, 40.0);
        assert!(fallen_hit.is_some(), "fallen tower OBB must block rays");
        assert_eq!(fallen_hit.unwrap().chunk_id, 10);

        // Ray firing vertically down on the opposite side (x=82) must MISS!
        let miss_hit = world.raycast_segment(&st_east, 82.0, 20.0, 0.0, 0.0, -1.0, 0.0, 40.0);
        assert!(miss_hit.is_none());

        // Secondary neighbor cascade (strictly 1 hop, zero runaway cascade).
        let mut casc = WorldState::new(4096);
        casc.towers.register_tower(20, 0, q16_from_f32(100.0), 0, 0, q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(32.0)).unwrap();
        casc.towers.register_tower(21, 1, q16_from_f32(118.0), 0, 0, q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(32.0)).unwrap();
        casc.towers.register_tower(22, 2, q16_from_f32(136.0), 0, 0, q16_from_f32(4.0), q16_from_f32(4.0), q16_from_f32(32.0)).unwrap();
        casc.towers.damage_at(20, q16_from_f32(104.0), 0, 100);
        casc.towers.damage_at(20, q16_from_f32(104.0), q16_from_f32(4.0), 100);
        casc.towers.damage_at(20, q16_from_f32(104.0), q16_from_f32(-4.0), 100);
        for _ in 0..300 {
            casc.towers.step_all_ticks(&mut water_ev);
        }
        assert_ne!(casc.towers.slots[1].flags & TOWER_FLAG_SECONDARY, 0, "neighbor 21 must receive secondary damage");
        assert!(casc.towers.slots[1].total_hp() < 1200, "neighbor 21 must lose column HP");
        assert_eq!(casc.towers.slots[2].flags & TOWER_FLAG_SECONDARY, 0, "cascade must stop after 1 hop");
    }

    #[test]
    fn world_v2_metro_bounds_and_tile_lookup() {
        let b = WorldBounds::metro_15x12();
        assert_eq!(b.east - b.west, 3000.0);
        assert_eq!(b.south - b.north, 2400.0);
        // Kai Tak Stadium (635.88, -691.64) -> tx=4, tz=1
        assert_eq!(WorldBounds::tile_index_15x12(635.88, -691.64), (4, 1));
        // Stonecutters Bridge (-1120, -985) -> tx=0, tz=0
        assert_eq!(WorldBounds::tile_index_15x12(-1120.0, -985.0), (0, 0));
        // Aberdeen (-290, 965) -> tx=2, tz=4
        assert_eq!(WorldBounds::tile_index_15x12(-290.0, 965.0), (2, 4));
    }
}

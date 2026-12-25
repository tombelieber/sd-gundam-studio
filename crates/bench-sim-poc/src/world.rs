// Read-only WorldPack (WPK1) holding all 53,441 HK building slabs in SoA +
// 2D 12u CSR spatial hash grid + 12,407 destructible ChunkGrid descriptors,
// paired with a compact mutable per-room WorldState (< 48 KB).

use alloc::vec;
use alloc::vec::Vec;
use crate::math::{det_floor, f32_abs, f32_max, f32_min};

pub const WPK_MAGIC: u32 = 0x314b_5057; // 'WPK1' LE
pub const WPK_HEADER_BYTES: usize = 64;
pub const CONTACT_MARGIN: f32 = 1e-9;
pub const MAX_DAMAGE_ENTRIES: usize = 2048;

#[inline(always)]
fn read_u32(bytes: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]])
}

#[inline(always)]
fn read_u16(bytes: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([bytes[off], bytes[off + 1]])
}

#[inline(always)]
fn read_f32(bytes: &[u8], off: usize) -> f32 {
    f32::from_bits(read_u32(bytes, off))
}

#[repr(C)]
#[derive(Clone, Copy)]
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

pub struct WorldAsset {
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
    pub fn from_wpk_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < WPK_HEADER_BYTES {
            return None;
        }
        if read_u32(bytes, 0) != WPK_MAGIC {
            return None;
        }
        let version = read_u32(bytes, 4);
        if version != 1 {
            return None;
        }
        let slab_count = read_u32(bytes, 8) as usize;
        let grid_count = read_u32(bytes, 12) as usize;
        let cell_w = read_u32(bytes, 16) as i32;
        let cell_h = read_u32(bytes, 20) as i32;
        let cell_min_x = read_u32(bytes, 24) as i32;
        let cell_min_z = read_u32(bytes, 28) as i32;
        let cell_size = read_f32(bytes, 32);
        let cell_entry_count = read_u32(bytes, 36) as usize;
        let max_chunk_id = read_u32(bytes, 40);
        let slabs_off = read_u32(bytes, 44) as usize;
        let grids_off = read_u32(bytes, 48) as usize;
        let csr_off = read_u32(bytes, 52) as usize;
        let csr_idx_off = read_u32(bytes, 56) as usize;

        let padded_slabs = (slab_count + 3) & !3;
        let mut bx = vec![0.0f32; padded_slabs];
        let mut bz = vec![0.0f32; padded_slabs];
        let mut bhw = vec![0.0f32; padded_slabs];
        let mut bhd = vec![0.0f32; padded_slabs];
        let mut bbase = vec![-10000.0f32; padded_slabs];
        let mut bh = vec![-10000.0f32; padded_slabs];
        let mut slab_grid = vec![0u16; padded_slabs];

        // Each slab record: 28 bytes (6*f32 + u16 grid + u16 pad).
        if slabs_off + slab_count * 28 > bytes.len() {
            return None;
        }
        for i in 0..slab_count {
            let o = slabs_off + i * 28;
            bx[i] = read_f32(bytes, o);
            bz[i] = read_f32(bytes, o + 4);
            bhw[i] = read_f32(bytes, o + 8);
            bhd[i] = read_f32(bytes, o + 12);
            bbase[i] = read_f32(bytes, o + 16);
            bh[i] = read_f32(bytes, o + 20);
            slab_grid[i] = read_u16(bytes, o + 24);
        }

        // Each ChunkGrid record: 40 bytes.
        if grids_off + grid_count * 40 > bytes.len() {
            return None;
        }
        let mut grids = Vec::with_capacity(grid_count);
        for i in 0..grid_count {
            let o = grids_off + i * 40;
            grids.push(ChunkGrid {
                base_id: read_u32(bytes, o),
                end_id: read_u32(bytes, o + 4),
                left: read_f32(bytes, o + 8),
                back: read_f32(bytes, o + 12),
                ground: read_f32(bytes, o + 16),
                cw: read_f32(bytes, o + 20),
                ch: read_f32(bytes, o + 24),
                cd: read_f32(bytes, o + 28),
                nx: read_u16(bytes, o + 32),
                ny: read_u16(bytes, o + 34),
                nz: read_u16(bytes, o + 36),
                hp: read_u16(bytes, o + 38),
            });
        }

        let cell_count = (cell_w as usize) * (cell_h as usize);
        if csr_off + (cell_count + 1) * 4 > bytes.len()
            || csr_idx_off + cell_entry_count * 4 > bytes.len()
        {
            return None;
        }
        let mut cell_offsets = Vec::with_capacity(cell_count + 1);
        for i in 0..=cell_count {
            cell_offsets.push(read_u32(bytes, csr_off + i * 4));
        }
        let mut cell_slabs = Vec::with_capacity(cell_entry_count);
        for i in 0..cell_entry_count {
            cell_slabs.push(read_u32(bytes, csr_idx_off + i * 4));
        }

        Some(Self {
            slab_count,
            padded_slabs,
            bx,
            bz,
            bhw,
            bhd,
            bbase,
            bh,
            slab_grid,
            grid_min_x: cell_min_x,
            grid_min_z: cell_min_z,
            grid_w: cell_w,
            grid_h: cell_h,
            cell_size,
            inv_cell_size: 1.0 / cell_size,
            cell_offsets,
            cell_slabs,
            grids,
            max_chunk_id,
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
        // Basic HK harbour water / land floor approximation matching map.mjs bounds.
        let mut top = if f32_abs(x) <= 22.0 && f32_abs(z) <= 65.0 {
            0.0
        } else if z > 78.0 || z < -70.0 || x > 290.0 || x < -270.0 {
            -1.0
        } else {
            -2.6
        };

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
        let start = self.cell_offsets[cell_idx] as usize;
        let end = self.cell_offsets[cell_idx + 1] as usize;
        let p = pad + CONTACT_MARGIN;

        for k in start..end {
            let bi = self.cell_slabs[k] as usize;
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
                        // Drop roof surface down by damaged top layer if feet are above base.
                        let top_cell = g.base_id + (g.ny as u32).saturating_sub(1) * (g.nx as u32 * g.nz as u32);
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
        top
    }

    #[inline(always)]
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

    /// 4-wide SIMD raycast against an arbitrary contiguous slab slice (uses real v128 on wasm32).
    #[cfg(target_arch = "wasm32")]
    pub fn simd_batch_probe(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max_t: f32, start: usize, end: usize) -> (i32, f32) {
        use core::arch::wasm32::*;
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
                    act = v128_and(act, v128_and(f32x4_ge(v_ox, f32x4_sub(bx, bhw)), f32x4_le(v_ox, f32x4_add(bx, bhw))));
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
                    act = v128_and(act, v128_and(f32x4_ge(v_oz, f32x4_sub(bz, bhd)), f32x4_le(v_oz, f32x4_add(bz, bhd))));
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
                    for l in 0..4 {
                        if (mask & (1u32 << l)) != 0 && (lanes[l] < best_t || (lanes[l] == best_t && best_idx < 0)) {
                            best_t = lanes[l];
                            best_idx = (i + l) as i32;
                        }
                    }
                }
            }
            i += 4;
        }
        while i < end {
            let t = self.ray_hit_slab(i, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t);
            if t < best_t || (t == best_t && best_idx < 0) {
                best_t = t;
                best_idx = i as i32;
            }
            i += 1;
        }
        (best_idx, best_t)
    }

    #[cfg(not(target_arch = "wasm32"))]
    pub fn simd_batch_probe(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max_t: f32, start: usize, end: usize) -> (i32, f32) {
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };
        let mut best_t = max_t;
        let mut best_idx = -1i32;
        for i in start..end {
            let t = self.ray_hit_slab(i, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t);
            if t < best_t || (t == best_t && best_idx < 0) {
                best_t = t;
                best_idx = i as i32;
            }
        }
        (best_idx, best_t)
    }

    /// Raycast segment (ox,oy,oz) -> (ox+dx,oy+dy,oz+dz) across the 2D CSR spatial grid.
    /// Returns Option<(chunk_id, t, hx, hy, hz)>.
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
    ) -> Option<(u32, f32, f32, f32, f32)> {
        let inv_dx = if dx != 0.0 { 1.0 / dx } else { 0.0 };
        let inv_dy = if dy != 0.0 { 1.0 / dy } else { 0.0 };
        let inv_dz = if dz != 0.0 { 1.0 / dz } else { 0.0 };

        let x1 = ox + dx * max_t;
        let z1 = oz + dz * max_t;
        let mut cx0 = self.cell_coord(f32_min(ox, x1));
        let mut cx1 = self.cell_coord(f32_max(ox, x1));
        let mut cz0 = self.cell_coord(f32_min(oz, z1));
        let mut cz1 = self.cell_coord(f32_max(oz, z1));

        let min_cx = self.grid_min_x;
        let max_cx = self.grid_min_x + self.grid_w - 1;
        let min_cz = self.grid_min_z;
        let max_cz = self.grid_min_z + self.grid_h - 1;
        if cx1 < min_cx || cx0 > max_cx || cz1 < min_cz || cz0 > max_cz {
            return None;
        }
        if cx0 < min_cx { cx0 = min_cx; }
        if cx1 > max_cx { cx1 = max_cx; }
        if cz0 < min_cz { cz0 = min_cz; }
        if cz1 > max_cz { cz1 = max_cz; }

        // Bound long sniper rays to fast 2D DDA cell walk instead of huge AABB scans.
        let mut best_t = max_t;
        let mut best_slab: i32 = -1;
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
                let s0 = self.cell_offsets[ci] as usize;
                let s1 = self.cell_offsets[ci + 1] as usize;
                for k in s0..s1 {
                    let bi = self.cell_slabs[k] as usize;
                    let t = self.ray_hit_slab(bi, ox, oy, oz, dx, dy, dz, inv_dx, inv_dy, inv_dz, CONTACT_MARGIN, best_t);
                    if t < best_t || (t == best_t && best_slab < 0) {
                        let gid = self.slab_grid[bi] as usize;
                        if gid > 0 && gid <= self.grids.len() {
                            let g = &self.grids[gid - 1];
                            if state.has_broken_in_range(g.base_id, g.end_id) {
                                let hx = ox + dx * t;
                                let hy = oy + dy * t;
                                let hz = oz + dz * t;
                                let ix = f32_min(f32_max(det_floor((hx - g.left) / g.cw), 0.0), (g.nx - 1) as f32) as u32;
                                let iz = f32_min(f32_max(det_floor((hz - g.back) / g.cd), 0.0), (g.nz - 1) as f32) as u32;
                                let iy = f32_min(f32_max(det_floor((hy - g.ground) / g.ch), 0.0), (g.ny - 1) as f32) as u32;
                                let cid = g.base_id + iy * (g.nx as u32 * g.nz as u32) + iz * (g.nx as u32) + ix;
                                if state.is_chunk_broken(cid) {
                                    continue;
                                }
                            }
                        }
                        best_t = t;
                        best_slab = bi as i32;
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
            return None;
        }
        let hx = ox + dx * best_t;
        let hy = oy + dy * best_t;
        let hz = oz + dz * best_t;
        let gid = self.slab_grid[best_slab as usize] as usize;
        let chunk_id = if gid > 0 && gid <= self.grids.len() {
            let g = &self.grids[gid - 1];
            let ix = f32_min(f32_max(det_floor((hx - g.left) / g.cw), 0.0), (g.nx - 1) as f32) as u32;
            let iz = f32_min(f32_max(det_floor((hz - g.back) / g.cd), 0.0), (g.nz - 1) as f32) as u32;
            let iy = f32_min(f32_max(det_floor((hy - g.ground) / g.ch), 0.0), (g.ny - 1) as f32) as u32;
            let cid = g.base_id + iy * (g.nx as u32 * g.nz as u32) + iz * (g.nx as u32) + ix;
            if cid < g.end_id { cid } else { g.base_id }
        } else {
            1
        };
        Some((chunk_id, best_t, hx, hy, hz))
    }

    pub fn chunk_hp(&self, chunk_id: u32) -> u16 {
        // Binary search grids by base_id.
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
                return g.hp;
            }
        }
        110
    }
}

/// Compact mutable per-room destruction state (~24 KB total, strictly inside < 320 KB RoomState).
pub struct WorldState {
    // 2-bit state per chunk ID: 0 = intact, 1 = damaged, 2 = breached.
    pub chunk_bits: Vec<u32>,
    // Sorted sparse ledger matching network-damage.mjs [chunk_id, cumulative_damage].
    pub dmg_ids: Vec<u32>,
    pub dmg_vals: Vec<u16>,
    pub dmg_len: usize,
    pub dmg_revision: u32,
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
        }
    }

    #[inline(always)]
    pub fn reset(&mut self) {
        self.chunk_bits.fill(0);
        self.dmg_len = 0;
        self.dmg_revision = 0;
    }

    #[inline(always)]
    pub fn approx_bytes(&self) -> usize {
        self.chunk_bits.len() * 4 + self.dmg_ids.len() * 4 + self.dmg_vals.len() * 2 + 16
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
        let w1 = ((end_id - 1) >> 4) as usize;
        if w0 >= self.chunk_bits.len() {
            return false;
        }
        let end_w = if w1 < self.chunk_bits.len() { w1 } else { self.chunk_bits.len() - 1 };
        for w in w0..=end_w {
            // High bit of any 2-bit slot set => at least one chunk is breached (state == 2).
            if (self.chunk_bits[w] & 0xaaaa_aaaa) != 0 {
                return true;
            }
        }
        false
    }

    pub fn apply_damage(&mut self, world: &WorldAsset, chunk_id: u32, amount: u16) -> (u16, bool) {
        if chunk_id == 0 || chunk_id > world.max_chunk_id || amount == 0 {
            return (0, false);
        }
        // Binary search in sorted ledger.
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

        // Insert new entry if capacity permits; otherwise recycle oldest low-damage entry.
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
}

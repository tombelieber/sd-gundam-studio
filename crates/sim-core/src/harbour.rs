// Deterministic 2.5D Victoria Harbour radial impulse waves (8-slot ring pool).
// Pure fixed-point Q16.16 math (zero heap allocations, zero libm transcendentals).

use world_core::towers::{
    Q16_DT_60HZ, Q16_ONE, Q16_PI, is_harbour_water_f32, is_harbour_water_q16, q16_div,
    q16_from_f32, q16_mul, q16_sin_cos, q16_sqrt, q16_to_f32,
};

pub const MAX_WAVE_RINGS: usize = 8;
pub const WAVE_FLAG_ACTIVE: u8 = 1 << 0;
pub const WAVE_FLAG_TOWER: u8 = 1 << 1;
pub const WAVE_FLAG_MECH: u8 = 1 << 2;
pub const WAVE_FLAG_BLAST: u8 = 1 << 3;

pub const WAVE_SPEED_Q16: i32 = 18 * Q16_ONE; // 18 game units/s (~90 m/s cinematic surge)
pub const WAVE_MAX_AGE_TICKS: u32 = 480; // 8.0 seconds at 60 Hz
pub const MECH_WAVE_MAX_ALTITUDE: f32 = 6.0; // low-skimming mechs receive heave & radial surge

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct HarbourWaveRing {
    pub origin_x_q16: i32,
    pub origin_z_q16: i32,
    pub birth_tick: u32,
    pub amplitude_q16: i32,
    pub wavelength_q16: i32,
    pub flags: u8,
    pub pad: [u8; 3],
}

impl HarbourWaveRing {
    pub const fn empty() -> Self {
        Self {
            origin_x_q16: 0,
            origin_z_q16: 0,
            birth_tick: 0,
            amplitude_q16: 0,
            wavelength_q16: 8 * Q16_ONE,
            flags: 0,
            pad: [0; 3],
        }
    }

    #[inline(always)]
    pub const fn is_active(&self) -> bool {
        (self.flags & WAVE_FLAG_ACTIVE) != 0
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct WaveSample {
    pub height_q16: i32,
    pub surge_x_q16: i32,
    pub surge_z_q16: i32,
}

#[derive(Clone, Copy)]
pub struct HarbourWavePool {
    pub rings: [HarbourWaveRing; MAX_WAVE_RINGS],
    pub cursor: u8,
    pub revision: u16,
    pub pad: u8,
}

impl Default for HarbourWavePool {
    fn default() -> Self {
        Self::new()
    }
}

impl HarbourWavePool {
    pub const fn new() -> Self {
        Self {
            rings: [HarbourWaveRing::empty(); MAX_WAVE_RINGS],
            cursor: 0,
            revision: 0,
            pad: 0,
        }
    }

    #[inline(always)]
    pub fn reset(&mut self) {
        self.rings = [HarbourWaveRing::empty(); MAX_WAVE_RINGS];
        self.cursor = 0;
        self.revision = 0;
    }

    #[inline(always)]
    pub fn copy_from(&mut self, other: &HarbourWavePool) {
        self.rings = other.rings;
        self.cursor = other.cursor;
        self.revision = other.revision;
    }

    /// Spawn a radial impulse wave ring into the fixed 8-slot pool (LRU ring overwrite).
    pub fn spawn_q16(
        &mut self,
        origin_x_q16: i32,
        origin_z_q16: i32,
        birth_tick: u32,
        amplitude_q16: i32,
        wavelength_q16: i32,
        flags: u8,
    ) -> usize {
        let idx = (self.cursor as usize) & (MAX_WAVE_RINGS - 1);
        self.cursor = (self.cursor.wrapping_add(1)) & ((MAX_WAVE_RINGS - 1) as u8);
        self.rings[idx] = HarbourWaveRing {
            origin_x_q16,
            origin_z_q16,
            birth_tick,
            amplitude_q16: amplitude_q16.clamp(Q16_ONE >> 4, 4 * Q16_ONE),
            wavelength_q16: wavelength_q16.clamp(2 * Q16_ONE, 32 * Q16_ONE),
            flags: flags | WAVE_FLAG_ACTIVE,
            pad: [0; 3],
        };
        self.revision = self.revision.wrapping_add(1);
        idx
    }

    #[inline(always)]
    pub fn spawn_f32(
        &mut self,
        x: f32,
        z: f32,
        birth_tick: u32,
        amplitude: f32,
        wavelength: f32,
        flags: u8,
    ) -> usize {
        self.spawn_q16(
            q16_from_f32(x),
            q16_from_f32(z),
            birth_tick,
            q16_from_f32(amplitude),
            q16_from_f32(wavelength),
            flags,
        )
    }

    /// Expire rings older than `WAVE_MAX_AGE_TICKS`.
    pub fn expire(&mut self, current_tick: u32) {
        let mut changed = false;
        for ring in &mut self.rings {
            if ring.is_active() && current_tick.wrapping_sub(ring.birth_tick) >= WAVE_MAX_AGE_TICKS {
                ring.flags = 0;
                changed = true;
            }
        }
        if changed {
            self.revision = self.revision.wrapping_add(1);
        }
    }

    /// Sample total wave crest displacement and radial surge velocity impulse at `(x_q16, z_q16)`.
    pub fn sample_q16(&self, x_q16: i32, z_q16: i32, current_tick: u32) -> WaveSample {
        let mut out = WaveSample::default();
        for ring in &self.rings {
            if !ring.is_active() {
                continue;
            }
            let age_ticks = current_tick.wrapping_sub(ring.birth_tick);
            if age_ticks >= WAVE_MAX_AGE_TICKS {
                continue;
            }
            let age_q16 = (age_ticks as i32).saturating_mul(Q16_DT_60HZ);
            let dx = x_q16 - ring.origin_x_q16;
            let dz = z_q16 - ring.origin_z_q16;
            let dist_sq_i64 = ((dx as i64) * (dx as i64) + (dz as i64) * (dz as i64)) >> 16;
            if dist_sq_i64 > (240i64 * 240i64 * (Q16_ONE as i64)) {
                continue;
            }
            let r_q16 = q16_sqrt(dist_sq_i64.clamp(0, i32::MAX as i64) as i32);
            let front_q16 = q16_mul(WAVE_SPEED_Q16, age_q16);
            let wl = ring.wavelength_q16.max(2 * Q16_ONE);
            let rel = r_q16 - front_q16;
            let u_q16 = q16_div(rel, wl); // packet normalized coordinate
            let abs_u = if u_q16 < 0 { -u_q16 } else { u_q16 };
            if abs_u >= 2 * Q16_ONE {
                continue;
            }
            // Smooth quartic packet envelope (1 - (u/2)^2)^2 * 1/(1 + 0.45*age).
            let half_u = u_q16 >> 1;
            let one_m_u2 = (Q16_ONE - q16_mul(half_u, half_u)).max(0);
            let packet = q16_mul(one_m_u2, one_m_u2);
            let decay_den = Q16_ONE + q16_mul(29_491, age_q16); // 1.0 + 0.45 * age
            let env = q16_mul(packet, q16_div(Q16_ONE, decay_den));
            let (sn, cs) = q16_sin_cos(q16_mul(Q16_PI, u_q16));
            let amp_env = q16_mul(ring.amplitude_q16, env);
            out.height_q16 = out.height_q16.saturating_add(q16_mul(amp_env, cs));

            if r_q16 > (Q16_ONE >> 2) {
                let dir_x = q16_div(dx, r_q16);
                let dir_z = q16_div(dz, r_q16);
                // Positive crest pushes radially outward.
                let surge_mag = q16_mul(amp_env, (cs.max(0) >> 1) + (sn.abs() >> 2));
                out.surge_x_q16 = out.surge_x_q16.saturating_add(q16_mul(dir_x, surge_mag));
                out.surge_z_q16 = out.surge_z_q16.saturating_add(q16_mul(dir_z, surge_mag));
            }
        }
        out
    }

    #[inline(always)]
    pub fn sample_y_f32(&self, x: f32, z: f32, current_tick: u32) -> f32 {
        q16_to_f32(self.sample_q16(q16_from_f32(x), q16_from_f32(z), current_tick).height_q16)
    }

    #[inline(always)]
    #[allow(clippy::too_many_arguments)]
    pub fn maybe_spawn_for_f32(
        &mut self,
        x: f32,
        y: f32,
        z: f32,
        birth_tick: u32,
        amplitude: f32,
        wavelength: f32,
        flags: u8,
    ) -> bool {
        if y <= 0.5 && is_harbour_water_f32(x, z) {
            self.spawn_f32(x, z, birth_tick, amplitude, wavelength, flags);
            true
        } else {
            false
        }
    }

    #[inline(always)]
    pub fn maybe_spawn_for_q16(
        &mut self,
        x_q16: i32,
        z_q16: i32,
        birth_tick: u32,
        amplitude_q16: i32,
        wavelength_q16: i32,
        flags: u8,
    ) -> bool {
        if is_harbour_water_q16(x_q16, z_q16) {
            self.spawn_q16(x_q16, z_q16, birth_tick, amplitude_q16, wavelength_q16, flags);
            true
        } else {
            false
        }
    }

    #[inline(always)]
    pub fn active_count(&self) -> usize {
        self.rings.iter().filter(|r| r.is_active()).count()
    }
}

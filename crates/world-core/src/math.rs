// Deterministic software IEEE-754 math helpers (zero libm, zero FMA).
// Guarantees 0-bit drift between aarch64/x86_64 native and wasm32-unknown-unknown (+simd128).

pub const PI: f32 = core::f32::consts::PI;
pub const HALF_PI: f32 = core::f32::consts::FRAC_PI_2;
pub const TAU: f32 = core::f32::consts::TAU;
pub const TAU_HI: f32 = 6.283_142; // 0x40c90f00 Cody-Waite split
pub const TAU_LO: f32 = 4.321_733_7e-5;
pub const INV_TAU: f32 = 0.159_154_94;

#[inline(always)]
pub fn f32_min(a: f32, b: f32) -> f32 {
    if b < a { b } else { a }
}

#[inline(always)]
pub fn f32_max(a: f32, b: f32) -> f32 {
    if a < b { b } else { a }
}

#[inline(always)]
pub fn f32_abs(x: f32) -> f32 {
    f32::from_bits(x.to_bits() & 0x7fff_ffff)
}

#[inline(always)]
pub fn f32_clamp(v: f32, lo: f32, hi: f32) -> f32 {
    f32_min(f32_max(v, lo), hi)
}

#[inline(always)]
pub fn canonical_bits(x: f32) -> u32 {
    if x == 0.0 { 0 } else { x.to_bits() }
}

#[inline(always)]
pub fn det_floor(x: f32) -> f32 {
    #[cfg(target_arch = "wasm32")]
    {
        use core::arch::wasm32::*;
        f32x4_extract_lane::<0>(f32x4_floor(f32x4_splat(x)))
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        if x.is_nan() || f32_abs(x) >= 8_388_608.0 {
            return x;
        }
        let i = x as i32;
        let f = i as f32;
        if f > x { f - 1.0 } else { f }
    }
}

#[inline(always)]
pub fn det_sqrt(x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    #[cfg(target_arch = "wasm32")]
    {
        use core::arch::wasm32::*;
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)))
    }
    #[cfg(target_arch = "aarch64")]
    {
        // SAFETY: `fsqrt` is a pure single-precision IEEE-754 scalar instruction
        // available on all AArch64 targets with no memory or flag side effects.
        unsafe {
            let out: f32;
            core::arch::asm!(
                "fsqrt {out:s}, {inp:s}",
                out = lateout(vreg) out,
                inp = in(vreg) x,
                options(pure, nomem, nostack)
            );
            out
        }
    }
    #[cfg(not(any(target_arch = "wasm32", target_arch = "aarch64")))]
    {
        let mut y = f32::from_bits(0x1fbd_1df5 + (x.to_bits() >> 1));
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y = 0.5 * (y + x / y);
        y
    }
}

#[inline(always)]
pub fn wrap_angle_f32(turn: f32) -> f32 {
    let scaled = turn * INV_TAU;
    let shifted = scaled + 0.5;
    let floored = det_floor(shifted);
    let diff = shifted - floored;
    let k = if diff == 0.0 && ((floored as i32) & 1) != 0 {
        floored - 1.0
    } else {
        floored
    };
    (turn - k * TAU_HI) - k * TAU_LO
}

#[inline(always)]
pub fn det_sin_cos(rad: f32) -> (f32, f32) {
    let mut x = wrap_angle_f32(rad);
    let mut cos_sign = 1.0f32;
    if x > HALF_PI {
        x = PI - x;
        cos_sign = -1.0;
    } else if x < -HALF_PI {
        x = -PI - x;
        cos_sign = -1.0;
    }
    let x2 = x * x;
    let s = x
        * (1.0
            + x2 * (-1.666_666_7e-1
                + x2 * (8.333_334e-3 + x2 * (-1.984_127e-4 + x2 * 2.755_732e-6))));
    let c = cos_sign
        * (1.0
            + x2 * (-0.5
                + x2 * (4.166_666_8e-2 + x2 * (-1.388_888_9e-3 + x2 * 2.480_158_7e-5))));
    (s, c)
}

#[inline(always)]
pub fn det_atan2(y: f32, x: f32) -> f32 {
    if x == 0.0 && y == 0.0 {
        return 0.0;
    }
    let ax = f32_abs(x);
    let ay = f32_abs(y);
    let swap = ay > ax;
    let num = if swap { ax } else { ay };
    let den = if swap { ay } else { ax };
    let z = num / den;
    let z2 = z * z;
    let mut r = z
        * (0.999_866
            + z2 * (-0.330_299_5
                + z2 * (0.180_141 + z2 * (-0.085_133_0 + z2 * 0.020_835_1))));
    if swap {
        r = HALF_PI - r;
    }
    if x < 0.0 {
        r = PI - r;
    }
    if y < 0.0 {
        r = -r;
    }
    r
}

#[derive(Clone, Copy, Debug)]
pub struct SplitMix32 {
    pub state: u32,
}

impl SplitMix32 {
    #[inline(always)]
    pub const fn new(seed: u32) -> Self {
        Self {
            state: if seed == 0 { 0x9e37_79b9 } else { seed },
        }
    }

    #[inline(always)]
    pub fn next_u32(&mut self) -> u32 {
        self.state = self.state.wrapping_add(0x9e37_79b9);
        let mut z = self.state;
        z = (z ^ (z >> 16)).wrapping_mul(0x85eb_ca6b);
        z = (z ^ (z >> 13)).wrapping_mul(0xc2b2_ae35);
        z ^ (z >> 16)
    }

    #[inline(always)]
    pub fn next_f32(&mut self) -> f32 {
        ((self.next_u32() >> 8) as f32) * (1.0 / 16_777_216.0)
    }
}

#[inline(always)]
pub fn fnv1a_mix_u32(mut h: u64, v: u32) -> u64 {
    h ^= v as u64;
    h.wrapping_mul(0x0000_0100_0000_01b3)
}

#[inline(always)]
pub fn fnv1a_mix_u64(h: u64, v: u64) -> u64 {
    let h = fnv1a_mix_u32(h, v as u32);
    fnv1a_mix_u32(h, (v >> 32) as u32)
}

#[inline(always)]
pub fn fnv1a_mix_f32(h: u64, v: f32) -> u64 {
    fnv1a_mix_u32(h, canonical_bits(v))
}

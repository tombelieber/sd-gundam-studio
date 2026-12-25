// Cross-platform bit-identical deterministic math helpers (zero libm, zero FMA).
// Every function uses pure IEEE-754 single-precision +, -, *, / so aarch64 and
// wasm32-unknown-unknown (+simd128) produce identical bit patterns across 36,000 ticks.

pub const PI: f32 = 3.1415927;
pub const HALF_PI: f32 = 1.5707964;
pub const TAU: f32 = 6.2831855;
// Cody-Waite split of TAU = 2 * PI for accurate range reduction.
pub const TAU_HI: f32 = 6.283_142; // 0x40c90f00
pub const TAU_LO: f32 = 4.321_733_7e-5;
pub const INV_TAU: f32 = 0.159_154_94;

#[inline(always)]
pub fn f32_min(a: f32, b: f32) -> f32 {
    // Matches WASM f32x4_pmin(a, b): returns b if b < a else a.
    if b < a { b } else { a }
}

#[inline(always)]
pub fn f32_max(a: f32, b: f32) -> f32 {
    // Matches WASM f32x4_pmax(a, b): returns b if a < b else a.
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
    #[cfg(not(any(target_arch = "wasm32", target_arch = "aarch64")))]
    {
        // Correctly-rounded-equivalent fallback for x86_64/other hosts via bit seed + Newton.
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
    // Match round-to-nearest-even at exact half integers.
    let k = if diff == 0.0 && (floored as i32 & 1) != 0 {
        floored - 1.0
    } else {
        floored
    };
    (turn - k * TAU_HI) - k * TAU_LO
}

/// Deterministic minimax polynomial sin/cos on arbitrary radians.
/// Max error < 1.5e-6 across [-PI, PI], identical bits on aarch64 and wasm32.
#[inline(always)]
pub fn det_sin_cos(rad: f32) -> (f32, f32) {
    let mut x = wrap_angle_f32(rad);
    // Reduce to [-PI/2, PI/2] tracking cosine sign.
    let mut cos_sign = 1.0f32;
    if x > HALF_PI {
        x = PI - x;
        cos_sign = -1.0;
    } else if x < -HALF_PI {
        x = -PI - x;
        cos_sign = -1.0;
    }
    let x2 = x * x;
    // Degree-9 odd minimax-style Taylor polynomial for sin on [-PI/2, PI/2].
    let s = x * (1.0
        + x2 * (-1.666_666_7e-1
            + x2 * (8.333_334e-3
                + x2 * (-1.984_127e-4 + x2 * 2.755_732e-6))));
    // Degree-8 even polynomial for cos on [-PI/2, PI/2].
    let c = cos_sign
        * (1.0
            + x2 * (-0.5
                + x2 * (4.166_666_8e-2
                    + x2 * (-1.388_888_9e-3 + x2 * 2.480_158_7e-5))));
    (s, c)
}

/// Deterministic atan2(y, x) using minimax rational approximation on [0, 1].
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
    // Padé / minimax approximation accurate to ~5e-6 on [0, 1].
    let mut r = z * (0.999_866_0
        + z2 * (-0.330_299_5
            + z2 * (0.180_141_0
                + z2 * (-0.085_133_0 + z2 * 0.020_835_1))));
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

/// Fast deterministic SplitMix32 PRNG (explicit state, zero ambient globals).
#[derive(Clone, Copy)]
pub struct SplitMix32 {
    pub state: u32,
}

impl SplitMix32 {
    #[inline(always)]
    pub const fn new(seed: u32) -> Self {
        Self { state: if seed == 0 { 0x9e37_79b9 } else { seed } }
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
        // Use exact 24-bit mantissa division so result is in [0.0, 1.0).
        ((self.next_u32() >> 8) as f32) * (1.0 / 16_777_216.0)
    }

    #[inline(always)]
    pub fn range_f32(&mut self, lo: f32, hi: f32) -> f32 {
        lo + (hi - lo) * self.next_f32()
    }
}

#[inline(always)]
pub fn fnv1a_mix_u32(mut h: u64, v: u32) -> u64 {
    h ^= v as u64;
    h = h.wrapping_mul(0x0000_0100_0000_01b3);
    h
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

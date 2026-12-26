// Externalized quantized i8 2-layer MLP + tactical utility inference kernel.
// Zero embedded weights in .rodata: weights load from arena/wasm/pro_bot_weights.bin
// via `sim_load_pro_bot_weights(ptr, len)`. Zero heap allocations during inference.

pub const PBW_MAGIC: u32 = 0x3157_4250; // 'PBW1' LE
pub const PBW_VERSION: u16 = 1;
pub const PBW_HEADER_BYTES: usize = 16;

pub const BOT_IN: usize = 20;
pub const BOT_H1: usize = 128;
pub const BOT_H2: usize = 96;
pub const BOT_OUT: usize = 12;

pub const W1_OFF: usize = PBW_HEADER_BYTES;
pub const W1_LEN: usize = BOT_IN * BOT_H1;
pub const B1_OFF: usize = W1_OFF + W1_LEN;
pub const B1_LEN: usize = BOT_H1 * 2;
pub const W2_OFF: usize = B1_OFF + B1_LEN;
pub const W2_LEN: usize = BOT_H1 * BOT_H2;
pub const B2_OFF: usize = W2_OFF + W2_LEN;
pub const B2_LEN: usize = BOT_H2 * 2;
pub const W3_OFF: usize = B2_OFF + B2_LEN;
pub const W3_LEN: usize = BOT_H2 * BOT_OUT;
pub const B3_OFF: usize = W3_OFF + W3_LEN;
pub const B3_LEN: usize = BOT_OUT * 2;
pub const PBW_BYTES: usize = B3_OFF + B3_LEN; // 16,488 B

pub const ACT_DASH_CANCEL: u32 = 1 << 0;
pub const ACT_JUST_GUARD: u32 = 1 << 1;
pub const ACT_FIRE: u32 = 1 << 2;
pub const ACT_FOCUS_ARM: u32 = 1 << 3;
pub const ACT_FOCUS_WING: u32 = 1 << 4;
pub const ACT_SLICE_COL: u32 = 1 << 5;
pub const ACT_EVADE_COLLAPSE: u32 = 1 << 6;
pub const ACT_MELEE_RUSH: u32 = 1 << 7;
pub const ACT_ULT_COMMIT: u32 = 1 << 8;

#[inline(always)]
fn clamp_f32(x: f32, lo: f32, hi: f32) -> f32 {
    x.clamp(lo, hi)
}

pub fn validate_pbw(bytes: &[u8]) -> bool {
    let Some(hdr) = bytes.get(..PBW_HEADER_BYTES) else {
        return false;
    };
    bytes.len() == PBW_BYTES
        && u32::from_le_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]) == PBW_MAGIC
        && u16::from_le_bytes([hdr[4], hdr[5]]) == PBW_VERSION
        && u16::from_le_bytes([hdr[6], hdr[7]]) == BOT_IN as u16
        && u16::from_le_bytes([hdr[8], hdr[9]]) == BOT_H1 as u16
        && u16::from_le_bytes([hdr[10], hdr[11]]) == BOT_H2 as u16
        && u16::from_le_bytes([hdr[12], hdr[13]]) == BOT_OUT as u16
}

// Single shared quantized dot-product loop (4-way unrolled, zero bounds checks inside inner loop).
#[inline(never)]
fn dense_i8(
    w_slice: &[u8],
    b_slice: &[u8],
    in_vec: &[i8],
    out_buf: &mut [i32],
    relu_shift: bool,
) {
    let in_len = in_vec.len();
    for (j, slot) in out_buf.iter_mut().enumerate() {
        let mut acc = b_slice
            .get(j * 2..j * 2 + 2)
            .map_or(0i32, |b| i16::from_le_bytes([b[0], b[1]]) as i32);
        if let Some(row) = w_slice.get(j * in_len..(j + 1) * in_len) {
            let (w_chunks, w_rem) = row.as_chunks::<4>();
            let (x_chunks, x_rem) = in_vec.as_chunks::<4>();
            for (w4, x4) in w_chunks.iter().zip(x_chunks.iter()) {
                acc += (w4[0] as i8 as i32) * (x4[0] as i32)
                    + (w4[1] as i8 as i32) * (x4[1] as i32)
                    + (w4[2] as i8 as i32) * (x4[2] as i32)
                    + (w4[3] as i8 as i32) * (x4[3] as i32);
            }
            for (&w, &x) in w_rem.iter().zip(x_rem.iter()) {
                acc += (w as i8 as i32) * (x as i32);
            }
        }
        *slot = if relu_shift { (acc >> 6).clamp(0, 127) } else { acc };
    }
}

/// Evaluate quantized `20 -> 128 -> 96 -> 12` i8 MLP + tactical utility fusion.
/// Zero heap allocations; deterministic across native & wasm32.
#[inline(never)]
pub fn eval_pro_bot(weights: &[u8], obs: &[f32; BOT_IN], out: &mut [f32; BOT_OUT]) -> u32 {
    if !validate_pbw(weights) {
        *out = [0.0; BOT_OUT];
        return 0;
    }

    let mut q_in = [0i8; BOT_IN];
    for (dst, &v) in q_in.iter_mut().zip(obs.iter()) {
        *dst = clamp_f32(clamp_f32(v, -1.0, 1.0) * 64.0, -127.0, 127.0) as i8;
    }

    let mut acc1 = [0i32; BOT_H1];
    dense_i8(
        &weights[W1_OFF..B1_OFF],
        &weights[B1_OFF..W2_OFF],
        &q_in,
        &mut acc1,
        true,
    );
    let mut h1 = [0i8; BOT_H1];
    for (d, &s) in h1.iter_mut().zip(acc1.iter()) {
        *d = s as i8;
    }

    let mut acc2 = [0i32; BOT_H2];
    dense_i8(
        &weights[W2_OFF..B2_OFF],
        &weights[B2_OFF..W3_OFF],
        &h1,
        &mut acc2,
        true,
    );
    let mut h2 = [0i8; BOT_H2];
    for (d, &s) in h2.iter_mut().zip(acc2.iter()) {
        *d = s as i8;
    }

    let mut acc3 = [0i32; BOT_OUT];
    dense_i8(
        &weights[W3_OFF..B3_OFF],
        &weights[B3_OFF..PBW_BYTES],
        &h2,
        &mut acc3,
        false,
    );
    for (d, &s) in out.iter_mut().zip(acc3.iter()) {
        *d = clamp_f32((s as f32) * (1.0 / 4096.0), -1.0, 1.0);
    }

    // Tactical utility fusion for safety-critical mecha mechanics.
    if obs[16] > 0.35 && obs[6] > 0.08 {
        out[9] = clamp_f32(out[9] + obs[16], -1.0, 1.0);
        out[2] = clamp_f32(out[2] + 0.45, -1.0, 1.0);
    }
    if obs[11] > 0.45 && obs[5] > 0.12 {
        out[3] = clamp_f32(out[3] + obs[11] * 0.65, -1.0, 1.0);
    }
    if obs[12] > 0.0 && obs[12] < 0.65 {
        out[5] = clamp_f32(out[5] + (0.75 - obs[12]), -1.0, 1.0);
    }
    if obs[13] > 0.0 && obs[13] < 0.65 {
        out[6] = clamp_f32(out[6] + (0.75 - obs[13]), -1.0, 1.0);
    }
    if obs[14] > 0.5 && obs[15] < 0.72 && obs[0] < 0.85 {
        out[8] = clamp_f32(out[8] + (1.0 - obs[15]) * 0.85, -1.0, 1.0);
    }
    if obs[17] > 0.99 && obs[19] > 0.5 && obs[0] < 0.48 {
        out[11] = clamp_f32(out[11] + 0.6, -1.0, 1.0);
    }
    if obs[4] < 0.32 && obs[11] > 0.3 {
        out[1] = clamp_f32(out[1] - 0.35, -1.0, 1.0);
    }

    let mut mask = 0u32;
    if out[2] > 0.25 { mask |= ACT_DASH_CANCEL; }
    if out[3] > 0.30 { mask |= ACT_JUST_GUARD; }
    if out[4] > 0.0 { mask |= ACT_FIRE; }
    if out[5] > 0.30 && obs[12] <= obs[13] { mask |= ACT_FOCUS_ARM; }
    else if out[6] > 0.30 { mask |= ACT_FOCUS_WING; }
    if out[8] > 0.35 { mask |= ACT_SLICE_COL; }
    if out[9] > 0.25 { mask |= ACT_EVADE_COLLAPSE; }
    if out[10] > 0.35 { mask |= ACT_MELEE_RUSH; }
    if out[11] > 0.55 { mask |= ACT_ULT_COMMIT; }
    mask
}

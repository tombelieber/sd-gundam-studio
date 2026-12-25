// Zero-dependency stateless HMAC-SHA256 room ticket verifier (FIPS 180-4 / RFC 2104).
// Uses only std/core types (zero HashMap, zero external crypto crates).

pub fn sha256(msg: &[u8]) -> [u8; 32] {
    const K: [u32; 64] = [
        0x428a_2f98, 0x7137_4491, 0xb5c0_fbcf, 0xe9b5_dba5, 0x3956_c25b, 0x59f1_11f1, 0x923f_82a4, 0xab1c_5ed5,
        0xd807_aa98, 0x1283_5b01, 0x2431_85be, 0x550c_7dc3, 0x72be_5d74, 0x80de_b1fe, 0x9bdc_06a7, 0xc19b_f174,
        0xe49b_69c1, 0xefbe_4786, 0x0fc1_9dc6, 0x240c_a1cc, 0x2de9_2c6f, 0x4a74_84aa, 0x5cb0_a9dc, 0x76f9_88da,
        0x983e_5152, 0xa831_c66d, 0xb003_27c8, 0xbf59_7fc7, 0xc6e0_0bf3, 0xd5a7_9147, 0x06ca_6351, 0x1429_2967,
        0x27b7_0a85, 0x2e1b_2138, 0x4d2c_6dfc, 0x5338_0d13, 0x650a_7354, 0x766a_0abb, 0x81c2_c92e, 0x9272_2c85,
        0xa2bf_e8a1, 0xa81a_664b, 0xc24b_8b70, 0xc76c_51a3, 0xd192_e819, 0xd699_0624, 0xf40e_3585, 0x106a_a070,
        0x19a4_c116, 0x1e37_6c08, 0x2748_774c, 0x34b0_bcb5, 0x391c_0cb3, 0x4ed8_aa4a, 0x5b9c_ca4f, 0x682e_6ff3,
        0x748f_82ee, 0x78a5_636f, 0x84c8_7814, 0x8cc7_0208, 0x90be_fffa, 0xa450_6ceb, 0xbef9_a3f7, 0xc671_78f2,
    ];
    let mut h: [u32; 8] = [
        0x6a09_e667, 0xbb67_ae85, 0x3c6e_f372, 0xa54f_f53a,
        0x510e_527f, 0x9b05_688c, 0x1f83_d9ab, 0x5be0_cd19,
    ];
    let bit_len = (msg.len() as u64) * 8;
    let mut padded = Vec::with_capacity(msg.len() + 72);
    padded.extend_from_slice(msg);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for (i, slot) in w.iter_mut().enumerate().take(16) {
            let o = i * 4;
            *slot = u32::from_be_bytes([chunk[o], chunk[o + 1], chunk[o + 2], chunk[o + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }
    let mut out = [0u8; 32];
    for (i, &val) in h.iter().enumerate() {
        out[i * 4..i * 4 + 4].copy_from_slice(&val.to_be_bytes());
    }
    out
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let kh = sha256(key);
        k_block[..32].copy_from_slice(&kh);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }
    let mut inner = Vec::with_capacity(64 + data.len());
    for &b in &k_block {
        inner.push(b ^ 0x36);
    }
    inner.extend_from_slice(data);
    let inner_hash = sha256(&inner);

    let mut outer = Vec::with_capacity(96);
    for &b in &k_block {
        outer.push(b ^ 0x5c);
    }
    outer.extend_from_slice(&inner_hash);
    sha256(&outer)
}

#[inline]
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for i in 0..a.len() {
        diff |= a[i] ^ b[i];
    }
    diff == 0
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct VerifiedTicket {
    pub seat_hint: u8,
    pub role: u8,
    pub unit_id: u16,
    pub exp_unix_sec: u64,
}

/// Binary ticket format (48 bytes):
/// `seat_hint:u8 | role:u8 | unit_id:u16 LE | exp_unix_sec:u64 LE | reserved:u32 | hmac_sha256[32]`
pub fn sign_ticket(secret: &[u8], seat_hint: u8, role: u8, unit_id: u16, exp_unix_sec: u64) -> [u8; 48] {
    let mut out = [0u8; 48];
    out[0] = seat_hint;
    out[1] = role;
    out[2..4].copy_from_slice(&unit_id.to_le_bytes());
    out[4..12].copy_from_slice(&exp_unix_sec.to_le_bytes());
    let mac = hmac_sha256(secret, &out[..16]);
    out[16..48].copy_from_slice(&mac);
    out
}

pub fn verify_ticket(secret: &[u8], token: &[u8], now_unix_sec: u64) -> Option<VerifiedTicket> {
    if token.len() != 48 {
        return None;
    }
    let expected = hmac_sha256(secret, &token[..16]);
    if !ct_eq(&expected, &token[16..48]) {
        return None;
    }
    let exp = u64::from_le_bytes([
        token[4], token[5], token[6], token[7], token[8], token[9], token[10], token[11],
    ]);
    if exp < now_unix_sec {
        return None;
    }
    Some(VerifiedTicket {
        seat_hint: token[0],
        role: token[1].min(2),
        unit_id: u16::from_le_bytes([token[2], token[3]]),
        exp_unix_sec: exp,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_ticket_roundtrip_and_tamper_reject() {
        let secret = b"dev-ephemeral-test-key";
        let mut tok = sign_ticket(secret, 7, 1, 2, 2_000_000_000);
        let parsed = verify_ticket(secret, &tok, 1_900_000_000);
        assert_eq!(
            parsed,
            Some(VerifiedTicket {
                seat_hint: 7,
                role: 1,
                unit_id: 2,
                exp_unix_sec: 2_000_000_000,
            })
        );
        // Expired rejected
        assert!(verify_ticket(secret, &tok, 2_000_000_001).is_none());
        // Tampered unit_id rejected
        tok[2] ^= 1;
        assert!(verify_ticket(secret, &tok, 1_900_000_000).is_none());
    }
}

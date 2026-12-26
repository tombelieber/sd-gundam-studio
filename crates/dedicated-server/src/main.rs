// Hybrid Rust Dedicated Combat Server:
// - Primary: HTTP/3 WebTransport (`wtransport 0.7.2`) Unreliable Datagrams (60Hz QDL1)
//            + Reliable Bidirectional Streams (JSON handshake / ping / roster / chat / ticket auth)
// - Fallback: Binary SGF4 WebSocket (`tokio-tungstenite 0.30.0`) on TCP with 5-byte `flightPacket` envelope
// - Simulation: Shared read-only `world-core` WorldAsset + `<320 KB` `sim-core` RoomState

mod auth_ticket;

use auth_ticket::{sign_ticket, verify_ticket};
use futures_util::{SinkExt, StreamExt};
use sim_core::sgf4::{QDL1_AOI_BUDGET_BYTES, QuicPilotState, Sgf4Encoder};
use sim_core::unit_table::UnitTable;
use sim_core::{
    BTN_FORM_TOGGLE, DT, JS_CMD_TWIN_SALVO, MAX_SEATS, PilotInput, RoomState,
    translate_js_command_bits,
};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, watch};
use tokio::time::{MissedTickBehavior, interval};
use tokio_tungstenite::accept_hdr_async;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use world_core::WorldAsset;
use wtransport::tls::Sha256Digest;
use wtransport::{ClientConfig, Endpoint, Identity, ServerConfig};

const EMBEDDED_UNIT_TABLE: &[u8] = include_bytes!("../../../arena/wasm/unit_table.bin");
const BASELINE_RING_CAP: usize = 32;
const BASELINE_RING_MASK: usize = BASELINE_RING_CAP - 1;
const CMD_MAGIC_LEGACY: u8 = 0xb3;
const CMD_MAGIC_EX: u8 = 0xb4;
const CMD_MAGIC_QUIC_ACKED: u8 = 0xb5;
const CMD_FLAG_JS_CANONICAL: u8 = 0x80;

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum ParsedWireInput {
    CanonicalJs {
        seq: u32,
        mx: f32,
        mz: f32,
        yaw: f32,
        pitch: f32,
        js_bits: u32,
        raw_weapon: u8,
        subtick_frac: u8,
        acked_tick: u32,
        prefer_qdl1: bool,
        rtt_ms: Option<u16>,
    },
    RawRust {
        seq: u32,
        input: PilotInput,
        acked_tick: u32,
        prefer_qdl1: bool,
    },
}

enum RoomCmd {
    Join {
        conn_id: u64,
        role: u8,
        unit_id: u16,
        name: String,
        pvp_room: Option<bool>,
        use_quic_datagram: bool,
        browser_envelope: bool,
        bin_tx: mpsc::Sender<Vec<u8>>,
        ctrl_tx: Option<mpsc::Sender<String>>,
    },
    Input {
        conn_id: u64,
        parsed: ParsedWireInput,
    },
    Resync {
        conn_id: u64,
    },
    Ping {
        conn_id: u64,
        client_ts_raw: String,
        reported_rtt: Option<u16>,
    },
    Shield {
        conn_id: u64,
        mask: u8,
    },
    Chat {
        conn_id: u64,
        text: String,
    },
    Emote {
        conn_id: u64,
        emote_id: String,
        extra: Option<String>,
    },
    Leave {
        conn_id: u64,
    },
}

fn to_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

fn from_hex_32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 {
        return None;
    }
    let b = s.as_bytes();
    let mut out = [0u8; 32];
    for (i, slot) in out.iter_mut().enumerate() {
        let hi = hex_nibble(b[i * 2])?;
        let lo = hex_nibble(b[i * 2 + 1])?;
        *slot = (hi << 4) | lo;
    }
    Some(out)
}

fn hex_nibble(c: u8) -> Option<u8> {
    match c {
        b'0'..=b'9' => Some(c - b'0'),
        b'a'..=b'f' => Some(c - b'a' + 10),
        b'A'..=b'F' => Some(c - b'A' + 10),
        _ => None,
    }
}

fn room_path_is_pvp(path: &str) -> Option<bool> {
    let seg = path.rsplit('/').next().unwrap_or("");
    let room = seg.split('?').next().unwrap_or("");
    if room.is_empty() {
        return None;
    }
    if room == "pvp" || room.starts_with("ffa-") || room.starts_with("fw-p-") {
        Some(true)
    } else if room == "flight" || room.starts_with("fly-") || room.starts_with("fw-f-") {
        Some(false)
    } else {
        None
    }
}

/// Parse canonical browser 16B `0xb3` / 20B `0xb4` (`arena/network-binary.mjs`)
/// or 20B `0xb5` QUIC unreliable input+ack datagram (`arena/transport-quic.mjs`).
pub(crate) fn parse_binary_cmd(data: &[u8]) -> Option<ParsedWireInput> {
    if data.is_empty() {
        return None;
    }
    let magic = data[0];
    if magic == CMD_MAGIC_QUIC_ACKED {
        if data.len() < 20 {
            return None;
        }
        let raw_w = data[1];
        let subtick_frac = data[2];
        let flags = data[3];
        let u16_bits = u16::from_le_bytes([data[4], data[5]]);
        let mx = (i16::from_le_bytes([data[6], data[7]]) as f32 * (1.0 / 32767.0)).clamp(-1.0, 1.0);
        let mz = (i16::from_le_bytes([data[8], data[9]]) as f32 * (1.0 / 32767.0)).clamp(-1.0, 1.0);
        let yaw = i16::from_le_bytes([data[10], data[11]]) as f32 * (core::f32::consts::PI / 32767.0);
        let pitch = (i16::from_le_bytes([data[12], data[13]]) as f32
            * (core::f32::consts::FRAC_PI_2 / 32767.0))
            .clamp(-core::f32::consts::FRAC_PI_2, core::f32::consts::FRAC_PI_2);
        let acked_tick = u32::from_le_bytes([data[14], data[15], data[16], data[17]]);
        let seq = u16::from_le_bytes([data[18], data[19]]) as u32;

        if (flags & CMD_FLAG_JS_CANONICAL) != 0 {
            let weapon = raw_w & 0x0f;
            if !(1..=10).contains(&weapon) {
                return None;
            }
            let js_bits = (u16_bits as u32)
                | if (flags & 0x08) != 0 {
                    JS_CMD_TWIN_SALVO
                } else {
                    0
                };
            return Some(ParsedWireInput::CanonicalJs {
                seq,
                mx,
                mz,
                yaw,
                pitch,
                js_bits,
                raw_weapon: weapon,
                subtick_frac,
                acked_tick,
                prefer_qdl1: true,
                rtt_ms: None,
            });
        }

        return Some(ParsedWireInput::RawRust {
            seq,
            input: PilotInput {
                mx,
                mz,
                yaw,
                pitch,
                buttons: u16_bits,
                weapon_slot: raw_w,
                alt_mask: flags & 0x0f,
                subtick_frac,
            },
            acked_tick,
            prefer_qdl1: true,
        });
    }

    if magic == CMD_MAGIC_LEGACY || magic == CMD_MAGIC_EX {
        let is_ex = magic == CMD_MAGIC_EX;
        let expected_len = if is_ex { 20 } else { 16 };
        if data.len() != expected_len {
            return None;
        }
        let raw_w = data[1];
        let weapon = raw_w & 0x0f;
        if (raw_w & 0x70) != 0 || !(1..=10).contains(&weapon) {
            return None;
        }
        let twin_salvo = (raw_w & 0x80) != 0;
        let bits16 = u16::from_le_bytes([data[2], data[3]]) as u32;
        let seq = u32::from_le_bytes([data[4], data[5], data[6], data[7]]);
        if seq == 0 {
            return None;
        }
        let mx = (i16::from_le_bytes([data[8], data[9]]) as f32 * (1.0 / 32767.0)).clamp(-1.0, 1.0);
        let mz = (i16::from_le_bytes([data[10], data[11]]) as f32 * (1.0 / 32767.0)).clamp(-1.0, 1.0);
        let yaw = i16::from_le_bytes([data[12], data[13]]) as f32 * (core::f32::consts::PI / 32767.0);
        let pitch = (i16::from_le_bytes([data[14], data[15]]) as f32
            * (core::f32::consts::FRAC_PI_2 / 32767.0))
            .clamp(-core::f32::consts::FRAC_PI_2, core::f32::consts::FRAC_PI_2);

        let (subtick_frac, rtt_ms) = if is_ex {
            let q_sub = u16::from_le_bytes([data[16], data[17]]);
            let sub_ms = (q_sub as f32) * 0.01;
            let frac = ((sub_ms / (1000.0 / 60.0)) * 255.0).round().clamp(0.0, 255.0) as u8;
            let raw_rtt = u16::from_le_bytes([data[18], data[19]]);
            let rtt = if raw_rtt <= 9999 { Some(raw_rtt) } else { None };
            (frac, rtt)
        } else {
            (0u8, None)
        };

        let js_bits = bits16 | if twin_salvo { JS_CMD_TWIN_SALVO } else { 0 };
        return Some(ParsedWireInput::CanonicalJs {
            seq,
            mx,
            mz,
            yaw,
            pitch,
            js_bits,
            raw_weapon: weapon,
            subtick_frac,
            acked_tick: 0,
            prefer_qdl1: false,
            rtt_ms,
        });
    }

    None
}

#[allow(dead_code)]
fn encode_canonical_b3(seq: u32, mx: f32, mz: f32, yaw: f32, pitch: f32, js_bits: u32, weapon: u8) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0] = CMD_MAGIC_LEGACY;
    buf[1] = (weapon & 0x0f) | if (js_bits & JS_CMD_TWIN_SALVO) != 0 { 0x80 } else { 0 };
    buf[2..4].copy_from_slice(&((js_bits & 0xffff) as u16).to_le_bytes());
    buf[4..8].copy_from_slice(&seq.to_le_bytes());
    let mx_q = (mx.clamp(-1.0, 1.0) * 32767.0).round() as i16;
    let mz_q = (mz.clamp(-1.0, 1.0) * 32767.0).round() as i16;
    let yaw_q = ((yaw / core::f32::consts::PI).clamp(-1.0, 1.0) * 32767.0).round() as i16;
    let pitch_q = ((pitch / core::f32::consts::FRAC_PI_2).clamp(-1.0, 1.0) * 32767.0).round() as i16;
    buf[8..10].copy_from_slice(&mx_q.to_le_bytes());
    buf[10..12].copy_from_slice(&mz_q.to_le_bytes());
    buf[12..14].copy_from_slice(&yaw_q.to_le_bytes());
    buf[14..16].copy_from_slice(&pitch_q.to_le_bytes());
    buf
}

fn encode_binary_cmd_acked(
    yaw: f32,
    pitch: f32,
    buttons: u16,
    subtick_frac: u8,
    last_acked_tick: u32,
    seq: u16,
) -> [u8; 20] {
    let mut buf = [0u8; 20];
    buf[0] = CMD_MAGIC_QUIC_ACKED;
    buf[1] = 2;
    buf[2] = subtick_frac;
    buf[3] = 0;
    buf[4..6].copy_from_slice(&buttons.to_le_bytes());
    let yaw_q = ((yaw / core::f32::consts::PI).clamp(-1.0, 1.0) * 32767.0) as i16;
    let pitch_q = ((pitch / core::f32::consts::FRAC_PI_2).clamp(-1.0, 1.0) * 32767.0) as i16;
    buf[10..12].copy_from_slice(&yaw_q.to_le_bytes());
    buf[12..14].copy_from_slice(&pitch_q.to_le_bytes());
    buf[14..18].copy_from_slice(&last_acked_tick.to_le_bytes());
    buf[18..20].copy_from_slice(&seq.to_le_bytes());
    buf
}

// Minimal zero-dependency flat JSON array tokenizer for browser control frames:
//   Hello:   [3, role, "Pilot", unit?]
//   Ping:    ["ping", clientTs, reportedRtt?]
//   Resync:  ["resync"]
//   Shield:  ["shield", mask]
//   Chat:    ["chat", "message"]
//   Emote:   ["emote", "gg", "extra"?]
//   Input:   [seq, mx, mz, yaw, pitch, jsBits, weapon]
#[derive(Debug, PartialEq)]
enum JsonElem {
    Str(String),
    Num(String),
    Other,
}

fn parse_flat_json_array(raw: &str) -> Option<Vec<JsonElem>> {
    let s = raw.trim();
    if !s.starts_with('[') || !s.ends_with(']') {
        return None;
    }
    let inner = s[1..s.len() - 1].trim();
    if inner.is_empty() {
        return Some(Vec::new());
    }
    let bytes = inner.as_bytes();
    let mut out = Vec::with_capacity(8);
    let mut i = 0usize;
    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        if bytes[i] == b'"' {
            i += 1;
            let mut val = String::new();
            while i < bytes.len() {
                let c = bytes[i];
                if c == b'\\' && i + 1 < bytes.len() {
                    let esc = bytes[i + 1];
                    match esc {
                        b'"' | b'\\' | b'/' => val.push(esc as char),
                        b'n' => val.push('\n'),
                        b'r' => val.push('\r'),
                        b't' => val.push('\t'),
                        _ => val.push(esc as char),
                    }
                    i += 2;
                } else if c == b'"' {
                    i += 1;
                    break;
                } else {
                    let ch_start = i;
                    if let Ok(rem) = core::str::from_utf8(&bytes[ch_start..])
                        && let Some(ch) = rem.chars().next()
                    {
                        val.push(ch);
                        i += ch.len_utf8();
                    } else {
                        i += 1;
                    }
                }
            }
            out.push(JsonElem::Str(val));
        } else {
            let start = i;
            let mut depth = 0i32;
            while i < bytes.len() {
                let c = bytes[i];
                if c == b'[' || c == b'{' {
                    depth += 1;
                } else if c == b']' || c == b'}' {
                    depth -= 1;
                } else if c == b',' && depth == 0 {
                    break;
                }
                i += 1;
            }
            let tok = inner[start..i].trim();
            if tok.parse::<f64>().is_ok() {
                out.push(JsonElem::Num(tok.to_string()));
            } else {
                out.push(JsonElem::Other);
            }
        }
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i < bytes.len() && bytes[i] == b',' {
            i += 1;
        }
    }
    Some(out)
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars().take(160) {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

enum ClientControlAction {
    Hello { role: u8, name: String, unit_id: u16 },
    Ping { ts_raw: String, rtt: Option<u16> },
    Resync,
    Shield(u8),
    Chat(String),
    Emote(String, Option<String>),
    Input(ParsedWireInput),
}

fn parse_client_json_message(raw: &str, joined: bool, prefer_qdl1: bool) -> Option<ClientControlAction> {
    let elems = parse_flat_json_array(raw)?;
    if elems.is_empty() {
        return None;
    }
    if !joined
        && elems.len() >= 3
        && let (JsonElem::Num(proto), JsonElem::Num(role_s), JsonElem::Str(name)) =
            (&elems[0], &elems[1], &elems[2])
        && proto.parse::<u32>().ok() == Some(3)
    {
        let role = role_s.parse::<u8>().ok().filter(|&r| r <= 2).unwrap_or(0);
        let unit_id = elems
            .get(3)
            .and_then(|e| match e {
                JsonElem::Num(u) => u.parse::<u16>().ok(),
                _ => None,
            })
            .unwrap_or(0);
        let clean_name = if name.trim().is_empty() {
            "Pilot".to_string()
        } else {
            name.trim().chars().take(24).collect()
        };
        return Some(ClientControlAction::Hello {
            role,
            name: clean_name,
            unit_id,
        });
    }

    match &elems[0] {
        JsonElem::Str(tag) => match tag.as_str() {
            "ping" => {
                let ts_raw = match elems.get(1) {
                    Some(JsonElem::Num(n)) => n.clone(),
                    _ => return None,
                };
                let rtt = match elems.get(2) {
                    Some(JsonElem::Num(r)) => r.parse::<f64>().ok().map(|v| v.clamp(0.0, 9999.0) as u16),
                    _ => None,
                };
                Some(ClientControlAction::Ping { ts_raw, rtt })
            }
            "resync" => Some(ClientControlAction::Resync),
            "shield" => {
                let m = match elems.get(1) {
                    Some(JsonElem::Num(n)) => n.parse::<u8>().ok().unwrap_or(0).min(3),
                    _ => 0,
                };
                Some(ClientControlAction::Shield(m))
            }
            "chat" => match elems.get(1) {
                Some(JsonElem::Str(t)) if !t.trim().is_empty() => {
                    Some(ClientControlAction::Chat(t.trim().chars().take(140).collect()))
                }
                _ => None,
            },
            "emote" => match elems.get(1) {
                Some(JsonElem::Str(eid)) if !eid.is_empty() => {
                    let extra = match elems.get(2) {
                        Some(JsonElem::Str(ex)) if !ex.is_empty() => Some(ex.clone()),
                        _ => None,
                    };
                    Some(ClientControlAction::Emote(eid.clone(), extra))
                }
                _ => None,
            },
            _ => None,
        },
        JsonElem::Num(seq_s) if joined && elems.len() >= 7 => {
            let seq = seq_s.parse::<u32>().ok().filter(|&v| v > 0)?;
            let num_at = |idx: usize| -> Option<f32> {
                match elems.get(idx) {
                    Some(JsonElem::Num(s)) => s.parse::<f32>().ok(),
                    _ => None,
                }
            };
            let mx = num_at(1)?.clamp(-1.0, 1.0);
            let mz = num_at(2)?.clamp(-1.0, 1.0);
            let yaw = num_at(3)?;
            let pitch = num_at(4)?.clamp(-core::f32::consts::FRAC_PI_2, core::f32::consts::FRAC_PI_2);
            let js_bits = match elems.get(5) {
                Some(JsonElem::Num(s)) => s.parse::<u32>().ok()?,
                _ => return None,
            };
            let raw_weapon = match elems.get(6) {
                Some(JsonElem::Num(s)) => s.parse::<u8>().ok().filter(|&w| (1..=10).contains(&w))?,
                _ => return None,
            };
            Some(ClientControlAction::Input(ParsedWireInput::CanonicalJs {
                seq,
                mx,
                mz,
                yaw,
                pitch,
                js_bits,
                raw_weapon,
                subtick_frac: 0,
                acked_tick: 0,
                prefer_qdl1,
                rtt_ms: None,
            }))
        }
        _ => None,
    }
}

fn percentile_ms(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

async fn run_quic_swarm_bench(
    url: &str,
    cert_hex: &str,
    pilots: usize,
    duration_ms: u64,
) -> Result<(), Box<dyn std::error::Error>> {
    let hash_bytes = from_hex_32(cert_hex).ok_or("invalid 64-char sha256 hex cert hash")?;
    let mut handles = Vec::with_capacity(pilots);
    let url = Arc::new(url.to_string());
    let end_dur = Duration::from_millis(duration_ms);

    for p in 0..pilots {
        let u = url.clone();
        handles.push(tokio::spawn(async move {
            let cfg = ClientConfig::builder()
                .with_bind_default()
                .with_server_certificate_hashes([Sha256Digest::new(hash_bytes)])
                .build();
            let Ok(ep) = Endpoint::client(cfg) else {
                return (0usize, Vec::<f64>::new(), 0usize);
            };
            let Ok(conn) = ep.connect(u.as_str()).await else {
                return (0usize, Vec::<f64>::new(), 0usize);
            };
            let start = Instant::now();
            let mut ticker = interval(Duration::from_micros(16_667));
            ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
            let mut last_rx: Option<Instant> = None;
            let mut gaps = Vec::with_capacity(256);
            let mut frames = 0usize;
            let mut stalls = 0usize;
            let mut step = 0u32;
            let mut last_acked_tick = 0u32;

            while start.elapsed() < end_dur {
                tokio::select! {
                    _ = ticker.tick() => {
                        step = step.wrapping_add(1);
                        let yaw = ((step as f32) * 0.05 + (p as f32) * 0.1).sin();
                        let pkt = encode_binary_cmd_acked(
                            yaw,
                            0.0,
                            if step.is_multiple_of(8) { 1 } else { 0 },
                            ((step * 37) & 255) as u8,
                            last_acked_tick,
                            step as u16,
                        );
                        let _ = conn.send_datagram(pkt);
                    }
                    dg = conn.receive_datagram() => {
                        if let Ok(d) = dg {
                            let bytes = d.payload();
                            if bytes.len() >= 8 {
                                let magic = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
                                if magic == sim_core::sgf4::QUIC_DELTA_MAGIC {
                                    last_acked_tick = u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]);
                                }
                            }
                            let now = Instant::now();
                            frames += 1;
                            if let Some(prev) = last_rx {
                                let ms = now.duration_since(prev).as_secs_f64() * 1000.0;
                                gaps.push(ms);
                                if ms > 50.0 {
                                    stalls += 1;
                                }
                            }
                            last_rx = Some(now);
                        } else {
                            break;
                        }
                    }
                }
            }
            conn.close(0u32.into(), b"bench-done");
            (frames, gaps, stalls)
        }));
    }

    let mut total_frames = 0usize;
    let mut total_stalls = 0usize;
    let mut all_gaps = Vec::new();
    let mut connected_pilots = 0usize;
    for h in handles {
        if let Ok((frames, gaps, stalls)) = h.await {
            if frames > 0 {
                connected_pilots += 1;
            }
            total_frames += frames;
            total_stalls += stalls;
            all_gaps.extend(gaps);
        }
    }
    all_gaps.sort_by(|a, b| a.total_cmp(b));
    let p50 = percentile_ms(&all_gaps, 0.50);
    let p95 = percentile_ms(&all_gaps, 0.95);
    let p99 = percentile_ms(&all_gaps, 0.99);
    println!(
        "{{\"transport\":\"quic-datagram\",\"pilots\":{},\"connected\":{},\"framesRecv\":{},\"p50GapMs\":{:.2},\"p95GapMs\":{:.2},\"p99GapMs\":{:.2},\"holStallsOver50ms\":{}}}",
        pilots, connected_pilots, total_frames, p50, p95, p99, total_stalls
    );
    Ok(())
}

struct ClientSlot {
    seat: usize,
    role: u8,
    unit_id: u16,
    name: String,
    passive_shield: u8,
    ping_ms: Option<u16>,
    use_qdl1: bool,
    browser_envelope: bool,
    last_seq: u32,
    desired_form: Option<u8>,
    qdl_ring: Box<[[QuicPilotState; MAX_SEATS]; BASELINE_RING_CAP]>,
    qdl_ticks: [u32; BASELINE_RING_CAP],
    bin_tx: mpsc::Sender<Vec<u8>>,
    ctrl_tx: Option<mpsc::Sender<String>>,
}

fn format_roster_json(clients: &BTreeMap<u64, ClientSlot>, room: &RoomState) -> String {
    let mut rows = String::from("[");
    let mut first = true;
    for slot in clients.values() {
        if !first {
            rows.push(',');
        }
        first = false;
        let ping_str = slot
            .ping_ms
            .map(|p| p.to_string())
            .unwrap_or_else(|| "null".to_string());
        rows.push_str(&format!(
            "[{},\"HK\",{},{},null,0,null,{},{},{},{}]",
            slot.seat,
            ping_str,
            slot.passive_shield,
            slot.role,
            slot.unit_id,
            room.team[slot.seat],
            json_escape(&slot.name)
        ));
    }
    rows.push(']');
    rows
}

fn broadcast_roster(clients: &BTreeMap<u64, ClientSlot>, room: &RoomState) {
    let msg = format!("[\"roster\",{}]", format_roster_json(clients, room));
    for slot in clients.values() {
        if let Some(tx) = &slot.ctrl_tx {
            let _ = tx.try_send(msg.clone());
        }
    }
}

async fn run_room_actor(
    world: Arc<WorldAsset>,
    units: Arc<UnitTable>,
    mut rx: mpsc::Receiver<RoomCmd>,
    mut shutdown: watch::Receiver<bool>,
) {
    let mut room = RoomState::new(&world, 0x5d60_2027);
    let mut encoder = Sgf4Encoder::new();
    let mut clients: BTreeMap<u64, ClientSlot> = BTreeMap::new();
    let mut qdl_buf = vec![0u8; 1200];
    let mut next_view = [QuicPilotState::default(); MAX_SEATS];
    let mut tick_timer = interval(Duration::from_micros(16_667));
    tick_timer.set_missed_tick_behavior(MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            _ = shutdown.changed() => {
                if *shutdown.borrow() {
                    break;
                }
            }
            Some(cmd) = rx.recv() => {
                match cmd {
                    RoomCmd::Join {
                        conn_id,
                        role,
                        unit_id,
                        name,
                        pvp_room,
                        use_quic_datagram,
                        browser_envelope,
                        bin_tx,
                        ctrl_tx,
                    } => {
                        if clients.contains_key(&conn_id) {
                            continue;
                        }
                        if let Some(pvp) = pvp_room {
                            encoder.set_pvp_mode(pvp);
                        }
                        if let Some(seat) = room.occupied.iter().position(|&occ| occ == 0) {
                            room.join_seat(seat, seat as u8, role, unit_id);
                            let udef = units.get(unit_id);
                            let init_aidx = udef.banks[0].arsenal_idx;
                            if init_aidx != 0 {
                                room.weapon[seat] = init_aidx;
                            }
                            encoder.request_full_sync(seat);
                            clients.insert(conn_id, ClientSlot {
                                seat,
                                role,
                                unit_id,
                                name: if name.is_empty() { format!("Pilot {}", seat + 1) } else { name },
                                passive_shield: 0,
                                ping_ms: None,
                                use_qdl1: use_quic_datagram,
                                browser_envelope,
                                last_seq: 0,
                                desired_form: None,
                                qdl_ring: Box::new([[QuicPilotState::default(); MAX_SEATS]; BASELINE_RING_CAP]),
                                qdl_ticks: [0u32; BASELINE_RING_CAP],
                                bin_tx,
                                ctrl_tx: ctrl_tx.clone(),
                            });
                            if let Some(tx) = &ctrl_tx {
                                let roster = format_roster_json(&clients, &room);
                                let ready = format!(
                                    "[\"ready\",{},\"GCP\",null,{{\"hz\":60,\"bin\":true,\"cmdEx\":true,\"social\":true,\"hard\":100,\"soft\":64,\"country\":\"HK\",\"roster\":{}}}]",
                                    seat, roster
                                );
                                let _ = tx.try_send(ready);
                            }
                            broadcast_roster(&clients, &room);
                        } else if let Some(tx) = &ctrl_tx {
                            let _ = tx.try_send("[\"error\",\"Room is full\"]".to_string());
                        }
                    }
                    RoomCmd::Input { conn_id, parsed } => {
                        if let Some(slot) = clients.get_mut(&conn_id) {
                            let seat = slot.seat;
                            match parsed {
                                ParsedWireInput::CanonicalJs {
                                    seq,
                                    mx,
                                    mz,
                                    yaw,
                                    pitch,
                                    js_bits,
                                    raw_weapon,
                                    subtick_frac,
                                    acked_tick,
                                    prefer_qdl1,
                                    rtt_ms,
                                } => {
                                    let udef = units.get(room.unit_id[seat]);
                                    let (buttons, weapon_slot, alt_mask, desired_form) =
                                        translate_js_command_bits(js_bits, raw_weapon, room.form[seat], udef);
                                    room.inputs[seat] = PilotInput {
                                        mx,
                                        mz,
                                        yaw,
                                        pitch,
                                        buttons,
                                        weapon_slot,
                                        alt_mask,
                                        subtick_frac,
                                    };
                                    slot.desired_form = Some(desired_form);
                                    if seq != 0 {
                                        slot.last_seq = seq;
                                    }
                                    if let Some(r) = rtt_ms {
                                        slot.ping_ms = Some(r);
                                    }
                                    if prefer_qdl1 {
                                        slot.use_qdl1 = true;
                                    }
                                    if acked_tick > 0 {
                                        encoder.ack_tick(seat, acked_tick);
                                    }
                                }
                                ParsedWireInput::RawRust {
                                    seq,
                                    input,
                                    acked_tick,
                                    prefer_qdl1,
                                } => {
                                    room.inputs[seat] = input;
                                    slot.desired_form = None;
                                    if seq != 0 {
                                        slot.last_seq = seq;
                                    }
                                    if prefer_qdl1 {
                                        slot.use_qdl1 = true;
                                    }
                                    if acked_tick > 0 {
                                        encoder.ack_tick(seat, acked_tick);
                                    }
                                }
                            }
                        }
                    }
                    RoomCmd::Resync { conn_id } => {
                        if let Some(slot) = clients.get_mut(&conn_id) {
                            encoder.request_full_sync(slot.seat);
                            slot.qdl_ticks.fill(0);
                        }
                    }
                    RoomCmd::Ping { conn_id, client_ts_raw, reported_rtt } => {
                        let mut changed_ping = false;
                        if let Some(slot) = clients.get_mut(&conn_id) {
                            if let Some(r) = reported_rtt
                                && slot.ping_ms != Some(r)
                            {
                                slot.ping_ms = Some(r);
                                changed_ping = true;
                            }
                            if let Some(tx) = &slot.ctrl_tx {
                                let _ = tx.try_send(format!("[\"pong\",{}]", client_ts_raw));
                            }
                        }
                        if changed_ping {
                            broadcast_roster(&clients, &room);
                        }
                    }
                    RoomCmd::Shield { conn_id, mask } => {
                        if let Some(slot) = clients.get_mut(&conn_id) {
                            slot.passive_shield = mask.min(3);
                            broadcast_roster(&clients, &room);
                        }
                    }
                    RoomCmd::Chat { conn_id, text } => {
                        if let Some(sender) = clients.get(&conn_id) {
                            let msg = format!(
                                "[\"chat\",{{\"pilotId\":{},\"name\":{},\"team\":{},\"text\":{}}}]",
                                sender.seat,
                                json_escape(&sender.name),
                                room.team[sender.seat],
                                json_escape(&text)
                            );
                            for slot in clients.values() {
                                if let Some(tx) = &slot.ctrl_tx {
                                    let _ = tx.try_send(msg.clone());
                                }
                            }
                        }
                    }
                    RoomCmd::Emote { conn_id, emote_id, extra } => {
                        if let Some(sender) = clients.get(&conn_id) {
                            let extra_json = extra
                                .as_deref()
                                .map(json_escape)
                                .unwrap_or_else(|| "null".to_string());
                            let msg = format!(
                                "[\"emote\",{{\"pilotId\":{},\"country\":\"HK\",\"emoteId\":{},\"extra\":{},\"durationMs\":4000}}]",
                                sender.seat,
                                json_escape(&emote_id),
                                extra_json
                            );
                            for slot in clients.values() {
                                if let Some(tx) = &slot.ctrl_tx {
                                    let _ = tx.try_send(msg.clone());
                                }
                            }
                        }
                    }
                    RoomCmd::Leave { conn_id } => {
                        if let Some(slot) = clients.remove(&conn_id) {
                            room.leave_seat(slot.seat);
                            broadcast_roster(&clients, &room);
                        }
                    }
                }
            }
            _ = tick_timer.tick() => {
                if clients.is_empty() {
                    continue;
                }
                for slot in clients.values() {
                    if let Some(want_form) = slot.desired_form {
                        if room.form[slot.seat] != (want_form & 1) {
                            room.inputs[slot.seat].buttons |= BTN_FORM_TOGGLE;
                        } else {
                            room.inputs[slot.seat].buttons &= !BTN_FORM_TOGGLE;
                        }
                    }
                }
                room.step_tick(&world, &units, DT);
                for inp in &mut room.inputs {
                    inp.buttons &= !BTN_FORM_TOGGLE;
                }

                let need_sgf4 = clients.values().any(|c| !c.use_qdl1);
                if need_sgf4 {
                    encoder.encode_all_observers(&room);
                }
                for slot in clients.values_mut() {
                    let seat = slot.seat;
                    let keepalive = (room.tick as usize + seat).is_multiple_of(6);
                    if slot.use_qdl1 {
                        let ack = encoder.obs_last_acked_tick[seat];
                        let use_base = ack != 0
                            && room.tick.wrapping_sub(ack) < BASELINE_RING_CAP as u32
                            && slot.qdl_ticks[(ack as usize) & BASELINE_RING_MASK] == ack;
                        let base_snap = if use_base {
                            Some(slot.qdl_ring[(ack as usize) & BASELINE_RING_MASK])
                        } else {
                            None
                        };
                        let n = encoder.encode_quic_delta_aoi_for_observer_tracked(
                            &room,
                            seat,
                            base_snap.as_ref(),
                            if use_base { ack } else { 0 },
                            room.inputs[seat].subtick_frac,
                            QDL1_AOI_BUDGET_BYTES,
                            Some(&mut next_view),
                            &mut qdl_buf,
                        );
                        if n > 0
                            && (qdl_buf[18] > 0 || qdl_buf[19] > 0 || keepalive)
                            && slot.bin_tx.try_send(qdl_buf[..n].to_vec()).is_ok()
                        {
                            let dst_slot = (room.tick as usize) & BASELINE_RING_MASK;
                            slot.qdl_ring[dst_slot] = next_view;
                            slot.qdl_ticks[dst_slot] = room.tick;
                        }
                        continue;
                    }
                    let off = encoder.out_offsets[seat] as usize;
                    let len = encoder.out_lens[seat] as usize;
                    if len == 0 || off + len > encoder.out_buf.len() {
                        continue;
                    }
                    let sgf4_bytes = &encoder.out_buf[off..off + len];
                    if slot.browser_envelope {
                        let mut framed = Vec::with_capacity(5 + len);
                        framed.extend_from_slice(&slot.last_seq.to_le_bytes());
                        framed.push(0u8); // 0 shot marks
                        framed.extend_from_slice(sgf4_bytes);
                        let _ = slot.bin_tx.try_send(framed);
                    } else {
                        let _ = slot.bin_tx.try_send(sgf4_bytes.to_vec());
                    }
                }
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn dispatch_json_action(
    tx: &mpsc::Sender<RoomCmd>,
    conn_id: u64,
    action: ClientControlAction,
    joined: &mut bool,
    pvp_room: Option<bool>,
    use_quic_datagram: bool,
    bin_tx: &mpsc::Sender<Vec<u8>>,
    ctrl_tx: &mpsc::Sender<String>,
) {
    match action {
        ClientControlAction::Hello { role, name, unit_id } => {
            if !*joined {
                *joined = true;
                let _ = tx.try_send(RoomCmd::Join {
                    conn_id,
                    role,
                    unit_id,
                    name,
                    pvp_room,
                    use_quic_datagram,
                    browser_envelope: true,
                    bin_tx: bin_tx.clone(),
                    ctrl_tx: Some(ctrl_tx.clone()),
                });
            }
        }
        ClientControlAction::Ping { ts_raw, rtt } => {
            let _ = tx.try_send(RoomCmd::Ping {
                conn_id,
                client_ts_raw: ts_raw,
                reported_rtt: rtt,
            });
        }
        ClientControlAction::Resync => {
            let _ = tx.try_send(RoomCmd::Resync { conn_id });
        }
        ClientControlAction::Shield(mask) => {
            let _ = tx.try_send(RoomCmd::Shield { conn_id, mask });
        }
        ClientControlAction::Chat(text) => {
            let _ = tx.try_send(RoomCmd::Chat { conn_id, text });
        }
        ClientControlAction::Emote(emote_id, extra) => {
            let _ = tx.try_send(RoomCmd::Emote {
                conn_id,
                emote_id,
                extra,
            });
        }
        ClientControlAction::Input(parsed) => {
            let _ = tx.try_send(RoomCmd::Input { conn_id, parsed });
        }
    }
}

fn now_unix_sec() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let mut quic_port: u16 = 4433;
    let mut ws_port: u16 = 4434;
    let mut bind_ip: IpAddr = IpAddr::V4(Ipv4Addr::UNSPECIFIED);
    let mut cert_hosts: Vec<String> = vec!["localhost".to_string(), "127.0.0.1".to_string()];
    let mut wpk_path = String::new();
    let mut unt_path = String::new();
    let mut require_ticket = false;
    let mut ticket_secret = env::var("ROOM_TICKET_SECRET").unwrap_or_default();
    let mut issue_spec: Option<String> = None;
    let mut bench_args: Option<(String, String, usize, u64)> = None;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--quic-port" if i + 1 < args.len() => {
                quic_port = args[i + 1].parse().unwrap_or(4433);
                i += 2;
            }
            "--ws-port" if i + 1 < args.len() => {
                ws_port = args[i + 1].parse().unwrap_or(4434);
                i += 2;
            }
            "--bind" if i + 1 < args.len() => {
                if let Ok(ip) = args[i + 1].parse::<IpAddr>() {
                    bind_ip = ip;
                }
                i += 2;
            }
            "--cert-host" if i + 1 < args.len() => {
                for h in args[i + 1].split(',') {
                    let clean = h.trim();
                    if !clean.is_empty() && !cert_hosts.iter().any(|x| x == clean) {
                        cert_hosts.push(clean.to_string());
                    }
                }
                i += 2;
            }
            "--worldpack" if i + 1 < args.len() => {
                wpk_path = args[i + 1].clone();
                i += 2;
            }
            "--units" if i + 1 < args.len() => {
                unt_path = args[i + 1].clone();
                i += 2;
            }
            "--require-ticket" => {
                require_ticket = true;
                i += 1;
            }
            "--issue-ticket" if i + 1 < args.len() => {
                issue_spec = Some(args[i + 1].clone());
                i += 2;
            }
            "--bench-quic-swarm" if i + 4 < args.len() => {
                let url = args[i + 1].clone();
                let hash = args[i + 2].clone();
                let pilots = args[i + 3].parse().unwrap_or(50);
                let dur = args[i + 4].parse().unwrap_or(4000);
                bench_args = Some((url, hash, pilots, dur));
                i += 5;
            }
            _ => i += 1,
        }
    }

    if let Some((url, hash, pilots, dur)) = bench_args {
        return run_quic_swarm_bench(&url, &hash, pilots, dur).await;
    }

    if ticket_secret.is_empty() && require_ticket {
        return Err("ROOM_TICKET_SECRET is required with --require-ticket".into());
    }
    if ticket_secret.is_empty() {
        ticket_secret = "local-dev-ephemeral".to_string();
    }

    if let Some(spec) = issue_spec {
        let mut parts = spec.split(':');
        let seat: u8 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let role: u8 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let unit: u16 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
        let ttl: u64 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(60);
        let tok = sign_ticket(ticket_secret.as_bytes(), seat, role, unit, now_unix_sec() + ttl);
        println!("{}", to_hex(&tok));
        return Ok(());
    }

    let world = if !wpk_path.is_empty() {
        let bytes = fs::read(&wpk_path)?;
        Arc::new(WorldAsset::from_wpk_bytes(&bytes).ok_or("invalid WPK1 worldpack")?)
    } else {
        Arc::new(WorldAsset::empty())
    };
    let units = if !unt_path.is_empty() {
        let bytes = fs::read(&unt_path)?;
        Arc::new(UnitTable::from_unt_bytes(&bytes).ok_or("invalid UNT1 unit table")?)
    } else {
        Arc::new(
            UnitTable::from_unt_bytes(EMBEDDED_UNIT_TABLE)
                .unwrap_or_else(UnitTable::fallback_single),
        )
    };

    let (room_tx, room_rx) = mpsc::channel::<RoomCmd>(1024);
    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    let actor_handle = tokio::spawn(run_room_actor(world.clone(), units.clone(), room_rx, shutdown_rx));

    // HTTP/3 WebTransport QUIC server
    let wt_identity = Identity::self_signed(cert_hosts.iter().map(String::as_str))?;
    let cert_hash = wt_identity.certificate_chain().as_slice()[0].hash();
    let cert_hex = to_hex(cert_hash.as_ref());
    let wt_config = ServerConfig::builder()
        .with_bind_address(SocketAddr::new(bind_ip, quic_port))
        .with_identity(wt_identity)
        .build();
    let wt_server = Endpoint::server(wt_config)?;

    // Binary SGF4 WebSocket fallback listener (0.0.0.0 by default so GCP VMs accept external peers)
    let ws_addr = SocketAddr::new(bind_ip, ws_port);
    let ws_listener = TcpListener::bind(ws_addr).await?;
    let actual_quic_port = wt_server.local_addr()?.port();
    let actual_ws_port = ws_listener.local_addr()?.port();

    println!(
        "{{\"event\":\"ready\",\"quicPort\":{},\"wsPort\":{},\"slabs\":{},\"units\":{},\"certSha256\":\"{}\"}}",
        actual_quic_port,
        actual_ws_port,
        world.slab_count,
        units.units.len(),
        cert_hex
    );

    let wt_tx = room_tx.clone();
    let wt_secret = Arc::new(ticket_secret.into_bytes());
    let wt_secret_ws = wt_secret.clone();
    let mut next_conn_id = 1u64;

    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {
                break;
            }
            incoming = wt_server.accept() => {
                let conn_id = next_conn_id;
                next_conn_id += 1;
                let tx = wt_tx.clone();
                let sec = wt_secret.clone();
                tokio::spawn(async move {
                    let Ok(req) = incoming.await else { return };
                    let pvp_room = room_path_is_pvp(req.path());
                    let Ok(conn) = req.accept().await else { return };
                    let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(8);
                    let (ctrl_tx, mut ctrl_rx) = mpsc::channel::<String>(32);

                    let mut joined_headless = false;
                    if require_ticket {
                        let Ok((mut send, mut recv)) = conn.accept_bi().await else { return };
                        let mut tok = [0u8; 48];
                        if recv.read_exact(&mut tok).await.is_err() { return }
                        let Some(verified) = verify_ticket(&sec, &tok, now_unix_sec()) else { return };
                        let _ = tx.send(RoomCmd::Join {
                            conn_id,
                            role: verified.role,
                            unit_id: verified.unit_id,
                            name: String::new(),
                            pvp_room,
                            use_quic_datagram: true,
                            browser_envelope: false,
                            bin_tx: out_tx.clone(),
                            ctrl_tx: Some(ctrl_tx.clone()),
                        }).await;
                        joined_headless = true;
                        let tx_bi = tx.clone();
                        let out_bi = out_tx.clone();
                        let ctrl_bi = ctrl_tx.clone();
                        tokio::spawn(async move {
                            let mut reader = BufReader::new(recv);
                            let mut line = String::new();
                            let mut joined = true;
                            loop {
                                tokio::select! {
                                    res = reader.read_line(&mut line) => {
                                        match res {
                                            Ok(0) | Err(_) => break,
                                            Ok(_) => {
                                                if let Some(act) = parse_client_json_message(&line, joined, true) {
                                                    dispatch_json_action(&tx_bi, conn_id, act, &mut joined, pvp_room, true, &out_bi, &ctrl_bi);
                                                }
                                                line.clear();
                                            }
                                        }
                                    }
                                    Some(msg) = ctrl_rx.recv() => {
                                        let mut payload = msg.into_bytes();
                                        payload.push(b'\n');
                                        if send.write_all(&payload).await.is_err() {
                                            break;
                                        }
                                    }
                                }
                            }
                        });
                    } else {
                        // Spawn optional reliable bidirectional JSON control stream handler for browser QUIC clients.
                        let conn_bi = conn.clone();
                        let tx_bi = tx.clone();
                        let out_bi = out_tx.clone();
                        let ctrl_bi = ctrl_tx.clone();
                        tokio::spawn(async move {
                            let Ok((mut send, recv)) = conn_bi.accept_bi().await else { return };
                            let mut reader = BufReader::new(recv);
                            let mut line = String::new();
                            let mut joined = false;
                            loop {
                                tokio::select! {
                                    res = reader.read_line(&mut line) => {
                                        match res {
                                            Ok(0) | Err(_) => break,
                                            Ok(_) => {
                                                if let Some(act) = parse_client_json_message(&line, joined, true) {
                                                    dispatch_json_action(&tx_bi, conn_id, act, &mut joined, pvp_room, true, &out_bi, &ctrl_bi);
                                                }
                                                line.clear();
                                            }
                                        }
                                    }
                                    Some(msg) = ctrl_rx.recv() => {
                                        let mut payload = msg.into_bytes();
                                        payload.push(b'\n');
                                        if send.write_all(&payload).await.is_err() {
                                            break;
                                        }
                                    }
                                }
                            }
                        });
                    }

                    loop {
                        tokio::select! {
                            dgram = conn.receive_datagram() => {
                                match dgram {
                                    Ok(d) => {
                                        if let Some(parsed) = parse_binary_cmd(&d.payload()) {
                                            if !joined_headless && matches!(parsed, ParsedWireInput::RawRust { .. }) {
                                                // Auto-admit headless benchmark swarm clients that send raw 0xb5 datagrams without JSON hello.
                                                joined_headless = true;
                                                let _ = tx.send(RoomCmd::Join {
                                                    conn_id,
                                                    role: 0,
                                                    unit_id: 0,
                                                    name: String::new(),
                                                    pvp_room,
                                                    use_quic_datagram: true,
                                                    browser_envelope: false,
                                                    bin_tx: out_tx.clone(),
                                                    ctrl_tx: None,
                                                }).await;
                                            }
                                            let _ = tx.try_send(RoomCmd::Input {
                                                conn_id,
                                                parsed,
                                            });
                                        }
                                    }
                                    Err(_) => break,
                                }
                            }
                            Some(frame) = out_rx.recv() => {
                                if let Some(max) = conn.max_datagram_size()
                                    && frame.len() <= max
                                {
                                    let _ = conn.send_datagram(&frame);
                                }
                            }
                        }
                    }
                    let _ = tx.send(RoomCmd::Leave { conn_id }).await;
                });
            }
            accepted = ws_listener.accept() => {
                let Ok((stream, _peer)) = accepted else { continue };
                let conn_id = next_conn_id;
                next_conn_id += 1;
                let tx = room_tx.clone();
                let sec = wt_secret_ws.clone();
                tokio::spawn(async move {
                    let mut req_path = String::new();
                    let Ok(ws) = accept_hdr_async(stream, |req: &Request, resp: Response| {
                        req_path = req.uri().path().to_string();
                        Ok(resp)
                    }).await else { return };
                    let pvp_room = room_path_is_pvp(&req_path);
                    let (mut write, mut read) = ws.split();
                    let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(8);
                    let (ctrl_tx, mut ctrl_rx) = mpsc::channel::<String>(32);
                    let mut joined = false;

                    if require_ticket {
                        let Some(Ok(Message::Binary(tok))) = read.next().await else { return };
                        let Some(verified) = verify_ticket(&sec, &tok, now_unix_sec()) else { return };
                        joined = true;
                        let _ = tx.send(RoomCmd::Join {
                            conn_id,
                            role: verified.role,
                            unit_id: verified.unit_id,
                            name: String::new(),
                            pvp_room,
                            use_quic_datagram: false,
                            browser_envelope: false,
                            bin_tx: out_tx.clone(),
                            ctrl_tx: Some(ctrl_tx.clone()),
                        }).await;
                    }

                    loop {
                        tokio::select! {
                            msg = read.next() => {
                                match msg {
                                    Some(Ok(Message::Text(txt))) => {
                                        if let Some(act) = parse_client_json_message(&txt, joined, false) {
                                            dispatch_json_action(&tx, conn_id, act, &mut joined, pvp_room, false, &out_tx, &ctrl_tx);
                                        }
                                    }
                                    Some(Ok(Message::Binary(b))) => {
                                        if let Some(parsed) = parse_binary_cmd(&b) {
                                            if !joined && !require_ticket {
                                                joined = true;
                                                let _ = tx.send(RoomCmd::Join {
                                                    conn_id,
                                                    role: 0,
                                                    unit_id: 0,
                                                    name: String::new(),
                                                    pvp_room,
                                                    use_quic_datagram: false,
                                                    browser_envelope: false,
                                                    bin_tx: out_tx.clone(),
                                                    ctrl_tx: None,
                                                }).await;
                                            }
                                            let _ = tx.try_send(RoomCmd::Input {
                                                conn_id,
                                                parsed,
                                            });
                                        }
                                    }
                                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                                    _ => {}
                                }
                            }
                            Some(ctrl_msg) = ctrl_rx.recv() => {
                                if write.send(Message::Text(ctrl_msg.into())).await.is_err() {
                                    break;
                                }
                            }
                            Some(frame) = out_rx.recv() => {
                                if write.send(Message::Binary(frame.into())).await.is_err() {
                                    break;
                                }
                            }
                        }
                    }
                    let _ = tx.send(RoomCmd::Leave { conn_id }).await;
                });
            }
        }
    }

    let _ = shutdown_tx.send(true);
    let _ = actor_handle.await;
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn canonical_b3_b4_b5_and_json_control_roundtrip() {
        // 1. Canonical 16B 0xb3 (`arena/network-binary.mjs`): seq=42, lock/scope(bit1) + fire(bit0) + mobilityForm(bit13) + twinSalvo(bit16), weapon=5
        let js_bits = (1 << 0) | (1 << 1) | (1 << 13) | JS_CMD_TWIN_SALVO;
        let b3 = encode_canonical_b3(42, 0.5, -0.25, 0.75, -0.2, js_bits, 5);
        match parse_binary_cmd(&b3).unwrap() {
            ParsedWireInput::CanonicalJs {
                seq,
                js_bits: parsed_bits,
                raw_weapon,
                subtick_frac,
                prefer_qdl1,
                ..
            } => {
                assert_eq!(seq, 42);
                assert_eq!(parsed_bits, js_bits);
                assert_eq!(raw_weapon, 5);
                assert_eq!(subtick_frac, 0);
                assert!(!prefer_qdl1);

                let units = UnitTable::from_unt_bytes(EMBEDDED_UNIT_TABLE).unwrap();
                let sf = units.get(0);
                let (btns, slot, alt, form) = translate_js_command_bits(parsed_bits, raw_weapon, 0, sf);
                assert_eq!(slot, 2, "Strike Freedom arsenal 5 (Linked Rifle) must resolve to slot 2");
                assert_eq!(form, 1);
                assert_ne!(btns & sim_core::BTN_FIRE, 0);
                assert_ne!(btns & sim_core::BTN_SCOPE, 0);
                assert_ne!(alt & 8, 0, "twinSalvo bit preserved in alt_mask");
            }
            other => panic!("expected CanonicalJs, got {:?}", other),
        }

        // 2. Canonical 20B 0xb4 (`encodeBinaryCommandEx` with 8.33ms subTickMs -> ~127 subtick_frac)
        let mut b4 = [0u8; 20];
        b4[0..16].copy_from_slice(&b3);
        b4[0] = CMD_MAGIC_EX;
        b4[16..18].copy_from_slice(&833u16.to_le_bytes());
        b4[18..20].copy_from_slice(&28u16.to_le_bytes());
        match parse_binary_cmd(&b4).unwrap() {
            ParsedWireInput::CanonicalJs {
                subtick_frac,
                rtt_ms,
                ..
            } => {
                assert!((126..=128).contains(&subtick_frac), "subtick_frac={}", subtick_frac);
                assert_eq!(rtt_ms, Some(28));
            }
            other => panic!("expected CanonicalJs for 0xb4, got {:?}", other),
        }

        // 3. Canonical browser 20B 0xb5 (`encodeQuicAckedPacket` with CMD_FLAG_JS_CANONICAL = 0x80)
        let mut b5_js = [0u8; 20];
        b5_js[0] = CMD_MAGIC_QUIC_ACKED;
        b5_js[1] = 5; // arsenal 5
        b5_js[2] = 200;
        b5_js[3] = CMD_FLAG_JS_CANONICAL | 1; // jump
        b5_js[4..6].copy_from_slice(&((1u16) | (1 << 1) | (1 << 2)).to_le_bytes());
        b5_js[14..18].copy_from_slice(&4242u32.to_le_bytes());
        b5_js[18..20].copy_from_slice(&77u16.to_le_bytes());
        match parse_binary_cmd(&b5_js).unwrap() {
            ParsedWireInput::CanonicalJs {
                seq,
                raw_weapon,
                subtick_frac,
                acked_tick,
                prefer_qdl1,
                ..
            } => {
                assert_eq!(seq, 77);
                assert_eq!(raw_weapon, 5);
                assert_eq!(subtick_frac, 200);
                assert_eq!(acked_tick, 4242);
                assert!(prefer_qdl1);
            }
            other => panic!("expected CanonicalJs for 0xb5(0x80), got {:?}", other),
        }

        // 4. Raw Rust 20B 0xb5 (`encodeQuicAckedInput` / swarm bench)
        let acked = encode_binary_cmd_acked(-0.75, 0.3, 1 | 4, 200, 4242, 77);
        match parse_binary_cmd(&acked).unwrap() {
            ParsedWireInput::RawRust {
                seq,
                input,
                acked_tick,
                prefer_qdl1,
            } => {
                assert!(prefer_qdl1);
                assert_eq!(seq, 77);
                assert_eq!(acked_tick, 4242);
                assert_eq!(input.subtick_frac, 200);
                assert_eq!(input.buttons, 1 | 4);
                assert!((input.yaw - (-0.75)).abs() < 0.001);
                assert!((input.pitch - 0.3).abs() < 0.001);
            }
            other => panic!("expected RawRust for 0xb5(0x00), got {:?}", other),
        }

        // 5. Browser JSON hello + ping + chat + input
        match parse_client_json_message("[3,1,\"Tom\",2]", false, true).unwrap() {
            ClientControlAction::Hello { role, name, unit_id } => {
                assert_eq!(role, 1);
                assert_eq!(name, "Tom");
                assert_eq!(unit_id, 2);
            }
            _ => panic!("expected Hello"),
        }
        match parse_client_json_message("[\"ping\",12345,24]", true, false).unwrap() {
            ClientControlAction::Ping { ts_raw, rtt } => {
                assert_eq!(ts_raw, "12345");
                assert_eq!(rtt, Some(24));
            }
            _ => panic!("expected Ping"),
        }
    }

    #[tokio::test]
    async fn live_http3_webtransport_bistream_handshake_and_qdl1_datagram_e2e() {
        use sim_core::sgf4::decode_quic_delta;

        let world = Arc::new(WorldAsset::empty());
        let units = Arc::new(UnitTable::from_unt_bytes(EMBEDDED_UNIT_TABLE).unwrap());
        let (room_tx, room_rx) = mpsc::channel::<RoomCmd>(256);
        let (shutdown_tx, shutdown_rx) = watch::channel(false);
        let actor = tokio::spawn(run_room_actor(world, units, room_rx, shutdown_rx));

        let wt_identity = Identity::self_signed(["localhost", "127.0.0.1"]).unwrap();
        let cert_hash = wt_identity.certificate_chain().as_slice()[0].hash();
        let hash_bytes: [u8; 32] = *cert_hash.as_ref();
        let wt_config = ServerConfig::builder()
            .with_bind_address(SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 0))
            .with_identity(wt_identity)
            .build();
        let wt_server = Endpoint::server(wt_config).unwrap();
        let port = wt_server.local_addr().unwrap().port();

        let tx_srv = room_tx.clone();
        let srv_task = tokio::spawn(async move {
            let Ok(req) = wt_server.accept().await.await else { return };
            let pvp_room = room_path_is_pvp(req.path());
            let Ok(conn) = req.accept().await else { return };
            let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(16);
            let (ctrl_tx, mut ctrl_rx) = mpsc::channel::<String>(32);

            let conn_bi = conn.clone();
            let tx_bi = tx_srv.clone();
            let out_bi = out_tx.clone();
            let ctrl_bi = ctrl_tx.clone();
            tokio::spawn(async move {
                let Ok((mut send, recv)) = conn_bi.accept_bi().await else { return };
                let mut reader = BufReader::new(recv);
                let mut line = String::new();
                let mut joined = false;
                loop {
                    tokio::select! {
                        res = reader.read_line(&mut line) => {
                            match res {
                                Ok(0) | Err(_) => break,
                                Ok(_) => {
                                    if let Some(act) = parse_client_json_message(&line, joined, true) {
                                        dispatch_json_action(&tx_bi, 1, act, &mut joined, pvp_room, true, &out_bi, &ctrl_bi);
                                    }
                                    line.clear();
                                }
                            }
                        }
                        Some(msg) = ctrl_rx.recv() => {
                            let mut payload = msg.into_bytes();
                            payload.push(b'\n');
                            if send.write_all(&payload).await.is_err() {
                                break;
                            }
                        }
                    }
                }
            });

            loop {
                tokio::select! {
                    dgram = conn.receive_datagram() => {
                        match dgram {
                            Ok(d) => {
                                if let Some(parsed) = parse_binary_cmd(&d.payload()) {
                                    let _ = tx_srv.try_send(RoomCmd::Input { conn_id: 1, parsed });
                                }
                            }
                            Err(_) => break,
                        }
                    }
                    Some(frame) = out_rx.recv() => {
                        let _ = conn.send_datagram(&frame);
                    }
                }
            }
        });

        // Connect real HTTP/3 WebTransport client speaking browser JSON hello + 0xb5(0x80) datagrams!
        let cfg = ClientConfig::builder()
            .with_bind_default()
            .with_server_certificate_hashes([Sha256Digest::new(hash_bytes)])
            .build();
        let ep = Endpoint::client(cfg).unwrap();
        let conn = ep
            .connect(format!("https://127.0.0.1:{}/battle/pvp", port).as_str())
            .await
            .unwrap();

        let (mut bi_send, bi_recv) = conn.open_bi().await.unwrap().await.unwrap();
        bi_send.write_all(b"[3,0,\"Pilot\",0]\n").await.unwrap();
        let mut bi_reader = BufReader::new(bi_recv);
        let mut ready_line = String::new();
        bi_reader.read_line(&mut ready_line).await.unwrap();
        assert!(
            ready_line.starts_with("[\"ready\",0,\"GCP\""),
            "unexpected ready line: {}",
            ready_line
        );

        // Read initial roster broadcast, then send ping and verify pong.
        let mut next_line = String::new();
        bi_send.write_all(b"[\"ping\",55555,18]\n").await.unwrap();
        let mut got_pong = false;
        for _ in 0..4 {
            next_line.clear();
            bi_reader.read_line(&mut next_line).await.unwrap();
            if next_line.starts_with("[\"pong\",55555]") {
                got_pong = true;
                break;
            }
        }
        assert!(got_pong, "expected pong on QUIC control bi-stream");

        // Receive initial QDL1 keyframe datagram, then send canonical JS 0xb5(0x80) Weapon-5 scoped shot!
        let dg1 = conn.receive_datagram().await.unwrap();
        let mut client_snap = [QuicPilotState::default(); MAX_SEATS];
        let hdr1 = decode_quic_delta(&dg1.payload(), None, &mut client_snap).unwrap();
        assert!(hdr1.tick >= 1);

        let mut pkt = [0u8; 20];
        pkt[0] = CMD_MAGIC_QUIC_ACKED;
        pkt[1] = 5; // Strike Freedom Linked Long-Range Beam Rifle
        pkt[2] = 128;
        pkt[3] = CMD_FLAG_JS_CANONICAL;
        pkt[4..6].copy_from_slice(&((1u16) | (1 << 1)).to_le_bytes()); // fire + lock(scope)
        pkt[14..18].copy_from_slice(&hdr1.tick.to_le_bytes());
        pkt[18..20].copy_from_slice(&1u16.to_le_bytes());
        conn.send_datagram(pkt).unwrap();

        let mut saw_weapon5_scoped = false;
        let mut saw_shot_event = false;
        let mut latest_snap = client_snap;
        for _ in 0..12 {
            let dg = conn.receive_datagram().await.unwrap();
            let payload = dg.payload();
            let base_tick = u32::from_le_bytes([payload[8], payload[9], payload[10], payload[11]]);
            let prev_snap = latest_snap;
            let base_ref = if base_tick == hdr1.tick {
                Some(&client_snap)
            } else {
                Some(&prev_snap)
            };
            if let Some(hdr) = decode_quic_delta(&payload, base_ref, &mut latest_snap) {
                if hdr.event_count > 0 {
                    saw_shot_event = true;
                }
                let sb = latest_snap[0].state_bits;
                if (sb & 0x0f) == 5 && ((sb >> 7) & 1) == 1 {
                    saw_weapon5_scoped = true;
                }
                if saw_weapon5_scoped && saw_shot_event {
                    break;
                }
            }
        }
        assert!(saw_weapon5_scoped, "QDL1 state_bits must reflect weapon=5 and scoping=1");
        assert!(saw_shot_event, "QDL1 datagram must deliver scoped sniper EV_SHOT event");

        conn.close(0u32.into(), b"done");
        let _ = shutdown_tx.send(true);
        srv_task.abort();
        let _ = actor.await;
    }
}

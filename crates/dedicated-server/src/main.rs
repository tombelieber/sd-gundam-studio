// Hybrid Rust Dedicated Combat Server:
// - Primary: HTTP/3 WebTransport (`wtransport 0.7.2`) Unreliable Datagrams (60Hz SGF4)
//            + Reliable Bidirectional Streams (handshake / roster / ticket auth)
// - Fallback: Binary SGF4 WebSocket (`tokio-tungstenite 0.30.0`) on TCP
// - Simulation: Shared read-only `world-core` WorldAsset + `<320 KB` `sim-core` RoomState

mod aoi;
mod auth_ticket;

use aoi::SpatialAoi;
use auth_ticket::{sign_ticket, verify_ticket};
use futures_util::{SinkExt, StreamExt};
use sim_core::sgf4::Sgf4Encoder;
use sim_core::unit_table::UnitTable;
use sim_core::{DT, MAX_SEATS, PilotInput, RoomState};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tokio::net::TcpListener;
use tokio::sync::{mpsc, watch};
use tokio::time::{MissedTickBehavior, interval};
use tokio_tungstenite::accept_async;
use tokio_tungstenite::tungstenite::Message;
use world_core::WorldAsset;
use wtransport::tls::Sha256Digest;
use wtransport::{ClientConfig, Endpoint, Identity, ServerConfig};

enum RoomCmd {
    Join {
        conn_id: u64,
        role: u8,
        unit_id: u16,
        tx: mpsc::Sender<Vec<u8>>,
    },
    Input {
        conn_id: u64,
        input: PilotInput,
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

fn parse_binary_cmd(data: &[u8]) -> Option<PilotInput> {
    if data.len() < 16 || data[0] != 0xb3 {
        return None;
    }
    let weapon_slot = data[1];
    let buttons = u16::from_le_bytes([data[4], data[5]]);
    let mx = i16::from_le_bytes([data[6], data[7]]) as f32 * (1.0 / 32767.0);
    let mz = i16::from_le_bytes([data[8], data[9]]) as f32 * (1.0 / 32767.0);
    let yaw = i16::from_le_bytes([data[10], data[11]]) as f32 * (core::f32::consts::PI / 32767.0);
    let pitch =
        i16::from_le_bytes([data[12], data[13]]) as f32 * (core::f32::consts::FRAC_PI_2 / 32767.0);
    Some(PilotInput {
        mx,
        mz,
        yaw,
        pitch,
        buttons,
        weapon_slot,
        alt_mask: 0,
    })
}

fn encode_binary_cmd(yaw: f32, pitch: f32, buttons: u16) -> [u8; 16] {
    let mut buf = [0u8; 16];
    buf[0] = 0xb3;
    buf[1] = 2; // weapon slot
    buf[4..6].copy_from_slice(&buttons.to_le_bytes());
    let yaw_q = ((yaw / core::f32::consts::PI).clamp(-1.0, 1.0) * 32767.0) as i16;
    let pitch_q = ((pitch / core::f32::consts::FRAC_PI_2).clamp(-1.0, 1.0) * 32767.0) as i16;
    buf[10..12].copy_from_slice(&yaw_q.to_le_bytes());
    buf[12..14].copy_from_slice(&pitch_q.to_le_bytes());
    buf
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

            while start.elapsed() < end_dur {
                tokio::select! {
                    _ = ticker.tick() => {
                        step = step.wrapping_add(1);
                        let yaw = ((step as f32) * 0.05 + (p as f32) * 0.1).sin();
                        let pkt = encode_binary_cmd(yaw, 0.0, if step.is_multiple_of(8) { 1 } else { 0 });
                        let _ = conn.send_datagram(pkt);
                    }
                    dg = conn.receive_datagram() => {
                        if dg.is_ok() {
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

async fn run_room_actor(
    world: Arc<WorldAsset>,
    units: Arc<UnitTable>,
    mut rx: mpsc::Receiver<RoomCmd>,
    mut shutdown: watch::Receiver<bool>,
) {
    let mut room = RoomState::new(&world, 0x5d60_2027);
    let mut encoder = Sgf4Encoder::new();
    let mut aoi = SpatialAoi::new();
    let mut clients: BTreeMap<u64, (usize, mpsc::Sender<Vec<u8>>)> = BTreeMap::new();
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
                    RoomCmd::Join { conn_id, role, unit_id, tx } => {
                        if let Some(seat) = room.occupied.iter().position(|&occ| occ == 0) {
                            room.join_seat(seat, seat as u8, role, unit_id);
                            encoder.request_full_sync(seat);
                            clients.insert(conn_id, (seat, tx));
                        }
                    }
                    RoomCmd::Input { conn_id, input } => {
                        if let Some(&(seat, _)) = clients.get(&conn_id) {
                            room.inputs[seat] = input;
                        }
                    }
                    RoomCmd::Leave { conn_id } => {
                        if let Some((seat, _)) = clients.remove(&conn_id) {
                            room.leave_seat(seat);
                        }
                    }
                }
            }
            _ = tick_timer.tick() => {
                if clients.is_empty() {
                    continue;
                }
                room.step_tick(&world, &units, DT);
                aoi.rebuild(&room.occupied, &room.x, &room.z);
                encoder.encode_all_observers(&room);
                let has_events = !room.events.is_empty();
                for &(seat, ref tx) in clients.values() {
                    let ox = room.x[seat];
                    let oz = room.z[seat];
                    let keepalive = (room.tick as usize + seat).is_multiple_of(6);
                    let mut should_emit = has_events || keepalive;
                    if !should_emit {
                        for other in 0..MAX_SEATS {
                            if other == seat || room.occupied[other] == 0 {
                                continue;
                            }
                            if aoi.should_send(room.tick, seat, ox, oz, room.x[other], room.z[other]) {
                                should_emit = true;
                                break;
                            }
                        }
                    }
                    if !should_emit {
                        continue;
                    }
                    let off = encoder.out_offsets[seat] as usize;
                    let len = encoder.out_lens[seat] as usize;
                    if len == 0 || off + len > encoder.out_buf.len() {
                        continue;
                    }
                    let _ = tx.try_send(encoder.out_buf[off..off + len].to_vec());
                }
            }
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
        Arc::new(UnitTable::fallback_single())
    };

    let (room_tx, room_rx) = mpsc::channel::<RoomCmd>(1024);
    let (shutdown_tx, shutdown_rx) = watch::channel(false);
    let actor_handle = tokio::spawn(run_room_actor(world.clone(), units.clone(), room_rx, shutdown_rx));

    // HTTP/3 WebTransport QUIC server
    let wt_identity = Identity::self_signed(["localhost", "127.0.0.1"])?;
    let cert_hash = wt_identity.certificate_chain().as_slice()[0].hash();
    let cert_hex = to_hex(cert_hash.as_ref());
    let wt_config = ServerConfig::builder()
        .with_bind_default(quic_port)
        .with_identity(wt_identity)
        .build();
    let wt_server = Endpoint::server(wt_config)?;

    // Binary SGF4 WebSocket fallback listener
    let ws_addr: SocketAddr = ([127, 0, 0, 1], ws_port).into();
    let ws_listener = TcpListener::bind(ws_addr).await?;

    println!(
        "{{\"event\":\"ready\",\"quicPort\":{},\"wsPort\":{},\"slabs\":{},\"units\":{},\"certSha256\":\"{}\"}}",
        quic_port,
        ws_port,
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
                    let Ok(conn) = req.accept().await else { return };
                    let (mut role, mut unit_id) = (0u8, 0u16);
                    if require_ticket {
                        let Ok((_send, mut recv)) = conn.accept_bi().await else { return };
                        let mut tok = [0u8; 48];
                        if recv.read_exact(&mut tok).await.is_err() { return }
                        let Some(verified) = verify_ticket(&sec, &tok, now_unix_sec()) else { return };
                        role = verified.role;
                        unit_id = verified.unit_id;
                    }
                    let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(4);
                    let _ = tx.send(RoomCmd::Join { conn_id, role, unit_id, tx: out_tx }).await;
                    loop {
                        tokio::select! {
                            dgram = conn.receive_datagram() => {
                                match dgram {
                                    Ok(d) => {
                                        if let Some(inp) = parse_binary_cmd(&d.payload()) {
                                            let _ = tx.try_send(RoomCmd::Input { conn_id, input: inp });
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
                    let Ok(ws) = accept_async(stream).await else { return };
                    let (mut write, mut read) = ws.split();
                    let (mut role, mut unit_id) = (0u8, 0u16);
                    if require_ticket {
                        let Some(Ok(Message::Binary(tok))) = read.next().await else { return };
                        let Some(verified) = verify_ticket(&sec, &tok, now_unix_sec()) else { return };
                        role = verified.role;
                        unit_id = verified.unit_id;
                    }
                    let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(8);
                    let _ = tx.send(RoomCmd::Join { conn_id, role, unit_id, tx: out_tx }).await;
                    loop {
                        tokio::select! {
                            msg = read.next() => {
                                match msg {
                                    Some(Ok(Message::Binary(b))) => {
                                        if let Some(inp) = parse_binary_cmd(&b) {
                                            let _ = tx.try_send(RoomCmd::Input { conn_id, input: inp });
                                        }
                                    }
                                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                                    _ => {}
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

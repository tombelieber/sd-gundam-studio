use bench_sim_poc::sgf4::Sgf4Encoder;
use bench_sim_poc::sim::RoomState;
use bench_sim_poc::world::WorldAsset;
use std::env;
use std::fs;
use std::time::Instant;

fn pct(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() as f64 - 1.0) * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

#[cfg(target_os = "macos")]
fn get_peak_rss_mb() -> f64 {
    #[repr(C)]
    #[derive(Default)]
    struct TimeVal {
        tv_sec: i64,
        tv_usec: i64,
    }
    #[repr(C)]
    #[derive(Default)]
    struct Rusage {
        ru_utime: TimeVal,
        ru_stime: TimeVal,
        ru_maxrss: i64,
        _rest: [i64; 13],
    }
    extern "C" {
        fn getrusage(who: i32, usage: *mut Rusage) -> i32;
    }
    let mut ru = Rusage::default();
    let rc = unsafe { getrusage(0, &mut ru) };
    if rc == 0 {
        // On macOS ru_maxrss is in bytes.
        ru.ru_maxrss as f64 / (1024.0 * 1024.0)
    } else {
        0.0
    }
}

#[cfg(not(target_os = "macos"))]
fn get_peak_rss_mb() -> f64 {
    0.0
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut wpk_path = String::new();
    let mut hashes_out = String::new();
    let mut ticks: u32 = 36_000;
    let mut pilots: usize = 50;
    let mut seed: u32 = 0x5D60_2027;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--worldpack" if i + 1 < args.len() => {
                wpk_path = args[i + 1].clone();
                i += 2;
            }
            "--hashes-out" if i + 1 < args.len() => {
                hashes_out = args[i + 1].clone();
                i += 2;
            }
            "--ticks" if i + 1 < args.len() => {
                ticks = args[i + 1].parse().unwrap_or(36_000);
                i += 2;
            }
            "--pilots" if i + 1 < args.len() => {
                pilots = args[i + 1].parse().unwrap_or(50);
                i += 2;
            }
            "--seed" if i + 1 < args.len() => {
                seed = args[i + 1].parse().unwrap_or(0x5D60_2027);
                i += 2;
            }
            _ => i += 1,
        }
    }

    if wpk_path.is_empty() {
        eprintln!("Usage: bench_native --worldpack <path> [--hashes-out <path>] [--ticks 36000] [--pilots 50]");
        std::process::exit(2);
    }

    let bytes = fs::read(&wpk_path).expect("failed to read worldpack");
    let world = WorldAsset::from_wpk_bytes(&bytes).expect("invalid WPK1 worldpack");
    let mut room = RoomState::new(&world, seed, pilots);
    let mut encoder = Sgf4Encoder::new();

    let mut times_ms = Vec::with_capacity(ticks as usize);
    let mut sim_times_ms = Vec::with_capacity(ticks as usize);
    let mut enc_times_ms = Vec::with_capacity(ticks as usize);
    let mut hashes = Vec::with_capacity(ticks as usize);
    let mut total_sgf4_bytes: u64 = 0;
    let mut peak_proj: usize = 0;
    let mut peak_pods: usize = 0;
    let mut rolling_hash = 0xcbf2_9ce4_8422_2325u64;

    for t in 0..ticks {
        let t0 = Instant::now();
        room.step_tick(&world, t);
        let t1 = Instant::now();
        let (frame_bytes, checksum) = encoder.encode_all_observers(&room);
        let t2 = Instant::now();
        let h = room.state_hash64(frame_bytes, checksum);

        sim_times_ms.push((t1 - t0).as_secs_f64() * 1000.0);
        enc_times_ms.push((t2 - t1).as_secs_f64() * 1000.0);
        times_ms.push((t2 - t0).as_secs_f64() * 1000.0);
        total_sgf4_bytes += frame_bytes as u64;
        rolling_hash ^= h;
        rolling_hash = rolling_hash.wrapping_mul(0x0000_0100_0000_01b3);
        hashes.push(h);

        if t % 300 == 0 {
            let ap = room.proj_active.iter().filter(|&&v| v != 0).count();
            let ad = room.pod_active.iter().filter(|&&v| v != 0).count();
            if ap > peak_proj { peak_proj = ap; }
            if ad > peak_pods { peak_pods = ad; }
        }
    }

    if !hashes_out.is_empty() {
        let mut raw = Vec::with_capacity(hashes.len() * 8);
        for &h in &hashes {
            raw.extend_from_slice(&h.to_le_bytes());
        }
        fs::write(&hashes_out, raw).expect("failed to write hashes-out");
    }

    let mean_ms = times_ms.iter().sum::<f64>() / times_ms.len().max(1) as f64;
    let sim_mean_ms = sim_times_ms.iter().sum::<f64>() / sim_times_ms.len().max(1) as f64;
    let enc_mean_ms = enc_times_ms.iter().sum::<f64>() / enc_times_ms.len().max(1) as f64;
    times_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    sim_times_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());
    enc_times_ms.sort_by(|a, b| a.partial_cmp(b).unwrap());

    let final_hash = *hashes.last().unwrap_or(&0);
    println!(
        "{{\"target\":\"aarch64-apple-darwin\",\"ticks\":{},\"pilots\":{},\"slabs\":{},\"grids\":{},\"meanMs\":{:.6},\"p50Ms\":{:.6},\"p95Ms\":{:.6},\"p99Ms\":{:.6},\"p999Ms\":{:.6},\"maxMs\":{:.6},\"simMeanMs\":{:.6},\"simP95Ms\":{:.6},\"encMeanMs\":{:.6},\"encP95Ms\":{:.6},\"worldAssetBytes\":{},\"roomStateBytes\":{},\"encoderBytes\":{},\"worldPackRawBytes\":{},\"peakRssMb\":{:.3},\"damageEntries\":{},\"peakProj\":{},\"peakPods\":{},\"totalSgf4Bytes\":{},\"finalHashHex\":\"{:016x}\",\"rollingHashHex\":\"{:016x}\"}}",
        ticks,
        pilots,
        world.slab_count,
        world.grids.len(),
        mean_ms,
        pct(&times_ms, 0.50),
        pct(&times_ms, 0.95),
        pct(&times_ms, 0.99),
        pct(&times_ms, 0.999),
        *times_ms.last().unwrap_or(&0.0),
        sim_mean_ms,
        pct(&sim_times_ms, 0.95),
        enc_mean_ms,
        pct(&enc_times_ms, 0.95),
        world.approx_heap_bytes(),
        room.approx_bytes(),
        encoder.approx_bytes(),
        bytes.len(),
        get_peak_rss_mb(),
        room.world.dmg_len,
        peak_proj,
        peak_pods,
        total_sgf4_bytes,
        final_hash,
        rolling_hash
    );
}

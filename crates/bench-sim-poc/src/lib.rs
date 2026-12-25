#![cfg_attr(target_arch = "wasm32", no_std)]

extern crate alloc;

pub mod math;
pub mod sgf4;
pub mod sim;
pub mod world;

use alloc::boxed::Box;
use core::cell::UnsafeCell;
use sgf4::Sgf4Encoder;
use sim::RoomState;
use world::WorldAsset;

#[cfg(target_arch = "wasm32")]
mod wasm_alloc {
    use core::alloc::{GlobalAlloc, Layout};
    use core::arch::wasm32;
    use core::panic::PanicInfo;
    use core::sync::atomic::{AtomicUsize, Ordering};

    extern "C" {
        static __heap_base: u8;
    }

    static HEAP_CURSOR: AtomicUsize = AtomicUsize::new(0);
    static HEAP_PEAK: AtomicUsize = AtomicUsize::new(0);

    pub struct BumpAlloc;

    #[inline(always)]
    fn align_up(addr: usize, align: usize) -> usize {
        (addr + align - 1) & !(align - 1)
    }

    unsafe impl GlobalAlloc for BumpAlloc {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            let align = layout.align().max(16);
            let size = layout.size().max(1);
            let mut cur = HEAP_CURSOR.load(Ordering::Relaxed);
            if cur == 0 {
                cur = align_up(&__heap_base as *const u8 as usize, 16);
            }
            let start = align_up(cur, align);
            let end = match start.checked_add(size) {
                Some(v) => v,
                None => return core::ptr::null_mut(),
            };
            let mem_bytes = wasm32::memory_size(0) * 65536;
            if end > mem_bytes {
                let need = end - mem_bytes;
                let pages = (need + 65535) / 65536;
                if wasm32::memory_grow(0, pages) == usize::MAX {
                    return core::ptr::null_mut();
                }
            }
            HEAP_CURSOR.store(end, Ordering::Relaxed);
            let base = align_up(&__heap_base as *const u8 as usize, 16);
            let used = end.saturating_sub(base);
            let prev_peak = HEAP_PEAK.load(Ordering::Relaxed);
            if used > prev_peak {
                HEAP_PEAK.store(used, Ordering::Relaxed);
            }
            start as *mut u8
        }

        unsafe fn dealloc(&self, _ptr: *mut u8, _layout: Layout) {
            // Steady-state ticks perform zero allocations; bump allocator suffices for PoC.
        }
    }

    #[global_allocator]
    static GLOBAL: BumpAlloc = BumpAlloc;

    #[panic_handler]
    fn panic(_info: &PanicInfo) -> ! {
        wasm32::unreachable()
    }

    pub fn allocated_bytes() -> usize {
        let cur = HEAP_CURSOR.load(Ordering::Relaxed);
        if cur == 0 {
            return 0;
        }
        let base = align_up(unsafe { &__heap_base as *const u8 as usize }, 16);
        cur.saturating_sub(base)
    }

    pub fn peak_bytes() -> usize {
        HEAP_PEAK.load(Ordering::Relaxed)
    }
}

pub struct BenchEngine {
    pub world: WorldAsset,
    pub room: RoomState,
    pub encoder: Sgf4Encoder,
}

struct SyncCell<T>(UnsafeCell<Option<T>>);
unsafe impl<T> Sync for SyncCell<T> {}

static ENGINE_WORLD: SyncCell<WorldAsset> = SyncCell(UnsafeCell::new(None));
static ENGINE: SyncCell<Box<BenchEngine>> = SyncCell(UnsafeCell::new(None));

#[no_mangle]
pub extern "C" fn poc_alloc(len: usize) -> *mut u8 {
    let mut buf = alloc::vec![0u8; len.max(16)];
    let ptr = buf.as_mut_ptr();
    core::mem::forget(buf);
    ptr
}

#[no_mangle]
pub extern "C" fn poc_init_world(wpk_ptr: *const u8, wpk_len: usize) -> u32 {
    if wpk_ptr.is_null() || wpk_len == 0 {
        return 0;
    }
    let slice = unsafe { core::slice::from_raw_parts(wpk_ptr, wpk_len) };
    match WorldAsset::from_wpk_bytes(slice) {
        Some(w) => {
            let count = w.slab_count as u32;
            unsafe { *ENGINE_WORLD.0.get() = Some(w) };
            count
        }
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_init_room(seed: u32, active_pilots: u32) -> u32 {
    let world = match unsafe { (*ENGINE_WORLD.0.get()).take() } {
        Some(w) => w,
        None => return 0,
    };
    let room = RoomState::new(&world, seed, active_pilots as usize);
    let encoder = Sgf4Encoder::new();
    let active = room.active_pilots as u32;
    unsafe {
        *ENGINE.0.get() = Some(Box::new(BenchEngine {
            world,
            room,
            encoder,
        }));
    }
    active
}

#[no_mangle]
pub extern "C" fn poc_step_and_encode(tick: u32) -> u64 {
    let eng = match unsafe { (*ENGINE.0.get()).as_mut() } {
        Some(e) => e,
        None => return 0,
    };
    eng.room.step_tick(&eng.world, tick);
    let (total_bytes, checksum) = eng.encoder.encode_all_observers(&eng.room);
    eng.room.state_hash64(total_bytes, checksum)
}

#[no_mangle]
pub extern "C" fn poc_step_only(tick: u32) {
    if let Some(eng) = unsafe { (*ENGINE.0.get()).as_mut() } {
        eng.room.step_tick(&eng.world, tick);
    }
}

#[no_mangle]
pub extern "C" fn poc_encode_only() -> u64 {
    let eng = match unsafe { (*ENGINE.0.get()).as_mut() } {
        Some(e) => e,
        None => return 0,
    };
    let (total_bytes, checksum) = eng.encoder.encode_all_observers(&eng.room);
    eng.room.state_hash64(total_bytes, checksum)
}

#[no_mangle]
pub extern "C" fn poc_player_slab_ptr() -> *const f32 {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.player_slab.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub extern "C" fn poc_sgf4_buf_ptr() -> *const u8 {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_buf.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub extern "C" fn poc_sgf4_offsets_ptr() -> *const u32 {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_offsets.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub extern "C" fn poc_sgf4_lens_ptr() -> *const u32 {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.out_lens.as_ptr(),
        None => core::ptr::null(),
    }
}

#[no_mangle]
pub extern "C" fn poc_sgf4_total_bytes() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.total_bytes_last_tick,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_room_state_bytes() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.approx_bytes(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_encoder_bytes() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.encoder.approx_bytes(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_world_asset_bytes() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.world.approx_heap_bytes(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_damage_ledger_len() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.world.dmg_len,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_active_projectiles() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.proj_active.iter().filter(|&&v| v != 0).count(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_active_pods() -> usize {
    match unsafe { (*ENGINE.0.get()).as_ref() } {
        Some(e) => e.room.pod_active.iter().filter(|&&v| v != 0).count(),
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn poc_heap_allocated_bytes() -> usize {
    #[cfg(target_arch = "wasm32")]
    { wasm_alloc::allocated_bytes() }
    #[cfg(not(target_arch = "wasm32"))]
    { 0 }
}

#[no_mangle]
pub extern "C" fn poc_heap_peak_bytes() -> usize {
    #[cfg(target_arch = "wasm32")]
    { wasm_alloc::peak_bytes() }
    #[cfg(not(target_arch = "wasm32"))]
    { 0 }
}

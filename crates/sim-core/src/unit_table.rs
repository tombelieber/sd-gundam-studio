// Data-driven UNT1 binary UnitTable loader (zero hardcoded unit IDs).
// Compiled offline from units/*/unit.spec.json by scripts/bake-unit-table.mjs.

use alloc::vec::Vec;

pub const UNT_MAGIC: u32 = 0x3154_4e55; // 'UNT1' LE
pub const UNT_VERSION: u16 = 1;
pub const UNT_HEADER_BYTES: usize = 16;
pub const UNIT_STRIDE: usize = 544;
pub const BANK_STRIDE: usize = 72;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum WeaponBehavior {
    BeamBolt = 0,
    HitscanSniper = 1,
    MeleeCombo = 2,
    Boomerang = 3,
    Tethered = 4,
    RemotePod = 5,
    CurvedMissile = 6,
    CloseBurst = 7,
    BitOnForm = 8,
}

impl WeaponBehavior {
    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::HitscanSniper,
            2 => Self::MeleeCombo,
            3 => Self::Boomerang,
            4 => Self::Tethered,
            5 => Self::RemotePod,
            6 => Self::CurvedMissile,
            7 => Self::CloseBurst,
            8 => Self::BitOnForm,
            _ => Self::BeamBolt,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum DefenseType {
    Beam = 0,
    Hybrid = 1,
    Physical = 2,
    None = 3,
    RemoteBarrier = 4,
    ParryEvade = 5,
}

impl DefenseType {
    pub fn from_u8(v: u8) -> Self {
        match v {
            1 => Self::Hybrid,
            2 => Self::Physical,
            3 => Self::None,
            4 => Self::RemoteBarrier,
            5 => Self::ParryEvade,
            _ => Self::Beam,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct BankDef {
    pub behavior: u8,
    pub arsenal_idx: u8,
    pub pod_count: u8,
    pub scope: u8,
    pub cost: f32,
    pub range: f32,
    pub windup: f32,
    pub recovery: f32,
    pub power: f32,
    pub max_ammo: f32,
    pub reload_sec: f32,
    pub reload_delay: f32,
    pub down_value: f32,
    pub stagger_sec: f32,
    pub shield_break_mult: f32,
    pub knockback: f32,
    pub splash_radius: f32,
    pub destruct_power: f32,
    pub alt_cost: f32,
    pub alt_power: f32,
    pub alt_down_value: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct UnitDef {
    pub unit_id: u16,
    pub def_type: u8,
    pub has_counter: u8,
    pub hit_radius: f32,
    pub height: f32,
    pub dash_accel: f32,
    pub wol_top_speed: f32,
    pub melee_lunge: f32,
    pub shield_break_mult: f32,
    pub flinch_deg: f32,
    pub flinch_sec: f32,
    pub guard_recoil: f32,
    pub damage_tier_hp: [f32; 3],
    pub damage_tier_scorch: [f32; 3],
    pub default_ult_cat: u8,
    pub breakable_parts_count: u8,
    pub form_count: u8,
    pub default_pod_count: u8,
    pub ult_charge_cost: f32,
    pub ult_fast_dur: f32,
    pub ult_full_dur: f32,
    pub ult_power: f32,
    pub ult_range: f32,
    pub f0_ult_power: f32,
    pub f1_ult_power: f32,
    pub f0_ult_cat: u8,
    pub f1_ult_cat: u8,
    pub ult_range_u16: u16,
    pub banks: [BankDef; 6],
}

impl Default for UnitDef {
    fn default() -> Self {
        Self {
            unit_id: 0,
            def_type: 0,
            has_counter: 1,
            hit_radius: 0.92,
            height: 1.0,
            dash_accel: 1.0,
            wol_top_speed: 1.0,
            melee_lunge: 1.0,
            shield_break_mult: 1.0,
            flinch_deg: 6.5,
            flinch_sec: 0.11,
            guard_recoil: 0.18,
            damage_tier_hp: [1.01, 0.70, 0.35],
            damage_tier_scorch: [0.0, 0.45, 0.85],
            default_ult_cat: 1,
            breakable_parts_count: 1,
            form_count: 2,
            default_pod_count: 8,
            ult_charge_cost: 1800.0,
            ult_fast_dur: 3.5,
            ult_full_dur: 10.0,
            ult_power: 120.0,
            ult_range: 90.0,
            f0_ult_power: 120.0,
            f1_ult_power: 120.0,
            f0_ult_cat: 1,
            f1_ult_cat: 1,
            ult_range_u16: 90,
            banks: [BankDef::default(); 6],
        }
    }
}

#[inline(always)]
fn ru16(bytes: &[u8], off: usize) -> Option<u16> {
    let b = bytes.get(off..off.checked_add(2)?)?;
    Some(u16::from_le_bytes([b[0], b[1]]))
}

#[inline(always)]
fn ru32(bytes: &[u8], off: usize) -> Option<u32> {
    let b = bytes.get(off..off.checked_add(4)?)?;
    Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

#[inline(always)]
fn rf32(bytes: &[u8], off: usize) -> Option<f32> {
    ru32(bytes, off).map(f32::from_bits)
}

pub struct UnitTable {
    pub units: Vec<UnitDef>,
}

impl UnitTable {
    pub fn fallback_single() -> Self {
        Self {
            units: alloc::vec![UnitDef::default()],
        }
    }

    pub fn from_unt_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() < UNT_HEADER_BYTES {
            return None;
        }
        if ru32(bytes, 0)? != UNT_MAGIC || ru16(bytes, 4)? != UNT_VERSION {
            return None;
        }
        let count = ru16(bytes, 6)? as usize;
        let stride = ru16(bytes, 8)? as usize;
        let bstride = ru16(bytes, 10)? as usize;
        if count == 0 || stride != UNIT_STRIDE || bstride != BANK_STRIDE {
            return None;
        }
        if UNT_HEADER_BYTES.checked_add(count.checked_mul(UNIT_STRIDE)?)? > bytes.len() {
            return None;
        }
        let mut units = Vec::with_capacity(count);
        for i in 0..count {
            let b = UNT_HEADER_BYTES + i * UNIT_STRIDE;
            let mut banks = [BankDef::default(); 6];
            for (bi, bank) in banks.iter_mut().enumerate() {
                let bo = b + 100 + bi * BANK_STRIDE;
                *bank = BankDef {
                    behavior: *bytes.get(bo)?,
                    arsenal_idx: *bytes.get(bo + 1)?,
                    pod_count: *bytes.get(bo + 2)?,
                    scope: *bytes.get(bo + 3)?,
                    cost: rf32(bytes, bo + 4)?,
                    range: rf32(bytes, bo + 8)?,
                    windup: rf32(bytes, bo + 12)?,
                    recovery: rf32(bytes, bo + 16)?,
                    power: rf32(bytes, bo + 20)?,
                    max_ammo: rf32(bytes, bo + 24)?,
                    reload_sec: rf32(bytes, bo + 28)?,
                    reload_delay: rf32(bytes, bo + 32)?,
                    down_value: rf32(bytes, bo + 36)?,
                    stagger_sec: rf32(bytes, bo + 40)?,
                    shield_break_mult: rf32(bytes, bo + 44)?,
                    knockback: rf32(bytes, bo + 48)?,
                    splash_radius: rf32(bytes, bo + 52)?,
                    destruct_power: rf32(bytes, bo + 56)?,
                    alt_cost: rf32(bytes, bo + 60)?,
                    alt_power: rf32(bytes, bo + 64)?,
                    alt_down_value: rf32(bytes, bo + 68)?,
                };
            }
            units.push(UnitDef {
                unit_id: ru16(bytes, b)?,
                def_type: *bytes.get(b + 2)?,
                has_counter: *bytes.get(b + 3)?,
                hit_radius: rf32(bytes, b + 4)?,
                height: rf32(bytes, b + 8)?,
                dash_accel: rf32(bytes, b + 12)?,
                wol_top_speed: rf32(bytes, b + 16)?,
                melee_lunge: rf32(bytes, b + 20)?,
                shield_break_mult: rf32(bytes, b + 24)?,
                flinch_deg: rf32(bytes, b + 28)?,
                flinch_sec: rf32(bytes, b + 32)?,
                guard_recoil: rf32(bytes, b + 36)?,
                damage_tier_hp: [
                    rf32(bytes, b + 40)?,
                    rf32(bytes, b + 44)?,
                    rf32(bytes, b + 48)?,
                ],
                damage_tier_scorch: [
                    rf32(bytes, b + 52)?,
                    rf32(bytes, b + 56)?,
                    rf32(bytes, b + 60)?,
                ],
                default_ult_cat: *bytes.get(b + 64)?,
                breakable_parts_count: *bytes.get(b + 65)?,
                form_count: *bytes.get(b + 66)?,
                default_pod_count: *bytes.get(b + 67)?,
                ult_charge_cost: rf32(bytes, b + 68)?,
                ult_fast_dur: rf32(bytes, b + 72)?,
                ult_full_dur: rf32(bytes, b + 76)?,
                ult_power: rf32(bytes, b + 80)?,
                ult_range: rf32(bytes, b + 84)?,
                f0_ult_power: rf32(bytes, b + 88)?,
                f1_ult_power: rf32(bytes, b + 92)?,
                f0_ult_cat: *bytes.get(b + 96)?,
                f1_ult_cat: *bytes.get(b + 97)?,
                ult_range_u16: ru16(bytes, b + 98)?,
                banks,
            });
        }
        Some(Self { units })
    }

    #[inline(always)]
    pub fn get(&self, unit_id: u16) -> &UnitDef {
        for u in &self.units {
            if u.unit_id == unit_id {
                return u;
            }
        }
        &self.units[0]
    }
}

impl UnitDef {
    /// Map a canonical JS arsenal ID (`1..=10`) or direct slot (`1..=3`) to the `1..=3`
    /// bank slot index on this unit, preferring the pilot's active form (`0` or `1`).
    #[inline]
    pub fn resolve_slot_for_arsenal(&self, current_form: u8, raw_weapon: u8) -> u8 {
        if raw_weapon == 0 {
            return 1;
        }
        let f_base = ((current_form & 1) as usize) * 3;
        for s in 0..3 {
            if self.banks[f_base + s].arsenal_idx == raw_weapon && self.banks[f_base + s].arsenal_idx != 0 {
                return (s + 1) as u8;
            }
        }
        for (bi, bank) in self.banks.iter().enumerate() {
            if bank.arsenal_idx == raw_weapon && bank.arsenal_idx != 0 {
                return ((bi % 3) + 1) as u8;
            }
        }
        match raw_weapon {
            1..=3 => raw_weapon,
            8..=10 => 1,
            5 | 7 => 2,
            6 => 3,
            _ => 1,
        }
    }
}

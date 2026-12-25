#!/usr/bin/env node
// Compiles all units/*/unit.spec.json (Cartridge v4 schema) into one compact
// binary UNT1 table consumed by Rust crates/sim-core (zero hardcoded unit IDs).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')
const unitsDir = path.join(repoRoot, 'units')
const defaultOut = path.join(repoRoot, 'arena', 'wasm', 'unit_table.bin')
const outArg = process.argv.indexOf('--out')
const outPath = outArg >= 0 && process.argv[outArg + 1]
  ? path.resolve(process.argv[outArg + 1])
  : defaultOut

const BEHAVIOR_CODE = {
  'beam-bolt': 0,
  'hitscan-sniper': 1,
  'melee-combo': 2,
  boomerang: 3,
  tethered: 4,
  'remote-pod': 5,
  'curved-missile': 6,
  'close-burst': 7,
  'bit-on-form': 8,
}

const DEFENSE_CODE = {
  beam: 0,
  hybrid: 1,
  physical: 2,
  none: 3,
  'remote-barrier': 4,
  'parry-evade': 5,
}

const EX_CODE = {
  'single-combo': 0,
  'group-barrage': 1,
  'map-cannon': 2,
  'aoe-nova': 3,
}

const slugs = fs.readdirSync(unitsDir).sort()
const specs = []
for (const slug of slugs) {
  const specPath = path.join(unitsDir, slug, 'unit.spec.json')
  if (!fs.existsSync(specPath)) continue
  specs.push(JSON.parse(fs.readFileSync(specPath, 'utf8')))
}
specs.sort((a, b) => a.unitId - b.unitId)
if (!specs.length) throw new Error('No units/*/unit.spec.json found')

// UNT1 binary format:
// Header (16B): magic 'UNT1' (0x31544e55), version=1, unitCount:u16, stride:u16, reserved:u32, reserved:u32
// Per UnitDef (fixed 544 bytes):
//   0..4:   unit_id:u16, def_type:u8, has_counter:u8
//   4..28:  hit_radius, height, dash_accel, wol_top_speed, melee_lunge, shield_break_mult (6 * f32)
//   28..40: flinch_deg, flinch_sec, guard_recoil (3 * f32)
//   40..64: damage_tier_hp[3], damage_tier_scorch[3] (6 * f32)
//   64..68: default_ult_cat:u8, breakable_parts_count:u8, form_count:u8, default_pod_count:u8
//   68..96: ult_charge_cost, ult_fast_dur, ult_full_dur, ult_power, ult_range, f0_ult_power, f1_ult_power (7 * f32)
//   96..100: f0_ult_cat:u8, f1_ult_cat:u8, f0_ult_range_u16:u16 (actually pack f0/f1 banks next)
//   100..532: 6 weapon slots (2 forms * 3 slots) * 72 bytes each:
//     0: behavior:u8, arsenal_idx:u8, pod_count:u8, scope:u8
//     4: cost, range, windup, recovery, power, max_ammo, reload_sec, reload_delay (8 * f32 = 32B)
//     36: down_value, stagger_sec, shield_break_mult, knockback, splash_radius, destruct_power (6 * f32 = 24B)
//     60: alt_cost, alt_power, alt_down_value (3 * f32 = 12B)
//   532..544: reserved (3 * u32)
const UNIT_STRIDE = 544
const BANK_STRIDE = 72
const headerBytes = 16
const totalBytes = headerBytes + specs.length * UNIT_STRIDE
const buf = new ArrayBuffer(totalBytes)
const dv = new DataView(buf)

dv.setUint32(0, 0x31544e55, true) // 'UNT1'
dv.setUint16(4, 1, true)
dv.setUint16(6, specs.length, true)
dv.setUint16(8, UNIT_STRIDE, true)
dv.setUint16(10, BANK_STRIDE, true)
dv.setUint32(12, 0, true)

for (let i = 0; i < specs.length; i++) {
  const s = specs[i]
  const base = headerBytes + i * UNIT_STRIDE
  const def = s.defense || {}
  const ch = s.chassis || {}
  const mod = ch.mobilityMod || {}
  const rx = s.reactions || {}
  const tiers = s.damageModel?.tiers || []
  const t0 = tiers[0] || { hpBelow: 1.01, scorch: 0.0 }
  const t1 = tiers[1] || { hpBelow: 0.70, scorch: 0.45 }
  const t2 = tiers[2] || { hpBelow: 0.35, scorch: 0.85 }
  const ults = s.ults || {}
  const defUlt = ults[s.defaultUltId] || Object.values(ults)[0] || {}
  const f0 = s.forms?.[0] || { banks: [] }
  const f1 = s.forms?.[1] || f0
  const u0 = ults[f0.ultId] || defUlt
  const u1 = ults[f1.ultId] || defUlt

  dv.setUint16(base + 0, s.unitId, true)
  dv.setUint8(base + 2, DEFENSE_CODE[def.type] ?? 0)
  dv.setUint8(base + 3, def.hasCounter ? 1 : 0)

  dv.setFloat32(base + 4, ch.hitRadius ?? 0.92, true)
  dv.setFloat32(base + 8, ch.height ?? 1.0, true)
  dv.setFloat32(base + 12, mod.dashAccel ?? 1.0, true)
  dv.setFloat32(base + 16, mod.wolTopSpeed ?? 1.0, true)
  dv.setFloat32(base + 20, mod.meleeLunge ?? 1.0, true)
  dv.setFloat32(base + 24, def.shieldBreakMult ?? 1.0, true)

  dv.setFloat32(base + 28, rx.flinchDeg ?? 6.5, true)
  dv.setFloat32(base + 32, rx.flinchSec ?? 0.11, true)
  dv.setFloat32(base + 36, rx.guardRecoil ?? 0.18, true)

  dv.setFloat32(base + 40, t0.hpBelow ?? 1.01, true)
  dv.setFloat32(base + 44, t1.hpBelow ?? 0.70, true)
  dv.setFloat32(base + 48, t2.hpBelow ?? 0.35, true)
  dv.setFloat32(base + 52, t0.scorch ?? 0.0, true)
  dv.setFloat32(base + 56, t1.scorch ?? 0.45, true)
  dv.setFloat32(base + 60, t2.scorch ?? 0.85, true)

  dv.setUint8(base + 64, EX_CODE[defUlt.category] ?? 1)
  dv.setUint8(base + 65, s.damageModel?.breakableParts?.length ?? 0)
  dv.setUint8(base + 66, Math.min(2, s.forms?.length ?? 1))
  dv.setUint8(base + 67, s.rigCaps?.pods ?? 0)

  dv.setFloat32(base + 68, defUlt.chargeCost ?? 1800, true)
  dv.setFloat32(base + 72, defUlt.fastDuration ?? 3.5, true)
  dv.setFloat32(base + 76, defUlt.fullDuration ?? 10.0, true)
  dv.setFloat32(base + 80, defUlt.power ?? 120, true)
  dv.setFloat32(base + 84, defUlt.range ?? 90, true)
  dv.setFloat32(base + 88, u0.power ?? defUlt.power ?? 120, true)
  dv.setFloat32(base + 92, u1.power ?? defUlt.power ?? 120, true)

  dv.setUint8(base + 96, EX_CODE[u0.category] ?? 1)
  dv.setUint8(base + 97, EX_CODE[u1.category] ?? 1)
  dv.setUint16(base + 98, Math.round(u1.range ?? defUlt.range ?? 90), true)

  const forms = [f0, f1]
  for (let fi = 0; fi < 2; fi++) {
    const banks = forms[fi].banks || []
    for (let si = 0; si < 3; si++) {
      const b = banks[si] || {}
      const bo = base + 100 + (fi * 3 + si) * BANK_STRIDE
      dv.setUint8(bo + 0, BEHAVIOR_CODE[b.behavior] ?? 0)
      dv.setUint8(bo + 1, b.arsenalIndex ?? 2)
      dv.setUint8(bo + 2, b.podCount ?? 0)
      dv.setUint8(bo + 3, b.scope ? 1 : 0)

      dv.setFloat32(bo + 4, b.cost ?? 1, true)
      dv.setFloat32(bo + 8, b.range ?? 76, true)
      dv.setFloat32(bo + 12, b.windup ?? 0, true)
      dv.setFloat32(bo + 16, b.recovery ?? 0.3, true)
      dv.setFloat32(bo + 20, b.power ?? 34, true)
      dv.setFloat32(bo + 24, b.maxAmmo ?? 12, true)
      dv.setFloat32(bo + 28, b.reloadSec ?? 0.8, true)
      dv.setFloat32(bo + 32, b.reloadDelay ?? 0.45, true)

      dv.setFloat32(bo + 36, b.downValue ?? 18, true)
      dv.setFloat32(bo + 40, b.staggerSec ?? 0, true)
      dv.setFloat32(bo + 44, b.shieldBreakMult ?? 1.0, true)
      dv.setFloat32(bo + 48, b.knockback ?? 2.0, true)
      dv.setFloat32(bo + 52, b.splashRadius ?? 0, true)
      dv.setFloat32(bo + 56, b.destructPower ?? 1.0, true)

      const alt = b.altMode || {}
      dv.setFloat32(bo + 60, alt.cost ?? 0, true)
      dv.setFloat32(bo + 64, alt.power ?? 0, true)
      dv.setFloat32(bo + 68, alt.downValue ?? 0, true)
    }
  }
}

fs.mkdirSync(path.dirname(outPath), { recursive: true })
fs.writeFileSync(outPath, new Uint8Array(buf))
console.log(JSON.stringify({
  outPath: path.relative(repoRoot, outPath),
  unitCount: specs.length,
  slugs: specs.map(s => s.slug),
  bytes: totalBytes,
}))

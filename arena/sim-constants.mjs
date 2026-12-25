// Shared authoritative simulation constants for JS hosts, UI readouts, and tests.
// Mirrors crates/sim-core/src/lib.rs & kernel.rs and Cartridge v4 contracts.

export const WEAPON_OVERHEAT_DURATION = 1.4
export const RAIL_STAGGER_DURATION = 0.35
export const OVERDRIVE_DURATION = 5.0
export const OVERDRIVE_RATE_MULT = 1.25
export const ULT_WINDUP_DURATION = 0.40
export const ULT_WAVE_TIMES = Object.freeze([0.40, 0.58, 0.76])
export const ULT_WAVE_DAMAGE = 120
export const ULT_RANGE = 90
export const ULT_CONE_COS = Math.cos((34 * Math.PI) / 180)
export const HEAVY_SLASH_DAMAGE = 95
export const HEAVY_SLASH_COOLDOWN = 1.1
export const TWIN_SALVO_COST = 2
export const TWIN_SALVO_DAMAGE = 62
export const TWIN_SALVO_RECOVERY = 0.42
export const GLOBAL_CADENCE_CD = 0.12

// SDGO Down Value, Melee Clash & 3-Category EX Director constants
export const DOWN_VALUE_THRESHOLD = 100
export const DOWN_VALUE_DECAY_DELAY = 2.5
export const DOWN_VALUE_DECAY_RATE = 40
export const KNOCKDOWN_DURATION = 1.4
export const MELEE_CLASH_WINDOW = 0.18
export const MELEE_CLASH_REACH = 14
export const MELEE_CLASH_HITSTOP = 0.09
export const MELEE_CLASH_KNOCKBACK = 6.5
export const EX_OPENER_WHIFF_RECOVERY = 0.45
export const EX_OPENER_WHIFF_REFUND = 0.35
export const MAP_CANNON_TELEGRAPH_SEC = 0.7

export const respawnDelay = 3.5
export const cooldowns = [10, 10, 8]
export const autoHealDelay = 10
export const autoHealRate = 0.06

// Shield & defense constants
export const SHIELD_HP_BY_ROLE = Object.freeze([180, 260, 150])
export const SHIELD_REGEN_DELAY = 5.0
export const SHIELD_REGEN_RATE = 0.12
export const SHIELD_BREAK_COOLDOWN = 20.0
export const SHIELD_BREAK_REBOOT_FRAC = 0.25
export const SHIELD_BREAK_STAGGER = 0.8
export const JUST_GUARD_WINDOW = 0.22
export const PARRY_JUST_GUARD_WINDOW = 0.30
export const JUST_GUARD_BOOST_RESTORE = 25
export const GUARD_COUNTER_WINDOW = 2.0

// Projectile & DRAGOON constants
export const PROJECTILE_WEAPONS = Object.freeze(new Set([2, 5, 7, 8, 9, 10]))
export const PROJECTILE_SPEEDS = Object.freeze({
  2: 200,
  5: 250,
  7: 220,
  8: 165,
  9: 195,
  10: 195
})

export const DRAGOON_COUNT = 8
export const DRAGOON_POD_HP = 28
export const DRAGOON_PHASE_LAUNCH = 0
export const DRAGOON_PHASE_ORBIT = 1
export const DRAGOON_PHASE_RECALL = 2
export const DRAGOON_SWARM_LAUNCH_SEC = 0.50
export const DRAGOON_SWARM_DURATION = 5.5
export const DRAGOON_SWARM_RECALL_SEC = 0.55
export const DRAGOON_SWARM_ACTIVE_SEC = 6.0
export const DRAGOON_SWARM_CD_SEC = 10.0
export const DRAGOON_SWARM_RADIUS = 4.4
export const DRAGOON_SWARM_POKE_INTERVAL = 0.9
export const DRAGOON_SWARM_POKE_DAMAGE = 9
export const DRAGOON_SWARM_MAX_CYCLE_DAMAGE = 180
export const DRAGOON_FOLLOW_DURATION = 0.55
export const DRAGOON_POD_HIT_RADIUS = 0.95
export const DRAGOON_SABER_HIT_RADIUS = 5.2

export const PILOT_HIT_RADIUS = 1.55

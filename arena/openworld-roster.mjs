import { ARCHETYPES, PVP_HOTSPOTS, FLIGHT_LANDMARKS, consumePendingBotEmote, pickArchetype } from './bots-openworld.mjs'
import { isFlight, isPublicRoom, isPvp } from './network-admission.mjs'
import { publicShardAt } from './network-regions.mjs'
import { arm } from './sim-combat.mjs'
import { resetShield } from './sim-defense.mjs'
import { resetMotion } from './sim-flight.mjs'

// Open-world cold-start population & warm-room directory.
// Controlled strictly via Worker env vars (`OPEN_WORLD_BOTS=1`) so existing
// deterministic test suites keep exact baseline behavior while prod runs with
// zero idle DO cost and zero pollution of GM / PostHog real-human metrics.

const DEFAULT_PVP_FLOOR = 6
const DEFAULT_FLIGHT_FLOOR = 3
const DEFAULT_WARM_PVP_ROOMS = 2
const DEFAULT_WARM_FLIGHT_ROOMS = 1
const ROLE_ARMOR = [450, 550, 400]

// Natural HK / TW / EN / JP casual handles (original, low-key, never cliché AI callsigns)
const CASUAL_HANDLES = Object.freeze([
  '阿豪', '細佬', '阿軒', '小楓', '阿澤', '老陳', '阿朗', '阿銘', '阿俊', '阿傑',
  '小宇', '阿翔', '小凱', '阿文', '阿強', '阿斌', '阿明', '阿賢', '小安', '阿樂',
  '茶走少甜', '奶茶走冰', '旺角飛車', '觀塘打工仔', '維港夜飛', '紅磡快車', '中環返工',
  '深夜開機', '放工打機', '隨便玩下', '新手試機', '純路過', '飛下先', '唔識瞄',
  'kenji98', 'ryo_hk', 'haru_tw', 'sora77', 'kuro_01', 'ren_fly', 'mika_jp',
  'jason_hk', 'kevin_tw', 'eric082', 'alex_yy', 'ivan_k', 'chris_w', 'sammy99',
  'tony_ng', 'leo_chan', 'marco_l', 'ray_wong', 'benny_c', 'danny_k', 'felix_t',
  'yuki_04', 'taka_s', 'nina_hk', 'chloe_y', 'wilson_m', 'gary_ts'
])

const REGION_COUNTRIES = Object.freeze({
  apac: [
    ['HK', 0.50, 14, 34],
    ['TW', 0.25, 24, 48],
    ['MO', 0.05, 16, 36],
    ['JP', 0.07, 46, 72],
    ['SG', 0.06, 38, 62],
    ['US', 0.04, 118, 152],
    ['KR', 0.03, 44, 68]
  ],
  wnam: [
    ['US', 0.68, 18, 54],
    ['CA', 0.14, 28, 64],
    ['HK', 0.08, 128, 158],
    ['JP', 0.06, 98, 134],
    ['TW', 0.04, 132, 164]
  ],
  enam: [
    ['US', 0.72, 18, 58],
    ['CA', 0.16, 26, 60],
    ['GB', 0.06, 84, 116],
    ['BR', 0.06, 108, 142]
  ],
  weur: [
    ['GB', 0.34, 18, 46],
    ['DE', 0.24, 20, 48],
    ['FR', 0.18, 22, 50],
    ['NL', 0.12, 18, 42],
    ['US', 0.12, 92, 128]
  ]
})

function intEnv(raw, fallback, min, max) {
  if (raw === undefined || raw === null || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

export function openWorldBotConfig(env) {
  const enabled = String(env?.OPEN_WORLD_BOTS ?? '') === '1'
  return {
    enabled,
    pvpFloor: intEnv(env?.PVP_BOT_FLOOR, DEFAULT_PVP_FLOOR, 0, 16),
    flightFloor: intEnv(env?.FLIGHT_BOT_FLOOR, DEFAULT_FLIGHT_FLOOR, 0, 10),
    warmPvpRooms: intEnv(env?.WARM_PVP_ROOMS, DEFAULT_WARM_PVP_ROOMS, 0, 2),
    warmFlightRooms: intEnv(env?.WARM_FLIGHT_ROOMS, DEFAULT_WARM_FLIGHT_ROOMS, 0, 2)
  }
}

function hash32(str) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function seededRng(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickCountryAndPing(rng, region) {
  const table = REGION_COUNTRIES[region] || REGION_COUNTRIES.apac
  let r = rng()
  for (let i = 0; i < table.length; i++) {
    const [code, prob, minPing, maxPing] = table[i]
    r -= prob
    if (r <= 0 || i === table.length - 1) {
      const basePing = Math.round(minPing + rng() * (maxPing - minPing))
      return { country: code, basePing }
    }
  }
  return { country: 'HK', basePing: 24 }
}

export function pickOpenWorldPersona(rng, region = 'apac', usedNames = null) {
  let name = ''
  for (let attempt = 0; attempt < 16; attempt++) {
    // Mined ratio: mostly Guest XXXX + ~32% natural casual handles
    if (rng() < 0.68) {
      const num = 1040 + Math.floor(rng() * 8920)
      name = `Guest ${num}`
    } else {
      name = CASUAL_HANDLES[Math.floor(rng() * CASUAL_HANDLES.length) % CASUAL_HANDLES.length]
    }
    if (!usedNames || !usedNames.has(name)) break
  }
  const { country, basePing } = pickCountryAndPing(rng, region)
  const arch = pickArchetype(rng)
  const role = arch.id === 'rusher' ? 0 : arch.id === 'skirmisher' ? (rng() < 0.5 ? 1 : 0) : arch.id === 'sniper' ? 0 : Math.floor(rng() * 3)
  const passiveShield = rng() < 0.65 ? 3 : 0
  return {
    name,
    country,
    basePing,
    ping: basePing,
    role,
    archetype: arch.id,
    passiveShield
  }
}

// Deterministic time-varying room count for warm virtual rooms & lobby display
// Oscillates slowly every ~90 seconds so page refreshes look stable and organic.
export function warmRoomSnapshot(shard, mode, slotIndex, now = Date.now(), cfg = null) {
  const bucket = Math.floor(now / 90_000)
  const h = hash32(`${shard}:${bucket}`)
  const r1 = (h & 0xffff) / 65536
  const r2 = ((h >>> 16) & 0xffff) / 65536
  if (mode === 'pvp') {
    const floor = cfg?.pvpFloor ?? DEFAULT_PVP_FLOOR
    if (slotIndex === 0) {
      const lo = Math.max(2, floor - 2)
      const hi = Math.max(lo, floor + 1)
      const players = lo + Math.floor(r1 * (hi - lo + 1))
      const damagePct = 4 + Math.floor(r2 * 11)
      return { players, damagePct }
    }
    const lo = Math.max(2, Math.floor(floor * 0.4))
    const hi = Math.max(lo + 1, Math.floor(floor * 0.7))
    const players = lo + Math.floor(r1 * (hi - lo + 1))
    const damagePct = Math.floor(r2 * 7)
    return { players, damagePct }
  }
  const floor = cfg?.flightFloor ?? DEFAULT_FLIGHT_FLOOR
  const lo = Math.max(2, floor - 1)
  const hi = Math.max(lo, floor + 1)
  const players = lo + Math.floor(r1 * (hi - lo + 1))
  return { players, damagePct: Math.floor(r2 * 3) }
}

// Merge warm big rooms into `/battle/rooms` public response only.
// Never mutates auth-accounts / GM / Quick-Join real human routing!
export function mergeWarmLobbyRooms({
  rawRooms = [],
  yourRegion = 'apac',
  pvpLimits,
  flightLimits,
  env,
  maintenance = null,
  pauseMatchmaking = false,
  pausePvp = false,
  now = Date.now()
}) {
  const cfg = openWorldBotConfig(env)
  const base = Array.isArray(rawRooms) ? rawRooms.map(r => ({ ...r })) : []
  if (!cfg.enabled || maintenance?.enabled) return base

  const byShard = new Map()
  let pvpCount = 0
  let flightCount = 0

  for (const r of base) {
    if (!r || !isPublicRoom(r.room)) continue
    byShard.set(r.shard, r)
    if (r.room === 'pvp') {
      pvpCount++
      if (pvpLimits?.openWorld && cfg.pvpFloor > 0 && (r.players ?? 0) > 0 && r.players < cfg.pvpFloor) {
        r.players = cfg.pvpFloor
      }
    } else if (r.room === 'flight') {
      flightCount++
      if (flightLimits?.openWorld && cfg.flightFloor > 0 && (r.players ?? 0) > 0 && r.players < cfg.flightFloor) {
        r.players = cfg.flightFloor
      }
    }
  }

  if (pvpLimits?.openWorld && !pausePvp && cfg.warmPvpRooms > 0 && cfg.pvpFloor > 0) {
    for (let slot = 0; slot < Math.min(cfg.warmPvpRooms, pvpLimits.maxShards) && pvpCount < cfg.warmPvpRooms; slot++) {
      const shard = publicShardAt('pvp', yourRegion, slot, pvpLimits.maxShards, true)
      if (byShard.has(shard)) continue
      const snap = warmRoomSnapshot(shard, 'pvp', slot, now, cfg)
      const entry = {
        shard,
        room: 'pvp',
        mode: 'pvp',
        region: yourRegion,
        players: snap.players,
        softCap: pvpLimits.soft,
        hardCap: pvpLimits.hard,
        damagePct: snap.damagePct,
        updated: now
      }
      base.push(entry)
      byShard.set(shard, entry)
      pvpCount++
    }
  }

  if (flightLimits?.openWorld && !pauseMatchmaking && cfg.warmFlightRooms > 0 && cfg.flightFloor > 0) {
    for (let slot = 0; slot < Math.min(cfg.warmFlightRooms, flightLimits.maxShards) && flightCount < cfg.warmFlightRooms; slot++) {
      const shard = publicShardAt('flight', yourRegion, slot, flightLimits.maxShards, true)
      if (byShard.has(shard)) continue
      const snap = warmRoomSnapshot(shard, 'flight', slot, now, cfg)
      const entry = {
        shard,
        room: 'flight',
        mode: 'flight',
        region: yourRegion,
        players: snap.players,
        softCap: flightLimits.soft,
        hardCap: flightLimits.hard,
        damagePct: snap.damagePct,
        updated: now
      }
      base.push(entry)
      byShard.set(shard, entry)
      flightCount++
    }
  }

  return base
}

function makeEmptySeat(id) {
  return {
    id, team: 0, role: 0, bot: false, stealthBot: false, name: '',
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    hp: 0, maxHp: 450, boost: 100, ammo: 6, maxAmmo: 6,
    skill: 0, sp: 0, weapon: 5, target: -1, respawn: 0, shield: 0, invuln: 0,
    dashing: false, kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0,
    vacant: true
  }
}

export function createOpenWorldPopulation({ room, region = 'apac', openWorld = false, env } = {}) {
  const cfg = openWorldBotConfig(env)
  const pvp = isPvp(room)
  const eligible = cfg.enabled && openWorld && isPublicRoom(room) && isFlight(room)
  const baseFloor = pvp ? cfg.pvpFloor : cfg.flightFloor
  const bots = new Map() // id -> meta { id, name, country, basePing, ping, passiveShield, archetype, nextPingAt, leaveAt, emote, emoteUntil, emoteExtra }
  let rng = seededRng(hash32(`${room}:${region}:${Date.now()}`))
  let lastStepAt = 0
  let waveOffset = 0
  let nextWaveAt = 0

  function isActive() {
    return eligible && baseFloor > 0
  }

  function count() {
    return bots.size
  }

  function isStealthSeat(id) {
    return bots.has(id)
  }

  function usedNames(state) {
    const s = new Set()
    for (const p of state?.players || []) {
      if (p && !p.vacant && p.name) s.add(p.name)
    }
    return s
  }

  function pickFreeSeat(state, slots) {
    const cap = state.players.length
    // Prefer higher seat indices (10..cap-1) or spread seats so real humans naturally get low slots
    const candidates = []
    for (let i = 0; i < cap; i++) {
      if (!slots[i] && (!state.players[i] || state.players[i].vacant) && !bots.has(i)) {
        candidates.push(i)
      }
    }
    if (!candidates.length) return -1
    return candidates[Math.floor(rng() * candidates.length) % candidates.length]
  }

  function spawnOne(state, slots, now, { dispersed = false, notify = null } = {}) {
    const id = pickFreeSeat(state, slots)
    if (id < 0) return null
    const persona = pickOpenWorldPersona(rng, region, usedNames(state))
    const maxHp = ROLE_ARMOR[persona.role] ?? 450
    const spots = pvp ? PVP_HOTSPOTS : FLIGHT_LANDMARKS
    const spot = spots[Math.floor(rng() * spots.length) % spots.length]
    const ang = rng() * Math.PI * 2
    const rad = dispersed ? (12 + rng() * (spot.r + 18)) : (24 + rng() * 28)
    const x = spot.x + Math.cos(ang) * rad
    const z = spot.z + Math.sin(ang) * rad
    const arch = ARCHETYPES[persona.archetype] || ARCHETYPES.skirmisher
    const y = dispersed
      ? Math.max(14, spot.y * 0.5 + (arch.altRange[0] + rng() * (arch.altRange[1] - arch.altRange[0])) * 0.5)
      : (pvp ? 26 + rng() * 14 : 20 + rng() * 10)
    const yaw = (rng() - 0.5) * Math.PI * 2
    const initKills = dispersed && pvp ? (rng() < 0.45 ? 0 : Math.floor(rng() * 4)) : 0
    const initDeaths = dispersed && pvp ? (rng() < 0.5 ? 0 : Math.floor(rng() * 3)) : 0
    const initDamage = initKills * (320 + Math.floor(rng() * 220)) + (dispersed && pvp ? Math.floor(rng() * 240) : 0)

    const p = {
      id,
      team: pvp ? id : 0,
      role: persona.role,
      bot: true,
      stealthBot: true,
      archetype: persona.archetype,
      name: persona.name,
      x, y, z,
      vx: 0, vy: 0, vz: 0,
      yaw, pitch: 0,
      hp: maxHp, maxHp,
      boost: 65 + Math.floor(rng() * 35),
      ammo: 6, maxAmmo: 6,
      skill: 0, sp: dispersed && pvp ? Math.floor(rng() * 65) : 0,
      weapon: persona.archetype === 'sniper' ? 5 : 2,
      target: -1, respawn: 0, shield: 0, invuln: dispersed ? 0 : 2,
      dashing: false,
      passiveShield: persona.passiveShield !== 0,
      dragoonMode: 0, dragoonSwarmLeft: 0, dragoonSwarmCd: 0, dragoonSwarmCdMax: 10,
      mobilityMode: 0, overdrive: 0, ultWindup: 0, ultWavesLeft: 0,
      boostOverheat: 0, boostOverheated: false,
      weaponOverheat: 0, weaponOverheated: false,
      stagger: 0, evade: 0,
      lockState: 'none',
      streak: initKills >= 3 ? 3 : 0,
      ace: initKills >= 3,
      bountyScore: 0,
      kills: initKills,
      deaths: initDeaths,
      assists: 0,
      damage: initDamage,
      healing: 0,
      vacant: false
    }
    resetShield(p)
    for (const key of ['boostOverheatUntil', 'staggerUntil', 'evadeUntil', 'shieldCooldownUntil', 'lastShieldHitAt']) {
      Object.defineProperty(p, key, {
        value: key === 'lastShieldHitAt' ? -100 : 0,
        writable: true,
        enumerable: false,
        configurable: true
      })
    }
    resetMotion(p)
    arm(p, state.time || 0)
    state.players[id] = p

    const meta = {
      id,
      name: persona.name,
      country: persona.country,
      basePing: persona.basePing,
      ping: persona.basePing,
      passiveShield: persona.passiveShield,
      archetype: persona.archetype,
      nextPingAt: now + 10_000 + Math.floor(rng() * 14_000),
      leaveAt: 0,
      emote: null,
      emoteExtra: null,
      emoteUntil: 0,
      nextEmoteAt: now + 35_000 + Math.floor(rng() * 45_000)
    }
    bots.set(id, meta)
    if (notify) notify('join', meta)
    return meta
  }

  function despawnOne(state, id, { notify = null, leaveFn = null } = {}) {
    const meta = bots.get(id)
    if (!meta) return false
    bots.delete(id)
    if (leaveFn && state) {
      leaveFn(state, id)
    } else if (state?.players?.[id]) {
      state.players[id] = makeEmptySeat(id)
    }
    if (notify) notify('leave', meta)
    return true
  }

  function desiredBots(humanCount) {
    if (!isActive() || humanCount <= 0) return 0
    const targetTotal = Math.max(2, baseFloor + waveOffset)
    return Math.max(0, targetTotal - humanCount)
  }

  function onHumanJoined(state, slots, humanCount, now = Date.now(), notify = null) {
    if (!isActive() || !state) return
    if (humanCount === 1 && bots.size === 0) {
      // Cold-start room wake: immediately populate dispersed mid-air bots
      waveOffset = baseFloor <= 3 ? (rng() < 0.4 ? 1 : 0) : (rng() < 0.35 ? 1 : rng() < 0.7 ? 0 : -1)
      nextWaveAt = now + 55_000 + Math.floor(rng() * 65_000)
      const target = desiredBots(humanCount)
      for (let i = 0; i < target; i++) {
        spawnOne(state, slots, now, { dispersed: true, notify: null })
      }
      return
    }
    // Schedule smooth staggered departures if humans + bots exceed target floor
    const excess = bots.size - desiredBots(humanCount)
    if (excess > 0) {
      let scheduled = 0
      for (const meta of bots.values()) {
        if (meta.leaveAt > 0) { scheduled++; continue }
        if (scheduled >= excess) break
        meta.leaveAt = now + 10_000 + Math.floor(rng() * 22_000)
        scheduled++
      }
    }
  }

  function evictOneForHuman(state, slots, now = Date.now(), { notify = null, leaveFn = null } = {}) {
    if (!bots.size) return -1
    const first = bots.values().next().value
    if (!first) return -1
    despawnOne(state, first.id, { notify, leaveFn })
    return first.id
  }

  function step(state, slots, humanCount, now = Date.now(), { notify = null, onEmote = null, leaveFn = null } = {}) {
    if (!isActive() || !state || humanCount <= 0) return false
    if (now - lastStepAt < 1000) return false
    lastStepAt = now

    let rosterDirty = false

    // Subtle organic population wave (±1) every 60–140s
    if (now >= nextWaveAt) {
      waveOffset = rng() < 0.3 ? 1 : rng() < 0.7 ? 0 : -1
      nextWaveAt = now + 60_000 + Math.floor(rng() * 80_000)
    }

    const want = desiredBots(humanCount)
    if (bots.size < want && rng() < 0.28) {
      spawnOne(state, slots, now, { dispersed: false, notify })
      rosterDirty = true
    } else if (bots.size > want) {
      let scheduled = 0
      for (const meta of bots.values()) {
        if (meta.leaveAt > 0) { scheduled++; continue }
        if (scheduled < bots.size - want) {
          meta.leaveAt = now + 12_000 + Math.floor(rng() * 20_000)
          scheduled++
        }
      }
    }

    // Process graceful departures, ping jitter, and rare post-kill emotes
    for (const meta of [...bots.values()]) {
      const p = state.players[meta.id]
      if (!p || p.vacant || !p.stealthBot) {
        bots.delete(meta.id)
        continue
      }
      if (meta.leaveAt > 0 && now >= meta.leaveAt) {
        // Prefer leaving while respawning or not right in the middle of taking damage
        const safeToLeave = p.hp <= 0 || p.respawn > 0 || now >= meta.leaveAt + 18_000
        if (safeToLeave) {
          despawnOne(state, meta.id, { notify, leaveFn })
          rosterDirty = true
          continue
        }
      }
      if (now >= meta.nextPingAt) {
        const jitter = Math.round((rng() - 0.5) * 8)
        const nextPing = Math.max(10, Math.min(185, meta.basePing + jitter))
        if (nextPing !== meta.ping) {
          meta.ping = nextPing
          rosterDirty = true
        }
        meta.nextPingAt = now + 12_000 + Math.floor(rng() * 16_000)
      }
      if (now >= meta.nextEmoteAt && onEmote) {
        const emoteId = consumePendingBotEmote(p)
        if (emoteId) {
          meta.emote = emoteId
          meta.emoteExtra = null
          meta.emoteUntil = now + 4000
          meta.nextEmoteAt = now + 45_000 + Math.floor(rng() * 55_000)
          onEmote(meta, emoteId)
        }
      }
    }

    return rosterDirty
  }

  function rosterEntries(now = Date.now()) {
    const out = []
    for (const meta of bots.values()) {
      const rem = meta.emote && meta.emoteUntil > now ? Math.max(0, meta.emoteUntil - now) : 0
      if (rem > 0) {
        out.push([meta.id, meta.country, meta.ping, meta.passiveShield, meta.emote, rem, meta.emoteExtra])
      } else {
        out.push([meta.id, meta.country, meta.ping, meta.passiveShield])
      }
    }
    return out
  }

  function reset() {
    bots.clear()
    lastStepAt = 0
  }

  return {
    isActive,
    count,
    isStealthSeat,
    onHumanJoined,
    evictOneForHuman,
    step,
    rosterEntries,
    reset
  }
}

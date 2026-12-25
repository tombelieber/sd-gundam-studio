// Zero-COEP / zero-SharedArrayBuffer Transferable message protocol between
// the Main Thread and the OffscreenCanvas WebGPU Render Worker.

export const MSG = Object.freeze({
  INIT: 'init',
  READY: 'ready',
  PROGRESS: 'progress',
  STAGE: 'stage',
  FRAME_CMD: 'frame',
  RESIZE: 'resize',
  QUALITY: 'quality',
  RESET: 'reset',
  ACTION: 'action',
  LOOK_PORT: 'look-port',
  LOOK_DELTA: 'look-delta',
  TELEMETRY: 'telemetry',
  AUDIO: 'audio',
  ERROR: 'error',
  DISPOSE: 'dispose',
  PREPARE_FLIGHT: 'prepare-flight',
  PREPARE_FLIGHT_DONE: 'prepare-flight-done',
  UNIT_READY: 'unit-ready',
})

// Frame header Float32 layout (28 floats = 112 bytes).
export const FRAME_HEADER_FLOATS = 28
export const PLAYER_STRIDE = 52

export const FRAME_FLAG = Object.freeze({
  MENU: 1 << 0,
  FLIGHT: 1 << 1,
  SHARED: 1 << 2,
  PVP: 1 << 3,
  RELAY: 1 << 4,
  CLASH: 1 << 5,
  REDUCED: 1 << 6,
  HIDDEN: 1 << 7,
  FREE_CAM: 1 << 8,
  HAS_INPUT: 1 << 9,
  TOUCH: 1 << 10,
  WEATHER_OVERRIDE: 1 << 11,
  SHOWCASE_ACTIVE: 1 << 12,
})

export const INPUT_FLAG = Object.freeze({
  BOOST: 1 << 0,
  RISE: 1 << 1,
  DIVE: 1 << 2,
  FIRE: 1 << 3,
  LOCK: 1 << 4,
  BURST: 1 << 5,
  SPECIAL: 1 << 6,
  GUARD: 1 << 7,
  BANK: 1 << 8,
  SCOPE: 1 << 9,
  DRAGOON_MODE: 1 << 10,
  MOBILITY_MODE: 1 << 11,
  TWIN_SALVO_MODE: 1 << 12,
})

export const PLAYER_FLAG = Object.freeze({
  VACANT: 1 << 0,
  DISTANT: 1 << 1,
  DASHING: 1 << 2,
  BOT: 1 << 3,
  INVULN: 1 << 4,
  OVERDRIVE: 1 << 5,
  WEAPON_SHIFT: 6,
  PASSIVE_SHIFT: 10,
  GUARD_SHIFT: 12,
  STOW: 1 << 14,
  HAS_EMOTE: 1 << 15,
  MOBILITY_MODE: 1 << 16,
  DRAGOON_MODE: 1 << 17,
  BANK: 1 << 18,
  SHIELD_BROKEN: 1 << 19,
  BOOST_OVERHEATED: 1 << 20,
  WEAPON_OVERHEATED: 1 << 21,
  ACE: 1 << 22,
})

// Telemetry Float32 layout (96 floats = 384 bytes).
export const TELEMETRY_FLOATS = 96
// Look delta Float32 layout (4 floats = 16 bytes).
export const LOOK_DELTA_FLOATS = 4

const WEATHER_CODES = ['auto', 'clear', 'rain', 'night', 'dusk', 'storm', 'dawn', 'noon', 'overcast']

export function encodeWeather(w) {
  const idx = WEATHER_CODES.indexOf(String(w || 'auto').toLowerCase())
  return idx >= 0 ? idx : 0
}

export function decodeWeather(code) {
  return WEATHER_CODES[code | 0] || 'auto'
}

function packPlayerFlags(p) {
  let f = 0
  if (p.vacant) f |= PLAYER_FLAG.VACANT
  if (p.distant) f |= PLAYER_FLAG.DISTANT
  if (p.dashing) f |= PLAYER_FLAG.DASHING
  if (p.bot) f |= PLAYER_FLAG.BOT
  if ((p.invuln || 0) > 0) f |= PLAYER_FLAG.INVULN
  if ((p.overdrive || 0) > 0) f |= PLAYER_FLAG.OVERDRIVE
  f |= ((p.weapon | 0) & 0x0f) << PLAYER_FLAG.WEAPON_SHIFT
  f |= ((p.passiveShield | 0) & 0x03) << PLAYER_FLAG.PASSIVE_SHIFT
  f |= ((p.guard | 0) & 0x03) << PLAYER_FLAG.GUARD_SHIFT
  if (p.stow) f |= PLAYER_FLAG.STOW
  if (p.emote) f |= PLAYER_FLAG.HAS_EMOTE
  if (p.mobilityMode) f |= PLAYER_FLAG.MOBILITY_MODE
  if (p.dragoonMode) f |= PLAYER_FLAG.DRAGOON_MODE
  if (p.bank) f |= PLAYER_FLAG.BANK
  if (p.shieldBroken) f |= PLAYER_FLAG.SHIELD_BROKEN
  if (p.boostOverheated) f |= PLAYER_FLAG.BOOST_OVERHEATED
  if (p.weaponOverheated) f |= PLAYER_FLAG.WEAPON_OVERHEATED
  if (p.ace) f |= PLAYER_FLAG.ACE
  return f
}

function unpackPlayerFlags(f, out) {
  const bits = f | 0
  out.vacant = (bits & PLAYER_FLAG.VACANT) !== 0
  out.distant = (bits & PLAYER_FLAG.DISTANT) !== 0
  out.dashing = (bits & PLAYER_FLAG.DASHING) !== 0
  out.bot = (bits & PLAYER_FLAG.BOT) !== 0
  out.invuln = (bits & PLAYER_FLAG.INVULN) !== 0 ? 1 : 0
  out.overdrive = (bits & PLAYER_FLAG.OVERDRIVE) !== 0 ? 1 : 0
  out.weapon = (bits >>> PLAYER_FLAG.WEAPON_SHIFT) & 0x0f
  out.passiveShield = (bits >>> PLAYER_FLAG.PASSIVE_SHIFT) & 0x03
  out.guard = (bits >>> PLAYER_FLAG.GUARD_SHIFT) & 0x03
  out.stow = (bits & PLAYER_FLAG.STOW) !== 0
  out.mobilityMode = (bits & PLAYER_FLAG.MOBILITY_MODE) !== 0 ? 1 : 0
  out.dragoonMode = (bits & PLAYER_FLAG.DRAGOON_MODE) !== 0 ? 1 : 0
  out.bank = (bits & PLAYER_FLAG.BANK) !== 0 ? 1 : 0
  out.shieldBroken = (bits & PLAYER_FLAG.SHIELD_BROKEN) !== 0
  out.boostOverheated = (bits & PLAYER_FLAG.BOOST_OVERHEATED) !== 0
  out.weaponOverheated = (bits & PLAYER_FLAG.WEAPON_OVERHEATED) !== 0
  out.ace = (bits & PLAYER_FLAG.ACE) !== 0
  return (bits & PLAYER_FLAG.HAS_EMOTE) !== 0
}

function packInputFlags(inp) {
  if (!inp) return 0
  let f = 0
  if (inp.boost) f |= INPUT_FLAG.BOOST
  if (inp.rise) f |= INPUT_FLAG.RISE
  if (inp.dive) f |= INPUT_FLAG.DIVE
  if (inp.fire) f |= INPUT_FLAG.FIRE
  if (inp.lock) f |= INPUT_FLAG.LOCK
  if (inp.burst) f |= INPUT_FLAG.BURST
  if (inp.special) f |= INPUT_FLAG.SPECIAL
  if ((inp.guard || 0) > 0) f |= INPUT_FLAG.GUARD
  if (inp.bank) f |= INPUT_FLAG.BANK
  if (inp.scope) f |= INPUT_FLAG.SCOPE
  if (inp.dragoonMode) f |= INPUT_FLAG.DRAGOON_MODE
  if (inp.mobilityMode) f |= INPUT_FLAG.MOBILITY_MODE
  if (inp.twinSalvoMode) f |= INPUT_FLAG.TWIN_SALVO_MODE
  return f
}

function unpackInputFlags(bits, guardVal, out) {
  const b = bits | 0
  out.boost = (b & INPUT_FLAG.BOOST) !== 0
  out.rise = (b & INPUT_FLAG.RISE) !== 0
  out.dive = (b & INPUT_FLAG.DIVE) !== 0
  out.fire = (b & INPUT_FLAG.FIRE) !== 0
  out.lock = (b & INPUT_FLAG.LOCK) !== 0
  out.burst = (b & INPUT_FLAG.BURST) !== 0
  out.special = (b & INPUT_FLAG.SPECIAL) !== 0
  out.guard = guardVal
  out.bank = (b & INPUT_FLAG.BANK) !== 0 ? 1 : 0
  out.scope = (b & INPUT_FLAG.SCOPE) !== 0
  out.dragoonMode = (b & INPUT_FLAG.DRAGOON_MODE) !== 0 ? 1 : 0
  out.mobilityMode = (b & INPUT_FLAG.MOBILITY_MODE) !== 0 ? 1 : 0
  out.twinSalvoMode = (b & INPUT_FLAG.TWIN_SALVO_MODE) !== 0 ? 1 : 0
}

/**
 * Pack a frame command snapshot into a Transferable Float32Array.
 * If `out` is provided and large enough it is reused; otherwise a fresh
 * tightly sized Float32Array is allocated.
 */
export function packFrameSnapshot({
  seq = 0,
  dt = 1 / 60,
  rawFrameMs = 16.67,
  state = null,
  me = null,
  input = null,
  menu = false,
  settings = null,
  passiveShield = 0,
  cameraOverride = null,
  angles = null,
  hidden = false,
  touch = false,
  out = null,
} = {}) {
  const players = state?.players
  const playerCount = players ? players.length : 0
  const needed = FRAME_HEADER_FLOATS + playerCount * PLAYER_STRIDE
  const buf = out && out.length >= needed ? out : new Float32Array(needed)

  let flags = 0
  if (menu) flags |= FRAME_FLAG.MENU
  if (state?.flight) flags |= FRAME_FLAG.FLIGHT
  if (state?.shared) flags |= FRAME_FLAG.SHARED
  if (state?.pvp) flags |= FRAME_FLAG.PVP
  if (state?.relay) flags |= FRAME_FLAG.RELAY
  if (state?.clash) flags |= FRAME_FLAG.CLASH
  if (settings?.reduced) flags |= FRAME_FLAG.REDUCED
  if (hidden) flags |= FRAME_FLAG.HIDDEN
  if (cameraOverride?.freeCam) flags |= FRAME_FLAG.FREE_CAM
  if (input) flags |= FRAME_FLAG.HAS_INPUT
  if (touch) flags |= FRAME_FLAG.TOUCH
  if (settings?.weather && settings.weather !== 'auto') flags |= FRAME_FLAG.WEATHER_OVERRIDE
  const showcaseActive = Boolean(input?.showcase?.active)
  if (showcaseActive) flags |= FRAME_FLAG.SHOWCASE_ACTIVE

  buf[0] = dt
  buf[1] = rawFrameMs
  buf[2] = state?.time ?? 0
  buf[3] = flags
  buf[4] = me?.id ?? 0
  buf[5] = passiveShield | 0
  buf[6] = playerCount
  buf[7] = angles?.yaw ?? 0
  buf[8] = angles?.zoom ?? 1
  buf[9] = encodeWeather(settings?.weather)

  const cp = cameraOverride?.position
  buf[10] = cp?.x ?? 0
  buf[11] = cp?.y ?? 0
  buf[12] = cp?.z ?? 0
  buf[13] = cameraOverride?.yaw ?? 0
  buf[14] = cameraOverride?.pitch ?? 0
  buf[15] = cameraOverride?.fov ?? 54

  buf[16] = input?.yaw ?? me?.yaw ?? 0
  buf[17] = input?.pitch ?? me?.pitch ?? 0
  buf[18] = input?.move ?? input?.mz ?? 0
  buf[19] = input?.strafe ?? input?.mx ?? 0
  buf[20] = input?.weapon ?? me?.weapon ?? 0
  buf[21] = packInputFlags(input)
  buf[22] = showcaseActive ? (input.showcase.orbitYaw ?? 0) : 0
  buf[23] = showcaseActive ? (input.showcase.orbitPitch ?? 0) : 0
  buf[24] = seq
  buf[25] = input?.guard ?? 0
  buf[26] = state?.winner == null ? -2 : state.winner
  buf[27] = input?.stow ? 1 : 0

  let off = FRAME_HEADER_FLOATS
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, buf.length)
  for (let i = 0; i < playerCount; i++) {
    const p = players[i]
    if (!p) {
      buf[off] = i
      buf[off + 1] = 0
      buf[off + 2] = 0
      buf[off + 3] = 0
      buf[off + 4] = 0
      buf[off + 5] = 0
      buf[off + 6] = 0
      buf[off + 7] = 0
      buf[off + 8] = 0
      buf[off + 9] = 0
      buf[off + 10] = 0
      buf[off + 11] = 0
      buf[off + 12] = 450
      buf[off + 13] = 0
      buf[off + 14] = 0
      buf[off + 15] = PLAYER_FLAG.VACANT
      buf[off + 16] = 100
      buf[off + 17] = 0
      buf[off + 18] = 0
      buf[off + 19] = 12
      buf[off + 20] = -1
      buf[off + 21] = 0
      buf[off + 22] = 0
      buf[off + 23] = 0
      buf[off + 24] = 12
      buf[off + 25] = 6
      buf[off + 26] = 8
      buf[off + 27] = 6
      buf[off + 28] = 3
      buf[off + 29] = 0
      buf[off + 30] = 0
      buf[off + 31] = 0
      buf[off + 32] = 0
      buf[off + 33] = 0
      buf[off + 34] = 0
      buf[off + 35] = 0
      buf[off + 36] = 0
      buf[off + 37] = 0
      buf[off + 38] = 0
      buf[off + 39] = 0
      buf[off + 40] = 0
      buf[off + 41] = 0
      buf[off + 42] = 10
      buf[off + 43] = 12
      buf[off + 44] = 0
      buf[off + 45] = 0
      buf[off + 46] = 0
      buf[off + 47] = 0
      u32[off + 48] = 0
      buf[off + 49] = 0
      u32[off + 50] = 0
      u32[off + 51] = 0
    } else {
      buf[off] = p.id ?? i
      buf[off + 1] = p.team ?? 0
      buf[off + 2] = p.role ?? 0
      buf[off + 3] = p.x ?? 0
      buf[off + 4] = p.y ?? 0
      buf[off + 5] = p.z ?? 0
      buf[off + 6] = p.vx ?? 0
      buf[off + 7] = p.vy ?? 0
      buf[off + 8] = p.vz ?? 0
      buf[off + 9] = p.yaw ?? 0
      buf[off + 10] = p.pitch ?? 0
      buf[off + 11] = p.hp ?? 0
      buf[off + 12] = p.maxHp ?? 450
      buf[off + 13] = p.shield ?? 0
      buf[off + 14] = p.sp ?? 0
      buf[off + 15] = packPlayerFlags(p)
      buf[off + 16] = p.boost ?? 100
      buf[off + 17] = p.shieldHp ?? 0
      buf[off + 18] = p.maxShieldHp ?? 0
      buf[off + 19] = p.ammo ?? 12
      buf[off + 20] = p.target ?? -1
      buf[off + 21] = p.skill ?? 0
      buf[off + 22] = p.overdrive ?? 0
      buf[off + 23] = p.respawn ?? 0
      const wa = p.weaponAmmo
      const wc = p.weaponCd
      const wr = p.weaponReloadFrac
      buf[off + 24] = wa ? (wa[2] ?? 12) : 12
      buf[off + 25] = wa ? (wa[5] ?? 6) : 6
      buf[off + 26] = wa ? (wa[6] ?? 8) : 8
      buf[off + 27] = wa ? (wa[7] ?? 6) : 6
      buf[off + 28] = wa ? (wa[8] ?? 3) : 3
      buf[off + 29] = wc ? (wc[1] ?? 0) : 0
      buf[off + 30] = wc ? (wc[2] ?? 0) : 0
      buf[off + 31] = wc ? (wc[5] ?? 0) : 0
      buf[off + 32] = wc ? (wc[6] ?? 0) : 0
      buf[off + 33] = wc ? (wc[7] ?? 0) : 0
      buf[off + 34] = wc ? (wc[8] ?? 0) : 0
      buf[off + 35] = wr ? (wr[2] ?? 0) : 0
      buf[off + 36] = wr ? (wr[5] ?? 0) : 0
      buf[off + 37] = wr ? (wr[6] ?? 0) : 0
      buf[off + 38] = wr ? (wr[7] ?? 0) : 0
      buf[off + 39] = wr ? (wr[8] ?? 0) : 0
      buf[off + 40] = p.dragoonSwarmLeft ?? 0
      buf[off + 41] = p.dragoonSwarmCd ?? 0
      buf[off + 42] = p.dragoonSwarmCdMax ?? 10
      buf[off + 43] = p.maxAmmo ?? 12
      buf[off + 44] = p.unit ?? 0
      buf[off + 45] = p.ultActive ? 1 : 0
      buf[off + 46] = p.ultWindup ?? 0
      buf[off + 47] = p.knockdownUntil ?? 0
      u32[off + 48] = (p.statusBits ?? 0) >>> 0
      buf[off + 49] = p.damageWear ?? 0
      u32[off + 50] = (p.hitImpulseDir ?? 0) >>> 0
      u32[off + 51] = (p.partBreakMask ?? 0) & 0xff
    }
    off += PLAYER_STRIDE
  }
  return buf.length === needed ? buf : buf.subarray(0, needed)
}

function makeEmptyPlayer(idx) {
  return {
    id: idx, team: 0, role: 0,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0, hp: 0, maxHp: 450, shield: 0, sp: 0,
    vacant: true, distant: false, dashing: false, bot: false,
    invuln: 0, overdrive: 0, weapon: 0, passiveShield: 0, guard: 0, stow: false,
    mobilityMode: 0, dragoonMode: 0, bank: 0,
    shieldBroken: false, boostOverheated: false, weaponOverheated: false, ace: false,
    boost: 100, shieldHp: 0, maxShieldHp: 0, ammo: 12, maxAmmo: 12, target: -1, skill: 0, respawn: 0,
    weaponAmmo: [0, 0, 12, 0, 0, 6, 8, 6, 3, 12, 12],
    weaponCd: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    weaponReloadFrac: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    dragoonSwarmLeft: 0, dragoonSwarmCd: 0, dragoonSwarmCdMax: 10,
    unit: 0, ultActive: false, ultWindup: 0, knockdownUntil: 0,
    statusBits: 0, damageWear: 0, hitImpulseDir: 0, partBreakMask: 0,
    emote: null, emoteElapsed: 0, emoteUntil: 0, emoteExtra: null,
  }
}

/**
 * Unpack a binary frame snapshot into a reusable target object (zero per-frame GC).
 */
export function unpackFrameSnapshot(buffer, target = null, emotes = null) {
  const buf = buffer instanceof Float32Array ? buffer : new Float32Array(buffer)
  const out = target || {
    seq: 0,
    dt: 1 / 60,
    rawFrameMs: 16.67,
    menu: false,
    hidden: false,
    touch: false,
    passiveShield: 0,
    actorId: 0,
    angles: { yaw: 0, zoom: 1 },
    settings: { reduced: false, weather: 'auto' },
    state: {
      time: 0, flight: false, shared: false, pvp: false, relay: false, clash: false,
      winner: null, players: [], events: [], damageChunks: [], airspace: null,
    },
    input: {
      yaw: 0, pitch: 0, move: 0, strafe: 0, mx: 0, mz: 0, weapon: 0,
      boost: false, rise: false, dive: false, fire: false, lock: false,
      burst: false, special: false, guard: 0, bank: 0, scope: false,
      dragoonMode: 0, mobilityMode: 0, twinSalvoMode: 0, stow: false, showcase: null,
    },
    showcase: { active: false, emote: null, orbitYaw: 0, orbitPitch: 0 },
    hasInput: false,
    cameraOverride: { freeCam: false, position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, fov: 54 },
    freeCam: false,
  }

  const flags = buf[3] | 0
  out.dt = buf[0]
  out.rawFrameMs = buf[1]
  out.state.time = buf[2]
  out.menu = (flags & FRAME_FLAG.MENU) !== 0
  out.state.flight = (flags & FRAME_FLAG.FLIGHT) !== 0
  out.state.shared = (flags & FRAME_FLAG.SHARED) !== 0
  out.state.pvp = (flags & FRAME_FLAG.PVP) !== 0
  out.state.relay = (flags & FRAME_FLAG.RELAY) !== 0
  out.state.clash = (flags & FRAME_FLAG.CLASH) !== 0
  out.settings.reduced = (flags & FRAME_FLAG.REDUCED) !== 0
  out.hidden = (flags & FRAME_FLAG.HIDDEN) !== 0
  out.freeCam = (flags & FRAME_FLAG.FREE_CAM) !== 0
  out.hasInput = (flags & FRAME_FLAG.HAS_INPUT) !== 0
  out.touch = (flags & FRAME_FLAG.TOUCH) !== 0
  out.settings.weather = decodeWeather(buf[9])
  out.actorId = buf[4] | 0
  out.passiveShield = buf[5] | 0
  const playerCount = Math.max(0, buf[6] | 0)
  out.angles.yaw = buf[7]
  out.angles.zoom = buf[8]

  out.cameraOverride.freeCam = out.freeCam
  out.cameraOverride.position.x = buf[10]
  out.cameraOverride.position.y = buf[11]
  out.cameraOverride.position.z = buf[12]
  out.cameraOverride.yaw = buf[13]
  out.cameraOverride.pitch = buf[14]
  out.cameraOverride.fov = buf[15]

  out.input.yaw = buf[16]
  out.input.pitch = buf[17]
  out.input.move = buf[18]
  out.input.mz = buf[18]
  out.input.strafe = buf[19]
  out.input.mx = buf[19]
  out.input.weapon = buf[20] | 0
  unpackInputFlags(buf[21], buf[25], out.input)
  out.seq = buf[24] | 0
  out.state.winner = buf[26] <= -2 ? null : (buf[26] | 0)
  out.input.stow = buf[27] > 0.5

  if ((flags & FRAME_FLAG.SHOWCASE_ACTIVE) !== 0) {
    out.showcase.active = true
    out.showcase.orbitYaw = buf[22]
    out.showcase.orbitPitch = buf[23]
    out.input.showcase = out.showcase
  } else {
    out.showcase.active = false
    out.input.showcase = null
  }

  const players = out.state.players
  while (players.length < playerCount) players.push(makeEmptyPlayer(players.length))
  players.length = playerCount

  let off = FRAME_HEADER_FLOATS
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, buf.length)
  for (let i = 0; i < playerCount; i++) {
    const p = players[i]
    p.id = buf[off] | 0
    p.team = buf[off + 1] | 0
    p.role = buf[off + 2] | 0
    p.x = buf[off + 3]
    p.y = buf[off + 4]
    p.z = buf[off + 5]
    p.vx = buf[off + 6]
    p.vy = buf[off + 7]
    p.vz = buf[off + 8]
    p.yaw = buf[off + 9]
    p.pitch = buf[off + 10]
    p.hp = buf[off + 11]
    p.maxHp = buf[off + 12]
    p.shield = buf[off + 13]
    p.sp = buf[off + 14]
    const hasEmote = unpackPlayerFlags(buf[off + 15], p)
    p.boost = buf[off + 16]
    p.shieldHp = buf[off + 17]
    p.maxShieldHp = buf[off + 18]
    p.ammo = buf[off + 19]
    p.target = buf[off + 20] | 0
    p.skill = buf[off + 21]
    p.overdrive = buf[off + 22]
    p.respawn = buf[off + 23]
    const wa = p.weaponAmmo || (p.weaponAmmo = [0, 0, 12, 0, 0, 6, 8, 6, 3, 12, 12])
    const wc = p.weaponCd || (p.weaponCd = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const wr = p.weaponReloadFrac || (p.weaponReloadFrac = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    wa[2] = wa[9] = wa[10] = buf[off + 24]
    wa[5] = buf[off + 25]
    wa[6] = buf[off + 26]
    wa[7] = buf[off + 27]
    wa[8] = buf[off + 28]
    wc[1] = buf[off + 29]
    wc[2] = wc[9] = wc[10] = buf[off + 30]
    wc[5] = buf[off + 31]
    wc[6] = buf[off + 32]
    wc[7] = buf[off + 33]
    wc[8] = buf[off + 34]
    wr[2] = wr[9] = wr[10] = buf[off + 35]
    wr[5] = buf[off + 36]
    wr[6] = buf[off + 37]
    wr[7] = buf[off + 38]
    wr[8] = buf[off + 39]
    p.dragoonSwarmLeft = buf[off + 40]
    p.dragoonSwarmCd = buf[off + 41]
    p.dragoonSwarmCdMax = buf[off + 42]
    p.maxAmmo = buf[off + 43]
    p.unit = buf[off + 44] | 0
    p.ultActive = buf[off + 45] > 0.5
    p.ultWindup = buf[off + 46]
    p.knockdownUntil = buf[off + 47]
    p.statusBits = u32[off + 48] >>> 0
    p.damageWear = buf[off + 49]
    p.hitImpulseDir = u32[off + 50] >>> 0
    p.partBreakMask = u32[off + 51] & 0xff
    if (hasEmote && emotes) {
      const em = emotes[i]
      if (em) {
        p.emote = em.e || null
        p.emoteElapsed = em.el || 0
        p.emoteUntil = em.u || 0
        p.emoteExtra = em.x || null
      }
    } else {
      p.emote = null
      p.emoteElapsed = 0
      p.emoteUntil = 0
      p.emoteExtra = null
    }
    off += PLAYER_STRIDE
  }

  return out
}

/**
 * Pack Worker telemetry into a compact Transferable Float32Array (92 floats).
 */
export function packTelemetry(src, out = null) {
  const buf = out && out.length >= TELEMETRY_FLOATS ? out : new Float32Array(TELEMETRY_FLOATS)
  const cam = src.camera
  if (cam?.matrixWorldInverse?.elements) buf.set(cam.matrixWorldInverse.elements, 0)
  if (cam?.projectionMatrix?.elements) buf.set(cam.projectionMatrix.elements, 16)
  buf[32] = cam?.position?.x ?? 0
  buf[33] = cam?.position?.y ?? 0
  buf[34] = cam?.position?.z ?? 0
  buf[35] = cam?.near ?? 0.14
  buf[36] = cam?.far ?? 3500
  buf[37] = cam?.fov ?? 54
  buf[38] = src.clock ?? 0
  buf[39] = src.q ?? 2
  buf[40] = src.pendingUploads ?? 0
  buf[41] = src.cockpit ? 1 : 0
  buf[42] = src.console ? 1 : 0
  buf[43] = src.showcasing ? 1 : 0
  buf[44] = src.scope?.open ?? 0
  buf[45] = src.scope?.zoomIndex ?? 0
  buf[46] = src.scope?.sensitivityScale ?? 1
  buf[47] = src.drsScale ?? 1
  buf[48] = src.drsTargetHz ?? 60
  buf[49] = src.drsMaxTargetHz ?? 240
  buf[50] = src.trackActive ? 1 : 0
  buf[51] = src.trackIndex ?? 0
  buf[52] = src.trackFinish ? 1 : 0
  buf[53] = src.renderMs ?? 0
  buf[54] = src.calls ?? 0
  buf[55] = src.triangles ?? 0
  buf[56] = src.programs ?? 0
  buf[57] = src.textures ?? 0
  buf[58] = src.geometries ?? 0
  buf[59] = src.wasmCalls ?? 0
  buf[60] = src.ktx2Count ?? 0
  buf[61] = src.vramMb ?? 0
  const w = src.weather
  buf[62] = w?.sun?.x ?? 0
  buf[63] = w?.sun?.y ?? 1
  buf[64] = w?.sun?.z ?? 0
  buf[65] = w?.night ?? 0
  buf[66] = w?.cloud ?? 0
  buf[67] = w?.rain ?? 0
  buf[68] = w?.lightning ?? 0
  buf[69] = w?.windX ?? 0
  buf[70] = w?.windZ ?? 0
  buf[71] = src.seq ?? 0
  const sc = src.scope
  const ri = sc?.rangeInfo
  buf[72] = sc?.zoom ?? 0
  buf[73] = sc?.zoomDisplay ?? (sc?.zoomIndex ?? 0)
  buf[74] = sc?.charge ?? 0
  buf[75] = sc?.phase ?? 0
  buf[76] = sc?.stealth ? 1 : 0
  buf[77] = sc?.revealLeft ?? 0
  buf[78] = ri && Number.isFinite(ri.distance) ? ri.distance : -1
  buf[79] = ri?.target ? 1 : 0
  buf[80] = ri?.crit ? 1 : 0
  buf[81] = sc?.readyPulse ?? 0
  buf[82] = sc?.critPulse ?? 0
  buf[83] = sc?.blockedPulse ?? 0
  buf[84] = sc?.killPulse ?? 0
  buf[85] = sc?.shotFlash ?? 0
  buf[86] = sc?.hitFlash ?? 0
  buf[87] = src.workerFps ?? 0
  buf[88] = src.workerFrameMs ?? 0
  buf[89] = src.workerP95Ms ?? 0
  buf[90] = sc?.active ? 1 : 0
  buf[91] = sc?.fov ?? 54
  buf[92] = src.view ?? 0
  buf[93] = src.side ?? 1
  buf[94] = src.aimYaw ?? 0
  buf[95] = src.aimPitch ?? 0
  return buf
}

/**
 * Unpack Worker telemetry Float32Array directly into caller's mirror targets (zero GC).
 */
export function unpackTelemetry(buffer, out) {
  const buf = buffer instanceof Float32Array ? buffer : new Float32Array(buffer)
  if (out.matrixWorldInverse) {
    const m = out.matrixWorldInverse
    for (let i = 0; i < 16; i++) m[i] = buf[i]
  }
  if (out.projectionMatrix) {
    const p = out.projectionMatrix
    for (let i = 0; i < 16; i++) p[i] = buf[16 + i]
  }
  out.camX = buf[32]
  out.camY = buf[33]
  out.camZ = buf[34]
  out.camNear = buf[35]
  out.camFar = buf[36]
  out.camFov = buf[37]
  out.clock = buf[38]
  out.q = buf[39] | 0
  out.pendingUploads = buf[40] | 0
  out.cockpit = buf[41] > 0.5
  out.console = buf[42] > 0.5
  out.showcasing = buf[43] > 0.5
  out.scopeOpen = buf[44]
  out.scopeZoomIndex = buf[45] | 0
  out.scopeSensScale = buf[46]
  out.drsScale = buf[47]
  out.drsTargetHz = buf[48]
  out.drsMaxTargetHz = buf[49]
  out.trackActive = buf[50] > 0.5
  out.trackIndex = buf[51] | 0
  out.trackFinish = buf[52] > 0.5
  out.renderMs = buf[53]
  out.calls = buf[54] | 0
  out.triangles = buf[55] | 0
  out.programs = buf[56] | 0
  out.textures = buf[57] | 0
  out.geometries = buf[58] | 0
  out.wasmCalls = buf[59] | 0
  out.ktx2Count = buf[60] | 0
  out.vramMb = buf[61]
  out.sunX = buf[62]
  out.sunY = buf[63]
  out.sunZ = buf[64]
  out.night = buf[65]
  out.cloud = buf[66]
  out.rain = buf[67]
  out.lightning = buf[68]
  out.windX = buf[69]
  out.windZ = buf[70]
  out.seq = buf[71] | 0
  if (buf.length >= 92) {
    out.scopeZoom = buf[72]
    out.scopeZoomDisplay = buf[73]
    out.scopeCharge = buf[74]
    out.scopePhase = buf[75] | 0
    out.scopeStealth = buf[76] > 0.5
    out.scopeRevealLeft = buf[77]
    out.scopeRangeDist = buf[78]
    out.scopeRangeTarget = buf[79] > 0.5
    out.scopeRangeCrit = buf[80] > 0.5
    out.scopeReadyPulse = buf[81]
    out.scopeCritPulse = buf[82]
    out.scopeBlockedPulse = buf[83]
    out.scopeKillPulse = buf[84]
    out.scopeShotFlash = buf[85]
    out.scopeHitFlash = buf[86]
    out.workerFps = buf[87]
    out.workerFrameMs = buf[88]
    out.workerP95Ms = buf[89]
    out.scopeActive = buf[90] > 0.5
    out.scopeFov = buf[91] || 54
  }
  if (buf.length >= 96) {
    out.view = buf[92] | 0
    out.side = buf[93] || 1
    out.aimYaw = buf[94]
    out.aimPitch = buf[95]
  }
  return out
}

export function packLookDelta(dx, dy, t = 0, out = null) {
  const buf = out && out.length >= LOOK_DELTA_FLOATS ? out : new Float32Array(LOOK_DELTA_FLOATS)
  buf[0] = dx
  buf[1] = dy
  buf[2] = t
  buf[3] = 0
  return buf
}

export function unpackLookDelta(buffer, out = { dx: 0, dy: 0, t: 0 }) {
  const buf = buffer instanceof Float32Array ? buffer : new Float32Array(buffer)
  out.dx = buf[0]
  out.dy = buf[1]
  out.t = buf[2]
  return out
}

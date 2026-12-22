import {decodeBinaryFrame, hasC2Player, hasV120Player, hasV132Player, initDefaultWeaponSlots} from './network-binary.mjs'
import {BINARY_OW_MAGIC, decodeOpenWorldFrame} from './network-binary-ow.mjs'
import {damageChanges, mergeDamage} from './network-damage.mjs'
import {clashBounds} from './clash-site.mjs'
import {ammoSlotOf, arsenal} from './arsenal.mjs'
export {
  BINARY_CMD_BYTES,
  BINARY_CMD_EX_BYTES,
  BINARY_CMD_EX_MAGIC,
  BINARY_CMD_MAGIC,
  BINARY_FRAME_MAGIC,
  decodeBinaryCommand,
  decodeBinaryFrame,
  encodeBinaryCommand,
  encodeBinaryCommandEx,
  encodeBinaryFrame
} from './network-binary.mjs'
export {BINARY_OW_MAGIC, decodeOpenWorldFrame, encodeOpenWorldFrame} from './network-binary-ow.mjs'

// Only input intent crosses from a pilot to the authority. All positions,
// health, hit tests, cooldowns and scores flow in the opposite direction.
export const protocol = 3
export const tick = 1 / 30
export const arenaTick = 1 / 60
export const flightTick = 1 / 60

export const CHAT_MAX_LENGTH = 160
export const EMOTE_DURATION_MS = 2800
export const EMOTE_SHOWCASE_DURATION_MS = 3800
export const EMOTE_IDS = Object.freeze([
  'hello', 'thanks', 'understood', 'group', 'heal', 'ult', 'gg', 'salute'
])
export const EMOTE_DURATION_BY_ID = Object.freeze({
  hello: EMOTE_DURATION_MS,
  thanks: EMOTE_DURATION_MS,
  understood: EMOTE_DURATION_MS,
  group: EMOTE_DURATION_MS,
  heal: EMOTE_DURATION_MS,
  ult: EMOTE_DURATION_MS,
  gg: EMOTE_SHOWCASE_DURATION_MS,
  salute: EMOTE_SHOWCASE_DURATION_MS
})
const EMOTE_SET = new Set(EMOTE_IDS)

export function isValidEmote(id) {
  return typeof id === 'string' && EMOTE_SET.has(id)
}

export function getEmoteDurationMs(id) {
  return typeof id === 'string' && Object.hasOwn(EMOTE_DURATION_BY_ID, id)
    ? EMOTE_DURATION_BY_ID[id]
    : EMOTE_DURATION_MS
}

export function sanitizeChatText(raw) {
  if (typeof raw !== 'string') return ''
  // Replace CR/LF/tab with spaces, strip other C0/C1 control & bidi override chars.
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g, '')
    .trim()
  if (!cleaned) return ''
  return [...cleaned].slice(0, CHAT_MAX_LENGTH).join('').trim()
}

export function sanitizeEmoteExtra(emoteId, extra, fallbackUltPct) {
  if (emoteId !== 'ult') return null
  let pct = null
  if (typeof extra === 'number' && Number.isFinite(extra)) pct = extra
  else if (extra && typeof extra === 'object' && typeof extra.ultPct === 'number' && Number.isFinite(extra.ultPct)) {
    pct = extra.ultPct
  } else if (typeof fallbackUltPct === 'number' && Number.isFinite(fallbackUltPct)) {
    pct = fallbackUltPct
  }
  if (pct === null) return null
  return { ultPct: Math.max(0, Math.min(100, Math.round(pct))) }
}

export function clampPing(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null
  return Math.max(0, Math.min(9999, Math.round(ms)))
}

export function parseHello(value) {
  if (!Array.isArray(value) || (value.length !== 3 && value.length !== 4)) return null
  const [version, role, raw, rawUnit] = value
  if (version !== protocol || ![0, 1, 2].includes(role) || typeof raw !== 'string') return null
  if (value.length === 4 && (!Number.isInteger(rawUnit) || rawUnit < 0 || rawUnit > 65535)) return null
  const clean = raw.normalize('NFKC').replace(/[^\p{L}\p{N}\p{M}_. -]/gu, '').trim()
  const name = [...clean].slice(0, 16).join('').trim()
  const out = {role, name: /[\p{L}\p{N}]/u.test(name) ? name : 'Pilot'}
  if (value.length === 4) out.unit = rawUnit
  return out
}

export function buttons(input) {
  return +!!input.fire | (!!input.lock << 1) | (!!input.jump << 2) |
    (!!input.boost << 3) | (!!input.dive << 4) | (!!input.ping << 5) |
    ((input.guard & 3) << 6) | (!!input.stow << 8) |
    ((input.passiveShield === false ? 1 : 0) << 9) |
    ((input.dragoonMode === 1 ? 1 : 0) << 10) |
    ((input.castUlt ? 1 : 0) << 11) |
    ((input.castSkill ? 1 : 0) << 12) |
    ((input.mobilityMode === 1 ? 1 : 0) << 13) |
    ((input.aimAssist ? 1 : 0) << 14) |
    ((input.autoLock ? 1 : 0) << 15) |
    ((input.twinSalvoMode ? 1 : 0) << 16)
}

const unit = n => Math.max(-1, Math.min(1, n))
export function parseCommand(value) {
  if (!Array.isArray(value) || value.length !== 7 || !value.every(Number.isFinite)) return null
  const [seq, mx, mz, yaw, pitch, bits, weapon] = value
  if (!Number.isSafeInteger(seq) || seq < 1 || !Number.isInteger(bits) || bits < 0 || bits > 131071 ||
      !Number.isInteger(weapon) || weapon < 1 || weapon > 10) return null
  return {
    seq, mx: unit(mx), mz: unit(mz), weapon, yaw: yaw % (2 * Math.PI),
    pitch: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch)),
    fire: !!(bits & 1), lock: !!(bits & 2), jump: !!(bits & 4),
    boost: !!(bits & 8), dive: !!(bits & 16), ping: !!(bits & 32),
    guard: (bits >> 6) & 3, stow: !!(bits & 256),
    passiveShield: !(bits & 512),
    dragoonMode: (bits & 1024) ? 1 : 0,
    twinSalvoMode: !!(bits & 65536),
    castUlt: !!(bits & 2048),
    castSkill: !!(bits & 4096),
    mobilityMode: (bits & 8192) ? 1 : 0,
    aimAssist: !!(bits & 16384),
    autoLock: !!(bits & 32768)
  }
}

// Consecutive edges on distinct controls can share a server tick, including
// releasing one control and activating another (e.g. drop shield then fire).
// Never rewrite a pending shot, stow or ping, skip an intermediate guard
// stance, or hide any down/up/down or up/down/up edge on a control.
const guardMask = 3 << 6
function chord(start, previous, next) {
  if (previous.fire || previous.stow || previous.ping || previous.castUlt || previous.castSkill) return false
  const a = buttons(start), b = buttons(previous), c = buttons(next)
  const ag = a & guardMask, bg = b & guardMask, cg = c & guardMask
  if (ag !== bg && bg !== cg) return false
  return !(((a ^ b) & (b ^ c)) & ~guardMask)
}

// Coalesce aim and movement. A quick press and release inside one server
// tick still needs two simulation samples, especially for double jumps.
export function controls(p) {
  const pending = []
  let current = parseCommand([1, 0, 0, p.yaw, p.pitch, 0, 2])
  current.seq = 0
  let received = 0
  return {
    receive(input, now) {
      const prev = pending.at(-1) ?? current
      if (input.seq <= prev.seq) return false
      received = now
      // Fast wheel changes only need the latest selection. Keep the
      // weapon attached to a trigger press even if a swap follows it.
      if (buttons(prev) === buttons(input) && (!prev.fire || prev.weapon === input.weapon)) {
        // A repeat or turn with no pending button edges updates the held
        // sample directly. A following trigger can use the very next tick.
        if (!pending.length) {
          current = input
          return true
        }
        pending.pop()
      } else if (pending.length && chord(pending.at(-2) ?? current, prev, input)) pending.pop()
      if (pending.length >= 4) pending.shift()
      pending.push(input)
      return true
    },
    sample(now) {
      if (pending.length) current = pending.shift()
      if (now - received > 300) {
        current.seq = pending.at(-1)?.seq ?? current.seq
        pending.length = 0
        current.mx = current.mz = 0
        current.stow = current.stow && !current.fire && !current.guard
        current.guard = 0
        current.jump = current.boost = current.fire = current.lock = false
        current.dive = current.ping = current.castUlt = current.castSkill = false
      }
      return current
    }
  }
}

// Pilot poses and scores are self-contained. Only the building ledger
// depends on the previous message from the same ordered socket.
const playerKeys = [
  'id', 'team', 'role', 'name', 'bot', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch',
  'hp', 'maxHp', 'boost', 'ammo', 'skill', 'sp', 'weapon', 'target', 'respawn', 'shield',
  'invuln', 'dashing', 'kills', 'deaths', 'assists', 'damage', 'healing'
]
const round = value => typeof value === 'number' ? Math.round(value * 1000) / 1000 : value
const eventKeys = [
  'type', 'id', 'target', 'x', 'y', 'z', 'amount', 'combo', 'weapon', 'hand', 'blocked', 'guard',
  'crit', 'scoped', 'charge', 'backCrit', 'justGuard'
]

function unpackRow(keys, values) {
  const row = {}
  for (let i = 0; i < keys.length; i++) {
    if (values[i] != null) row[keys[i]] = values[i]
  }
  return row
}

function unpackPlayer(row) {
  const p = unpackRow(playerKeys, row)
  const stance = row[playerKeys.length]
  p.guard = stance & 3
  p.stow = !!(stance & 4)
  p.autoHealing = !!(stance & 8)
  initDefaultWeaponSlots(p)
  const c2 = row[playerKeys.length + 1]
  if (Array.isArray(c2)) {
    const [shieldHp, maxShieldHp, shieldCooldown, boostOverheat, weaponOverheat, stagger, evade, streak, bountyScore, lockCode, f2, v120, v132] = c2
    p.shieldHp = shieldHp
    p.maxShieldHp = maxShieldHp
    p.shieldCooldown = shieldCooldown
    p.boostOverheat = boostOverheat
    p.weaponOverheat = weaponOverheat
    p.stagger = stagger
    p.evade = evade
    p.streak = streak
    p.bountyScore = bountyScore
    p.lockState = lockCode === 2 ? 'red' : lockCode === 1 ? 'yellow' : 'none'
    p.passiveShield = !!(f2 & 1)
    p.dragoonMode = (f2 & 2) ? 1 : 0
    p.shieldBroken = !!(f2 & 4)
    p.ace = !!(f2 & 8)
    p.boostOverheated = !!(f2 & 16)
    p.weaponOverheated = !!(f2 & 32)
    if (Array.isArray(v120)) {
      p.mobilityMode = v120[0] ? 1 : 0
      p.overdrive = v120[1] ?? 0
      p.ultWindup = v120[2] ?? 0
      p.ultWavesLeft = v120[3] ?? 0
    } else {
      p.mobilityMode = 0
      p.overdrive = 0
      p.ultWindup = 0
      p.ultWavesLeft = 0
    }
    if (Array.isArray(v132)) {
      const [wa, wc, wf, swarmLeft, swarmCd, swarmCdMax] = v132
      if (Array.isArray(wa)) {
        p.weaponAmmo[2] = wa[0] ?? arsenal[2].maxAmmo
        p.weaponAmmo[5] = wa[1] ?? arsenal[5].maxAmmo
        p.weaponAmmo[6] = wa[2] ?? arsenal[6].maxAmmo
        p.weaponAmmo[7] = wa[3] ?? arsenal[7].maxAmmo
        p.weaponAmmo[8] = wa[4] ?? arsenal[8].maxAmmo
        p.weaponAmmo[9] = p.weaponAmmo[10] = p.weaponAmmo[2]
      }
      if (Array.isArray(wc)) {
        p.weaponCd[1] = wc[0] ?? 0
        p.weaponCd[2] = wc[1] ?? 0
        p.weaponCd[5] = wc[2] ?? 0
        p.weaponCd[6] = wc[3] ?? 0
        p.weaponCd[7] = wc[4] ?? 0
        p.weaponCd[8] = wc[5] ?? 0
        p.weaponCd[3] = p.skill ?? 0
      }
      if (Array.isArray(wf)) {
        p.weaponReloadFrac[2] = wf[0] ?? 0
        p.weaponReloadFrac[5] = wf[1] ?? 0
        p.weaponReloadFrac[6] = wf[2] ?? 0
        p.weaponReloadFrac[7] = wf[3] ?? 0
        p.weaponReloadFrac[8] = wf[4] ?? 0
        p.weaponReloadFrac[9] = p.weaponReloadFrac[10] = p.weaponReloadFrac[2]
      }
      p.dragoonSwarmLeft = swarmLeft ?? 0
      p.dragoonSwarmCd = swarmCd ?? 0
      p.dragoonSwarmCdMax = swarmCdMax ?? 10
      p.maxAmmo = arsenal[ammoSlotOf(p.weapon)]?.maxAmmo || 12
    }
  } else {
    const maxShield = p.role === 1 ? 260 : p.role === 2 ? 150 : 180
    p.shieldHp = maxShield
    p.maxShieldHp = maxShield
    p.shieldCooldown = 0
    p.shieldBroken = false
    p.passiveShield = true
    p.dragoonMode = 0
    p.mobilityMode = 0
    p.overdrive = 0
    p.ultWindup = 0
    p.ultWavesLeft = 0
    p.boostOverheat = 0
    p.boostOverheated = false
    p.weaponOverheat = 0
    p.weaponOverheated = false
    p.stagger = 0
    p.evade = 0
    p.lockState = 'none'
    p.streak = 0
    p.ace = false
    p.bountyScore = 0
  }
  const rawUnit = row[playerKeys.length + 2]
  p.unit = Number.isInteger(rawUnit) && rawUnit >= 0 && rawUnit <= 65535 ? rawUnit : 0
  return p
}

function encVal(v) {
  if (v == null) return 'null'
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 'null'
    const r = Math.round(v * 1000) / 1000
    return r === 0 ? '0' : String(r)
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  return JSON.stringify(v)
}

function encPlayer(p) {
  let s = ''
  for (let i = 0; i < playerKeys.length; i++) {
    if (i) s += ','
    const k = playerKeys[i]
    const v = k === 'bot' && p.stealthBot ? false : p[k]
    s += encVal(v)
  }
  const stance = p.guard | (!!p.stow << 2) | (!!p.autoHealing << 3)
  const hasV132 = hasV132Player(p)
  const unitId = Number.isInteger(p.unit) && p.unit > 0 && p.unit <= 65535 ? p.unit : 0
  const hasC2 = hasC2Player(p) || hasV120Player(p) || hasV132
  if (stance || hasC2 || unitId) s += ',' + stance
  if (hasC2) {
    const f2 = (p.passiveShield === false ? 0 : 1) |
      ((p.dragoonMode === 1 ? 1 : 0) << 1) |
      ((p.shieldBroken ? 1 : 0) << 2) |
      ((p.ace ? 1 : 0) << 3) |
      ((p.boostOverheated ? 1 : 0) << 4) |
      ((p.weaponOverheated ? 1 : 0) << 5)
    const lockCode = p.lockState === 'red' ? 2 : p.lockState === 'yellow' ? 1 : 0
    const hasV120 = p.mobilityMode === 1 || (p.overdrive ?? 0) > 0 || (p.ultWindup ?? 0) > 0 || (p.ultWavesLeft ?? 0) > 0
    const v120Tail = hasV120
      ? ',[' + (p.mobilityMode === 1 ? 1 : 0) + ',' + encVal(p.overdrive ?? 0) + ',' +
        encVal(p.ultWindup ?? 0) + ',' + (p.ultWavesLeft ?? 0) + ']'
      : (hasV132 ? ',null' : '')
    let v132Tail = ''
    if (hasV132) {
      const wa = p.weaponAmmo
      const wc = p.weaponCd
      const wf = p.weaponReloadFrac
      v132Tail = ',[[' +
        encVal(wa?.[2] ?? arsenal[2].maxAmmo) + ',' +
        encVal(wa?.[5] ?? arsenal[5].maxAmmo) + ',' +
        encVal(wa?.[6] ?? arsenal[6].maxAmmo) + ',' +
        encVal(wa?.[7] ?? arsenal[7].maxAmmo) + ',' +
        encVal(wa?.[8] ?? arsenal[8].maxAmmo) + '],[' +
        encVal(wc?.[1] ?? 0) + ',' +
        encVal(wc?.[2] ?? 0) + ',' +
        encVal(wc?.[5] ?? 0) + ',' +
        encVal(wc?.[6] ?? 0) + ',' +
        encVal(wc?.[7] ?? 0) + ',' +
        encVal(wc?.[8] ?? 0) + '],[' +
        encVal(wf?.[2] ?? 0) + ',' +
        encVal(wf?.[5] ?? 0) + ',' +
        encVal(wf?.[6] ?? 0) + ',' +
        encVal(wf?.[7] ?? 0) + ',' +
        encVal(wf?.[8] ?? 0) + '],' +
        encVal(p.dragoonSwarmLeft ?? 0) + ',' +
        encVal(p.dragoonSwarmCd ?? 0) + ',' +
        encVal(p.dragoonSwarmCdMax ?? 10) + ']'
    }
    s += ',[' + encVal(p.shieldHp ?? 0) + ',' + encVal(p.maxShieldHp ?? 0) + ',' +
      encVal(p.shieldCooldown ?? 0) + ',' + encVal(p.boostOverheat ?? 0) + ',' +
      encVal(p.weaponOverheat ?? 0) + ',' + encVal(p.stagger ?? 0) + ',' +
      encVal(p.evade ?? 0) + ',' + encVal(p.streak ?? 0) + ',' +
      encVal(p.bountyScore ?? 0) + ',' + lockCode + ',' + f2 + v120Tail + v132Tail + ']'
  } else if (unitId) {
    s += ',null'
  }
  if (unitId) s += ',' + unitId
  return '[' + s + ']'
}

function encEvent(e) {
  let last = eventKeys.length - 1
  while (last >= 0 && e[eventKeys[last]] == null) last--
  if (last < 0) return '[]'
  let s = ''
  for (let i = 0; i <= last; i++) {
    if (i) s += ','
    s += encVal(e[eventKeys[i]])
  }
  return '[' + s + ']'
}

/** Direct zero-array JSON frame writer (byte-identical to JSON.stringify tuple layout). */
export function encodeFrame(state, team, changes = damageChanges(state.damageChunks)) {
  const rawEvents = state.events
  let evStr = ''
  for (let i = 0; i < rawEvents.length; i++) {
    const e = rawEvents[i]
    if (e.type === 'ping' && !(team !== undefined && state.players[e.id]?.team === team)) continue
    if (evStr) evStr += ','
    evStr += encEvent(e)
  }
  let scoreStr = ''
  for (let i = 0; i < state.score.length; i++) {
    if (i) scoreStr += ','
    scoreStr += encVal(state.score[i])
  }
  let plStr = ''
  for (let i = 0; i < state.players.length; i++) {
    if (i) plStr += ','
    plStr += state.players[i].vacant ? 'null' : encPlayer(state.players[i])
  }
  let tail = ''
  const hasC2World = (state.projectiles?.length > 0) || (state.dragoonPods?.length > 0)
  if (state.pvp) tail = ',"pvp"'
  else if (state.shared) tail = ',"flight"'
  else if (state.clash) tail = ',"clash"'
  else if (state.relay || changes || hasC2World) tail = state.relay ? ',true' : ',false'
  if (changes) tail += ',' + JSON.stringify(changes.pairs ?? changes)
  else if (hasC2World) tail += ',null'
  if (changes?.cuts) tail += ',' + JSON.stringify(changes.cuts)
  else if (hasC2World) tail += ',null'
  if (hasC2World) {
    const rawProj = state.projectiles
    const rawPods = state.dragoonPods
    const slimProj = rawProj?.length ? rawProj.map(pr => ({
      id: pr.id, owner: pr.owner, team: pr.team, weapon: pr.weapon, hand: pr.hand,
      x: pr.x, y: pr.y, z: pr.z, vx: pr.vx, vy: pr.vy, vz: pr.vz,
      tracking: pr.tracking, target: pr.target
    })) : []
    const slimPods = rawPods?.length ? rawPods.map(pod => ({
      id: pod.id, owner: pod.owner, team: pod.team, target: pod.target,
      index: pod.index, mode: pod.mode, phase: pod.phase ?? 1, hp: pod.hp, maxHp: pod.maxHp ?? 28,
      x: pod.x, y: pod.y, z: pod.z
    })) : []
    tail += ',' + JSON.stringify({ proj: slimProj, pods: slimPods })
  }
  return '[' + encVal(state.time) + ',' + encVal(state.remaining) + ',[' + scoreStr + '],' +
    encVal(state.owner) + ',' + encVal(state.capture) + ',' + encVal(state.contested) + ',' +
    encVal(state.overtime) + ',' + encVal(state.winner) + ',[' + plStr + '],[' + evStr + ']' + tail + ']'
}

export function flightPacket(data, previousDamage, previousState) {
  const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const ack = view.getUint32(0, true), count = view.getUint8(4)
  const marks = count ? new Array(count) : undefined
  for (let i = 0; i < count; i++) marks[i] = view.getUint32(5 + 4 * i, true)
  const payload = bytes.subarray(5 + count * 4)
  const magic = payload.byteLength >= 4
    ? new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true)
    : 0
  const frame = magic === BINARY_OW_MAGIC
    ? decodeOpenWorldFrame(payload, previousDamage, previousState)
    : decodeBinaryFrame(payload, previousDamage)
  return {ack, frame, marks}
}

export function teamFrames(state, previousDamage) {
  const changes = damageChanges(state.damageChunks, previousDamage, !!state.shared)
  const blue = encodeFrame(state, 0, changes)
  return [blue, state.events.some(e => e.type === 'ping') ? encodeFrame(state, 1, changes) : blue]
}

export function decodeFrame(data, previousDamage) {
  const [time, remaining, score, owner, capture, contested, overtime, winner, players, events, mode, changes, cuts, c2] = data
  const shared = mode === 'flight' || mode === 'pvp'
  return {time, remaining, score, owner, capture, contested, overtime, winner,
    ...(shared && {shared: true, flight: true, pvp: mode === 'pvp'}),
    ...(mode === true && {relay: true, flight: false}),
    ...(mode === 'clash' && {clash: true, flight: false, airspace: clashBounds}),
    damageChunks: mergeDamage(previousDamage, cuts ? {pairs:changes,cuts} : changes, shared),
    players: players.map((row, id) => shared && row === null
      ? {id, team: 0, hp: 0, name: '', vacant: true, x: 0, y: 0, z: 0}
      : unpackPlayer(row)),
    events: events.map(e => unpackRow(eventKeys, e)),
    ...(c2?.proj?.length && { projectiles: c2.proj }),
    ...(c2?.pods?.length && { dragoonPods: c2.pods })}
}

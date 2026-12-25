import { contacts, guardSide, impact, incomingHit, muzzle } from './audio-weapons.mjs'
import { collapseAudioParams } from './audio-collapse.mjs'
import { arsenal } from './arsenal.mjs'
import { blocked, groundAt } from './map.mjs'
import { MAX_DAMAGE_CHUNKS } from './destruction.mjs'
import { CANYON_SPEED_OF_SOUND, computeDopplerRatio } from './audio-canyon-worklet.mjs'

// Events contain an impact point. A muzzle should sound at the shooter;
// an explosion at the victim; incoming damage should indicate the attacker.
const level = {
  shot: .31, slash: .4, missile: .45, burst: .42, shield: .42, heal: .4,
  dash: .32, land: .28, kill: .58, hit: .38, spawn: .32, guard: .43, prime: .26
}
const fireLevel = {
  shot: .33, sidearm: .32, linked: .37, rails: .38, core: .41,
  slash: .4, backhand: .37, scythe: .44, missile: .45, remoteGun: .43, burst: .43
}

export function hearing(origin, me, camera) {
  const x = origin.x - me.x, y = origin.y - me.y, z = origin.z - me.z
  const distance = Math.hypot(x, y, z)
  const basis = camera?.matrixWorld?.elements
  const across = basis ? x * basis[0] + y * basis[1] + z * basis[2]
    : x * Math.cos(me.yaw) + z * Math.sin(me.yaw)
  const pan = Math.max(-.92, Math.min(.92, across / Math.max(1, distance)))
  const gain = 1 / (1 + (distance / 19) ** 1.8)
  return {pan, gain, distance}
}

const landing = event => event.y < -2 && groundAt(event.x, event.z) < -2 ? 'splash' : 'land'
const center = p => ({x: p.x, y: p.y + 1.6, z: p.z})
const damage = state => state?.damageChunks?.length <= MAX_DAMAGE_CHUNKS ? state.damageChunks : undefined

// A single passing turbine follows the most audible fast opponent. Pitch
// follows closing speed, so a jet already past us drops below its idle note.
export function passing(state, me, camera) {
  if (!me?.hp || !state || state.winner != null) return null
  let gain = 0, source
  for (const p of state.players) {
    if (!p?.hp || p.distant || p.team === me.team) continue
    const speed = Math.hypot(p.vx, p.vy, p.vz)
    if (speed <= 14) continue
    const distance = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z)
    if (distance >= 26) continue
    const power = Math.min(1, (speed - 14) / 38) * (1 - distance / 26) ** 1.3
    if (power > gain) {
      gain = power
      source = p
    }
  }
  if (!source) return null
  if (blocked(center(me), center(source), 0, damage(state))) return null
  const {pan, distance} = hearing(source, me, camera)
  // Physical radial velocity v_rel > 0 receding, < 0 approaching: f' = f * c / (c + v_rel), clamped 0.82..1.22.
  const invD = 1 / Math.max(2, distance)
  const vRel = ((source.x - me.x) * (source.vx - me.vx) +
    (source.y - me.y) * (source.vy - me.vy) +
    (source.z - me.z) * (source.vz - me.vz)) * invD
  return {gain, pan, pitch: computeDopplerRatio(vRel, CANYON_SPEED_OF_SOUND)}
}

// A passing beam can be close to the pilot even when its muzzle is far
// away. Test the finite ray, not its extension beyond the impact surface.
export function flyby(origin, impact, me) {
  const dx = impact.x - origin.x, dy = impact.y - origin.y - 1.6, dz = impact.z - origin.z
  const d2 = dx * dx + dy * dy + dz * dz
  if (d2 < 64) return null
  const u = ((me.x - origin.x) * dx + (me.y - origin.y) * dy + (me.z - origin.z) * dz) / d2
  if (u < .08 || u > .97) return null
  const x = origin.x + dx * u, y = origin.y + dy * u, z = origin.z + dz * u
  return Math.hypot(me.x - x, me.y - y, me.z - z) <= 4 ? {x, y, z} : null
}

export function cues(mix) {
  const due = new Map()
  let now = 0, previous = null, hand = -1, foot = 1, thunder = Infinity, lastFlash = 0
  let lastDash = -Infinity, lastContactBlocked = false
  let winding = 0, windingUntil = 0, lastRound = -1, roundSeq
  const drift = amount => 1 + amount * (Math.random() * 2 - 1)
  const collapseBest = {
    strain: { patch: '', key: '', gap: 0, gain: 0, pan: 0, pitch: 1, delay: 0 },
    yield: { patch: '', key: '', gap: 0, gain: 0, pan: 0, pitch: 1, delay: 0 },
    impact: { patch: '', key: '', gap: 0, gain: 0, pan: 0, pitch: 1, delay: 0 }
  }
  const collapseProbe = { patch: '', key: '', gap: 0, gain: 0, pitch: 1, delay: 0 }
  const collapsePhases = ['impact', 'yield', 'strain']

  function collapse(impulses, me, camera) {
    if (!impulses?.length) return
    collapseBest.strain.gain = 0
    collapseBest.yield.gain = 0
    collapseBest.impact.gain = 0
    for (let i = 0; i < impulses.length; i++) {
      const imp = impulses[i]
      const slot = collapseBest[imp?.kind]
      if (!slot) continue
      const { pan, distance } = hearing(imp, me, camera)
      const cue = collapseAudioParams(imp, distance, collapseProbe)
      if (!cue || cue.gain <= slot.gain) continue
      slot.patch = cue.patch
      slot.key = cue.key
      slot.gap = cue.gap
      slot.gain = cue.gain
      slot.pan = pan
      slot.pitch = cue.pitch
      slot.delay = cue.delay
    }
    for (let i = 0; i < collapsePhases.length; i++) {
      const slot = collapseBest[collapsePhases[i]]
      if (slot.gain <= 0) continue
      sound(slot.patch, slot.gain, slot.gap, slot.pan, slot.pitch * drift(.045), 'collapse', slot.key, slot.delay)
    }
  }

  function sound(name, gain, gap, pan = 0, pitch = 1, lane = 'ui', key = name, delay = 0, hidden = false, preview) {
    if (now < (due.get(key) ?? -1)) return
    if (mix.play(name, gain, pan, pitch, lane, delay, hidden, preview)) due.set(key, now + gap)
  }

  function feedback({strike, kill, fired}, state, me, camera) {
    if (strike) {
      const force = Math.min(1, (strike.amount ?? 40) / 120)
      const target = state.players[strike.target]
      const direction = target ? hearing(target, me, camera).pan * .35 : 0
      const shielded = !!strike.blocked
      const gain = shielded ? .39 + force * .08 : .48 + force * .12
      const sniperStrike = strike.weapon === 5 && (strike.crit || (strike.amount ?? 0) >= 170)
      const delay = 0
      const barrier = shielded && target?.shield > 0 && !target?.guard
      const pitch = shielded
        ? (barrier ? .94 : 1.04) * drift(.032)
        : strike.weapon === 1 && strike.combo === 2 ? 1.09 : drift(.038)
      if (!shielded && lastContactBlocked) due.delete('contact')
      lastContactBlocked = shielded
      sound(impact(strike), gain, .061, direction, pitch, 'contact', 'contact', delay)
      if (!shielded && strike.weapon === 5 && (strike.crit || (strike.amount ?? 0) >= 280)) {
        sound('sniperCrit', .58, .08, direction * .5, drift(.018), 'contact', 'sniperCrit', 0)
      } else if (!shielded && (strike.backCrit || strike.crit)) {
        // Layered metallic crit "dink" (zero extra bank bytes) for Back-Attack / Crit hits.
        sound('sniperCrit', .52, .055, direction * .45, 1.15 * drift(.022), 'contact', 'backCrit', 0)
      }
    }
    if (kill) {
      const victim = state.players[kill.target]
      const spatial = victim ? hearing(victim, me, camera) : { pan: 0, distance: 0 }
      sound('down', .88, .21, 0, 1, 'finish', 'down', 0)
      // Layer the prewarmed multi-stage `kill` sub-bass reactor detonation (audio-patches.mjs:95-105),
      // scaled cleanly with a generous sniper-range floor so every kill detonates with visceral weight.
      const detGain = Math.max(.44, .84 / (1 + spatial.distance / 115))
      const detDelay = Math.min(.045, spatial.distance * .00025)
      mix.killDetonation?.(detGain, spatial.pan * .72, .95 * drift(.03), detDelay)
    }
    // The tactile snap is immediate. The second, positional wave travels
    // back from the struck armour. A blocked shot never tears the hull.
    const hit = kill ?? strike
    const other = hit && state.players[hit.target]
    if (other && (kill || !strike.blocked)) {
      const {pan, distance} = hearing(other, me, camera)
      const tail = kill ? 'wreck' : hit.weapon === 1 ? 'shear' : 'spall'
      const scale = blocked(center(me), center(other), 0, damage(state)) ? .48 : 1
      const gain = (kill ? .54 : .33) * scale / (1 + distance / (kill ? 96 : 64))
      const arrival = .054 + Math.min(.112, distance * .0022)
      const light = tail === 'shear' && hit.combo === 2
      sound(tail, light ? gain * .62 : gain, .11, pan * .91, light ? 1.31 : drift(.05),
        'surface', 'surface', arrival)
    }
  }

  function hurt(event, state, me, camera) {
    if (!event) return
    const {pan} = hearing(state.players[event.id] ?? event, me, camera)
    const amount = event.amount ?? 40
    const force = Math.min(1, amount / 220)
    if (event.blocked === 2 || event.justGuard) {
      const p = guardSide(me.guard) || pan * .4
      sound('deflect', .62, .09, p, 1.18 * drift(.018), 'pilot', 'justGuard-deflect')
      sound('scopeReady', .56, .09, p * .5, 1.19 * drift(.014), 'ui', 'justGuard-bell')
    } else if (event.blocked) {
      const repeated = now < (due.get('deflect') ?? -1) + .23
      const barrier = !me.guard && me.shield > 0
      const pitch = (barrier ? .84 : .94) * drift(.05)
      sound('deflect', repeated ? .46 : .62, .115, guardSide(me.guard) || pan * .7, pitch, 'pilot')
    } else {
      const heavy = amount >= 130 || Boolean(event.crit || event.backCrit)
      const gain = Math.min(.95, .52 + force * .43 + (heavy ? .06 : 0))
      const pitch = (1.02 - force * .16 - (heavy ? .04 : 0)) * drift(.06)
      sound('hit', gain, .078, pan * .8, pitch, 'pilot')
      if (heavy) {
        sound('coreHit', Math.min(.82, .46 + force * .36), .095, pan * .6, (event.backCrit ? .82 : .88) * drift(.04), 'pilot', 'hurt-crunch', 0)
      }
    }
  }

  function local(event, state, me, camera) {
    const {type, id, target} = event
    if (type === 'gate') {
      if (event.finish) sound('won', .45, 2, 0, 1, 'result')
      else {
        const step = Math.max(0, Math.min(11, (event.index ?? 1) - 1))
        sound('gate', .31, .1, 0, 2 ** (step / 12))
      }
      return
    }
    if (type === 'ping') {
      if (state.players[id]?.team === me.team) {
        const {pan} = hearing(event, me, camera)
        sound('ping', .24, .28, pan * .68, target >= 0 ? 1.16 : 1)
      }
      return
    }
    if (type === 'emote') {
      const sameTeam = state.players[id]?.team === me.team
      const socialPvp = !!state.pvp && (event.emote === 'hello' || event.emote === 'gg' || event.emote === 'salute' || event.emote === 'thanks')
      if (sameTeam || socialPvp) {
        const {pan} = hearing(state.players[id] ?? event, me, camera)
        sound('ping', .18, .35, pan * .5, event.emote === 'gg' ? 1.25 : 1.08, 'ui', 'emote-' + id)
      }
      return
    }
    if (type === 'capture') {
      sound(state.players[id]?.team === me.team ? 'capture' : 'lost', .23, .5)
      return
    }
    if (type === 'fracture') {
      // The target is a building chunk. Its integer ID may equal a pilot ID.
      const {gain, pan, distance} = hearing(event, me, camera)
      const own = id === me.id
      if (!own && distance > 44) return
      const name = event.blocked ? 'chip' : 'breach'
      const volume = (own ? .15 + gain * .28 : gain * .31) * (event.blocked ? .68 : 1)
      sound(name, volume, event.blocked ? .11 : .24, pan, drift(.08),
        own ? 'pilot' : 'field', (own ? 'pilot-' : 'field-') + name, Math.min(.12, .002 * distance))
      return
    }
    if (type === 'justGuard') {
      if (id === me.id || target === me.id) {
        const p = guardSide(me.guard)
        sound('deflect', .44, .09, p, 1.18 * drift(.018), 'pilot', 'justGuard-deflect')
        sound('scopeReady', .48, .09, p * .5, 1.19 * drift(.014), 'ui', 'justGuard-bell')
      }
      return
    }
    if (type === 'shieldBreak' || type === 'guardBreak') {
      const victim = state.players[id] ?? state.players[target] ?? event
      const {gain, pan} = hearing(victim, me, camera)
      const localBreak = id === me.id || target === me.id
      const vol = localBreak ? .82 : Math.max(.20, gain * .50)
      sound('rupture', vol, .16, pan * .65, 1.08 * drift(.03), localBreak ? 'contact' : 'field', 'shieldBreak-' + id)
      sound('deflect', localBreak ? .76 : Math.max(.18, gain * .44), .16, pan * .72, 1.48 * drift(.04), localBreak ? 'contact' : 'field', 'shieldBreak-glass-' + id, 0)
      sound('chip', localBreak ? .68 : Math.max(.16, gain * .42), .16, pan * .75, 1.62 * drift(.05), localBreak ? 'pilot' : 'field', 'shieldBreak-shard-' + id, .022)
      if (localBreak) sound('sniperCrit', .52, .16, pan * .5, 1.32 * drift(.03), 'ui', 'shieldBreak-sparkle-' + id, .055)
      return
    }
    if (type === 'evade' || type === 'stepCut') {
      if (id === me.id || target === me.id) {
        sound('inertial', .42, .14, 0, 1.24 * drift(.04), 'pilot', 'justEvade-whoosh')
        sound('scopeZoom', .30, .14, 0, 1.35 * drift(.03), 'ui', 'justEvade-snap')
      }
      return
    }
    if (type === 'ultCharge') {
      // Layered bass-drop plasma roar using existing pre-baked voices (0 extra bank bytes!).
      const {gain, pan} = hearing(state.players[id] ?? event, me, camera)
      const isSelf = id === me.id
      const isEnemy = state.players[id]?.team !== me.team
      if (isSelf || isEnemy || gain > 0.08) {
        const vol = isSelf ? 0.56 : isEnemy ? 0.34 : gain * 0.32
        sound('overtime', vol * 0.85, 0.5, isSelf ? 0 : pan * 0.6, 0.68, isSelf ? 'pilot' : 'ui', 'ultRoar-sub')
        sound('prime8', vol * 0.72, 0.5, isSelf ? 0 : pan * 0.6, 0.88, isSelf ? 'pilot' : 'field', 'ultRoar-charge', 0.04)
        sound('charged', vol * 0.62, 0.5, isSelf ? 0 : pan * 0.4, 0.76, 'ui', 'ultRoar-chime', 0.08)
      }
      return
    }
    if (type === 'overdrive') {
      if (id === me.id) {
        sound('scopeReady', .48, .25, 0, 1.15, 'ui', 'overdrive-chime')
        sound('inertial', .44, .25, 0, 1.32, 'pilot', 'overdrive-surge', 0.02)
      } else {
        const {gain, pan} = hearing(state.players[id] ?? event, me, camera)
        if (gain > 0.1) sound('inertial', gain * 0.3, .25, pan * 0.6, 1.28, 'field', 'overdrive-' + id)
      }
      return
    }
    if (type === 'podFire') {
      const {gain, pan, distance} = hearing(event, me, camera)
      if (distance <= 90) {
        const owner = state.players[id]
        const px = event.x ?? owner?.x ?? me.x
        const py = event.y ?? owner?.y ?? me.y
        const pz = event.z ?? owner?.z ?? me.z
        const pvx = event.vx ?? owner?.vx ?? 0
        const pvy = event.vy ?? owner?.vy ?? 0
        const pvz = event.vz ?? owner?.vz ?? 0
        const d = Math.max(1, distance)
        const vRel = ((px - me.x) * (pvx - (me.vx || 0)) + (py - me.y) * (pvy - (me.vy || 0)) + (pz - me.z) * (pvz - (me.vz || 0))) / d
        const doppler = computeDopplerRatio(vRel, CANYON_SPEED_OF_SOUND)
        sound('remoteGun', id === me.id ? .22 : Math.max(.06, gain * .18), .08, pan * .85, doppler * drift(.04), id === me.id ? 'pilot' : 'field', 'podFire-' + (event.hand ?? id))
      }
      return
    }
    if (type === 'podBreak' || type === 'podExplode' || type === 'podDestroy') {
      const {gain, pan, distance} = hearing(event, me, camera)
      if (id === me.id || distance <= 120) {
        const vol = id === me.id ? .38 : Math.max(.12, gain * .38)
        sound('chip', vol, .08, pan * .8, 1.48 * drift(.05), id === me.id ? 'contact' : 'field', 'podBreak-' + (event.podId ?? id))
        sound('scopeOut', vol * .65, .08, pan * .8, .72 * drift(.04), id === me.id ? 'contact' : 'field', 'podBreak-pop-' + (event.podId ?? id))
      }
      return
    }
    if (type === 'kill') {
      if (target === me.id) sound('kill', .64, .42, 0, .84, 'pilot', 'destroyed')
      return
    }
    if (type === 'hit') return
    if (id === me.id && type === 'lower') {
      mix.stopPreview?.(event.seq)
      if (event.seq === roundSeq) {
        lastRound = -1
        roundSeq = undefined
      }
      return
    }
    if (id !== me.id || !Object.hasOwn(level, type)) return
    // Own windup cues are handled by tick() on the 'charge' lane via 'prime' + weapon.
    if (type === 'prime') return
    if (type === 'guard') {
      if (event.guard) {
        const gain = event.guard === 3 ? level.guard * 1.07 : level.guard
        sound('guard', gain, .07, guardSide(event.guard), drift(.032), 'pilot')
      }
      return
    }
    if (type === 'land') return sound(landing(event), level.land, .1, 0, drift(.065), 'pilot')
    if (type === 'dash') {
      const elapsed = now - lastDash
      lastDash = now
      if (elapsed < 1.12) {
        const motion = {x: me.x + me.vx, y: me.y + me.vy, z: me.z + me.vz}
        const {pan} = hearing(motion, me, camera)
        const recovery = Math.max(0, elapsed / 1.12)
        return sound('inertial', .19 + .095 * recovery, .1, pan * .28, drift(.11), 'pilot', 'dash')
      }
    }
    const gun = muzzle(event)
    if (!gun) return sound(type, level[type], .1, 0, drift(.065), 'pilot')
    if (type === 'shot' && event.weapon === 5 && (event.scoped || event.hand === 3)) {
      roundSeq = event.preview ? event.seq : undefined
      // Layer Strike Freedom's real stereo-housed + reflected `linked` beam rifle voice
      // (30% hotter and deeper than hip-fire) with a tight 0ms overcharged bore punch.
      sound('linked', .48, .08, 0, .94 * drift(.018), 'pilot', 'linked', 0, false, roundSeq)
      sound('sniperShot', .42, .08, 0, drift(.022), 'pilot', 'sniperShot', 0, false, roundSeq)
      return
    }
    const [name, , bias] = gun
    if (name === 'shot') hand = event.hand === 1 ? 1 : event.hand === 2 ? -1 : -hand
    const pan = name === 'shot' ? hand * .24 : name === 'slash' ? -.3 : bias
    const pitch = name === 'slash' ? .97 * drift(.05)
      : name === 'backhand' ? 1.04 * drift(.05)
      : name === 'scythe' ? .93 * drift(.05)
      : name === 'remoteGun' ? drift(.05)
      : drift(.048)
    const continued = name === 'shot' && now - lastRound < .4
    lastRound = name === 'shot' ? now : -1
    const voice = continued ? hand < 0 ? 'repeatLeft' : 'repeater' : name
    const cooldownKey = name === 'sidearm'
      ? (event.weapon === 9 ? 'sidearmR' : event.weapon === 10 ? 'sidearmL' : 'sidearm')
      : name
    roundSeq = event.preview ? event.seq : undefined
    sound(voice, fireLevel[name] ?? level[type], type === 'burst' ? .14 : .075, pan, pitch, 'pilot', cooldownKey, 0, false, roundSeq)
  }

  // Rank competing cues of the same type before reserving a field voice.
  // The first player in the server roster isn't necessarily the main threat.
  const field = new Map()
  function remote(event, state, me, camera) {
    const {type, id, target} = event
    if (!Object.hasOwn(level, type) || type === 'spawn') return
    if (type === 'hit' && (target === me.id || id === me.id)) return
    if (id === me.id || (type === 'kill' && target === me.id)) return
    if (type === 'guard' && !event.guard) return
    if (type === 'prime' && !arsenal[event.weapon]?.windup) return
    const impact = type === 'hit' || type === 'kill'
    const origin = impact ? event : state.players[id] ?? event
    if ((type === 'shot' || type === 'burst' || type === 'missile') && target !== me.id && origin.team !== me.team) {
      const closest = flyby(origin, event, me)
      if (closest) {
        const near = hearing(closest, me, camera)
        const bdx = event.x - origin.x, bdy = event.y - (origin.y + 1.6), bdz = event.z - origin.z
        const blen = Math.hypot(bdx, bdy, bdz) || 1
        const bSpd = type === 'missile' ? 42 : CANYON_SPEED_OF_SOUND * 0.28
        const vRel = ((closest.x - me.x) * (bdx / blen * bSpd - (me.vx || 0)) +
          (closest.y - me.y) * (bdy / blen * bSpd - (me.vy || 0)) +
          (closest.z - me.z) * (bdz / blen * bSpd - (me.vz || 0))) / Math.max(1, near.distance)
        sound('flyby', .27 - near.distance * .032, .22, near.pan, computeDopplerRatio(vRel, CANYON_SPEED_OF_SOUND) * drift(.03), 'pilot')
      }
    }
    if (type === 'burst' && state.players[id]?.team !== me.team) {
      // Global telegraph warning whenever an enemy activates Full Burst (Weapon 4).
      const {pan} = hearing(state.players[id] ?? event, me, camera)
      sound('overtime', .28, 1.8, pan * .55, 1.28, 'ui', 'burstAlert-a')
      sound('charged', .22, 1.8, pan * .55, .92, 'ui', 'burstAlert-b', .08)
    }
    const {pan, gain: baseGain, distance} = hearing(origin, me, camera)
    const sniperShot = type === 'shot' && event.weapon === 5 && (event.scoped || event.hand === 3)
    const gain = sniperShot ? 1 / (1 + (distance / 180) ** 1.15) : baseGain
    if (distance > (sniperShot ? 850 : impact && type === 'hit' ? 16 : 100)) return
    const threat = target === me.id && state.players[id]?.team !== me.team
    const scale = type === 'hit' ? .2 : type === 'kill' ? .57 : type === 'prime' ? .32 : threat ? .62 :
      state.players[id]?.team === me.team ? .24 : (sniperShot ? .52 : .38)
    const volume = gain * level[type] * scale
    const rank = volume + (threat ? .4 : 0)
    const threshold = threat ? .008 : sniperShot ? .006 : type === 'hit' ? .052 : type === 'kill' ? .018 : .032
    const fieldKey = type === 'shot'
      ? (sniperShot ? 'sniperShot' : event.weapon === 7 ? 'rails' : event.weapon === 8 ? 'core' : 'shot')
      : type
    if (threat) {
      for (const [k, existing] of field) {
        if (!existing.threat && existing.type === type) field.delete(k)
      }
    } else if (type === 'shot') {
      for (const existing of field.values()) {
        if (existing.threat && existing.type === type) return
      }
    }
    if (volume < threshold || field.get(fieldKey)?.rank >= rank) return
    const pitch = drift(.09) * (1 - Math.min(.22, distance * (sniperShot ? .00025 : .003)))
    const gap = type === 'burst' ? .13 : type === 'shot' ? .054 : .09
    const name = sniperShot ? 'sniperShot'
      : type === 'prime' ? ('prime' + event.weapon)
      : type === 'land' ? landing(event)
      : muzzle(event)?.[0] ?? (event.blocked ? 'deflect' : type)
    const emitter = !threat && (muzzle(event) || type === 'prime') ? origin : null
    field.set(fieldKey, {type, name, rank, volume, gap, pan, pitch, threat, emitter, delay: threat ? 0 : distance * .0014})
  }

  function status(state, me) {
    if (previous && previous.time > state.time + .1) previous = null
    if (!previous || previous.id !== me.id) {
      due.clear()
      lastDash = -Infinity
      lastRound = -1
      lastContactBlocked = false
      if (me.hp > 0 && state.winner == null) sound('spawn', .31, .55, 0, 1, 'pilot')
    } else if (me.hp > 0 && state.winner == null) {
      // The flight solver has no jump event. Re-arm from the previous
      // velocity so holding climb and delayed snapshots cannot retrigger it.
      const elapsed = state.time - previous.time
      if (previous.alive && elapsed > 0 && elapsed < .15 &&
        me.vy > 12 && previous.vy < 8 && me.vy - previous.vy > 9 &&
        (!me.dashing || previous.dashing)) {
        const warm = now < (due.get('lift') ?? -Infinity) + 1.03
        const volume = me.dashing ? .148 : warm ? .178 : .212
        sound('lift', volume, .25, 0, warm ? 1.064 : 1, 'pilot')
      }
      if (me.sp >= 100 && previous.sp < 100) sound('charged', .24, .8)
      if (me.weapon !== previous.weapon) sound('equip', .22, .072, 0, 1 + me.weapon * .054)
      if ((me.mobilityMode ?? 0) !== (previous.mobilityMode ?? 0)) {
        const toWol = (me.mobilityMode ?? 0) === 1
        if (toWol) {
          sound('scopeZoom', .28, .18, 0, 1.38, 'ui', 'modeShift-unlock')
          sound('lift', .32, .18, 0, 1.18, 'pilot', 'modeShift-eject', .03)
          sound('inertial', .38, .18, 0, 1.32, 'pilot', 'modeShift-wol', .28)
        } else {
          sound('inertial', .26, .18, 0, 0.84, 'pilot', 'modeShift-retract')
          sound('lift', .22, .18, 0, 0.92, 'pilot', 'modeShift-brake', .16)
          sound('scopeZoom', .28, .18, 0, 0.82, 'ui', 'modeShift-dock', .42)
        }
      }
      if (me.target >= 0 && me.target !== previous.target) sound('lock', .19, .32)
      if (me.hp < me.maxHp * .21) sound('critical', .22, 1.49, 0, 1, 'pilot')
      const maxAmmo = me.maxAmmo ?? 12
      if (Number.isFinite(me.ammo) && Number.isFinite(previous.ammo) &&
        me.ammo >= maxAmmo && previous.ammo < maxAmmo) {
        sound('scopeTick', .19, .35, 0, 1.42, 'ui', 'reloadComplete')
      } else if (!me.weaponOverheated && previous.weaponOverheated) {
        sound('scopeTick', .22, .35, 0, 1.32, 'ui', 'reloadComplete')
      }
    }
    if (state.winner == null && me.hp > 0 && me.y === 0 && !me.dashing &&
      Math.hypot(me.vx, me.vz) > 4 && now >= (due.get('step') ?? -1) &&
      groundAt(me.x, me.z) === 0) {
      foot *= -1
      sound('step', .115, .255, foot * .24, drift(.074), 'pilot')
    }
    if (state.winner == null && me.hp > 0 && me.wallSkidScrape > 0.05 && now >= (due.get('wallSkid') ?? -1)) {
      sound('chip', Math.min(.34, .12 + me.wallSkidScrape * .22), .14, 0, .78 * drift(.08), 'pilot', 'wallSkid')
    }
    if (state.overtime && !previous?.overtime) sound('overtime', .31, 1)
    if (state.winner != null && previous?.winner == null) {
      const outcome = state.winner === me.team ? 'won' : state.winner < 0 ? 'draw' : 'defeated'
      sound(outcome, .45, 2, 0, 1, 'result')
    }
    // The local simulation mutates player objects in place. Remember values.
    previous = {
      alive: me.hp > 0, dashing: me.dashing, vy: me.vy,
      id: me.id, time: state.time, target: me.target, weapon: me.weapon,
      guard: me.guard || 0, mobilityMode: me.mobilityMode ?? 0,
      ammo: me.ammo, weaponOverheated: Boolean(me.weaponOverheated),
      sp: me.sp, overtime: state.overtime, winner: state.winner
    }
  }

  return (state, events, me, dt, t, camera, weather, inside = false, scopeCues = null, collapseImpulses = null) => {
    mix.listener?.(me, camera, damage(state), inside)
    const time = Number.isFinite(t) ? t : now + dt
    if (time < now) {
      due.clear()
      lastDash = -Infinity
      lastContactBlocked = false
      thunder = Infinity
    }
    now = time
    if (scopeCues) {
      if (scopeCues.scopeIn) sound('scopeIn', .28, .08, 0, 1, 'ui', 'scopeIn')
      if (scopeCues.scopeOut) sound('scopeOut', .22, .08, 0, 1, 'ui', 'scopeOut')
      if (scopeCues.zoomChanged) sound('scopeZoom', .24, .05, 0, scopeCues.zoomPitch || 1, 'ui', 'scopeZoom')
      if (scopeCues.tick50) sound('scopeTick', .22, .08, 0, 1.0, 'ui', 'scopeTick50')
      if (scopeCues.tick75) sound('scopeTick', .26, .08, 0, 1.24, 'ui', 'scopeTick75')
      if (scopeCues.ready100) sound('scopeReady', .38, .15, 0, 1.0, 'ui', 'scopeReady')
      mix.scopeHum?.(Boolean(scopeCues.active && me?.hp > 0 && state?.winner == null), scopeCues.charge || 0)
    } else {
      mix.scopeHum?.(false, 0)
    }
    if (now >= (due.get('air') ?? -1)) {
      mix.ambience(state?.winner != null ? null : me, now, weather, passing(state, me, camera), damage(state))
      due.set('air', now + .032)
    }
    const armed = state && state.winner == null && me?.hp > 0 && !me.stow && !me.guard
    if (winding && (!armed || me.weapon !== winding || time >= windingUntil)) {
      mix.stopCharge()
      winding = 0
    }
    const flash = weather?.lightning ?? 0
    if (flash > .2 && lastFlash <= .2 && thunder === Infinity) thunder = now + .35 + Math.random() * .54
    lastFlash = flash
    if (now >= thunder) {
      sound('thunder', .42, 3, Math.random() - .5, drift(.14), 'field')
      thunder = Infinity
    }
    if (!state || !me) {
      previous = null
      return
    }
    status(state, me)
    collapse(collapseImpulses, me, camera)
    if (!events?.length) return
    const volley = contacts(events, me.id)
    if (winding && (volley.fired || events.some(e =>
      e.type === 'lower' && e.id === me.id && e.weapon === winding))) {
      mix.stopCharge()
      winding = 0
    }
    if (armed && !volley.fired && !winding && arsenal[me.weapon]?.windup &&
      events.some(e => e.id === me.id && e.type === 'prime' && e.weapon === me.weapon)) {
      winding = me.weapon
      windingUntil = now + arsenal[winding].windup
      sound('prime' + winding, winding === 1 ? .15 : .22, .064, 0, 1, 'charge')
    }
    for (const event of events) local(event, state, me, camera)
    hurt(incomingHit(events, me.id), state, me, camera)
    feedback(volley, state, me, camera)
    field.clear()
    for (const event of events) remote(event, state, me, camera)
    for (const [type, cue] of field) {
      const key = (cue.threat ? 'incoming-' : 'remote-') + type
      // At most one ray for each ranked muzzle type, never per pellet.
      const hidden = cue.emitter && blocked(center(me), center(cue.emitter), 0, damage(state))
      const volume = cue.volume * (hidden ? .35 : 1)
      sound(cue.name, volume, cue.gap, cue.pan, cue.pitch, cue.threat ? 'incoming' : 'field', key, cue.delay, hidden)
    }
  }
}

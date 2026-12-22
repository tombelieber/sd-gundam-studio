import {flightTick} from './network-wire.mjs'
import {ammoSlotOf, arsenal} from './arsenal.mjs'
import {SNIPER_SCOPED_RECOVERY} from './sniper-scope.mjs'
import {pressType, recovery, selectShot, ticks} from './shot-timing.mjs'
import {shotView} from './shot-view.mjs'

const GLOBAL_CADENCE_SEC = 0.12

// One instance per online seat. Times are monotonic milliseconds. Only a
// successfully sent rising edge may start a cue. Held repeats, all charged
// releases, movement, resources and damage remain server-driven.
export function shotResponse(id) {
  let step
  const pending = [], lowers = [], seen = new WeakSet()
  const readyAtByWeapon = new Float64Array(11)
  let pilot, received = -Infinity, down = false, globalReadyAt = 0, nextHand = 1
  let combo = 0, chainUntil = 0, chargingUntil = 0, lastScopedAt = -Infinity, time = -1, closed = false

  function lower(r) {
    if (r.shown && !r.cancelled) lowers.push({type: 'lower', seq: r.seq, weapon: r.weapon})
    r.cancelled = true
  }

  function clear() {
    pending.length = lowers.length = 0
    // Preserve a held trigger across death. A newly live pilot must
    // release it before another cosmetic edge can begin.
    readyAtByWeapon.fill(0)
    globalReadyAt = chainUntil = chargingUntil = combo = 0
    lastScopedAt = -Infinity
    nextHand = 1
  }

  function suspend() {
    down = false
    received = -Infinity
    for (const r of pending) lower(r)
  }

  function sent(seq, sample, now = performance.now()) {
    if (closed || !Number.isSafeInteger(seq) || seq < 1) return
    const input = sample.intent ?? sample
    if (pilot?.hp && (input.weapon ?? pilot.weapon) === 5 && input.lock && !input.guard && !input.stow && !pilot.dashing) {
      lastScopedAt = now
    }
    const edge = !!input.fire && !down
    down = !!input.fire
    if (input.guard || input.stow) {
      chargingUntil = 0
      for (const r of pending) if (r.type === 'prime') lower(r)
    }
    if (input.weapon === 5 && input.lock && !input.guard && !input.stow) {
      lastScopedAt = now
    }
    const reqWeapon = (input.guard === 1 || input.guard === 2) ? (8 + input.guard) : input.weapon
    const weaponReadyAt = Number.isInteger(reqWeapon) && reqWeapon >= 1 && reqWeapon <= 10 ? readyAtByWeapon[reqWeapon] : 0
    if (!edge || !pilot?.hp || now - received > 300 || now < globalReadyAt || now < weaponReadyAt ||
        now < chargingUntil || pending.length >= 6) return

    const reqSlot = Number.isInteger(reqWeapon) ? ammoSlotOf(reqWeapon) : 0
    const globalCadenceMs = ticks(GLOBAL_CADENCE_SEC, step)
    let reserved = 0, hand = nextHand
    for (const r of pending) {
      if (r.cancelled) continue
      const cd = r.scoped ? ticks(SNIPER_SCOPED_RECOVERY, step) : recovery(r.weapon, r.combo, step)
      const waitMs = r.weapon === reqWeapon ? cd : globalCadenceMs
      if (r.type === 'prime' || now - r.at < waitMs) return
      if (ammoSlotOf(r.weapon) === reqSlot) reserved += r.cost ?? arsenal[r.weapon].cost
      if (r.weapon === 2) hand = 3 - r.hand
    }
    const weapon = selectShot(pilot, input, reserved)
    if (!weapon || (weapon === 3 && pending.some(r => r.weapon === 3))) return
    // Mirror sim-combat.mjs quick-scope grace (120ms) and allow dash-quickscopes.
    const scopedSnipe = weapon === 5 && !input.guard && !input.stow &&
      (!!input.lock || (now - lastScopedAt <= 120 && now >= lastScopedAt))
    const type = scopedSnipe ? 'shot' : pressType(weapon, pilot.role)
    const cost = weapon === 2 && input.twinSalvoMode ? 2 : arsenal[weapon].cost
    pending.push({
      seq, weapon, type, cost, at: now, guard: input.guard || 0, scoped: scopedSnipe,
      hand: scopedSnipe ? 3 : weapon === 2 ? hand : weapon >= 9 ? weapon - 8 : undefined,
      combo: weapon === 1 ? (now < chainUntil ? combo % 3 + 1 : 1) : undefined,
      shown: false, accepted: false, cancelled: false
    })
  }

  function receive(frame, ack, now = performance.now()) {
    if (closed) return
    step = frame.shared ? flightTick : undefined
    const p = frame.players[id]
    if (!p || time > frame.time ||
        pilot && p.hp && (p.deaths !== pilot.deaths || p.role !== pilot.role || !pilot.hp) ||
        frame.events.some(e => e.id === id && e.type === 'spawn')) clear()
    received = now
    time = frame.time
    pilot = frame.winner == null ? p : null
    if (!p) return

    const globalCadenceMs = ticks(GLOBAL_CADENCE_SEC, step)
    for (const event of frame.events) {
      if (event.id !== id) continue
      const {type, weapon} = event
      if (type === 'heal' || type === 'shield' || type === 'overdrive' || type === 'ultCharge') {
        const w = type === 'ultCharge' ? 4 : 3
        const r = pending.find(row => row.weapon === w && row.type === type &&
          (event.fireSeq != null ? row.seq === event.fireSeq : row.seq <= ack))
        if (r) {
          if (r.shown) seen.add(event)
          r.accepted = true
          r.released = true
        }
        readyAtByWeapon[w] = Math.max(readyAtByWeapon[w], now + recovery(w, undefined, step))
        globalReadyAt = Math.max(globalReadyAt, now + globalCadenceMs)
        continue
      }
      if (!arsenal[weapon] || !['shot', 'missile', 'burst', 'slash', 'prime', 'dragoon'].includes(type)) continue
      const prime = type === 'prime'
      // Older room versions acknowledge whole input batches. New rooms
      // identify the originating press even when a held aim was coalesced.
      const r = pending.find(row => row.weapon === weapon &&
        (event.fireSeq != null ? row.seq === event.fireSeq : row.seq <= ack))
      if (r && type === r.type && (r.shown || prime && r.cancelled)) seen.add(event)
      if (r) {
        r.accepted = true
        if (!prime) r.released = true
      }
      // Automatic fire can already be charging when a fresh click
      // arrives. A weapon swap alone cannot interrupt a committed prime.
      if (prime) {
        chargingUntil = now + ticks(arsenal[weapon].windup, step) + 160
        continue
      }
      chargingUntil = 0
      const scopedEvent = weapon === 5 && (r?.scoped || event.scoped || event.hand === 3)
      const windupMs = scopedEvent ? 0 : ticks(arsenal[weapon].windup, step)
      const recoveryMs = scopedEvent ? ticks(SNIPER_SCOPED_RECOVERY, step) : recovery(weapon, event.combo, step)
      const at = r ? Math.min(now, r.at + windupMs) : now
      readyAtByWeapon[weapon] = Math.max(readyAtByWeapon[weapon], at + recoveryMs)
      globalReadyAt = Math.max(globalReadyAt, at + globalCadenceMs)
      if (weapon === 2 && event.hand) nextHand = 3 - event.hand
      if (type === 'slash') {
        combo = event.combo
        chainUntil = at + 750
      }
    }

    // A lethal trade can contain the last shot. Match it before dropping
    // the life so its sound and recoil cannot play a second time.
    if (!pilot?.hp) return clear()
    if (p.guard || p.stow) chargingUntil = 0

    // Keep the row through the whole snapshot: a salvo can have multiple
    // targets. A processed tap without an event was rejected by the server.
    for (let i = pending.length - 1; i >= 0; i--) {
      const r = pending[i]
      if (r.released) pending.splice(i, 1)
      else if ((!r.accepted && ack >= r.seq) || (r.accepted && (p.guard || p.stow || p.weapon !== r.weapon))) {
        lower(r)
        pending.splice(i, 1)
      }
    }
  }

  function sample(state, events, now = performance.now()) {
    if (closed) return
    if (!pending.length && !lowers.length && !events.length) return
    const previews = lowers.splice(0)
    let stance
    for (let i = pending.length - 1; i >= 0; i--) {
      const r = pending[i]
      if (!r.shown && !r.accepted && now - r.at > 140) {
        pending.splice(i, 1)
        continue
      }
      if (now - r.at > 1200 || now - received > 300) {
        lower(r)
        // Keep only the spent receipt through the network clock's cutoff.
        if (now - r.at > 1500) pending.splice(i, 1)
        continue
      }
      if (r.cancelled) continue
      stance ??= r
      if (!r.shown && !r.accepted) {
        r.shown = true
        previews.push(r)
      }
    }
    if (lowers.length) previews.push(...lowers.splice(0))
    return shotView(state, id, events, previews, seen, stance)
  }

  function close() {
    closed = true
    clear()
    pilot = null
  }

  return {sent, receive, sample, suspend, close}
}

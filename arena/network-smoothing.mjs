import {blocked} from './map.mjs'
import {relayAt} from './relay.mjs'
import {displace, move} from './sim-flight.mjs'
import {tick} from './network-wire.mjs'

const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const mix = (a, b, k) => a + (b - a) * k
const position = (a, b, k) => ({
  x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k)
})
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const replaced = (a, b) => a.bot !== b.bot || a.name !== b.name || a.deaths !== b.deaths ||
  a.id !== b.id || a.role !== b.role || a.hp <= 0 || b.hp <= 0

function remote(p, a, b, fraction) {
  if (replaced(a, p) || replaced(b, p) || distance(a, b) > 6) return p
  const turn = b.yaw - a.yaw
  return {
    ...p, ...position(a, b, fraction),
    yaw: a.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction,
    pitch: mix(a.pitch, b.pitch, fraction)
  }
}

function atTime(history, t) {
  let i = history.length - 1
  while (i > 0 && history[i].time > t) i--
  const a = history[i], b = history[i + 1]
  if (!b || t <= a.time) return a
  return position(a, b, (t - a.time) / (b.time - a.time))
}

// Reuse the simulation's rigid-body controller for the local suit only.
// Compare each response with our pose when that command was sent. Otherwise
// every round trip would drag a cruising player several metres backwards.
function predictor() {
  let local, base, clock = 0, error
  const history = []
  function reset(p) {
    history.length = 0
    local = {...p}
    error = {x: 0, y: 0, z: 0}
  }

  function reconcile(p, lag) {
    // A server snapshot already includes one step of this command.
    // At low latency its end can even be ahead of the last rendered pose.
    const delta = tick - clamp(lag, 0, .45)
    const estimate = delta <= 0 ? atTime(history, clock + delta) : {
      x: local.x + local.vx * delta,
      y: local.y + local.vy * delta,
      z: local.z + local.vz * delta
    }
    if (distance(estimate, p) > 4) return reset(p)
    error = {x: p.x - estimate.x, y: p.y - estimate.y, z: p.z - estimate.z}
    local.boost = p.boost
    local.guard = p.guard
  }

  function correct(dt, damageChunks, airspace) {
    const k = 1 - Math.exp(-dt * 16)
    const x = error.x * k, y = error.y * k, z = error.z * k
    if (Math.hypot(x, y, z) < .0001) return
    displace(local, x, z, y, damageChunks, airspace)
    // Account for the correction in samples that may receive delayed acks.
    for (const sample of history) {
      sample.x += x
      sample.y += y
      sample.z += z
    }
    error.x -= x
    error.y -= y
    error.z -= z
  }

  return (frame, p, input, dt, stale) => {
    if (!local || !history.length || replaced(local, p) || stale) reset(p)
    else if (base !== frame) reconcile(p, (frame.rtt || 0) / 1000)
    base = frame
    if (!p.hp || stale || !input) return p
    correct(dt, frame.damageChunks, frame.airspace)
    const steps = Math.ceil(dt / tick)
    for (let i = 0; i < steps; i++) move(local, input, dt / steps, false, frame.damageChunks, frame.airspace)
    clock += dt
    // Bound history by elapsed time as well as count. At 240 Hz a raw
    // 64-pose ring would lose the origin of a 320 ms acknowledgement.
    const sample = {time: clock, x: local.x, y: local.y, z: local.z}
    const n = history.length
    if (n > 1 && clock - history[n - 2].time < 1 / 60) history[n - 1] = sample
    else history.push(sample)
    while (history.length > 64 || history[0].time < clock - .55) history.shift()
    const {x, y, z, vx, vy, vz, dashing} = local
    const aiming = p.target >= 0 && input.lock
    return {
      ...p, x, y, z, vx, vy, vz, dashing,
      yaw: aiming ? p.yaw : input.yaw ?? p.yaw,
      pitch: aiming ? p.pitch : input.pitch ?? p.pitch
    }
  }
}

// Smooth transforms, never scores, damage, cooldowns or input authority.
// The caller consumes events once on receipt, not once per rendered frame.
export function smoother() {
  const frames = []
  const spawns = new Map()
  let latest, cursor, age, predict
  // Keep the regular playout cursor as a fallback. An early presentation
  // is always bracketed by real snapshots and leaves a reserve of
  // motion, even on the first unexpectedly late packet.
  let receipt, offset, regular = 0, lead = 0
  const segments = new Map()
  // Only draw a path between actual poses. A corner, thin wall or a
  // freshly opened barrier can split a segment even when its ends fit.
  function clearSegment(a, b, damageChunks) {
    const cached = segments.get(b.id)
    if (cached?.from === a && cached.to === b) return cached.clear
    const from = {x: a.x, y: a.y + 1.6, z: a.z}
    const to = {x: b.x, y: b.y + 1.6, z: b.z}
    const clear = !blocked(from, to, .92, damageChunks)
    segments.set(b.id, {from: a, to: b, clear})
    return clear
  }
  function push(state, at = performance.now()) {
    if (!latest || state.time < latest.time || !!state.relay !== !!latest.relay || !!state.clash !== !!latest.clash) {
      frames.length = 0
      spawns.clear()
      segments.clear()
      cursor = state.time - 1.5 * tick
      predict = predictor()
      regular = lead = 0
      offset = at / 1000 - state.time
    } else {
      const advance = state.time - latest.time
      const elapsed = (at - receipt) / 1000
      const jitter = Math.abs(elapsed - advance)
      // A growing queue can add a few milliseconds to every interval.
      // Compare clock differences only. Client and server epochs differ.
      const delta = at / 1000 - state.time
      offset = Math.min(delta, offset + .002 * elapsed)
      const clean = Math.abs(advance - tick) < .002 && jitter <= .006 && delta - offset <= .008
      regular = clean ? Math.min(30, regular + 1) : 0
    }
    receipt = at
    // Several snapshots may arrive before the next render. Keep the spawn
    // heading so input from the previous life cannot override it on screen.
    if (state.relay || state.clash) for (const e of state.events) {
      if (e.type !== 'spawn') continue
      if (state.clash) {
        const pilot = state.players[e.id]
        if (pilot) spawns.set(e.id, {yaw: pilot.yaw, pitch: pilot.pitch})
      } else {
        const {zone} = relayAt(state.time)
        spawns.set(e.id, {yaw: Math.atan2(zone.x - e.x, e.z - zone.z), pitch: 0})
      }
    }
    age = 0
    latest = state
    frames.push(state)
    if (frames.length > 8) frames.shift()
  }

  function sample(dt, input, id) {
    if (!latest) return null
    if (latest.winner !== null) return {...latest, events: []}
    age += dt
    const target = latest.time - 1.5 * tick
    const rate = clamp(1 + (target - cursor) * 4, .9, 1.1)
    cursor = clamp(cursor + dt * rate, frames[0].time, latest.time)
    while (frames.length > 2 && frames[1].time <= cursor) frames.shift()
    if (dt > .020 || age > .055) regular = 0
    // Only live seats have a known local observer. Keep a larger
    // reserve for unsynchronised views and never run out before the
    // ordinary playout cursor, even if the following packet stalls.
    const observer = latest.players[id]
    const seated = observer?.bot === false && observer.id === id
    const desired = regular >= 30 ? (seated ? .018 : .008) : 0
    const slew = desired > lead ? 1.1 - rate : rate - .9
    const adjust = Math.min(.04, slew) * dt
    const budget = (latest.time - cursor) * (seated ? .7 : .5)
    lead = Math.min(budget, lead + clamp(desired - lead, -adjust, adjust))
    const display = cursor + lead
    let i = 0
    while (i + 2 < frames.length && frames[i + 1].time <= display) i++
    const a = frames[i], b = frames[i + 1] ?? a
    const k = b.time <= a.time ? 1 : clamp((display - a.time) / (b.time - a.time), 0, 1)
    const heading = spawns.get(id)
    spawns.clear()
    const players = latest.players.map((p, i) => {
      if (p.id !== id) {
        const from = a.players[i], to = b.players[i]
        let fraction = k
        if (seated && k > 0 && k < 1 && distance(from, to) > .001 &&
            !clearSegment(from, to, a.damageChunks)) fraction = 1
        return remote(p, from, to, fraction)
      }
      if (heading && p.hp) {
        return predict(latest, {...p, ...heading}, null, dt, true)
      }
      return predict(latest, p, input, dt, age > .3 || dt > .16)
    })
    const view = {...latest, players, events: []}
    if (age > .3 && view.shotMs != null) view.shotMs = null
    return view
  }
  return {push, sample}
}

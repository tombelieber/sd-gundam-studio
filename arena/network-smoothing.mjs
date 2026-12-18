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

  function correct(dt, damageChunks) {
    const k = 1 - Math.exp(-dt * 16)
    const x = error.x * k, y = error.y * k, z = error.z * k
    if (Math.hypot(x, y, z) < .0001) return
    displace(local, x, z, y, damageChunks)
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
    correct(dt, frame.damageChunks)
    const steps = Math.ceil(dt / tick)
    for (let i = 0; i < steps; i++) move(local, input, dt / steps, false, frame.damageChunks)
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
  // is always bracketed by real snapshots and consumes at most 50% of
  // the remaining motion, even on the first unexpectedly late packet.
  let receipt, offset, regular = 0, lead = 0
  function push(state, at = performance.now()) {
    if (!latest || state.time < latest.time || !!state.relay !== !!latest.relay) {
      frames.length = 0
      spawns.clear()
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
    if (state.relay) for (const e of state.events) {
      if (e.type !== 'spawn') continue
      const {zone} = relayAt(state.time)
      spawns.set(e.id, Math.atan2(zone.x - e.x, e.z - zone.z))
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
    const desired = regular >= 30 ? .008 : 0
    const slew = desired > lead ? 1.1 - rate : rate - .9
    const adjust = Math.min(.04, slew) * dt
    lead = Math.min((latest.time - cursor) * .5, lead + clamp(desired - lead, -adjust, adjust))
    const display = cursor + lead
    let i = 0
    while (i + 2 < frames.length && frames[i + 1].time <= display) i++
    const a = frames[i], b = frames[i + 1] ?? a
    const k = a === b ? 1 : clamp((display - a.time) / (b.time - a.time), 0, 1)
    const spawnYaw = spawns.get(id)
    spawns.clear()
    const players = latest.players.map((p, i) => {
      if (p.id !== id) return remote(p, a.players[i], b.players[i], k)
      if (spawnYaw !== undefined && p.hp) {
        return predict(latest, {...p, yaw: spawnYaw, pitch: 0}, null, dt, true)
      }
      return predict(latest, p, input, dt, age > .3 || dt > .16)
    })
    const view = {...latest, players, events: []}
    if (age > .3 && view.shotMs != null) view.shotMs = null
    return view
  }
  return {push, sample}
}

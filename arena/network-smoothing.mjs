import {blocked} from './map.mjs'
import {relayAt} from './relay.mjs'
import {displace, move} from './sim-flight.mjs'
import {tick as matchTick, flightTick} from './network-wire.mjs'
import {INTERP_LINEAR, STATE_FLAG_SKIP, createStateSlab, isWasmSimdActive} from './wasm-accel.mjs'

const WASM_CALLS_KEY = Symbol.for('sdg.arena.wasmCalls')
const SIMD_INTERP_THRESHOLD = 4
const bumpWasmCalls = () => { globalThis[WASM_CALLS_KEY] = (globalThis[WASM_CALLS_KEY] || 0) + 1 }

const clamp = (x, a, b) => Math.max(a, Math.min(b, x))
const mix = (a, b, k) => a + (b - a) * k
const position = (a, b, k) => ({
  x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), z: mix(a.z, b.z, k)
})
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
const replaced = (a, b) => a.bot !== b.bot || a.name !== b.name || a.deaths !== b.deaths ||
  a.id !== b.id || a.role !== b.role || a.hp <= 0 || b.hp <= 0

function remoteInto(out, p, a, b, fraction, maxJump = 6) {
  if (replaced(a, p) || replaced(b, p) || distance(a, b) > maxJump) return p
  const turn = b.yaw - a.yaw
  if (out) {
    Object.assign(out, p)
    out.x = mix(a.x, b.x, fraction)
    out.y = mix(a.y, b.y, fraction)
    out.z = mix(a.z, b.z, fraction)
    out.yaw = a.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction
    out.pitch = mix(a.pitch, b.pitch, fraction)
    return out
  }
  return {
    ...p, ...position(a, b, fraction),
    yaw: a.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * fraction,
    pitch: mix(a.pitch, b.pitch, fraction)
  }
}

const HIST_CAP = 64
const HIST_MASK = HIST_CAP - 1
const HARD_TELEPORT_DIST = 36
const STALE_RESET_AGE = 2.0
const STALE_RESET_DT = 0.5
const VISUAL_ERROR_DECAY_RATE = 15.4 // ~45ms half-life exponential damper

function predictor(tick) {
  let local, base, clock = 0, errX = 0, errY = 0, errZ = 0
  let head = 0, count = 0
  const hTime = new Float64Array(HIST_CAP)
  const hX = new Float64Array(HIST_CAP)
  const hY = new Float64Array(HIST_CAP)
  const hZ = new Float64Array(HIST_CAP)
  const cmdRing = Array.from({length: HIST_CAP}, () => ({
    seq: 0, dt: 0,
    input: {mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, boost: false, dive: false}
  }))
  let cmdHead = 0, cmdCount = 0
  const est = {x: 0, y: 0, z: 0}

  function atTime(t) {
    let i = count - 1
    while (i > 0 && hTime[(head + i) & HIST_MASK] > t) i--
    const aIdx = (head + i) & HIST_MASK
    if (i + 1 >= count || t <= hTime[aIdx]) {
      est.x = hX[aIdx]; est.y = hY[aIdx]; est.z = hZ[aIdx]
      return est
    }
    const bIdx = (head + i + 1) & HIST_MASK
    const k = (t - hTime[aIdx]) / (hTime[bIdx] - hTime[aIdx])
    est.x = mix(hX[aIdx], hX[bIdx], k)
    est.y = mix(hY[aIdx], hY[bIdx], k)
    est.z = mix(hZ[aIdx], hZ[bIdx], k)
    return est
  }

  function reset(p) {
    head = count = 0
    cmdHead = cmdCount = 0
    local = {...p}
    errX = errY = errZ = 0
  }

  function reconcile(frame, p, lag) {
    // Prefer exact ack-based input replay when both frame.ack and seq-tagged inputs exist.
    const ack = Number.isSafeInteger(frame.ack) ? frame.ack : null
    if (ack !== null && cmdCount > 0) {
      let dropped = false
      while (cmdCount > 0 && cmdRing[cmdHead].seq <= ack) {
        cmdHead = (cmdHead + 1) & HIST_MASK
        cmdCount--
        dropped = true
      }
      if (dropped || cmdCount > 0) {
        const replayed = {...p}
        const flight = !!frame.flight
        for (let i = 0; i < cmdCount; i++) {
          const entry = cmdRing[(cmdHead + i) & HIST_MASK]
          const steps = Math.ceil(entry.dt / tick)
          for (let s = 0; s < steps; s++) {
            move(replayed, entry.input, entry.dt / steps, flight, frame.damageChunks, frame.airspace)
          }
        }
        if (frame.reset === true || distance(replayed, local) > HARD_TELEPORT_DIST) return reset(p)
        errX = replayed.x - local.x
        errY = replayed.y - local.y
        errZ = replayed.z - local.z
        local.boost = replayed.boost
        local.guard = replayed.guard
        return
      }
    }
    // Fallback RTT wall-clock lookup for legacy frames without per-command seq/ack.
    const delta = tick - clamp(lag, 0, .45)
    let estimate
    if (delta <= 0) {
      estimate = atTime(clock + delta)
    } else {
      est.x = local.x + local.vx * delta
      est.y = local.y + local.vy * delta
      est.z = local.z + local.vz * delta
      estimate = est
    }
    if (frame.reset === true || distance(estimate, p) > HARD_TELEPORT_DIST) return reset(p)
    errX = p.x - estimate.x
    errY = p.y - estimate.y
    errZ = p.z - estimate.z
    local.boost = p.boost
    local.guard = p.guard
  }

  function correct(dt, damageChunks, airspace) {
    const k = 1 - Math.exp(-dt * VISUAL_ERROR_DECAY_RATE)
    let x = errX * k, y = errY * k, z = errZ * k
    const mag = Math.hypot(x, y, z)
    if (mag < .0001) return
    if (mag > 1.2) {
      const s = 1.2 / mag
      x *= s; y *= s; z *= s
    }
    const prevX = local.x, prevY = local.y, prevZ = local.z
    displace(local, x, z, y, damageChunks, airspace)
    if (Math.abs((local.y - prevY) - y) > 1.5) {
      local.x = prevX; local.y = prevY; local.z = prevZ
      return
    }
    // Account for the correction in samples that may receive delayed acks.
    for (let i = 0; i < count; i++) {
      const idx = (head + i) & HIST_MASK
      hX[idx] += x
      hY[idx] += y
      hZ[idx] += z
    }
    errX -= x
    errY -= y
    errZ -= z
  }

  return (frame, p, input, dt, stale) => {
    if (!local || !count || replaced(local, p) || stale) reset(p)
    else if (base !== frame) reconcile(frame, p, (frame.rtt || 0) / 1000)
    base = frame
    if (!p.hp || stale || !input) return p
    correct(dt, frame.damageChunks, frame.airspace)
    const steps = Math.ceil(dt / tick)
    for (let i = 0; i < steps; i++) move(local, input, dt / steps, !!frame.flight, frame.damageChunks, frame.airspace)
    if (Number.isSafeInteger(input.seq)) {
      if (cmdCount === HIST_CAP) {
        cmdHead = (cmdHead + 1) & HIST_MASK
        cmdCount--
      }
      const slot = cmdRing[(cmdHead + cmdCount) & HIST_MASK]
      slot.seq = input.seq
      slot.dt = dt
      const inp = slot.input
      inp.mx = input.mx
      inp.mz = input.mz
      inp.yaw = input.yaw
      inp.pitch = input.pitch
      inp.jump = !!input.jump
      inp.boost = !!input.boost
      inp.dive = !!input.dive
      cmdCount++
    }
    clock += dt
    // Bound history by elapsed time as well as count. At 240 Hz a raw
    // 64-pose ring would lose the origin of a 320 ms acknowledgement.
    let writeIdx
    if (count > 1 && clock - hTime[(head + count - 2) & HIST_MASK] < 1 / 60) {
      writeIdx = (head + count - 1) & HIST_MASK
    } else {
      if (count === HIST_CAP) {
        head = (head + 1) & HIST_MASK
        count--
      }
      writeIdx = (head + count) & HIST_MASK
      count++
    }
    hTime[writeIdx] = clock
    hX[writeIdx] = local.x
    hY[writeIdx] = local.y
    hZ[writeIdx] = local.z
    while (count > 0 && hTime[head] < clock - .55) {
      head = (head + 1) & HIST_MASK
      count--
    }
    const {x, y, z, vx, vy, vz, dashing} = local
    return {
      ...p, x, y, z, vx, vy, vz, dashing,
      yaw: input.yaw ?? p.yaw,
      pitch: input.pitch ?? p.pitch
    }
  }
}

// Smooth transforms, never scores, damage, cooldowns or input authority.
// The caller consumes events once on receipt, not once per rendered frame.
export function smoother() {
  const frames = []
  let tick = flightTick
  const MAX_SLOTS = 128
  const spawnYaw = new Float64Array(MAX_SLOTS)
  const spawnPitch = new Float64Array(MAX_SLOTS)
  const spawnHas = new Uint8Array(MAX_SLOTS)
  let spawnAny = false, extraSpawns = null
  let latest, cursor, age, predict
  // Keep the regular playout cursor as a fallback. An early presentation
  // is always bracketed by real snapshots and leaves a reserve of
  // motion, even on the first unexpectedly late packet.
  let receipt, offset, regular = 0, lead = 0, sixtyStreak = 0
  const segCache = Array.from({length: MAX_SLOTS}, () => ({from: null, to: null, clear: true}))
  const segFrom = {x: 0, y: 0, z: 0}, segTo = {x: 0, y: 0, z: 0}
  const seatRef = new Array(MAX_SLOTS).fill(null)
  const seatTime = new Float64Array(MAX_SLOTS)
  const extrapEnd = {x: 0, y: 0, z: 0}
  const extrapOrigin = {x: 0, y: 0, z: 0}
  const MAX_EXTRAP_SEC = 0.12
  let stateSlab = null
  const simdIdx = []
  const viewPlayersRing = [[], []]
  const viewSlotsRing = [
    Array.from({length: MAX_SLOTS}, () => ({})),
    Array.from({length: MAX_SLOTS}, () => ({}))
  ]
  const viewObjRing = [{}, {}]
  let ringParity = 0
  function ensureStateSlab(minCount) {
    if (!isWasmSimdActive()) return null
    if (!stateSlab || stateSlab.backend !== 'wasm-simd' || stateSlab.capacity < minCount) {
      stateSlab = createStateSlab(Math.max(minCount, 64))
    }
    return stateSlab
  }
  // Only draw a path between actual poses. A corner, thin wall or a
  // freshly opened barrier can split a segment even when its ends fit.
  function clearSegment(a, b, damageChunks, airspace) {
    const cached = segCache[b.id & 127]
    if (cached.from === a && cached.to === b) return cached.clear
    segFrom.x = a.x; segFrom.y = a.y + 1.6; segFrom.z = a.z
    segTo.x = b.x; segTo.y = b.y + 1.6; segTo.z = b.z
    const clear = !blocked(segFrom, segTo, .92, damageChunks, airspace)
    cached.from = a; cached.to = b; cached.clear = clear
    return clear
  }
  function push(state, at = performance.now()) {
    if (!latest || !!state.shared !== !!latest.shared || !!state.pvp !== !!latest.pvp || state.time < latest.time || !!state.relay !== !!latest.relay || !!state.clash !== !!latest.clash) {
      frames.length = 0
      spawnHas.fill(0)
      spawnAny = false
      extraSpawns = null
      for (let i = 0; i < segCache.length; i++) segCache[i].from = segCache[i].to = null
      seatRef.fill(null)
      seatTime.fill(0)
      tick = state.shared || state.hz === 60 ? flightTick : matchTick
      cursor = state.time - 1.5 * tick
      predict = predictor(tick)
      regular = lead = sixtyStreak = 0
      offset = at / 1000 - state.time
    } else {
      const advance = state.time - latest.time
      const elapsed = (at - receipt) / 1000
      const jitter = Math.abs(elapsed - advance)
      if (tick !== flightTick && Math.abs(advance - flightTick) < .0025) {
        if (++sixtyStreak >= 4) {
          tick = flightTick
          predict = predictor(tick)
          sixtyStreak = 0
        }
      } else {
        sixtyStreak = 0
      }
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
    if (state.relay || state.clash || state.pvp) for (const e of state.events) {
      if (e.type !== 'spawn') continue
      let syaw, spitch
      if (state.clash || state.pvp) {
        const pilot = state.players[e.id]
        if (!pilot) continue
        syaw = pilot.yaw; spitch = pilot.pitch
      } else {
        const {zone} = relayAt(state.time)
        syaw = Math.atan2(zone.x - e.x, e.z - zone.z); spitch = 0
      }
      if (e.id >= 0 && e.id < MAX_SLOTS) {
        spawnYaw[e.id] = syaw
        spawnPitch[e.id] = spitch
        spawnHas[e.id] = 1
        spawnAny = true
      } else {
        ;(extraSpawns ??= new Map()).set(e.id, {yaw: syaw, pitch: spitch})
      }
    }
    for (let i = 0; i < state.players.length && i < MAX_SLOTS; i++) {
      const p = state.players[i]
      if (!p || p.vacant || p.distant) {
        seatRef[i] = null
        seatTime[i] = state.time
        continue
      }
      if (seatRef[i] !== p) {
        seatRef[i] = p
        seatTime[i] = state.time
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
    if (age > .055) regular = 0
    else if (dt > .020) regular = Math.max(0, regular - 5)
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
    let hasHeading = false, headingYaw = 0, headingPitch = 0
    if (id >= 0 && id < MAX_SLOTS && spawnHas[id]) {
      hasHeading = true; headingYaw = spawnYaw[id]; headingPitch = spawnPitch[id]
    } else if (extraSpawns?.has(id)) {
      const h = extraSpawns.get(id)
      hasHeading = true; headingYaw = h.yaw; headingPitch = h.pitch
    }
    if (spawnAny) { spawnHas.fill(0); spawnAny = false }
    extraSpawns?.clear()
    const maxJump = latest.shared ? 16 : 6
    const maxJumpSq = maxJump * maxJump
    const srcPlayers = latest.players
    const nPlayers = srcPlayers.length
    const slab = nPlayers >= SIMD_INTERP_THRESHOLD ? ensureStateSlab(nPlayers) : null
    ringParity = (ringParity + 1) & 1
    const players = viewPlayersRing[ringParity]
    const slotPool = viewSlotsRing[ringParity]
    players.length = nPlayers
    simdIdx.length = 0
    for (let i = 0; i < nPlayers; i++) {
      const p = srcPlayers[i]
      if (!p || p.vacant || p.distant) {
        players[i] = p
        continue
      }
      if (p.id !== id) {
        const from = a.players[i], to = b.players[i]
        if (!from || !to || from.vacant || to.vacant || from.distant || to.distant) {
          players[i] = p
          continue
        }
        const outSlot = i < MAX_SLOTS ? slotPool[i] : null
        // Bounded velocity dead-reckoning (<=120ms) when a mid/far-tier pilot
        // holds the same snapshot across staggered 20 Hz / 6 Hz updates.
        if (i < MAX_SLOTS && from === to && to.hp > 0 && !replaced(to, p)) {
          const speed = Math.hypot(to.vx || 0, to.vy || 0, to.vz || 0)
          const extra = clamp(display + Math.min(age, MAX_EXTRAP_SEC) - seatTime[i], 0, MAX_EXTRAP_SEC)
          if (speed > 0.5 && extra > 0.001) {
            const dx = (to.vx || 0) * extra, dy = (to.vy || 0) * extra, dz = (to.vz || 0) * extra
            if (Math.hypot(dx, dy, dz) <= maxJump) {
              extrapOrigin.x = to.x; extrapOrigin.y = to.y + 1.6; extrapOrigin.z = to.z
              extrapEnd.x = to.x + dx; extrapEnd.y = to.y + 1.6 + dy; extrapEnd.z = to.z + dz
              if (!blocked(extrapOrigin, extrapEnd, .92, latest.damageChunks, latest.airspace)) {
                Object.assign(outSlot, p)
                outSlot.x = to.x + dx; outSlot.y = to.y + dy; outSlot.z = to.z + dz
                players[i] = outSlot
                continue
              }
            }
          }
        }
        let fraction = k
        const segDist = (seated && k > 0 && k < 1) ? distance(from, to) : 0
        const skipFarCrowdWall = latest.shared && observer && Math.hypot(to.x - observer.x, to.z - observer.z) > 120
        if (segDist > 1.6 && !skipFarCrowdWall &&
            !clearSegment(from, to, a.damageChunks, a.airspace)) fraction = 1
        if (slab) {
          simdIdx.push(i)
          const slot = simdIdx.length - 1
          const skip = replaced(from, p) || replaced(to, p)
          slab.a.x[slot] = from.x; slab.a.y[slot] = from.y; slab.a.z[slot] = from.z
          slab.a.vx[slot] = from.vx || 0; slab.a.vy[slot] = from.vy || 0; slab.a.vz[slot] = from.vz || 0
          slab.a.yaw[slot] = from.yaw; slab.a.pitch[slot] = from.pitch
          slab.b.x[slot] = to.x; slab.b.y[slot] = to.y; slab.b.z[slot] = to.z
          slab.b.vx[slot] = to.vx || 0; slab.b.vy[slot] = to.vy || 0; slab.b.vz[slot] = to.vz || 0
          slab.b.yaw[slot] = to.yaw; slab.b.pitch[slot] = to.pitch
          slab.frac[slot] = fraction
          slab.flags[slot] = skip ? STATE_FLAG_SKIP : 0
          players[i] = p
          continue
        }
        players[i] = remoteInto(outSlot, p, from, to, fraction, maxJump)
        continue
      }
      if (hasHeading && p.hp) {
        players[i] = predict(latest, {...p, yaw: headingYaw, pitch: headingPitch}, null, dt, true)
        continue
      }
      players[i] = predict(latest, p, input, dt, latest.reset === true || age > STALE_RESET_AGE || dt > STALE_RESET_DT)
    }
    if (slab && simdIdx.length > 0) {
      const count = simdIdx.length
      if (count >= SIMD_INTERP_THRESHOLD) {
        slab.interpolate(count, maxJumpSq, Math.max(b.time - a.time, 1 / 60), INTERP_LINEAR)
        bumpWasmCalls()
        const out = slab.out
        const outFlags = slab.outFlags
        for (let s = 0; s < count; s++) {
          if (outFlags[s]) continue
          const pi = simdIdx[s]
          const p = players[pi]
          if (pi < MAX_SLOTS) {
            const outSlot = slotPool[pi]
            Object.assign(outSlot, p)
            outSlot.x = out.x[s]; outSlot.y = out.y[s]; outSlot.z = out.z[s]
            outSlot.yaw = out.yaw[s]; outSlot.pitch = out.pitch[s]
            players[pi] = outSlot
          } else {
            players[pi] = {...p, x: out.x[s], y: out.y[s], z: out.z[s], yaw: out.yaw[s], pitch: out.pitch[s]}
          }
        }
      } else {
        for (let s = 0; s < count; s++) {
          const pi = simdIdx[s]
          const outSlot = pi < MAX_SLOTS ? slotPool[pi] : null
          players[pi] = remoteInto(outSlot, players[pi], a.players[pi], b.players[pi], slab.frac[s], maxJump)
        }
      }
      simdIdx.length = 0
    }
    const view = Object.assign(viewObjRing[ringParity], latest)
    view.players = players
    view.events = []
    if (age > .3 && view.shotMs != null) view.shotMs = null
    return view
  }
  return {push, sample}
}

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BODY_CENTER_Y,
  BODY_HEIGHT,
  BODY_RADIUS,
  HEAD_CENTER_Y,
  LAG_OK,
  LAG_REASON_BEFORE_HISTORY,
  LAG_REASON_DEAD,
  LAG_REASON_DISCONTINUITY,
  LAG_REASON_EXPIRED,
  LAG_REASON_FUTURE,
  LAG_REASON_INVALID,
  LAG_REASON_MISSING,
  MAX_REWIND_MS,
  clearLagComp,
  computeRewindMs,
  createLagComp,
  createLagQuery,
  evictPilot,
  getPilotRtt,
  hasPilot,
  isDiscontinuous,
  pilotSampleCount,
  recordPilot,
  recordWorld,
  resetPilot,
  resolveRewindTimeMs,
  resolveTargetForHit,
  samplePilot,
  setPilotRtt
} from './lag-comp.mjs'
import { center, trace, traceSniper } from './sim-aim.mjs'
import { createMatch, join, step } from './sim.mjs'
import { sniperStateOf } from './sniper-scope.mjs'

function makeDuel(mode = undefined) {
  const s = createMatch(mode, 0.25)
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, 0, 'Alpha')
  const q = join(s, 5, 0, 'Bravo')
  for (const a of s.players) {
    Object.assign(a, { x: 140, y: 140, z: 0, hp: a === p || a === q ? a.maxHp : 0, respawn: 99 })
  }
  Object.assign(p, { x: 0, y: 120, z: 20, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, invuln: 0, bot: false })
  Object.assign(q, { x: 0, y: 120, z: -20, vx: 0, vy: 0, vz: 0, yaw: Math.PI, pitch: 0, invuln: 0, bot: false })
  return { s, p, q, inputs }
}

test('createLagComp validates power-of-two capacity, allocates SoA TypedArrays, and caps maxRewindMs at 250ms', () => {
  assert.throws(() => createLagComp({ capacity: 3 }), RangeError)
  assert.throws(() => createLagComp({ capacity: 0 }), RangeError)
  assert.throws(() => createLagComp({ maxSlots: 0 }), RangeError)
  assert.throws(() => createLagComp({ idTableSize: 0 }), RangeError)

  const h = createLagComp({ maxSlots: 8, capacity: 16, maxRewindMs: 999 })
  assert.equal(h.maxRewindMs, MAX_REWIND_MS)
  assert.equal(MAX_REWIND_MS, 250)
  assert.ok(h.timeMs instanceof Float64Array)
  assert.ok(h.x instanceof Float32Array)
  assert.ok(h.y instanceof Float32Array)
  assert.ok(h.z instanceof Float32Array)
  assert.ok(h.vx instanceof Float32Array)
  assert.ok(h.vy instanceof Float32Array)
  assert.ok(h.vz instanceof Float32Array)
  assert.ok(h.yaw instanceof Float32Array)
  assert.ok(h.pitch instanceof Float32Array)
  assert.ok(h.radius instanceof Float32Array)
  assert.ok(h.bodyHeight instanceof Float32Array)
  assert.ok(h.centerY instanceof Float32Array)
  assert.ok(h.headY instanceof Float32Array)
  assert.ok(h.epoch instanceof Uint32Array)
  assert.ok(h.flags instanceof Uint8Array)
  assert.ok(h.idToSlot instanceof Int32Array)
  assert.equal(h.x.length, 8 * 16)
})

test('exact linear interpolation and shortest-arc yaw wraparound with zero-alloc scratch reuse', () => {
  const h = createLagComp({ maxSlots: 4, capacity: 8 })
  assert.equal(recordPilot(h, 2, {
    x: 0, y: 10, z: -20, vx: 10, vy: 2, vz: 0,
    yaw: Math.PI - 0.1, pitch: -0.2, guard: 1, dashing: false, hp: 420, team: 1, role: 0, deaths: 0
  }, 100), true)
  assert.equal(recordPilot(h, 2, {
    x: 4, y: 12, z: -12, vx: 10, vy: 2, vz: 4,
    yaw: -Math.PI + 0.1, pitch: 0.2, guard: 3, dashing: true, hp: 420, team: 1, role: 0, deaths: 0
  }, 140), true)

  const out = h.scratch
  const ok = samplePilot(h, 2, 110, out, 140)
  assert.equal(ok, true)
  assert.equal(out, h.scratch)
  assert.equal(out.valid, true)
  assert.equal(out.reason, LAG_OK)
  assert.ok(Math.abs(out.x - 1.0) < 1e-5)
  assert.ok(Math.abs(out.y - 10.5) < 1e-5)
  assert.ok(Math.abs(out.z - (-18.0)) < 1e-5)
  assert.ok(Math.abs(out.vz - 1.0) < 1e-5)
  assert.ok(Math.abs(out.pitch - (-0.1)) < 1e-5)
  assert.ok(Math.abs(out.radius - BODY_RADIUS) < 1e-6)
  assert.ok(Math.abs(out.bodyHeight - BODY_HEIGHT) < 1e-6)
  assert.ok(Math.abs(out.centerY - BODY_CENTER_Y) < 1e-6)
  assert.ok(Math.abs(out.headY - HEAD_CENTER_Y) < 1e-6)
  assert.equal(out.guard, 1)
  assert.equal(out.dashing, false)
  // Shortest arc from (PI - 0.1) to (-PI + 0.1) is +0.2 rad; at k=0.25 -> PI - 0.05
  assert.ok(Math.abs(out.yaw - (Math.PI - 0.05)) < 1e-5, `yaw=${out.yaw}`)

  assert.equal(samplePilot(h, 2, 130, out, 140), true)
  assert.equal(out.guard, 3)
  assert.equal(out.dashing, true)
  assert.ok(Math.abs(out.yaw - (-Math.PI + 0.05)) < 1e-5, `yaw=${out.yaw}`)
})

test('computeRewindMs clamps to [0, 250], applies sub-tick offset, and guards NaN/negative/huge skew', () => {
  assert.equal(computeRewindMs(100, 25, 0), 75)
  assert.equal(computeRewindMs(100, 25, 12), 63)
  assert.equal(computeRewindMs(100, 0, 10), 40)
  assert.equal(computeRewindMs(1000, 50, 0), 250)
  assert.equal(computeRewindMs(20, 10, 50), 0)
  assert.equal(computeRewindMs(NaN, NaN, NaN), 0)
  assert.equal(computeRewindMs(Infinity, 10, 0), 10)
  assert.equal(computeRewindMs(-500, -100, -500), 0)
  assert.equal(computeRewindMs(100, 0, -500), 50) // negative subTick cannot inflate rewind
  assert.equal(computeRewindMs(100, 25, 1e9), 0) // huge subTick capped cleanly
  assert.equal(resolveRewindTimeMs(1000, 200, 20, 10), 890)
  assert.equal(resolveRewindTimeMs(50, 200, 20, 0), 0)
  assert.ok(Number.isNaN(resolveRewindTimeMs(-1, 100, 0, 0)))
  assert.ok(Number.isNaN(resolveRewindTimeMs(NaN, 100, 0, 0)))
})

test('ring buffer wraps around cleanly without corrupting active samples', () => {
  // Tiny capacity=4 wraparound check
  const tiny = createLagComp({ maxSlots: 2, capacity: 4 })
  for (let i = 0; i < 10; i++) {
    assert.equal(recordPilot(tiny, 0, { x: i, y: 0, z: 0, hp: 420 }, i * 10), true)
  }
  assert.equal(pilotSampleCount(tiny, 0), 4)
  // Ring holds [60, 70, 80, 90]
  assert.equal(samplePilot(tiny, 0, 55, tiny.scratch, 90), false)
  assert.equal(tiny.scratch.reason, LAG_REASON_EXPIRED)
  assert.equal(samplePilot(tiny, 0, 65, tiny.scratch, 90), true)
  assert.ok(Math.abs(tiny.scratch.x - 6.5) < 1e-5)
  assert.equal(samplePilot(tiny, 0, 90, tiny.scratch, 90), true)
  assert.ok(Math.abs(tiny.scratch.x - 9) < 1e-5)

  // Default capacity=64 retains full 250ms window even at 240Hz after many wraps
  const hi = createLagComp({ maxSlots: 2, capacity: 64 })
  const dt = 1000 / 240
  for (let i = 0; i < 240; i++) {
    const t = i * dt
    recordPilot(hi, 1, { x: t * 0.05, y: 0, z: 0, hp: 420 }, t)
  }
  const latest = 239 * dt
  const target = latest - 250
  assert.equal(samplePilot(hi, 1, target, hi.scratch, latest), true)
  assert.ok(Math.abs(hi.scratch.x - target * 0.05) < 1e-3)
})

test('sub-tick fire offset changes exact interpolated target position and sniper hit/miss outcome', () => {
  const { s, p, q, inputs } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 64, interpDelayMs: 0 })
  s.lagComp = lc
  // Target sweeps rapidly along X (60 u/s) from t=0..300ms
  for (let i = 0; i <= 18; i++) {
    const tMs = i * (1000 / 60)
    const x = -9 + tMs * 0.06
    recordPilot(lc, q.id, { ...q, x, y: 120, z: -20, vx: 60 }, tMs)
  }
  const nowMs = 300
  q.x = 9 // live position at t=300ms
  s.lagCompNowMs = nowMs
  setPilotRtt(lc, p.id, 200) // rtt/2 = 100ms

  // With subTickOffsetMs = 0 -> rewind = 100ms -> targetTime = 200ms -> x = -9 + 12 = +3
  const q0 = createLagQuery(lc, p.id, { subTickOffsetMs: 0 }, nowMs)
  assert.ok(Math.abs(q0.targetTimeMs - 200) < 1e-6)
  // With subTickOffsetMs = 50 -> rewind = 50ms -> targetTime = 250ms -> x = -9 + 15 = +6
  const q1 = createLagQuery(lc, p.id, { subTickOffsetMs: 50 }, nowMs)
  assert.ok(Math.abs(q1.targetTimeMs - 250) < 1e-6)

  // Aim precisely at x = 6 (where q was at t=250ms)
  p.yaw = Math.atan2(6 - p.x, -(q.z - p.z))
  p.pitch = 0
  // Using subTickOffsetMs = 0 (t=200ms, x=3) misses x=6 (dist 3 > sniper tol ~1.73)
  assert.equal(traceSniper(s, p, 500, createLagQuery(lc, p.id, { subTickOffsetMs: 0 }, nowMs)), null)
  // Using subTickOffsetMs = 50 (t=250ms, x=6) hits cleanly!
  const hit = traceSniper(s, p, 500, createLagQuery(lc, p.id, { subTickOffsetMs: 50 }, nowMs))
  assert.equal(hit?.target, q)
  assert.ok(Math.abs(lc.query.hitX - 6) < 0.05)

  // Verify default backward-compatible call without lagCtx misses x=6 (live q is at x=9, dist=3)
  assert.equal(traceSniper(s, p, 500), null)
  void inputs
})

test('teleport, respawn, death, team, role, and live discontinuities block rewinding across boundary', () => {
  const h = createLagComp({ maxSlots: 4, capacity: 16 })

  // Legal 70 u/s dash does NOT trigger discontinuity
  recordPilot(h, 5, { x: 0, y: 0, z: 0, hp: 420, team: 1, role: 0, deaths: 0 }, 0)
  recordPilot(h, 5, { x: 7, y: 0, z: 0, hp: 420, team: 1, role: 0, deaths: 0 }, 100)
  assert.equal(samplePilot(h, 5, 50, h.scratch, 100), true)
  assert.ok(Math.abs(h.scratch.x - 3.5) < 1e-4)

  // Teleport (+80u in 16ms) bumps epoch -> cannot rewind to pre-teleport t=50ms
  recordPilot(h, 5, { x: 87, y: 0, z: 0, hp: 420, team: 1, role: 0, deaths: 0 }, 116)
  assert.equal(samplePilot(h, 5, 50, h.scratch, 116), false)
  assert.equal(h.scratch.reason, LAG_REASON_DISCONTINUITY)
  assert.equal(samplePilot(h, 5, 116, h.scratch, 116), true)
  assert.ok(Math.abs(h.scratch.x - 87) < 1e-4)

  // Death + respawn blocks rewind into prior life
  recordPilot(h, 6, { x: 0, y: 0, z: -10, hp: 420, team: 1, role: 0, deaths: 0 }, 0)
  recordPilot(h, 6, { x: 0, y: 0, z: -10, hp: 0, team: 1, role: 0, deaths: 1 }, 50)
  recordPilot(h, 6, { x: 2, y: 0, z: -10, hp: 420, team: 1, role: 0, deaths: 1 }, 100)
  assert.equal(samplePilot(h, 6, 25, h.scratch, 100), false)
  assert.equal(h.scratch.reason, LAG_REASON_DISCONTINUITY)
  assert.equal(samplePilot(h, 6, 50, h.scratch, 100), false)
  assert.equal(h.scratch.reason, LAG_REASON_DISCONTINUITY)
  assert.equal(samplePilot(h, 6, 100, h.scratch, 100), true)

  // Team / role swap & explicit resetPilot block rewind
  recordPilot(h, 7, { x: 0, y: 0, z: 0, hp: 420, team: 0, role: 0, deaths: 0 }, 0)
  recordPilot(h, 7, { x: 1, y: 0, z: 0, hp: 420, team: 1, role: 0, deaths: 0 }, 50)
  assert.equal(samplePilot(h, 7, 10, h.scratch, 50), false)
  assert.equal(h.scratch.reason, LAG_REASON_DISCONTINUITY)
  assert.equal(resetPilot(h, 7), true)
  assert.equal(samplePilot(h, 7, 50, h.scratch, 50), false)
  assert.equal(h.scratch.reason, LAG_REASON_MISSING)

  // Live pre-record teleport detection inside resolveTargetForHit
  const { s, p, q } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 16 })
  s.lagComp = lc
  recordPilot(lc, q.id, { ...q, x: 0, y: 120, z: -20 }, 0)
  recordPilot(lc, q.id, { ...q, x: 0, y: 120, z: -20 }, 100)
  setPilotRtt(lc, p.id, 200)
  // Target teleports to x=80 on current tick before recordWorld ran
  q.x = 80
  assert.equal(isDiscontinuous(lc, q, 116), true)
  const lagCtx = createLagQuery(lc, p.id, {}, 116)
  // Aiming at old (0, 120, -20) MUST MISS because rewind across teleport is forbidden
  p.yaw = 0
  p.pitch = 0
  assert.equal(trace(s, p, 120, lagCtx), undefined)
  assert.equal(traceSniper(s, p, 500, lagCtx), null)
})

test('NaN, negative, backward clock, future skew, expired, and dead guards behave strictly', () => {
  const h = createLagComp({ maxSlots: 4, capacity: 8 })
  assert.equal(recordPilot(h, 0, { x: NaN, y: 0, z: 0 }, 100), false)
  assert.equal(recordPilot(h, 0, { x: 0, y: Infinity, z: 0 }, 100), false)
  assert.equal(recordPilot(h, 0, { x: 0, y: 0, z: 0 }, -1), false)
  assert.equal(recordPilot(h, 0, { x: 0, y: 0, z: 0 }, 100), true)
  assert.equal(recordPilot(h, 0, { x: 5, y: 0, z: 0 }, 90), false) // backward timestamp rejected
  assert.equal(pilotSampleCount(h, 0), 1)

  // Invalid / future queries
  assert.equal(samplePilot(h, 0, NaN, h.scratch, 100), false)
  assert.equal(h.scratch.reason, LAG_REASON_INVALID)
  assert.equal(samplePilot(h, 0, -10, h.scratch, 100), false)
  assert.equal(h.scratch.reason, LAG_REASON_INVALID)
  assert.equal(samplePilot(h, 0, 150, h.scratch, 100), false)
  assert.equal(h.scratch.reason, LAG_REASON_FUTURE)
  assert.equal(samplePilot(h, 0, 120, h.scratch), false) // future without nowMs
  assert.equal(h.scratch.reason, LAG_REASON_FUTURE)

  // Before-history check (sample exists only at 100ms, querying 80ms with now=120ms)
  assert.equal(samplePilot(h, 0, 80, h.scratch, 120), false)
  assert.equal(h.scratch.reason, LAG_REASON_BEFORE_HISTORY)

  // Expired target (stale > 250ms): zero hit in samplePilot AND sim-aim
  assert.equal(samplePilot(h, 0, 100, h.scratch, 400), false)
  assert.equal(h.scratch.reason, LAG_REASON_EXPIRED)
  assert.equal(samplePilot(h, 0, 200, h.scratch, 400), false)
  assert.equal(h.scratch.reason, LAG_REASON_EXPIRED)

  const { s, p, q } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 16 })
  recordPilot(lc, q.id, { ...q }, 100)
  setPilotRtt(lc, p.id, 100)
  const expiredCtx = createLagQuery(lc, p.id, {}, 400)
  assert.equal(resolveTargetForHit(expiredCtx, q, expiredCtx.targetScratch), false)
  assert.equal(expiredCtx.targetScratch.reason, LAG_REASON_EXPIRED)
  assert.equal(trace(s, p, 120, expiredCtx), undefined)
  assert.equal(traceSniper(s, p, 500, expiredCtx), null)

  // Target dead at rewind time returns LAG_REASON_DEAD (zero hit)
  recordPilot(lc, q.id, { ...q, hp: 0 }, 500)
  assert.equal(samplePilot(lc, q.id, 500, lc.scratch, 550), false)
  assert.equal(lc.scratch.reason, LAG_REASON_DEAD)
  const deadCtx = createLagQuery(lc, p.id, {}, 550)
  assert.equal(resolveTargetForHit(deadCtx, { ...q, hp: 0 }, deadCtx.targetScratch), false)
  assert.equal(deadCtx.targetScratch.reason, LAG_REASON_DEAD)

  // Client-supplied input.rttMs is ignored by default (anti-cheat)
  const noRttPilot = 9
  assert.ok(Number.isNaN(getPilotRtt(lc, noRttPilot)))
  assert.equal(createLagQuery(lc, noRttPilot, { rttMs: 250 }, 500), null)
  const trusted = createLagComp({ maxSlots: 4, capacity: 8, trustInputRtt: true })
  assert.equal(createLagQuery(trusted, noRttPilot, { rttMs: 200 }, 500)?.rewindMs, 100)
})

test('multi-pilot LRU slot eviction, high entity IDs, vacant cleanup, and clearLagComp', () => {
  const h = createLagComp({ maxSlots: 3, capacity: 4, idTableSize: 4 })
  recordPilot(h, 0, { x: 0, y: 0, z: 0 }, 10)
  recordPilot(h, 1, { x: 1, y: 0, z: 0 }, 20)
  recordPilot(h, 2, { x: 2, y: 0, z: 0 }, 30)
  // Touch pilot 0 so pilot 1 becomes least recently updated
  recordPilot(h, 0, { x: 0.5, y: 0, z: 0 }, 40)
  // Record high ID (>= idTableSize) -> evicts pilot 1
  recordPilot(h, 300, { x: 9, y: 0, z: 0 }, 50)
  assert.equal(h.evictions, 1)
  assert.equal(hasPilot(h, 1), false)
  assert.equal(hasPilot(h, 0), true)
  assert.equal(hasPilot(h, 2), true)
  assert.equal(hasPilot(h, 300), true)
  assert.equal(samplePilot(h, 1, 20, h.scratch, 50), false)
  assert.equal(h.scratch.reason, LAG_REASON_MISSING)
  assert.equal(samplePilot(h, 300, 50, h.scratch, 50), true)
  assert.equal(h.scratch.x, 9)

  setPilotRtt(h, 300, 88)
  assert.equal(getPilotRtt(h, 300), 88)
  assert.equal(evictPilot(h, 300), true)
  assert.equal(hasPilot(h, 300), false)
  assert.ok(Number.isNaN(getPilotRtt(h, 300)))

  // recordWorld skips and evicts vacant seats
  const world = {
    time: 0.1,
    players: [
      { id: 0, x: 1, y: 0, z: 0, hp: 420, vacant: true },
      { id: 2, x: 2, y: 0, z: 0, hp: 420, vacant: false }
    ]
  }
  assert.equal(recordWorld(h, world), 1)
  assert.equal(hasPilot(h, 0), false)
  assert.equal(hasPilot(h, 2), true)

  clearLagComp(h)
  assert.equal(hasPilot(h, 2), false)
  assert.equal(h.evictions, 0)
})

test('full sim step integration: lag-comp rifle hit, scoped sniper crit + quick-scope grace, and straight beam endpoint', () => {
  const { s, p, q, inputs } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 64, interpDelayMs: 0 })
  s.lagComp = lc
  setPilotRtt(lc, p.id, 200) // 100ms rewind

  // Charge Weapon 5 in scope while target moves smoothly across the firing lane
  Object.assign(p, { x: 0, y: 120, z: 100, yaw: 0, pitch: 0, weapon: 5 })
  Object.assign(q, { x: -18, y: 120, z: -100, vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420 })
  const aimYawAtX = x => Math.atan2(x - p.x, -(q.z - p.z))
  const critPitch = Math.atan2(0.65, 200)

  // Step 66 ticks at 60Hz (1.1s); target moves at 60 u/s only during the last 0.3s
  for (let i = 0; i < 66; i++) {
    const stepIdx = i - 48
    if (stepIdx >= 0) q.x = -12 + stepIdx * 1.0 // 1 u/tick = 60 u/s
    recordWorld(lc, s)
    step(s, [{ weapon: 5, lock: true, fire: false, yaw: 0, pitch: critPitch }], 1 / 60)
    // Keep shooter stationary in test harness
    p.x = 0; p.y = 120; p.z = 100; p.vx = p.vy = p.vz = 0
  }
  assert.ok((sniperStateOf(p)?.charge ?? 0) >= 0.99)
  // After 18 ticks (300ms) at 60 u/s, step() will advance s.time by 1/60s before updateWeapon.
  // Aim at the exact rewound position corresponding to (s.time + 1/60) * 1000 - 100ms.
  recordWorld(lc, s)
  const fireNowMs = (s.time + 1 / 60) * 1000
  const rewoundTarget = lc.scratch
  assert.equal(samplePilot(lc, q.id, fireNowMs - 100, rewoundTarget, fireNowMs), true)
  const fireYaw = aimYawAtX(rewoundTarget.x)

  // Quick-scope fire (RMB released on fire tick) must stay instant 0ms hitscan + crit at rewound spot!
  s.events.length = 0
  inputs[0] = { weapon: 5, lock: false, fire: true, yaw: fireYaw, pitch: critPitch, subTickOffsetMs: 0 }
  step(s, inputs, 1 / 60)

  assert.equal(s.events.some(e => e.type === 'prime'), false, 'quick-scope grace preserved')
  const shot = s.events.find(e => e.type === 'shot' && e.id === p.id)
  const hit = s.events.find(e => e.type === 'hit' && e.id === p.id)
  assert.ok(shot?.scoped && shot.hand === 3 && shot.crit, 'instant scoped lag-comp crit emitted')
  assert.equal(hit?.amount, 340)
  assert.equal(q.hp, 80)
  // Straight beam endpoint matches rewound target X (not live target X)
  assert.ok(Math.abs(shot.x - rewoundTarget.x) < 0.05, `shot.x=${shot.x} vs rewound=${rewoundTarget.x}`)
  assert.ok(Math.abs(shot.x - q.x) > 4.0, 'hit landed at rewound position, far from live post-move spot')
  assert.equal(center(p).y, 121.6)
})

test('wall occlusion blocks lag-compensated hits behind cover', () => {
  const { s, p, q, inputs } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 32, interpDelayMs: 0 })
  s.lagComp = lc
  setPilotRtt(lc, p.id, 200) // 100ms rewind

  // Place shooter and target on opposite sides of the central arena wall (x=-18, z=3..26)
  Object.assign(p, { x: -18, y: 0, z: 26, yaw: 0, pitch: 0, weapon: 2 })
  Object.assign(q, { x: -18, y: 0, z: 3, hp: 420, maxHp: 420 })
  for (let i = 0; i <= 10; i++) recordWorld(lc, s, i * 20)
  s.time = 0.2
  s.events.length = 0
  inputs[0] = { weapon: 2, fire: true, yaw: 0, pitch: 0 }
  step(s, inputs, 1 / 60)
  assert.equal(q.hp, 420, 'lag-comp shot cannot shoot through building walls')
})

test('full sim step integration: rifle lag-comp hits rewound target, misses post-teleport old spot, and blocks expired targets', () => {
  const { s, p, q, inputs } = makeDuel()
  const lc = createLagComp({ maxSlots: 16, capacity: 64, interpDelayMs: 0 })
  s.lagComp = lc
  setPilotRtt(lc, p.id, 200) // 100ms rewind

  Object.assign(p, { x: 0, y: 120, z: 20, yaw: 0, pitch: 0, weapon: 5 })
  Object.assign(q, { x: 0, y: 120, z: -20, vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420, passiveShield: false })
  // Record target stationary at x=0 from t=0..100ms, then move rapidly right to x=6 at t=200ms
  for (let i = 0; i <= 12; i++) {
    const tMs = i * (1000 / 60)
    q.x = tMs <= 100 ? 0 : (tMs - 100) * 0.06
    recordWorld(lc, s, tMs)
  }
  s.time = 0.2
  // Aim straight ahead at x=0 using instant 0ms hitscan Weapon 5 scoped (live q is at x=6).
  inputs[0] = { weapon: 5, lock: true, fire: true, yaw: 0, pitch: 0 }
  s.events.length = 0
  step(s, inputs, 1 / 60)
  assert.ok(q.hp < 420, 'lag-comp hitscan sniper shot lands on rewound target')
  assert.ok(Math.abs(s.events.find(e => e.type === 'shot').x) < 1.2)

  // Now teleport target to x=80 on the very next frame — shooting at old x=0 must MISS
  q.hp = 420
  q.x = 80
  s.events.length = 0
  inputs[0] = { weapon: 5, fire: false, yaw: 0, pitch: 0 }
  step(s, inputs, 0.95) // clear recovery cooldown without recording q
  // Rewind target history is now > 300ms stale (expired) -> zero hit even if aimed at live x=80!
  const aimLive = Math.atan2(q.x - p.x, -(q.z - p.z))
  inputs[0] = { weapon: 5, lock: true, fire: true, yaw: aimLive, pitch: 0 }
  s.events.length = 0
  step(s, inputs, 1 / 60)
  assert.equal(q.hp, 420, 'expired target history produces zero hit')

  // Refresh target at x=80 (fresh epoch after teleport), then aim at old x=0 -> still misses!
  recordWorld(lc, s, s.time * 1000)
  inputs[0] = { weapon: 5, fire: false, yaw: 0, pitch: 0 }
  step(s, inputs, 0.95)
  recordWorld(lc, s, s.time * 1000)
  inputs[0] = { weapon: 5, lock: true, fire: true, yaw: 0, pitch: 0 }
  s.events.length = 0
  step(s, inputs, 1 / 60)
  assert.equal(q.hp, 420, 'post-teleport shot at pre-teleport spot misses')
})

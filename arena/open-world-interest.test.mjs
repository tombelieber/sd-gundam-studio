import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMatch, join, leave, step } from './sim.mjs'
import { applyDamage, firstStructure } from './destruction.mjs'
import { createInterestManager, FAR_RADIUS } from './world-interest.mjs'
import { sniperStateOf } from './sniper-scope.mjs'
import { decodeOpenWorldFrame } from './network-binary-ow.mjs'
import { smoother } from './network-smoothing.mjs'
import { flightTick } from './network-wire.mjs'
import * as T from 'three'
import { effects } from './effects.mjs'
import { wakes } from './wakes.mjs'
import { contact } from './contact.mjs'
import { tracker } from './cockpit-optic.mjs'

test('SGF4 spatial relevance separates distant pilots from vacant seats, handles rapid approach and resyncs on sequence loss', () => {
  const s = createMatch('pvp', 0.1, 100)
  for (let i = 0; i < 64; i++) {
    const p = join(s, i, i % 3, 'Pilot ' + i)
    if (i === 0) Object.assign(p, { x: 0, y: 20, z: 0, invuln: 0 })
    else if (i <= 10) Object.assign(p, { x: i * 5, y: 20, z: 0, invuln: 0 }) // near (<95)
    else if (i <= 30) Object.assign(p, { x: 150 + (i - 10) * 3, y: 20, z: 0, invuln: 0 }) // mid (95..240)
    else if (i <= 45) Object.assign(p, { x: 300 + (i - 30) * 8, y: 20, z: 0, invuln: 0 }) // far (240..520)
    else Object.assign(p, { x: FAR_RADIUS + 80 + (i - 45) * 4, y: 20, z: 0, invuln: 0 }) // out-of-interest (>520)
  }

  const mgr = createInterestManager(100)
  const view0 = mgr.createView()

  // Tick 1: initial full sync
  step(s, [], flightTick)
  mgr.prepare(s)
  const raw1 = mgr.buildFrame(view0, 0, s)
  const f1 = decodeOpenWorldFrame(raw1, [], null)
  assert.equal(f1.activeCount, 64)
  assert.equal(f1.players.length, 100)
  assert.equal(f1.players[0].vacant, false)
  assert.equal(f1.players[0].distant, false)
  assert.equal(f1.players[5].vacant, false)
  assert.equal(f1.players[5].distant, false)
  // Out-of-interest seat 60 is occupied (vacant: false) and marked distant: true!
  assert.equal(f1.players[60].vacant, false)
  assert.equal(f1.players[60].distant, true)
  // Unoccupied seat 90 is genuinely vacant: true!
  assert.equal(f1.players[90].vacant, true)

  // Rapid approach: pilot 60 teleports/flies rapidly right next to observer 0.
  Object.assign(s.players[60], { x: 12, y: 20, z: 0 })
  step(s, [], flightTick)
  mgr.prepare(s)
  const raw2 = mgr.buildFrame(view0, 0, s)
  const f2 = decodeOpenWorldFrame(raw2, f1.damageChunks, f1)
  assert.equal(f2.players[60].vacant, false)
  assert.equal(f2.players[60].distant, false)
  assert.equal(f2.players[60].name, 'Pilot 60')
  assert.ok(Math.abs(f2.players[60].x - 12) < 1)

  // Smoother snaps cleanly on distant -> active transition (no harbour-wide interpolation slide).
  const sm = smoother()
  sm.push(f1, 1000)
  sm.push(f2, 1017)
  const rendered = sm.sample(flightTick, { yaw: 0, pitch: 0 }, 0)
  assert.ok(Math.abs(rendered.players[60].x - 12) < 1)

  // Seat 5 leaves -> marked vacant (distinct from distant).
  leave(s, 5)
  step(s, [], flightTick)
  mgr.prepare(s)
  const raw3 = mgr.buildFrame(view0, 0, s)
  const f3 = decodeOpenWorldFrame(raw3, f2.damageChunks, f2)
  assert.equal(f3.activeCount, 63)
  assert.equal(f3.players[5].vacant, true)

  // Sequence loss detection: pass f1 as previousState to f3 -> decoder requests resync!
  const gap = decodeOpenWorldFrame(raw3, f1.damageChunks, f1)
  assert.equal(gap.resync, true)

  // Server processes resync request -> emits full keyframe (baseSeq === 0) restoring exact damage + seats.
  const hit = firstStructure({ x: -151, y: 17.4, z: 90 }, { x: -151, y: 17.4, z: 143 }, [], 0, s.airspace)
  applyDamage(s, hit.id, 100)
  mgr.requestResync(view0)
  step(s, [], flightTick)
  mgr.prepare(s)
  const raw4 = mgr.buildFrame(view0, 0, s)
  const f4 = decodeOpenWorldFrame(raw4, [], f1)
  assert.equal(f4.resync, undefined)
  assert.equal(f4.activeCount, 63)
  assert.deepEqual(f4.damageChunks, s.damageChunks)
  assert.equal(f4.players[5].vacant, true)
  assert.equal(f4.players[60].distant, false)
})

test('60 Hz 100-pilot simulation and interest serialization stay bounded in CPU and bandwidth (spread & clustered)', () => {
  for (const mode of ['shared-flight', 'pvp']) {
    for (const clustered of [false, true]) {
      const s = createMatch(mode, 0.3, 100)
      for (let i = 0; i < 100; i++) {
        const p = join(s, i, i % 3, 'Pilot ' + i)
        if (clustered) {
          // Cluster all 100 pilots around one collapsing IFC tower.
          const a = i * 0.628
          Object.assign(p, { x: -151 + Math.cos(a) * (8 + (i % 6) * 2), y: 20 + (i % 5) * 3, z: 90 + Math.sin(a) * (8 + (i % 6) * 2), invuln: 0 })
        } else {
          // Spread across Victoria Harbour (600x400 span).
          Object.assign(p, { x: -300 + (i % 10) * 65, y: 20 + (i % 4) * 10, z: -200 + Math.floor(i / 10) * 45, invuln: 0 })
        }
      }
      const mgr = createInterestManager(100)
      const views = Array.from({ length: 100 }, () => mgr.createView())
      const clientStates = new Array(100).fill(null)

      // Warmup 2 ticks (initial full sync)
      for (let tick = 0; tick < 2; tick++) {
        step(s, [], flightTick)
        mgr.prepare(s)
        for (let i = 0; i < 100; i++) {
          const buf = mgr.buildFrame(views[i], i, s)
          clientStates[i] = decodeOpenWorldFrame(buf, clientStates[i]?.damageChunks ?? [], clientStates[i])
        }
        s.events.length = 0
      }

      // Measure 30 steady ticks (0.5s at 60 Hz) with active movement + firing
      const hit = firstStructure({ x: -151, y: 17.4, z: 90 }, { x: -151, y: 17.4, z: 143 }, s.damageChunks, 0, s.airspace)
      if (hit) applyDamage(s, hit.id, 40)

      let totalBytes = 0
      const cpuStart = process.cpuUsage()
      for (let tick = 0; tick < 30; tick++) {
        const inputs = s.players.map((p, i) => ({
          mx: Math.sin(tick * 0.1 + i) * 0.5,
          mz: 0.7,
          yaw: p.yaw + 0.02,
          pitch: 0,
          fire: tick % 10 === i % 10,
          weapon: 2
        }))
        step(s, inputs, flightTick)
        mgr.prepare(s)
        for (let i = 0; i < 100; i++) {
          const buf = mgr.buildFrame(views[i], i, s)
          totalBytes += buf.byteLength
          clientStates[i] = decodeOpenWorldFrame(buf, clientStates[i].damageChunks, clientStates[i])
        }
        s.events.length = 0
      }
      const cpu = process.cpuUsage(cpuStart)
      const elapsedMs = (cpu.user + cpu.system) / 1000
      const avgTickMs = elapsedMs / 30
      const avgBytesPerPilotTick = totalBytes / (30 * 100)
      const kbPerSecPerPilot = (avgBytesPerPilotTick * 60) / 1024

      // Verify all 100 observers agree on global damageChunks regardless of distance/interest!
      for (let i = 0; i < 100; i++) {
        assert.deepEqual(clientStates[i].damageChunks, s.damageChunks)
        assert.equal(clientStates[i].activeCount, 100)
      }
      // Verify bounded bandwidth (<110 KB/s per pilot even at 100-pilot rooftop cluster!).
      assert.ok(kbPerSecPerPilot < 110, `bandwidth too high (${mode} clustered=${clustered}): ${kbPerSecPerPilot.toFixed(1)} KB/s`)
      // Verify CPU stays comfortably fast (note: Node single-thread includes 100 client decodes too!).
      assert.ok(avgTickMs < 45, `tick+100decodes slow (${mode} clustered=${clustered}): ${avgTickMs.toFixed(2)} ms`)
    }
  }
})

test('client effects, wakes, contact decals and cockpit optic handle 100 seats (IDs 0..99) without OOB errors', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(54, 16 / 9, 0.1, 1000)
  camera.position.set(185, 22, 30)
  camera.lookAt(185, 18, 24)
  camera.updateMatrixWorld()

  const s = createMatch('pvp', 0.5, 100)
  for (let i = 0; i < 100; i++) {
    const p = join(s, i, i % 3, 'Pilot ' + i)
    Object.assign(p, {
      x: 185 + (i % 10) * 3,
      y: 2 + (i % 3),
      z: 24 + Math.floor(i / 10) * 3,
      vx: 15, vz: 5, dashing: true, shield: i % 4 === 0 ? 2 : 0, weapon: i % 2 ? 1 : 2, invuln: 0
    })
  }
  const me = s.players[99]
  me.target = 64
  const events = [
    { type: 'shot', id: 99, target: 64, x: 190, y: 4, z: 30, weapon: 2 },
    { type: 'burst', id: 64, target: 99, x: 185, y: 4, z: 24, weapon: 4 },
    { type: 'missile', id: 63, target: 99, x: 185, y: 4, z: 24, weapon: 6 },
    { type: 'slash', id: 10, target: 9, x: 188, y: 3, z: 27, weapon: 1, combo: 2 },
    { type: 'spawn', id: 99, target: -1, x: me.x, y: me.y, z: me.z }
  ]

  const fx = effects(scene)
  const wk = wakes(scene)
  const ct = contact(scene)
  const tr = tracker()

  assert.doesNotThrow(() => {
    fx.update(s, events, me, 1 / 60, 1.0, camera, false, { night: 0, cloud: 0, rain: 0 }, false)
    wk.update(1.0, 1 / 60, camera, { windX: 1, windZ: 0 }, s, me, events)
    ct.update(1.0, 1 / 60, camera, { night: 0 }, s, me)
    const locked = tr.update(me, s, events, 1 / 60, false, true, 0, false)
    assert.equal(locked, true)
  })
  fx.dispose()
  wk.dispose()
})

test('SGF4 event cap preserves top secondary collapse cue and never promotes chunk IDs as distant threats', () => {
  const s = createMatch('pvp', 0.2, 100)
  const me = join(s, 0, 0, 'Pilot 0')
  Object.assign(me, { x: 0, y: 20, z: 0 })
  const farPilot = join(s, 63, 0, 'Pilot 63')
  Object.assign(farPilot, { x: FAR_RADIUS + 200, y: 20, z: 0 })
  const mgr = createInterestManager(100)
  const view = mgr.createView()
  mgr.prepare(s)
  let prev = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), [], null)
  assert.equal(prev.players[63].distant, true)

  // Emit >36 urgent events in a single burst (shots + secondary tower fractures).
  // Target chunk ID 63 collides numerically with distant seat 63 and must not promote it.
  s.events = []
  for (let i = 0; i < 12; i++) s.events.push({ type: 'shot', id: 0, target: -1, x: 0, y: 20, z: 0, weapon: 4 })
  for (let i = 0; i < 30; i++) {
    s.events.push({ type: 'fracture', id: 0, target: 63 + i, x: 10, y: 10 + i * 2, z: 10, amount: 0, weapon: 4, blocked: 0 })
  }
  mgr.prepare(s)
  const f = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), prev.damageChunks, prev)
  assert.equal(f.players[63].distant, true, 'fracture chunk target must not promote seat 63')
  assert.equal(f.events.length, 36)
  assert.ok(f.events.some(e => e.type === 'fracture' && e.amount === 0 && e.target === 92),
    'highest secondary collapse cue must survive MAX_EVENTS_PER_TICK trimming')
})

test('SGF4 delivers distant (400u-800u) secondary collapse cues and sniper-cone fractures to observers', () => {
  const s = createMatch('pvp', 0.2, 100)
  const me = join(s, 0, 0, 'Observer')
  Object.assign(me, { x: 0, y: 20, z: 0, yaw: 0, pitch: 0, weapon: 5, scoping: false })
  const shooter = join(s, 1, 1, 'Sniper')
  Object.assign(shooter, { x: 0, y: 20, z: -650, yaw: Math.PI, pitch: 0 })
  const mgr = createInterestManager(100)
  const view = mgr.createView()
  mgr.prepare(s)
  let prev = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), [], null)

  // Secondary collapse cue (amount === 0) at 650u reaches observer even while un-scoped,
  // while non-collapse direct chip (amount > 0) at 650u stays filtered out until scoped in.
  s.events = [
    { type: 'fracture', id: 1, target: 600, x: 0, y: 40, z: -650, amount: 0, weapon: 4, blocked: 0 },
    { type: 'fracture', id: 1, target: 601, x: 0, y: 20, z: -650, amount: 120, weapon: 5, blocked: 0 }
  ]
  mgr.prepare(s)
  const unscoped = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), prev.damageChunks, prev)
  assert.ok(unscoped.events.some(e => e.type === 'fracture' && e.target === 600 && e.amount === 0),
    'secondary collapse cue at 650u must reach observer')
  assert.ok(!unscoped.events.some(e => e.type === 'fracture' && e.target === 601),
    'direct chip at 650u stays culled when observer is not scoping')

  // When observer scopes Weapon 5 toward the 650u target, direct fracture cues arrive too.
  sniperStateOf(me, true).scoping = true
  prev = unscoped
  mgr.prepare(s)
  const scoped = decodeOpenWorldFrame(mgr.buildFrame(view, 0, s), prev.damageChunks, prev)
  assert.ok(scoped.events.some(e => e.type === 'fracture' && e.target === 601),
    'scoped sniper optic cone must receive distant direct fracture cues out to 900u')
})

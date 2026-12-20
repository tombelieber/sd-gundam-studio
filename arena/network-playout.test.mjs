import assert from 'node:assert/strict'
import {test} from 'node:test'
import {smoother} from './network-smoothing.mjs'
import {tick} from './network-wire.mjs'

function pose(time) {
  const p = {id: 1, team: 1, hp: 420, name:'Blue', deaths:0, role:0, bot:false,
    x:20 * time, y:0, z:0, yaw:0, pitch:0}
  return {time,players:[p],winner:null,events:[]}
}

// Two identical streams. The reference receives uneven timestamps to
// exercise the conservative path without requiring a copy of its code.
function pair() {
  const steady = smoother(), reference = smoother()
  let stamp = 0
  function send(i, jitter = 0) {
    stamp = i * tick
    const state = pose(stamp)
    steady.push(state, stamp * 1000 + jitter)
    reference.push(state, stamp * 1000 + (i % 2 ? 10 : 0))
  }
  function draw(dt) {
    const early = steady.sample(dt, null, 0).players[0].x / 20
    const normal = reference.sample(dt, null, 0).players[0].x / 20
    assert.ok(early >= normal - 1e-8 && early <= stamp + 1e-8)
    assert.ok(early - normal <= Math.min(.008, .5 * (stamp - normal)) + 1e-8)
    return {early,normal}
  }
  return {send,draw}
}

test('early remote motion needs one second of clean arrivals and enough render frames', () => {
  for (const hz of [30,60,90,120,240]) {
    const {send,draw} = pair()
    for (let i = 0; i < hz * 3; i++) {
      if (i % (hz / 30) === 0) send(i * 30 / hz)
      const {early,normal} = draw(1 / hz)
      if (i < hz || hz === 30) assert.equal(early,normal)
      if (hz > 30 && i > hz * 2) assert.ok(Math.abs(early - normal - .008) < .0001)
    }
  }
})

test('a gap consumes the reserve without moving backwards or freezing before the old cursor', () => {
  for (const hz of [60,90,120,240]) {
    const {send,draw} = pair()
    let last = 0, base = 0
    for (let i = 0; i < hz * 4; i++) {
      if (i % (hz / 30) === 0 && (i < hz * 2 || i >= hz * 2.15)) send(i * 30 / hz)
      const {early,normal} = draw(1 / hz)
      assert.ok(early >= last)
      if (normal > base + 1e-8) assert.ok(early > last)
      if (i > hz * 2.3 && i < hz * 3) assert.equal(early,normal)
      last = early
      base = normal
    }
    send(0)
    assert.deepEqual(draw(1 / hz),{early:0,normal:0})
  }
})

test('continuous jitter, a growing queue and low refresh suppress the early view', () => {
  for (const delay of [i=>i % 2 ? 12 : 0, i=>i * 2]) {
    const {send,draw} = pair()
    for (let i = 0; i < 400; i++) {
      if (i % 4 === 0) send(i / 4, delay(i / 4))
      const {early,normal} = draw(1 / 120)
      assert.equal(early,normal)
    }
  }
})

test('stale mid/far-tier pilots extrapolate up to 120ms via velocity without teleporting', () => {
  const s = smoother()
  const runner = { id: 1, team: 1, hp: 420, name: 'Far', deaths: 0, role: 0, bot: false,
    x: 0, y: 20, z: 0, vx: 60, vy: 0, vz: 0, yaw: 0, pitch: 0 }
  const self = { id: 0, team: 0, hp: 420, name: 'Me', deaths: 0, role: 0, bot: false,
    x: 0, y: 20, z: 260, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }
  // Initial snapshot sets runner ref.
  s.push({ time: 0, shared: true, pvp: true, players: [self, runner], winner: null, events: [] }, 0)
  // Next 6 frames keep the EXACT same runner object reference (6 Hz far-tier delta).
  for (let i = 1; i <= 6; i++) {
    const t = i / 60
    s.push({ time: t, shared: true, pvp: true, players: [{ ...self }, runner], winner: null, events: [] }, t * 1000)
    const view = s.sample(1 / 60, null, 0)
    assert.ok(view.players[1].x > 0, `tick ${i} extrapolated smoothly`)
    assert.ok(view.players[1].x <= 60 * 0.12 + 0.01, `tick ${i} capped at 120ms`)
  }
})

test('single frame hitch decays regular softly instead of collapsing to zero', () => {
  const {send, draw} = pair()
  for (let i = 0; i < 200; i++) {
    if (i % 2 === 0) send(i / 2)
    // One 26ms render hitch at frame 150 should not wipe out the early reserve.
    const dt = i === 150 ? 0.026 : 1 / 60
    const {early, normal} = draw(dt)
    if (i === 165) assert.ok(early > normal + 0.004, 'early view recovers within ~5 ticks after a single 26ms hitch')
  }
})

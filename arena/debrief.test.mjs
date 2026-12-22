import {test} from 'node:test'
import assert from 'node:assert/strict'
import { encodeFrame, decodeFrame } from './network-wire.mjs'
import { step, createMatch } from './sim.mjs'
import {debrief} from './debrief.mjs'
import {lastLook, deathTimer} from './last-look.mjs'
import {debriefRect} from './debrief-card.mjs'

const pl = (id, o = {}) => ({id, team: id % 2, role: id % 3, bot: id === 1, hp: 100, deaths: 0,
  name: `P${id}`, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, respawn: 0, ...o})
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
const frame = (time, o = {}) => ({
  time,
  players: [
    pl(0, {team: 0, hp: 0, deaths: 3, respawn: 3.5, ...o.v}),
    pl(1, {team: 1, role: 2, bot: true, name: 'Ace', x: 5, y: 1, z: -8, ...o.a}),
    pl(2, {team: 0, name: 'Ally', ...o.f})
  ],
  events: o.events ?? [{type: 'hit', id: 1, target: 0, weapon: 4, amount: 23}, {type: 'kill', id: 1, target: 0, weapon: 4}]
})

const runLook = (me, rec, hz) => {
  const dt = 1 / hz
  let t0 = 3.5, prev = lastLook({...me, respawn: t0}, rec, false)
  // Smooth cubic ease over 0.85s has max speed <= |dYaw| * 1.5 / 0.85 <= pi * 0.92 * 1.5 / 0.85 ≈ 5.10 rad/s
  const maxYawRate = (Math.PI * 0.92 * 1.5) / 0.85 + 0.05
  const maxPitchRate = (0.65 * 1.5) / 0.85 + 0.05
  for (let i = 1; t0 > 0.01; i++) {
    const t = Math.max(0.01, 3.5 - i * dt), cur = lastLook({...me, respawn: t}, rec, false)
    const dy = wrap(cur.yaw - prev.yaw), dp = cur.pitch - prev.pitch, step = t0 - t
    assert.ok(dy >= -1e-6 && Math.abs(dy) / step <= maxYawRate && Math.abs(dp) / step <= maxPitchRate)
    t0 = t
    prev = cur
  }
  return prev
}

test('debrief captures frozen rival kill, retains through countdown, clears manually', () => {
  const d = debrief()
  assert.equal(d.read(), null)
  d.observe(frame(10), 0)
  const rec = d.read()
  assert.equal(Object.isFrozen(rec), true)
  assert.equal(Object.isFrozen(rec.contributors), true)
  assert.deepEqual(
    {name: rec.name, role: rec.role, bot: rec.bot, x: rec.x, y: rec.y, z: rec.z, weapon: rec.weapon, final: rec.final, deaths: rec.deaths},
    {name: 'Ace', role: 2, bot: true, x: 5, y: 1, z: -8, weapon: 4, final: 23, deaths: 3}
  )
  assert.equal(rec.killerId, 1)
  assert.equal(rec.totalFromKiller, 23)
  assert.equal(rec.hitsFromKiller, 1)
  assert.equal(rec.relBearing, 'FRONT')
  assert.ok(rec.dist > 0)
  d.observe(frame(11, {v: {respawn: 2.5}, a: {name: 'Sub', role: 0, bot: false, x: 40, y: 9, z: 30}, events: []}), 0)
  assert.strictEqual(d.read(), rec)
  d.clear()
  assert.equal(d.read(), null)
})

test('debrief handles unmatched hit, trades, clears, and ignored kills', () => {
  const d1 = debrief()
  d1.observe(frame(10, {events: [{type: 'hit', id: 1, target: 0, weapon: 3, amount: 23}, {type: 'kill', id: 1, target: 0, weapon: 4}]}), 0)
  assert.equal(d1.read().final, 0)
  const d2 = debrief()
  d2.observe(frame(10, {a: {hp: 0, deaths: 1, respawn: 3.5}, events: [
    {type: 'hit', id: 1, target: 0, weapon: 4, amount: 23},
    {type: 'kill', id: 1, target: 0, weapon: 4},
    {type: 'kill', id: 0, target: 1, weapon: 2}
  ]}), 0)
  assert.equal(d2.read().final, 23)
  for (const [next, id] of [
    [frame(11, {events: [{type: 'spawn', id: 0}]}), 0],
    [frame(11, {v: {hp: 100, respawn: 0}, events: []}), 0],
    [frame(9.5, {v: {respawn: 3}, events: []}), 0],
    [frame(10.5, {events: []}), 2]
  ]) {
    const d = debrief()
    d.observe(frame(10), 0)
    d.observe(next, id)
    assert.equal(d.read(), null)
  }
  for (const f of [
    frame(10, {events: [{type: 'kill', id: 2, target: 0, weapon: 4}]}),
    frame(10, {events: [{type: 'kill', id: 9, target: 0, weapon: 4}]}),
    frame(10, {v: {hp: 20, respawn: 0}}),
    frame(10, {events: [{type: 'kill', id: 1, target: 0, weapon: 0}]}),
    frame(10, {events: [{type: 'kill', id: 1, target: 0, weapon: 11}]})
  ]) {
    const d = debrief()
    d.observe(f, 0)
    assert.equal(d.read(), null)
  }
})

test('lastLook pans full 360deg smoothly, turns around for killers behind >108deg, crosses pi/-pi seam, respects reduced', () => {
  const me = pl(0, {hp: 0, respawn: 3.5}), rec = {deaths: 0, x: 8, y: 4, z: -10}
  const wantYaw = Math.atan2(8, 10), wantPitch = Math.atan2(4, Math.hypot(8, 10))
  for (const hz of [30, 60, 120]) {
    const end = runLook(me, rec, hz)
    assert.ok(end.yaw > wantYaw * 0.85 && end.yaw < wantYaw && end.pitch > 0 && end.pitch < wantPitch)
  }
  assert.deepEqual(lastLook({...me, respawn: 1}, rec, true), {yaw: 0, pitch: 0})
  // Killer at 2.1 rad (~120 deg behind) and 2.98 rad (~171 deg behind): must turn around smoothly instead of refusing!
  for (const angle of [2.1, Math.PI * 0.95]) {
    const behind = {deaths: 0, x: Math.sin(angle) * 10, y: 1, z: -Math.cos(angle) * 10}
    const turned = runLook(me, behind, 60)
    assert.ok(Math.abs(turned.yaw - angle * 0.92) < 0.02, `expected 360deg pan near ${(angle * 0.92).toFixed(2)}, got ${turned.yaw.toFixed(2)}`)
  }
  const start = Math.PI - 0.05, target = -Math.PI + 0.25
  const seam = {deaths: 0, x: Math.sin(target) * 10, y: 0, z: -Math.cos(target) * 10}
  for (const hz of [30, 60, 120]) {
    const moved = wrap(runLook({...me, yaw: start}, seam, hz).yaw - start)
    assert.ok(moved > 0.25 && moved < 0.3)
  }
})

test('debriefRect fits viewport for full and missing reports', () => {
  const full = {name: 'Ace', role: 2, bot: true, x: 5, y: 1, z: -8, weapon: 4, final: 23, deaths: 3}
  for (const [vw, vh] of [[320, 568], [390, 844], [640, 280], [767, 600], [768, 1024], [1366, 768]]) {
    for (const report of [full, null]) for (const touch of [false, true]) {
      const r = debriefRect(vw, vh, report, touch)
      assert.ok(r.x >= 0 && r.y >= 0 && r.w > 0 && r.h > 0 && r.slant >= 0)
      assert.ok(r.x + r.w + r.slant <= vw && r.y + r.h <= vh)
    }
  }
})

test('camera interpolates identical packets and resets at the next life', () => {
  const r1 = Object.freeze({ id: 1 }), r2 = Object.freeze({ id: 2 }), p = deathTimer()
  assert.equal(p(null, 3.5, 0.016), null)
  assert.equal(p(r1, 3.5, 0.016), 3.5)
  const a = p(r1, 3.5, 0.01), b = p(r1, 3.6, 0.01), c = p(r1, 3.3, 0.01)
  assert.ok(a < 3.5 && b < a && b - c <= 0.011 + 1e-9)
  assert.equal(p(r1, 2.5, 0.01), 2.5)
  assert.equal(p(r2, 3.5, 0.01), 3.5)
  assert.equal(p(null, 0, .01), null)
  assert.equal(p(r2, 1, .01), 1)
  for (let i=0; i<150; i++) assert.ok(p(r2, 1, .01) >= .9)
})

test('confirmed local and wire results survive respawns in a team match', () => {
  const state = createMatch(undefined, 0.431)
  const tracked = []
  for (let tick = 0; tick < 900; tick++) {
    step(state, [], 1 / 30)
    const { events, players } = state
    const frames = {}
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      if (e.type !== 'kill') continue
      if (tracked.length >= 3) continue
      const hit = events[i - 1]
      assert.equal(hit.type, 'hit')
      assert.equal(hit.id, e.id)
      assert.equal(hit.target, e.target)
      assert.equal(hit.weapon, e.weapon)
      tracked.push({ id: e.target, team: players[e.target].team, name: players[e.id].name, weapon: e.weapon,
        final: hit.amount, local: debrief(), wire: debrief(), done: false })
    }
    for (const t of tracked) {
      if (t.done) continue
      frames[t.team] ??= decodeFrame(JSON.parse(encodeFrame(state, t.team)))
      t.local.observe(state, t.id)
      t.wire.observe(frames[t.team], t.id)
      const a = t.local.read(), b = t.wire.read()
      if (players[t.id].hp > 0) {
        assert.equal(a, null)
        assert.equal(b, null)
        t.done = true
        continue
      }
      assert.ok(a && b && Object.isFrozen(a) && Object.isFrozen(b))
      for (const k of ['name', 'role', 'bot', 'weapon', 'final', 'deaths']) assert.equal(b[k], a[k])
      for (const k of ['x', 'y', 'z']) assert.ok(Math.abs(b[k] - a[k]) <= .00051)
      assert.deepEqual([a.weapon, a.name, a.final], [t.weapon, t.name, t.final])
    }
    events.length = 0
    if (tracked.length === 3 && tracked.every(t => t.done)) break
  }
  assert.equal(tracked.filter(t => t.done).length, 3)
})

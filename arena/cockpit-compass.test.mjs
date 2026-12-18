import {test} from 'node:test'
import assert from 'node:assert/strict'
import {tracker} from './cockpit-optic.mjs'
import {stops} from './flight-stops.mjs'

const mkP = (o = {}) => ({id: 0, team: 0, hp: 100, maxHp: 100, x: 0, y: 8, z: 0, yaw: 0, pitch: 0, sp: 0, weapon: 2, target: -1, ...o})
const mkS = (p, waypoint, flight = true) => ({flight, players: [p], airspace: {waypoint}})
const run = (s, p, st, red = false, fr = false, tm = false) => s.update(p, st, [], 1 / 60, red, fr, 0, tm)
const near = (a, b, e = 1e-7) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= e, `${a} !~ ${b}`)
const check = (fc, x, y, z, w) => [near(fc.x, x), near(fc.y, y), near(fc.z, z, 0), near(fc.w, w, 0)]

test('cardinals, yaw rotation, north wrap, reduced mode', () => {
  const scan = tracker(), fc = scan.flightCourse
  for (const [yaw, x, z, rx, ry, deg] of [
    [0, 0, -20, 0, -1, 0], [0, 20, 0, 1, 0, 90], [0, 0, 20, 0, 1, 180], [0, -20, 0, -1, 0, 270],
    [Math.PI / 2, 0, 20, 1, 0, 180], [Math.PI / 2, -20, 0, 0, 1, 270],
    [-Math.PI / 2, 0, -20, 1, 0, 0], [-Math.PI / 2, 20, 0, 0, 1, 90]
  ]) {
    const p = mkP({yaw})
    assert.equal(run(scan, p, mkS(p, {x, y: 8, z})), false)
    check(fc, rx, ry, deg, 0)
  }
  const p = mkP(), b = Math.atan2(-0.5, 100)
  assert.equal(run(scan, p, mkS(p, {x: -0.5, y: 8, z: -100})), false)
  check(fc, Math.sin(b), -Math.cos(b), 0, 0)
  assert.ok(fc.x < 0)
  const pr = mkP({yaw: 0.4})
  assert.equal(run(scan, pr, mkS(pr, {x: 20, y: 8, z: 0}), true, true), false)
  check(fc, Math.sin(Math.PI / 2 - 0.4), -Math.cos(Math.PI / 2 - 0.4), 90, 0)
  assert.equal(scan.flightCourse, fc)
  assert.ok(scan.blips.every(v => v.w === 0))
})

test('coincident horizontal zero and +/-4 thresholds', () => {
  const scan = tracker(), p = mkP({yaw: 1.2})
  for (const [dy, w] of [[5, 1], [4.01, 1], [4, 0], [0, 0], [-4, 0], [-4.01, -1], [-5, -1]]) {
    assert.equal(run(scan, p, mkS(p, {x: p.x, y: p.y + dy, z: p.z})), false)
    check(scan.flightCourse, 0, 0, -1, w)
  }
})

test('clears stale course across all suppression cases', () => {
  const scan = tracker(), fc = scan.flightCourse, ok = {x: 20, y: 15, z: 0}
  const verify = (fn, o = {}) => {
    const st = mkS(mkP(), ok)
    assert.equal(run(scan, st.players[0], st), false)
    check(fc, 1, 0, 90, 1)
    assert.equal(fn(mkP(o), st), false)
    check(fc, 0, 0, -2, 0)
    assert.equal(scan.flightCourse, fc)
  }
  for (const o of [{hp: 0}, {x: NaN}, {y: Infinity}, {z: -Infinity}, {yaw: NaN}]) verify(p => run(scan, p, mkS(p, ok)), o)
  for (const w of [null, {}, {x: NaN, y: 8, z: -10}, {x: 0, y: Infinity, z: -10}, {x: 0, y: 8, z: '0'}]) verify(p => run(scan, p, mkS(p, w)))
  verify(p => run(scan, p, mkS(p, ok), false, false, true))
  verify(p => run(scan, p, mkS(p, ok, false)))
  verify(p => run(scan, p, {flight: true, players: [p]}))
  verify((_, st) => (delete st.airspace.waypoint, run(scan, st.players[0], st)))
})

test('stops match reference bearing without state mutation', () => {
  assert.ok(Array.isArray(stops) && stops.length > 0)
  const stopsSnap = structuredClone(stops), scan = tracker()
  for (const [i, wp] of stops.entries()) {
    const st = mkS(mkP({x: 3.1, y: 8, z: -2.7, yaw: i * 0.7 - 1.4}), wp)
    const [p, snap] = [st.players[0], structuredClone(st)]
    assert.equal(run(scan, p, st), false)
    assert.deepEqual(st, snap)
    const [dx, dy, dz] = [wp.x - p.x, wp.y - p.y, wp.z - p.z]
    const w = dy > 4 ? 1 : dy < -4 ? -1 : 0
    const b = Math.atan2(dx, -dz)
    const deg = ((Math.round(b * 180 / Math.PI) % 360) + 360) % 360
    if (Math.hypot(dx, dz) === 0) check(scan.flightCourse, 0, 0, -1, w)
    else check(scan.flightCourse, Math.sin(b - p.yaw), -Math.cos(b - p.yaw), deg, w)
    assert.ok(scan.blips.every(v => v.w === 0))
  }
  assert.deepEqual(stops, stopsSnap)
})

test('combat lock priority keeps hostile contacts in mixed flight', () => {
  const scan = tracker(), p = mkP({x: 0, y: 8, z: 24, target: 5}), foe = mkP({id: 5, team: 1, x: 0, y: 8, z: 6})
  const hit = (flight, waypoint, clear, fresh = false) => {
    assert.equal(run(scan, p, {flight, players: [p, foe], airspace: {waypoint}}, false, fresh), true)
    assert.ok(scan.blips.some(v => v.w > 0))
    if (clear) check(scan.flightCourse, 0, 0, -2, 0)
  }
  hit(false, {x: 30, y: 8, z: 24}, true, true)
  hit(true, {x: 30, y: 8, z: 24}, true)
  hit(true, {x: NaN, y: 8, z: 0}, true)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch } from './sim.mjs'
import { encodeFrame, decodeFrame, teamFrames } from './network-wire.mjs'
import { clashBounds } from './clash-site.mjs'

test('clash state, wire mode, overtime and winner roundtrip', () => {
  const s = createMatch('clash')
  assert.deepEqual([s.clash, !s.relay, s.flight, s.owner, s.capture, s.players.length], [true, true, false, -1, 0, 10])
  Object.assign(s, { score: [101, 98], overtime: true, winner: null })
  const raw = encodeFrame(s)
  assert.equal(typeof raw, 'string')
  const wire = JSON.parse(raw)
  assert.deepEqual([wire[10], wire.length], ['clash', 11])
  const dec = decodeFrame(wire)
  assert.equal(dec.airspace, clashBounds)
  assert.ok(!dec.relay)
  assert.deepEqual([dec.score, dec.overtime, dec.winner], [[101, 98], true, null])
  s.winner = 1
  const win = decodeFrame(JSON.parse(encodeFrame(s)))
  assert.equal(win.winner, 1)
  assert.equal(win.airspace, clashBounds)
  assert.ok(!win.relay)
})

test('clash damage deltas, teamFrames diffs and ping filter', () => {
  const s = createMatch('clash')
  const prev = [[10, 75], [15, 22]]
  s.damageChunks = prev.map((r) => [...r])
  const wire = JSON.parse(encodeFrame(s))
  assert.deepEqual([wire[10], wire[11]], ['clash', [10, 75, 5, 22]])
  assert.deepEqual(decodeFrame(wire).damageChunks, prev)
  assert.deepEqual(teamFrames(s, prev).map((j) => JSON.parse(j).length), [11, 11])
  s.damageChunks = [[10, 75], [15, 27]]
  s.events = [{ type: 'ping', id: 0, x: 22, y: 9, z: -2 }]
  const [blue, red] = teamFrames(s, prev).map((j) => JSON.parse(j))
  assert.deepEqual([blue[11], red[11]], [[15, 27], [15, 27]])
  const [bDec, rDec] = [decodeFrame(blue, prev), decodeFrame(red, prev)]
  assert.deepEqual(bDec.damageChunks, [[10, 75], [15, 27]])
  assert.deepEqual([bDec.events, rDec.events], [s.events, []])
})

test('legacy relay and deck modes unchanged', () => {
  assert.equal(JSON.parse(encodeFrame(createMatch('relay')))[10], true)
  const deck = createMatch()
  assert.equal(JSON.parse(encodeFrame(deck)).length, 10)
  deck.damageChunks = [[10, 75], [15, 22]]
  const w = JSON.parse(encodeFrame(deck))
  assert.deepEqual([w[10], w[11]], [false, [10, 75, 5, 22]])
})

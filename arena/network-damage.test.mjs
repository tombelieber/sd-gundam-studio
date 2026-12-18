import assert from 'node:assert/strict'
import {test} from 'node:test'
import {applyDamage, firstStructure, MAX_DAMAGE_CHUNKS} from './destruction.mjs'
import {boxes} from './map.mjs'
import {damageChanges, mergeDamage} from './network-damage.mjs'
import {smoother} from './network-smoothing.mjs'
import {decodeFrame, encodeFrame, teamFrames, tick} from './network-wire.mjs'
import {createMatch, join} from './sim.mjs'

test('a sparse change inserts before, between and after old walls without mutating old snapshots', () => {
  const before = [[15, 20], [301, 80], [500, 6]]
  const after = [[1, 1], [15, 20], [68, 13], [301, 93], [500, 6], [0x7fffffff, 65535]]
  const patch = damageChanges(after, before)
  assert.deepEqual(patch, [1, 1, 67, 13, 233, 93, 0x7fffffff - 301, 65535])
  const restored = mergeDamage(before, patch)
  assert.deepEqual(restored, after)
  assert.equal(restored[1], before[0])
  assert.equal(before[1][1], 80)
  assert.equal(mergeDamage(restored, null), restored)
  assert.deepEqual(mergeDamage(restored, patch), after)
  assert.equal(damageChanges(restored, after), null)
  assert.equal(damageChanges(after, after), null)
})

test('initial damage is bounded and unchanged buildings never inflate regular snapshots', () => {
  const state = createMatch('relay')
  const clean = encodeFrame(state)
  state.damageChunks = Array.from({length: MAX_DAMAGE_CHUNKS}, (_, i) =>
    [Math.floor(0x7fffffff * (i + 1) / MAX_DAMAGE_CHUNKS), 65535])
  const initial = encodeFrame(state)
  assert(Buffer.byteLength(initial) < 60 * 1024)
  const joined = decodeFrame(JSON.parse(initial))
  assert.deepEqual(joined.damageChunks, state.damageChunks)
  const [steady] = teamFrames(state, state.damageChunks)
  assert.equal(steady, clean)
  assert.equal(decodeFrame(JSON.parse(steady), joined.damageChunks).damageChunks, joined.damageChunks)
  const original = state.damageChunks.with(0, [state.damageChunks[0][0], 1])
  const [changed] = teamFrames(state, original)
  assert(Buffer.byteLength(changed) <= Buffer.byteLength(clean) + 20)
  assert.deepEqual(decodeFrame(JSON.parse(changed), original).damageChunks, state.damageChunks)
})

test('both teams receive permanent damage even when fracture effects are sparse or a ping is private', () => {
  const state = createMatch()
  const previous = [[1, 12], [90, 1]]
  state.damageChunks = [[1, 12], [7, 11], [90, 90], [91, 90]]
  const hit = {type: 'fracture', id: 2, target: 90, x: 14, y: 32, z: -70, weapon: 5, amount: 89, blocked: 0}
  const ping = {type: 'ping', id: 6, target: -1, x: 5, y: 10, z: 0}
  state.events.push(hit, ping)
  for (const [team, packet] of teamFrames(state, previous).entries()) {
    const decoded = decodeFrame(JSON.parse(packet), previous)
    assert.equal(decoded.relay, undefined)
    assert.deepEqual(decoded.events, team ? [hit, ping] : [hit])
    assert.deepEqual(decoded.damageChunks, state.damageChunks)
  }
})

test('flight prediction crosses a replicated opening but respects an intact wall in another room', () => {
  const wall = boxes.find(b => b.kind === 'barrier')
  const from = {x: wall.x, y: 1.6, z: wall.z + 4}
  const to = {x: wall.x, y: 1.6, z: wall.z}
  const hit = firstStructure(from, to, [])
  const state = createMatch()
  const pilot = join(state, 0, 0, 'Pilot')
  Object.assign(pilot, {x: from.x, z: from.z})
  const intact = decodeFrame(JSON.parse(encodeFrame(state)))
  applyDamage(state, hit.id, 65535)
  const [update] = teamFrames(state, intact.damageChunks)
  const opened = decodeFrame(JSON.parse(update), intact.damageChunks)
  const cleared = smoother(), blocked = smoother()
  cleared.push(intact)
  blocked.push(intact)
  cleared.push(opened)
  const intent = {mz: 1, yaw: 0, pitch: 0, boost: true, weapon: 2}
  let a, b
  for (let i = 0; i < 14; i++) {
    a = cleared.sample(tick / 2, intent, 0)
    b = blocked.sample(tick / 2, intent, 0)
  }
  assert(a.players[0].z < wall.z - wall.d / 2)
  assert(b.players[0].z > wall.z + wall.d / 2 + .92)
  assert.equal(a.damageChunks, opened.damageChunks)
  assert.deepEqual(b.damageChunks, [])
})

test('invalid or oversized building updates cannot create an unbounded ledger', () => {
  const prior = [[1, 5]]
  for (const bad of [[], {}, [1], [0, 1], [-1, 1], [1.5, 1], [1, 4], [1, 65536], [1, 5.5],
    [0x80000000, 5], [0x7fffffff, 5, 1, 6], Array(2 * MAX_DAMAGE_CHUNKS + 2).fill(2)]) {
    assert.throws(() => mergeDamage(prior, bad), RangeError)
  }
  const full = Array.from({length: MAX_DAMAGE_CHUNKS}, (_, i) => [i + 1, 1])
  assert.throws(() => mergeDamage(full, [MAX_DAMAGE_CHUNKS + 1, 1]), RangeError)
  assert.throws(() => damageChanges([...full, [MAX_DAMAGE_CHUNKS + 1, 1]]), RangeError)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allModes, battleModes, isOpenWorldMode, modeHint, modeIndex, modeName, modeShortName,
  offlineMode, openWorldModes, preferredMode, publicMode, roomMode, selectMode
} from './battle-modes.mjs'
import { readOptions } from './options.mjs'

const raw = '0123456789abcdef0123456789abcdef'
const en = (a) => a, zh = (_a, b) => b
const rooms = [
  ['flight', 'flight'], ['pvp', 'pvp'],
  ['quick', false], ['relay', true], ['clash', 'clash'], ['a12345678901', false],
  ...[0, 1, 2, 3].flatMap((n) => [
    [`fly-r${n}-${raw}`, 'flight'], [`ffa-r${n}-${raw}`, 'pvp'],
    [`r${n}-${raw}`, false], [`air-r${n}-${raw}`, true], [`city-r${n}-${raw}`, 'clash']
  ]),
  [`fw-f-${raw}`, 'flight'], [`fw-p-${raw}`, 'pvp']
]

test('mode metadata, indices, labels, and hints', () => {
  assert.deepEqual(openWorldModes, ['flight', 'pvp'])
  assert.deepEqual(battleModes, [false, true, 'clash'])
  assert.deepEqual(allModes, ['flight', 'pvp', false, true, 'clash'])
  assert.deepEqual(allModes.map(isOpenWorldMode), [true, true, false, false, false])
  assert.deepEqual(battleModes.map((m) => modeIndex(m)), [0, 1, 2])
  assert.deepEqual(openWorldModes.map((m) => modeIndex(m)), [3, 4])
  assert.equal(new Set(allModes.map(modeIndex)).size, allModes.length)
  assert.deepEqual(allModes.map((m) => offlineMode(m)), ['flight', 'flight', 'practice', 'relay', 'clash'])
  assert.deepEqual(allModes.map((m) => publicMode(m)), ['flight', 'pvp', 'quick', 'relay', 'clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, en)), ['Deck control', 'Sky relay', 'Kowloon Clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, zh)), ['甲板搶點', '維港接力', '九龍激戰'])
  assert.deepEqual(openWorldModes.map((m) => modeShortName(m, en)), ['Open world', 'Open world PvP'])
  assert.deepEqual(openWorldModes.map((m) => modeShortName(m, zh)), ['和平世界', '自由混戰'])
  for (const t of [en, zh]) {
    const hints = allModes.map((m) => modeHint(m, t))
    assert.equal(new Set(hints).size, allModes.length)
    assert.ok(hints.every((h) => typeof h === 'string' && h.length > 0))
  }
  assert.match(modeHint('flight', en), /no ai/i)
  assert.match(modeHint('pvp', en), /no ai/i)
  assert.match(modeHint('flight', zh), /無 AI/)
  assert.match(modeHint('pvp', zh), /無 AI/)
})

test('default preference is open-world free flight, legacy options migrate cleanly, and all transitions round-trip', () => {
  assert.equal(preferredMode({}), 'flight')
  assert.equal(preferredMode({ relay: false }), 'flight')
  assert.equal(preferredMode({ relay: true, clash: true }), 'flight')
  assert.equal(preferredMode(readOptions({}, 'Aster')), 'flight')
  assert.equal(preferredMode(readOptions({ relay: false }, 'Aster')), 'flight')
  assert.equal(preferredMode(readOptions({ relay: true, clash: true }, 'Aster')), 'flight')
  assert.equal(preferredMode(readOptions({ mode: 'invalid' }, 'Aster')), 'flight')
  assert.equal(readOptions({ relay: true }, 'Aster').relay, true)
  assert.equal(readOptions({ clash: true }, 'Aster').clash, true)
  assert.equal(preferredMode(readOptions({ mode: 'clash', relay: true, clash: true }, 'Aster')), 'clash')
  assert.equal(preferredMode(readOptions({ mode: 'deck' }, 'Aster')), false)
  assert.equal(preferredMode(readOptions({ mode: 'relay' }, 'Aster')), true)
  assert.equal(preferredMode(readOptions({ mode: 'pvp' }, 'Aster')), 'pvp')
  for (const from of [...allModes, 'both']) {
    const base = from === 'both' ? { relay: true, clash: true } : selectMode(readOptions({}, 'Aster'), from)
    for (const to of allModes) {
      const next = selectMode({ ...base }, to)
      assert.equal(preferredMode(next), to)
      assert.equal(Boolean(next.relay), to === true)
      assert.equal(Boolean(next.clash), to === 'clash')
      assert.equal(preferredMode(readOptions(next, 'Aster')), to)
    }
  }
})

test('all valid invitation forms use the right battle rules', () => {
  for (const [room, expected] of rooms) assert.equal(roomMode(room), expected)
})

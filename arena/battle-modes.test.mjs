import test from 'node:test'
import assert from 'node:assert/strict'
import { battleModes, modeHint, modeIndex, modeName, offlineMode, preferredMode, publicMode, roomMode, selectMode } from './battle-modes.mjs'
import { readOptions } from './options.mjs'

const raw = '0123456789abcdef0123456789abcdef'
const en = (a) => a, zh = (_a, b) => b
const rooms = [
  ['quick', false], ['relay', true], ['clash', 'clash'], ['a12345678901', false],
  ...[0, 1, 2, 3].flatMap((n) => [[`r${n}-${raw}`, false], [`air-r${n}-${raw}`, true], [`city-r${n}-${raw}`, 'clash']]),
]

test('mode metadata, indices, labels, and hints', () => {
  assert.deepEqual(battleModes, [false, true, 'clash'])
  assert.deepEqual(battleModes.map((m) => modeIndex(m)), [0, 1, 2])
  assert.deepEqual(battleModes.map((m) => offlineMode(m)), ['practice', 'relay', 'clash'])
  assert.deepEqual(battleModes.map((m) => publicMode(m)), ['quick', 'relay', 'clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, en)), ['Deck control', 'Sky relay', 'Kowloon Clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, zh)), ['甲板搶點', '維港接力', '九龍激戰'])
  for (const t of [en, zh]) {
    const hints = battleModes.map((m) => modeHint(m, t))
    assert.equal(new Set(hints).size, 3)
    assert.ok(hints.every((h) => typeof h === 'string' && h.length > 0))
  }
})

test('options, clash precedence, and all mode transitions', () => {
  assert.equal(preferredMode({}), false)
  assert.equal(preferredMode({ relay: true, clash: true }), 'clash')
  assert.equal(readOptions({ relay: true }, 'Aster').relay, true)
  assert.equal(readOptions({ clash: true }, 'Aster').clash, true)
  assert.equal(preferredMode(readOptions({ relay: true, clash: true }, 'Aster')), 'clash')
  for (const from of [...battleModes, 'both']) {
    const base = from === 'both' ? { relay: true, clash: true } : selectMode(readOptions({}, 'Aster'), from)
    for (const to of battleModes) {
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

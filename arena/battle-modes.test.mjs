import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allModes, battleModes, isOpenWorldMode, modeBadge, modeHint, modeIndex, modeName, modeShortName,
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

test('mode metadata, indices, labels, badges, and hints distinguish PvP from Peaceful sightseeing', () => {
  assert.deepEqual(openWorldModes, ['pvp', 'flight'])
  assert.deepEqual(battleModes, [false, true, 'clash'])
  assert.deepEqual(allModes, ['pvp', 'flight', false, true, 'clash'])
  assert.deepEqual(allModes.map(isOpenWorldMode), [true, true, false, false, false])
  assert.deepEqual(battleModes.map((m) => modeIndex(m)), [0, 1, 2])
  assert.deepEqual(openWorldModes.map((m) => modeIndex(m)), [4, 3])
  assert.equal(new Set(allModes.map(modeIndex)).size, allModes.length)
  assert.deepEqual(allModes.map((m) => offlineMode(m)), ['flight', 'flight', 'practice', 'relay', 'clash'])
  assert.deepEqual(allModes.map((m) => publicMode(m)), ['pvp', 'flight', 'quick', 'relay', 'clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, en)), ['Deck control', 'Sky relay', 'Kowloon Clash'])
  assert.deepEqual(battleModes.map((m) => modeName(m, zh)), ['甲板搶點', '維港接力', '九龍激戰'])
  assert.deepEqual(openWorldModes.map((m) => modeShortName(m, en)), ['Open World PvP', 'Peaceful Only'])
  assert.deepEqual(openWorldModes.map((m) => modeShortName(m, zh)), ['百人混戰 PvP', '純遊覽飛行'])
  assert.match(modeBadge('pvp', en), /pvp/i)
  assert.match(modeBadge('flight', en), /no pvp/i)
  assert.match(modeBadge('pvp', zh), /可互攻/)
  assert.match(modeBadge('flight', zh), /純和平/)
  for (const t of [en, zh]) {
    const hints = allModes.map((m) => modeHint(m, t))
    assert.equal(new Set(hints).size, allModes.length)
    assert.ok(hints.every((h) => typeof h === 'string' && h.length > 0))
  }
  assert.match(modeHint('flight', en), /no pvp/i)
  assert.match(modeHint('pvp', en), /no ai/i)
  assert.match(modeHint('flight', zh), /遊覽飛行/)
  assert.match(modeHint('pvp', zh), /百人/)
})

test('default preference is open-world free flight PvP, legacy options migrate cleanly, and all transitions round-trip', () => {
  assert.equal(preferredMode({}), 'pvp')
  assert.equal(preferredMode({ relay: false }), 'pvp')
  assert.equal(preferredMode({ relay: true, clash: true }), 'pvp')
  assert.equal(preferredMode(readOptions({}, 'Aster')), 'pvp')
  assert.equal(preferredMode(readOptions({ relay: false }, 'Aster')), 'pvp')
  assert.equal(preferredMode(readOptions({ relay: true, clash: true }, 'Aster')), 'pvp')
  assert.equal(preferredMode(readOptions({ mode: 'invalid' }, 'Aster')), 'pvp')
  assert.equal(readOptions({ relay: true }, 'Aster').relay, true)
  assert.equal(readOptions({ clash: true }, 'Aster').clash, true)
  assert.equal(preferredMode(readOptions({ mode: 'clash', relay: true, clash: true }, 'Aster')), 'clash')
  assert.equal(preferredMode(readOptions({ mode: 'deck' }, 'Aster')), false)
  assert.equal(preferredMode(readOptions({ mode: 'relay' }, 'Aster')), true)
  assert.equal(preferredMode(readOptions({ mode: 'flight' }, 'Aster')), 'flight')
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

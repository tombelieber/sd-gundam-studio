import test from 'node:test'
import assert from 'node:assert/strict'
import {encodeBinaryFrame} from './network-binary.mjs'
import {damageChanges} from './network-damage.mjs'
import {
  REPLAY_CODE_ALPHABET,
  REPLAY_MAGIC,
  decodeReplayContainer,
  encodeReplayContainer,
  generateReplayCode,
  gzipBytes,
  isValidReplayCode,
  maybeGunzip,
  normalizeReplayCode
} from './replay-format.mjs'

function sampleState(time, x, hp, damageChunks = [], events = []) {
  return {
    time,
    remaining: Math.max(0, 180 - time),
    capture: 0,
    score: [10, 8],
    owner: 0,
    winner: null,
    contested: false,
    overtime: false,
    relay: false,
    clash: true,
    shared: false,
    pvp: false,
    players: [
      {
        id: 0, team: 0, role: 0, bot: false, dashing: true, guard: 0, stow: false, autoHealing: false,
        target: 1, weapon: 5, name: 'KiraHK',
        x, y: 12.5, z: -20, vx: 6, vy: 0.5, vz: -3, yaw: 1.2, pitch: -0.1,
        hp, maxHp: 420, boost: 80, ammo: 4, skill: 1, sp: 65,
        respawn: 0, shield: 0, invuln: 0, damage: 240, healing: 0,
        kills: 2, deaths: 0, assists: 1
      },
      {
        id: 1, team: 1, role: 1, bot: false, dashing: false, guard: 1, stow: false, autoHealing: false,
        target: 0, weapon: 2, name: 'AthrunTW',
        x: x + 25, y: 14, z: -30, vx: -2, vy: 0, vz: 1, yaw: -2.0, pitch: 0.05,
        hp: 300, maxHp: 560, boost: 50, ammo: 8, skill: 0, sp: 40,
        respawn: 0, shield: 0, invuln: 0, damage: 120, healing: 0,
        kills: 0, deaths: 2, assists: 0
      }
    ],
    damageChunks,
    events
  }
}

test('generateReplayCode and validators use unambiguous 6-char alphabet', () => {
  for (let i = 0; i < 40; i++) {
    const code = generateReplayCode()
    assert.equal(code.length, 6)
    assert.equal(isValidReplayCode(code), true)
    for (const ch of code) assert.ok(REPLAY_CODE_ALPHABET.includes(ch))
  }
  assert.equal(normalizeReplayCode('  hk-7f2q '), 'HK7F2Q')
  assert.equal(isValidReplayCode('HK7F2Q'), true)
  assert.equal(isValidReplayCode('01IOAB'), false)
  assert.equal(isValidReplayCode('SHORT'), false)
  assert.equal(isValidReplayCode('TOOLONG'), false)
})

test('encodeReplayContainer / decodeReplayContainer round-trip frames, events, and cumulative damage', async () => {
  const initDmg = [[100, 25]]
  const f1State = sampleState(1.0, 10, 420, [[100, 25], [205, 40]], [
    {type: 'shot', id: 0, weapon: 5, x: 10, y: 13, z: -20}
  ])
  const f2State = sampleState(1.05, 11.5, 400, [[100, 50], [205, 40], [309, 10]], [
    {type: 'kill', id: 0, target: 1, weapon: 5, x: 36, y: 14, z: -30}
  ])
  const frames = [
    encodeBinaryFrame(f1State, undefined, damageChanges(f1State.damageChunks, initDmg, true)),
    encodeBinaryFrame(f2State, undefined, damageChanges(f2State.damageChunks, f1State.damageChunks, true))
  ]
  const raw = encodeReplayContainer({
    flags: 1 | 2,
    tickHz: 20,
    meta: {
      code: 'HK7F2Q',
      mode: 'pvp',
      roomLabel: 'Victoria Harbour PvP',
      initialDamageChunks: initDmg
    },
    frames
  })
  assert.equal(new DataView(raw.buffer).getUint32(0, true), REPLAY_MAGIC)

  const gz = await gzipBytes(raw)
  assert.equal(gz[0], 0x1f)
  assert.equal(gz[1], 0x8b)
  const inflated = await maybeGunzip(gz)
  const decoded = decodeReplayContainer(inflated)

  assert.equal(decoded.version, 1)
  assert.equal(decoded.tickHz, 20)
  assert.equal(decoded.flags, 3)
  assert.equal(decoded.meta.code, 'HK7F2Q')
  assert.equal(decoded.frames.length, 2)
  assert.equal(decoded.frames[0].shared, true)
  assert.equal(decoded.frames[0].pvp, true)
  assert.equal(decoded.frames[0].players[0].name, 'KiraHK')
  assert.ok(Math.abs(decoded.frames[0].players[0].x - 10) < 0.01)
  assert.equal(decoded.frames[0].events[0].type, 'shot')
  assert.deepEqual(decoded.frames[0].damageChunks, [[100, 25], [205, 40]])
  assert.equal(decoded.frames[1].events[0].type, 'kill')
  assert.deepEqual(decoded.frames[1].damageChunks, [[100, 50], [205, 40], [309, 10]])
})

test('decodeReplayContainer rejects malformed magic or truncated payloads', () => {
  assert.throws(() => decodeReplayContainer(new Uint8Array(4)), RangeError)
  const bad = new Uint8Array(32)
  assert.throws(() => decodeReplayContainer(bad), RangeError)
})

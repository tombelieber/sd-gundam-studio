import test from 'node:test'
import assert from 'node:assert/strict'
import {createReplayPlayer} from './replay-player.mjs'

function makeDecoded() {
  const mk = (time, x, events = []) => ({
    time,
    remaining: 100 - time,
    score: [1, 0],
    owner: 0,
    winner: time >= 2 ? 0 : null,
    shared: true,
    pvp: true,
    damageChunks: [],
    events,
    players: [
      {id: 0, team: 0, role: 0, bot: false, vacant: false, name: 'Kira', x, y: 10, z: 0, vx: 1, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 420, maxHp: 420, deaths: 0, weapon: 5},
      {id: 1, team: 1, role: 1, bot: false, vacant: false, name: 'Shin', x: 50, y: 10, z: 0, vx: 0, vy: 0, vz: 0, yaw: 1, pitch: 0, hp: 300, maxHp: 560, deaths: 0, weapon: 2}
    ]
  })
  return {
    flags: 3,
    tickHz: 2,
    meta: {highlights: [{t: 1.5, type: 'kill', pilot: 'Kira', target: 'Shin'}]},
    frames: [
      mk(0.0, 0),
      mk(0.5, 5, [{type: 'shot', id: 0, weapon: 5}]),
      mk(1.0, 10),
      mk(1.5, 15, [{type: 'kill', id: 0, target: 1}]),
      mk(2.0, 20)
    ]
  }
}

test('replay player interpolates smoothly, emits events once, scrubs, and jumps highlights', () => {
  const player = createReplayPlayer(makeDecoded())
  const s0 = player.sample(0.25)
  assert.ok(Math.abs(s0.me.x - 2.5) < 0.01)
  assert.equal(s0.events.length, 0)

  const s1 = player.sample(0.3) // crosses 0.5
  assert.equal(s1.events.length, 1)
  assert.equal(s1.events[0].type, 'shot')

  const s2 = player.sample(0.05) // stays in [0.5, 1.0)
  assert.equal(s2.events.length, 0)

  // Highlight jump moves just before kill timestamp
  const hit = player.nextHighlight(1)
  assert.equal(hit.type, 'kill')
  assert.ok(Math.abs(player.cursor - 0.3) < 0.05)

  // Cycle pilot switches between Kira and Shin
  assert.equal(player.cyclePilot(1), 1)
  assert.equal(player.sample(0).me.name, 'Shin')

  // Never leaks terminal winner into live render state
  player.seek(2.0)
  assert.equal(player.sample(0).state.winner, null)
})

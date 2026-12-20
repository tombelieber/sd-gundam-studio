import test from 'node:test'
import assert from 'node:assert/strict'
import {createReplayRecorder} from './replay-recorder.mjs'
import {decodeReplayContainer, maybeGunzip} from './replay-format.mjs'

function makeState(time, events = [], damageChunks = []) {
  return {
    time,
    remaining: 180 - time,
    capture: 0,
    score: [5, 3],
    owner: 0,
    winner: null,
    contested: false,
    overtime: false,
    relay: false,
    clash: false,
    shared: true,
    pvp: true,
    damageChunks,
    events,
    players: [
      {
        id: 0, team: 0, role: 0, bot: false, dashing: false, guard: 0, stow: false, autoHealing: false,
        target: 1, weapon: 5, name: 'KiraHK',
        x: time, y: 15, z: -20, vx: 1, vy: 0, vz: 0, yaw: 0.2, pitch: 0,
        hp: 420, maxHp: 420, boost: 100, ammo: 5, skill: 0, sp: 100,
        respawn: 0, shield: 0, invuln: 0, damage: 150, healing: 0,
        kills: 1, deaths: 0, assists: 0
      },
      {
        id: 1, team: 1, role: 1, bot: false, dashing: false, guard: 0, stow: false, autoHealing: false,
        target: -1, weapon: 2, name: 'Shin',
        x: time + 20, y: 15, z: -20, vx: 0, vy: 0, vz: 0, yaw: -1.5, pitch: 0,
        hp: 200, maxHp: 560, boost: 80, ammo: 8, skill: 0, sp: 50,
        respawn: 0, shield: 0, invuln: 0, damage: 0, healing: 0,
        kills: 0, deaths: 1, assists: 0
      }
    ]
  }
}

test('open-world recorder accumulates skipped-tick events so zero shots/kills are lost', async () => {
  const stored = new Map()
  let recordedMeta = null
  const env = {
    REPLAYS: {
      put: async (key, bytes) => { stored.set(key, bytes) }
    },
    PILOTS: {
      idFromName: name => name,
      get: () => ({
        recordReplay: async meta => { recordedMeta = meta }
      })
    }
  }
  const recorder = createReplayRecorder({
    room: 'pvp',
    mode: 'pvp',
    isPublic: true,
    region: 'apac',
    tickHz: 60,
    openWorld: true,
    pvp: true
  })
  const slots = [{id: 0}, {id: 1}]

  // Tick 0 sampled, tick 1 skipped (shot event), tick 2 skipped (burst event), tick 3 sampled
  for (let i = 0; i < 36; i++) {
    const events = i === 1
      ? [{type: 'shot', id: 0, weapon: 5, x: 1, y: 15, z: -20}]
      : i === 2
        ? [{type: 'burst', id: 0, weapon: 8}]
        : i === 5
          ? [{type: 'kill', id: 0, target: 1, weapon: 5, x: 25, y: 15, z: -20}]
          : []
    recorder.captureTick(makeState(i * (1 / 60), events, i >= 5 ? [[10, 25]] : []), slots, 1000 + i * 16)
  }

  const res = recorder.flush('clip', {env, origin: 'https://sd-gundam-studio.tomtang3.ai', now: 2000})
  assert.ok(res)
  assert.equal(res.peakHumans, 2)
  assert.equal(res.totalKills, 1)
  const uploaded = await res.uploadPromise
  assert.equal(uploaded.ok, true)
  assert.ok(recordedMeta)
  assert.equal(recordedMeta.roomLabel, 'Victoria Harbour PvP')
  assert.equal(recordedMeta.highlights.some(h => h.type === 'burst'), true)
  assert.equal(recordedMeta.highlights.some(h => h.type === 'kill'), true)

  const gz = stored.get(recordedMeta.r2Key)
  assert.ok(gz)
  const decoded = decodeReplayContainer(await maybeGunzip(gz))
  const allEvents = decoded.frames.flatMap(f => f.events)
  assert.equal(allEvents.some(e => e.type === 'shot'), true)
  assert.equal(allEvents.some(e => e.type === 'burst'), true)
  assert.equal(allEvents.some(e => e.type === 'kill'), true)
})

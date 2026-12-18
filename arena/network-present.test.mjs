import assert from 'node:assert/strict'
import {test} from 'node:test'
import {blocked} from './map.mjs'
import {smoother} from './network-smoothing.mjs'
import {tick} from './network-wire.mjs'

function frame(time, extra = {}) {
  const p = {role:0, name:'Test', bot:false, deaths:0, hp:420, invuln:0, yaw:0, pitch:0, y:29}
  return {time, winner:null, damageChunks:[], score:[2,1], events:[], players:[
    {...p, id:0, team:0, x:0, z:20},
    {...p, id:1, team:1, x:10*time-20, z:0, ...extra}
  ]}
}

test('a seated pilot gets bounded earlier remote motion after stable arrivals at 60–144 Hz', () => {
  for (const fps of [30, 60, 90, 120, 144]) {
    const live = smoother(), conservative = smoother()
    let n = 0, latest, previous = 0, old = 0, advanced = 0
    for (let i = 0; i < fps * 5; i++) {
      const t = (i + .35) / fps
      while (n * tick <= t) {
        const time = n * tick
        if (time < 2.5 || time > 2.64) {
          latest = frame(time)
          live.push(latest, time * 1000)
          conservative.push(latest, time * 1000 + (n % 2 ? 11 : 0))
        }
        n++
      }
      const a = live.sample(1 / fps, null, 0)
      const b = conservative.sample(1 / fps, null, 0)
      assert.deepEqual(a.players[0], latest.players[0])
      assert.deepEqual(a.score, latest.score)
      assert.equal(a.time, latest.time)
      const pose = (a.players[1].x + 20) / 10
      const base = (b.players[1].x + 20) / 10
      const lead = pose - base
      assert.ok(pose >= previous - 1e-8 && pose <= latest.time + 1e-8)
      assert.ok(lead >= -1e-8 && lead <= Math.min(.018, .7 * (latest.time - base)) + 1e-8)
      if (base > old + 1e-7) assert.ok(pose > previous)
      if (t < 1 || fps === 30 || (t > 2.9 && t < 3.5)) assert.ok(lead < 1e-8)
      if (lead > .016) advanced++
      previous = pose
      old = base
    }
    if (fps >= 60) assert.ok(advanced > fps)
    live.push(frame(0), 5010)
    assert.equal(live.sample(1 / fps, null, 0).players[1].x, -20)
  }
})

test('an equal authoritative timestamp cannot put NaN in a remote transform', () => {
  const s = smoother()
  s.push(frame(0), 10)
  s.push(frame(0, {x:-18, yaw:1}), 11)
  const peer = s.sample(1/120, null, 0).players[1]
  assert.equal(peer.x, -18)
  assert.ok(Number.isFinite(peer.yaw))
})

test('a short segment through solid cover shows only confirmed endpoints', () => {
  const s = smoother()
  const a = {x:-34, y:0, z:23.8}, b = {...a, z:28.2}
  assert.ok(blocked({...a, y:1.6}, {...b, y:1.6}))
  const shown = new Set()
  for (let i = 0; i <= 220; i++) {
    if (i % 4 === 0) s.push(frame(i / 120, i < 192 ? a : b), i * 1000 / 120)
    const peer = s.sample(1 / 120, null, 0).players[1]
    assert.ok(peer.z === a.z || peer.z === b.z)
    shown.add(peer.z)
  }
  assert.equal(shown.size, 2)
})

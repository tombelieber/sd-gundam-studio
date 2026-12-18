import test from 'node:test'
import assert from 'node:assert/strict'
import { makeBank } from './locomotion-carve.mjs'

const vel = (s, y) => [s * Math.sin(y), -s * Math.cos(y)]
const sineYaw = (t) => 0.5 * Math.sin(0.47 * 2 * Math.PI * t)
const maxDiff = (a, b) => Math.max(...[...a].map(([k, v]) => Math.abs(v - b.get(k))))

function runArc(speed, omega, dur, hz = 60, y0 = 0) {
  const upd = makeBank(),
    dt = 1 / hz,
    n = Math.round(dur * hz)
  let r = 0
  for (let i = 0; i <= n; i++) r = upd(...vel(speed, y0 + omega * i * dt), dt, false)
  return r
}

function sampleSine(hz, dur = 4, holdHz = 0) {
  const upd = makeBank(),
    dt = 1 / hz,
    pts = new Map()
  let min = Infinity,
    max = -Infinity
  for (let i = 0, n = Math.round(dur * hz); i <= n; i++) {
    const t = i * dt,
      ts = holdHz ? Math.floor(t * holdHz + 1e-9) / holdHz : t
    const r = upd(...vel(70, sineYaw(ts)), dt, false)
    if (r < min) min = r
    if (r > max) max = r
    const k = Math.round(t * 30)
    if (Math.abs(t - k / 30) < 1e-6) pts.set(k, r)
  }
  return { pts, min, max }
}

test('speed thresholds, no steering, and steady turn bank', () => {
  for (const s of [0, 15, 29.9]) assert.ok(Math.abs(runArc(s, 1.5, 0.6)) < 1e-6)
  for (const y of [0, 1.1, Math.PI]) assert.ok(Math.abs(runArc(70, 0, 0.6, 60, y)) < 1e-6)
  assert.ok(runArc(56, 1.5, 0.6) > 0.1)
  const r45 = runArc(70, 1.5, 0.45),
    r1 = runArc(70, 1.5, 1),
    l45 = runArc(70, -1.5, 0.45)
  assert.ok(r45 >= 0.4 && r45 <= 0.5 && r1 >= 0.4 && r1 <= 0.5)
  assert.ok(l45 <= -0.4 && l45 >= -0.5 && Math.abs(r45 + l45) < 1e-4)
})

test('sine carve invariance across 30/60/120/240Hz and variable dt', () => {
  const runs = [30, 60, 120, 240].map((hz) => sampleSine(hz))
  const ref = runs[3]
  assert.ok(Math.abs(ref.max - 0.44) < 0.045 && Math.abs(ref.min + 0.44) < 0.045)
  for (const r of runs) assert.ok(maxDiff(r.pts, ref.pts) < 0.026)
  const upd = makeBank(),
    vpts = new Map(),
    splits = [[1], [0.5, 0.5], [0.25, 0.75], [0.2, 0.3, 0.5]]
  let t = 0
  vpts.set(0, upd(...vel(70, sineYaw(0)), 1 / 60, false))
  for (let k = 1; k <= 120; k++) {
    let r = 0
    for (const f of splits[k % splits.length]) r = upd(...vel(70, sineYaw((t += f / 30))), f / 30, false)
    vpts.set(k, r)
  }
  assert.ok(maxDiff(vpts, ref.pts) < 0.026)
})

test('60Hz physics repeated at 120/240Hz display stays within 0.055 rad', () => {
  const base = sampleSine(60).pts
  assert.ok(maxDiff(sampleSine(120, 4, 60).pts, base) < 0.055)
  assert.ok(maxDiff(sampleSine(240, 4, 60).pts, base) < 0.055)
})

test('pi wrap continuity and sharp reversal suppression', () => {
  const a = makeBank(),
    b = makeBank(),
    c = makeBank()
  for (let i = 0; i <= 36; i++) {
    const y = (1.5 * i) / 60,
      ra = a(...vel(70, y), 1 / 60, false)
    assert.ok(Math.abs(ra - b(...vel(70, Math.PI - 0.3 + y), 1 / 60, false)) < 1e-4)
    assert.ok(Math.abs(ra + c(...vel(70, -Math.PI + 0.3 - y), 1 / 60, false)) < 1e-4)
  }
  for (const flip of [Math.PI, Math.PI - 0.08]) {
    const upd = makeBank()
    for (let i = 0; i < 15; i++) upd(...vel(70, 0), 1 / 60, false)
    let peak = 0
    for (let i = 0; i < 10; i++) peak = Math.max(peak, Math.abs(upd(...vel(70, flip), 1 / 60, false)))
    assert.ok(peak < (flip === Math.PI ? 0.05 : 0.15))
  }
})

test('fresh flag and dt > 0.12 hitch reset bank cleanly', () => {
  for (const [dt, fresh] of [
    [1 / 60, true],
    [0.13, false],
  ]) {
    const upd = makeBank()
    let r = 0
    for (let i = 0; i <= 36; i++) r = upd(...vel(70, (1.5 * i) / 60), 1 / 60, false)
    assert.ok(r > 0.35 && Math.abs(upd(...vel(70, 2.2), dt, fresh)) < 1e-6)
    assert.ok(Math.abs(upd(...vel(70, 2.2), 1 / 60, false)) < 1e-6)
  }
})

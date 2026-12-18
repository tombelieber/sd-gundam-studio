import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { recovery } from './aim-recovery.mjs'

const RATES = [60, 120, 240]
const RELEASE_START = 0.154
const RELEASE_END = 0.223
const EPS = 1e-5
const RAD_TO_DEG = 180 / Math.PI

const clamp01 = (v) => Math.max(0, Math.min(1, v))

const smoothstep = (edge0, edge1, x) => {
  const u = clamp01((x - edge0) / (edge1 - edge0))
  return u * u * (3 - 2 * u)
}

const baseWeight = (t) => (t <= RELEASE_START ? 1 : 1 - smoothstep(RELEASE_START, RELEASE_END, t))

const isFiniteVec = (v) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

function simulate({ hit, speed = 70, hz = 60, duration = 0.28 }) {
  const recover = recovery()
  const steps = Math.ceil(duration * hz)
  const samples = []

  for (let i = 0; i <= steps; i++) {
    const elapsed = i / hz
    const weight = baseWeight(elapsed)
    const travel = speed * elapsed
    const pivot = new Vector3(0, 1.6, -travel)
    const focus = new Vector3(0, 1.6, -54 - travel)
    const original = focus.clone().lerp(hit, weight)
    const out = new Vector3()

    const returned = recover(out, pivot, focus, hit, elapsed, speed, weight)
    assert.strictEqual(returned, out)
    assert.ok(isFiniteVec(out), `non-finite output at t=${elapsed} (${hz}Hz)`)

    const offset = out.clone().sub(pivot)
    const dir = offset.lengthSq() > 1e-12 ? offset.normalize() : null
    const focusDir = focus.clone().sub(pivot).normalize()

    samples.push({ elapsed, weight, pivot, focus, original, out, dir, focusDir })
  }

  return samples
}

function assertRecoveredTrajectory(samples, hit, hz, label) {
  assert.ok(samples[0].out.distanceTo(hit) <= EPS, `${label} (${hz}Hz): initial hit must be preserved`)

  let maxDegPer60Hz = 0
  let prevAfterOvertakeAngle = null

  for (let i = 0; i < samples.length; i++) {
    const curr = samples[i]
    assert.ok(curr.dir, `${label} (${hz}Hz): aim direction degenerate at t=${curr.elapsed}`)

    if (i > 0) {
      const prev = samples[i - 1]
      const degPer60Hz = prev.dir.angleTo(curr.dir) * RAD_TO_DEG * (hz / 60)
      if (degPer60Hz > maxDegPer60Hz) maxDegPer60Hz = degPer60Hz
    }

    const overtaken = hit.z >= curr.pivot.z
    if (overtaken) {
      assert.ok(
        curr.dir.dot(curr.focusDir) > 0,
        `${label} (${hz}Hz): aim reversed behind pivot at t=${curr.elapsed}`,
      )
      const angleToFocus = curr.dir.angleTo(curr.focusDir)
      if (prevAfterOvertakeAngle !== null) {
        assert.ok(
          angleToFocus <= prevAfterOvertakeAngle + 1e-4,
          `${label} (${hz}Hz): aim reversed away from focus after overtake at t=${curr.elapsed}`,
        )
      }
      prevAfterOvertakeAngle = angleToFocus
    }

    if (curr.weight === 0) {
      assert.ok(
        curr.out.distanceTo(curr.focus) <= EPS,
        `${label} (${hz}Hz): release target changed at t=${curr.elapsed}`,
      )
    }
  }

  assert.ok(
    maxDegPer60Hz <= 18,
    `${label} (${hz}Hz): angular speed ${maxDegPer60Hz.toFixed(2)} deg/60Hz exceeded 18`,
  )
}

test('10u fast overtake hit caps recenter angular speed across 60-240Hz without reversal', () => {
  const hit = new Vector3(0, 0, -10.2)

  for (const hz of RATES) {
    const samples = simulate({ hit, speed: 70, hz })
    assertRecoveredTrajectory(samples, hit, hz, 'center-10u')
  }
})

test('nearest oblique left and right shots to 10m both sides recenter smoothly and symmetrically', () => {
  const leftHit = new Vector3(-10, 0, -10.2)
  const rightHit = new Vector3(10, 0, -10.2)

  for (const hz of RATES) {
    const leftSamples = simulate({ hit: leftHit, speed: 70, hz })
    const rightSamples = simulate({ hit: rightHit, speed: 70, hz })

    assertRecoveredTrajectory(leftSamples, leftHit, hz, 'oblique-left-10m')
    assertRecoveredTrajectory(rightSamples, rightHit, hz, 'oblique-right-10m')

    for (let i = 0; i < leftSamples.length; i++) {
      const l = leftSamples[i]
      const r = rightSamples[i]

      assert.ok(l.dir.x <= 1e-4, `left shot overshot right at t=${l.elapsed} (${hz}Hz)`)
      assert.ok(r.dir.x >= -1e-4, `right shot overshot left at t=${r.elapsed} (${hz}Hz)`)
      assert.ok(Math.abs(l.out.x + r.out.x) <= EPS, `x asymmetry at t=${l.elapsed} (${hz}Hz)`)
      assert.ok(Math.abs(l.out.y - r.out.y) <= EPS, `y asymmetry at t=${l.elapsed} (${hz}Hz)`)
      assert.ok(Math.abs(l.out.z - r.out.z) <= EPS, `z asymmetry at t=${l.elapsed} (${hz}Hz)`)
    }
  }
})

test('slow 0.2u/s and long 100u hits remain unchanged through release', () => {
  const cases = [
    { name: 'slow-0.2u/s', hit: new Vector3(0, 0, -10.2), speed: 0.2 },
    { name: 'long-100u', hit: new Vector3(0, 0, -100), speed: 70 },
  ]

  for (const { name, hit, speed } of cases) {
    for (const hz of RATES) {
      const samples = simulate({ hit, speed, hz })
      for (const s of samples) {
        assert.ok(
          s.out.distanceTo(s.original) <= EPS,
          `${name} (${hz}Hz): modified target at t=${s.elapsed}`,
        )
      }
    }
  }
})

test('coincident hits stay finite, avoid reversal, and release cleanly to focus', () => {
  const cases = [
    { name: 'initial-coincident-moving', hit: new Vector3(0, 1.6, 0), speed: 70 },
    { name: 'initial-coincident-static', hit: new Vector3(0, 1.6, 0), speed: 0 },
    { name: 'midflight-coincident', hit: new Vector3(0, 1.6, -10.2), speed: 70 },
  ]

  for (const { name, hit, speed } of cases) {
    for (const hz of [60, 240]) {
      const samples = simulate({ hit, speed, hz })
      for (const s of samples) {
        assert.ok(isFiniteVec(s.out), `${name} (${hz}Hz): non-finite at t=${s.elapsed}`)
        if (s.weight === 0) {
          assert.ok(
            s.out.distanceTo(s.focus) <= EPS,
            `${name} (${hz}Hz): release target changed at t=${s.elapsed}`,
          )
        }
        if (speed > 0 && hit.z > s.pivot.z && s.dir) {
          assert.ok(
            s.dir.dot(s.focusDir) > 0,
            `${name} (${hz}Hz): reversed after passing coincident hit at t=${s.elapsed}`,
          )
        }
      }
    }
  }
})

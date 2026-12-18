import test from 'node:test'
import assert from 'node:assert/strict'
import { radarLayout } from './hud.mjs'

const PAD = 12
const makeGuard = (w, h, pad = PAD) => ({ right: w - pad, width: 44, top: h - 405 })

const guardClearance = ({ rX, rY, radius }, guard) => {
  const dx = Math.max(guard.right - guard.width - rX, 0, rX - guard.right)
  const dy = Math.max(guard.top - rY, 0)
  return Math.hypot(dx, dy) - radius
}

test('normal desktop places radar at pad + radius with min 35px radius', () => {
  const out = radarLayout(1280, 720, 16, 0, false, false, null)
  assert.ok(out.radius >= 35)
  assert.equal(out.rY, 16 + out.radius)
})

test('standard portraits without flight preserve r=35 and top=80', () => {
  for (const [w, h] of [[320, 568], [390, 844]]) {
    const guard = makeGuard(w, h)
    const out = radarLayout(w, h, PAD, 0, true, false, guard)
    assert.equal(out.radius, 35)
    assert.equal(out.rY - out.radius, 80)
    assert.ok(guardClearance(out, guard) >= 5)
  }
})

test('short portraits keep >=5px guard clearance and constrain score lane when top < 65', () => {
  for (const [w, h] of [[320, 480], [375, 540]]) {
    const guard = makeGuard(w, h)
    for (const flight of [false, true]) {
      const out = radarLayout(w, h, PAD, 0, true, flight, guard)
      const top = out.rY - out.radius
      assert.ok(out.radius > 0 && top >= 0 && out.rX - out.radius >= 0 && out.rX + out.radius <= w)
      assert.ok(guardClearance(out, guard) >= 5)
      if (top < 65) assert.ok(out.right <= out.rX - out.radius - 8)
    }
  }
})

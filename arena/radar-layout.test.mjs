import test from 'node:test'
import assert from 'node:assert/strict'
import { radarLayout } from './hud.mjs'
import { freeLimits } from './flight-limits.mjs'
import { radar, createMapZoom, classifyRadarContact, collectMinimapContacts } from './radar.mjs'
import { suggestedInitialZoom, computeFullMapLayout } from './map-zoom.mjs'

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

function fakeCanvas(width = 100, height = 100) {
  const fills = []
  const texts = []
  let fillStyle = ''
  const noop = () => {}
  const ctx = new Proxy({
    get fillStyle() { return fillStyle },
    set fillStyle(v) { fillStyle = v },
    fill() { fills.push(fillStyle) },
    fillRect() { fills.push(fillStyle) },
    fillText(t) { texts.push(String(t)) },
    measureText(t) { return { width: String(t).length * 6 } },
    createLinearGradient() { return { addColorStop: noop } },
    createRadialGradient() { return { addColorStop: noop } }
  }, { get: (obj, k) => (k in obj ? obj[k] : noop) })
  return { width, height, getContext: () => ctx, fills, texts, ctx }
}

test('minimap renders red enemy spots in Open World PvP and wide-scan badge when zoomed out', () => {
  const origOffscreen = globalThis.OffscreenCanvas
  globalThis.OffscreenCanvas = class {
    constructor(w, h) {
      const c = fakeCanvas(w, h)
      this.width = w
      this.height = h
      this.getContext = c.getContext
    }
  }
  try {
    const r = radar()
    const mapZoom = createMapZoom({ minimapWide: true })
    const me = { id: 0, team: 0, x: 0, y: 18, z: 0, yaw: 0, hp: 420 }
    const nearEnemy = { id: 1, team: 0, x: 40, y: 30, z: -20, hp: 420, name: 'Rival' }
    const farEnemy = { id: 2, team: 2, x: 520, y: 18, z: 0, hp: 420, name: 'FarRival' }
    const pvpState = {
      time: 8,
      flight: true,
      shared: true,
      pvp: true,
      airspace: freeLimits,
      damageChunks: [],
      players: [me, nearEnemy, farEnemy]
    }
    assert.equal(classifyRadarContact(pvpState, me, nearEnemy), 'enemy')
    const collected = collectMinimapContacts(pvpState, me, 56, 0.25)
    assert.equal(collected.onRadar.length, 1)
    assert.equal(collected.offRadar.length, 1)

    const out = fakeCanvas(400, 400)
    r.draw(out.ctx, pvpState, me, 200, 200, 60, 0, 'en', null, { now: 8, mapZoom })
    assert.ok(out.fills.includes('#ff4545'), 'minimap must draw unmistakable #ff4545 red spot')
    assert.ok(out.texts.includes('WIDE'), 'wide minimap zoom must display WIDE indicator')
    assert.deepEqual(r.getMinimapRect(), { x: 140, y: 140, width: 120, height: 120, cx: 200, cy: 200, r: 60 })

    // Peaceful sightseeing keeps pilots cyan, never red
    const peacefulOut = fakeCanvas(400, 400)
    r.draw(peacefulOut.ctx, { ...pvpState, pvp: false }, me, 200, 200, 60, 0, 'en', null, { now: 8 })
    assert.equal(peacefulOut.fills.includes('#ff4545'), false)
    assert.ok(peacefulOut.fills.includes('#54ebff'))

    r.dispose()
  } finally {
    globalThis.OffscreenCanvas = origOffscreen
  }
})

test('suggestedInitialZoom zooms in on bounded Practice/Match arenas and touch map uses 44px close target', () => {
  const matchLimits = { west: -160, east: 160, north: -120, south: undefined }
  assert.equal(suggestedInitialZoom(matchLimits), 3.6)
  assert.equal(suggestedInitialZoom(freeLimits), 1)

  const layout = computeFullMapLayout(390, 844, { touch: true })
  assert.ok(layout.buttons.close.width >= 44 && layout.buttons.close.height >= 44, 'touch full-map close button >= 44px')
})

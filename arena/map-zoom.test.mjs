import test from 'node:test'
import assert from 'node:assert/strict'
import { freeLimits, matchLimits } from './flight-limits.mjs'
import { clashBounds } from './clash-site.mjs'
import {
  MAP_ZOOM_MIN,
  MAP_ZOOM_MAX,
  MINIMAP_COMPACT_MULT,
  MINIMAP_WIDE_MULT,
  ELEVATION_THRESHOLD_UNITS,
  clampZoom,
  worldBounds,
  mapLimitsForState,
  clampPan,
  computeMapViewport,
  computeFullMapLayout,
  hitTestMapControls,
  classifyRadarContact,
  elevationIndicator,
  collectMinimapContacts,
  collectFullMapContacts,
  createMapZoom
} from './map-zoom.mjs'
import { radar, visibleContact } from './radar.mjs'

const near = (a, b, eps = 1e-3, msg = '') =>
  assert.ok(Math.abs(a - b) <= eps, msg || `expected ${a} ≈ ${b} (±${eps})`)

function mockCanvasContext() {
  const fills = []
  const strokes = []
  const texts = []
  let fillStyle = ''
  let strokeStyle = ''
  const noop = () => {}
  const ctx = new Proxy({
    get fillStyle() { return fillStyle },
    set fillStyle(v) { fillStyle = v },
    get strokeStyle() { return strokeStyle },
    set strokeStyle(v) { strokeStyle = v },
    fill() { fills.push(fillStyle) },
    fillRect() { fills.push(fillStyle) },
    stroke() { strokes.push(strokeStyle) },
    strokeRect() { strokes.push(strokeStyle) },
    fillText(text) { texts.push(String(text)) },
    measureText(text) { return { width: String(text).length * 7 } },
    createLinearGradient() { return { addColorStop: noop } },
    createRadialGradient() { return { addColorStop: noop } },
    canvas: { width: 1280, height: 720 }
  }, { get: (obj, key) => (key in obj ? obj[key] : noop) })
  return { ctx, fills, strokes, texts }
}

test('zoom clamping stays strictly within 1.0x..6.0x across all controls', () => {
  assert.equal(clampZoom(0.2), MAP_ZOOM_MIN)
  assert.equal(clampZoom(-5), MAP_ZOOM_MIN)
  assert.equal(clampZoom(NaN), MAP_ZOOM_MIN)
  assert.equal(clampZoom(12), MAP_ZOOM_MAX)
  assert.equal(clampZoom(3.5), 3.5)

  const layout = computeFullMapLayout(1280, 720)
  const ctl = createMapZoom()
  ctl.openMap({ x: 0, z: 0 }, freeLimits, { rect: layout.viewport })
  assert.equal(ctl.zoom, 1.0)

  for (let i = 0; i < 20; i++) ctl.zoomStep(1, layout.viewport, freeLimits)
  assert.equal(ctl.targetZoom, MAP_ZOOM_MAX)
  ctl.step(0.016, true, layout.viewport, freeLimits)
  assert.equal(ctl.zoom, MAP_ZOOM_MAX)

  for (let i = 0; i < 20; i++) ctl.zoomStep(-1, layout.viewport, freeLimits)
  assert.equal(ctl.targetZoom, MAP_ZOOM_MIN)
  ctl.step(0.016, true, layout.viewport, freeLimits)
  assert.equal(ctl.zoom, MAP_ZOOM_MIN)
})

test('wheel zoom anchors smoothly toward cursor and interpolates without overshoot', () => {
  const layout = computeFullMapLayout(1280, 720)
  const vpRect = layout.viewport
  const ctl = createMapZoom()
  ctl.openMap({ x: 0, z: 0 }, freeLimits, { rect: vpRect })

  // Zoom in at a point right of center (East Kowloon / Causeway Bay)
  const cursorX = vpRect.x + vpRect.width * 0.72
  const cursorY = vpRect.y + vpRect.height * 0.38
  const vpBefore = computeMapViewport({ zoom: ctl.targetZoom, cx: ctl.targetCx, cz: ctl.targetCz }, vpRect, freeLimits)
  const worldBefore = vpBefore.screenToWorld(cursorX, cursorY)

  // Negative deltaY scrolls up -> zooms in
  ctl.handleWheel(-120, cursorX, cursorY, layout, freeLimits)
  assert.ok(ctl.targetZoom > 1.2 && ctl.targetZoom < 2.0)
  // Smooth interpolation moves gradually when reduced=false
  const prevZoom = ctl.zoom
  ctl.step(1 / 60, false, vpRect, freeLimits)
  assert.ok(ctl.zoom > prevZoom && ctl.zoom < ctl.targetZoom)

  // Converge smoothly
  for (let i = 0; i < 90; i++) ctl.step(1 / 60, false, vpRect, freeLimits)
  near(ctl.zoom, ctl.targetZoom, 1e-2)

  // Zoom further so pan is unconstrained and verify cursor anchor preservation
  const midTarget = computeMapViewport({ zoom: ctl.targetZoom, cx: ctl.targetCx, cz: ctl.targetCz }, vpRect, freeLimits)
  const anchorWorld = midTarget.screenToWorld(cursorX, cursorY)
  ctl.handleWheel(-120, cursorX, cursorY, layout, freeLimits)
  const afterTarget = computeMapViewport({ zoom: ctl.targetZoom, cx: ctl.targetCx, cz: ctl.targetCz }, vpRect, freeLimits)
  const screenAfter = afterTarget.worldToScreen(anchorWorld.x, anchorWorld.z)
  // Cursor anchor should remain close to cursor (or clamped smoothly toward harbour edge)
  assert.ok(Math.hypot(screenAfter.x - cursorX, screenAfter.y - cursorY) < 40)
  assert.ok(ctl.targetCx > worldBefore.x * 0.1 || ctl.targetCx > 0)
})

test('drag pan moves camera in grabbed direction and clamps cleanly to world bounds', () => {
  const layout = computeFullMapLayout(1280, 720)
  const vpRect = layout.viewport
  const ctl = createMapZoom()
  ctl.openMap({ x: 0, z: 0 }, freeLimits, { rect: vpRect })
  ctl.setZoom(3.5, null, null, vpRect, freeLimits)
  ctl.step(0.1, true, vpRect, freeLimits)

  const startCx = ctl.cx
  const startCz = ctl.cz
  const midX = vpRect.x + vpRect.width / 2
  const midY = vpRect.y + vpRect.height / 2

  ctl.handlePointerDown(midX, midY, layout)
  const move = ctl.handlePointerMove(midX + 80, midY - 60, layout, freeLimits)
  assert.equal(move.dragged, true)
  // Dragging map RIGHT moves viewport center WEST (smaller cx); dragging UP moves center SOUTH (larger cz)
  assert.ok(ctl.cx < startCx)
  assert.ok(ctl.cz > startCz)

  // Dragging release returns 'pan' and never accidentally closes map
  const up = ctl.handlePointerUp(layout.buttons.close.x + 5, layout.buttons.close.y + 5, layout, { x: 0, z: 0 }, freeLimits)
  assert.equal(up.action, 'pan')
  assert.equal(ctl.open, true)

  // Extreme drag must stay strictly clamped inside world bounds
  ctl.beginDrag(midX, midY)
  ctl.moveDrag(midX - 50000, midY - 50000, vpRect, freeLimits)
  ctl.endDrag()
  const bounds = worldBounds(freeLimits)
  assert.ok(ctl.cx >= bounds.minX && ctl.cx <= bounds.maxX)
  assert.ok(ctl.cz >= bounds.minZ && ctl.cz <= bounds.maxZ)

  // Also test asymmetric Kowloon Clash bounds (west=52..204, north=-206..-34)
  const clampedClash = clampPan(-999, 999, 4.0, vpRect, clashBounds)
  assert.ok(clampedClash.cx >= clashBounds.west && clampedClash.cx <= clashBounds.x)
  assert.ok(clampedClash.cz >= clashBounds.north && clampedClash.cz <= clashBounds.z)
})

test('touch pinch-to-zoom scales smoothly and keeps zoom within 1x..6x', () => {
  const layout = computeFullMapLayout(390, 844)
  const vpRect = layout.viewport
  const ctl = createMapZoom()
  ctl.openMap({ x: 100, z: 0 }, freeLimits, { rect: vpRect })
  const cx = vpRect.x + vpRect.width / 2
  const cy = vpRect.y + vpRect.height / 2

  ctl.beginPinch({ x: cx - 30, y: cy }, { x: cx + 30, y: cy }, vpRect, freeLimits)
  const z2 = ctl.movePinch({ x: cx - 90, y: cy }, { x: cx + 90, y: cy }, vpRect, freeLimits)
  near(z2, 3.0, 0.05)
  const zMax = ctl.movePinch({ x: cx - 400, y: cy }, { x: cx + 400, y: cy }, vpRect, freeLimits)
  assert.equal(zMax, MAP_ZOOM_MAX)
  ctl.endPinch()
  assert.equal(ctl.pinching, false)
})

test('reset, center, button clicks, keyboard shortcuts, and minimap zoom toggle work cleanly', () => {
  const layout = computeFullMapLayout(1280, 720)
  const me = { x: 185, y: 20, z: 24, yaw: 0 }
  const ctl = createMapZoom()
  ctl.openMap(me, freeLimits, { rect: layout.viewport })

  // Click + button
  const plus = layout.buttons.zoomIn
  ctl.handlePointerDown(plus.x + 10, plus.y + 10, layout)
  assert.equal(ctl.handlePointerUp(plus.x + 10, plus.y + 10, layout, me, freeLimits).action, 'zoomIn')
  assert.ok(ctl.targetZoom > 1.2)

  // Click Center button snaps onto player and zooms in for crisp tracking
  const centerBtn = layout.buttons.center
  ctl.handlePointerDown(centerBtn.x + 10, centerBtn.y + 10, layout)
  assert.equal(ctl.handlePointerUp(centerBtn.x + 10, centerBtn.y + 10, layout, me, freeLimits).action, 'center')
  assert.ok(ctl.targetZoom >= 2.5)
  near(ctl.targetCx, me.x, 1)
  near(ctl.targetCz, me.z, 1)

  // Click Reset button returns to 1.0x harbour overview
  const resetBtn = layout.buttons.reset
  ctl.handlePointerDown(resetBtn.x + 10, resetBtn.y + 10, layout)
  assert.equal(ctl.handlePointerUp(resetBtn.x + 10, resetBtn.y + 10, layout, me, freeLimits).action, 'reset')
  assert.equal(ctl.targetZoom, MAP_ZOOM_MIN)

  // Keyboard = / - / 0 / R / M
  assert.equal(ctl.handleKey('Equal', me, freeLimits, layout).action, 'zoomIn')
  assert.ok(ctl.targetZoom > 1.2)
  assert.equal(ctl.handleKey('Minus', me, freeLimits, layout).action, 'zoomOut')
  near(ctl.targetZoom, 1.0, 1e-3)
  assert.equal(ctl.handleKey('KeyR', me, freeLimits, layout).action, 'center')
  assert.equal(ctl.handleKey('Digit0', me, freeLimits, layout).action, 'reset')
  assert.equal(ctl.handleKey('KeyM', me, freeLimits, layout).action, 'close')
  assert.equal(ctl.open, false)

  // Minimap quick zoom toggle (compact 1.0x <-> wide 1.85x)
  assert.equal(ctl.minimapWide, false)
  assert.equal(ctl.minimapMult, MINIMAP_COMPACT_MULT)
  assert.equal(ctl.toggleMinimapZoom(), true)
  ctl.step(0.1, true)
  assert.equal(ctl.minimapMult, MINIMAP_WIDE_MULT)
  assert.equal(ctl.toggleMinimapZoom(), false)
  ctl.step(0.1, true)
  assert.equal(ctl.minimapMult, MINIMAP_COMPACT_MULT)
})

test('enemy radar classification handles PvP FFA, team clash/deck, and peaceful sightseeing accurately', () => {
  const me = { id: 0, team: 0, x: 0, y: 10, z: 0, hp: 420 }
  const sameTeam = { id: 1, team: 0, x: 50, y: 10, z: 0, hp: 420 }
  const otherTeam = { id: 2, team: 1, x: 80, y: 10, z: 0, hp: 420 }
  const dead = { id: 3, team: 1, x: 40, y: 10, z: 0, hp: 0 }
  const vacant = { id: 4, team: 1, x: 40, y: 10, z: 0, hp: 420, vacant: true }
  const distant = { id: 5, team: 1, x: 40, y: 10, z: 0, hp: 420, distant: true }

  // 1. Open World PvP / FFA: EVERY living non-self pilot is an ENEMY (red spot), even if team matches
  const pvpState = { flight: true, shared: true, pvp: true }
  assert.equal(classifyRadarContact(pvpState, me, me), null)
  assert.equal(classifyRadarContact(pvpState, me, sameTeam), 'enemy')
  assert.equal(classifyRadarContact(pvpState, me, otherTeam), 'enemy')
  assert.equal(classifyRadarContact(pvpState, me, dead), null)
  assert.equal(classifyRadarContact(pvpState, me, vacant), null)
  assert.equal(classifyRadarContact(pvpState, me, distant), null)

  // 2. Peaceful Sightseeing: living pilots stay calm 'neutral' (cyan), never hostile red
  const peacefulState = { flight: true, shared: true, pvp: false }
  assert.equal(classifyRadarContact(peacefulState, me, sameTeam), 'neutral')
  assert.equal(classifyRadarContact(peacefulState, me, otherTeam), 'neutral')

  // 3. Team Modes (5v5 Deck / Relay / Kowloon Clash / AI Practice)
  for (const teamState of [{ flight: false }, { flight: false, clash: true }, { flight: false, relay: true }]) {
    assert.equal(classifyRadarContact(teamState, me, sameTeam), 'ally')
    assert.equal(classifyRadarContact(teamState, me, otherTeam), 'enemy')
    assert.equal(classifyRadarContact(teamState, me, dead), null)
  }
})

test('elevation chevrons trigger cleanly beyond ±25m (±5 world units)', () => {
  const me = { x: 0, y: 20, z: 0 }
  assert.equal(ELEVATION_THRESHOLD_UNITS, 5)
  assert.equal(elevationIndicator(me, { y: 25 }), 0)
  assert.equal(elevationIndicator(me, { y: 15 }), 0)
  assert.equal(elevationIndicator(me, { y: 25.1 }), 1)
  assert.equal(elevationIndicator(me, { y: 14.9 }), -1)
})

test('off-radar minimap enemies clamp cleanly to radar edge while allies stay off edge arrows', () => {
  const me = { id: 0, team: 0, x: 0, y: 10, z: 0, hp: 420, target: 3 }
  const state = {
    flight: false,
    clash: true,
    players: [
      me,
      { id: 1, team: 1, x: 20, y: 10, z: 0, hp: 420, name: 'NearEnemy' },       // inside radar
      { id: 2, team: 1, x: 300, y: 30, z: 0, hp: 420, name: 'FarEastEnemy' },   // outside radar (+x)
      { id: 3, team: 1, x: 0, y: 0, z: -450, hp: 420, name: 'LockedNorth' },    // outside radar (-z, locked)
      { id: 4, team: 0, x: -400, y: 10, z: 0, hp: 420, name: 'FarAlly' }        // outside radar (ally)
    ]
  }
  const innerR = 50
  const scale = 0.5 // reach = 100u
  const res = collectMinimapContacts(state, me, innerR, scale)

  assert.equal(res.enemyCount, 3)
  assert.equal(res.allyCount, 1)
  assert.equal(res.onRadar.length, 1)
  assert.equal(res.onRadar[0].p.id, 1)
  assert.equal(res.onRadar[0].hostile, true)

  // Only hostile enemies appear in offRadar edge indicators; locked threat comes first
  assert.equal(res.offRadar.length, 2)
  assert.equal(res.offRadar[0].p.id, 3)
  assert.equal(res.offRadar[0].locked, true)
  near(Math.hypot(res.offRadar[0].x, res.offRadar[0].y), innerR - 3, 1e-2)
  near(res.offRadar[0].ux, 0, 1e-3)
  near(res.offRadar[0].uy, -1, 1e-3)

  assert.equal(res.offRadar[1].p.id, 2)
  assert.equal(res.offRadar[1].elevation, 1)
  near(res.offRadar[1].ux, 1, 1e-3)
  near(res.offRadar[1].uy, 0, 1e-3)
})

test('full map collects zoomed off-viewport enemy border arrows and classifies all responsive layouts cleanly', () => {
  const viewports = [[320, 480], [320, 568], [390, 844], [640, 360], [768, 1024], [1280, 720], [1920, 1080]]
  for (const [w, h] of viewports) {
    const l = computeFullMapLayout(w, h, { safe: 12 })
    assert.ok(l.frame.x >= 0 && l.frame.y >= 0 && l.frame.x + l.frame.width <= w && l.frame.y + l.frame.height <= h,
      `${w}x${h} frame inside screen`)
    const btns = Object.values(l.buttons)
    for (const b of btns) {
      assert.ok(b.width >= 36 && b.height >= 36, `${w}x${h} button ${b.id} touch target`)
      assert.ok(b.x >= l.frame.x && b.y >= l.frame.y && b.x + b.width <= l.frame.x + l.frame.width && b.y + b.height <= l.frame.y + l.frame.height,
        `${w}x${h} button ${b.id} inside frame`)
      assert.equal(hitTestMapControls(b.x + b.width / 2, b.y + b.height / 2, l), b.id)
    }
    // No button-button overlap
    for (let i = 0; i < btns.length; i++) {
      for (let j = i + 1; j < btns.length; j++) {
        const a = btns[i], b = btns[j]
        const overlap = a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
        assert.equal(overlap, false, `${w}x${h} ${a.id} overlaps ${b.id}`)
      }
    }
    // Zoom stack sits clear of legend
    assert.ok(l.zoomBar.y + l.zoomBar.height <= l.legend.y, `${w}x${h} zoomBar clears legend`)
  }

  // Verify off-viewport enemy border arrows when zoomed in 5x on West side
  const layout = computeFullMapLayout(1280, 720)
  const vp = computeMapViewport({ zoom: 5.0, cx: -400, cz: 0 }, layout.viewport, freeLimits)
  const me = { id: 0, team: 0, x: -400, y: 20, z: 0, hp: 420 }
  const farEastEnemy = { id: 1, team: 1, x: 650, y: 20, z: 100, hp: 420, name: 'Nova' }
  const nearEnemy = { id: 2, team: 2, x: -380, y: 30, z: 10, hp: 420, name: 'Comet' }
  const res = collectFullMapContacts({ flight: true, pvp: true, players: [me, farEastEnemy, nearEnemy] }, me, vp)

  assert.equal(res.enemyCount, 2)
  assert.equal(res.inside.length, 1)
  assert.equal(res.inside[0].p.id, 2)
  assert.equal(res.offscreen.length, 1)
  assert.equal(res.offscreen[0].p.id, 1)
  assert.ok(res.offscreen[0].edgeX >= layout.viewport.x && res.offscreen[0].edgeX <= layout.viewport.x + layout.viewport.width)
  assert.ok(res.offscreen[0].edgeY >= layout.viewport.y && res.offscreen[0].edgeY <= layout.viewport.y + layout.viewport.height)
})

test('radar.drawFullMap renders glowing red enemy spots across PvP/team/peaceful modes while preserving visibleContact', () => {
  const r = radar()
  const ctl = createMapZoom()
  const me = { id: 0, team: 0, x: 32, y: 18, z: 13, yaw: 0.4, hp: 420, target: 1 }
  const blockedEnemy = { id: 1, team: 1, x: 32, y: 18, z: -260, yaw: 1.2, hp: 360, name: 'Nova' }
  const pvpState = {
    time: 12.5,
    flight: true,
    shared: true,
    pvp: true,
    airspace: freeLimits,
    damageChunks: [],
    players: [me, blockedEnemy]
  }
  // Cockpit/lock visibleContact still enforces 120u range rule untouched
  assert.equal(visibleContact(pvpState, me, blockedEnemy), false)

  ctl.openMap(me, mapLimitsForState(pvpState, me))
  const { ctx, fills, texts } = mockCanvasContext()
  const result = r.drawFullMap(ctx, pvpState, me, 1280, 720, ctl, 'en', { now: 12.5 })
  assert.ok(result)
  assert.equal(result.enemyCount, 1)
  assert.ok(fills.includes('#ff4545'), 'expected unmistakable #ff4545 red enemy radar spot')
  assert.ok(texts.some(t => t.includes('1 ENEMY')), 'expected live enemy count pill')
  assert.ok(texts.some(t => t.includes('1.0×')), 'expected zoom readout indicator')

  // Bilingual zh-HK full map renders cleanly too
  const zhMock = mockCanvasContext()
  const zhRes = r.drawFullMap(zhMock.ctx, pvpState, me, 390, 844, ctl, 'zh-HK', { now: 12.5, touch: true })
  assert.equal(zhRes.enemyCount, 1)
  assert.ok(zhMock.texts.some(t => t.includes('1 名敵機')))

  r.dispose()
})

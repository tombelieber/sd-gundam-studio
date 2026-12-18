import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera} from 'three'
import {course, guidance, drawCourse, radarCourse} from './waypoint.mjs'

const stop = Object.freeze({id: 'peak', name: Object.freeze(['The Peak', '山頂']), x: -340, y: 92, z: 450})
const pt = (x, y, z) => Object.freeze({id: 't', name: Object.freeze(['Test', '測試']), x, y, z})
const origin = {x: 0, y: 0, z: 0, yaw: 0}
const camFor = (me, w = 1280, h = 720) => {
  const cam = new PerspectiveCamera(60, w / h, 0.1, 4000)
  cam.position.set(me.x, me.y, me.z)
  cam.lookAt(me.x + Math.sin(me.yaw), me.y, me.z - Math.cos(me.yaw))
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()
  return cam
}
function makeCtx() {
  const calls = []
  const g = new Proxy({}, {
    get: (target, prop) => typeof prop === 'symbol' || prop in target ? target[prop] : (...args) => {
      for (const v of args.flat()) if (typeof v === 'number') assert.ok(Number.isFinite(v))
      calls.push({ name: prop, args })
      if (prop === 'measureText') return { width: 45 }
    }
  })
  return { g, calls }
}

function inspect(calls) {
  let depth = 0
  for (const { name } of calls) assert.ok((depth += name === 'save' ? 1 : name === 'restore' ? -1 : 0) >= 0)
  assert.equal(depth, 0)
  return {
    fills: calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0])),
    texts: calls.filter((c) => c.name === 'fillText' || c.name === 'strokeText').map((c) => String(c.args[0])),
    dashed: calls.some((c) => c.name === 'setLineDash' && c.args[0]?.length > 0),
    strokes: calls.filter((c) => c.name === 'stroke').length
  }
}

test('course validates flight, circuit, airspace, markers and coords', () => {
  assert.equal(course({flight: true, airspace: {waypoint: stop}}), stop)
  assert.equal(course({flight: true, markers: false, showMarkers: false, airspace: {waypoint: stop}}), stop)
  assert.equal(course({flight: false, airspace: {waypoint: stop}}), null)
  assert.equal(course({flight: true, airspace: {waypoint: stop}}, true), null)
  assert.equal(course({flight: true}), null)
  for (const bad of [{...stop, x: NaN}, {...stop, y: Infinity}, {...stop, z: -Infinity}, {...stop, x: '0'}, null]) {
    assert.equal(course({flight: true, airspace: {waypoint: bad}}), null)
  }
})

test('guidance projects clear anchor, distance, lift band and keeps stop immutable', () => {
  const me = {x: -240, y: 72, z: 650, yaw: 0}
  const g = guidance(stop, me, camFor(me), 1280, 720)
  const t = Math.tan(Math.PI / 6)
  const ex = (0.5 + (-100 / (200 * t * (1280 / 720))) * 0.5) * 1280
  const ey = (0.5 - (20 / (200 * t)) * 0.5) * 720
  assert.ok(g.turn === '' && g.lift === 1 && (g.side === 1 || g.side === -1))
  assert.equal(g.meters, Math.round(Math.hypot(-100, 20, -200) * 5))
  assert.ok(Math.abs(g.x - ex) < 1 && Math.abs(g.y - ey) < 1)
  const c = camFor(origin)
  assert.deepEqual([3.5, -3.5, 5, -5].map(y => guidance(pt(50, y, -180), origin, c, 1280, 720).lift), [0, 0, 1, -1])
})

test('guidance handles bearings, yaw=pi/2, rear plane, poles and zero depth', () => {
  const c = camFor(origin)
  const rl = guidance(pt(-60, 0, 120), origin, c, 1280, 720)
  const rr = guidance(pt(60, 0, 120), origin, c, 1280, 720)
  const bh = guidance(pt(0, 0, 120), origin, c, 1280, 720)
  assert.ok(rl.turn === 'left' && rl.x < 640 && rl.side === 1)
  assert.ok(rr.turn === 'right' && rr.x > 640 && rr.side === -1)
  assert.ok(bh.turn === 'right' && bh.x > 640)
  const o90 = {x: 0, y: 0, z: 0, yaw: Math.PI / 2}, c90 = camFor(o90)
  assert.equal(guidance(pt(160, 0, -40), o90, c90, 1280, 720).turn, '')
  assert.equal(guidance(pt(-80, 0, 60), o90, c90, 1280, 720).turn, 'right')
  assert.equal(guidance(pt(-80, 0, -60), o90, c90, 1280, 720).turn, 'left')
  assert.equal(guidance(pt(-80, 0, 0), o90, c90, 1280, 720).turn, 'right')
  for (const z of [-0.05, 0, 0.05]) {
    const l = guidance(pt(-100, 0, z), origin, c, 1280, 720), r = guidance(pt(100, 0, z), origin, c, 1280, 720)
    assert.ok(l.turn === 'left' && r.turn === 'right' && Number.isFinite(l.y) && Number.isFinite(r.y))
  }
  const up = guidance(pt(0, 120, 0), origin, c, 1280, 720), dn = guidance(pt(0, -120, 0), origin, c, 1280, 720)
  assert.ok(up.turn === 'up' && up.y < 360 && up.lift === 1 && dn.turn === 'down' && dn.y > 360 && dn.lift === -1)
  const z0 = guidance(pt(0, 0, 0), origin, c, 1280, 720)
  assert.ok(z0.meters === 0 && z0.lift === 0 && Number.isFinite(z0.x) && Number.isFinite(z0.y))
})

test('guidance avoids reticle, blocked boxes and fits all viewports', () => {
  const c = camFor(origin)
  for (const s of [pt(0, 0, -200), pt(4, -4, -200)]) {
    const g = guidance(s, origin, c, 1280, 720)
    assert.ok(g.turn === '' && Math.hypot(g.x - 640, g.y - 360) > 33)
  }
  const base = guidance(pt(70, -10, -200), origin, c, 1280, 720)
  const box = {left: base.x - 36, top: base.y - 22, right: base.x + 36, bottom: base.y + 22}
  const hit = guidance(pt(70, -10, -200), origin, c, 1280, 720, {cockpit: true, touch: true, blocked: [box]})
  assert.ok(hit.x < box.left || hit.x > box.right || hit.y < box.top || hit.y > box.bottom)
  assert.ok(Math.hypot(hit.x - 640, hit.y - 360) > 33)
  for (const [w, h] of [[320, 568], [390, 844], [568, 320], [768, 1024], [1280, 720]]) {
    const cv = camFor(origin, w, h)
    for (const s of [pt(0, 0, -200), pt(-80, 15, 100)]) {
      const r = guidance(s, origin, cv, w, h, {touch: w < 500, cockpit: w >= 768})
      assert.ok(r.x >= 0 && r.x <= w && r.y >= 0 && r.y <= h && (r.side === 1 || r.side === -1))
    }
  }
})

test('drawCourse and radarCourse stay balanced, finite and clean', () => {
  for (const me of [{x: -240, y: 72, z: 650, yaw: 0}, origin]) {
    const {g, calls} = makeCtx()
    drawCourse(g, stop, me, camFor(me), 1280, 720, {})
    const {fills, texts} = inspect(calls)
    assert.ok(fills.length === 1 && texts.every(t => t === fills[0]))
    assert.match(fills[0], /\d(?:[\d,.]*\d)?\s*(?:m|km)\b/i)
    assert.ok(!fills[0].includes('Peak') && !fills[0].includes('山頂'))
  }
  const far = makeCtx()
  radarCourse(far.g, stop, origin, 1, 48)
  const fr = inspect(far.calls)
  assert.ok(fr.texts.length === 0 && fr.dashed && fr.strokes > 0)
  const near = makeCtx()
  radarCourse(near.g, stop, { x: stop.x, y: 0, z: stop.z, yaw: 0 }, 1, 48)
  const nr = inspect(near.calls)
  assert.ok(nr.texts.length === 0 && nr.strokes === 0)
})

test('compact touch guidance avoids control deck and warning in narrow gaps', () => {
  const far = { x: -340.641, y: 87.025, z: 437.765 }
  const near = { x: 134.932, y: 13.734, z: 177.009 }
  const cases = [
    ['A', 320, 568, -140, -0.6, false, far, 'up', 72, [
      [12, 72, 52, 192], [234, 8, 312, 86], [60, 12, 210, 39], [60, 43, 212, 127], [264, 163, 308, 303]
    ]],
    ['B', 568, 320, -180, 0.6, false, near, 'down', 59, [
      [169, 268, 399, 310], [411, 177, 558, 310], [10, 162, 144, 204], [10, 214, 106, 310], [154, 223, 402, 258]
    ]],
    ['C', 568, 320, -180, -0.6, true, far, 'up', 72, [
      [482, 8, 560, 86], [126, 12, 276, 39], [10, 10, 116, 46]
    ]]
  ]
  const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  const fmt = r => `[${r.left.toFixed(1)},${r.top.toFixed(1)},${r.right.toFixed(1)},${r.bottom.toFixed(1)}]`
  for (const [id, w, h, deg, pitch, cockpit, stop, turn, width, rects] of cases) {
    const yaw = deg * Math.PI / 180
    const me = { x: 185, y: 18, z: 24, yaw }
    const cam = new PerspectiveCamera(56, w / h, 0.1, 20000)
    cam.position.set(me.x, me.y, me.z)
    cam.lookAt(me.x + Math.sin(yaw) * Math.cos(pitch), me.y + Math.sin(pitch), me.z - Math.cos(yaw) * Math.cos(pitch))
    cam.updateMatrixWorld(true)
    const blocked = rects.map(([left, top, right, bottom]) => ({ left, top, right, bottom }))
    const cue = guidance(stop, me, cam, w, h, { cockpit, touch: true, blocked })
    assert.ok(cue && Number.isFinite(cue.x) && Number.isFinite(cue.y) && Math.abs(cue.side) === 1, `${id}: invalid cue`)
    assert.strictEqual(cue.turn, turn, `${id}: expected turn ${turn}, got ${cue.turn}`)
    const diamond = {
      left: cue.x - 12, right: cue.x + 12,
      top: cue.y - (cue.turn === 'up' ? 21 : 12), bottom: cue.y + (cue.turn === 'down' ? 21 : 12)
    }
    const [a, b] = [cue.x + 17 * cue.side, cue.x + (17 + width + 4) * cue.side]
    const label = { left: Math.min(a, b), top: cue.y - 11, right: Math.max(a, b), bottom: cue.y + 11 }
    const warning = { left: w / 2 - 94, top: h * 0.29 - 19, right: w / 2 + 94, bottom: h * 0.29 + 19 }
    const obstacles = [...blocked.map((r, i) => [`blocked[${i}]`, r]), ['warning', warning]]
    for (const [part, box] of [['diamond', diamond], ['label', label]]) {
      for (const [name, rect] of obstacles) {
        assert.ok(!hits(box, rect), `${id}: ${part} ${fmt(box)} intersects ${name} ${fmt(rect)}`)
      }
    }
  }
})

const f = 360 / Math.tan(Math.PI / 6)
const cases = [
  ['cockpit near center depth 40', 40, true, [[-0.43, -1.13], [-0.42, 1.25], [-0.43, -0.35]]],
  ['third-person left depth 260', 260, false, [[-116.49, 17.45], [-117.12, 17.64]]],
  ['third-person left depth 40', 40, false, [[-103.59, 34.19], [-104.58, 36.53]]]
]
for (const [name, depth, cockpit, offsets] of cases) {
  test('guidance stability: ' + name, () => {
    const stop = pt(0, 6, -depth)
    const cam = camFor(origin)
    const tracking = {}
    let prev
    for (const [i, [dx, dy]] of offsets.entries()) {
      cam.position.set(-dx * depth / f, 6 + dy * depth / f, 0)
      cam.updateMatrixWorld(true)
      const g = guidance(stop, origin, cam, 1280, 720, { cockpit, tracking })
      assert.ok(Math.hypot(g.x - 640, g.y - 360) >= 48, 'frame ' + i + ': reticle clearance < 48')
      assert.equal(g.turn, '', 'frame ' + i + ': expected no turn')
      assert.equal(g.lift, 1, 'frame ' + i + ': expected lift +1')
      if (prev) {
        assert.equal(g.side, prev.side, 'frame ' + i + ': side flipped')
        assert.ok(Math.hypot(g.x - prev.x, g.y - prev.y) < 6, 'frame ' + i + ': displacement >= 6')
      }
      prev = g
    }
    const blocked = [{ left: prev.x - 12, top: prev.y - 12, right: prev.x + 12, bottom: prev.y + 12 }]
    const next = guidance(stop, origin, cam, 1280, 720, { cockpit, tracking, blocked })
    assert.ok(Math.max(Math.abs(next.x - prev.x), Math.abs(next.y - prev.y)) >= 20, 'blocked pose not shifted >= 20px')
  })
}

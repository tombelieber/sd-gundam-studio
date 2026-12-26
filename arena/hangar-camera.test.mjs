import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { computeHangarCameraPose } from './hangar-camera.mjs'
import { boxes } from './cover-layout.mjs'

function aabbClearance(point, box) {
  const minX = box.x - box.w / 2
  const maxX = box.x + box.w / 2
  const minY = 0
  const maxY = box.h
  const minZ = box.z - box.d / 2
  const maxZ = box.z + box.d / 2
  const dx = Math.max(minX - point.x, 0, point.x - maxX)
  const dy = Math.max(minY - point.y, 0, point.y - maxY)
  const dz = Math.max(minZ - point.z, 0, point.z - maxZ)
  return Math.hypot(dx, dy, dz)
}

function segmentHitsBox(a, b, box, pad = 0.25) {
  const min = [box.x - box.w / 2 - pad, -pad, box.z - box.d / 2 - pad]
  const max = [box.x + box.w / 2 + pad, box.h + pad, box.z + box.d / 2 + pad]
  const orig = [a.x, a.y, a.z]
  const dir = [b.x - a.x, b.y - a.y, b.z - a.z]
  let tmin = 0
  let tmax = 1
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-8) {
      if (orig[i] < min[i] || orig[i] > max[i]) return false
    } else {
      let t1 = (min[i] - orig[i]) / dir[i]
      let t2 = (max[i] - orig[i]) / dir[i]
      if (t1 > t2) [t1, t2] = [t2, t1]
      tmin = Math.max(tmin, t1)
      tmax = Math.min(tmax, t2)
      if (tmin > tmax) return false
    }
  }
  return true
}

test('Hangar showcase camera stays strictly outside all deck cargo/bunker boxes across every viewport aspect ratio', () => {
  const viewports = [
    [320, 568],   // iPhone SE
    [360, 800],   // Android 20:9
    [360, 900],   // Ultra-tall 21:9
    [375, 667],   // iPhone 8
    [390, 844],   // iPhone 14/15/16
    [402, 874],   // iPhone 16 Pro
    [412, 915],   // Pixel 9
    [430, 932],   // iPhone 16 Pro Max
    [768, 1024],  // iPad Portrait
    [820, 1180],  // iPad Air Portrait
    [900, 900],   // iPad Split View 1:1
    [874, 402],   // iPhone Landscape
    [874, 348],   // iPhone Safari Landscape
    [874, 292],   // Short Safari Landscape
    [1024, 768],  // iPad Landscape
    [1280, 720],  // Laptop 720p
    [1440, 900],  // MacBook Retina
    [1920, 1080], // Full HD
    [2560, 1440], // Desktop QHD
    [3840, 1080], // 32:9 Ultrawide
  ]

  for (const [width, height] of viewports) {
    for (const t of [0, 3.5, 11.2, 27.4]) {
      const pose = computeHangarCameraPose({ width, height, t })
      for (const box of boxes) {
        const dist = aabbClearance(pose.camera, box)
        assert.ok(
          dist >= 1.2,
          `Viewport ${width}x${height} (t=${t}) camera (${pose.camera.x.toFixed(2)}, ${pose.camera.y.toFixed(2)}, ${pose.camera.z.toFixed(2)}) too close (${dist.toFixed(2)}m) to ${box.kind} at (${box.x}, ${box.z})`
        )
        assert.equal(
          segmentHitsBox(pose.camera, pose.lookAt, box, 0.2),
          false,
          `Viewport ${width}x${height} (t=${t}) sightline obstructed by ${box.kind} at (${box.x}, ${box.z})`
        )
      }
    }
  }
})

test('Hangar showcase framing centers Gundam on desktop/portrait and offsets cleanly on short phone landscape', () => {
  const desktop = computeHangarCameraPose({ width: 1440, height: 900 })
  assert.equal(desktop.mobile, false)
  assert.equal(desktop.shortLandscape, false)
  assert.equal(desktop.viewOffset.x, 0)
  assert.ok(desktop.viewOffset.y > 0)

  const iphone = computeHangarCameraPose({ width: 390, height: 844 })
  assert.equal(iphone.mobile, true)
  assert.equal(iphone.viewOffset.x, 0)
  assert.ok(iphone.camera.x < 10.5, 'iPhone 19.5:9 camera must stay clear of x=[11..23] starboard cargo stack')

  const shortLand = computeHangarCameraPose({ width: 874, height: 348 })
  assert.equal(shortLand.shortLandscape, true)
  assert.ok(shortLand.viewOffset.x < 0, 'Short landscape shifts Gundam right of left-docked controls')
})

test('CSS never overrides HTML [hidden] with display !important on Hangar or gameplay-toggled containers', () => {
  const responsiveCss = fs.readFileSync(new URL('./responsive.css', import.meta.url), 'utf8')
  const playCss = fs.readFileSync(new URL('./play.css', import.meta.url), 'utf8')

  // Must guarantee HTML [hidden] wins over Hangar / mode-card layout rules
  assert.match(responsiveCss, /#hangar\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important/i)
  assert.match(playCss, /\[hidden\][^{]*\{[^}]*display\s*:\s*none\s*!important/i)

  const protectedIds = ['#hangar', '#loading', '#results', '#installPill', '#inviteBanner', '#reloadPlay', '#qaBadge', '#matchHint', '.mode-card-v2']
  for (const [name, css] of [['responsive.css', responsiveCss], ['play.css', playCss]]) {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const ruleRe = /([^{}@]+)\{([^{}]+)\}/g
    for (const m of stripped.matchAll(ruleRe)) {
      const sel = m[1].trim()
      const decl = m[2]
      if (!/display\s*:\s*(?!none\b)[a-z-]+\s*!important/i.test(decl)) continue
      for (const token of protectedIds) {
        if (sel.includes(token) && !sel.includes(':not([hidden])')) {
          assert.fail(`${name}: selector "${sel}" sets non-none display !important without :not([hidden]), which breaks HTML [hidden]`)
        }
      }
    }
  }
})

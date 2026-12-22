import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { clearTslRuntime, setTslRuntime } from './renderer-backend.mjs'
import { MAX_GLASS_REGIONS, lensTSL } from './lens-tsl.mjs'
import {
  DEFAULT_ATLAS_SIZE,
  LOCALE_FONT_FALLBACK,
  buildAtlasFont,
  createGlyphAtlas
} from './gpu-glyph-atlas.mjs'
import {
  DEFAULT_MAX_QUADS,
  createGpuHud,
  extractGlassRegions
} from './gpu-hud.mjs'
import { hints } from './instruments.mjs'
import { selection } from './weapon-readout.mjs'
import { drawDragoonModeBadge } from './hud-tactical.mjs'
import { hud } from './hud.mjs'
import { SUPPORTED_LOCALES } from './locale.mjs'

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function makeMockWebGPURenderer(w = 1280, h = 720) {
  const calls = []
  return {
    calls,
    isWebGPURenderer: true,
    backend: { isWebGPUBackend: true },
    domElement: { width: w, height: h },
    autoClear: true,
    toneMappingExposure: 1.05,
    userData: {},
    render(scene, camera) {
      calls.push({ scene, camera, autoClear: this.autoClear })
    },
    setRenderTarget() {},
    getRenderTarget() { return null },
    getMRT() { return null },
    setMRT() {},
    setSize() {},
    dispose() {}
  }
}

function makeCapturingCtx() {
  const texts = []
  const grad = { addColorStop() {} }
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    roundRect() {},
    arc() {},
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    clearRect() {},
    drawImage() {},
    setLineDash() {},
    setTransform() {},
    createLinearGradient() { return grad },
    createRadialGradient() { return grad },
    measureText(s) { return { width: String(s).length * 7 } },
    fillText(s) { texts.push(String(s)) },
    strokeText() {}
  }
  return { ctx, texts }
}

test('gpu-glyph-atlas supports all 7 locales with CJK/Thai fallbacks and valid normalized UVs', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['en', 'zh-HK', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'])
  const samples = [
    ['en', 'FULL BURST READY'],
    ['zh-HK', '光束盾 ON · 全彈齊射'],
    ['zh-TW', '攻擊自由鋼彈 · 護盾'],
    ['zh-CN', '强袭自由高达 · 护盾'],
    ['ja', 'フルバースト準備完了 · 確保 A'],
    ['ko', '풀 버스트 준비 완료 · 실드'],
    ['th', 'ฟูลเบิร์สต์พร้อมแล้ว · เปิดโล่']
  ]
  const atlas = createGlyphAtlas({ size: DEFAULT_ATLAS_SIZE, dpr: 2 })
  for (const [locale, text] of samples) {
    const font = buildAtlasFont('700 14px Drive, sans-serif', locale)
    assert.ok(font.length > 20, `${locale} font fallback should include CJK/Thai families`)
    assert.ok(LOCALE_FONT_FALLBACK[locale], `missing LOCALE_FONT_FALLBACK entry for ${locale}`)
    const g = atlas.getGlyph(text, '700 14px Drive, sans-serif', '#f6fdff', locale)
    assert.ok(g, `glyph missing for ${locale}`)
    assert.ok(g.w > 0 && g.h > 0)
    assert.ok(g.u0 >= 0 && g.u0 < g.u1 && g.u1 <= 1, `${locale} U bounds invalid`)
    assert.ok(g.v0 >= 0 && g.v0 < g.v1 && g.v1 <= 1, `${locale} V bounds invalid`)
  }
  const st = atlas.getStats()
  assert.equal(st.size, 2048)
  assert.equal(st.dpr, 2)
  assert.equal(st.entryCount, samples.length)
  assert.equal(st.misses, samples.length)
  assert.equal(st.hits, 0)
  assert.equal(atlas.consumeDirty(), true)
  assert.equal(atlas.consumeDirty(), false)

  // Hit check
  const again = atlas.getGlyph('FULL BURST READY', '700 14px Drive, sans-serif', '#f6fdff', 'en')
  assert.ok(again)
  assert.equal(atlas.getStats().hits, 1)
  atlas.dispose()
})

test('gpu-glyph-atlas enforces deterministic LRU eviction by entry cap and shelf capacity', () => {
  // Entry-cap LRU test
  const capped = createGlyphAtlas({ size: 512, dpr: 1, maxEntries: 3 })
  capped.getGlyph('A', '700 16px sans-serif', '#fff', 'en')
  capped.getGlyph('B', '700 16px sans-serif', '#fff', 'en')
  capped.getGlyph('C', '700 16px sans-serif', '#fff', 'en')
  // Touch A so B becomes the LRU entry
  capped.getGlyph('A', '700 16px sans-serif', '#fff', 'en')
  capped.getGlyph('D', '700 16px sans-serif', '#fff', 'en')

  assert.equal(capped.hasGlyph('A', '700 16px sans-serif', '#fff', 'en'), true)
  assert.equal(capped.hasGlyph('B', '700 16px sans-serif', '#fff', 'en'), false)
  assert.equal(capped.hasGlyph('C', '700 16px sans-serif', '#fff', 'en'), true)
  assert.equal(capped.hasGlyph('D', '700 16px sans-serif', '#fff', 'en'), true)
  assert.equal(capped.getStats().entryCount, 3)
  assert.equal(capped.getStats().evictions, 1)
  capped.dispose()

  // Shelf-space overflow LRU eviction + repack test
  const tiny = createGlyphAtlas({ size: 64, dpr: 1, maxEntries: 100 })
  for (let i = 0; i < 20; i++) {
    const g = tiny.getGlyph(`G${i}`, '700 20px sans-serif', '#fff', 'en')
    assert.ok(g.u1 <= 1 && g.v1 <= 1, 'packed UV must always stay inside [0..1]')
  }
  const st = tiny.getStats()
  assert.ok(st.evictions > 0, 'tiny atlas must evict LRU entries when shelves fill')
  assert.ok(st.repacks > 0, 'tiny atlas must repack surviving shelves cleanly')
  assert.ok(st.entryCount < 20, 'entry count must remain bounded when atlas fills')
  tiny.dispose()
})

test('extractGlassRegions normalizes pixel layouts to [0..1] UV tuples capped at MAX_GLASS_REGIONS', () => {
  const layout = {
    topControls: { x: 16, y: 12, w: 320, h: 28, radius: 14 },
    compass: { left: 480, top: 10, right: 800, bottom: 38, radius: 10 },
    clock: { x: 480, y: 16, w: 318, h: 38, radius: 12 },
    minimap: { x: 1100, y: 20, w: 160, h: 160, radius: 80 },
    armor: { x: 16, y: 610, w: 268, h: 82, radius: 16 },
    weapons: { x: 960, y: 630, w: 296, h: 44, radius: 11 },
    extra: Array.from({ length: 16 }, (_, i) => ({ x: i * 10, y: 100, w: 60, h: 24, radius: 8, alpha: 0.4 }))
  }
  const rects = extractGlassRegions(layout, 1280, 720)
  assert.equal(rects.length, MAX_GLASS_REGIONS)
  for (const r of rects) {
    assert.equal(r.length, 9)
    const [x, y, w, h, rad, tr, tg, tb, a] = r
    assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1)
    assert.ok(w > 0 && x + w <= 1.000001)
    assert.ok(h > 0 && y + h <= 1.000001)
    assert.ok(rad >= 0 && rad <= 0.5)
    assert.ok(tr >= 0 && tr <= 1 && tg >= 0 && tg <= 1 && tb >= 0 && tb <= 1 && a > 0 && a <= 1)
  }

  // Zero/negative/NaN entries are skipped gracefully
  const empty = extractGlassRegions([
    { x: 10, y: 10, w: 0, h: 20 },
    { x: NaN, y: 10, w: 40, h: 20 },
    { x: 1270, y: 710, w: 50, h: 50, alpha: 0.5 }
  ], 1280, 720)
  assert.equal(empty.length, 1)
  assert.ok(empty[0][0] + empty[0][2] <= 1.000001)
  assert.ok(empty[0][1] + empty[0][3] <= 1.000001)
})

test('gpu-hud batches instanced quads, skips clean texture uploads, and composites cleanly in WebGPU mode', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const renderer = makeMockWebGPURenderer(1280, 720)
    const gpuHud = createGpuHud(renderer, { width: 1280, height: 720, dpr: 1, maxQuads: 32, minUploadIntervalMs: 0 })
    assert.equal(gpuHud.active, true)
    assert.equal(gpuHud.hasGpuPipeline, true)
    assert.equal(gpuHud.isDirty, true)
    assert.ok(gpuHud.canvas2d)
    assert.ok(gpuHud.ctx)

    // Initial render uploads dirty surface
    assert.equal(gpuHud.render(renderer), true)
    assert.equal(gpuHud.getStats().uploads, 1)
    assert.equal(gpuHud.getStats().skippedUploads, 0)
    assert.equal(renderer.calls.length, 1)
    assert.equal(renderer.calls[0].autoClear, false)
    assert.equal(renderer.autoClear, true, 'autoClear must be restored after HUD composite')

    // Idle frame skips GPU texture re-upload
    assert.equal(gpuHud.render(renderer), true)
    assert.equal(gpuHud.getStats().uploads, 1)
    assert.equal(gpuHud.getStats().skippedUploads, 1)

    // Mark dirty triggers upload on next render
    gpuHud.markDirty()
    assert.equal(gpuHud.render(renderer), true)
    assert.equal(gpuHud.getStats().uploads, 2)

    // Instanced quad batch writes into pre-allocated typed arrays
    const rectBufRef = gpuHud.quadBuffers.rect
    const count = gpuHud.setQuads([
      { x: 128, y: 72, text: '鎖定', font: '700 14px sans-serif', color: '#5de8ff', locale: 'zh-HK' },
      { x: 0.5, y: 0.25, w: 0.1, h: 0.05, normalized: true, u0: 0, v0: 0, u1: 0.5, v1: 0.5, r: 1, g: 0.8, b: 0.2, a: 0.9 }
    ])
    assert.equal(count, 2)
    assert.equal(gpuHud.quadCount, 2)
    assert.equal(gpuHud.quadBuffers.rect, rectBufRef, 'typed array pool must be reused without realloc')
    assert.ok(Math.abs(rectBufRef[0] - 0.1) < 1e-6)
    assert.ok(Math.abs(rectBufRef[1] - 0.1) < 1e-6)
    assert.ok(Math.abs(rectBufRef[4] - 0.5) < 1e-6)
    assert.ok(Math.abs(rectBufRef[5] - 0.25) < 1e-6)
    assert.ok(Math.abs(gpuHud.quadBuffers.color[4] - 1) < 1e-6)
    assert.ok(Math.abs(gpuHud.quadBuffers.color[7] - 0.9) < 1e-6)

    // Resize updates backing dimensions (desktop WebGPU DPR cap bumped to 2.0x; compact/mobile stays <= 1.5x) and marks dirty
    gpuHud.resize(1920, 1080, 2)
    assert.equal(gpuHud.width, 1920)
    assert.equal(gpuHud.height, 1080)
    assert.equal(gpuHud.dpr, 2)
    assert.equal(gpuHud.isDirty, true)
    assert.equal(gpuHud.getStats().pixelWidth, 3840)
    assert.equal(gpuHud.getStats().pixelHeight, 2160)

    const mobileGpuHud = createGpuHud(renderer, { width: 844, height: 390, dpr: 3, touch: true })
    assert.equal(mobileGpuHud.dpr, 1.5, 'mobile/touch GPU HUD must remain capped <= 1.5x')
    mobileGpuHud.dispose()

    // Verify lensTSL setHudOverlay + gpuHud getter hooks without touching pipeline graph
    const optics = lensTSL(renderer)
    assert.equal(optics.gpuHud, false)
    optics.setHudOverlay(gpuHud)
    assert.equal(optics.gpuHud, true)

    // Verify single-pass TSL HUD composite: syncTextures() runs BEFORE pipeline.render()
    // with zero second swapchain render() pass when surfaceTexture is present.
    const scene = new WebGPU.Scene()
    const camera = new WebGPU.PerspectiveCamera(50, 16 / 9, 0.14, 3500)
    optics.resize(1)
    let step = 0
    let syncOrder = -1
    let pipeOrder = -1
    let hudOrder = -1
    const origSync = gpuHud.syncTextures
    const origRender = gpuHud.render
    const origPipeRender = WebGPU.RenderPipeline.prototype.render
    gpuHud.syncTextures = () => { syncOrder = ++step; return true }
    gpuHud.render = () => { hudOrder = ++step; return true }
    WebGPU.RenderPipeline.prototype.render = function () { pipeOrder = ++step }
    try {
      optics.render(scene, camera, 0, null, null)
    } finally {
      WebGPU.RenderPipeline.prototype.render = origPipeRender
      gpuHud.syncTextures = origSync
      gpuHud.render = origRender
    }
    assert.equal(syncOrder, 1)
    assert.equal(pipeOrder, 2)
    assert.equal(hudOrder, -1, 'single-pass HUD must not run a second swapchain render pass')

    // Fallback overlay without surfaceTexture still renders after foreground/pipeline
    let fgOrder = -1
    step = 0
    hudOrder = -1
    optics.setHudOverlay({ active: true, render() { hudOrder = ++step; return true } })
    optics.resize(0)
    optics.render(scene, camera, 0, null, () => { fgOrder = ++step })
    assert.equal(fgOrder, 1)
    assert.equal(hudOrder, 2)
    optics.setHudOverlay(gpuHud)

    gpuHud.dispose()
    assert.equal(gpuHud.active, false)
    assert.equal(optics.gpuHud, false)
    optics.dispose()
  } finally {
    restore()
  }
})

test('gpu-hud degrades gracefully on WebGL2 / Worker headless without DOM or TSL runtime', () => {
  clearTslRuntime()
  const hudObj = createGpuHud(null, { width: 844, height: 390, dpr: 2 })
  assert.equal(hudObj.hasGpuPipeline, false)
  assert.equal(hudObj.width, 844)
  assert.equal(hudObj.height, 390)
  assert.equal(hudObj.getStats().maxQuads, DEFAULT_MAX_QUADS)
  assert.equal(hudObj.render(null), false)
  assert.equal(hudObj.getStats().uploads, 1)
  hudObj.clearDirty()
  assert.equal(hudObj.isDirty, false)
  assert.equal(hudObj.render(null), false)
  assert.equal(hudObj.getStats().skippedUploads, 1)
  hudObj.dispose()
})

test('HUD Canvas labels localize cleanly for zh-HK and ja (hints, guard detail, compact dragoon badge)', () => {
  // 1. hints() in zh-HK and ja (v1.30 RMB Soft Aim / G Passive Shield)
  for (const [lang, expectedShield, expectedAim] of [
    ['en', 'Shield', 'Soft Aim'],
    ['zh-HK', '被動盾', '輔助自瞄'],
    ['ja', 'シールド', '補助エイム']
  ]) {
    const cap = makeCapturingCtx()
    hints(cap.ctx, 1280, 720, 24, 620, 10, 1, false, lang, { hints: true, weapon: 2, online: true }, false)
    assert.ok(cap.texts.includes(expectedShield), `hints(${lang}) missing ${expectedShield}, got ${cap.texts.join(', ')}`)
    const capEarly = makeCapturingCtx()
    hints(capEarly.ctx, 1280, 720, 24, 620, 1, 1, false, lang, { hints: true, weapon: 2, online: true }, false)
    assert.ok(capEarly.texts.includes(expectedAim), `hints early(${lang}) missing ${expectedAim}, got ${capEarly.texts.join(', ')}`)
  }

  // 2. selection() active guard detail in en, zh-HK, ja, ko, th
  const me = { weapon: 2, guard: 1, role: 0, ammo: 12, sp: 0, skill: 0, stow: false }
  const opts = { weapon: 2, bank: 1 }
  assert.equal(selection(me, opts, 'en').detail, 'LEFT GUARD')
  assert.equal(selection(me, opts, 'zh-HK').detail, '左臂防守')
  assert.equal(selection(me, opts, 'ja').detail, '左 ガード')
  assert.equal(selection(me, opts, 'ko').detail, '좌 방어')
  assert.equal(selection(me, opts, 'th').detail, 'ซ้าย ป้องกัน')

  // 3. drawDragoonModeBadge compact & live deployment states
  const capHk = makeCapturingCtx()
  drawDragoonModeBadge(capHk.ctx, 100, 100, 0, 'zh-HK', true, true)
  assert.ok(capHk.texts.includes('空中 4+4'), `expected 空中 4+4, got ${capHk.texts.join(', ')}`)
  const capEn = makeCapturingCtx()
  drawDragoonModeBadge(capEn.ctx, 100, 100, 1, 'en', true, false)
  assert.ok(capEn.texts.includes('SWARM 4+4'), `expected SWARM 4+4, got ${capEn.texts.join(', ')}`)
  const capDep = makeCapturingCtx()
  drawDragoonModeBadge(capDep.ctx, 100, 100, 1, 'en', true, false, { swarmLeft: 4.8 })
  assert.ok(capDep.texts.includes('DEPLOYED 4.8s'), `expected DEPLOYED 4.8s, got ${capDep.texts.join(', ')}`)
  const capCd = makeCapturingCtx()
  drawDragoonModeBadge(capCd.ctx, 100, 100, 1, 'en', true, false, { swarmCd: 3.2 })
  assert.ok(capCd.texts.includes('RECALL CD 3.2s'), `expected RECALL CD 3.2s, got ${capCd.texts.join(', ')}`)
})

test('hud() accepts external gpuHud surface with zero DOM globals and exposes getGlassRegions/getCanvas', () => {
  clearTslRuntime()
  const cap = makeCapturingCtx()
  const origOffscreen = globalThis.OffscreenCanvas
  const origPath2D = globalThis.Path2D
  globalThis.OffscreenCanvas = class MockOffscreen {
    constructor(w, h) {
      this.width = w
      this.height = h
      this.clientWidth = w
      this.clientHeight = h
      this._ctx = makeCapturingCtx().ctx
      this._ctx.canvas = this
    }
    getContext() { return this._ctx }
  }
  globalThis.Path2D = class MockPath2D {}
  try {
    const surfaceObj = { width: 1280, height: 720, clientWidth: 1280, clientHeight: 720, getContext: () => cap.ctx }
    const gpuHud = {
      canvas2d: surfaceObj,
      ctx: cap.ctx,
      width: 1280,
      height: 720,
      dpr: 1,
      dirtyCount: 0,
      markDirty() { this.dirtyCount++ },
      resize(w, h, d) {
        this.width = w; this.height = h; this.dpr = d
        this.canvas2d.clientWidth = w; this.canvas2d.clientHeight = h
      }
    }
    const api = hud(null, undefined, { gpuHud, dpr: 1, touch: false })
    assert.equal(api.getCanvas(), gpuHud.canvas2d)

    const me = {
      id: 0, team: 0, name: 'Kira', hp: 300, maxHp: 420, shieldHp: 200, maxShieldHp: 260,
      boost: 80, ammo: 9, sp: 40, skill: 0, weapon: 5, guard: 0, stow: false,
      x: 0, y: 12, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, role: 0
    }
    const state = {
      flight: false, pvp: false, clash: false, remaining: 150, time: 10,
      score: [25, 10], owner: 0, contested: false, capture: 0,
      players: [me, { ...me, id: 1, team: 1, name: 'Rival', x: 30, z: -20 }]
    }
    const cam = new WebGPU.PerspectiveCamera(50, 16 / 9, 0.14, 3500)
    cam.position.set(0, 15, 25)
    cam.updateMatrixWorld(true)
    const track = { active: false, draw() {} }
    const beforeDirty = gpuHud.dirtyCount
    api.draw(state, me, cam, [], 0.016, 10, 'ja', {}, track, { online: false, quality: 2, fps: 120, hints: false, reduced: false })
    assert.ok(gpuHud.dirtyCount > beforeDirty, 'hud.draw must mark gpuHud dirty')

    const regions = api.getGlassRegions()
    assert.ok(regions.length >= 4, `expected active glass regions, got ${regions.length}`)
    for (const r of regions) {
      assert.equal(r.length, 9)
      assert.ok(r[0] >= 0 && r[0] + r[2] <= 1.000001)
      assert.ok(r[1] >= 0 && r[1] + r[3] <= 1.000001)
    }

    // Verify replay kill feed uses full locale code (`ja`) rather than boolean zh
    cap.texts.length = 0
    api.draw(state, me, cam, [{ type: 'kill', id: 0, target: 1, weapon: 5 }], 0.016, 10.1, 'ja', {}, track, { replay: true, freeCam: true })
    assert.ok(cap.texts.includes('あなた'), `expected localized ja YOU tag (あなた) in replay kill feed, got ${cap.texts.join(', ')}`)

    api.clear()
    assert.equal(api.getGlassRegions().length, 0)
  } finally {
    if (origOffscreen === undefined) delete globalThis.OffscreenCanvas
    else globalThis.OffscreenCanvas = origOffscreen
    if (origPath2D === undefined) delete globalThis.Path2D
    else globalThis.Path2D = origPath2D
  }
})

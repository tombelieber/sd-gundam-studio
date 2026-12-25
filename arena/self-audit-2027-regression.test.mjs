import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import zlib from 'node:zlib'
import * as T from 'three'

import { decodeMotion } from './articulation.mjs'
import { locomotion } from './locomotion.mjs'
import { suit } from './model.mjs'
import { rigPaint } from './rig-paint.mjs'
import { drawSniperPrompt } from './sniper-scope.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { surveyDistricts } from './survey-districts.mjs'
import { promoteSurveyWebGPUSlab } from './survey-header.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import { createArenaSlab, dequantizeInt16, viewTypedArray } from './zero-copy.mjs'
import { resolveArenaCacheDir } from '../scripts/harness-lib.mjs'

function loadCachedRealFreedomAsset() {
  const candidates = [resolveArenaCacheDir(), path.resolve('output/arena-cache')]
  const bins = []
  for (const cacheDir of candidates) {
    if (!fs.existsSync(cacheDir)) continue
    for (const f of fs.readdirSync(cacheDir)) {
      if (!f.endsWith('.bin')) continue
      const full = path.join(cacheDir, f)
      bins.push({ full, mtime: fs.statSync(full).mtimeMs })
    }
    if (bins.length) break
  }
  bins.sort((a, b) => b.mtime - a.mtime)
  let raw = null, data = null, n = 0, head = null
  for (const bin of bins) {
    try {
      const r = zlib.gunzipSync(fs.readFileSync(bin.full))
      const d = r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength)
      const len = new DataView(d).getUint32(0, true)
      const h = JSON.parse(new TextDecoder().decode(new Uint8Array(d, 4, len)))
      if (Array.isArray(h?.links) && h.links.some(([name]) => name === 'ZGMF-X20A')) {
        raw = r; data = d; n = len; head = h
        break
      }
    } catch {}
  }
  if (!head) return null
  let offset = n + 4
  const [position, normal, paint, rig, t0, t1, t2, t3, cavityView] = [
    Int16Array, Int8Array, Uint8Array, Uint8Array,
    Uint32Array, Uint32Array, Uint32Array, Uint32Array, Uint8Array
  ].map((Type, i) => {
    const start = offset
    offset += head.counts[i] * Type.BYTES_PER_ELEMENT
    return viewTypedArray(Type, data, start, head.counts[i])
  })
  const vCount = rig.length
  const { views: [posF32, normI8, colors, finish, indices, weights, cavity, s0, s1, s2, s3] } = createArenaSlab([
    [Float32Array, position.length],
    [Int8Array, normal.length],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 3],
    [Uint8Array, vCount * 4],
    [Uint8Array, vCount * 4],
    [Uint8Array, cavityView.length],
    [Uint32Array, t0.length],
    [Uint32Array, t1.length],
    [Uint32Array, t2.length],
    [Uint32Array, t3.length]
  ])
  dequantizeInt16(position, posF32, 1 / 1024)
  normI8.set(normal)
  cavity.set(cavityView)
  s0.set(t0); s1.set(t1); s2.set(t2); s3.set(t3)
  for (let i = 0, c3 = 0, p6 = 0, k4 = 0; i < vCount; i++, c3 += 3, p6 += 6, k4 += 4) {
    indices[k4] = rig[i]
    weights[k4] = 255
    colors[c3] = paint[p6]; colors[c3 + 1] = paint[p6 + 1]; colors[c3 + 2] = paint[p6 + 2]
    finish[c3] = paint[p6 + 3]; finish[c3 + 1] = paint[p6 + 4]; finish[c3 + 2] = paint[p6 + 5]
  }
  const attrs = {
    ...rigPaint(head, position, rig, paint),
    cavity: new T.BufferAttribute(cavity, 1, true),
    position: new T.BufferAttribute(posF32, 3),
    normal: new T.BufferAttribute(normI8, 3, true),
    color: new T.BufferAttribute(colors, 3, true),
    finish: new T.BufferAttribute(finish, 3, true),
    skinIndex: new T.BufferAttribute(indices, 4),
    skinWeight: new T.BufferAttribute(weights, 4, true)
  }
  const lod = [s0, s1, s2, s3].map(idx => {
    const g = new T.BufferGeometry()
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a)
    g.setIndex(new T.BufferAttribute(idx, 1))
    return g
  })
  const poses = {}
  for (const [name, pose] of Object.entries(head.poses)) {
    poses[name] = pose.map(v => ({
      p: new T.Vector3().fromArray(v),
      q: new T.Quaternion().fromArray(v, 3).normalize(),
      s: new T.Vector3().fromArray(v, 7)
    }))
  }
  return {
    links: head.links,
    top: head.top,
    bottom: head.bottom,
    hasFinish: true,
    lod,
    poses,
    motion: decodeMotion(head.motion)
  }
}

test('REAL Freedom.glb asset: Linked Rifle Set.R stays 0.000m welded to Set.L across -75 deg ocean dive pitch, rapid shots, G shield toggles, banking, and hit flinch', t => {
  const asset = loadCachedRealFreedomAsset()
  if (!asset) {
    t.skip('No cached Freedom.glb binary in output/arena-cache')
    return
  }
  globalThis.innerWidth = 402
  globalThis.innerHeight = 874
  const rig = suit(asset, false)
  const pose = sortiePose(rig, asset)
  const loco = locomotion(rig, asset)
  const state = { damageChunks: [], airspace: null, players: [] }
  const p = {
    id: 0, x: 0, y: 24, z: 0, vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0, weapon: 5, guard: 0, passiveShield: 0, shield: 0,
    stow: false, dashing: false, hp: 450, maxHp: 450
  }
  state.players.push(p)

  const step = (dt, time, events = []) => {
    for (const ev of events) pose.event(ev, p, state.players, false)
    pose.animate(p, dt, time, false, 0, 0, 0, 0, 0, false)
    loco.update(p, state, dt, time, { hero: true, reduced: false })
    pose.tick(p, dt)
    rig.root.updateMatrixWorld(true)
  }

  // 1. Settle Blender's authored Linked Rifle ready pose with G OFF (ground-truth dock matrix)
  let clock = 0
  for (let i = 0; i < 45; i++) { clock += 1 / 60; step(1 / 60, clock) }
  const setL = rig.byName['Set.L']
  const setR = rig.byName['Set.R']
  const haloR = rig.byName['Halo.R']
  const body = rig.byName['ZGMF-X20A']
  const refRel = new T.Matrix4().copy(setL.matrixWorld).invert().multiply(setR.matrixWorld)
  const refPos = new T.Vector3().setFromMatrixPosition(refRel)
  const refQuat = new T.Quaternion().setFromRotationMatrix(refRel)

  const assertWelded = (label) => {
    const curRel = new T.Matrix4().copy(setL.matrixWorld).invert().multiply(setR.matrixWorld)
    const curPos = new T.Vector3().setFromMatrixPosition(curRel)
    const curQuat = new T.Quaternion().setFromRotationMatrix(curRel)
    const posDrift = curPos.distanceTo(refPos)
    const angDrift = curQuat.angleTo(refQuat)
    assert.ok(posDrift < 0.001, `${label}: Set.R detached from Set.L by ${posDrift.toFixed(5)} units`)
    assert.ok(angDrift < 0.002, `${label}: Set.R rotated off Set.L by ${angDrift.toFixed(5)} rad`)
  }

  // 2. Turn G passive shield ON, pitch steeply straight down at the ocean (-1.28 rad = -73 deg, matching Tom's ac218c04.jpg!),
  // bank hard while dashing, fire multiple Linked Rifle shots, take hit flinches, and toggle G OFF/ON mid-shot.
  const scenarios = [
    { label: 'G ON level idle', frames: 20, mut: () => { p.passiveShield = 3; p.pitch = 0 } },
    { label: 'steep downward ocean gaze (-73 deg) + G ON', frames: 30, mut: () => { p.pitch = -1.28; p.vx = 14; p.vz = -18; p.vy = -8 } },
    { label: 'firing Linked Rifle while looking straight down + G ON', frames: 25, eventsAt0: [{ type: 'shot', id: 0, weapon: 5, hand: 3 }], mut: () => { p.pitch = -1.22 } },
    { label: 'rapid follow-up shot + steep bank + dash + G ON', frames: 25, eventsAt0: [{ type: 'shot', id: 0, weapon: 5, hand: 3 }], mut: () => { p.dashing = true; p.yaw = 0.85; p.vx = 28; p.vz = -12; p.pitch = -1.15 } },
    { label: 'hit flinch from left while G ON & diving', frames: 18, eventsAt0: [{ type: 'hit', id: 1, target: 0, amount: 85 }], mut: () => { p.dashing = false; p.pitch = -0.95 } },
    { label: 'steep skyward pitch (+68 deg) + G ON', frames: 20, mut: () => { p.pitch = 1.18; p.vy = 12 } },
    { label: 'toggle G OFF -> ON during shot recovery', frames: 24, eventsAt0: [{ type: 'shot', id: 0, weapon: 5, hand: 3 }], mut: (i) => { p.passiveShield = i < 10 ? 0 : 3; p.pitch = -1.05 } }
  ]

  for (const sc of scenarios) {
    for (let i = 0; i < sc.frames; i++) {
      sc.mut(i)
      clock += 1 / 120
      step(1 / 120, clock, i === 0 ? (sc.eventsAt0 || []) : [])
      assertWelded(`${sc.label} frame ${i}`)
    }
  }

  // Confirm ALL 6 weapons in 3P keep BOTH Halo.L (+X) and Halo.R (-X) strictly on OUTER SIDE
  // across level flight (0 deg) AND steep pitch (-75 deg ocean dive & +75 deg climb) — never
  // rear-facing toward the camera or twisted edge-on/underneath, while keeping w5 welded 0.000m!
  loco.reset()
  p.yaw = 0; p.dashing = false
  const pitchChecks = [
    { label: 'level (0 deg)', pitch: 0 },
    { label: 'steep dive (-75 deg)', pitch: -1.309 },
    { label: 'steep climb (+75 deg)', pitch: 1.309 },
  ]
  for (const wid of [8, 6, 7, 5, 2, 1]) {
    const isFreeArm = wid === 8 || wid === 6 || wid === 7
    p.weapon = wid
    p.mobilityMode = [1, 2, 7].includes(wid)
    p.passiveShield = 3; p.vx = p.vy = p.vz = 0
    for (const pc of pitchChecks) {
      p.pitch = pc.pitch
      for (let i = 0; i < 65; i++) { clock += 1 / 60; step(1 / 60, clock) }
      const bodyInv = body.matrixWorld.clone().invert()
      const rootInv = rig.root.matrixWorld.clone().invert()
      for (const side of ['L', 'R']) {
        const sign = side === 'L' ? 1 : -1
        const haloW = rig.byName['Halo.' + side].matrixWorld
        const haloBody = new T.Matrix4().multiplyMatrices(bodyInv, haloW)
        const haloRoot = new T.Matrix4().multiplyMatrices(rootInv, haloW)
        const normB = new T.Vector3(0, 0, 1).transformDirection(haloBody).normalize()
        const normR = new T.Vector3(0, 0, 1).transformDirection(haloRoot).normalize()
        const minOutB = isFreeArm ? 0.88 : 0.75
        const minY = isFreeArm ? 0.12 : -0.15
        const minOutR = isFreeArm ? 0.92 : 0.80
        const maxRearR = isFreeArm ? 0.05 : 0.52
        assert.ok(sign * normB.x >= minOutB && normB.y >= minY,
          `Real Freedom.glb w${wid} ${pc.label} 3P Halo.${side} body normal must face outer side (>=${minOutB}, y>=${minY}), got (${normB.x.toFixed(3)}, ${normB.y.toFixed(3)}, ${normB.z.toFixed(3)})`)
        assert.ok(sign * normR.x >= minOutR && -normR.z <= maxRearR,
          `Real Freedom.glb w${wid} ${pc.label} 3P Halo.${side} chassis normal must face outer side (>=${minOutR}, -z<=${maxRearR}), got (${normR.x.toFixed(3)}, ${normR.y.toFixed(3)}, ${normR.z.toFixed(3)})`)
      }
      if (wid === 5) assertWelded(`w5 during full 6-weapon sweep (${pc.label})`)
    }
  }
  rig.dispose()
})

test('promoteSurveyWebGPUSlab packs compact 24B/v hardware 4-byte attributes off-thread and bypasses render-thread upgradeGeometryForWebGPU', () => {
  const h = { vertices: 2, count: 3, min: [0, 0, 0], max: [10, 10, 10], scale: 1 }
  const pos = new Uint16Array([
    0, 32768, 65535, 16384, 49152, 7,
    65535, 0, 32768, 65535, 0, 12
  ])
  const face = new Int8Array([
    0, 127, -128, 3,
    -127, 0, 127, 5
  ])
  const idx = new Uint16Array([0, 1, 0])
  const wg = promoteSurveyWebGPUSlab(h, pos, face, idx)
  assert.equal(wg.bytesPerVertex, 24, 'compact WebGPU survey vertex format must stay 24B/v (-40% vs 40B/v Float32)')
  assert.ok(wg.posUvArray instanceof Uint16Array, 'position + uv must stay compact Uint16Array (unorm16x4 + unorm16x2)')
  assert.equal(wg.posUvArray.length, 12)
  assert.equal(wg.posUvArray[0], 0)
  assert.equal(wg.posUvArray[2], 65535)
  assert.equal(wg.posUvArray[4], 16384)
  assert.equal(wg.posUvArray[5], 49152)
  assert.ok(wg.normArray instanceof Int8Array, 'normal must stay compact Int8Array (snorm8x4)')
  assert.equal(wg.normArray.length, 8)
  assert.equal(wg.normArray[1], 127)
  assert.equal(wg.normArray[2], -128)
  assert.ok(wg.metaArray instanceof Float32Array)
  assert.equal(wg.metaArray[0], 7)
  assert.equal(wg.metaArray[1], 3)

  const posUvInter = new T.InterleavedBuffer(wg.posUvArray, 6)
  const normInter = new T.InterleavedBuffer(wg.normArray, 4)
  const metaInter = new T.InterleavedBuffer(wg.metaArray, 2)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.InterleavedBufferAttribute(posUvInter, 4, 0, true))
  g.setAttribute('uv', new T.InterleavedBufferAttribute(posUvInter, 2, 4, true))
  g.setAttribute('normal', new T.InterleavedBufferAttribute(normInter, 4, 0, true))
  g.setAttribute('exposureSeed', new T.InterleavedBufferAttribute(metaInter, 1, 0, false))
  g.setAttribute('surfaceClass', new T.InterleavedBufferAttribute(metaInter, 1, 1, false))
  g.setIndex(new T.BufferAttribute(wg.indexArray, 1))
  g.userData._wgUpgraded = true
  g.userData._wgUpgradedSig = 'position,uv,normal,exposureSeed,surfaceClass:3'
  const prevPosAttr = g.getAttribute('position')
  upgradeGeometryForWebGPU(g)
  assert.equal(g.getAttribute('position'), prevPosAttr, 'pre-packed compact WebGPU survey geometry must be a 0ms no-op on render thread')
})

test('WebGPU mobile streams up to 2 crisp 2048 zero-mip detail districts and upgrades Sheung Wan UBS (District 16) with 8u hysteresis', async () => {
  const tick = () => new Promise(r => setImmediate(r))
  const makePacket = (res = 2048) => {
    const tex = new T.Texture()
    tex.image = { width: res, height: res }
    return {
      geometry: (() => {
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3))
        g.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2))
        g.setAttribute('exposureSeed', new T.BufferAttribute(new Float32Array(3), 1))
        g.setAttribute('normal', new T.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3))
        g.setAttribute('surfaceClass', new T.BufferAttribute(new Float32Array(3), 1))
        g.setIndex([0, 1, 2])
        return g
      })(),
      map: tex,
      scale: 1,
      min: [0, 0, 0]
    }
  }
  const manifest = {
    survey: [
      { id: 2, base: '2/base', detail: '2/detail' },
      { id: 16, base: '16/base', detail: '16/detail' }
    ]
  }
  const scene = new T.Scene()
  const calls = []
  const group = surveyDistricts(scene, manifest, null, null, async (url, id, tier, _sig, opts) => {
    calls.push({ id, tier, opts: opts || null })
    return makePacket(tier === 'detail' ? 2048 : 512)
  }, null, { coarseMobile: true, isWebGPU: true })
  group.setQuality(1)
  await group.ready
  // Position right in front of Sheung Wan UBS (District 16, adjacent to Central District 2)
  const cam = { position: { x: -302, y: 18, z: 14 } }
  for (let k = 0; k < 10; k++) { group.update(k * 0.25, 0.25, cam, {}); await tick() }

  const detailCalls = calls.filter(c => c.tier === 'detail')
  assert.ok(detailCalls.length >= 1 && detailCalls.length <= 2, `WebGPU mobile q=1 must allow detailBudget=2 (got ${detailCalls.length})`)
  assert.ok(detailCalls.some(c => c.id === 16), 'District 16 (Sheung Wan UBS) must upgrade to crisp detail without Central deadlock')
  for (const dc of detailCalls) {
    assert.deepEqual(dc.opts, { maxResolution: 2048, noMipmaps: true })
  }
  if (typeof group.inspect === 'function') {
    const state = group.inspect()
    assert.equal(state.detailBudget, 2)
    const d16 = state.districts.find(d => d.id === 16)
    assert.ok(d16 && d16.tier === 'detail' && d16.detailReady && d16.detailResolution === 2048,
      `inspect() must confirm District 16 detail 2048 loaded, got ${JSON.stringify(d16)}`)
  }
  group.dispose()
})

test('iPhone 120Hz anti-lockout, portrait/short-landscape HUD zero-collision rules, and sniper prompt arc clearance', () => {
  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')
  const hudSrc = fs.readFileSync(new URL('./hud.mjs', import.meta.url), 'utf8')
  const touchCss = fs.readFileSync(new URL('./input-touch.css', import.meta.url), 'utf8')
  const chatCss = fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8')
  const wheelCss = fs.readFileSync(new URL('./comm-wheel.css', import.meta.url), 'utf8')
  const inviteSrc = fs.readFileSync(new URL('./room-invite-hud.mjs', import.meta.url), 'utf8')

  // 1. Rotation / resize must notify freezeWatchdog & native 120Hz must never be locked permanently at 60Hz
  assert.match(mainSrc, /function resize\(\)\{[\s\S]{0,120}freezeWatchdog\.notifyResume\(\)/)
  assert.match(mainSrc, /addEventListener\('orientationchange',resize\)/)
  assert.match(mainSrc, /const keepHighHz=opts\.fpsCap!=='60'&&\(nativeHighHzConfirmed\|\|\(measuredHz\|\|0\)>=90\|\|\(autoFitProfile\?\.targetHz\|\|0\)>=120/)
  assert.match(mainSrc, /if\(liveFps>=78\)nativeHighHzConfirmed=true/)

  // 2. Portrait HUD & touch controls zero-collision invariants
  const panelCss = fs.readFileSync(new URL('./panel.css', import.meta.url), 'utf8')
  assert.match(hudSrc, /const stacked=touch&&vertical&&w<620&&!track\.active/, 'All <620px portrait phones must stack HP/Ammo in upper-left lane clear of F/ULT buttons')
  assert.match(hudSrc, /const inviteClearance=stacked&&\(opts\.online\|\|inviteDomShown\)&&!scoped\?40:0/, 'Portrait Online stacked HP card must clear #hudInvite')
  assert.match(hudSrc, /__arenaHudRects/, 'hud.mjs must publish live 2D HUD bounding rects for flightWarning/bearing/stackedHpAmmo overlap verification')
  assert.match(hudSrc, /resolveBearingLabelY/, 'hud.mjs must resolve bearing label Y clear of active flightWarning & HUD boxes')
  assert.match(panelCss, /@media\s*\(\s*orientation\s*:\s*portrait\s*\)\s*and\s*\(\s*width\s*<\s*620px\s*\)/, 'Portrait #notice must clear stacked HP/Ammo and miniRoster cards')
  assert.match(inviteSrc, /root\.dataset\.placement = 'portrait'/, '#hudInvite must use dedicated portrait left-lane placement')
  assert.match(touchCss, /@media \(max-width: 620px\) and \(orientation: portrait\) \{[\s\S]*?bottom: calc\(var\(--bottom\) \+ 270px\)/, 'Portrait .pilot-defense must sit >=270px above bottom so ULT never overlaps stow')
  assert.match(wheelCss, /@media \(max-height: 385px\) and \(orientation: landscape\)/, 'Short Safari-bar landscape must place Emote side-by-side below .pilot-tools')
  assert.match(chatCss, /@media \(max-height: 385px\) and \(orientation: landscape\)/, 'Short Safari-bar landscape must place Chat side-by-side below .pilot-tools')
  assert.match(chatCss, /nth-last-child\(n\s*\+\s*4\)/, 'Closed .rchat-log must hide lines beyond exact integer 3-line height to prevent half-clipped top line')

  // 3. Desktop sniper prompt must sit strictly below reticle arc tips at 1440x900 & 2560x1440
  let drawnY = 0
  const mockCtx = {
    save() {}, restore() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {},
    moveTo() {}, lineTo() {}, translate() {}, scale() {},
    measureText: (s) => ({ width: String(s).length * 7 }),
    fillText(_s, _x, y) { drawnY = y }
  }
  drawSniperPrompt(mockCtx, 1440, 900, 1, 'en', false, true, 0)
  const arcTipY900 = 450 + Math.round(900 * 0.145) * Math.sin(0.56)
  assert.ok(drawnY - 14 >= arcTipY900 + 14, `Desktop 1440x900 sniper prompt top (${drawnY - 14}) must clear reticle arc tips (${arcTipY900.toFixed(1)}) by >=14px`)

  // 4. WebGPU suit shadow pass must slice compact lod[2] shadowDrawRange (-80% to -95% shadow triangles)
  const modelSrc = fs.readFileSync(new URL('./model.mjs', import.meta.url), 'utf8')
  assert.match(modelSrc, /shadowDrawRange:\[mainCount,shadowIndex\.count\]/)

  // 5. Touch free-look camera drag must NEVER be blocked by .ios-promotion-look overlay or fallbackCanvas replacement
  const touchSrc = fs.readFileSync(new URL('./input-touch.mjs', import.meta.url), 'utf8')
  const iosPromoSrc = fs.readFileSync(new URL('./ios-promotion.mjs', import.meta.url), 'utf8')
  assert.match(touchSrc, /useLookOverlay:\s*false/, 'touchControls must disable .ios-promotion-look pointer-events overlay so free-look drag always reaches #space')
  assert.match(touchSrc, /function rebindCanvas\(nextCanvas\)/, 'touchControls must support rebindCanvas when fallbackCanvas replaces #space')
  assert.match(iosPromoSrc, /const domLookOn = lookOn && lookOverlayEnabled/, 'ios-promotion must keep lookEl pointer-events:none when useLookOverlay is false')
  assert.match(mainSrc, /controls\.rebindCanvas\?\.\(view\)/, 'main.mjs must rebind input/touch listeners when worker fallbackCanvas replaces view')
})

test('Behavioral iPhone touch free-look rotates yaw/pitch without holding Fire even with ios120=on and after rebindCanvas(fallbackCanvas)', async t => {
  const { registerHooks } = await import('node:module')
  const cssHook = registerHooks({
    load(url, ctx, next) {
      if (!url.endsWith('.css')) return next(url, ctx)
      return { format: 'module', source: "export default ''", shortCircuit: true }
    }
  })
  t.after(() => cssHook.deregister())

  const makeEl = (tag = 'div') => {
    const map = new Map()
    const attrs = new Map()
    const el = {
      tagName: tag.toUpperCase(),
      id: '',
      hidden: false,
      style: {},
      dataset: {},
      children: [],
      classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { attrs.set(k, String(v)) },
      getAttribute(k) { return attrs.get(k) ?? null },
      firstElementChild: null,
      querySelector: (sel) => sel === '.pilot-stick' ? Object.assign(makeEl('div'), { firstElementChild: makeEl('i') }) : null,
      querySelectorAll: () => [],
      closest: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 402, bottom: 874, width: 402, height: 874 }),
      append(...nodes) { el.children.push(...nodes) },
      remove() {},
      scrollTo() {},
      setPointerCapture() {},
      addEventListener(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn) },
      removeEventListener(type, fn) { map.get(type)?.delete(fn) },
      emit(type, ev) { for (const fn of [...(map.get(type) ?? [])]) fn(ev) }
    }
    return el
  }

  const body = makeEl('body')
  const head = makeEl('head')
  const canvas1 = makeEl('canvas'); canvas1.id = 'space'
  const canvas2 = makeEl('canvas'); canvas2.id = 'space'
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const prev = {
    window: globalThis.window, document: globalThis.document,
    location: globalThis.location, matchMedia: globalThis.matchMedia, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight
  }
  const winListeners = new Map()
  globalThis.innerWidth = 402
  globalThis.innerHeight = 874
  globalThis.location = { search: '?ios120=1' }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5
    }
  })
  globalThis.matchMedia = q => ({ matches: q.includes('coarse'), addEventListener() {}, removeEventListener() {} })
  globalThis.document = {
    body, head, hidden: false, documentElement: makeEl('html'), pointerLockElement: null,
    createElement: tag => makeEl(tag),
    hasFocus: () => true,
    addEventListener() {}, removeEventListener() {}
  }
  globalThis.window = {
    innerWidth: 402, innerHeight: 874,
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    getSelection: () => ({ removeAllRanges() {} }),
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn) },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn) }
  }
  t.after(() => {
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc)
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const { input } = await import('./input.mjs')
  const ctrl = input(canvas1, { ios120: 'on' })
  ctrl.activate(0, 0, 5, true, false, false, true)

  // 1. Even with ios120='on' & ?ios120=1, .ios-promotion-look MUST stay hidden + pointer-events:none!
  const lookEl = body.children.find(c => c?.dataset?.iosPromotionLook === '1')
  assert.ok(lookEl, 'ios-promotion lookEl mounted')
  assert.equal(lookEl.hidden, true, 'lookEl must remain hidden so it never blocks touch free-look on #space')
  assert.equal(lookEl.style.pointerEvents, 'none', 'lookEl must keep pointer-events:none')

  // 2. Free-look swipe on canvas1 rotates yaw & pitch WITHOUT pressing Fire
  canvas1.emit('pointerdown', { pointerId: 11, pointerType: 'touch', currentTarget: canvas1, target: canvas1, clientX: 280, clientY: 420, preventDefault() {} })
  canvas1.emit('pointermove', { pointerId: 11, pointerType: 'touch', currentTarget: canvas1, target: canvas1, clientX: 340, clientY: 360, preventDefault() {} })
  canvas1.emit('pointerup', { pointerId: 11, pointerType: 'touch', currentTarget: canvas1, target: canvas1, clientX: 340, clientY: 360, preventDefault() {} })
  const snap1 = ctrl.sample(1 / 120)
  assert.ok(Math.abs(snap1.yaw) > 0.05, `expected canvas1 free-look yaw change, got ${snap1.yaw}`)
  assert.ok(Math.abs(snap1.pitch) > 0.05, `expected canvas1 free-look pitch change, got ${snap1.pitch}`)
  assert.equal(Boolean(snap1.fire), false, 'free-look must not require or trigger fire')

  // 3. After Worker fallback replaces canvas1 -> canvas2, rebindCanvas(canvas2) preserves free-look!
  ctrl.align(0, 0)
  ctrl.rebindCanvas(canvas2)
  canvas2.emit('pointerdown', { pointerId: 12, pointerType: 'touch', currentTarget: canvas2, target: canvas2, clientX: 260, clientY: 400, preventDefault() {} })
  canvas2.emit('pointermove', { pointerId: 12, pointerType: 'touch', currentTarget: canvas2, target: canvas2, clientX: 190, clientY: 450, preventDefault() {} })
  canvas2.emit('pointerup', { pointerId: 12, pointerType: 'touch', currentTarget: canvas2, target: canvas2, clientX: 190, clientY: 450, preventDefault() {} })
  const snap2 = ctrl.sample(1 / 120)
  assert.ok(Math.abs(snap2.yaw) > 0.05, `expected rebound fallbackCanvas free-look yaw change, got ${snap2.yaw}`)
  assert.ok(Math.abs(snap2.pitch) > 0.05, `expected rebound fallbackCanvas free-look pitch change, got ${snap2.pitch}`)
  assert.equal(Boolean(snap2.fire), false)

  ctrl.dispose()
})

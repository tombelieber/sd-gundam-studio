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

function loadCachedRealFreedomAsset() {
  const cacheDir = path.resolve('output/arena-cache')
  if (!fs.existsSync(cacheDir)) return null
  const bins = fs.readdirSync(cacheDir)
    .filter(f => f.endsWith('.bin'))
    .map(f => ({ full: path.join(cacheDir, f), mtime: fs.statSync(path.join(cacheDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
  if (!bins.length) return null
  const raw = zlib.gunzipSync(fs.readFileSync(bins[0].full))
  const data = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const n = new DataView(data).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, n)))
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

  // Confirm ALL 6 weapons in 3P keep BOTH Halo.L (+X) and Halo.R (-X) strictly on OUTER/UPPER side (never inward or under!)
  loco.reset()
  p.yaw = 0; p.dashing = false
  for (const wid of [8, 5, 6, 1, 2, 7]) {
    p.weapon = wid
    p.mobilityMode = [1, 2, 7].includes(wid)
    p.passiveShield = 3; p.pitch = 0; p.vx = p.vy = p.vz = 0
    for (let i = 0; i < 90; i++) { clock += 1 / 60; step(1 / 60, clock) }
    const bodyInv = body.matrixWorld.clone().invert()
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? 1 : -1
      const haloM = new T.Matrix4().multiplyMatrices(bodyInv, rig.byName['Halo.' + side].matrixWorld)
      const norm = new T.Vector3(0, 0, 1).transformDirection(haloM).normalize()
      assert.ok(sign * norm.x > 0.25 && norm.y >= -0.18,
        `Real Freedom.glb w${wid} 3P Halo.${side} must face outer/upper side (never under), got (${norm.x.toFixed(2)}, ${norm.y.toFixed(2)}, ${norm.z.toFixed(2)})`)
    }
    if (wid === 5) assertWelded('w5 after full 6-weapon sweep')
  }
  rig.dispose()
})

test('promoteSurveyWebGPUSlab packs 10-float interleaved attributes off-thread and bypasses render-thread upgradeGeometryForWebGPU', () => {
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
  assert.equal(wg.f32Array.length, 20)
  assert.ok(Math.abs(wg.f32Array[0] - 0) < 1e-6)
  assert.ok(Math.abs(wg.f32Array[2] - 1) < 1e-6)
  assert.equal(wg.f32Array[5], 7)
  assert.ok(Math.abs(wg.f32Array[7] - 1) < 1e-6)
  assert.equal(wg.f32Array[8], -1, '-128 Int8 normal must clamp cleanly to -1')
  assert.equal(wg.f32Array[9], 3)

  const inter = new T.InterleavedBuffer(wg.f32Array, 10)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.InterleavedBufferAttribute(inter, 3, 0, false))
  g.setAttribute('uv', new T.InterleavedBufferAttribute(inter, 2, 3, false))
  g.setAttribute('exposureSeed', new T.InterleavedBufferAttribute(inter, 1, 5, false))
  g.setAttribute('normal', new T.InterleavedBufferAttribute(inter, 3, 6, false))
  g.setAttribute('surfaceClass', new T.InterleavedBufferAttribute(inter, 1, 9, false))
  g.setIndex(new T.BufferAttribute(wg.indexArray, 1))
  g.userData._wgUpgraded = true
  g.userData._wgUpgradedSig = 'position,uv,exposureSeed,normal,surfaceClass:1'
  const prevPosAttr = g.getAttribute('position')
  upgradeGeometryForWebGPU(g)
  assert.equal(g.getAttribute('position'), prevPosAttr, 'pre-promoted WebGPU survey geometry must be a 0ms no-op on render thread')
})

test('WebGPU mobile streams 1 downscaled 2048 zero-mip detail district for sharp nearby buildings while legacy WebGL2 mobile skips 4K detail', async () => {
  const tick = () => new Promise(r => setImmediate(r))
  const makePacket = () => ({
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
    map: new T.Texture(),
    scale: 1,
    min: [0, 0, 0]
  })
  const manifest = { survey: [{ id: 1, base: '1/base', detail: '1/detail' }, { id: 2, base: '2/base', detail: '2/detail' }] }
  const scene = new T.Scene()
  const calls = []
  const group = surveyDistricts(scene, manifest, null, null, async (url, id, tier, _sig, opts) => {
    calls.push({ id, tier, opts: opts || null })
    return makePacket()
  }, null, { coarseMobile: true, isWebGPU: true })
  group.setQuality(1)
  await group.ready
  const cam = { position: { x: 155, y: 8, z: -62 } }
  for (let k = 0; k < 5; k++) { group.update(k, 0.016, cam, {}); await tick() }

  const detailCalls = calls.filter(c => c.tier === 'detail')
  assert.equal(detailCalls.length, 1, 'WebGPU mobile q=1 must upgrade the 1 nearest district to crisp detail')
  assert.deepEqual(detailCalls[0].opts, { maxResolution: 2048, noMipmaps: true })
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
  assert.match(hudSrc, /const stacked=touch&&vertical&&w<620&&!track\.active/, 'All <620px portrait phones must stack HP/Ammo in upper-left lane clear of F/ULT buttons')
  assert.match(hudSrc, /const inviteClearance=stacked&&\(opts\.online\|\|inviteDomShown\)&&!scoped\?40:0/, 'Portrait Online stacked HP card must clear #hudInvite')
  assert.match(inviteSrc, /root\.dataset\.placement = 'portrait'/, '#hudInvite must use dedicated portrait left-lane placement')
  assert.match(touchCss, /@media \(max-width: 620px\) and \(orientation: portrait\) \{[\s\S]*?bottom: calc\(var\(--bottom\) \+ 270px\)/, 'Portrait .pilot-defense must sit >=270px above bottom so ULT never overlaps stow')
  assert.match(wheelCss, /@media \(max-height: 385px\) and \(orientation: landscape\)/, 'Short Safari-bar landscape must place Emote side-by-side below .pilot-tools')
  assert.match(chatCss, /@media \(max-height: 385px\) and \(orientation: landscape\)/, 'Short Safari-bar landscape must place Chat side-by-side below .pilot-tools')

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
})

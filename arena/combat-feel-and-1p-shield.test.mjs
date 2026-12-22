import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import { firstPerson } from './first-person.mjs'
import { suit } from './model.mjs'
import { impacts } from './fx-impacts.mjs'
import { effects } from './effects.mjs'
import { lifespan } from './fx-actions.mjs'
import { gestures } from './gesture.mjs'
import { cues } from './audio-cues.mjs'
import { mixer } from './audio-mix.mjs'
import { sampleRate, synth } from './audio-patches.mjs'

function makeStrikeFreedomRig() {
  const links = [], rest = [], byNameIdx = {}
  const add = (name, parentName, p = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) => {
    const idx = links.length
    links.push([name, parentName == null ? -1 : byNameIdx[parentName]])
    byNameIdx[name] = idx
    rest.push({
      p: new T.Vector3(...p),
      q: new T.Quaternion(...q).normalize(),
      s: new T.Vector3(...s)
    })
  }
  add('ZGMF-X20A', null, [0, 0.01, -0.14])
  add('Pelvis', 'ZGMF-X20A', [0, -0.846, -0.025])
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    add('Shoulder.' + side, 'ZGMF-X20A', [s * 1.173, 0.222, -0.056])
    add('Upper arm.' + side, 'ZGMF-X20A', [s * 1.31, 0.047, 0.041], [-0.205, -s * 0.08, s * 0.365, 0.904])
    add('Elbow.' + side, 'Upper arm.' + side, [0, -0.882, 0], [-0.03, s * 0.80, -s * 0.31, 0.50])
    add('Guard.' + side, 'Elbow.' + side, [0, -0.073, 0.229])
    add('Halo.' + side, 'Guard.' + side, [0, -0.281, 0.236], [0, 0, 0, 1], [0.0001, 0.0001, 0.0001])
    add('Wrist.' + side, 'Elbow.' + side, [-s * 0.037, -1.051, -0.013], [0, s * 0.99, s * 0.14, 0])
    add('Set.' + side, 'Wrist.' + side, [0, -0.239, 0.195])
    add('Slide.' + side, 'Set.' + side, [0, 1.8, -0.2])
    add('Petal.' + side, 'Wrist.' + side, [0, -0.1, 0])
    add('Sash.' + side, 'Pelvis', [s * 0.65, -0.2, 0.1])
    add('Offset.' + side, 'Sash.' + side, [0, -0.52, 0])
    for (let i = 0; i < 4; i++) add('Plume' + i + '.' + side, 'ZGMF-X20A', [s * 0.5, 0.5, -0.4])
  }
  const pos = [], skin = [], weight = [], idx = []
  links.forEach((_, i) => {
    pos.push(i, 0, 0, i + 0.1, 0, 0, i, 0.1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const clonePose = () => rest.map(v => ({ p: v.p.clone(), q: v.q.clone(), s: v.s.clone() }))
  const asset = {
    links, top: 3.424, bottom: -4.791,
    lod: [geo, geo, geo, geo],
    poses: { rest: clonePose(), bind: clonePose(), aim: clonePose(), fly: clonePose() },
    motion: {}
  }
  const rig = suit(asset, false)
  rig.asset = asset
  rig.root.updateMatrixWorld(true)
  return { asset, rig }
}

function makeMockAudioContext() {
  const sources = []
  const connections = new Map()
  const gainTargets = []
  function param(initial = 0, onTarget) {
    return {
      value: initial,
      setValueAtTime(v) { this.value = v },
      setTargetAtTime(target, at, tau) { onTarget?.({ target, at, tau }) },
      linearRampToValueAtTime() {},
      cancelScheduledValues() {}
    }
  }
  function makeNode(kind) {
    const n = {
      kind,
      connect(to) {
        connections.set(n, to)
        return to
      },
      disconnect() {}
    }
    return n
  }
  const context = {
    sampleRate,
    currentTime: 0,
    state: 'running',
    destination: { kind: 'destination' },
    createGain() {
      const g = makeNode('gain')
      g.gain = param(1, e => gainTargets.push({ node: g, ...e }))
      return g
    },
    createDynamicsCompressor() {
      const c = makeNode('compressor')
      c.threshold = param(0); c.knee = param(0); c.ratio = param(1); c.attack = param(0); c.release = param(0)
      return c
    },
    createWaveShaper() {
      const s = makeNode('shaper')
      s.curve = null
      return s
    },
    createBiquadFilter() {
      const f = makeNode('filter')
      f.type = 'lowpass'; f.frequency = param(350); f.Q = param(1); f.gain = param(0)
      return f
    },
    createStereoPanner() {
      const p = makeNode('panner')
      p.pan = param(0)
      return p
    },
    createDelay() {
      const d = makeNode('delay')
      d.delayTime = param(0)
      return d
    },
    createConvolver() {
      const c = makeNode('convolver')
      c.normalize = true; c.buffer = null
      return c
    },
    createOscillator() {
      const o = makeNode('osc')
      o.frequency = param(440); o.start = () => {}; o.stop = () => {}
      return o
    },
    createBuffer(channels, length, rate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      return {
        length, sampleRate: rate, numberOfChannels: channels, duration: length / rate,
        getChannelData: c => data[c],
        copyToChannel: (src, c) => data[c].set(src)
      }
    },
    createBufferSource() {
      const src = makeNode('source')
      src.buffer = null
      src.loop = false
      src.playbackRate = param(1)
      src.start = (when, offset, duration) => {
        sources.push({ src, when, offset, duration, buffer: src.buffer })
      }
      src.stop = () => {}
      return src
    }
  }
  function reachesNodeKind(startNode, targetKind) {
    let cur = startNode
    const seen = new Set()
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      if (cur.kind === targetKind) return true
      cur = connections.get(cur)
    }
    return false
  }
  return { context, sources, gainTargets, reachesNodeKind }
}

test('Bug #8: 1P passive Left/Right/Both shields animate forearm presentation cleanly across all weapons, stow, and aspect ratios', () => {
  const { asset, rig } = makeStrikeFreedomRig()
  const world = new T.Scene()
  const fp = firstPerson(world, [asset], { pilot: () => rig, anchor: () => null })
  let view
  const renderer = { autoClear: true, clearDepth() {}, render(s) { view = s } }

  // Verify animated forearm side-presentation lift (passive OFF vs passive ON moves hand cleanly)
  const cam16 = new T.PerspectiveCamera(68, 16 / 9, 0.08, 300)
  cam16.updateMatrixWorld()
  const camInv16 = cam16.matrixWorld.clone().invert()
  for (const s of ['L', 'R']) rig.byName['Set.' + s].scale.setScalar(0.0001)
  rig.root.updateMatrixWorld(true)
  rig.mesh.userData.gear = { id: 'core', phase: 'ready', panels: { L: 0, R: 0 }, passive: { L: 0, R: 0 }, draw: 1, shield: 0 }
  rig.mesh.userData.cue = null
  const me = { id: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, dashing: false, ammo: 12, weapon: 8, shieldHp: 180, shieldBroken: false }
  fp.update(true, me, [], 1 / 60, 0.1, cam16, {}, false, [], 0)
  fp.render(renderer, cam16)
  const offPosR = new T.Vector3().setFromMatrixPosition(new T.Matrix4().multiplyMatrices(camInv16, view.getObjectByName('First person hand R').matrix))
  rig.mesh.userData.gear.passive = { L: 0, R: 1 }
  fp.update(true, me, [], 1 / 60, 0.2, cam16, {}, false, [], 2)
  fp.render(renderer, cam16)
  const onPosR = new T.Vector3().setFromMatrixPosition(new T.Matrix4().multiplyMatrices(camInv16, view.getObjectByName('First person hand R').matrix))
  assert.ok(onPosR.distanceTo(offPosR) > 0.12, `Right passive toggle must visibly animate 1P forearm presentation (delta=${onPosR.distanceTo(offPosR).toFixed(3)})`)
  assert.equal(view.getObjectByName('First person Halo.R').getObjectByName('Optical layer').visible, true)
  assert.equal(view.getObjectByName('First person Halo.L').getObjectByName('Optical layer').visible, false)

  // Verify across 4:3, 16:9, and iPhone 844x390 landscape across weapons + stowed
  for (const aspect of [4 / 3, 16 / 9, 844 / 390]) {
    const cam = new T.PerspectiveCamera(68, aspect, 0.08, 300)
    cam.updateMatrixWorld()
    const inv = cam.matrixWorld.clone().invert()
    for (const [id, weapon, stow] of [['blades', 1, false], ['twin', 2, false], ['linked', 5, false], ['wings', 6, false], ['waist', 7, false], ['core', 8, false], ['twin', 2, true]]) {
      for (const s of ['L', 'R']) {
        rig.byName['Set.' + s].scale.setScalar((id === 'twin' || id === 'linked') ? 1 : 0.0001)
        rig.byName['Petal.' + s].scale.setScalar(id === 'blades' ? 1 : 0.0001)
      }
      rig.root.updateMatrixWorld(true)
      rig.mesh.userData.gear = { id, phase: stow ? 'stowed' : 'ready', panels: { L: 0, R: 0 }, passive: { L: 1, R: 1 }, draw: stow ? 0 : 1, shield: 0 }
      fp.update(true, { ...me, weapon }, [], 1 / 60, 0.5, cam, {}, false, [], 3)
      fp.render(renderer, cam)
      for (const s of ['L', 'R']) {
        const sign = s === 'R' ? 1 : -1
        const halo = view.getObjectByName('First person Halo.' + s)
        const opt = halo.getObjectByName('Optical layer')
        assert.equal(opt.visible, true)
        assert.ok(opt.material.fragmentShader.includes('aperture'), 'stage/iris.js shader intact')
        const m = new T.Matrix4().multiplyMatrices(inv, halo.matrix)
        const cuff = view.getObjectByName('First person cuff ' + s)
        const gm = new T.Matrix4().multiplyMatrices(inv, new T.Matrix4().multiplyMatrices(cuff.matrix, rig.byName['Guard.' + s].matrixWorld))
        const p = new T.Vector3().setFromMatrixPosition(m)
        const ndc = p.clone().applyMatrix4(cam.projectionMatrix)
        assert.ok(Math.abs(ndc.x) <= 0.94 && ndc.y >= -0.85, `aspect=${aspect.toFixed(2)} ${id}(stow=${stow}) ${s} ndc=(${ndc.x.toFixed(2)},${ndc.y.toFixed(2)})`)
        const norm = new T.Vector3(0, 0, 1).transformDirection(m).normalize()
        const gNorm = new T.Vector3(0, 0, 1).transformDirection(gm).normalize()
        assert.ok(norm.dot(gNorm) > 0.999, `aspect=${aspect.toFixed(2)} ${id} ${s} Halo must stay 100% coplanar with Guard emitter`)
        const facing = Math.abs(p.clone().normalize().dot(norm))
        assert.ok(facing >= 0.55, `aspect=${aspect.toFixed(2)} ${id} ${s} |view·n|=${facing.toFixed(2)} must be >=0.55`)
      }
    }
  }
  rig.dispose()
})

test('Bug #4: Kill explosion is dramatically larger than normal hit & W8 core, has multi-stage chain fireballs, 2.4s 28-billow plume, and keeps weapon signature', () => {
  // Confirm zero flat 2D ring() introduced in fx-impacts.mjs
  const src = readFileSync(new URL('./fx-impacts.mjs', import.meta.url), 'utf8')
  const stripped = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.equal(/\bring\s*\(/.test(stripped), false, 'fx-impacts.mjs must never call flat 2D ring()')

  function sampleDraw(ev, t, kill, camDist = 24) {
    const sprites = [], lines = [], chips = [], stamps = []
    const fx = impacts({
      sprite(pos, w, h, tint, alpha, mode) {
        sprites.push({ pos: pos.clone(), w, h, tint, alpha, mode })
      },
      line(a, b, w0, w1, tint, a0, a1) {
        lines.push({ a: a.clone(), b: b.clone(), w0, w1, tint, a0, a1 })
      },
      chip(pos, n, age, r, tint, alpha, heat) {
        chips.push({ pos: pos.clone(), r, alpha, heat })
      },
      stamp(pos, normal, r, tint, alpha, heat) {
        stamps.push({ r, alpha, heat })
      }
    })
    fx.frame({ windX: 1, windZ: 0 }, { position: new T.Vector3(0, 4, camDist) }, false)
    fx.draw(ev, t, kill)
    const maxW = sprites.reduce((m, s) => Math.max(m, s.w), 0)
    const maxAlpha = sprites.reduce((m, s) => Math.max(m, s.alpha), 0)
    return { sprites, lines, chips, stamps, maxW, maxAlpha }
  }

  const baseEvent = {
    to: new T.Vector3(0, 4, 0),
    normal: new T.Vector3(0, 0, 1),
    ground: 0,
    seed: 123,
    weapon: 2,
    amount: 45,
    combo: 1,
    blocked: false,
    local: true,
    enemy: false,
    surface: false,
    markLimit: 0
  }

  const rifleHit = sampleDraw(baseEvent, 0.06, false, 24)
  const coreHit = sampleDraw({ ...baseEvent, weapon: 8, amount: 140 }, 0.06, false, 24)
  const killBurst = sampleDraw(baseEvent, 0.06, true, 24)

  // Kill explosion dwarfs rifle hit (>2.5x) and beats W8 Core Cannon (>1.3x)
  assert.ok(killBurst.maxW > rifleHit.maxW * 2.5, `kill maxW=${killBurst.maxW.toFixed(2)} must exceed 2.5x rifle hit ${rifleHit.maxW.toFixed(2)}`)
  assert.ok(killBurst.maxW > coreHit.maxW * 1.25, `kill maxW=${killBurst.maxW.toFixed(2)} must exceed W8 core hit ${coreHit.maxW.toFixed(2)}`)
  assert.ok(killBurst.lines.length > rifleHit.lines.length * 2, 'kill must emit volumetric shockwave arcs + heavier radial bursts')
  assert.ok(killBurst.chips.length > rifleHit.chips.length * 2, 'kill must throw substantially more burning armor debris')

  // Close-range kill explosion is NOT crushed down to 33%
  const closeKill = sampleDraw(baseEvent, 0.12, true, 2.5)
  const farKill = sampleDraw(baseEvent, 0.12, true, 24)
  assert.ok(closeKill.maxW >= farKill.maxW * 0.78, `close kill must retain scale (${closeKill.maxW.toFixed(2)} vs ${farKill.maxW.toFixed(2)})`)
  assert.ok(closeKill.maxAlpha >= farKill.maxAlpha * 0.70, `close kill must not shrink alpha to 33% (${closeKill.maxAlpha.toFixed(2)} vs ${farKill.maxAlpha.toFixed(2)})`)

  // Multi-stage staggered secondary chain detonations at 0.14s and 0.30s (off-center fireballs)
  const stage1 = sampleDraw(baseEvent, 0.17, true, 24)
  const stage2 = sampleDraw(baseEvent, 0.34, true, 24)
  assert.ok(stage1.sprites.some(s => s.pos.distanceTo(baseEvent.to) > 0.8 && s.alpha > 0.7), '0.14s secondary chain detonation fireball must fire off-center')
  assert.ok(stage2.sprites.some(s => s.pos.distanceTo(baseEvent.to) > 1.0 && s.alpha > 0.7), '0.30s secondary chain detonation fireball must fire off-center')

  // Dense 28-billow smoke plume stays active past 2.0s up to 2.4s
  const lateSmoke = sampleDraw(baseEvent, 2.15, true, 24)
  assert.ok(lateSmoke.sprites.length >= 12, `kill smoke plume must still billow at t=2.15s (life=2.4s), got ${lateSmoke.sprites.length}`)
  const billowPeak = sampleDraw(baseEvent, 0.55, true, 24)
  const smokeSprites = billowPeak.sprites.filter(s => s.mode === 2)
  assert.ok(smokeSprites.length >= 26, `kill must render >=26 dense smoke billows (28 target), got ${smokeSprites.length}`)

  // Weapon signatures stay active on kills (e.g. W1 rose slash, W7 twin gold rail flares)
  const saberKill = sampleDraw({ ...baseEvent, weapon: 1, combo: 3 }, 0.06, true, 24)
  const rifleKill = sampleDraw({ ...baseEvent, weapon: 2 }, 0.06, true, 24)
  assert.ok(saberKill.lines.length > rifleKill.lines.length, 'weapon signature must still fire on kills (saber cross)')
})

test('Bug #4: effects.mjs wires shatter, parry, backCritBurst, and podExplosion & gesture.mjs triggers 55ms kill hitstop', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(68, 16 / 9, 0.1, 1000)
  camera.position.set(0, 5, 16)
  const fx = effects(scene)
  const players = [
    { id: 0, team: 0, x: 0, y: 0, z: 0, hp: 420, shield: 0, invuln: 0, yaw: 0, vx: 0, vy: 0, vz: 0, dashing: false },
    { id: 1, team: 1, x: 0, y: 0, z: -8, hp: 420, shield: 0, invuln: 0, yaw: 0, vx: 0, vy: 0, vz: 0, dashing: false }
  ]
  const state = { players }

  for (const [label, ev] of [
    ['shieldBreak', { type: 'shieldBreak', id: 1, target: 0, x: 0, y: 2, z: -8, weapon: 2 }],
    ['guardBreak', { type: 'guardBreak', id: 1, target: 0, x: 0, y: 2, z: -8, weapon: 5 }],
    ['justGuard', { type: 'justGuard', id: 0, target: 1, x: 0, y: 2, z: 0, weapon: 2 }],
    ['backCrit standalone', { type: 'backCrit', id: 0, target: 1, x: 0, y: 2, z: -8, weapon: 2 }],
    ['hit + backCrit flag', { type: 'hit', id: 0, target: 1, x: 0, y: 2, z: -8, weapon: 2, amount: 85, backCrit: true }],
    ['podBreak', { type: 'podBreak', id: 0, target: 1, x: 3, y: 4, z: -6, weapon: 6 }],
    ['podBreak neutral id=-1', { type: 'podBreak', id: -1, target: 1, x: 3, y: 4, z: -6, weapon: 6 }]
  ]) {
    assert.ok(Object.hasOwn(lifespan, ev.type), `${ev.type} registered in lifespan`)
    fx.clear()
    fx.update(state, [ev], players[0], 1 / 60, 0.1, camera)
    fx.update(state, [], players[0], 1 / 60, 0.12, camera)
    const trails = scene.getObjectByName('Combat trails').geometry.drawRange.count
    const embers = scene.getObjectByName('Combat embers').geometry.drawRange.count
    assert.ok(trails > 0 && embers > 0, `${label} must emit bespoke trails (${trails}) & embers (${embers})`)
    if (ev.type === 'shieldBreak' || ev.type === 'podBreak') {
      const chips = scene.getObjectByName('Combat fragments').geometry.drawRange.count
      assert.ok(chips > 0, `${label} must also eject 3D shatter/pod debris chips`)
    }
  }
  fx.dispose()

  // gesture.mjs 55ms kill hitstop
  const g = gestures(true)
  const me = { id: 0, weapon: 2, stow: false, guard: 0, dashing: false }
  g.event({ type: 'shot', id: 0, weapon: 2, hand: 1 }, me, [me], false)
  g.event({ type: 'kill', id: 0, target: 1, weapon: 2 }, me, [me], false)
  assert.equal(g.sample(me).stopped, true, 'local kill must activate hitstop immediately')
  assert.equal(g.sample(me).act.stopped, true, 'act cue must report stopped during kill hitstop')
  const t0 = g.sample(me).act.elapsed
  g.tick(me, 0.040)
  assert.equal(g.sample(me).stopped, true, 'hitstop must still hold at 40ms (< 55ms)')
  assert.equal(g.sample(me).act.elapsed, t0, 'pose clock must stay frozen during kill hitstop')
  g.tick(me, 0.020) // 60ms total -> 5ms past 55ms freeze
  assert.equal(g.sample(me).stopped, false, 'hitstop must release cleanly past 55ms')
  assert.ok(Math.abs(g.sample(me).act.elapsed - (t0 + 0.005)) < 1e-6, 'remaining 5ms advances cleanly')

  // Delayed kill when key===null must still decay stop cleanly (no leaked freeze!)
  g.reset()
  g.event({ type: 'kill', id: 0, target: 1, weapon: 6 }, me, [me], false)
  assert.equal(g.sample(me).stopped, true)
  g.tick(me, 0.060)
  assert.equal(g.sample(me).stopped, false, 'delayed kill hitstop must decay even when key is null')

  // Reduced motion & remote kills must NOT trigger local hitstop
  g.reset()
  g.event({ type: 'kill', id: 0, target: 1, weapon: 2 }, me, [me], true)
  assert.equal(g.sample(me).stopped, false, 'reduced motion skips hitstop')
  g.event({ type: 'kill', id: 1, target: 2, weapon: 2 }, me, [me], false)
  assert.equal(g.sample(me).stopped, false, 'other pilot kill must not freeze local rig')
})

test('Bug #4 & #10: Kill audio layers prewarmed sub-bass detonation + 0.88 chime/chord, and incoming damage routes loud & uncompressed to dry bus', () => {
  // 1. synth('down') has immediate t=0 crystalline high-frequency chime (0..30ms) + rich sustain
  const down = synth('down')
  const end30 = Math.round(sampleRate * 0.030)
  const pole = 1 - Math.exp(-2 * Math.PI * 900 / sampleRate)
  let lp = 0, hiEnergy = 0
  for (let i = 0; i < end30; i++) {
    lp += pole * (down[i] - lp)
    hiEnergy += (down[i] - lp) ** 2
  }
  assert.ok(hiEnergy / end30 > 0.02, `down must have immediate t=0 crystalline chime energy, got ${(hiEnergy / end30).toFixed(4)}`)

  // 2. End-to-end cues(mixer(mockCtx)): local kill layers prewarmed 'kill' detonation even at 500u sniper range
  {
    const { context, sources, reachesNodeKind } = makeMockAudioContext()
    const mix = mixer(context)
    const conduct = cues(mix)
    const me = { id: 0, team: 0, x: 0, y: 10, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420, weapon: 5, ammo: 12, sp: 50, target: -1 }
    const sniperVictim = { ...me, id: 1, team: 1, x: 500, z: 0 }
    const state = { players: [me, sniperVictim], time: 0, winner: null }
    conduct(state, [], me, 1 / 60, 0)
    sources.length = 0

    const killLen = synth('kill').length
    const downLen = synth('down').length
    context.currentTime = 1.0
    state.time = 1.0
    conduct(state, [{ type: 'kill', id: 0, target: 1, weapon: 5, x: 500, y: 11.6, z: 0 }], me, 1 / 60, 1.0)

    const downSrc = sources.find(s => s.buffer?.length === downLen)
    const killSrc = sources.find(s => s.buffer?.length === killLen)
    assert.ok(downSrc, 'local kill must trigger boosted down chime + harmonic chord')
    assert.ok(killSrc, 'local kill must layer prewarmed multi-stage kill sub-bass reactor detonation even at 500u')
    assert.equal(reachesNodeKind(killSrc.src, 'compressor'), false, 'kill detonation must ride uncompressed dry bus')
    assert.equal(reachesNodeKind(killSrc.src, 'shaper'), true, 'kill detonation must reach final softStop limiter')
  }

  // 3. Incoming hurt() gain scaling (0.52..0.95 up to 220), heavy crunch on big/crit/backCrit,
  //    uncompressed dry-bus routing, shieldBreak glass/energy shatter, and reload-complete chime
  {
    const calls = []
    const dets = []
    const me = { id: 0, team: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420, weapon: 2, ammo: 10, maxAmmo: 12, sp: 50, target: -1 }
    const foe = { ...me, id: 1, team: 1, x: 18 }
    const state = { players: [me, foe], time: 0, winner: null }
    const conduct = cues({
      play(name, gain, pan, pitch, lane, delay) {
        calls.push({ name, gain, pan, pitch, lane, delay })
        return true
      },
      killDetonation(gain, pan, pitch, delay) {
        dets.push({ gain, pan, pitch, delay })
        return true
      },
      stopCharge() {},
      ambience() {}
    })
    conduct(state, [], me, 1 / 60, 0)
    calls.length = 0

    // Kill confirms at boosted gain 0.88 + layered kill detonation
    state.time = 0.5
    conduct(state, [{ type: 'kill', id: 0, target: 1, weapon: 2 }], me, 1 / 60, 0.5)
    const downCall = calls.find(c => c.name === 'down')
    assert.equal(downCall?.gain, 0.88)
    assert.equal(dets.length, 1)
    assert.ok(dets[0].gain >= 0.44, `kill detonation gain should stay strong, got ${dets[0].gain}`)

    // Incoming light hit (amount 20) > 0.52 and strictly louder than own rifle fire (0.33)
    calls.length = 0
    state.time = 1.0
    conduct(state, [{ type: 'hit', id: 1, target: 0, weapon: 2, amount: 20, blocked: 0 }], me, 1 / 60, 1.0)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].name, 'hit')
    assert.ok(calls[0].gain >= 0.54 && calls[0].gain <= 0.62, `light incoming hit gain=${calls[0].gain}`)

    // Incoming heavy/crit hit (amount 220, backCrit) scales to ~0.95 + layers heavy armor crunch
    calls.length = 0
    state.time = 1.5
    conduct(state, [{ type: 'hit', id: 1, target: 0, weapon: 5, amount: 220, blocked: 0, backCrit: true }], me, 1 / 60, 1.5)
    const heavyHit = calls.find(c => c.name === 'hit')
    const crunch = calls.find(c => c.name === 'coreHit')
    assert.ok(heavyHit && heavyHit.gain >= 0.90 && heavyHit.gain <= 0.95, `heavy incoming hit gain=${heavyHit?.gain}`)
    assert.ok(crunch && crunch.gain >= 0.75, 'heavy/backCrit incoming hit must layer sub-bass armor crunch')

    // Blocked metallic clang
    calls.length = 0
    state.time = 2.0
    conduct(state, [{ type: 'hit', id: 1, target: 0, weapon: 2, amount: 40, blocked: 1 }], me, 1 / 60, 2.0)
    assert.equal(calls[0].name, 'deflect')
    assert.ok(calls[0].gain >= 0.60, `blocked metallic clang should be crisp & audible, got ${calls[0].gain}`)

    // ShieldBreak dramatic glass/energy shatter
    calls.length = 0
    state.time = 2.5
    conduct(state, [{ type: 'shieldBreak', id: 0, target: 1, weapon: 5 }], me, 1 / 60, 2.5)
    assert.ok(calls.some(c => c.name === 'rupture' && c.gain >= 0.75))
    assert.ok(calls.some(c => c.name === 'deflect' && c.pitch > 1.35), 'shieldBreak must include high-pitch glass/energy crack')
    assert.ok(calls.some(c => c.name === 'chip' && c.pitch > 1.45), 'shieldBreak must include crystalline shard scatter')
    assert.ok(calls.some(c => c.name === 'sniperCrit'), 'local shieldBreak must include bright glass shatter sparkle')

    // Subtle crisp reload-complete chime: silent on 10 -> 11, chimes on 11 -> 12
    calls.length = 0
    me.ammo = 11
    state.time = 3.0
    conduct(state, [], me, 1 / 60, 3.0)
    assert.equal(calls.some(c => c.name === 'scopeTick'), false, 'intermediate ammo pip must not spam reload chime')
    me.ammo = 12
    state.time = 3.5
    conduct(state, [], me, 1 / 60, 3.5)
    const reloadChime = calls.find(c => c.name === 'scopeTick')
    assert.ok(reloadChime && reloadChime.gain > 0.12 && reloadChime.gain < 0.30, 'reaching full ammo must emit subtle crisp reload-complete chime')
  }

  // 4. Verify mixer routes incoming 'hit' directly to uncompressed dry bus (bypasses compressor)
  {
    const { context, sources, reachesNodeKind } = makeMockAudioContext()
    const mix = mixer(context)
    context.currentTime = 1.0
    assert.equal(mix.play('shot', 0.33, 0.24, 1, 'pilot', 0), true)
    const shotSrc = sources.at(-1).src
    assert.equal(reachesNodeKind(shotSrc, 'compressor'), true, 'own gunfire routes through compressor')
    assert.equal(mix.play('hit', 0.85, -0.6, 0.95, 'pilot', 0), true)
    const hurtSrc = sources.at(-1).src
    assert.equal(reachesNodeKind(hurtSrc, 'compressor'), false, 'incoming unblocked hit must bypass compressor on dry bus')
    assert.equal(reachesNodeKind(hurtSrc, 'shaper'), true, 'incoming unblocked hit must still feed final softStop limiter')
  }
})

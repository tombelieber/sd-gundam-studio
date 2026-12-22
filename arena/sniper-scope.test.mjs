import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  SNIPER_FOVS,
  SNIPER_SCOPED_RANGE,
  SNIPER_STEALTH_TAG_RANGE,
  SNIPER_ZOOMS,
  createSniperOptics,
  drawSniperScope,
  inSniperCone,
  isSniperActive,
  isStealthSniping,
  sniperDamage,
  sniperPhase,
  sniperSensitivityScale,
  sniperStateOf
} from './sniper-scope.mjs'
import { createMatch, step } from './sim.mjs'
import { createInterestManager } from './world-interest.mjs'
import { decodeOpenWorldFrame } from './network-binary-ow.mjs'
import { Scene, PerspectiveCamera, Vector3 } from 'three'
import { effects } from './effects.mjs'
import { cues as audioCues } from './audio-cues.mjs'
import { visibleContact } from './radar.mjs'
import { shotResponse } from './shot-response.mjs'
import { synth } from './audio-patches.mjs'

test('scope activation is exclusive to Weapon 5 + RMB and yields to dash/guard/stow', () => {
  const pilot = { hp: 420, weapon: 5, stow: false, guard: 0, dashing: false }
  assert.equal(isSniperActive(pilot, { lock: true }), true)
  assert.equal(isSniperActive(pilot, { lock: false }), false)
  assert.equal(isSniperActive({ ...pilot, weapon: 2 }, { lock: true }), false)
  assert.equal(isSniperActive({ ...pilot, dashing: true }, { lock: true }), false)
  assert.equal(isSniperActive({ ...pilot, guard: 1 }, { lock: true }), false)
  assert.equal(isSniperActive({ ...pilot, stow: true }, { lock: true }), false)
})

test('4-stage whole-map zoom, FOV scaling, and 3-phase OW charge audio cues', () => {
  const optics = createSniperOptics()
  const pilot = { id: 0, hp: 420, weapon: 5, stow: false, guard: 0, dashing: false, x: 0, y: 20, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }

  // Enter scope
  let s = optics.update(pilot, { lock: true }, [], 0.1, 1.0, null, false)
  assert.equal(s.active, true)
  assert.equal(s.cues.scopeIn, true)
  assert.equal(s.zoom, SNIPER_ZOOMS[0])
  assert.equal(s.fov, SNIPER_FOVS[0])
  assert.equal(s.phase, 0)

  // Step zoom up to 16x and check sensitivity scales down smoothly
  assert.equal(optics.stepZoom(1), true)
  assert.equal(optics.stepZoom(1), true)
  assert.equal(optics.stepZoom(1), true)
  assert.equal(optics.stepZoom(1), false) // clamped at 16x
  assert.equal(optics.zoom, 16)
  const scale16 = sniperSensitivityScale(SNIPER_FOVS[3])
  const scale2 = sniperSensitivityScale(SNIPER_FOVS[0])
  assert.ok(scale16 < scale2 && scale16 > 0.04 && scale2 < 0.6)

  // Charge through 50%, 75%, and 100% milestones
  let saw50 = false, saw75 = false, saw100 = false
  for (let i = 0; i < 20; i++) {
    s = optics.update(pilot, { lock: true }, [], 0.06, 1.1 + i * 0.06, null, false)
    if (s.cues.tick50) saw50 = true
    if (s.cues.tick75) saw75 = true
    if (s.cues.ready100) saw100 = true
  }
  assert.equal(saw50, true)
  assert.equal(saw75, true)
  assert.equal(saw100, true)
  assert.equal(s.phase, 2)
  assert.equal(s.stealth, true)

  // Firing resets charge and exposes sniper
  s = optics.update(pilot, { lock: true }, [{ type: 'shot', id: 0, weapon: 5, scoped: true }], 0.05, 2.5, null, false)
  assert.equal(s.charge, 0)
  assert.equal(s.stealth, false)
  assert.ok(s.revealLeft > 3.5)

  // Release RMB exits scope
  s = optics.update(pilot, { lock: false }, [], 0.05, 2.6, null, false)
  assert.equal(s.active, false)
  assert.equal(s.cues.scopeOut, true)
})

test('sniper damage curve leaves full-HP targets on a sliver (340 crit, 210 body)', () => {
  assert.equal(sniperPhase(0.2), 0)
  assert.equal(sniperPhase(0.6), 1)
  assert.equal(sniperPhase(1.0), 2)
  assert.equal(sniperDamage(0, false), 95)
  assert.equal(sniperDamage(1, false), 210)
  assert.equal(sniperDamage(1, true), 340)
})

test('authoritative sim: Weapon 5 scoped hits at 500u for 340 crit (leaving 80 HP sliver) with hand:3 wire flag while Weapon 2 keeps RMB lock', () => {
  const state = createMatch('deck')
  const shooter = state.players[0]
  const enemy = state.players[5]
  // Put both high above buildings with unobstructed sightline
  for (const p of state.players) {
    if (p !== shooter && p !== enemy) { p.hp = 0; p.respawn = 99 }
  }
  Object.assign(shooter, { x: 0, y: 120, z: 250, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 420, maxHp: 420, ammo: 12, invuln: 0, weapon: 5 })
  Object.assign(enemy, { x: 0, y: 120, z: -250, vx: 0, vy: 0, vz: 0, hp: 420, maxHp: 420, invuln: 0, guard: 0, shield: 0, bot: false })

  // 1. Charge in scope for 1.1s (500u apart - far beyond 120u hip-fire range!)
  // Aim directly at enemy head/upper-core (dy = +0.65 over 500u)
  const critPitch = Math.atan2(0.65, 500)
  for (let i = 0; i < 66; i++) {
    step(state, [{ weapon: 5, lock: true, fire: false, yaw: 0, pitch: critPitch }], 1 / 60)
    shooter.x = 0; shooter.y = 120; shooter.z = 250; shooter.vx = shooter.vy = shooter.vz = 0
    enemy.x = 0; enemy.y = 120; enemy.z = -250; enemy.vx = enemy.vy = enemy.vz = 0
  }
  assert.equal(sniperStateOf(shooter)?.scoping, true)
  assert.equal(shooter.target, -1) // no auto-lock when scoping
  assert.ok((sniperStateOf(shooter)?.charge ?? 0) >= 0.99)

  // 2. Pull trigger -> instant hitscan 500u crit deals 340 dmg (leaves 80 HP sliver!)
  state.events.length = 0
  step(state, [{ weapon: 5, lock: true, fire: true, yaw: 0, pitch: critPitch }], 1 / 60)
  const shot = state.events.find(e => e.type === 'shot' && e.id === 0)
  const hit = state.events.find(e => e.type === 'hit' && e.id === 0)
  assert.ok(shot?.scoped, 'scoped shot event emitted')
  assert.equal(shot?.hand, 3, 'hand:3 wire flag set for SGF4 remote beam visibility')
  assert.equal(shot?.crit, true)
  assert.equal(hit?.amount, 340)
  assert.equal(enemy.hp, 80, 'full-charge crit leaves 420 HP target on 80 HP sliver (留一線血)')
  assert.equal(sniperStateOf(shooter)?.charge, 0, 'charge resets on fire')
  assert.ok((sniperStateOf(shooter)?.revealUntil ?? 0) > state.time, 'firing reveals stealth sniper')

  // 3. Weapon 2 with RMB still locks onto close target normally (zero conflict)
  Object.assign(enemy, { x: 0, y: 120, z: 210, hp: 420, respawn: 0, invuln: 0 })
  step(state, [{ weapon: 2, lock: true, fire: false, yaw: 0, pitch: 0 }], 1 / 60)
  assert.equal(sniperStateOf(shooter)?.scoping, false)
  assert.equal(shooter.target, enemy.id, 'Weapon 2 RMB preserves auto-lock')
})

test('world-interest syncs whole-map targets inside sniper optic cone and broadcasts scoped sniper shots globally', () => {
  const state = createMatch('pvp')
  const shooter = state.players[0]
  const victim = state.players[1]
  const bystander = state.players[2]
  for (const p of state.players) {
    if (p.id > 2) p.vacant = true
    else p.vacant = false
  }
  // Place victim 700u away (beyond default FAR_RADIUS=520u) right in shooter's forward cone
  Object.assign(shooter, { x: 0, y: 90, z: 350, yaw: 0, pitch: 0, hp: 420, weapon: 5, scoping: true, name: 'Sniper' })
  Object.assign(victim, { x: 0, y: 90, z: -350, yaw: Math.PI, pitch: 0, hp: 420, weapon: 2, scoping: false, name: 'Target' })
  Object.assign(bystander, { x: 300, y: 90, z: 0, yaw: 0, pitch: 0, hp: 420, weapon: 2, scoping: false, name: 'Harbour' })
  assert.equal(inSniperCone(shooter, victim), true)

  const mgr = createInterestManager(state.players.length)
  const sniperView = mgr.createView()
  const bystanderView = mgr.createView()

  state.events.push({ type: 'shot', id: 0, target: 1, x: 0, y: 91.6, z: -350, weapon: 5, hand: 3, scoped: true })
  mgr.prepare(state)

  // Sniper sees 700u target as active (not distant)
  const sniperFrame = decodeOpenWorldFrame(mgr.buildFrame(sniperView, 0, state))
  assert.ok(sniperFrame.players.some(p => p.id === 1 && !p.distant), 'scoping observer syncs 700u target in cone')

  // Bystander 460u away from impact STILL receives global scoped sniper beam event WITH hand:3 wire marker
  const bystanderFrame = decodeOpenWorldFrame(mgr.buildFrame(bystanderView, 2, state))
  assert.ok(bystanderFrame.events.some(e => e.type === 'shot' && e.weapon === 5 && e.hand === 3), 'harbour bystander receives scoped exposure beam with hand:3 marker')
})

test('stealth concealment hides stationary scoping sniper beyond 42u until they fire', () => {
  const state = createMatch('deck')
  const observer = state.players[0]
  const sniper = state.players[5]
  Object.assign(observer, { x: 0, y: 120, z: 0, hp: 420, team: 0 })
  Object.assign(sniper, { x: 0, y: 120, z: -80, vx: 0, vy: 0, vz: 0, hp: 420, team: 1 })
  Object.assign(sniperStateOf(sniper, true), { scoping: true, revealUntil: 0 })

  assert.equal(isStealthSniping(sniper, state.time), true)
  assert.equal(visibleContact(state, observer, sniper), false, 'concealed beyond 42u while stationary scoping')

  // Once within 42u -> spotted
  sniper.z = -(SNIPER_STEALTH_TAG_RANGE - 4)
  assert.equal(visibleContact(state, observer, sniper), true)

  // Back at 80u after firing -> exposed for 4s
  sniper.z = -80
  sniperStateOf(sniper, true).revealUntil = state.time + 4
  assert.equal(isStealthSniping(sniper, state.time), false)
  assert.equal(visibleContact(state, observer, sniper), true, 'exposed on radar/tags after firing')
})

test('quick-scope release within 120ms preserves instant 0ms hitscan and charge (no 200ms windup)', () => {
  const state = createMatch('deck')
  const shooter = state.players[0]
  const enemy = state.players[5]
  for (const p of state.players) {
    if (p !== shooter && p !== enemy) { p.hp = 0; p.respawn = 99 }
  }
  Object.assign(shooter, { x: 0, y: 120, z: 200, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 420, invuln: 0, ammo: 12, weapon: 5 })
  Object.assign(enemy, { x: 0, y: 120, z: -200, vx: 0, vy: 0, vz: 0, yaw: Math.PI, pitch: 0, hp: 420, invuln: 0 })

  for (let i = 0; i < 66; i++) {
    step(state, [{ weapon: 5, lock: true, fire: false, yaw: 0, pitch: 0 }], 1 / 60)
    shooter.x = 0; shooter.y = 120; shooter.z = 200; shooter.vx = shooter.vy = shooter.vz = 0
    enemy.x = 0; enemy.y = 120; enemy.z = -200; enemy.vx = enemy.vy = enemy.vz = 0
  }
  // Release RMB 1 frame before/on LMB click (quick-scope)
  state.events.length = 0
  step(state, [{ weapon: 5, lock: false, fire: true, yaw: 0, pitch: 0 }], 1 / 60)
  assert.equal(state.events.some(e => e.type === 'prime'), false, 'quick-scope must never fall back to 200ms prime windup')
  assert.ok(state.events.some(e => e.type === 'shot' && e.scoped && e.hand === 3), 'instant scoped shot emitted')
  assert.ok(enemy.hp < 420, 'instant hit registered on same tick at 400u')
})

test('online shotResponse fires 0ms scoped preview with hand:3 and scoped:true without prime windup', () => {
  const sr = shotResponse(0)
  const frame = { time: 1, players: [{ id: 0, hp: 420, deaths: 0, role: 0, ammo: 12, weapon: 5, boost: 100, guard: 0, stow: false, dashing: false }], events: [] }
  sr.receive(frame, 0, 1000)
  sr.sent(1, { weapon: 5, lock: true, fire: true }, 1010)
  const view = sr.sample(frame, [], 1016)
  assert.ok(view?.events.some(e => e.type === 'shot' && e.preview && e.weapon === 5 && e.hand === 3 && e.scoped), '0ms scoped preview emitted immediately')
  assert.equal(view?.events.some(e => e.type === 'prime'), false, 'no prime event on scoped shot')
})

test('online scoped preview + server shot always reconcile to strictly 1 beam (never 2-3)', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera(13, 16 / 9, 0.1, 2000)
  camera.position.set(0, 121.6, 200)
  camera.lookAt(0, 121.6, -200)
  camera.updateMatrixWorld()

  const painted = []
  const mockOptics = {
    begin() {},
    paint(e, t) {
      if (e.self && e.scoped && t <= 0.74) {
        painted.push({ seed: e.seed, t, toZ: e.to.z })
        return true
      }
      return e.self && e.scoped
    },
    finish() {},
    clear() {},
    dispose() {}
  }

  const fx = effects(scene, () => new Vector3(1, 121.4, 198.5), mockOptics)
  const me = { id: 0, hp: 420, team: 0, x: 0, y: 120, z: 200, yaw: 0, pitch: 0, weapon: 5 }
  const foe = { id: 1, hp: 420, team: 1, x: 0, y: 120, z: -200, yaw: Math.PI, pitch: 0, weapon: 2 }
  const state = { time: 1, players: [me, foe], damageChunks: [], airspace: null }

  // Frame 1: 0ms local scoped preview
  painted.length = 0
  fx.update(state, [{ type: 'shot', id: 0, target: -1, weapon: 5, hand: 3, scoped: true, preview: true, seq: 1 }], me, 1 / 60, 1.0, camera, true)
  assert.equal(painted.length, 1, 'exactly 1 beam on preview frame')

  // Frame 2 (60ms later): server shot arrives WITHOUT confirmation flag (worst-case online race)
  painted.length = 0
  fx.update(state, [{ type: 'shot', id: 0, target: 1, x: 0, y: 121.6, z: -200, weapon: 5, hand: 3, scoped: true }], me, 0.06, 1.06, camera, true)
  assert.equal(painted.length, 1, 'server shot must reconcile into existing preview -> strictly 1 beam, never 2')

  fx.dispose()
})

test('scoped sniper shot layers hotter stereo-housed linked rifle voice + 0ms overcharged bore punch', () => {
  const emitted = []
  const update = audioCues({
    play(name, gain, _pan, pitch, _lane, delay) {
      emitted.push({ name, gain, pitch, delay })
      return true
    },
    stopCharge() {},
    ambience() {}
  })
  const me = { id: 0, hp: 420, maxHp: 420, team: 0, x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, weapon: 5, target: -1 }
  const state = { time: 0, winner: null, players: [me], damageChunks: [] }
  update(state, [], me, 1 / 60, 0)

  // Baseline hip-fire Weapon 5
  emitted.length = 0
  state.time = 1
  update(state, [{ type: 'shot', id: 0, target: -1, weapon: 5 }], me, 1 / 60, 1)
  const hipLinked = emitted.find(e => e.name === 'linked')
  assert.ok(hipLinked, 'hip-fire emits linked voice')

  // Scoped Weapon 5
  emitted.length = 0
  state.time = 2
  update(state, [{ type: 'shot', id: 0, target: -1, weapon: 5, hand: 3, scoped: true }], me, 1 / 60, 2)
  const scopedLinked = emitted.find(e => e.name === 'linked')
  const punch = emitted.find(e => e.name === 'sniperShot')
  assert.ok(scopedLinked, 'scoped shot keeps authentic linked beam rifle voice (housing + reflections)')
  assert.ok(scopedLinked.gain > hipLinked.gain, 'scoped linked voice is strictly stronger than hip-fire')
  assert.ok(punch && punch.delay === 0, '0ms overcharged bore punch layered alongside linked')
})

test('OW sniper audio patches synthesize clean finite non-silent buffers', () => {
  for (const name of ['scopeIn', 'scopeOut', 'scopeZoom', 'scopeTick', 'scopeReady', 'sniperCrit', 'sniperShot']) {
    const buf = synth(name)
    assert.ok(buf.length > 500, `${name} length`)
    let peak = 0
    for (let i = 0; i < buf.length; i++) {
      assert.ok(Number.isFinite(buf[i]), `${name} finite sample`)
      peak = Math.max(peak, Math.abs(buf[i]))
    }
    assert.ok(peak > 0.05, `${name} audible peak`)
  }
})

test('sniper optics aligns recoilCooldown to 0.60s and pulses blocked/kill feedback', () => {
  const optics = createSniperOptics()
  const me = { id: 1, weapon: 5, hp: 420, x: 0, y: 40, z: 0, yaw: 0, pitch: 0 }
  const input = { lock: true, fire: false, weapon: 5 }
  let snap = optics.update(me, input, [{ id: 1, type: 'shot', weapon: 5, scoped: true, hand: 3 }], 0.05, 1.0, null, false)
  // Step 0.50s (5 x 0.1s) — still inside 0.60s cooldown so charge must stay 0
  for (let i = 0; i < 5; i++) snap = optics.update(me, input, [], 0.1, 1.1 + i * 0.1, null, false)
  assert.equal(snap.charge, 0, 'charge stays paused during 0.60s server-aligned recoilCooldown')
  // Step past 0.60s cooldown (2 x 0.1s = 0.70s total) -> charge begins advancing
  for (let i = 0; i < 2; i++) snap = optics.update(me, input, [], 0.1, 1.6 + i * 0.1, null, false)
  assert.ok(snap.charge > 0, 'charge resumes immediately past 0.60s')

  snap = optics.update(me, input, [
    { id: 1, type: 'hit', weapon: 5, blocked: true },
    { id: 1, type: 'kill', weapon: 5 }
  ], 0.016, 1.8, null, false)
  assert.ok(snap.blockedPulse > 0.8, 'blocked hit pulses inside scope')
  assert.ok(snap.killPulse > 0.8, 'kill confirmation pulses inside scope')
})

test('sniper optics setZoom jumps directly across 2x/4x/8x/16x, clamps bounds, and triggers zoomChanged cue', () => {
  const optics = createSniperOptics()
  const me = { id: 1, weapon: 5, hp: 420, x: 0, y: 40, z: 0, yaw: 0, pitch: 0 }
  const input = { lock: true, fire: false, weapon: 5 }
  assert.equal(optics.setZoom(2), true)
  assert.equal(optics.zoomIndex, 2)
  assert.equal(optics.zoom, 8)
  let snap = optics.update(me, input, [], 0.016, 0.1, null, false)
  assert.equal(snap.cues.zoomChanged, true)
  assert.equal(optics.setZoom(2), false)
  assert.equal(optics.setZoom(99), true)
  assert.equal(optics.zoomIndex, 3)
  assert.equal(optics.zoom, 16)
  assert.equal(optics.setZoom(-5), true)
  assert.equal(optics.zoomIndex, 0)
  assert.equal(optics.zoom, 2)
})

test('drawSniperScope at 844x390 touch landscape draws compact HP/range/status pill cleanly above weapons bar', () => {
  const texts = []
  const noop = () => {}
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
    save: noop,
    restore: noop,
    beginPath: noop,
    arc: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    roundRect: noop,
    translate: noop,
    scale: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    measureText: (s) => ({ width: String(s).length * 7 }),
    fillText(str, x, y) { texts.push({ str: String(str), x, y }) }
  }
  const scope = {
    open: 1, active: true, zoomIndex: 3, zoomDisplay: 3, zoom: 16,
    charge: 1, phase: 2, readyPulse: 0, shotFlash: 0, hitFlash: 0,
    blockedPulse: 0, critPulse: 0, killPulse: 0, stealth: true, revealLeft: 0,
    rangeInfo: { distance: 382.8, target: {}, crit: true }
  }
  const me = { hp: 450, maxHp: 450, ammo: 12, autoHealing: false }
  const layout = { keys: { top: 301 } }
  drawSniperScope(ctx, 844, 390, scope, me, 0, 'zh-HK', true, true, layout)

  const hpEntry = texts.find(t => t.str === '450 HP')
  const distEntry = texts.find(t => t.str.includes('1,914 m'))
  const statusEntry = texts.find(t => t.str === '潛行伏擊')
  const maxEntry = texts.find(t => t.str.includes('100%') && t.str.includes('滿蓄'))
  assert.ok(hpEntry, 'touch scope pill displays live HP')
  assert.ok(distEntry, 'touch scope pill displays rangefinder distance')
  assert.ok(statusEntry, 'touch scope pill displays stealth status')
  assert.ok(maxEntry, 'shortLandscape combines 100% + MAX onto a single line')
  assert.equal(hpEntry.y, distEntry.y)
  assert.equal(distEntry.y, statusEntry.y)
  assert.ok(distEntry.y > maxEntry.y + 14, `lower pill y=${distEntry.y} must stay below charge readout y=${maxEntry.y}`)
  assert.ok(distEntry.y + 14 < layout.keys.top, `lower pill bottom ${distEntry.y + 14} must stay above keys.top=${layout.keys.top}`)

  // Ensure main.mjs hides #hudInvite while sniper scope is open.
  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')
  assert.match(mainSrc, /const syncInviteHud=\(\)=>inviteHud\.sync\(\{visible:[\s\S]*?!\(game\?\.scope\?\.open>0\.35\)/)
  assert.match(mainSrc, /const scopedHud=Boolean\(game\.scope\?\.open>0\.35\)\s*if\(scopedHud!==lastScopedInvite\)/)
})

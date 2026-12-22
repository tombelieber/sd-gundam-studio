import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arsenal } from './arsenal.mjs'
import { createMatch, join, step } from './sim.mjs'
import { SOFT_AIM_MAX_YAW_RATE, computeSoftAutoAimStep } from './sim-aim.mjs'
import {
  HEAVY_SLASH_COOLDOWN,
  HEAVY_SLASH_DAMAGE,
  OVERDRIVE_DURATION,
  OVERDRIVE_RATE_MULT,
  TWIN_SALVO_COST,
  TWIN_SALVO_DAMAGE,
  TWIN_SALVO_RECOVERY,
  ULT_RANGE,
  ULT_WAVE_DAMAGE,
  ULT_WINDUP_DURATION,
  cooldowns
} from './sim-combat.mjs'
import { getDragoonPods, getProjectiles } from './sim-projectiles.mjs'
import {
  BINARY_CMD_BYTES,
  BINARY_CMD_EX_BYTES,
  buttons,
  controls,
  decodeBinaryCommand,
  decodeBinaryFrame,
  decodeFrame,
  decodeOpenWorldFrame,
  encodeBinaryCommand,
  encodeBinaryCommandEx,
  encodeBinaryFrame,
  encodeFrame,
  encodeOpenWorldFrame,
  parseCommand
} from './network-wire.mjs'
import { encodePilotName, encodePilotSlice } from './network-binary-ow.mjs'

function openAirPvp(roleA = 0, roleB = 0) {
  const s = createMatch('pvp', 0.25)
  const p = join(s, 0, roleA, 'Alpha')
  const q = join(s, 1, roleB, 'Bravo')
  Object.assign(p, { x: 180, y: 80, z: 40, yaw: 0, pitch: 0, invuln: 0, ammo: 12, boost: 100 })
  Object.assign(q, { x: 180, y: 80, z: 10, yaw: Math.PI, pitch: 0, invuln: 0, ammo: 12, boost: 100, passiveShield: false })
  const inputs = s.players.map(() => ({}))
  return {
    s, p, q, inputs,
    events: type => s.events.filter(e => e.type === type),
    tick: (n = 1, dt = 1 / 60) => step(s, inputs, n * dt)
  }
}

test('v1.20 command bits 11..16 roundtrip across JSON, 16B & 20B binary codecs and reject >131071', () => {
  const cmd = {
    seq: 77, mx: 0.25, mz: -0.5, yaw: 0.8, pitch: -0.2, weapon: 5,
    fire: true, lock: true, jump: false, boost: true, dive: false, ping: false,
    guard: 1, stow: false, passiveShield: false, dragoonMode: 1, twinSalvoMode: true,
    castUlt: true, castSkill: true, mobilityMode: 1, aimAssist: true
  }
  const b = buttons(cmd)
  assert.equal(b & 1024, 1024)
  assert.equal(b & 2048, 2048)
  assert.equal(b & 4096, 4096)
  assert.equal(b & 8192, 8192)
  assert.equal(b & 16384, 16384)
  assert.equal(b & 65536, 65536)

  const parsed = parseCommand([77, 0.25, -0.5, 0.8, -0.2, b, 5])
  assert.equal(parsed.castUlt, true)
  assert.equal(parsed.castSkill, true)
  assert.equal(parsed.mobilityMode, 1)
  assert.equal(parsed.aimAssist, true)
  assert.equal(parsed.dragoonMode, 1)
  assert.equal(parsed.twinSalvoMode, true)
  assert.equal(parseCommand([1, 0, 0, 0, 0, 131072, 5]), null)

  const raw16 = encodeBinaryCommand(cmd)
  assert.equal(raw16.byteLength, BINARY_CMD_BYTES)
  const d16 = decodeBinaryCommand(raw16)
  assert.equal(d16.castUlt, true)
  assert.equal(d16.castSkill, true)
  assert.equal(d16.mobilityMode, 1)
  assert.equal(d16.aimAssist, true)

  const raw20 = encodeBinaryCommandEx(cmd, 2.5, 42)
  assert.equal(raw20.byteLength, BINARY_CMD_EX_BYTES)
  const d20 = decodeBinaryCommand(raw20)
  assert.equal(d20.castUlt, true)
  assert.equal(d20.castSkill, true)
  assert.equal(d20.mobilityMode, 1)
  assert.equal(d20.aimAssist, true)

  // controls() chord must never swallow castUlt or castSkill edges.
  const queue = controls({ yaw: 0, pitch: 0 })
  assert.equal(queue.receive(parseCommand([1, 0, 0, 0, 0, 0, 5]), 10), true)
  assert.equal(queue.receive(parseCommand([2, 0, 0, 0, 0, 2048, 5]), 12), true)
  assert.equal(queue.receive(parseCommand([3, 0, 0, 0, 0, 0, 5]), 14), true)
  assert.equal(queue.sample(15).castUlt, true)
  assert.equal(queue.sample(16).castUlt, false)
})

test('v1.20 default spawn is w5 / mobilityMode 0; Bank 1 grants +18% move speed & +20% boost regen', () => {
  const { p, inputs, tick } = openAirPvp()
  assert.equal(p.weapon, 5)
  assert.equal(p.mobilityMode, 0)

  // Compare steady cruise speed in Bank 0 vs Bank 1.
  const a = openAirPvp()
  const b = openAirPvp()
  a.inputs[0] = { mz: 1, mobilityMode: 0 }
  b.inputs[0] = { mz: 1, mobilityMode: 1 }
  a.tick(30)
  b.tick(30)
  assert.equal(b.p.mobilityMode, 1)
  assert.ok(Math.abs(b.p.vz / a.p.vz - 1.18) < 0.03, `expected +18% cruise speed, got ${b.p.vz / a.p.vz}`)

  // Compare vertical climb speed.
  a.inputs[0] = { jump: true, mobilityMode: 0 }
  b.inputs[0] = { jump: true, mobilityMode: 1 }
  a.tick(45)
  b.tick(45)
  assert.ok(Math.abs(b.p.vy / a.p.vy - 1.18) < 0.04, `expected +18% vertical speed, got ${b.p.vy / a.p.vy}`)

  // Compare boost regen rate (+20% in Bank 1).
  a.p.boost = 20; b.p.boost = 20
  a.inputs[0] = { mobilityMode: 0 }
  b.inputs[0] = { mobilityMode: 1 }
  a.tick(60)
  b.tick(60)
  const gainA = a.p.boost - 20
  const gainB = b.p.boost - 20
  assert.ok(gainB > gainA * 1.15, `expected +20% boost regen (A=${gainA}, B=${gainB})`)

  // Verify SGC2 section 16 & JSON roundtrip for mobilityMode / overdrive / ultWindup / ultWavesLeft.
  Object.assign(p, { mobilityMode: 1, overdrive: 3.45, ultWindup: 0.32, ultWavesLeft: 2 })
  const s = {
    time: 1, remaining: 179, score: [0, 0], owner: -1, capture: 0,
    contested: false, overtime: false, winner: null, shared: true, flight: true, pvp: true,
    damageChunks: [], players: [p], events: []
  }
  const j = decodeFrame(JSON.parse(encodeFrame(s)))
  assert.equal(j.players[0].mobilityMode, 1)
  assert.equal(j.players[0].overdrive, 3.45)
  assert.equal(j.players[0].ultWindup, 0.32)
  assert.equal(j.players[0].ultWavesLeft, 2)

  const b3 = decodeBinaryFrame(encodeBinaryFrame(s))
  assert.equal(b3.players[0].mobilityMode, 1)
  assert.ok(Math.abs(b3.players[0].overdrive - 3.45) < 0.02)
  assert.ok(Math.abs(b3.players[0].ultWindup - 0.32) < 0.02)
  assert.equal(b3.players[0].ultWavesLeft, 2)

  const slices = [encodePilotSlice(p, encodePilotName(p.name), true)]
  const b4 = decodeOpenWorldFrame(encodeOpenWorldFrame({
    state: s, seq: 1, baseSeq: 0, activeCount: 1, slices, vacated: [], distant: [], events: [], damagePatch: null
  }), [], null)
  assert.equal(b4.players[0].mobilityMode, 1)
  assert.ok(Math.abs(b4.players[0].overdrive - 3.45) < 0.02)
  assert.equal(b4.players[0].ultWavesLeft, 2)

  void inputs; void tick
})

test('v1.20 3+3 weapon specs: w8 cannon 165 + 1.5x shield break, w5 hip-fire projectile vs scoped 0ms hitscan, w6 RMB Swarm', () => {
  assert.equal(arsenal[8].power, 165)
  assert.equal(arsenal[5].cost, 1)
  assert.equal(arsenal[5].maxAmmo, 6)
  assert.equal(arsenal[5].recovery, 0.48)
  assert.equal(arsenal[5].power, 96)
  assert.equal(arsenal[2].power, 34)
  assert.equal(arsenal[2].recovery, 0.26)
  assert.equal(arsenal[7].power, 65)
  assert.equal(TWIN_SALVO_COST, 2)
  assert.equal(TWIN_SALVO_DAMAGE, 62)
  assert.equal(TWIN_SALVO_RECOVERY, 0.42)
  assert.equal(HEAVY_SLASH_DAMAGE, 95)
  assert.equal(HEAVY_SLASH_COOLDOWN, 1.1)

  // w8 Core Cannon deals 165 dmg + 1.5x shield break.
  const c = openAirPvp(0, 1) // Vanguard shield 260
  c.q.passiveShield = true
  c.inputs[0] = { weapon: 8, fire: true }
  c.tick(35)
  assert.equal(c.q.shieldHp, 260 - 165 * 1.5, 'w8 deals 1.5x shield break')

  // w5 LMB hip-fire spawns high-speed projectile (cost 1 of 6, 96 dmg); RMB scope stays 0ms hitscan.
  const h = openAirPvp()
  h.inputs[0] = { weapon: 5, fire: true, lock: false }
  h.tick(1)
  assert.equal(h.p.ammo, 5)
  assert.equal(getProjectiles(h.s).length, 1, 'w5 hip-fire MUST spawn a projectile in v1.20')
  assert.equal(getProjectiles(h.s)[0].weapon, 5)
  h.tick(12)
  assert.equal(h.q.hp, h.q.maxHp - 96)

  // w6 Swarm 8x launches on LMB when dragoonMode === 1 (toggled via re-tapping 3); RMB alone never auto-fires.
  const sw = openAirPvp()
  sw.inputs[0] = { weapon: 6, lock: true, dragoonMode: 1, fire: false }
  sw.tick(10)
  assert.equal(getDragoonPods(sw.s).length, 0, 'holding RMB alone must NOT auto-fire DRAGOONs')
  sw.inputs[0] = { weapon: 6, lock: false, dragoonMode: 1, fire: true }
  sw.tick(8)
  assert.equal(getDragoonPods(sw.s).length, 8)
  assert.ok(getDragoonPods(sw.s).every(pod => pod.mode === 1))
  assert.ok(sw.events('dragoon').some(e => e.combo === 1))

  // w1 Dash/Boost + LMB Heavy Slash lunges up to 12u, deals 95 dmg, guard pierce + 1.5x shield break, 1.1s CD.
  const hs = openAirPvp(0, 1)
  hs.q.z = hs.p.z - 10
  hs.inputs[1] = { guard: 3 }
  hs.tick(20) // past Just Guard window
  hs.inputs[0] = { weapon: 1, lock: true, fire: false }
  hs.tick(2)
  assert.equal(hs.events('slash').length, 0, 'holding RMB alone must NOT auto-slash')
  hs.inputs[0] = { weapon: 1, boost: true, fire: true }
  hs.tick(1)
  assert.equal(hs.events('slash')[0].combo, 4)
  assert.equal(hs.q.hp, hs.q.maxHp - 95, 'Heavy Slash pierces Active Guard')
  assert.equal(hs.q.shieldHp, 260 - 95 * 1.5)

  // w2 Twin Salvo mode (re-tap 2) + LMB fires 2 parallel projectiles (cost 2, 62 total dmg); RMB alone never auto-fires.
  const ts = openAirPvp()
  ts.inputs[0] = { weapon: 2, lock: true, twinSalvoMode: true, fire: false }
  ts.tick(2)
  assert.equal(getProjectiles(ts.s).length, 0, 'holding RMB alone must NOT auto-fire Twin Salvo')
  ts.inputs[0] = { weapon: 2, twinSalvoMode: true, fire: true }
  ts.tick(1)
  assert.equal(ts.p.ammo, 10)
  assert.equal(getProjectiles(ts.s).length, 2)
  assert.equal(ts.events('shot').length, 2)
  ts.tick(15)
  assert.equal(ts.q.hp, ts.q.maxHp - 62)
})

test('v1.20 NO hard auto-lock: softFace camera snap removed on PC mouse', () => {
  const { p, q, inputs, tick } = openAirPvp()
  q.x = p.x + 5
  q.z = p.z - 25
  const initialYaw = p.yaw
  inputs[0] = { weapon: 2, lock: true, fire: true }
  tick(10)
  assert.equal(p.yaw, initialYaw, 'p.yaw must NOT rotate toward target automatically')
  assert.equal(p.pitch, 0, 'p.pitch must NOT rotate toward target automatically')
})

test('v1.20 instant Q HiMAT Full Burst: keeps weapon, 0.40s super-armor (40% DR + stagger immune), 3 waves x 120 = 360 dmg, 90u/68deg', () => {
  assert.equal(ULT_WINDUP_DURATION, 0.40)
  assert.equal(ULT_WAVE_DAMAGE, 120)
  assert.equal(ULT_RANGE, 90)

  const { s, p, q, inputs, tick, events } = openAirPvp()
  p.sp = 100
  p.weapon = 5
  q.z = p.z - 40 // inside w7 54u range AND 90u ult range
  // Press Q (`castUlt`) while holding weapon 5.
  inputs[0] = { weapon: 5, castUlt: true }
  tick(1)
  assert.equal(p.weapon, 5, 'instant Q ult must NOT overwrite equipped weapon')
  assert.equal(p.sp, 0)
  assert.ok(p.ultWindup > 0.35 && p.ultWindup <= 0.40)
  assert.equal(p.ultWavesLeft, 3)
  assert.equal(events('ultCharge').length, 1)

  // Super-Armor during windup: 40% DR + stagger immunity vs w7 railgun.
  const hpBefore = p.hp
  inputs[0] = { weapon: 5 }
  inputs[1] = { weapon: 7, fire: true }
  tick(20) // still near windup (projectile lands inside super-armor window)
  const taken = hpBefore - p.hp
  assert.ok(taken > 0 && taken <= Math.round(65 * 0.6) + 1, `expected 40% DR during ult windup, took ${taken}`)
  assert.equal(p.stagger, 0, 'stagger immunity during ult windup')

  // Finish 3 waves (0.40s, 0.58s, 0.76s).
  inputs[1] = {}
  tick(40)
  assert.equal(p.ultWindup, 0)
  assert.equal(p.ultWavesLeft, 0)
  const bursts = events('burst')
  assert.equal(bursts.length, 3, '3 barrage waves emitted')
  assert.deepEqual(bursts.map(e => e.combo), [0, 1, 2])
  assert.equal(q.hp, q.maxHp - 360, '3 x 120 = 360 total damage')
  void s
})

test('v1.20 instant G Role Skills without overwriting weapon: Duelist SEED Overdrive, Vanguard Barrier, Strategist HP+Shield Pulse', () => {
  assert.deepEqual(cooldowns, [10, 10, 8])

  // Duelist: SEED Overdrive (5s, 2x boost regen, 1.25x fire rate/reload, NO missiles).
  const d = openAirPvp(0, 0)
  d.inputs[0] = { weapon: 5, castSkill: true }
  d.tick(1)
  assert.equal(d.p.weapon, 5)
  assert.equal(d.p.skill, 10)
  assert.ok(d.p.overdrive >= OVERDRIVE_DURATION - 0.05)
  assert.equal(d.events('overdrive').length, 1)
  assert.equal(d.events('missile').length, 0)
  assert.equal(OVERDRIVE_RATE_MULT, 1.25)

  // Boost regen 2x during Overdrive.
  const base = openAirPvp(0, 0)
  base.p.boost = 20; d.p.boost = 20
  base.inputs[0] = { weapon: 5 }; d.inputs[0] = { weapon: 5 }
  base.tick(60); d.tick(60)
  assert.ok(d.p.boost - 20 > (base.p.boost - 20) * 1.9, `expected 2x boost regen under Overdrive`)

  // Strategist: Repair Pulse restores +115 self / +165 ally HP AND +50% Shield HP!
  const sup = openAirPvp(2, 0)
  sup.p.hp = 200; sup.p.shieldHp = 30
  sup.inputs[0] = { weapon: 5, castSkill: true }
  sup.tick(1)
  assert.equal(sup.p.weapon, 5)
  assert.equal(sup.p.skill, 8)
  assert.equal(sup.p.hp, 315)
  assert.ok(Math.abs(sup.p.shieldHp - 105) < 1, `expected +50% shield restore (~105), got ${sup.p.shieldHp}`)
})

test('v1.30+ Hold-RMB SDGO WYSIWYG auto-aim: separate bit 10/16 codecs, zero bullet-bending, crisp tracking & manual scope', () => {
  const cmd = {
    seq: 99, mx: 0, mz: 0, yaw: 0, pitch: 0, weapon: 2,
    fire: false, lock: true, jump: false, boost: false, dive: false, ping: false,
    guard: 0, stow: false, passiveShield: true, dragoonMode: 1, twinSalvoMode: true,
    castUlt: false, castSkill: false, mobilityMode: 0, aimAssist: false, autoLock: true
  }
  const b = buttons(cmd)
  assert.equal(b & 1024, 1024, 'bit 10 carries dragoonMode independently')
  assert.equal(b & 65536, 65536, 'bit 16 carries twinSalvoMode independently')
  assert.equal(b & 32768, 32768)
  const parsedW2 = parseCommand([99, 0, 0, 0, 0, b, 2])
  assert.equal(parsedW2.autoLock, true)
  assert.equal(parsedW2.twinSalvoMode, true)
  assert.equal(parsedW2.dragoonMode, 1)
  assert.equal(parseCommand([99, 0, 0, 0, 0, b & ~32768, 2]).autoLock, false)
  const dec16 = decodeBinaryCommand(encodeBinaryCommand(cmd))
  assert.equal(dec16.autoLock, true)
  assert.equal(dec16.twinSalvoMode, true)
  assert.equal(dec16.dragoonMode, 1)
  const dec20 = decodeBinaryCommand(encodeBinaryCommandEx(cmd, 1.5, 30))
  assert.equal(dec20.autoLock, true)
  assert.equal(dec20.twinSalvoMode, true)
  assert.equal(dec20.dragoonMode, 1)

  // Releasing RMB (lock: false) stays 100% manual even when autoLock is enabled.
  const idle = openAirPvp()
  idle.inputs[0] = { weapon: 2, autoLock: true, lock: false }
  idle.tick(1)
  assert.equal(idle.p.target, -1, 'without holding RMB, target must stay unlocked (-1)')

  // Holding RMB acquires forward-cone target without snapping server yaw or bending bullets off crosshair (WYSIWYG).
  const d = openAirPvp()
  d.q.x = d.p.x + Math.sin(0.04) * 30
  d.q.z = d.p.z - Math.cos(0.04) * 30
  d.inputs[0] = { weapon: 2, autoLock: true, lock: true, fire: true }
  d.tick(1)
  assert.equal(d.p.target, d.q.id)
  assert.equal(d.p.lockState, 'red')
  assert.equal(d.p.yaw, 0, 'server p.yaw never snaps during Hold-RMB soft auto-aim')
  const proj = getProjectiles(d.s)[0]
  assert.ok(proj, 'expected straight-line projectile')
  assert.equal(proj.tracking, false, 'beam must remain 100% straight')
  assert.equal(proj.aimAssist, false, 'PC never gets silent aimAssist hitbox expansion')
  assert.ok(Math.abs(proj.vx) < 0.01, 'WYSIWYG: shot flies straight along crosshair, zero silent bullet-bending')
  d.tick(14)
  assert.ok(d.q.hp < d.q.maxHp, 'enemy genuinely inside crosshair ray is hit')

  // Fast lateral-dashing enemy (vx = 28 u/s at 25u -> omega = 1.12 rad/s) gets ZERO bullet convergence!
  const fast = openAirPvp()
  fast.q.x = fast.p.x + Math.sin(0.04) * 25
  fast.q.z = fast.p.z - Math.cos(0.04) * 25
  fast.q.vx = 28
  fast.inputs[0] = { weapon: 2, autoLock: true, lock: true, fire: true }
  fast.tick(1)
  assert.equal(fast.p.target, fast.q.id)
  const fastProj = getProjectiles(fast.s)[0]
  assert.equal(fastProj.aimAssist, false, 'fast lateral mover must get ZERO projectile convergence')
  assert.ok(Math.abs(fastProj.vx) < 0.01, 'shot fires straight along raw crosshair, never bending onto fast dasher')

  // computeSoftAutoAimStep: converges crisply on paused/strafing targets, extreme point-blank dashers out-turn it, deliberate flick overrides!
  const me = { x: 0, y: 10, z: 0 }
  const pausedTarget = { x: Math.sin(0.22) * 25, y: 10, z: -Math.cos(0.22) * 25, vx: 0, vy: 0, vz: 0 }
  let yaw = 0, pitch = 0
  for (let i = 0; i < 30; i++) {
    const s = computeSoftAutoAimStep({ me, target: pausedTarget, yaw, pitch, dt: 1 / 60 })
    if (!s) break
    assert.ok(Math.abs(s.dyaw) <= SOFT_AIM_MAX_YAW_RATE / 60 + 1e-6)
    yaw += s.dyaw
    pitch += s.dpitch
  }
  assert.ok(Math.abs(yaw - 0.22) < 0.015, `paused target should converge crisply (got yaw=${yaw})`)

  const extremeDasher = { x: Math.sin(0.22) * 10, y: 10, z: -Math.cos(0.22) * 10, vx: 45, vy: 0, vz: 0 }
  const fastStep = computeSoftAutoAimStep({ me, target: extremeDasher, yaw: 0, pitch: 0, dt: 1 / 60 })
  assert.ok(fastStep && fastStep.omega > 3.5)
  assert.ok(fastStep.speedFactor < 0.25, `extreme point-blank dasher speedFactor must drop < 0.25 (got ${fastStep.speedFactor})`)

  // Slight hand tremor stays smoothly locked; deliberate opposing flick overrides immediately.
  const tremor = computeSoftAutoAimStep({
    me, target: pausedTarget, yaw: 0, pitch: 0, dt: 1 / 60,
    lastUserLook: { at: 950, dx: -4, dy: 1 }, nowMs: 1000
  })
  assert.ok(tremor && tremor.dyaw > 0, 'slight hand tremor should gently blend instead of killing lock')
  const opposed = computeSoftAutoAimStep({
    me, target: pausedTarget, yaw: 0, pitch: 0, dt: 1 / 60,
    lastUserLook: { at: 950, dx: -28, dy: 0 }, nowMs: 1000
  })
  assert.equal(opposed, null, 'deliberate opposing mouse flick must override Hold-RMB tracking immediately')

  // Yellow-Lock beyond effective weapon range applies ZERO convergence.
  const y = openAirPvp()
  y.q.x = y.p.x + Math.sin(0.04) * 86
  y.q.z = y.p.z - Math.cos(0.04) * 86
  y.inputs[0] = { weapon: 2, autoLock: true, lock: true, fire: true }
  y.tick(1)
  assert.equal(y.p.target, y.q.id)
  assert.equal(y.p.lockState, 'yellow')
  assert.equal(getProjectiles(y.s)[0].aimAssist, false)
  assert.ok(Math.abs(getProjectiles(y.s)[0].vx) < 0.1, 'yellow-lock must not converge')

  // Outside forward cone (>26°), autoLock=false, Step-Cut evade, and scoped w5 stay unlocked.
  const off = openAirPvp()
  off.q.x = off.p.x + Math.sin(0.55) * 30
  off.q.z = off.p.z - Math.cos(0.55) * 30
  off.inputs[0] = { weapon: 2, autoLock: true, lock: true }
  off.tick(1)
  assert.equal(off.p.target, -1)

  const disabled = openAirPvp()
  disabled.inputs[0] = { weapon: 2, autoLock: false, lock: true }
  disabled.tick(1)
  assert.equal(disabled.p.target, -1)

  const ev = openAirPvp()
  ev.q.evadeUntil = ev.s.time + 0.2
  ev.inputs[0] = { weapon: 2, autoLock: true, lock: true }
  ev.tick(1)
  assert.equal(ev.p.target, -1)

  const sc = openAirPvp()
  sc.inputs[0] = { weapon: 5, autoLock: true, lock: true }
  sc.tick(1)
  assert.equal(sc.p.target, -1, 'scoped w5 must stay pure manual')
})

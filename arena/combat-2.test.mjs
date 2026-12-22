import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arsenal } from './arsenal.mjs'
import { createMatch, join, pickTarget, step } from './sim.mjs'
import {
  BOOST_OVERHEAT_DURATION,
  IRON_MAN_REGEN_DELAY,
  IRON_MAN_REGEN_RATE,
  IRON_MAN_SPRINT_DRAIN,
  IRON_MAN_STEP_COST,
  IRON_MAN_STEP_EVADE_SEC,
  move
} from './sim-flight.mjs'
import {
  DRAGOON_COUNT,
  DRAGOON_POD_HP,
  DRAGOON_SWARM_DURATION,
  DRAGOON_SWARM_POKE_DAMAGE,
  DRAGOON_SWARM_RADIUS,
  getDragoonPods,
  getProjectiles
} from './sim-projectiles.mjs'
import {
  JUST_GUARD_BOOST_RESTORE,
  JUST_GUARD_WINDOW,
  SHIELD_BREAK_COOLDOWN,
  SHIELD_BREAK_STAGGER,
  SHIELD_HP_BY_ROLE,
  isBackAttack
} from './sim-defense.mjs'
import {
  BINARY_CMD_BYTES,
  BINARY_CMD_EX_BYTES,
  buttons,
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
import { floorAt } from './map.mjs'

function openAirPvpDuel(roleA = 0, roleB = 0) {
  const s = createMatch('pvp', 0.25)
  const p = join(s, 0, roleA, 'Alpha')
  const q = join(s, 1, roleB, 'Bravo')
  // High open harbour airspace with zero buildings anywhere near.
  Object.assign(p, { x: 180, y: 80, z: 40, yaw: 0, pitch: 0, invuln: 0, ammo: 12, boost: 100 })
  Object.assign(q, { x: 180, y: 80, z: 10, yaw: Math.PI, pitch: 0, invuln: 0, ammo: 12, boost: 100 })
  const inputs = s.players.map(() => ({}))
  return {
    s, p, q, inputs,
    events: type => s.events.filter(e => e.type === type),
    tick: (n = 1, dt = 1 / 60) => step(s, inputs, n * dt)
  }
}

test('1. PvP is decoupled from sightseeing flight: real boost consumption and normal Ult SP rate', () => {
  const pvp = createMatch('pvp', 0.2)
  const p = join(pvp, 0, 0, 'Duelist')
  Object.assign(p, { x: 180, y: 80, z: 40, invuln: 0 })
  step(pvp, [{ boost: true, mz: 1 }], 0.6)
  assert.ok(p.boost < 100, `PvP boost must drain during boost, got ${p.boost}`)
  assert.ok(p.sp < 3, `PvP passive SP must be ~1.0/s (not 15/s), got ${p.sp}`)

  // Sightseeing solo flight keeps infinite boost and relaxed 15 SP/s.
  const solo = createMatch('flight', 0.2)
  const s = join(solo, 0, 0, 'Tourist')
  step(solo, [{ boost: true, mz: 1 }], 1.0)
  assert.equal(s.boost, 100)
  assert.ok(s.sp >= 14.5)
})

test('2. Marvel Rivals Iron Man open-map boost: free hover/cruise, Quick Step 18 + Step-Cut 0.25s, sprint 18/s, regen 38/s, 1.1s overheat', () => {
  assert.equal(IRON_MAN_STEP_COST, 18)
  assert.equal(IRON_MAN_STEP_EVADE_SEC, 0.25)
  assert.equal(IRON_MAN_SPRINT_DRAIN, 18)
  assert.equal(IRON_MAN_REGEN_RATE, 38)
  assert.equal(IRON_MAN_REGEN_DELAY, 0.5)
  assert.equal(BOOST_OVERHEAT_DURATION, 1.1)

  const { p, inputs, tick } = openAirPvpDuel()
  const startY = p.y
  // Free hover & cruising cost 0 boost and never drop pilot out of the sky.
  inputs[0] = { mz: 1, mx: 0.5 }
  tick(120)
  assert.equal(p.boost, 100)
  assert.ok(Math.abs(p.y - startY) < 0.05, 'free open-air hover must not fall')

  // Quick Step tap costs 18 boost and grants 0.25s Step-Cut evade.
  inputs[0] = { mx: 1, boost: true }
  tick(1)
  assert.equal(p.boost, 82)
  assert.ok(p.evade >= 0.22 && p.evade <= 0.26, `expected ~0.25s Step-Cut evade, got ${p.evade}`)

  // Hyper-Velocity sprint hold drains 18/s.
  inputs[0] = { mz: 1, boost: true }
  tick(60)
  assert.ok(p.boost < 70 && p.boost > 58, `expected sprint drain ~18/s, got boost=${p.boost}`)

  // Release boost -> 0.5s delay before 38/s fast regen.
  const releasedBoost = p.boost
  inputs[0] = {}
  tick(20) // ~0.33s < 0.5s delay
  assert.equal(p.boost, releasedBoost)
  tick(40) // total 1.0s -> ~0.5s of regen ≈ +19
  assert.ok(p.boost > releasedBoost + 14, `expected fast 38/s regen after 0.5s delay, got ${p.boost}`)

  // Drain to 0 via Quick Step at 18 boost -> triggers 1.1s Boost Overheat (disables Quick Step; Active Guard STILL stays up & free slow flight works).
  p.boost = 18
  inputs[0] = { mz: 1, boost: true }
  tick(2)
  assert.equal(p.boost, 0)
  assert.equal(p.boostOverheated, true)
  assert.ok(p.boostOverheat > 0.9)
  inputs[0] = { mz: 1, guard: 3 }
  const pxBefore = p.x, pzBefore = p.z
  tick(2)
  assert.equal(p.guard, 3, 'Active Guard stays up indefinitely even during Boost Overheat')
  assert.ok(Math.hypot(p.x - pxBefore, p.z - pzBefore) > 0, 'free slow flight still works while overheated')
})

test('3. Weapon Overheat: emptying 12-round capacitor triggers 1.4s lock; stopping at >=1 avoids overheat', () => {
  const { p, inputs, tick, events } = openAirPvpDuel()
  p.ammo = 2
  inputs[0] = { weapon: 2, fire: true }
  tick(1)
  assert.equal(p.ammo, 1)
  assert.equal(p.weaponOverheated, false)
  // Wait recovery without emptying -> no overheat!
  inputs[0] = {}
  tick(40)
  assert.equal(p.weaponOverheated, false)

  // Now drain to 0 -> triggers 1.4s Weapon Overheat!
  p.ammo = 1
  inputs[0] = { weapon: 2, fire: true }
  tick(1)
  assert.equal(p.ammo, 0)
  assert.equal(p.weaponOverheated, true)
  assert.ok(p.weaponOverheat >= 1.3)
  assert.ok(events('overheat').some(e => e.id === p.id && e.combo === 1))

  // Cannot fire during lockout.
  const shotCount = events('shot').length
  inputs[0] = { weapon: 2, fire: true }
  tick(30)
  assert.equal(events('shot').length, shotCount)
  // After 1.4s expires, weapon unlocks and can fire again.
  tick(60)
  assert.equal(p.weaponOverheated, false)
  assert.ok(events('shot').length > shotCount)
})

test('4. Crosshair target Red vs Yellow (NO hard auto-lock) + w2 Twin Salvo + Scoped Weapon 5 stays 0ms Hitscan', () => {
  const { s, p, q, inputs, tick } = openAirPvpDuel()
  // Yellow-Lock beyond Weapon 2 effective range (76u), inside 96u.
  q.z = p.z - 86
  inputs[0] = { lock: true, weapon: 2 }
  tick(1)
  assert.equal(p.target, q.id)
  assert.equal(p.lockState, 'yellow')

  // Red-Lock inside effective range (30u) without snapping camera yaw/pitch; twinSalvoMode fires 2 parallel beams on LMB.
  q.z = p.z - 30
  q.x = p.x + 2
  const startYaw = p.yaw
  inputs[0] = { lock: true, weapon: 2, fire: true, twinSalvoMode: true }
  tick(1)
  assert.equal(p.lockState, 'red')
  assert.equal(p.yaw, startYaw, 'v1.20 removes softFace camera snap on PC mouse')
  const projs = getProjectiles(s)
  assert.equal(projs.length, 2, 'w2 Twin Salvo mode spawns 2 parallel projectiles on LMB')
  assert.ok(projs.every(pr => pr.weapon === 2 && !pr.tracking))

  // HARD INVARIANT: Scoped Weapon 5 stays 0ms instant hitscan with Head Crit & 120ms quick-scope grace.
  const snip = openAirPvpDuel()
  Object.assign(snip.p, { x: 180, y: 110, z: 260, yaw: 0, pitch: 0, weapon: 5, ammo: 12 })
  Object.assign(snip.q, { x: 180, y: 110, z: 40, yaw: Math.PI, pitch: 0, passiveShield: false })
  // Hold RMB to charge scope, then test quick-scope release + LMB on next tick.
  snip.inputs[0] = { weapon: 5, lock: true }
  snip.tick(65)
  snip.inputs[0] = { weapon: 5, lock: false, fire: true }
  snip.tick(1) // 0ms instant discharge on the very same tick via 120ms quick-scope grace!
  assert.equal(getProjectiles(snip.s).length, 0, 'Scoped Weapon 5 must NEVER spawn a projectile')
  assert.ok(snip.q.hp < snip.q.maxHp, 'Scoped Weapon 5 must deal 0ms instant hitscan damage across 220u')
  assert.ok(snip.events('shot').some(e => e.weapon === 5 && e.scoped))
})

test('5. SDGO Passive Shield (default ON/toggleable), Active Guard (130° / 75% DR, unlimited hold), Just Guard (0.22s), Shield Break (0.8s/20s/25%), Saber pierce & Rail stagger', () => {
  assert.deepEqual([...SHIELD_HP_BY_ROLE], [180, 260, 150])
  assert.equal(JUST_GUARD_WINDOW, 0.22)
  assert.equal(JUST_GUARD_BOOST_RESTORE, 25)
  assert.equal(SHIELD_BREAK_COOLDOWN, 20)
  assert.equal(SHIELD_BREAK_STAGGER, 0.8)

  // Default passive shield ON -> 50% DR on front-left shot & drains shieldHp.
  const d1 = openAirPvpDuel(0, 1) // Bravo is Vanguard (260 shieldHp)
  assert.equal(d1.q.passiveShield, true)
  assert.equal(d1.q.maxShieldHp, 260)
  d1.inputs[0] = { weapon: 2, fire: true }
  d1.tick(12)
  assert.equal(d1.events('hit')[0].blocked, 3)
  assert.equal(d1.q.hp, d1.q.maxHp - 17, '50% DR of 34 rifle = 17 hull dmg')
  assert.equal(d1.q.shieldHp, 260 - 34)

  // Toggle passive shield OFF -> takes full 34 dmg with blocked: 0.
  const d2 = openAirPvpDuel()
  d2.inputs[1] = { passiveShield: false }
  d2.inputs[0] = { weapon: 2, fire: true }
  d2.tick(12)
  assert.equal(d2.q.passiveShield, false)
  assert.equal(d2.events('hit')[0].blocked, 0)
  assert.equal(d2.q.hp, d2.q.maxHp - 34)

  // Just Guard: hit within 0.22s of raising Active Front Guard (E) -> 0 hull dmg, 0 shield dmg, +25 boost!
  const d3 = openAirPvpDuel()
  d3.q.boost = 50
  d3.inputs[0] = { weapon: 2, fire: true }
  d3.tick(5) // projectile mid-flight close to target
  d3.inputs[1] = { guard: 3 }
  d3.tick(8)
  const jg = d3.events('hit').find(e => e.blocked === 2)
  assert.ok(jg, 'expected Just Guard hit event (blocked: 2)')
  assert.equal(jg.amount, 0)
  assert.equal(d3.q.hp, d3.q.maxHp)
  assert.equal(d3.q.shieldHp, d3.q.maxShieldHp)
  assert.ok(d3.q.boost >= 75, `Just Guard must restore +25 boost (50 -> >=75), got ${d3.q.boost}`)
  assert.ok(d3.events('justGuard').length === 1)

  // Weapon 1 Beam Saber 3-hit combo (60/75/105) pierces passive/active guard AND deals 1.5x shield break!
  const d4 = openAirPvpDuel(0, 2) // Support shield 150 HP
  d4.q.z = d4.p.z - 3
  d4.inputs[1] = { guard: 3 }
  // Wait past 0.22s Just Guard window so it tests normal Active Guard vs Saber pierce.
  d4.tick(20)
  d4.inputs[0] = { weapon: 1, fire: true }
  d4.tick(8) // lands hit 1 only (windup 0.08s = 5 ticks @ 60Hz)
  const saberHits = d4.events('hit').filter(e => e.weapon === 1)
  assert.equal(saberHits[0].amount, 65, 'Saber hit 1 must pierce active guard for full 65 dmg')
  assert.ok(Math.abs(d4.q.shieldHp - (150 - 65 * 1.5)) < 1, `Saber deals 1.5x shield break damage (got ${d4.q.shieldHp})`)

  // Break shield with hit 2 -> 0.8s stagger + 20s cooldown.
  d4.inputs[0] = {}
  d4.tick(12)
  d4.inputs[0] = { weapon: 1, fire: true }
  d4.tick(15)
  assert.ok(d4.events('shieldBreak').length === 1)
  assert.equal(d4.q.shieldBroken, true)
  assert.ok(d4.q.shieldCooldown > 18)
  assert.ok(d4.q.stagger > 0.3)

  // Verify unlimited Active Guard hold at boost === 0 (zero boost drain, pauses passive shield regen until released).
  const hold = openAirPvpDuel()
  hold.q.boost = 0
  hold.q.shieldHp = 100
  hold.inputs[1] = { guard: 3 }
  hold.tick(1) // raise guard (stepShield runs before posture on tick 1)
  const heldHp = hold.q.shieldHp
  hold.tick(900) // 15s continuous hold at 0 boost!
  assert.equal(hold.q.guard, 3, 'Active Guard must hold indefinitely at 0 boost')
  assert.equal(hold.q.shieldHp, heldHp, 'Held shield neither decays nor regens passively')
  // Block incoming rifle hit: drains ONLY shieldHp, never boost.
  hold.inputs[0] = { weapon: 2, fire: true }
  hold.tick(12)
  assert.equal(hold.q.shieldHp, heldHp - 34)
  assert.equal(hold.q.guard, 3)
  // Release guard -> passive regen resumes after delay.
  hold.inputs[0] = {}
  hold.inputs[1] = {}
  hold.tick(360) // 6s > 5s regen delay
  assert.ok(hold.q.shieldHp > heldHp - 34, 'Shield HP regens after releasing guard')

  // Verify full 20s Shield Break lockout -> reboots at 25% (45 for Duelist) and charges smoothly to 100%.
  const brk = openAirPvpDuel(0, 0) // Duelist 180 maxShieldHp
  brk.q.shieldHp = 10
  brk.inputs[1] = { guard: 3 }
  brk.tick(20) // past Just Guard
  brk.inputs[0] = { weapon: 2, fire: true }
  brk.tick(15)
  assert.equal(brk.q.shieldBroken, true)
  assert.equal(brk.q.shieldHp, 0)
  assert.equal(brk.q.guard, 0)
  brk.inputs[0] = {}
  brk.inputs[1] = {}
  brk.tick(1155) // ~19.5s total elapsed (< 20s lockout)
  assert.equal(brk.q.shieldBroken, true, 'Shield must stay broken through 19.5s')
  assert.equal(brk.q.shieldHp, 0)
  assert.equal(brk.q.guard, 0)
  brk.tick(60) // ~20.5s total elapsed -> reboot at 25% (45) + ~0.5s regen
  assert.equal(brk.q.shieldBroken, false)
  assert.ok(brk.q.shieldHp >= 45 && brk.q.shieldHp < 80, `Expected reboot near 25% (45), got ${brk.q.shieldHp}`)
  brk.tick(420) // 7s later -> fully recharged
  assert.equal(brk.q.shieldHp, 180)

  // Weapon 7 Paired Rails: 65 dmg + 0.35s stagger + 1.5x shield break!
  const d5 = openAirPvpDuel()
  d5.q.z = d5.p.z - 12
  d5.inputs[0] = { weapon: 7, fire: true }
  d5.tick(15)
  assert.equal(d5.events('hit')[0].weapon, 7)
  assert.equal(d5.q.shieldHp, d5.q.maxShieldHp - 65 * 1.5)
  assert.ok(d5.events('stagger').length === 1)
  assert.ok(d5.q.stagger > 0.2)
})

test('6. SDGO Back-Attack Crit (1.35x ranged / 1.45x melee in rear 120°)', () => {
  const { p, q, inputs, tick, events } = openAirPvpDuel()
  // Turn Bravo away so Alpha shoots directly into Bravo's rear.
  q.yaw = 0
  assert.equal(isBackAttack(q, { x: p.x, y: p.y + 1.6, z: p.z }), true)
  inputs[0] = { weapon: 2, fire: true }
  tick(12)
  const hit = events('hit')[0]
  assert.equal(hit.crit, true)
  assert.equal(hit.backCrit, true)
  assert.equal(hit.amount, Math.round(arsenal[2].power * 1.35))

  // Melee Back-Attack Crit = 1.45x.
  const m = openAirPvpDuel()
  m.q.yaw = 0
  m.q.z = m.p.z - 3
  m.inputs[0] = { weapon: 1, fire: true }
  m.tick(10)
  const mh = m.events('hit')[0]
  assert.equal(mh.crit, true)
  assert.equal(mh.backCrit, true)
  assert.equal(mh.amount, Math.round(65 * 1.45))
})

test('7. DRAGOON Weapon 6 Dual Mode: ALL 8 pods Follow vs Swarm, 28 HP destructible, building self-destruct, non-fatal cap', () => {
  assert.equal(DRAGOON_COUNT, 8)
  assert.equal(DRAGOON_POD_HP, 28)
  assert.equal(DRAGOON_SWARM_DURATION, 5.5)
  assert.equal(DRAGOON_SWARM_RADIUS, 4.4)
  assert.equal(DRAGOON_SWARM_POKE_DAMAGE, 9)

  // Mode 1 — Follow Fire spawns ALL 8 pods in formation (LMB, lock: false).
  const f = openAirPvpDuel()
  f.inputs[0] = { weapon: 6, dragoonMode: 0, fire: true, lock: false }
  f.tick(8)
  assert.equal(getDragoonPods(f.s).length, 8)
  assert.ok(getDragoonPods(f.s).every(pod => pod.mode === 0 && pod.hp === 28))
  assert.equal(f.events('podFire').length, 8)

  // Mode 2 — Lock-On Swarm launches ALL 8 pods orbiting target, non-fatal chip damage cap!
  const sw = openAirPvpDuel()
  sw.q.hp = 12 // low HP to verify non-fatal cap!
  sw.q.passiveShield = false
  sw.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  sw.tick(8)
  assert.equal(getDragoonPods(sw.s).length, 8)
  assert.ok(getDragoonPods(sw.s).every(pod => pod.mode === 1 && pod.hp === 28))
  sw.inputs[0] = {}
  sw.tick(240) // 4 seconds of continuous swarm pokes
  assert.ok(sw.q.hp >= 1, `DRAGOON swarm alone must NOT kill a pilot (got hp=${sw.q.hp})`)

  // Pod counterplay: saber sweep destroys orbiting enemy pods once they arrive in orbit and awards +8 Boost per pod!
  const brk = openAirPvpDuel()
  brk.q.boost = 20
  brk.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  brk.tick(36) // allow 0.50s LAUNCH_TRANSIT fly-out from Gundam wings into orbital ring around q
  brk.inputs[0] = {}
  brk.inputs[1] = { weapon: 1, fire: true }
  brk.tick(15)
  const podBreaks = brk.events('podBreak').filter(e => e.combo === 1)
  assert.ok(podBreaks.length > 0, 'Saber sweep must destroy nearby orbiting DRAGOON pods')
  assert.ok(brk.q.boost > 20, 'Destroying pods grants +8 Boost each')

  // Building Self-Destruct: orbiting pods near a solid city wall explode immediately!
  const city = openAirPvpDuel()
  // Solid 8u deck block sits at x=-18, z=24; place both pilots cleanly at z=26.5 facing along the wall facade.
  assert.ok(floorAt(-18, 24, 0.5) >= 8, 'confirm solid building facade exists at test coordinate')
  Object.assign(city.p, { x: -12, y: 4, z: 26.5, yaw: -Math.PI / 2, pitch: 0 })
  Object.assign(city.q, { x: -18, y: 4, z: 26.5, yaw: Math.PI / 2, pitch: 0 })
  city.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  city.tick(10)
  assert.ok(city.events('dragoon').some(e => e.combo === 1), 'expected DRAGOON Swarm Mode 2 activation')
  city.inputs[0] = {}
  city.tick(120)
  const bldgBreaks = city.events('podBreak').filter(e => e.combo === 2)
  assert.ok(bldgBreaks.length > 0, 'DRAGOON pods colliding with a building MUST self-destruct immediately')
})

test('8. HP rebalance (450/550/400), no permanent 0.6x dash DR, Kill Siphon, and Ace Bounty (3+ streak)', () => {
  const s = createMatch('pvp', 0.1)
  assert.equal(join(s, 0, 0, 'S').maxHp, 450)
  assert.equal(join(s, 1, 1, 'V').maxHp, 550)
  assert.equal(join(s, 2, 2, 'Sup').maxHp, 400)

  // No permanent 0.6x dash DR: dashing pilot hit outside Step-Cut takes full rifle damage (passive shield off).
  const d = openAirPvpDuel()
  d.q.dashing = true
  d.q.passiveShield = false
  d.inputs[0] = { weapon: 2, fire: true }
  d.tick(12)
  assert.equal(d.events('hit')[0].amount, 34, 'permanent 0.6x dash DR must be removed')

  // Kill Siphon (+25% Boost, +25% Shield if unbroken, +15% Hull) + Ace Bounty (3+ streak -> 2x + full refill).
  const k = openAirPvpDuel(0, 0)
  k.p.hp = 200; k.p.boost = 40; k.p.shieldHp = 90
  k.q.hp = 10; k.q.passiveShield = false
  k.inputs[0] = { weapon: 2, fire: true }
  k.tick(12)
  assert.equal(k.p.kills, 1)
  assert.equal(k.p.streak, 1)
  assert.ok(k.p.boost >= 65, `Kill Siphon must restore +25% boost (40 -> >=65), got ${k.p.boost}`)
  assert.ok(k.p.shieldHp >= 135, `Kill Siphon must restore +25% shieldHp (90 -> >=135), got ${k.p.shieldHp}`)
  assert.equal(k.p.hp, Math.min(450, 200 + 450 * 0.15))
  assert.ok(k.events('siphon').length === 1)

  // Wait for Weapon 2 recovery (0.28s) before killing Ace Bravo.
  k.inputs[0] = {}
  k.tick(20)
  // Mark Bravo as Ace (streak = 3) and eliminate Bravo.
  k.q.hp = 10; k.q.respawn = 0; k.q.invuln = 0; k.q.streak = 3; k.q.ace = true
  k.p.boost = 20; k.p.shieldHp = 0; k.p.shieldBroken = true; k.p.shieldCooldownUntil = k.s.time + 10
  k.s.events.length = 0
  k.inputs[0] = { weapon: 2, fire: true }
  k.tick(12)
  assert.equal(k.p.bountyScore, 2)
  assert.equal(k.p.boost, 100)
  assert.equal(k.p.shieldHp, k.p.maxShieldHp)
  assert.equal(k.p.shieldBroken, false)
  assert.ok(k.events('bounty').length === 1)
})

test('9. Binary wire codec roundtrip for bits 9/10, player C2 state, projectiles, pods, and SGF3/SGF4 SGC2 trailer', () => {
  const cmd = { seq: 42, mx: 0.5, mz: -0.5, yaw: 1.2, pitch: -0.3, fire: true, lock: true, jump: false, boost: true, dive: false, ping: false, guard: 0, stow: false, passiveShield: false, dragoonMode: 1, weapon: 6 }
  const b = buttons(cmd)
  assert.equal(b & 512, 512)
  assert.equal(b & 1024, 1024)
  assert.equal(parseCommand([42, 0.5, -0.5, 1.2, -0.3, b, 6]).passiveShield, false)
  assert.equal(parseCommand([42, 0.5, -0.5, 1.2, -0.3, b, 6]).dragoonMode, 1)
  // Legacy bits=0 defaults passiveShield to true.
  assert.equal(parseCommand([1, 0, 0, 0, 0, 0, 2]).passiveShield, true)
  assert.equal(parseCommand([1, 0, 0, 0, 0, 0, 2]).dragoonMode, 0)

  const raw16 = encodeBinaryCommand(cmd)
  assert.equal(raw16.byteLength, BINARY_CMD_BYTES)
  const dec16 = decodeBinaryCommand(raw16)
  assert.equal(dec16.passiveShield, false)
  assert.equal(dec16.dragoonMode, 1)

  const raw20 = encodeBinaryCommandEx(cmd, 4.5, 32)
  assert.equal(raw20.byteLength, BINARY_CMD_EX_BYTES)
  const dec20 = decodeBinaryCommand(raw20)
  assert.equal(dec20.passiveShield, false)
  assert.equal(dec20.dragoonMode, 1)

  // Full state + active projectile + DRAGOON 8 pods + backCrit/justGuard flags roundtrip across JSON, SGF3, SGF4.
  const { s, p, q, inputs, tick } = openAirPvpDuel()
  p.streak = 3; p.ace = true; p.bountyScore = 2; p.passiveShield = false; p.dragoonMode = 1
  inputs[0] = { weapon: 5, fire: true, lock: false, yaw: 0.45 }
  inputs[1] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  tick(9)
  s.events.push({ type: 'hit', id: 0, target: 1, x: 1, y: 2, z: 3, amount: 46, weapon: 2, blocked: 0, crit: true, backCrit: true })
  assert.ok(getProjectiles(s).length >= 1)
  assert.ok(getDragoonPods(s).length >= 7 && getDragoonPods(s).length <= 8)

  const j = decodeFrame(JSON.parse(encodeFrame(s)))
  assert.equal(j.players[0].ace, true)
  assert.equal(j.players[0].passiveShield, false)
  assert.equal(j.dragoonPods.length, getDragoonPods(s).length)
  assert.ok(j.projectiles.length >= 1)

  const s3 = decodeBinaryFrame(encodeBinaryFrame(s))
  assert.equal(s3.players[0].ace, true)
  assert.equal(s3.players[0].streak, 3)
  assert.equal(s3.players[0].bountyScore, 2)
  assert.equal(s3.players[0].passiveShield, false)
  assert.equal(s3.players[0].dragoonMode, 1)
  assert.equal(s3.dragoonPods.length, getDragoonPods(s).length)
  assert.ok(s3.projectiles.length >= 1)
  assert.equal(s3.events.at(-1).backCrit, true)

  const slices = [encodePilotSlice(p, encodePilotName(p.name), true), encodePilotSlice(q, encodePilotName(q.name), true)]
  const s4 = decodeOpenWorldFrame(encodeOpenWorldFrame({
    state: s, seq: 1, baseSeq: 0, activeCount: 2, slices, vacated: [], distant: [], events: s.events, damagePatch: null
  }), [], null)
  assert.equal(s4.players[0].ace, true)
  assert.equal(s4.players[0].shieldHp, p.shieldHp)
  assert.equal(s4.dragoonPods.length, getDragoonPods(s).length)
  assert.ok(s4.projectiles.length >= 1)
  assert.equal(s4.events.at(-1).backCrit, true)
})

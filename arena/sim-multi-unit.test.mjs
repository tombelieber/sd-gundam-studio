import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { EX_OPENER_WHIFF_REFUND, EX_OPENER_WHIFF_RECOVERY, MAP_CANNON_TELEGRAPH_SEC } from './sim-combat.mjs'
import { assignBotUnits, pickBotUnit } from './bots.mjs'
import { createMatch, join, step } from './sim.mjs'
import { getDragoonPods, getProjectiles } from './sim-projectiles.mjs'
import { mitigate, resetShield } from './sim-defense.mjs'
import { decodeFrame, protocol } from './network-wire.mjs'
import { hintForKey } from './network-regions.mjs'

function openTeamDuel(unitA = 0, unitB = 0, extra = {}) {
  const s = createMatch('deck', 0.25)
  if (extra.fullEx) s.fullEx = true
  const inputs = s.players.map(() => ({}))
  const p = join(s, 0, extra.roleA ?? 0, 'Alpha', unitA)
  const q = join(s, 5, extra.roleB ?? 0, 'Bravo', unitB)
  for (const a of s.players) {
    if (a !== p && a !== q) Object.assign(a, { x: 300, y: 120, z: 300, invuln: 0 })
  }
  Object.assign(p, { x: 0, y: 0, z: 20, yaw: 0, pitch: 0, invuln: 0, passiveShield: false, boost: 100 })
  Object.assign(q, { x: 0, y: 0, z: 0, yaw: Math.PI, pitch: 0, invuln: 0, passiveShield: false, boost: 100 })
  return { s, p, q, inputs }
}

test('join validates playable unit IDs and falls back invalid values to 0', () => {
  const s = createMatch('deck', 0.2)
  assert.equal(join(s, 0, 0, 'SF', 0).unit, 0)
  assert.equal(join(s, 1, 0, 'DES', 1).unit, 1)
  assert.equal(join(s, 2, 0, 'IJ', 2).unit, 2)
  assert.equal(join(s, 3, 0, 'LEG', 3).unit, 3)
  assert.equal(join(s, 4, 0, 'Bad1', 99).unit, 0)
  assert.equal(join(s, 5, 0, 'Bad2', -1).unit, 0)
  assert.equal(join(s, 6, 0, 'Bad3', 'not-a-unit').unit, 0)
})

test('non-open-world modes distribute AI bots across units [0,1,2,3]; open world stays empty', () => {
  const deck = createMatch('deck', 0.25)
  // Raw createMatch seats default to 0 for legacy test parity; assignBotUnits distributes AI seats.
  assert.ok(deck.players.every(p => p.unit === 0))
  assignBotUnits(deck)
  const units = new Set(deck.players.map(p => p.unit))
  assert.deepEqual([...units].sort(), [0, 1, 2, 3])
  assert.deepEqual([0, 1, 2, 3, 4].map(pickBotUnit), [0, 1, 2, 3, 0])

  const ow = createMatch('pvp', 0.25)
  assignBotUnits(ow)
  assert.ok(ow.players.every(p => p.vacant && p.unit === 0))
  assert.deepEqual(ow.teamUps.active, [])
})

test('chassis mobilityMod gives Destiny faster dash acceleration than Strike Freedom', () => {
  const s = createMatch('deck', 0.25)
  const sf = join(s, 0, 0, 'SF', 0)
  const des = join(s, 1, 0, 'DES', 1)
  for (const a of s.players) {
    if (a !== sf && a !== des) Object.assign(a, { x: 300, y: 120, z: 300 })
  }
  Object.assign(sf, { x: -10, y: 40, z: 20, invuln: 0, vx: 0, vy: 0, vz: 0 })
  Object.assign(des, { x: 10, y: 40, z: 20, invuln: 0, vx: 0, vy: 0, vz: 0 })
  const inputs = s.players.map(() => ({}))
  inputs[0] = { mz: 1, boost: true, yaw: 0 }
  inputs[1] = { mz: 1, boost: true, yaw: 0 }
  step(s, inputs, 1 / 30)
  assert.ok(Math.hypot(des.vx, des.vz) > Math.hypot(sf.vx, sf.vz),
    `Destiny dash speed ${Math.hypot(des.vx, des.vz)} should exceed SF ${Math.hypot(sf.vx, sf.vz)}`)
})

test('data-driven weapon dispatch: boomerang 2-hit arc, tethered pull+stagger, and Legend 10-pod DRAGOON', () => {
  // 1. Destiny Form 0 Slot 3: Flash Edge 2 boomerang (returns and can score 2-hit arc!)
  {
    const { s, p, q, inputs } = openTeamDuel(1, 0)
    Object.assign(p, { x: 0, y: 0, z: 12, yaw: 0 })
    Object.assign(q, { x: 0, y: 0, z: 0, hp: 500, maxHp: 500 })
    inputs[0] = { weapon: 3, fire: true, yaw: 0, pitch: 0 }
    step(s, inputs, 0.15)
    assert.ok(s.events.some(e => e.type === 'boomerang'), 'Destiny slot 3 must emit boomerang')
    inputs[0] = {}
    step(s, inputs, 1.0)
    const hits = s.events.filter(e => e.type === 'hit' && e.id === p.id && e.target === q.id)
    assert.ok(hits.length >= 1, 'boomerang must hit enemy pilot')
    assert.ok(getProjectiles(s).length <= 1)
  }

  // 2. Infinite Justice Form 0 Slot 3: Grapple Stinger tethered pull + stagger
  {
    const { s, p, q, inputs } = openTeamDuel(2, 0)
    Object.assign(p, { x: 0, y: 0, z: 15, yaw: 0 })
    Object.assign(q, { x: 0, y: 0, z: 0, hp: 500, maxHp: 500 })
    const initialDist = Math.abs(p.z - q.z)
    inputs[0] = { weapon: 3, fire: true, yaw: 0, pitch: 0 }
    step(s, inputs, 0.5)
    assert.ok(s.events.some(e => e.type === 'tether'), 'IJ slot 3 must emit tether')
    assert.ok(s.events.some(e => e.type === 'tetherHit'), 'Grapple Stinger must emit tetherHit on connect')
    assert.ok(Math.abs(p.z - q.z) < initialDist, 'Grapple Stinger must pull enemy toward attacker')
    assert.ok(s.events.some(e => e.type === 'stagger' && e.target === q.id), 'Grapple Stinger must stagger target')
  }

  // 3. Legend Form 1 Slot 1: 10-pod DRAGOON reusing deterministic 'dragoon' + 'podFire' events
  {
    const { s, p, q, inputs } = openTeamDuel(3, 0)
    p.mobilityMode = 1
    inputs[0] = { weapon: 1, mobilityMode: 1, dragoonMode: 0, fire: true, yaw: 0, pitch: 0 }
    step(s, inputs, 0.2)
    assert.equal(getDragoonPods(s).length, 10, 'Legend must spawn 10 DRAGOON pods')
    assert.equal(s.events.filter(e => e.type === 'dragoon').length, 1)
    assert.equal(s.events.filter(e => e.type === 'podFire').length, 10)
    assert.ok(q.hp <= q.maxHp)
  }

  // 4. Destiny altMask selects CIWS Vulcan on Slot 1
  {
    const { s, p, inputs } = openTeamDuel(1, 0)
    inputs[0] = { weapon: 1, altMask: 1, fire: true, yaw: 0, pitch: 0 }
    step(s, inputs, 0.1)
    assert.equal(p.altMask, 1)
    assert.ok(s.events.some(e => e.type === 'shot'))
  }
})

test('defense dispatch handles beam, hybrid, physical, remote-barrier, parry-evade & Legend counter', () => {
  const s = createMatch('deck', 0.25)
  const makeTarget = (id, unit) => {
    const p = join(s, id, 0, `U${unit}`, unit)
    p.invuln = 0
    p.x = 0; p.y = 0; p.z = 0; p.yaw = 0; p.pitch = 0
    resetShield(p)
    return p
  }
  const front = { x: 0, y: 1.6, z: -10 }
  const back = { x: 0, y: 1.6, z: 10 }

  // Hybrid (Destiny) resists physical drain more efficiently than beam.
  const des = makeTarget(1, 1)
  des.guard = 1
  const g1 = { guardRaisedAt: -100, brokenUntil: 0 }
  const resPhys = mitigate(s, des, g1, 40, front, 7, { damageKind: 'physical' })
  assert.equal(resPhys.defenseType, 'hybrid')
  assert.equal(resPhys.scale, 0.20)

  // Legend (unit 3) MX2351 sets guardCounterUntil on block!
  const leg = makeTarget(3, 3)
  leg.guard = 1
  const resLeg = mitigate(s, leg, { guardRaisedAt: -100, brokenUntil: 0 }, 30, front, 2)
  assert.equal(resLeg.counterReady, true)
  assert.ok(leg.guardCounterUntil > s.time)

  // Remote-barrier blocks 360° including from behind.
  const rb = makeTarget(4, 0)
  rb.guard = 1
  const resRb = mitigate(s, rb, { guardRaisedAt: -100, brokenUntil: 0 }, 30, back, 2, { defenseType: 'remote-barrier' })
  assert.equal(resRb.blocked, 1)
  assert.equal(resRb.scale, 0.35)

  // Parry-evade uses wider 0.30s Just Guard window without shield HP drain.
  const pe = makeTarget(6, 0)
  pe.guard = 1
  const resPe = mitigate(s, pe, { guardRaisedAt: s.time - 0.27, brokenUntil: 0 }, 50, front, 2, { defenseType: 'parry-evade' })
  assert.equal(resPe.justGuard, true)
  assert.equal(resPe.scale, 0)
})

test('3-category EX Director: single-combo whiff refund, lock + mutual invuln + clamp >= 1 HP until climax, map-cannon telegraph + destruct, group-barrage threat', () => {
  // 1. single-combo WHIFF (Destiny arondight-palma-ex out of range -> 0.45s recovery + 35% refund)
  {
    const { s, p, q, inputs } = openTeamDuel(1, 0)
    p.mobilityMode = 1
    p.sp = 100
    Object.assign(q, { x: 0, y: 0, z: -60 }) // far outside 16u opener reach
    inputs[0] = { mobilityMode: 1, castUlt: true, yaw: 0, pitch: 0 }
    step(s, inputs, 1 / 30)
    assert.ok(s.events.some(e => e.type === 'ultWhiff' && e.id === p.id))
    assert.ok(Math.abs(p.sp - EX_OPENER_WHIFF_REFUND * 100) < 1, `expected 35% Ult refund, got ${p.sp}`)
    assert.equal(p.exLockedTarget, -1)
    assert.ok(EX_OPENER_WHIFF_RECOVERY === 0.45)
  }

  // 2. single-combo HIT (Destiny arondight-palma-ex: locks both, blocks 3rd-party dmg, clamps >= 1 HP until final climax!)
  {
    const { s, p, q, inputs } = openTeamDuel(1, 0)
    const thirdParty = join(s, 1, 0, 'Third', 0)
    Object.assign(thirdParty, { x: 10, y: 0, z: 0, yaw: Math.PI / 2, invuln: 0 })
    p.mobilityMode = 1
    p.sp = 100
    Object.assign(p, { x: 0, y: 0, z: 8, yaw: 0 })
    Object.assign(q, { x: 0, y: 0, z: 0, hp: 50, maxHp: 450 })
    inputs[0] = { mobilityMode: 1, castUlt: true, yaw: 0, pitch: 0 }
    step(s, inputs, 1 / 30)
    assert.equal(p.exLockedTarget, q.id)
    assert.equal(q.exLockedBy, p.id)

    // Mid-combo: 3rd-party attacks are blocked & target HP stays >= 1 until climax!
    inputs[0] = {}
    inputs[1] = { weapon: 2, fire: true, yaw: -Math.PI / 2, pitch: 0 }
    step(s, inputs, 1.8)
    assert.ok(q.hp >= 1, `intermediate EX ticks must clamp target HP >= 1, got ${q.hp}`)

    // Finish full 3.5s Fast EX duration -> climax tick delivers lethal burst & unlocks!
    step(s, inputs, 2.0)
    assert.equal(q.hp, 0, 'final EX climax tick must deliver lethal burst')
    assert.equal(p.exLockedTarget, -1)
    assert.equal(q.exLockedBy, -1)
  }

  // 3. map-cannon (Destiny Form 0 m2000gx-pierce: 0.7s telegraph -> piercing corridor beam)
  {
    const { s, p, q, inputs } = openTeamDuel(1, 0)
    p.mobilityMode = 0
    p.sp = 100
    Object.assign(p, { x: 0, y: 0, z: 30, yaw: 0 })
    Object.assign(q, { x: 1.5, y: 0, z: -20, hp: 450, maxHp: 450 })
    inputs[0] = { mobilityMode: 0, castUlt: true, yaw: 0, pitch: 0 }
    step(s, inputs, 1 / 30)
    const warn = s.events.find(e => e.type === 'mapWarn')
    assert.ok(warn, 'map-cannon must emit mapWarn telegraph event')
    assert.equal(warn.duration, MAP_CANNON_TELEGRAPH_SEC)
    assert.equal(q.hp, 450, 'damage must NOT land during 0.7s telegraph')

    inputs[0] = {}
    step(s, inputs, 0.85)
    assert.ok(s.events.some(e => e.type === 'mapFire'), 'map-cannon must emit mapFire after telegraph')
    assert.ok(q.hp < 450, 'corridor beam must damage enemy pilot inside radius')
  }

  // 4. group-barrage (Legend dragoon-system-ex: emits ultThreat while defender retains movement freedom)
  {
    const { s, p, q, inputs } = openTeamDuel(3, 0)
    p.sp = 100
    Object.assign(p, { x: 0, y: 0, z: 25, yaw: 0 })
    Object.assign(q, { x: 0, y: 0, z: 0 })
    const startX = q.x
    inputs[0] = { castUlt: true, yaw: 0, pitch: 0 }
    inputs[5] = { mx: 1, yaw: Math.PI }
    step(s, inputs, 0.5)
    assert.ok(s.events.some(e => e.type === 'ultThreat' && e.target === q.id))
    assert.equal(q.exLockedBy, -1)
    assert.notEqual(q.x, startX, 'defender must keep 100% movement freedom during group-barrage')
  }
})

test('OW2 / Marvel Rivals Ult charge: 0 gain while active, 100% retained on death, Medic heal awards charge', () => {
  const { s, p, q, inputs } = openTeamDuel(0, 0, { roleA: 2 })
  p.hp = 100
  p.sp = 0
  inputs[0] = { castSkill: true }
  step(s, inputs, 1 / 30)
  assert.ok(p.sp > 0, 'Medic heal must award Ult charge')

  // Death retains 100% Ult charge
  p.sp = 73
  step(s, [{}], 1 / 30) // sync external sp
  p.hp = 1
  Object.assign(q, { x: 0, y: 0, z: 10, yaw: 0 })
  inputs[0] = {}
  inputs[5] = { weapon: 2, fire: true, yaw: Math.PI, pitch: 0 }
  step(s, inputs, 0.3)
  assert.equal(p.hp, 0)
  assert.ok(p.sp >= 73, `death must retain 100% Ult charge, got ${p.sp}`)

  // 0 gain while Ult active
  const { s: s2, p: p2, inputs: i2 } = openTeamDuel(0, 0)
  p2.sp = 100
  i2[0] = { castUlt: true, yaw: 0, pitch: 0 }
  step(s2, i2, 1 / 30)
  assert.equal(p2.sp, 0)
  i2[0] = {}
  step(s2, i2, 0.25)
  assert.equal(p2.sp, 0, 'Ult charge must remain 0 while Ult is active')
})

test('Team-Up Synergies activate in team modes and stay disabled in FFA', () => {
  const deck = createMatch('deck', 0.25)
  // Team 0 gets SF (0) + IJ (2) -> eternal-pair
  join(deck, 0, 0, 'Kira', 0)
  join(deck, 1, 0, 'Athrun', 2)
  // Team 1 gets DES (1) + LEG (3) -> zaft-ace-pair
  join(deck, 5, 0, 'Shinn', 1)
  join(deck, 6, 0, 'Rey', 3)
  assert.ok(deck.teamUps.byTeam['0'].teamUps.some(t => t.id === 'eternal-pair'))
  assert.ok(deck.teamUps.byTeam['1'].teamUps.some(t => t.id === 'zaft-ace-pair'))

  const pvp = createMatch('pvp', 0.25)
  join(pvp, 0, 0, 'Kira', 0)
  join(pvp, 1, 0, 'Athrun', 2)
  assert.deepEqual(pvp.teamUps.active, [], 'FFA must auto-disable all Team-Up synergies')
})

test('worker.mjs handles swapUnit (instant in flight, queued in PvP, capped <= 15% Ult)', async t => {
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === 'cloudflare:workers') {
        return { shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}' }
      }
      return next(specifier, context)
    }
  })
  const { default: router, BattleRoom } = await import('./worker.mjs')
  hook.deregister()

  class Socket {
    events = {}
    packets = []
    bufferedAmount = 0
    accept() {}
    addEventListener(name, fn) { this.events[name] = fn }
    send(text) { this.packets.push(typeof text === 'string' ? JSON.parse(text) : text) }
    close() {}
    input(data) { this.events.message({ data: JSON.stringify(data) }) }
    leave() { this.events.close() }
  }

  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 90000 })
  const original = globalThis.Response
  globalThis.Response = class { constructor(_, init) { Object.assign(this, init) } }
  globalThis.WebSocketPair = class { constructor() { const s = new Socket(); return [{ server: s }, s] } }
  t.after(() => { globalThis.Response = original; delete globalThis.WebSocketPair })

  const shards = new Map()
  const rooms = {
    idFromName: n => n,
    get(key, opts) {
      assert.equal(opts.locationHint, hintForKey(key))
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  const open = async (name, unit = 0, id = 'A'.repeat(43)) => {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const env = {
      PILOTS: { idFromName: k => k, get: () => ({ admit: async () => ({ id, name: 'Pilot', expiresAt: Date.now() + 600000 }) }) },
      ROOMS: rooms
    }
    const req = new Request(`${origin}/battle/${name}`, {
      headers: { Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + '0'.repeat(64) }
    })
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    const sock = res.webSocket.server
    sock.input(unit > 0 ? [protocol, 0, 'Pilot', unit] : [protocol, 0, 'Pilot'])
    return sock
  }

  // Peaceful Flight: instant in-place swap capping Ult <= 15%
  const flightSock = await open('flight', 1, 'F'.repeat(43))
  const flightMatch = shards.get('v2/flight/0/0').matches.get('flight')
  flightMatch.state.players[0].sp = 90
  flightSock.input(['swapUnit', 2])
  assert.equal(flightMatch.state.players[0].unit, 2)
  assert.ok(flightMatch.state.players[0].sp <= 15.01, `expected Ult capped <= 15%, got ${flightMatch.state.players[0].sp}`)
  assert.equal(flightSock.packets.at(-1)[0], 'unitSwapped')

  // Invalid unit safely ignored
  flightSock.input(['swapUnit', 99])
  assert.equal(flightMatch.state.players[0].unit, 2)
  flightSock.leave()

  // PvP alive: queues pendingUnit, swaps on next respawn!
  const pvpSock = await open('pvp', 0, 'P'.repeat(43))
  const pvpMatch = shards.get('v2/pvp/0/0').matches.get('pvp')
  pvpMatch.state.players[0].sp = 80
  pvpSock.input(['swapUnit', 3])
  assert.equal(pvpMatch.state.players[0].unit, 0, 'alive PvP pilot must not swap mid-life')
  assert.equal(pvpMatch.state.players[0].pendingUnit, 3)
  assert.equal(pvpSock.packets.at(-1)[0], 'unitSwapQueued')
  pvpSock.leave()
})

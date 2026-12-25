import {hintForKey} from './network-regions.mjs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {registerHooks} from 'node:module'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {decodeFrame, protocol} from './network-wire.mjs'
import {relayAt} from './relay.mjs'

// Exercise the actual Worker dispatch and room state with a controllable
// clock. Node's Response and WebSocket cannot terminate an HTTP 101 upgrade.
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return {shortCircuit: true, url: 'data:text/javascript,export class DurableObject {}'}
    }
    return next(specifier, context)
  }
})
const {default: router, BattleRoom, PilotAccounts} = await import('./worker.mjs')
hook.deregister()

class Socket {
  events = {}
  packets = []
  bufferedAmount = 0
  accept() {}
  addEventListener(name, fn) { this.events[name] = fn }
  send(text) { this.packets.push(JSON.parse(text)) }
  close(code, reason) { this.reason = reason }
  input(data) { this.events.message({data: JSON.stringify(data)}) }
  hello(name = 'Pilot') { this.input([protocol, 0, name]) }
  leave() { this.events.close() }
}

function harness(t) {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 50000})
  const original = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) { Object.assign(this, init) }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = original
    delete globalThis.WebSocketPair
  })
  const shards = new Map(), probes = []
  let next = 0
  const rooms = {
    idFromName: name => name,
    get(key, options) {
      assert.equal(options.locationHint, hintForKey(key))
      probes.push(key)
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  async function open(name = 'quick', callsign = 'Pilot', id, ttl = 600000) {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const serial = String(++next)
    const current = {id: id ?? serial.padStart(43, 'A'), name: callsign, expiresAt: Date.now()+ttl}
    const env = {
      PILOTS: {
        idFromName: key => key,
        get() {return {admit: async () => current}}
      },
      ROOMS: rooms
    }
    const request = new Request(origin + '/battle/' + name, {headers: {
      Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot='+serial.padStart(64,'0')
    }})
    const response = await router.fetch(request, env)
    assert.equal(response.status, 101)
    return response.webSocket.server
  }
  return {open, shards, probes, advance: ms => t.mock.timers.tick(ms)}
}

function invites(shard) {
  const keys = []
  for (let i = 0; keys.length < 3; i++) {
    const key = 'Flight' + String(i).padStart(6, '0')
    if (createHash('sha256').update(key).digest()[0] % 8 === shard) keys.push(key)
  }
  return keys
}

test('an old client gets the reload message before assignment and releases its hold', async t => {
  const {open, shards} = harness(t)
  const s = await open()
  s.input([protocol - 1, 0, 'Previous'])
  assert.deepEqual(s.packets, [['error', 'Invalid pilot or outdated client']])
  assert.equal(s.reason, 'Invalid pilot or outdated client')
  assert.equal(shards.get('v2/public/0').matches.size, 0)
})

test('invalid hand bits or a weapon outside the loadout cannot enter the simulation', async t => {
  const {open, shards} = harness(t)
  for (const [bits, weapon] of [[131072, 1], [64, 11], [128, 9.5], [256, 0]]) {
    const s = await open('relay')
    s.hello()
    s.input([1, 0, 0, 0, 0, bits, weapon])
    assert.equal(s.reason, 'Invalid command')
    assert.equal(shards.get('v2/relay/0').matches.size, 0)
  }
})

test('a pilot cannot submit building damage as a command or attach it to movement', async t => {
  const {open, advance} = harness(t)
  const witness = await open()
  witness.hello('Witness')
  for (const payload of [{damageChunks: [[1, 75]]}, [1, 0, 0, 0, 0, 0, 2, [1, 75]]]) {
    const invalid = await open()
    invalid.hello()
    invalid.input(payload)
    assert.equal(invalid.reason, 'Invalid command')
    advance(34)
    const snapshot = decodeFrame(witness.packets.at(-1)[1])
    assert.deepEqual(snapshot.damageChunks, [])
    assert(!snapshot.events.some(e => e.type === 'fracture'))
  }
  witness.leave()
})

const pools = [['quick', 'v2/public/0'], ['relay', 'v2/relay/0']]
for (const [room, key] of pools) for (const limit of ['time', 'score']) {
  test(room + ' seat is rechecked at hello after crossing the ' + limit + ' threshold', async t => {
    const {open, shards, advance} = harness(t)
    const first = await open(room)
    first.hello()
    const match = shards.get(key).matches.get(room)
    if (limit === 'time') Object.assign(match.state, {time: 149.99, remaining: 30.01})
    else Object.assign(match.state, {score: [89.99, 0], owner: 0})
    const late = await open(room)
    advance(34)
    late.hello()
    assert.deepEqual(late.packets, [['error', 'Match nearly over. Try again.']])
    assert.equal(match.slots.filter(Boolean).length, 1)
    assert.equal(match.sessions.size, 1)
    first.leave()
    assert.equal(shards.get(key).matches.size, 0)
  })
}

test('private shard capacity preserves exact invite isolation and reclaims abandoned holds', async t => {
  const {open, shards, probes, advance} = harness(t)
  const [a, b, c] = invites(5)
  const first = await open(a, 'Alpha')
  first.hello('Cannot impersonate')
  const pending = await open(b)
  const busy = await open(c)
  assert.deepEqual(busy.packets, [['error', 'Friend rooms are busy. Try again.']])
  assert.deepEqual(probes, ['invite/5', 'invite/5', 'invite/5'])
  const shard = shards.get('invite/5')
  assert.equal(shard.matches.size, 2)
  advance(5001)
  assert.equal(pending.reason, 'Join timed out')
  assert(!shard.matches.has(b))
  const second = await open(c, 'Bravo')
  second.hello('Bravo')
  assert.equal(shard.matches.get(a).state.players[0].name, 'Alpha')
  assert.equal(shard.matches.get(c).state.players[0].name, 'Bravo')
  const waiting = await open(a, 'Charlie')
  first.leave()
  assert.equal(shard.matches.get(a).state, null)
  waiting.hello('Charlie')
  assert.equal(shard.matches.get(a).state.players[0].name, 'Charlie')
  waiting.leave()
  second.leave()
  assert.equal(shard.matches.size, 0)
})

test('ten reservations can finish in reverse order even when both private rooms are occupied', async t => {
  const {open, shards} = harness(t)
  const [a,b] = invites(2)
  const other = await open(b)
  const seats = await Promise.all(Array.from({length: 10}, () => open(a)))
  for (const socket of seats.toReversed()) socket.hello()
  assert.equal(new Set(seats.map(s => s.packets[0][1])).size, 10)
  assert.deepEqual((await open(a)).packets, [['error', 'Room full']])
  for (const seat of seats) seat.leave()
  other.leave()
  assert.equal(shards.get('invite/2').matches.size, 0)
})

test('public matchmaking fills eight rooms and cannot overflow into the private pool', async t => {
  const {open, shards} = harness(t)
  const holds = []
  for (let i = 0; i < 80; i++) holds.push(await open())
  assert.deepEqual((await open()).packets, [['error', 'All matches are busy']])
  assert.equal(shards.size, 8)
  for (const hold of holds) hold.leave()
  for (const shard of shards.values()) assert.equal(shard.matches.size, 0)
})

test('relay fills four separate public rooms and does not consume a deck seat', async t => {
  const {open, shards} = harness(t)
  const holds = []
  for (let i = 0; i < 40; i++) holds.push(await open('relay'))
  assert.deepEqual((await open('relay')).packets, [['error', 'All matches are busy']])
  const deck = await open()
  assert.deepEqual([...shards.keys()], ['v2/relay/0', 'v2/relay/1', 'v2/relay/2', 'v2/relay/3', 'v2/public/0'])
  deck.hello()
  holds[0].hello()
  assert.equal(decodeFrame(deck.packets[1][1]).relay, undefined)
  assert.equal(decodeFrame(holds[0].packets[1][1]).relay, true)
  deck.leave()
  for (const hold of holds) hold.leave()
  for (const shard of shards.values()) assert.equal(shard.matches.size, 0)
})

test('a relay ending during the handshake releases the hold and stays in its own queue', async t => {
  const {open, shards, advance} = harness(t)
  const first = await open('relay')
  first.hello()
  const match = shards.get('v2/relay/0').matches.get('relay')
  const hold = await open('relay')
  Object.assign(match.state, {time: 179.99, remaining: .01, score: [61, 55]})
  const next = await open('relay')
  next.hello()
  assert.deepEqual([...shards.keys()], ['v2/relay/0', 'v2/relay/1'])
  advance(34)
  assert.deepEqual(hold.packets, [['error', 'Match nearly over. Try again.']])
  assert.equal(decodeFrame(first.packets.at(-1)[1]).winner, 0)
  assert.equal(shards.get('v2/relay/0').matches.size, 0)
  assert.equal(decodeFrame(next.packets.at(-1)[1]).relay, true)
  next.leave()
})

test('private relay and deck share the shard limit and retain separate matches', async t => {
  const {open, shards, advance} = harness(t)
  const sky = 'air-' + '1'.repeat(32)
  const bucket = createHash('sha256').update(sky).digest()[0] % 8
  const [a, b] = invites(bucket)
  const relay = await open(sky, 'Sky')
  relay.hello('Sky')
  const deck = await open(a, 'Deck')
  deck.hello('Deck')
  assert.deepEqual((await open(b)).packets, [['error', 'Friend rooms are busy. Try again.']])
  assert.equal(shards.size, 1)
  const shard = shards.get('invite/' + bucket)
  const match = shard.matches.get(sky)
  assert.equal(match.state.relay, true)
  assert.equal(shard.matches.get(a).state.relay, undefined)
  for (const boundary of [60, 120]) {
    Object.assign(match.state, {time: boundary - 1 / 60, owner: 0, capture: -1, score: [30, 20]})
    advance(17)
    const frame = decodeFrame(relay.packets.at(-1)[1])
    assert.equal(frame.relay, true)
    assert.equal(frame.time, boundary)
    assert.equal(frame.owner, -1)
    assert.equal(frame.capture, 0)
    assert.deepEqual(frame.score, [30, 20])
    const {index, opens, zone} = relayAt(frame.time)
    assert.equal(index, boundary / 60)
    assert.equal(opens, 6)
    const friend = await open(sky)
    friend.hello('Friend')
    const view = decodeFrame(friend.packets[1][1])
    assert.equal(view.relay, true)
    assert.equal(view.players[0].name, 'Sky')
    const p = view.players[friend.packets[0][1]]
    assert.equal(p.y + 1.6, zone.y)
    assert(Math.abs(p.yaw - Math.atan2(zone.x - p.x, p.z - zone.z)) < .001)
    friend.leave()
  }
  relay.leave()
  assert.equal(shard.matches.size, 1)
  const replacement = await open(b)
  replacement.hello()
  assert.equal(decodeFrame(replacement.packets[1][1]).relay, undefined)
  assert.equal(shard.matches.get(a).state.players[0].name, 'Deck')
  replacement.leave()
  deck.leave()
  assert.equal(shard.matches.size, 0)
})

test('bursty 60Hz input stays playable while a sustained flood loses its seat', async t => {
  const {open, advance} = harness(t)
  const s = await open()
  s.hello()
  const send = i => s.input([i, 0, 1, .001 * i, 0, i % 4, i % 4 + 1])
  for (let i = 1; i <= 350; i++) {
    advance(16)
    send(i)
  }
  assert.equal(s.reason, undefined)
  for (let i = 351; i <= 1200 && !s.reason; i++) {
    advance(10)
    send(i)
  }
  assert.equal(s.reason, 'Input limit exceeded')
})

test('an exact private invite can join overtime and a pending hold survives a round ending', async t => {
  const {open, shards, advance} = harness(t)
  const [invite] = invites(7)
  const first = await open(invite)
  first.hello('First')
  const shard = shards.get('invite/7')
  const match = shard.matches.get(invite)
  Object.assign(match.state, {time: 204.99, remaining: 0, overtime: true, score: [92,92]})
  const friend = await open(invite)
  friend.hello('Friend')
  assert.equal(friend.packets[0][0], 'ready')
  const pending = await open(invite, 'Next')
  advance(34)
  assert.equal(match.state, null)
  assert.equal(match.sessions.size, 1)
  assert.equal(shard.matches.size, 1)
  pending.hello('Next')
  assert.equal(match.state.time, 0)
  assert.equal(match.state.players[0].name, 'Next')
  pending.leave()
  assert.equal(shard.matches.size, 0)
})

test('late arrivals see damage without stale impacts and the same private link starts a clean rematch', async t => {
  const {open, shards, advance} = harness(t)
  const [room] = invites(6)
  const first = await open(room)
  first.hello('One')
  const match = shards.get('invite/6').matches.get(room)
  const read = (s, previous) => decodeFrame(s.packets.at(-1)[1], previous?.damageChunks)
  const initial = read(first)
  assert.deepEqual(initial.damageChunks, [])
  match.state.damageChunks = [[111, 20], [521, 15]]
  match.state.events.push({type: 'fracture', id: 0, target: 111, weapon: 5,
    amount: 20, blocked: 1, x: 0, y: 1, z: 2})
  advance(34)
  const changed = read(first, initial)
  assert.deepEqual(changed.damageChunks, match.state.damageChunks)
  assert(changed.events.some(e => e.type === 'fracture' && e.blocked === 1))
  const second = await open(room)
  second.hello('Two')
  const joined = read(second)
  assert.deepEqual(joined.damageChunks, changed.damageChunks)
  assert.deepEqual(joined.events, [])
  advance(34)
  assert.equal(read(first, changed).damageChunks, changed.damageChunks)
  assert.equal(read(second, joined).damageChunks, joined.damageChunks)
  match.state.damageChunks = [[111, 20], [200, 18], [521, 30]]
  advance(34)
  assert.deepEqual(read(first, changed).damageChunks, match.state.damageChunks)
  assert.deepEqual(read(second, joined).damageChunks, match.state.damageChunks)
  const pending = await open(room)
  first.leave()
  second.leave()
  pending.hello('Next')
  assert.deepEqual(read(pending).damageChunks, [])
  match.state.damageChunks = [[111, 20]]
  advance(34)
  assert.deepEqual(read(pending).damageChunks, [[111, 20]])
  pending.leave()
})

test('account identity, duplicate admission, session expiry and logout reach live rooms', async t => {
  const {open, shards, advance} = harness(t)
  const id = 'B'.repeat(43)
  const first = await open('relay', '砲手', id, 100)
  first.hello('Substituted')
  const shard = shards.get('v2/relay/0')
  const room = shard.matches.get('relay')
  assert.equal(room.state.players[0].name, '砲手')
  const duplicate = await open('relay', '砲手', id)
  assert.deepEqual(duplicate.packets, [['error', 'Already playing']])
  assert.equal(room.sessions.size, 1)
  advance(120)
  assert.equal(first.reason, 'Sign in again')
  const next = await open('relay', '砲手', id)
  next.hello()
  const session = shard.matches.get('relay').slots[0]
  shard.revoke(session.pilot.session)
  assert.equal(next.reason, 'Sign in again')
  assert.equal(shard.matches.size, 0)
})
const MATCH = 'air-' + 'a'.repeat(32)

test('fast client auto-joins, ignores first matching legacy hello, keeps server name, and acks input', async (t) => {
  const { open, advance } = harness(t)
  const sock = await open(`${MATCH}?v=3&role=1`, 'Ace')

  assert.equal(sock.packets.length, 2)
  assert.equal(sock.packets[0][0], 'ready')
  const id = sock.packets[0][1]
  assert.ok(Number.isInteger(id))
  assert.equal(sock.packets[1][0], 0)
  assert.equal(sock.packets[1][1][8][id][2], 1)
  assert.equal(sock.packets[1][1][8][id][3], 'Ace')
  assert.equal(sock.reason, undefined)

  sock.input([protocol, 1, 'Untrusted'])
  assert.equal(sock.reason, undefined)
  assert.equal(sock.packets.length, 2)

  sock.input([1, 0, 0, 0, 0, 0, 2])
  advance(34)

  const last = sock.packets.at(-1)
  assert.equal(last[0], 1)
  assert.equal(last[1][8][id][2], 1)
  assert.equal(last[1][8][id][3], 'Ace')
  assert.equal(sock.reason, undefined)
})

test('fast client closes on second legacy hello echo', async (t) => {
  const { open } = harness(t)
  const sock = await open(`${MATCH}?v=3&role=1`, 'Echo')

  assert.equal(sock.packets.length, 2)
  sock.input([protocol, 1, 'Untrusted'])
  assert.equal(sock.reason, undefined)

  sock.input([protocol, 1, 'Untrusted'])
  assert.equal(sock.reason, 'Invalid command')
})

test('fast client closes on legacy hello role mismatch', async (t) => {
  const { open } = harness(t)
  const sock = await open(`${MATCH}?v=3&role=1`, 'Mismatch')

  assert.equal(sock.packets.length, 2)
  sock.input([protocol, 0, 'Untrusted'])
  assert.equal(sock.reason, 'Invalid command')
})

test('legacy client without query waits for hello', async (t) => {
  const { open } = harness(t)
  const sock = await open(MATCH, 'Legacy')

  assert.equal(sock.packets.length, 0)
  assert.equal(sock.reason, undefined)

  sock.hello()
  assert.equal(sock.packets.length, 2)
  assert.equal(sock.packets[0][0], 'ready')
  const id = sock.packets[0][1]
  assert.ok(Number.isInteger(id))
  assert.equal(sock.packets[1][0], 0)
  assert.equal(sock.packets[1][1][8][id][2], 0)
  assert.equal(sock.packets[1][1][8][id][3], 'Legacy')
})

test('duplicate account with same 43-char ID yields Already playing', async (t) => {
  const { open } = harness(t)
  const accountId = 'u'.repeat(43)

  const first = await open(`${MATCH}?v=3&role=1`, 'First', accountId)
  assert.equal(first.packets[0][0], 'ready')

  const dup = await open(`${MATCH}?v=3&role=1`, 'Second', accountId)
  assert.deepEqual(dup.packets[0], ['error', 'Already playing'])
  assert.equal(first.reason, undefined)
})

test('revoked fast socket cannot rejoin by delayed hello', async (t) => {
  const { open, shards } = harness(t)
  const sock = await open(`${MATCH}?v=3&role=1`, 'Revoked')

  assert.equal(sock.packets[0][0], 'ready')
  const id = sock.packets[0][1]
  const room = shards.values().next().value
  const knownDigest = room.matches.get(MATCH).slots[id].pilot.session
  assert.ok(knownDigest)

  room.revoke(knownDigest)
  assert.ok(typeof sock.reason === 'string' && sock.reason.length > 0)
  const packetsAfterRevoke = sock.packets.length

  sock.input([protocol, 1, 'Revoked'])
  assert.equal(sock.packets.length, packetsAfterRevoke)
  assert.ok(!room.matches.get(MATCH)?.slots?.[id])
})

test('shared flight keeps real seats, late breaches and region-local overflow', async t => {
  const {open, shards, advance} = harness(t)
  const enter = async name => {
    const peer = await open('flight', name)
    peer.hello()
    return peer
  }
  const first = await enter('Lead')
  const match = shards.get('v2/flight/0/0').matches.get('flight')
  const snapshot = peer => decodeFrame(peer.packets.at(-1)[1])
  assert.equal(snapshot(first).shared, true)
  assert.deepEqual(snapshot(first).players.filter(p => !p.vacant).map(p => p.name), ['Lead'])
  const second = await enter('Wing')
  assert.equal(second.packets[0][1], 1)
  const s = match.state
  s.time = 300
  Object.assign(s.players[0], { x: -151, y: 17.4, z: 90, yaw: Math.PI, invuln: 0 })
  Object.assign(s.players[1], { x: -151, y: 17.4, z: 98, yaw: Math.PI, invuln: 0 })
  for (let i = 0; i < 180; i++) {
    if (i % 5 === 0) first.input([i+1, 0, 0, Math.PI, 0, 3, 2])
    advance(34)
  }
  assert.equal(s.winner, null)
  assert.equal(s.players[1].hp, s.players[1].maxHp)
  assert.equal(s.players[0].target, -1)
  for (const peer of [first, second]) {
    const events = peer.packets.slice(1).flatMap(([, body]) => body[9])
    assert.equal(events.filter(e => e[0] === 'fracture' && !e[10]).length, 2)
    assert(!events.some(e => e[0] === 'hit' || e[0] === 'spawn'))
  }
  assert(s.damageChunks.length > 0)
  first.leave()
  advance(34)
  assert(snapshot(second).players[0].vacant)
  const late = await enter('Late')
  assert.equal(late.packets[0][1], 0)
  assert.deepEqual(snapshot(late).damageChunks, s.damageChunks)
  assert.deepEqual(snapshot(late).events, [])
  for (let i = 2; i < 20; i++) await enter('Pilot ' + i)
  assert.equal((await open('flight')).packets[0][0], 'error')
  assert.deepEqual([...shards.keys()], ['v2/flight/0/0', 'v2/flight/1/0'])
})

test('60 Hz flight sends binary snapshots and private receipts alongside legacy command clients', async t => {
  const {encodeBinaryCommand,flightPacket}=await import('./network-wire.mjs')
  const {open,advance,shards}=harness(t)
  for(const mode of ['flight','pvp']){
    const sockets=[]
    for(let i=0;i<10;i++){
      const peer=await open(mode,'Pilot '+i)
      peer.hello()
      sockets.push(peer)
    }
    const room=shards.get('v2/'+mode+'/0/0').matches.get(mode)
    const actor=sockets[9], witness=sockets[8]
    const packed=[]
    actor.send=wire=>packed.push(wire)
    Object.assign(room.state.players[9],{x:-151,y:17.4,z:90,yaw:Math.PI})
    actor.events.message({data:encodeBinaryCommand([1,0,0,Math.PI,0,1,2])})
    advance(17)
    const {ack,marks,frame}=flightPacket(packed[0])
    assert.equal(ack,1)
    assert.deepEqual(marks,[1])
    assert.equal(frame.shared,true)
    assert.equal(frame.pvp,mode==='pvp')
    assert.equal(frame.players[9].name,'Pilot 9')
    // Step ~18 frames @ 60Hz so the 200 u/s Weapon 2 projectile crosses 30.18u and breaches the IFC facade.
    let accDamage = frame.damageChunks
    for (let f = 0; f < 18; f++) {
      advance(17)
      accDamage = flightPacket(packed.at(-1), accDamage).frame.damageChunks
    }
    let obsDamage = []
    for (let i = 1; i < witness.packets.length; i++) {
      obsDamage = decodeFrame(witness.packets[i][1], obsDamage).damageChunks
    }
    assert.deepEqual(accDamage, obsDamage)
    assert(accDamage.length)
    assert.equal(witness.packets.at(-1).length,2)
    witness.leave()
    advance(17)
    assert(flightPacket(packed.at(-1),accDamage).frame.players[8].vacant)
    for(const peer of sockets)peer.leave()
    assert.equal(room.state,null)
  }
})

test('BattleRoom GM RPCs snapshot players, broadcast notices, kick, reset damage, and drain', async t => {
  const {open, shards, advance} = harness(t)
  const p1 = await open('flight', 'Lead', 'L'.repeat(43))
  const p2 = await open('flight', 'Wing', 'W'.repeat(43))
  p1.hello()
  p2.hello()
  const shard = shards.get('v2/flight/0/0')
  const room = shard.matches.get('flight')
  room.state.damageChunks = [[111, 20], [521, 15]]

  const snap = shard.gmSnapshot()
  assert.equal(snap.matches.length, 1)
  assert.equal(snap.matches[0].occupied, 2)
  assert.equal(snap.matches[0].damagedChunks, 2)
  assert.deepEqual(snap.matches[0].players.map(p => p.name).sort(), ['Lead', 'Wing'])

  assert.equal(shard.gmBroadcast('Maintenance in 5m').delivered, 2)
  assert.deepEqual(p1.packets.at(-1), ['notice', 'Maintenance in 5m'])

  assert.deepEqual(shard.gmResetWorld('flight'), {ok: true, room: 'flight'})
  assert.deepEqual(room.state.damageChunks, [])

  assert.deepEqual(shard.gmKick('W'.repeat(43), 'Rule violation'), {kicked: 1})
  assert.equal(p2.reason, 'Rule violation')
  assert.equal(shard.gmSnapshot().matches[0].occupied, 1)

  advance(17)
  assert.deepEqual(shard.gmDrain('flight', 'Patching'), {dropped: 1})
  assert.equal(p1.reason, 'Patching')
  assert.equal(shard.matches.size, 0)
})

test('Worker catches transient DO/asset/route exceptions without throwing scriptThrewException', async t => {
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const cookie = '__Host-Pilot=' + 'a'.repeat(64)

  // 1. /auth/google/start catches rejected DO checkRate (regression for missing await in auth.mjs)
  const envGoogleErr = {
    GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'csec-1234',
    PILOTS: {
      idFromName: k => k,
      get: () => ({checkRate: async () => { throw new Error('Network connection lost.') }})
    }
  }
  const googleRes = await router.fetch(new Request(origin + '/auth/google/start'), envGoogleErr)
  assert.equal(googleRes.status, 303)
  assert.equal(googleRes.headers.get('Location'), '/play#auth_error=unavailable')

  // 2. /auth/session retries once on fresh DO stub after transient Network connection lost
  let sessionCalls = 0
  const envSessionRetry = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        session: async () => {
          sessionCalls += 1
          if (sessionCalls === 1) throw new Error('Network connection lost.')
          return {pilot: {name: 'Kira'}, expiresAt: Date.now() + 60000, renewed: false}
        }
      })
    }
  }
  const sessRes = await router.fetch(new Request(origin + '/auth/session', {headers: {Cookie: cookie}}), envSessionRetry)
  assert.equal(sessRes.status, 200)
  assert.equal(sessionCalls, 2)
  assert.equal((await sessRes.json()).pilot.name, 'Kira')

  // 2b. /auth/login/options retries once on fresh DO stub after transient Network connection lost
  let optCalls = 0
  const envOptRetry = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({
        begin: async () => {
          optCalls += 1
          if (optCalls === 1) throw new Error('Network connection lost.')
          return {options: {challenge: 'abc'}, flow: 'f'.repeat(64)}
        }
      })
    }
  }
  const optRes = await router.fetch(new Request(origin + '/auth/login/options', {
    method: 'POST',
    headers: {Origin: origin, 'Content-Type': 'application/json'},
    body: '{}'
  }), envOptRetry)
  assert.equal(optRes.status, 200)
  assert.equal(optCalls, 2)

  // 3. /battle/probe catches DO fetch error and returns 503 instead of throwing
  const envProbeErr = {
    ROOMS: {
      idFromName: k => k,
      get: () => ({fetch: async () => { throw new Error('Network connection lost.') }})
    }
  }
  const probeRes = await router.fetch(new Request(origin + '/battle/probe?r=apac'), envProbeErr)
  assert.equal(probeRes.status, 503)

  // 4. ASSETS.fetch error returns 503 instead of throwing
  const envAssetsErr = {
    ASSETS: {fetch: async () => { throw new Error('Transient asset failure') }}
  }
  const assetRes = await router.fetch(new Request(origin + '/play'), envAssetsErr)
  assert.equal(assetRes.status, 503)

  // 5. Public room route fails over to second healthy shard when first shard DO throws
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })
  const triedShards = []
  const healthyShard = new BattleRoom()
  const envFailover = {
    PILOTS: {
      idFromName: k => k,
      get: () => ({admit: async () => ({id: 'Z'.repeat(43), name: 'Ace', expiresAt: Date.now() + 60000})})
    },
    ROOMS: {
      idFromName: k => k,
      get(key) {
        triedShards.push(key)
        if (triedShards.length === 1) {
          return {fetch: async () => { throw new Error('Network connection lost.') }}
        }
        return healthyShard
      }
    }
  }
  const wsRes = await router.fetch(new Request(origin + '/battle/flight', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: cookie}
  }), envFailover)
  assert.equal(wsRes.status, 101)
  assert.equal(triedShards.length, 2)
  wsRes.webSocket.server.leave()
})

test('Full-stack guest lifecycle: POST /auth/guest -> BattleRoom /battle/pvp & /battle/flight 101 -> 5v5/profile 401 -> logout revokes live room', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 1_700_000_000_000})
  const origResponse = globalThis.Response
  globalThis.Response = class extends origResponse {
    constructor(body, init) {
      if (init?.status === 101) {
        super(null, {status: 200})
        Object.defineProperty(this, 'status', {value: 101})
        this.webSocket = init.webSocket
        return
      }
      super(body, init)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  const sqlDb = new DatabaseSync(':memory:')
  const kvMap = new Map()
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
    sqlDb.close()
  })

  const shards = new Map()
  const roomsNs = {
    idFromName: key => key,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  const storage = {
    kv: {
      get: k => kvMap.get(k),
      put: (k, v) => kvMap.set(k, v)
    },
    sql: {
      exec(text, ...args) {
        if (text.startsWith('CREATE TABLE') || text.startsWith('ALTER TABLE')) return sqlDb.exec(text)
        const result = sqlDb.prepare(text).all(...args)
        return {toArray: () => result}
      }
    },
    transactionSync(fn) {
      sqlDb.exec('BEGIN')
      try {
        const res = fn()
        sqlDb.exec('COMMIT')
        return res
      } catch (e) {
        sqlDb.exec('ROLLBACK')
        throw e
      }
    }
  }
  const env = {ROOMS: roomsNs}
  const accounts = new PilotAccounts({storage}, env)
  accounts.env = env
  env.PILOTS = {idFromName: k => k, get: () => accounts}

  const origin = 'https://sd-gundam-studio.tomtang3.ai'

  // 1. Mint guest via POST /auth/guest
  const guestRes = await router.fetch(new Request(origin + '/auth/guest', {
    method: 'POST',
    body: '{}',
    headers: {Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.10'}
  }), env)
  assert.equal(guestRes.status, 200)
  const guestJson = await guestRes.json()
  assert.equal(guestJson.pilot.guest, true)
  assert.match(guestJson.pilot.name, /^Guest \d{4}$/)
  const guestCookiePair = guestRes.headers.get('Set-Cookie').split(';')[0]
  assert.match(guestCookiePair, /^__Host-Pilot-Guest=[0-9a-f]{64}$/)

  // 2. Connect to public /battle/pvp AND /battle/flight as guest -> 101 & receives ready
  const pvpRes = await router.fetch(new Request(origin + '/battle/pvp?v=3&role=0&ow=1', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: guestCookiePair}
  }), env)
  assert.equal(pvpRes.status, 101)
  const pvpSock = pvpRes.webSocket.server
  assert.ok(pvpSock.packets.find(p => Array.isArray(p) && p[0] === 'ready'))
  pvpSock.leave()

  const wsRes = await router.fetch(new Request(origin + '/battle/flight?v=3&role=0&ow=1', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: guestCookiePair}
  }), env)
  assert.equal(wsRes.status, 101)
  const sock = wsRes.webSocket.server
  const ready = sock.packets.find(p => Array.isArray(p) && p[0] === 'ready')
  assert.ok(ready)
  assert.equal(ready[6]?.followCode ?? null, null)

  // 3. Guest rejected on 5v5 (/battle/clash) and /auth/profile
  const clashRes = await router.fetch(new Request(origin + '/battle/clash?v=3&role=0', {
    headers: {Origin: origin, Upgrade: 'websocket', Cookie: guestCookiePair}
  }), env)
  assert.equal(clashRes.status, 401)
  const profRes = await router.fetch(new Request(origin + '/auth/profile', {
    method: 'POST',
    body: JSON.stringify({name: 'Attempt'}),
    headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: guestCookiePair}
  }), env)
  assert.equal(profRes.status, 401)

  // 4. Logout revokes guest session AND kicks live room connection
  const outRes = await router.fetch(new Request(origin + '/auth/logout', {
    method: 'POST',
    body: '{}',
    headers: {Origin: origin, 'Content-Type': 'application/json', Cookie: guestCookiePair}
  }), env)
  assert.equal(outRes.status, 200)
  assert.equal(sock.reason, 'Sign in again')

  // 5. After logout, same guest cookie is rejected on /battle/pvp and /battle/flight
  for (const path of ['/battle/pvp?v=3&role=0&ow=1', '/battle/flight?v=3&role=0&ow=1']) {
    const afterOut = await router.fetch(new Request(origin + path, {
      headers: {Origin: origin, Upgrade: 'websocket', Cookie: guestCookiePair}
    }), env)
    assert.equal(afterOut.status, 401)
  }
})

test('BattleRoom captures cf.country + colo fallback, replicates per-pilot ping/shield, and broadcasts rate-limited chat & OW emotes', async t => {
  const {EMOTE_IDS} = await import('./network-wire.mjs')
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 100000})
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })

  const shards = new Map()
  let next = 0
  const rooms = {
    idFromName: name => name,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  async function joinRoom(path, callsign, cf) {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const serial = String(++next)
    const pilot = {id: serial.padStart(43, 'S'), name: callsign, expiresAt: Date.now() + 600000}
    const env = {
      PILOTS: {idFromName: k => k, get: () => ({admit: async () => pilot})},
      ROOMS: rooms
    }
    const req = new Request(origin + '/battle/' + path, {
      headers: {Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + serial.padStart(64, 'a')}
    })
    if (cf) Object.defineProperty(req, 'cf', {value: cf})
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    return res.webSocket.server
  }

  // 1. Country capture: JP via cf.country, TW via cf.colo fallback (TPE), HK default when missing
  const room = 'air-' + 'd'.repeat(32)
  const jp = await joinRoom(`${room}?v=3&role=0`, 'Amuro', {country: 'jp', colo: 'NRT'})
  const tw = await joinRoom(`${room}?v=3&role=1`, 'Kira', {country: 'XX', colo: 'TPE'})
  const hk = await joinRoom(`${room}?v=3&role=2`, 'Athrun', null)

  assert.equal(jp.packets[0][0], 'ready')
  assert.equal(jp.packets[0][4].country, 'JP')
  assert.equal(tw.packets[0][4].country, 'TW')
  assert.equal(hk.packets[0][4].country, 'HK')
  // Late joiner ready meta carries existing pilots' country entries
  const hkReadyRoster = hk.packets[0][4].roster
  assert.deepEqual(
    hkReadyRoster.map(r => [r[0], r[1]]).sort((a, b) => a[0] - b[0]),
    [[jp.packets[0][1], 'JP'], [tw.packets[0][1], 'TW'], [hk.packets[0][1], 'HK']].sort((a, b) => a[0] - b[0])
  )

  // 2. Live per-pilot ping via ['ping', ts, rttMs] & ['rtt', ms] + clamping 0..9999 + shield sync
  jp.input(['ping', 1234, 42.6])
  assert.deepEqual(jp.packets.find(p => p[0] === 'pong'), ['pong', 1234])
  tw.input(['rtt', 15000]) // clamps to 9999
  hk.input(['rtt', -5]) // clamps to 0
  t.mock.timers.tick(1600)
  const rosterPkt = jp.packets.filter(p => p[0] === 'roster').at(-1)
  assert.ok(rosterPkt)
  const byId = new Map(rosterPkt[1].map(r => [r[0], r]))
  assert.equal(byId.get(jp.packets[0][1])[2], 43)
  assert.equal(byId.get(tw.packets[0][1])[2], 9999)
  assert.equal(byId.get(hk.packets[0][1])[2], 0)

  // Passive shield toggle (F) replicates to social peers
  jp.input(['shield', 3])
  const shieldRoster = tw.packets.filter(p => p[0] === 'roster').at(-1)
  const jpRow = shieldRoster[1].find(r => r[0] === jp.packets[0][1])
  assert.equal(jpRow[3], 3)

  // 3. Room-scoped text chat: tuple + object format, sanitization, 160-char cap, empty drop, 4-burst/1.5s rate limit
  jp.input(['chat', '  Hello\nWorld\u0007\u202e!  '])
  tw.input({type: 'chat', text: 'A'.repeat(210)})
  hk.input(['chat', '   \n\t\u0000  ']) // empty after sanitize -> dropped
  const jpChats = jp.packets.filter(p => p[0] === 'chat').map(p => p[1])
  const twChats = tw.packets.filter(p => p[0] === 'chat').map(p => p[1])
  assert.equal(jpChats.length, 2)
  assert.equal(twChats.length, 2)
  assert.equal(jpChats[0].name, 'Amuro')
  assert.equal(jpChats[0].country, 'JP')
  assert.equal(jpChats[0].text, 'Hello World!')
  assert.equal(jpChats[0].kind, 'chat')
  assert.equal(jpChats[1].text.length, 160)
  assert.equal(jpChats[1].country, 'TW')

  // Rate limit: 4-burst total (jp already sent 1 -> 3 more succeed, 5th drops without disconnecting!)
  jp.input(['chat', 'msg 2'])
  jp.input(['chat', 'msg 3'])
  jp.input(['chat', 'msg 4'])
  jp.input(['chat', 'msg 5 dropped'])
  assert.equal(jp.reason, undefined)
  assert.equal(tw.packets.filter(p => p[0] === 'chat' && p[1].name === 'Amuro').length, 4)
  // After 1.5s refill, 1 more succeeds
  t.mock.timers.tick(1550)
  jp.input(['chat', 'msg after refill'])
  assert.equal(tw.packets.filter(p => p[0] === 'chat' && p[1].name === 'Amuro').length, 5)

  // 4. OW Comm/Action Wheel emotes: allowlist validation, ultPct extra, rate limit, late-joiner handoff
  jp.input(['emote', 'not-allowed'])
  assert.equal(tw.packets.filter(p => p[0] === 'emote').length, 0)
  jp.input(['emote', 'hello'])
  tw.input({type: 'emote', emoteId: 'ult', extra: {ultPct: 87}})
  const emotes = hk.packets.filter(p => p[0] === 'emote').map(p => p[1])
  assert.equal(emotes.length, 2)
  assert.equal(emotes[0].emoteId, 'hello')
  assert.equal(emotes[0].country, 'JP')
  assert.equal(emotes[1].emoteId, 'ult')
  assert.deepEqual(emotes[1].extra, {ultPct: 87})
  assert.equal(EMOTE_IDS.length, 8)

  // Late joiner receives active emote + remaining ms in ready roster
  const late = await joinRoom(`${room}?v=3&role=0`, 'Lacus', {country: 'SG'})
  const lateRoster = late.packets[0][4].roster
  const lateJp = lateRoster.find(r => r[0] === jp.packets[0][1])
  assert.equal(lateJp[4], 'hello')
  assert.ok(lateJp[5] > 0 && lateJp[5] <= 2800)
  // Opt late joiner into social updates before asserting broadcast delivery
  late.input(['ping', 1235])

  // Rate limit on emotes (4 burst / 1.5s refill)
  hk.input(['emote', 'hello'])
  hk.input(['emote', 'thanks'])
  hk.input(['emote', 'understood'])
  hk.input(['emote', 'gg'])
  hk.input(['emote', 'salute']) // 5th burst dropped
  assert.equal(hk.reason, undefined)
  assert.equal(late.packets.filter(p => p[0] === 'emote' && p[1].name === 'Athrun').length, 4)

  // Verify gmSnapshot exposes country & ping
  const shard = [...shards.values()][0]
  const snap = shard.gmSnapshot()
  const snapJp = snap.matches[0].players.find(p => p.name === 'Amuro')
  assert.equal(snapJp.country, 'JP')
  assert.equal(snapJp.ping, 43)

  for (const s of [jp, tw, hk, late]) s.leave()
})

test('net.mjs hydrates player country, ping (null for bots), passiveShield, emote timing, and chat/emote APIs', async t => {
  const {connect} = await import('./net.mjs')
  const {createMatch, join} = await import('./sim.mjs')
  const {encodeFrame} = await import('./network-wire.mjs')
  let now = 1000, socket
  const sent = [], frames = [], chats = [], emotes = []
  const originals = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://example.org')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send(data) { sent.push(JSON.parse(data)) }
    close() { this.readyState = 3 }
    receive(value) { this.onmessage({data: JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = 'b'.repeat(32)
  const pending = connect({
    room: 'relay',
    binding,
    onFrame: f => frames.push(f),
    onChat: m => chats.push(m),
    onEmote: m => emotes.push(m)
  })
  socket.onopen()
  sent.length = 0
  socket.receive(['ready', 0, 'HKG', binding, {country: 'HK', roster: [[0, 'HK', 24, 0], [5, 'JP', 58, 3]]}])
  const api = await pending
  t.after(api.close)
  assert.equal(api.country(), 'HK')

  // sendChat, sendEmote, sendShield validation & wire format
  assert.equal(api.sendChat('  GG!  '), true)
  assert.equal(api.sendChat('   '), false)
  assert.equal(api.sendEmote('hello'), true)
  assert.equal(api.sendEmote('ult', {ultPct: 91}), true)
  assert.equal(api.sendEmote('invalid'), false)
  assert.equal(api.sendShield(3), true)
  assert.deepEqual(sent, [
    ['chat', 'GG!'],
    ['emote', 'hello'],
    ['emote', 'ult', {ultPct: 91}],
    ['shield', 3]
  ])

  // Incoming chat + emote + pong
  socket.receive(['chat', {id: 'c-1', pilotId: 5, name: 'Amuro', country: 'JP', team: 1, text: 'Hi!', ts: 1000, kind: 'chat'}])
  assert.equal(chats.length, 1)
  assert.equal(chats[0].text, 'Hi!')
  now = 1050
  socket.receive(['emote', {pilotId: 5, name: 'Amuro', country: 'JP', team: 1, emoteId: 'salute', extra: null, ts: 1050, durationMs: 2800}])
  assert.equal(emotes.length, 1)

  // Frame hydration: human players get country/ping/passiveShield/emote, bots get null country & ping
  const state = createMatch('relay')
  join(state, 0, 0, 'Self')
  join(state, 5, 0, 'Amuro')
  state.players[0].autoHealing = true
  now = 1550
  socket.receive([0, JSON.parse(encodeFrame(state))])
  const f = frames.at(-1)
  assert.equal(f.players[0].country, 'HK')
  assert.equal(f.players[0].ping, 24)
  assert.equal(f.players[0].passiveShield, 3)
  assert.equal(f.players[0].autoHealing, true)
  assert.equal(f.players[5].country, 'JP')
  assert.equal(f.players[5].ping, 58)
  assert.equal(f.players[5].passiveShield, 3)
  assert.equal(f.players[5].emote, 'salute')
  assert.equal(f.players[5].emoteUntil, 3850)
  assert.ok(Math.abs(f.players[5].emoteElapsed - 0.5) < 0.01)
  // Bot seat 1 has null country & ping
  assert.equal(f.players[1].bot, true)
  assert.equal(f.players[1].country, null)
  assert.equal(f.players[1].ping, null)

  // After emote expires (now > 3850), emote clears cleanly
  now = 4000
  socket.receive([0, JSON.parse(encodeFrame(state))])
  assert.equal(frames.at(-1).players[5].emote, null)
  assert.equal(frames.at(-1).players[5].emoteUntil, 0)
  assert.equal(frames.at(-1).players[5].emoteElapsed, 0)
})

test('client-supplied X-Pilot-Country header cannot spoof country when cf.country is absent, XX, or T1', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 200000})
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })

  const shards = new Map()
  let next = 0
  const rooms = {
    idFromName: name => name,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  async function connectSpoofed(room, cf, spoofHeader = 'JP') {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const serial = String(++next)
    const pilot = {id: serial.padStart(43, 'X'), name: 'Spoof' + serial, expiresAt: Date.now() + 600000}
    const env = {
      PILOTS: {idFromName: k => k, get: () => ({admit: async () => pilot})},
      ROOMS: rooms
    }
    const req = new Request(origin + '/battle/' + room + '?v=3&role=0', {
      headers: {
        Origin: origin,
        Upgrade: 'websocket',
        Cookie: '__Host-Pilot=' + serial.padStart(64, 'c'),
        'X-Pilot-Country': spoofHeader
      }
    })
    if (cf) Object.defineProperty(req, 'cf', {value: cf})
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    return res.webSocket.server
  }

  const room = 'air-' + 'e'.repeat(32)
  // 1. Missing cf -> ignores spoofed X-Pilot-Country: JP, defaults to HK
  const noCf = await connectSpoofed(room, null, 'JP')
  assert.equal(noCf.packets[0][4].country, 'HK')
  // 2. cf.country = 'XX' with colo 'TPE' -> ignores spoofed JP, falls back to TW via colo
  const xxTpe = await connectSpoofed(room, {country: 'XX', colo: 'TPE'}, 'JP')
  assert.equal(xxTpe.packets[0][4].country, 'TW')
  // 3. cf.country = 'T1' (Tor) with no colo -> ignores spoofed US, defaults to HK
  const tor = await connectSpoofed(room, {country: 'T1'}, 'US')
  assert.equal(tor.packets[0][4].country, 'HK')
  // 4. Valid cf.country = 'SG' -> uses trusted SG, ignoring spoofed JP
  const validSg = await connectSpoofed(room, {country: 'SG', colo: 'SIN'}, 'JP')
  assert.equal(validSg.packets[0][4].country, 'SG')

  for (const s of [noCf, xxTpe, tor, validSg]) s.leave()
})

test('BattleRoom broadcasts structured room-state events to social peers without spamming legacy sockets or drains', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 300000})
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new Socket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })

  const shards = new Map()
  let next = 0
  const rooms = {
    idFromName: name => name,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  async function joinRoom(path, name, cf, accountId) {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const serial = String(++next)
    const id = accountId || serial.padStart(43, 'E')
    const pilot = {id, name, expiresAt: Date.now() + 600000}
    const env = {
      PILOTS: {idFromName: k => k, get: () => ({admit: async () => pilot})},
      ROOMS: rooms
    }
    const req = new Request(origin + '/battle/' + path, {
      headers: {Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + serial.padStart(64, 'e')}
    })
    if (cf) Object.defineProperty(req, 'cf', {value: cf})
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    return res.webSocket.server
  }

  const eventsOf = sock => sock.packets.filter(p => Array.isArray(p) && p[0] === 'chat' && p[1]?.kind === 'system').map(p => p[1])

  const room = 'air-' + 'f'.repeat(32)
  // Legacy non-social socket stays completely silent on room events
  const legacy = await joinRoom(`${room}?v=3&role=0`, 'Legacy', {country: 'HK'})
  // Social host opts in via ping
  const host = await joinRoom(`${room}?v=3&role=0`, 'Amuro', {country: 'JP'})
  host.input(['ping', 100])
  assert.equal(eventsOf(host).length, 0)

  // Joining pilot triggers 'join' on social host, NOT on joining pilot or legacy socket
  const kira = await joinRoom(`${room}?v=3&role=1`, 'Kira', {country: 'TW'})
  kira.input(['ping', 101])
  assert.equal(eventsOf(kira).length, 0)
  assert.equal(eventsOf(legacy).length, 0)
  const hostJoins = eventsOf(host)
  assert.equal(hostJoins.length, 1)
  assert.equal(hostJoins[0].event, 'join')
  assert.equal(hostJoins[0].name, 'Kira')
  assert.equal(hostJoins[0].country, 'TW')
  assert.equal(hostJoins[0].occupied, 3)
  assert.equal(hostJoins[0].hardCap, 10)
  assert.equal(hostJoins[0].text, 'Kira joined the room (3/10)')

  // Clean leave broadcasts 'leave' with decremented occupied count
  kira.leave()
  const afterLeave = eventsOf(host).at(-1)
  assert.equal(afterLeave.event, 'leave')
  assert.equal(afterLeave.name, 'Kira')
  assert.equal(afterLeave.occupied, 2)
  assert.equal(afterLeave.text, 'Kira left the room (2/10)')

  // Transport error / timeout broadcasts 'disconnect'
  const athrun = await joinRoom(`${room}?v=3&role=1`, 'Athrun', {country: 'SG'})
  const shard = [...shards.values()][0]
  const match = shard.matches.get(room)
  const athrunSession = [...match.sessions.values()].find(s => s.pilot.name === 'Athrun')
  match.drop(athrunSession, 'Connection timed out')
  const afterDisc = eventsOf(host).at(-1)
  assert.equal(afterDisc.event, 'disconnect')
  assert.equal(afterDisc.name, 'Athrun')
  assert.equal(afterDisc.occupied, 2)
  assert.equal(afterDisc.text, 'Athrun disconnected (2/10)')

  // gmKick broadcasts 'kick'
  const shinnId = 'K'.repeat(43)
  await joinRoom(`${room}?v=3&role=1`, 'Shinn', {country: 'US'}, shinnId)
  assert.deepEqual(shard.gmKick(shinnId, 'AFK'), {kicked: 1})
  const afterKick = eventsOf(host).at(-1)
  assert.equal(afterKick.event, 'kick')
  assert.equal(afterKick.name, 'Shinn')
  assert.equal(afterKick.occupied, 2)
  assert.equal(afterKick.text, 'Shinn was removed from the room (2/10)')

  // gmResetWorld broadcasts 'world_reset'
  assert.deepEqual(shard.gmResetWorld(room), {ok: true, room})
  const afterReset = eventsOf(host).at(-1)
  assert.equal(afterReset.event, 'world_reset')
  assert.equal(afterReset.text, 'Victoria Harbour landmarks restored')

  // gmDrain suppresses leave spam
  const countBeforeDrain = eventsOf(host).length
  assert.deepEqual(shard.gmDrain(room, 'Patching'), {dropped: 2})
  assert.equal(eventsOf(host).length, countBeforeDrain)
  assert.equal(eventsOf(legacy).length, 0)
  void athrun
})

test('net.mjs forwards structured system room-state chat events without text property', async t => {
  const {connect} = await import('./net.mjs')
  let socket
  const chats = []
  const originals = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  globalThis.location = new URL('https://example.org')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    send() {}
    close() { this.readyState = 3 }
    receive(value) { this.onmessage({data: JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [k, v] of Object.entries(originals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const binding = 'c'.repeat(32)
  const pending = connect({
    room: 'relay',
    binding,
    onFrame: () => {},
    onChat: m => chats.push(m)
  })
  socket.onopen()
  socket.receive(['ready', 0, 'HKG', binding, {country: 'HK', roster: [[0, 'HK', 20, 0]]}])
  const api = await pending
  t.after(api.close)

  socket.receive(['chat', {id: 'e-9', kind: 'system', event: 'join', pilotId: 1, name: 'Kira', country: 'JP', occupied: 2, hardCap: 10}])
  assert.equal(chats.length, 1)
  assert.equal(chats[0].event, 'join')
  assert.equal(chats[0].name, 'Kira')
})

test('BattleRoom shields legacy non-social sockets from chat/emote, replaces stale zombie seats, and tolerates 60Hz TCP bursts', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 400000})
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  class BinaryAwareSocket {
    events = {}
    packets = []
    bufferedAmount = 0
    accept() {}
    addEventListener(name, fn) { this.events[name] = fn }
    send(data) { this.packets.push(typeof data === 'string' ? JSON.parse(data) : data) }
    close(code, reason) { this.reason = reason }
    input(data) { this.events.message({data: typeof data === 'string' || ArrayBuffer.isView(data) || data instanceof ArrayBuffer ? data : JSON.stringify(data)}) }
    leave() { this.events.close() }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new BinaryAwareSocket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })

  const {encodeBinaryCommand} = await import('./network-binary.mjs')
  const shards = new Map()
  let next = 0
  const rooms = {
    idFromName: name => name,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  async function joinOw(room, name, accountId) {
    const origin = 'https://sd-gundam-studio.tomtang3.ai'
    const serial = String(++next)
    const id = accountId || serial.padStart(43, 'R')
    const pilot = {id, name, expiresAt: Date.now() + 600000}
    const env = {
      PILOTS: {idFromName: k => k, get: () => ({admit: async () => pilot})},
      ROOMS: rooms
    }
    const req = new Request(origin + '/battle/' + room + '?v=3&role=0&ow=1', {
      headers: {Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + serial.padStart(64, 'f')}
    })
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    return res.webSocket.server
  }

  const room = 'ffa-r0-' + '9'.repeat(32)
  const pilotId = 'Z'.repeat(43)
  // 1. Legacy socket (never sends ping/chat/emote/shield) + readyMeta.social === true
  const legacy = await joinOw(room, 'Legacy', pilotId)
  assert.equal(legacy.packets[0][4].social, true)
  const social = await joinOw(room, 'Modern')
  social.input(['ping', 1000])
  social.input(['chat', 'hello world'])
  social.input(['emote', 'salute'])
  // Legacy socket MUST NOT receive ['chat', ...] or ['emote', ...] (prevents pre-social tab crash)
  assert.equal(legacy.packets.some(p => Array.isArray(p) && (p[0] === 'chat' || p[0] === 'emote')), false)
  assert.equal(social.packets.some(p => Array.isArray(p) && p[0] === 'chat' && p[1].text === 'hello world'), true)
  assert.equal(social.packets.some(p => Array.isArray(p) && p[0] === 'emote' && p[1].emoteId === 'salute'), true)

  // 2. 60Hz TCP coalesced burst (140 binary commands + interleaved pings in one ms) does NOT kick
  for (let i = 1; i <= 140; i++) {
    social.input(encodeBinaryCommand([i, 0, 1, 0.01 * i, 0, 0, 2]))
    if (i % 35 === 0) social.input(['ping', 1000 + i, 45])
  }
  assert.equal(social.reason, undefined)

  // 3. Stale zombie seat replacement (>5s silent) succeeds instead of 423, even when solo in room
  social.leave()
  // Active duplicate (<5s) is still rejected with Already playing
  const dupActive = await joinOw(room, 'Legacy', pilotId)
  assert.deepEqual(dupActive.packets, [['error', 'Already playing']])
  // Advance 5.5s with no packets from legacy -> reconnect replaces stale zombie hold cleanly
  t.mock.timers.tick(5500)
  const reclaimed = await joinOw(room, 'Legacy', pilotId)
  assert.equal(reclaimed.packets[0][0], 'ready')
  assert.equal(legacy.reason, 'Replaced by reconnect')
  // Match stays registered in shard (did not get deleted by onEmpty during solo replacement!)
  const shard = [...shards.values()][0]
  assert.equal(shard.matches.has(room), true)
  reclaimed.leave()
  assert.equal(shard.matches.size, 0)
})

test('60Hz Arena modes advertise bin+hz, coexist with JSON clients, preserve team pings, and accept 20B extended commands', async t => {
  const {open, advance, shards} = harness(t)
  const {encodeBinaryCommand, encodeBinaryCommandEx, flightPacket} = await import('./network-wire.mjs')

  const blueBin = await open('relay?v=3&role=0', 'BlueBin')
  const redBin = await open('relay?v=3&role=1', 'RedBin')
  const blueJson = await open('relay?v=3&role=0', 'BlueJson')

  const meta = blueBin.packets[0][4]
  assert.equal(meta.bin, true)
  assert.equal(meta.hz, 60)

  const match = shards.get('v2/relay/0').matches.get('relay')
  assert.equal(match.tick, 1 / 60)

  const blueId = blueBin.packets[0][1]
  const redId = redBin.packets[0][1]
  const blueGot = [], redGot = []
  blueBin.send = data => blueGot.push(data)
  redBin.send = data => redGot.push(data)

  // Send 20B extended binary command (opts Arena sessions into binary SGF3 snapshots) and a legacy 16B 0xb3 client
  const redLegacyBin = await open('relay?v=3&role=1', 'RedLegacyBin')
  blueBin.events.message({data: encodeBinaryCommandEx([1, 0, 1, 0.5, 0, 1, 2], 4.25, 38)})
  redBin.events.message({data: encodeBinaryCommandEx([1, 0, -1, -0.5, 0, 0, 2], 0, null)})
  redLegacyBin.events.message({data: encodeBinaryCommand([1, 0, 0, 0, 0, 0, 2])})
  blueJson.input([1, 0, 0, 0, 0, 0, 2])
  assert.equal(match.slots[blueId].cmdRtt, 38)
  // Follow-up steady 16B 0xb3 command keeps binary mode active once opted in via 0xb4
  blueBin.events.message({data: encodeBinaryCommand([2, 0, 1, 0.52, 0, 1, 2])})

  // Inject team pings and verify binary clients get team-filtered SGF3 frames while JSON & legacy 16B Arena clients get JSON
  match.state.events.push(
    {type: 'ping', id: blueId, target: -1, x: 1, y: 2, z: 3},
    {type: 'ping', id: redId, target: -1, x: 4, y: 5, z: 6}
  )
  advance(17)
  assert.ok(blueGot[0] instanceof Uint8Array)
  assert.ok(redGot[0] instanceof Uint8Array)
  const bDec = flightPacket(blueGot[0])
  const rDec = flightPacket(redGot[0])
  assert.equal(bDec.ack, 2)
  assert.equal(rDec.ack, 1)
  assert.equal(bDec.frame.relay, true)
  assert.deepEqual(bDec.frame.events.filter(e => e.type === 'ping').map(e => e.id), [blueId])
  assert.deepEqual(rDec.frame.events.filter(e => e.type === 'ping').map(e => e.id), [redId])
  // Legacy 16B Arena client (pre-Option-A binary:true) stays on JSON snapshots safely
  assert.equal(redLegacyBin.packets.at(-1)[0], 1)
  assert.deepEqual(decodeFrame(redLegacyBin.packets.at(-1)[1]).events.filter(e => e.type === 'ping').map(e => e.id), [redId])
  // Legacy JSON client still receives JSON frame with only blue ping
  const jLast = blueJson.packets.at(-1)
  assert.equal(jLast[0], 1)
  assert.deepEqual(decodeFrame(jLast[1]).events.filter(e => e.type === 'ping').map(e => e.id), [blueId])

  // Invalid extended RTT or wrong binary length drops cleanly
  const bad = await open('quick?v=3&role=0', 'BadCmd')
  const raw = encodeBinaryCommandEx([1, 0, 0, 0, 0, 0, 2], 1, 50)
  new DataView(raw.buffer).setUint16(18, 12000, true)
  bad.events.message({data: raw})
  assert.equal(bad.reason, 'Invalid command')

  const wrongLen = await open('quick?v=3&role=0', 'WrongLen')
  wrongLen.events.message({data: new Uint8Array(18)})
  assert.equal(wrongLen.reason, 'Input limit exceeded')

  blueBin.leave()
  redBin.leave()
  redLegacyBin.leave()
  blueJson.leave()
})

test('BattleRoom wires lag-comp history, RTT updates, seat eviction, and sub-tick rewind hit registration end-to-end', async t => {
  const {open, advance, shards} = harness(t)
  const {encodeBinaryCommandEx, flightPacket} = await import('./network-wire.mjs')
  const {getPilotRtt, hasPilot, recordPilot} = await import('./lag-comp.mjs')

  const shooter = await open('quick?v=3&role=0', 'Sniper')
  const target = await open('quick?v=3&role=1', 'Runner')
  const shooterId = shooter.packets[0][1]
  const targetId = target.packets[0][1]
  const match = shards.get('v2/public/0').matches.get('quick')
  assert.ok(match.state.lagComp)
  assert.equal(hasPilot(match.state.lagComp, targetId), true)

  // Report 120ms RTT -> 60ms one-way + 25ms (1.5 * 60Hz tick) interp delay = 85ms rewind
  shooter.input(['ping', 100, 120])
  assert.equal(getPilotRtt(match.state.lagComp, shooterId), 120)

  // Place shooter high over clear deck airspace facing North (-Z, yaw = 0) at (0, 25, 20), target moving East along z = -20
  const sp = match.state.players[shooterId]
  const tp = match.state.players[targetId]
  Object.assign(sp, {x: 0, y: 25, z: 20, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, invuln: 0, weapon: 5})
  Object.assign(tp, {x: 0, y: 25, z: -20, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, invuln: 0})
  // Seed smooth historical motion over 120ms (from x=0 at t=0ms to x=6 at t=120ms -> at rewind ~85ms ago, x is ~2.5; at live t=137ms, x is 6 — clear miss without rewind!)
  match.state.time = 0.12
  for (let i = 0; i <= 12; i++) {
    const tMs = i * 10
    const x = i * 0.5
    recordPilot(match.state.lagComp, targetId, {...tp, x}, tMs)
    recordPilot(match.state.lagComp, shooterId, sp, tMs)
  }
  tp.x = 6
  // Keep other bots out of the way so only our target can be hit
  for (const p of match.state.players) {
    if (p.id !== shooterId && p.id !== targetId) { p.x = 80; p.z = 80 }
  }
  const hpBefore = tp.hp

  // Send 20B extended command: scoped sniper (weapon 5, lock + fire bits = 3), aiming straight at x=2.5 (where target was ~85ms ago, well clear of live x=6!)
  const got = []
  shooter.send = data => got.push(data)
  shooter.events.message({data: encodeBinaryCommandEx([1, 0, 0, Math.atan2(2.5, 40), 0, 3, 5], 0, 120)})
  advance(17)

  const decoded = flightPacket(got[0])
  assert.equal(decoded.ack, 1)
  assert.ok(tp.hp < hpBefore, `expected rewind hit (hp ${tp.hp} < ${hpBefore})`)

  // Evicting pilot clears it from lag-comp history cleanly
  target.leave()
  assert.equal(hasPilot(match.state.lagComp, targetId), false)
  shooter.leave()
})

test('worker aliases /play/icon-*.png and /apple-touch-icon*.png to root icons', async () => {
  const {default: router} = await import('./worker.mjs')
  const seen = []
  const env = {
    ASSETS: {
      fetch: async req => {
        const p = new URL(req.url).pathname
        seen.push(`${req.method}:${p}`)
        return new Response('png', {status: 200, headers: {'Content-Type': 'image/png'}})
      }
    }
  }
  for (const reqPath of [
    '/play/icon-192.png',
    '/play/icon-512.png',
    '/apple-touch-icon.png',
    '/apple-touch-icon-240x240.png',
    '/apple-touch-icon-120x120-precomposed.png'
  ]) {
    const res = await router.fetch(new Request('https://sd-gundam-studio.tomtang3.ai' + reqPath, {method: 'HEAD'}), env)
    assert.equal(res.status, 200)
  }
  assert.deepEqual(seen, [
    'HEAD:/icon-192.png',
    'HEAD:/icon-512.png',
    'HEAD:/icon-192.png',
    'HEAD:/icon-192.png',
    'HEAD:/icon-192.png'
  ])
})

test('same-session reconnect=1 replaces active socket immediately, preserves seat state for 25s, and logs abnormal closes', async t => {
  t.mock.timers.enable({apis: ['Date', 'setTimeout'], now: 500000})
  const origResponse = globalThis.Response
  globalThis.Response = class {
    constructor(body, init) {
      this.body = body
      Object.assign(this, init)
      this.headers = new Headers(init?.headers)
    }
  }
  class BinaryAwareSocket {
    events = {}
    packets = []
    bufferedAmount = 0
    accept() {}
    addEventListener(name, fn) { this.events[name] = fn }
    send(data) { this.packets.push(typeof data === 'string' ? JSON.parse(data) : data) }
    close(code, reason) { this.reason = reason }
    input(data) { this.events.message({data: typeof data === 'string' || ArrayBuffer.isView(data) || data instanceof ArrayBuffer ? data : JSON.stringify(data)}) }
    leave() { this.events.close() }
  }
  globalThis.WebSocketPair = class {
    constructor() {
      const server = new BinaryAwareSocket()
      return [{server}, server]
    }
  }
  t.after(() => {
    globalThis.Response = origResponse
    delete globalThis.WebSocketPair
  })

  const shards = new Map()
  const rooms = {
    idFromName: name => name,
    get(key) {
      if (!shards.has(key)) shards.set(key, new BattleRoom())
      return shards.get(key)
    }
  }
  const origin = 'https://sd-gundam-studio.tomtang3.ai'
  const warns = []
  t.mock.method(console, 'warn', msg => warns.push(msg))

  async function joinOw(room, name, accountId, sessionCookie, reconnect = false) {
    const pilot = {id: accountId, name, expiresAt: Date.now() + 600000}
    const env = {
      PILOTS: {idFromName: k => k, get: () => ({admit: async () => pilot})},
      ROOMS: rooms
    }
    const qs = '?v=3&role=0&ow=1' + (reconnect ? '&reconnect=1' : '')
    const req = new Request(origin + '/battle/' + room + qs, {
      headers: {Origin: origin, Upgrade: 'websocket', Cookie: '__Host-Pilot=' + sessionCookie}
    })
    const res = await router.fetch(req, env)
    assert.equal(res.status, 101)
    return res.webSocket.server
  }

  const room = 'ffa-r0-' + 'a'.repeat(32)
  const idA = 'A'.repeat(43)
  const cookieA = '1'.repeat(64)
  const idB = 'B'.repeat(43)
  const cookieB = '2'.repeat(64)

  const sockA = await joinOw(room, 'PilotA', idA, cookieA, false)
  const sockB = await joinOw(room, 'PilotB', idB, cookieB, false)
  const seatA = sockA.packets[0][1]

  // Mutate PilotA live state so we can verify reconnect seat restoration.
  const shard = [...shards.values()][0]
  const match = shard.matches.get(room)
  const pA = match.state.players[seatA]
  Object.assign(pA, {
    x: 42.5, y: 18.25, z: -31.75,
    hp: 65, shieldHp: 12, sp: 77,
    kills: 4, deaths: 1, assists: 2,
    damage: 880, healing: 90, bountyScore: 320
  })

  // 1. Non-reconnect duplicate within <2s still gets rejected with Already playing (423).
  const dupNoFlag = await joinOw(room, 'PilotA', idA, cookieA, false)
  assert.deepEqual(dupNoFlag.packets, [['error', 'Already playing']])

  // 2. Same-session ?reconnect=1 replaces active socket immediately (<2s) and preserves seat + stats.
  const sockA2 = await joinOw(room, 'PilotA', idA, cookieA, true)
  assert.equal(sockA2.packets[0][0], 'ready')
  assert.equal(sockA2.packets[0][1], seatA)
  assert.equal(sockA.reason, 'Replaced by reconnect')
  const pA2 = match.state.players[seatA]
  assert.equal(pA2.x, 42.5)
  assert.equal(pA2.y, 18.25)
  assert.equal(pA2.z, -31.75)
  assert.equal(pA2.hp, 65)
  assert.equal(pA2.sp, 77)
  assert.equal(pA2.kills, 4)
  assert.equal(pA2.deaths, 1)
  assert.equal(pA2.assists, 2)
  assert.equal(pA2.damage, 880)
  assert.equal(pA2.bountyScore, 320)

  // 3. Abnormal close (1006, wasClean=false) logs battle_room_drop and preserves seat; clean close (1000) does not log.
  warns.length = 0
  sockA2.events.close({code: 1006, wasClean: false})
  assert.equal(warns.some(w => w?.event === 'battle_room_drop' && w.closeCode === 1006 && w.wasClean === false), true)

  // After >25s TTL expires, reconnect spawns fresh instead of restoring expired stats.
  t.mock.timers.tick(26000)
  const sockA3 = await joinOw(room, 'PilotA', idA, cookieA, true)
  assert.equal(sockA3.packets[0][0], 'ready')
  const pA3 = match.state.players[sockA3.packets[0][1]]
  assert.equal(pA3.kills, 0)
  assert.equal(pA3.damage, 0)

  warns.length = 0
  sockA3.events.close({code: 1000, wasClean: true})
  assert.equal(warns.some(w => w?.event === 'battle_room_drop'), false)
  sockB.events.close({code: 1000, wasClean: true})
})

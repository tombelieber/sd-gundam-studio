import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch } from './sim.mjs'
import {
  decodeBinaryFrame,
  encodeBinaryFrame
} from './network-binary.mjs'
import {
  decodeOpenWorldFrame,
  encodeOpenWorldFrame,
  encodePilotName,
  encodePilotSlice
} from './network-binary-ow.mjs'
import {
  decodeFrame,
  encodeFrame,
  parseHello,
  protocol
} from './network-wire.mjs'
import { parseJoin } from './network-fast.mjs'
import { validUnit } from './network-admission.mjs'
import { connect } from './net.mjs'

const UNIT_IDS = [0, 1, 2, 3, 42, 65535]

test('parseHello supports optional 4th uint16 unit field and validates range', () => {
  // Legacy 3-element hello stays exact {role, name}
  assert.deepEqual(parseHello([protocol, 0, 'Pilot']), { role: 0, name: 'Pilot' })

  for (const unit of UNIT_IDS) {
    assert.deepEqual(parseHello([protocol, 1, 'Ace', unit]), { role: 1, name: 'Ace', unit })
  }
  for (const bad of [-1, 65536, 1.5, NaN, Infinity, '1', null, true]) {
    assert.equal(parseHello([protocol, 0, 'Ace', bad]), null)
  }
  assert.equal(parseHello([protocol, 0, 'Ace', 1, 2]), null)
})

test('parseJoin supports optional &u=<unitId> while preserving strict rejection', () => {
  assert.deepEqual(parseJoin(new URL('https://x.test/battle/quick?v=3&role=0')), {
    role: 0, openWorld: false, region: '', slot: null, reconnect: false
  })
  assert.deepEqual(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=1&ow=1&r=apac&s=0'), true), {
    role: 1, openWorld: true, region: 'apac', slot: 0, reconnect: false
  })

  for (const unit of UNIT_IDS) {
    assert.deepEqual(parseJoin(new URL(`https://x.test/battle/quick?v=3&role=2&u=${unit}`)), {
      role: 2, openWorld: false, region: '', slot: null, reconnect: false, unit
    })
    assert.deepEqual(parseJoin(new URL(`https://x.test/battle/quick?v=3&role=2&u=${unit}&reconnect=1`)), {
      role: 2, openWorld: false, region: '', slot: null, reconnect: true, unit
    })
    assert.deepEqual(parseJoin(new URL(`https://x.test/battle/pvp?v=3&role=0&ow=1&r=apac&s=2&u=${unit}`), true), {
      role: 0, openWorld: true, region: 'apac', slot: 2, reconnect: false, unit
    })
    assert.deepEqual(parseJoin(new URL(`https://x.test/battle/pvp?v=3&role=0&ow=1&r=apac&s=2&u=${unit}&reconnect=1`), true), {
      role: 0, openWorld: true, region: 'apac', slot: 2, reconnect: true, unit
    })
    assert.deepEqual(parseJoin(new URL(`https://x.test/battle/flight?v=3&role=1&ow=1&u=${unit}`), true), {
      role: 1, openWorld: true, region: '', slot: null, reconnect: false, unit
    })
  }

  const badQueries = [
    '?v=3&role=0&u=-1',
    '?v=3&role=0&u=65536',
    '?v=3&role=0&u=01',
    '?v=3&role=0&u=1.5',
    '?v=3&role=0&u=abc',
    '?v=3&role=0&u=%31',
    '?v=3&role=0&u=1&u=2',
    '?v=3&role=0&u=1&extra=1',
    '?v=3&role=0&ow=1&u=1' // allowOpenWorld=false
  ]
  for (const q of badQueries) {
    assert.equal(parseJoin(new URL(`https://x.test/battle/quick${q}`), false), false, q)
  }
  assert.equal(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&u=65536'), true), false)
  assert.equal(parseJoin(new URL('https://x.test/battle/pvp?v=3&role=0&ow=1&u=01'), true), false)
})

test('JSON frame round-trips uint16 unitId and defaults to 0', () => {
  const s = createMatch('pvp')
  for (let i = 0; i < UNIT_IDS.length; i++) {
    Object.assign(s.players[i], {
      vacant: false, hp: 420, maxHp: 420, name: `P${i}`, unit: UNIT_IDS[i]
    })
  }
  // Leave slot 6 without unit property to verify default 0.
  Object.assign(s.players[6], { vacant: false, hp: 420, maxHp: 420, name: 'Legacy' })
  delete s.players[6].unit

  const decoded = decodeFrame(JSON.parse(encodeFrame(s)))
  for (let i = 0; i < UNIT_IDS.length; i++) {
    assert.equal(decoded.players[i].unit, UNIT_IDS[i])
  }
  assert.equal(decoded.players[6].unit, 0)
})

test('SGF3 binary frame round-trips uint16 unitId with <= 2 bytes/player overhead', () => {
  const base = createMatch('pvp')
  for (let i = 0; i < UNIT_IDS.length; i++) {
    Object.assign(base.players[i], {
      vacant: false, hp: 420, maxHp: 420, name: `Pilot${i}`, unit: 0
    })
  }
  const baseBin = encodeBinaryFrame(base)
  const baseDec = decodeBinaryFrame(baseBin)
  for (let i = 0; i < UNIT_IDS.length; i++) {
    assert.equal(baseDec.players[i].unit, 0)
  }

  const multi = createMatch('pvp')
  for (let i = 0; i < UNIT_IDS.length; i++) {
    Object.assign(multi.players[i], {
      vacant: false, hp: 420, maxHp: 420, name: `Pilot${i}`, unit: UNIT_IDS[i]
    })
  }
  const multiBin = encodeBinaryFrame(multi)
  const multiDec = decodeBinaryFrame(multiBin)
  for (let i = 0; i < UNIT_IDS.length; i++) {
    assert.equal(multiDec.players[i].unit, UNIT_IDS[i])
  }

  const nonZeroCount = UNIT_IDS.filter(u => u > 0).length
  const delta = multiBin.byteLength - baseBin.byteLength
  assert.equal(delta, nonZeroCount * 2, `expected exact 2 bytes per non-zero unit player, got ${delta}`)
  assert.ok(delta / UNIT_IDS.length <= 2)
})

test('SGF4 open-world binary frame round-trips uint16 unitId with <= 2 bytes/player overhead and distant persistence', () => {
  const base = createMatch('pvp')
  for (let i = 0; i < UNIT_IDS.length; i++) {
    Object.assign(base.players[i], {
      vacant: false, hp: 420, maxHp: 420, name: `OW${i}`, unit: 0
    })
  }
  const baseSlices = UNIT_IDS.map((_, i) =>
    encodePilotSlice(base.players[i], encodePilotName(base.players[i].name), true)
  )
  const baseFrame = encodeOpenWorldFrame({
    state: base, seq: 1, baseSeq: 0, activeCount: UNIT_IDS.length,
    slices: baseSlices, vacated: [], distant: [], events: [], damagePatch: null
  })

  const multi = createMatch('pvp')
  for (let i = 0; i < UNIT_IDS.length; i++) {
    Object.assign(multi.players[i], {
      vacant: false, hp: 420, maxHp: 420, name: `OW${i}`, unit: UNIT_IDS[i]
    })
  }
  const multiSlices = UNIT_IDS.map((_, i) =>
    encodePilotSlice(multi.players[i], encodePilotName(multi.players[i].name), true)
  )
  const multiFrame = encodeOpenWorldFrame({
    state: multi, seq: 1, baseSeq: 0, activeCount: UNIT_IDS.length,
    slices: multiSlices, vacated: [], distant: [], events: [], damagePatch: null
  })

  // Exact byte overhead per player: 0 B for unit=0, 2 B for unit>0.
  for (let i = 0; i < UNIT_IDS.length; i++) {
    const diff = multiSlices[i].byteLength - baseSlices[i].byteLength
    assert.equal(diff, UNIT_IDS[i] > 0 ? 2 : 0)
  }
  assert.equal(multiFrame.byteLength - baseFrame.byteLength, UNIT_IDS.filter(u => u > 0).length * 2)

  const dec1 = decodeOpenWorldFrame(multiFrame, [], null)
  for (let i = 0; i < UNIT_IDS.length; i++) {
    assert.equal(dec1.players[i].unit, UNIT_IDS[i])
  }

  // Subsequent delta tick without names still carries unitId and distant seats preserve prior unitId.
  const noNameSlice = encodePilotSlice(multi.players[5], null, false)
  const deltaFrame = encodeOpenWorldFrame({
    state: multi, seq: 2, baseSeq: 1, activeCount: UNIT_IDS.length,
    slices: [noNameSlice], vacated: [], distant: [3], events: [], damagePatch: null
  })
  const dec2 = decodeOpenWorldFrame(deltaFrame, [], dec1)
  assert.equal(dec2.players[5].unit, 65535)
  assert.equal(dec2.players[3].distant, true)
  assert.equal(dec2.players[3].unit, 3)
  assert.equal(dec2.players[0].unit, 0)
})

test('validUnit and connect() append &u= and 4th hello element only when unit > 0', async t => {
  assert.equal(validUnit(0), true)
  assert.equal(validUnit(65535), true)
  assert.equal(validUnit(-1), false)
  assert.equal(validUnit(65536), false)
  assert.equal(validUnit(1.5), false)

  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const prevWs = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket')
  const sockets = []
  class FakeWS {
    static OPEN = 1
    constructor(url) { sockets.push(Object.assign(this, { url: String(url), readyState: 1, sent: [] })) }
    send(d) { this.sent.push(d) }
    close() { this.readyState = 3 }
  }
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'http://localhost:3123/play' } })
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, value: FakeWS })
  t.after(() => {
    if (prevLoc) Object.defineProperty(globalThis, 'location', prevLoc)
    else delete globalThis.location
    if (prevWs) Object.defineProperty(globalThis, 'WebSocket', prevWs)
    else delete globalThis.WebSocket
  })

  const bind = 'a'.repeat(32)

  // unit = 0 preserves exact legacy URL and 3-element hello.
  const p0 = connect({ room: 'quick', role: 1, unit: 0, binding: bind, onFrame: () => {} })
  const ws0 = sockets.at(-1)
  ws0.onopen()
  ws0.onmessage({ data: JSON.stringify(['ready', 0, 'HKG', bind]) })
  const c0 = await p0
  assert.equal(ws0.url, 'ws://localhost:3123/battle/quick?v=3&role=1')
  assert.deepEqual(JSON.parse(ws0.sent[0]), [3, 1, 'Pilot'])
  c0.close()

  // unit > 0 appends &u=<unit> and 4th hello element.
  const p1 = connect({ room: 'pvp', role: 2, unit: 2, binding: bind, region: 'apac', slot: 1, onFrame: () => {} })
  const ws1 = sockets.at(-1)
  ws1.onopen()
  ws1.onmessage({ data: JSON.stringify(['ready', 0, 'HKG', bind]) })
  const c1 = await p1
  assert.equal(ws1.url, 'ws://localhost:3123/battle/pvp?v=3&role=2&ow=1&r=apac&s=1&u=2')
  assert.deepEqual(JSON.parse(ws1.sent[0]), [3, 2, 'Pilot', 2])
  c1.close()

  // Out-of-range unit throws immediately.
  await assert.rejects(connect({ room: 'quick', role: 0, unit: 65536, binding: bind, onFrame: () => {} }), /Invalid unit/)
})

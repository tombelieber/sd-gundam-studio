import test from 'node:test'
import assert from 'node:assert/strict'
import {connect} from './net.mjs'
import {createMatch} from './sim.mjs'
import {encodeFrame} from './network-wire.mjs'

const BIND = 'a'.repeat(32), CITY = `city-r3-${'b'.repeat(32)}`
const frame = mode => JSON.stringify([0, JSON.parse(encodeFrame(createMatch(mode)))])

function setup(t) {
  const prev = ['location', 'WebSocket'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
  const sockets = []
  class FakeWS {
    static OPEN = 1
    constructor(url) { sockets.push(Object.assign(this, {url: String(url), readyState: 1, sent: []})) }
    send(d) { this.sent.push(d) }
    close() { this.readyState = 3 }
  }
  Object.defineProperty(globalThis, 'location', {configurable: true, value: {href: 'http://localhost:3123/play'}})
  Object.defineProperty(globalThis, 'WebSocket', {configurable: true, value: FakeWS})
  t.after(() => prev.forEach(([k, d]) => d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]))
  return sockets
}

async function openRoom(sockets, room, binding = BIND) {
  const frames = [], closes = []
  const p = connect({room, role: 1, binding, onFrame: f => frames.push(f), onClose: r => closes.push(r)})
  const ws = sockets.at(-1)
  ws.onopen?.()
  ws.onmessage?.({data: JSON.stringify(['ready', 0, 'HKG', binding])})
  return {conn: await p, ws, frames, closes}
}

test('clash and city-r3 connect, exact URL, no binding leak, frame accepted', async t => {
  const sockets = setup(t)
  for (const room of ['clash', CITY]) {
    const {conn, ws, frames, closes} = await openRoom(sockets, room)
    assert.equal(ws.url, `ws://localhost:3123/battle/${room}?v=3&role=1`)
    assert.equal(ws.url.includes(BIND) || ws.sent.join('').includes(BIND), false)
    assert.deepEqual(ws.sent.map(value=>JSON.parse(value)), [[3, 1, 'Pilot']])
    assert.equal(typeof conn.close, 'function')
    ws.onmessage({data: frame('clash')})
    assert.deepEqual([frames.length, closes.length], [1, 0])
    conn.close()
  }
})

test('incompatible frames close before onFrame in clash and legacy rooms', async t => {
  const sockets = setup(t)
  for (const [room, data] of [
    ['clash', frame('relay')], ['clash', frame()], [CITY, frame('relay')], [CITY, frame()],
    ['quick', frame('clash')], ['relay', frame('clash')]
  ]) {
    const {ws, frames, closes} = await openRoom(sockets, room)
    ws.onmessage({data})
    assert.deepEqual([frames.length, closes], [0, ['Incompatible arena version']])
  }
})

test('ready missing or mismatched tag rejects without callbacks', async t => {
  const sockets = setup(t)
  for (const ready of [['ready', 0, 'HKG'], ['ready', 0, 'HKG', 'c'.repeat(32)]]) {
    const frames = [], closes = []
    const p = connect({room: 'clash', role: 1, binding: BIND, onFrame: f => frames.push(f), onClose: r => closes.push(r)})
    sockets.at(-1).onopen()
    sockets.at(-1).onmessage({data: JSON.stringify(ready)})
    await assert.rejects(p, /Sign in again/)
    assert.deepEqual([frames.length, closes.length], [0, 0])
  }
})

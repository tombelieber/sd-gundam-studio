import assert from 'node:assert/strict'
import test from 'node:test'
import {pilotState} from './input-state.mjs'
import {connect} from './net.mjs'
import {shotReceipts} from './network-receipts.mjs'
import {controls, encodeFrame, parseCommand, tick} from './network-wire.mjs'
import {shotResponse} from './shot-response.mjs'
import {createMatch, step} from './sim.mjs'

// Run both ends of the real packet path on one clock without a socket,
// network, browser or credentials. Only the transport itself is stubbed.
async function room(t, receipts = true) {
  let now = 0, socket, last, ack = 0
  const events = [], server = createMatch('flight')
  const controller = controls(server.players[0])
  const marks = shotReceipts(), response = shotResponse(0)
  const original = {WebSocket:globalThis.WebSocket, location:globalThis.location}
  t.mock.method(performance, 'now', () => now)
  globalThis.location = new URL('https://example.org/play/')
  globalThis.WebSocket = class {
    constructor() { socket = this }
    readyState = 1
    bufferedAmount = 0
    close() { this.readyState = 3 }
    send(text) {
      const input = parseCommand(JSON.parse(text))
      if (input) {
        marks.note(input)
        assert.ok(controller.receive(input,now))
      }
    }
    receive(value) { this.onmessage({data:JSON.stringify(value)}) }
  }
  t.after(() => {
    for (const [key,value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  })
  const pending = connect({
    onFrame(frame, seq) {
      response.receive(frame,seq)
      events.push(...frame.events)
      last = frame
    }
  })
  socket.onopen()
  socket.receive(['ready',0])
  const link = await pending
  t.after(() => { response.close(); link.close() })
  socket.receive([0,JSON.parse(encodeFrame(server))])
  function send(input) {
    const seq = link.send(input)
    if (seq) response.sent(seq,input)
    return seq
  }
  const keys = pilotState({onIntent:send})
  function sample() {
    const actual = events.splice(0)
    const view = response.sample(last,actual)
    return {events:view?.events ?? actual, fx:view?.fx ?? actual, actual, last}
  }
  function advance(steps, at) {
    server.events.length = 0
    for (let i = 0; i < steps; i++) {
      const input = controller.sample(now)
      const start = server.events.length
      step(server,[input],tick)
      marks.sample(input,server,0,start)
      ack = input.seq
    }
    now = at
    const extra = marks.tail()
    const frame = JSON.parse('[' + ack + ',' + encodeFrame(server) + (receipts ? extra : '') + ']')
    socket.receive(frame)
    return sample()
  }
  return {keys, send, sample, advance, socket, at: value => { now = value }}
}

for (const modern of [true,false]) test('quick online tap through queued controls and ' +
  (modern ? 'per-shot receipt' : 'legacy cumulative acknowledgment'), async t => {
  const {at, keys, sample, send, advance, socket} = await room(t,modern)
  at(1)
  keys.action('mouse','fire',true)
  at(6)
  keys.action('mouse','fire',false)
  const preview = sample()
  assert.equal(preview.events.length,1)
  assert.equal(preview.events[0].preview,true)
  assert.equal(preview.events[0].hand,undefined)
  assert.equal(preview.actual.length,0)
  // The local tap buffer still sees fire, the physical trigger is already up.
  assert.equal(send(keys.sample(tick)),undefined)
  const frame = advance(2,321)
  assert.equal(frame.actual[0].fireSeq,modern ? 1 : undefined)
  assert.equal(frame.last.shotMs,modern ? 320 : null)
  assert.equal(frame.events.length,0)
  assert.equal(frame.fx[0].confirmation,true)
  assert.equal(frame.last.players[0].ammo,10)
  assert.equal(sample().events.length,0)
  socket.bufferedAmount = 9000
  assert.equal(send({fire:true,weapon:2}),undefined)
  assert.equal(sample().events.length,0)
})

test('a committed heavy cannon tap uses one prime and the real release, even after a swap', async t => {
  const {at, send, sample, advance} = await room(t)
  at(1)
  send({weapon:8, fire:true})
  at(4)
  send({weapon:10})
  assert.equal(sample().events[0].type,'prime')
  const prime = advance(1,321)
  assert.equal(prime.actual[0].fireSeq,1)
  assert.equal(prime.actual[0].type,'prime')
  assert.equal(prime.events.length,0)
  assert.equal(prime.fx.length,0)
  const fire = advance(9,621)
  assert.equal(fire.events.length,1)
  assert.equal(fire.events[0].weapon,8)
  assert.equal(fire.events[0].fireSeq,1)
  assert.equal(fire.events[0].type,'shot')
  assert.equal(fire.events[0].preview,undefined)
  assert.equal(fire.last.players[0].ammo,8)
  assert.equal(advance(1,654).last.players[0].weapon,10)
})

test('counter, repeat and shield lock preserve adopted hand and server cadence', async t => {
  const {at, send, sample, advance} = await room(t)
  at(1)
  send({weapon:2, guard:2, fire:true})
  const counter = sample().events[0]
  assert.equal(counter.hand,2)
  assert.equal(counter.weapon,10)
  const response = advance(1,81)
  assert.deepEqual(response.events.map(e => e.type), ['guard'])
  assert.equal(response.fx.at(-1).confirmation,true)
  at(102)
  send({weapon:2, guard:2, fire:true})
  assert.equal(sample().events.length,0)
  const held = advance(10,415)
  assert.equal(held.events[0].type,'shot')
  assert.equal(held.events[0].preview,undefined)
  assert.equal(held.events[0].fireSeq,undefined)
  send({weapon:2,guard:3})
  send({weapon:2,guard:3,fire:true})
  assert.equal(sample().events.length,0)
  assert.ok(!advance(2,482).events.some(e => e.type === 'shot'))
})

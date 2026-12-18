import {test} from 'node:test'
import assert from 'node:assert/strict'
import {connect} from './net.mjs'
import {networkMonitor} from './network-monitor.mjs'
import {encodeFrame} from './network-wire.mjs'
import {createMatch, join} from './sim.mjs'

const empty = {n: 0, p50: null, p95: null}
const allow = ['version', 'windowMs', 'socketAgeMs', 'monitoringMs', 'lastFrameAgeMs',
  'bufferedBytes', 'peakBytes', 'gapThresholdMs', 'gaps', 'longestIntervalMs',
  'inputAckMs', 'shotMs', 'cueMs', 'jitterMs']

test('empty and stale readings stay null, zero is valid, exports use a closed numeric schema', () => {
  const meter = networkMonitor(0, 20)
  const cold = meter.snapshot(20)
  assert.deepEqual(Object.keys(cold), allow)
  for (const key of allow.slice(-4)) assert.deepEqual(cold[key], empty)
  for (const key of ['lastFrameAgeMs', 'bufferedBytes', 'peakBytes', 'gaps', 'longestIntervalMs']) {
    assert.equal(cold[key], null)
  }
  meter.packet(25, 0, 19, 0)
  meter.packet(24, .01, 22, 1000)
  assert.deepEqual(meter.snapshot(25).inputAckMs, empty)
  meter.packet(50, .025, 50, 0)
  const report = meter.snapshot(55, 0)
  assert.equal(report.socketAgeMs, 55)
  assert.equal(report.monitoringMs, 35)
  assert.equal(report.lastFrameAgeMs, 5)
  assert.equal(report.peakBytes, 0)
  assert.equal(report.gaps, 0)
  assert.deepEqual(report.inputAckMs, {n: 1, p50: 0, p95: 0})
  assert.deepEqual(report.jitterMs, report.inputAckMs)
  const stale = meter.snapshot(30050, 0)
  assert.deepEqual(stale.inputAckMs, empty)
  assert.equal(stale.gaps, null)
  assert.equal(stale.longestIntervalMs, null)
})

test('same-frame arrivals, a 180 ms stall and an ordinary tick have distinct jitter', () => {
  const meter = networkMonitor(0, 0)
  meter.packet(0, 0, null, 8)
  meter.packet(33, .033, null, 5)
  meter.packet(246, .066, null, 2)
  meter.packet(246, .099, null, 0)
  const report = meter.snapshot(251, 1)
  assert.deepEqual(report.jitterMs, {n: 3, p50: 33, p95: 180})
  assert.equal(report.longestIntervalMs, 213)
  assert.equal(report.gaps, 1)
  assert.equal(report.peakBytes, 8)
  assert.equal(report.bufferedBytes, 1)
  assert.equal(report.lastFrameAgeMs, 5)
})

test('out-of-order shots, expired receipts and duplicate or unconfirmed cues', () => {
  const meter = networkMonitor(0, 0)
  meter.sent(1, 0)
  meter.sent(2, 33)
  meter.feedback(2, 41)
  meter.feedback(1, 45)
  meter.feedback(1, 50)
  assert.deepEqual(meter.snapshot(90).cueMs, empty)
  meter.shot(2, 113)
  meter.shot(1, 130)
  meter.shot(1, 151)
  meter.sent(3, 155)
  meter.feedback(3, 156)
  meter.shot(3, 1656)
  meter.shot(99, 1800)
  assert.deepEqual(meter.snapshot(1800).shotMs, {n: 2, p50: 80, p95: 130})
  assert.deepEqual(meter.snapshot(1800).cueMs, {n: 2, p50: 8, p95: 45})
  meter.sent(4, 1810)
  meter.shot(4, 1813)
  meter.feedback(4, 1815)
  assert.equal(meter.snapshot(1820).cueMs.n, 2)
  assert.equal(meter.snapshot(1820).shotMs.n, 3)
})

test('a full 180 s match retains only a bounded rolling slice, including during bursts', () => {
  const meter = networkMonitor(0, 0)
  for (let i = 0; i <= 5400; i++) {
    const at = i * 1000 / 30
    meter.packet(at, i / 30, i ? at - (i <= 4500 ? 320 : 80) : null, 0)
  }
  const report = meter.snapshot(180000, 0)
  assert.deepEqual(report.inputAckMs, {n: 900, p50: 80, p95: 80})
  assert.equal(report.jitterMs.n, 900)
  for (let i = 1; i <= 3000; i++) meter.packet(180000, 180 + i / 30, 179900, 0)
  assert.equal(meter.snapshot(180000).inputAckMs.n, 1024)
})

test('real client path keeps ACK, verified shot and submitted cue separate without probes', async t => {
  let now = 0, socket
  const packets = []
  t.mock.method(performance, 'now', () => now)
  const original = {WebSocket: globalThis.WebSocket, location: globalThis.location}
  globalThis.location = new URL('https://example.org/play')
  globalThis.WebSocket = class {
    readyState = 1
    bufferedAmount = 0
    constructor() {socket = this}
    send(raw) {packets.push(JSON.parse(raw))}
    receive(packet) {this.onmessage({data: JSON.stringify(packet)})}
    close() {this.readyState = 3}
  }
  t.after(() => Object.assign(globalThis, original))
  for (const rtt of [80, 320]) {
    packets.length = 0
    const pending = connect({room: 'PrivateFixture01', onFrame() {}})
    socket.onopen()
    socket.receive(['ready', 0, 'HKG'])
    const link = await pending
    try {
      assert.equal(link.report(), null)
      link.diagnostics(true)
      const state = createMatch()
      join(state, 0, 0, 'PrivateName')
      state.events.push({id: 1, type: 'shot', weapon: 2, target: -1},
        {id: 0, type: 'shot', weapon: 2, target: -1})
      const seq = link.send({weapon: 2, fire: true})
      now += 4
      const release = link.send({weapon: 2})
      now += 7
      const preview = {type: 'shot', seq, id: 0, preview: true}
      link.feedback([{...preview, id: 1}, {...preview, type: 'lower'}, {...preview, preview: false}])
      now += 2
      link.feedback([preview])
      now += rtt - 13
      socket.receive([release, JSON.parse(encodeFrame(state)), [seq]])
      now += 1
      socket.receive([release, JSON.parse(encodeFrame(state))])
      const report = link.report()
      assert.deepEqual(report.shotMs, {n: 1, p50: rtt, p95: rtt})
      assert.deepEqual(report.cueMs, {n: 1, p50: 13, p95: 13})
      assert.deepEqual(report.inputAckMs, {n: 1, p50: rtt - 4, p95: rtt - 4})
      assert.deepEqual(Object.keys(report), allow)
      assert.doesNotMatch(JSON.stringify(report), /Private|HKG|Pilot|example|binding|token|room|seq|https/i)
      socket.bufferedAmount = 9000
      assert.equal(link.send({fire: true}), undefined)
      assert.equal(link.report().peakBytes, 9000)
      assert.equal(packets.length, 3)
      link.diagnostics(false)
      assert.equal(link.report(), null)
      link.diagnostics(true)
      assert.deepEqual(link.report().shotMs, empty)
    } finally {link.close()}
    assert.equal(link.report(), null)
  }
})

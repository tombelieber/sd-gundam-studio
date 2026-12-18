import assert from 'node:assert/strict'
import test from 'node:test'
import { housing } from './audio-housing.mjs'
import { patchNames, sampleRate, synth } from './audio-patches.mjs'

function power(samples, start = 0, end = samples.length * 1000 / sampleRate) {
  const x = samples.subarray(start * sampleRate / 1000, end * sampleRate / 1000)
  return x.reduce((sum, value) => sum + value * value, 0) / x.length
}

test('near-field housing keeps the original attack, mono centre and bounded bank', () => {
  let bytes = 0
  const context = {
    createBuffer(count, size, rate) {
      assert.equal(rate, sampleRate)
      assert.equal(count, 2)
      bytes += count * size * 4
      const channels = [new Float32Array(size), new Float32Array(size)]
      return { getChannelData: channel => channels[channel] }
    }
  }
  for (const name of patchNames) {
    const dry = synth(name)
    bytes += dry.byteLength
    const near = housing(context, name, dry, sampleRate)
    if (name !== 'rails' && name !== 'linked') {
      assert.equal(near, undefined)
      continue
    }
    const left = near.getChannelData(0), right = near.getChannelData(1)
    const mono = left.map((v, i) => (v + right[i]) * Math.SQRT1_2)
    const side = left.map((v, i) => (v - right[i]) * Math.SQRT1_2)
    assert.equal(mono.length, dry.length)
    for (let i = 0; i < .02 * sampleRate; i++) assert.ok(Math.abs(mono[i] - dry[i]) < 1e-6)
    for (const channel of [left, right]) {
      assert.ok(channel.every(v => Math.abs(v) < 1))
      assert.equal(Math.abs(channel.at(-1)), 0)
    }
    const width = power(side) / power(mono)
    assert.ok(width > .005 && width < .08, name)
    const second = power(mono, 62, 83) / power(mono, 35, 53)
    assert.ok(name === 'rails' ? second > 4 : second < 2, name)
  }
  assert.ok(bytes < 5 * 1024 * 1024)
})

test('the rail strikes twice while the linked contact holds through the gap', () => {
  const rail = synth('railHit'), beam = synth('punchThrough')
  assert.ok(power(rail, 50, 70) > power(rail, 19, 32) * 3)
  assert.ok(power(beam, 112, 180) > power(beam, 0, 90) * .55)
})

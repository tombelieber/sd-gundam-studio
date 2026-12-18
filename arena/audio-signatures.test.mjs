import assert from 'node:assert/strict'
import test from 'node:test'
import { sampleRate, synth } from './audio-patches.mjs'

function energy(samples, from, to) {
  const a = Math.round(sampleRate * from / 1000)
  const b = Math.round(sampleRate * to / 1000)
  let sum = 0
  for (let i = a; i < b; i++) sum += samples[i] ** 2
  return sum / (b - a)
}

// A one-pole crossover is sufficient here to catch a missing pressure
// layer or a missing upper sheath without freezing a waveform snapshot.
function balance(samples, ms, cutoff, high) {
  const end = Math.round(sampleRate * ms / 1000)
  const pole = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate)
  let low = 0, sum = 0
  for (let i = 0; i < end; i++) {
    low += pole * (samples[i] - low)
    sum += (high ? samples[i] - low : low) ** 2
  }
  return sum / end / energy(samples, 0, ms)
}

test('twin triggers engage immediately while a linked beam swells past ignition', () => {
  for (const name of ['shot','repeater','repeatLeft']) {
    const samples = synth(name)
    assert.ok(energy(samples, 0, 30) > energy(samples, 30, 230) * 1.38, name)
  }
  const linked = synth('linked')
  assert.ok(energy(linked, 0, 30) < energy(linked, 30, 230) * .79)
  assert.ok(balance(linked, 300, 2500, true) > .095)
})

test('guard closes with a latch and the team barrier continues after the catch', () => {
  const guard = synth('guard')
  assert.ok(energy(guard, 148, 180) > 2 * energy(guard, 100, 143))
  const shield = synth('shield')
  assert.ok(energy(shield, 280, 525) > .1 * energy(shield, 0, 130))
  assert.ok(balance(synth('deflect'), 100, 1600, true) > .45)
  assert.ok(balance(synth('deflect'), 100, 280, false) < .08)
})

test('only the damaged pilot hears the second internal blow', () => {
  const hit = synth('hit'), reward = synth('confirm')
  assert.ok(energy(hit, 108, 143) > .4 * energy(hit, 0, 40))
  assert.ok(energy(reward, 108, 143) < .23 * energy(reward, 0, 40))
  for (const name of ['shot','linked','shield','deflect','hit','confirm']) {
    assert.deepEqual(synth(name), synth(name))
  }
})

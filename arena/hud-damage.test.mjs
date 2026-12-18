import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera } from 'three'
import { applyDamage, chunkById, firstStructure } from './destruction.mjs'
import { visibleContact } from './radar.mjs'
import { center, pickTarget } from './sim-aim.mjs'
import { targeting } from './targeting.mjs'

function lane() {
  const me = { id: 0, team: 0, x: 32, y: 0, z: 13, hp: 420, target: 1, weapon: 2 }
  const other = { id: 1, team: 1, x: 32, y: 0, z: -1, hp: 360, maxHp: 420, name: 'Pilot' }
  const state = { players: [me, other], damageChunks: [] }
  const face = firstStructure(center(me), center(other), state.damageChunks)
  const { hp } = chunkById(face.id)
  return { state, me, other, hp, damage: amount => applyDamage(state, face.id, amount) }
}

test('contact radar follows lock visibility through a breach and retains nearby cover', () => {
  const { state, me, other, hp, damage } = lane()
  const compare = clear => {
    assert.equal(visibleContact(state, me, other), clear)
    assert.equal(pickTarget(state, me) === other.id, clear)
  }
  compare(false)
  assert.equal(visibleContact(state, me, { ...other, team: me.team }), true)
  damage(hp - 1)
  compare(false)
  damage(1)
  compare(true)
  assert.equal(visibleContact(state, me, me), false)
  assert.equal(visibleContact(state, me, { ...other, hp: 0 }), false)
  assert.equal(visibleContact(state, me, { ...other, y: 121 }), false)
  me.x = other.x = 38
  compare(false)
})

test('tags need both camera and muzzle sight while confirmed damage follows the visible contact', () => {
  const { state, me, other, hp, damage } = lane()
  const camera = new PerspectiveCamera(54, 16/9, .14, 3500)
  const readout = targeting()
  const labels = []
  const noop = () => {}
  const ctx = new Proxy({
    canvas: { clientWidth: 1280, clientHeight: 720 },
    fillText: label => labels.push(label)
  }, { get: (obj, key) => obj[key] ?? noop })
  const hit = { type: 'hit', id: me.id, target: other.id, amount: 40, ...center(other) }
  let t = 0
  function frame(x, events = []) {
    camera.position.set(x, 1.6, me.z)
    camera.lookAt(other.x, 1.6, other.z)
    camera.updateMatrixWorld()
    labels.length = 0
    t += 1/60
    readout.draw(ctx, state, me, camera, events, 1/60, t, 'en')
    return [labels.includes(other.name), labels.includes('40')]
  }
  assert.deepEqual(frame(32), [false, false])
  damage(hp)
  assert.deepEqual(frame(32, [hit]), [true, true])
  assert.deepEqual(frame(38), [false, false])
  me.x = 38
  assert.deepEqual(frame(32), [false, true])
  state.damageChunks = []
  assert.deepEqual(frame(32), [false, false])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { liftTip } from './locomotion-clearance.mjs'

const deg = THREE.MathUtils.degToRad
const pos = (r, n) => (r.updateMatrixWorld(true), n.getWorldPosition(new THREE.Vector3()))
const yaw = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)

function makeRig({ y = 0.6, lean = 0.2, bank = 30, down = false } = {}) {
  const root = new THREE.Group()
  root.position.set(0, 1.33, 0)
  root.scale.setScalar(0.392)
  if (!down) root.rotation.set(lean, y, deg(bank), 'YXZ')
  const elbow = new THREE.Group()
  root.add(elbow)
  const links = []
  for (let i = 0, cur = elbow; i < 4; i++) {
    const link = new THREE.Group()
    link.position.set(0, down ? -1.17 : -1.32, down ? 0 : 0.25)
    cur.add(link)
    links.push((cur = link))
  }
  root.updateMatrixWorld(true)
  return { root, elbow, tip: links[3], links }
}

test('lifts banked 4-link tip above clearance without stretching or yaw drift', () => {
  const solve = liftTip()
  for (const bank of [-30, 30]) {
    const { root, elbow, tip, links } = makeRig({ bank })
    const e0 = pos(root, elbow),
      t0 = pos(root, tip)
    const len0 = t0.distanceTo(e0),
      yaw0 = yaw(e0, t0)
    const snap = links.map((l) => [...l.position.toArray(), ...l.quaternion.toArray()])
    assert.ok(t0.y < -0.45 && t0.y > -0.55)
    solve(elbow, tip, 0, 1)
    const e1 = pos(root, elbow),
      t1 = pos(root, tip)
    assert.ok(t1.y >= 0.14 - 1e-6 && t1.y < 0.25)
    assert.ok(Math.abs(t1.distanceTo(e1) - len0) < 1e-5)
    assert.ok(Math.abs(yaw(e1, t1) - yaw0) < 1e-4)
    assert.deepEqual(e1.toArray(), e0.toArray())
    assert.deepEqual(elbow.scale.toArray(), [1, 1, 1])
    assert.deepEqual(
      links.map((l) => [...l.position.toArray(), ...l.quaternion.toArray()]),
      snap,
    )
  }
})

test('no-op for blend=0 or clear, half angle at blend=0.5, finite directly-down', () => {
  const solve = liftTip()
  const a = makeRig({ bank: 30 })
  const q0 = a.elbow.quaternion.clone()
  solve(a.elbow, a.tip, 0, 0)
  assert.ok(a.elbow.quaternion.equals(q0))
  solve(a.elbow, a.tip, -2, 1)
  assert.ok(a.elbow.quaternion.equals(q0))
  solve(a.elbow, a.tip, 0, 1)
  const full = q0.angleTo(a.elbow.quaternion)
  a.elbow.quaternion.copy(q0)
  a.root.updateMatrixWorld(true)
  solve(a.elbow, a.tip, 0, 0.5)
  assert.ok(full > 0 && Math.abs(q0.angleTo(a.elbow.quaternion) - full * 0.5) < 1e-4)
  const d = makeRig({ down: true })
  solve(d.elbow, d.tip, 0, 1)
  const td = pos(d.root, d.tip)
  assert.ok(
    [...d.elbow.quaternion.toArray(), ...td.toArray()].every(Number.isFinite) &&
      td.y >= 0.14 - 1e-6 &&
      td.y < 0.25,
  )
})

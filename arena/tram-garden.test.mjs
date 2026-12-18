import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { roadLines } from './roads-data.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadPasses } from './tram-overpass.mjs'
import { gardenParapets } from './tram-garden.mjs'
import { tramBody, tramMotion } from './tram-motion.mjs'

test('Garden Road parapets stay in the peak batch and clear both articulated units', () => {
  const network = streetNetwork(roadLines)
  const trim = [], faces = []
  gardenParapets(network, (a,b,c,d) => {
    trim.push(...a,...b,...c,...a,...c,...d)
    const p = [a,b,c,d].map(q => new T.Vector3(...q))
    faces.push(new T.Triangle(p[0], p[1], p[2]), new T.Triangle(p[0], p[2], p[3]))
  })
  assert.equal(faces.length, 352)
  assert.ok(faces.every(f => f.getArea() > 1e-8))
  const { mesh, switchTo } = roadPasses(network)
  const pos = mesh.geometry.getAttribute('position')
  assert.deepEqual(pos.array.slice(-trim.length), new Float32Array(trim))
  assert.equal(mesh.geometry.getAttribute('color').count, pos.count)
  assert.equal(mesh.visible, false)
  switchTo(true)
  assert.equal(mesh.visible, true)
  switchTo(false)
  assert.equal(mesh.visible, false)
  mesh.geometry.dispose()
  mesh.material.dispose()

  const box = new T.Box3(new T.Vector3(-.40, .01, -1.65), new T.Vector3(.40, .80, 1.65))
  const r = new T.Euler(0,0,0,'YXZ'), inv = new T.Matrix4(), local = new T.Triangle()
  const p = {}, center = new T.Vector3(), bounds = faces.map(f => new T.Box3().setFromPoints([f.a,f.b,f.c]))
  for (const lane of [0,1]) {
    const end = tramMotion(lane ? 0 : 360, lane).s
    for (let i = 0; i <= 155; i++) {
      for (const unit of [0,1]) {
        tramBody(lane, end - i * .04, unit, p)
        inv.makeRotationFromEuler(r.set(p.pitch,p.yaw,0)).setPosition(p.x,p.y,p.z).invert()
        center.set(p.x,p.y,p.z)
        for (let j = 0; j < faces.length; j++) {
          if (bounds[j].distanceToPoint(center) > 1.90) continue
          const f = faces[j]
          local.a.copy(f.a).applyMatrix4(inv)
          local.b.copy(f.b).applyMatrix4(inv)
          local.c.copy(f.c).applyMatrix4(inv)
          if (box.intersectsTriangle(local)) assert.fail('Parapet intersects the train clearance envelope')
        }
      }
    }
  }
})

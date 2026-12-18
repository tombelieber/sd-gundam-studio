import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { tramStops } from './tram-stops.mjs'
import { tramBody, tramLengths } from './tram-motion.mjs'

test('tramStops builds valid compact stop & Barker geometry and honors quality/night hooks', () => {
  const mesh = tramStops()
  assert.equal(mesh.name, 'Peak Tram • Barker Road and intermediate stops')
  assert.equal(mesh.castShadow, false)
  assert.equal(mesh.receiveShadow, true)
  assert.equal(mesh.material.customProgramCacheKey(), 'tramStops_v1')

  const pos = mesh.geometry.getAttribute('position')
  const nrm = mesh.geometry.getAttribute('normal')
  const col = mesh.geometry.getAttribute('color')
  const lamp = mesh.geometry.getAttribute('lamp')
  const idx = mesh.geometry.getIndex()
  assert.ok(pos && nrm && col && lamp && idx)
  assert.equal(nrm.count, pos.count)
  assert.equal(col.count, pos.count)
  assert.equal(lamp.count, pos.count)
  for (let i = 0; i < pos.array.length; i++) assert.ok(Number.isFinite(pos.array[i]))
  assert.ok(mesh.geometry.boundingBox.min.y > 5.0, `stop base fell below hillside minY=${mesh.geometry.boundingBox.min.y}`)

  const triCount = idx.count / 3
  assert.ok(triCount > 100 && triCount < 12000, `unexpected triangle count ${triCount}`)

  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <emissivemap_fragment>',
  }
  mesh.material.onBeforeCompile(shader)
  assert.ok(shader.uniforms.uNight)
  mesh.userData.setNight(0.85)
  assert.equal(shader.uniforms.uNight.value, 0.85)

  mesh.userData.setQuality(0)
  assert.equal(mesh.visible, false)
  mesh.userData.setQuality(1)
  assert.equal(mesh.visible, true)
  mesh.userData.setQuality(2)
  assert.equal(mesh.visible, true)

  mesh.geometry.dispose()
  mesh.material.dispose()
})

test('tramStops leaves zero triangles inside the conservative +-0.40u swept train envelope on both lanes', () => {
  const mesh = tramStops()
  const pos = mesh.geometry.getAttribute('position')
  const idx = mesh.geometry.getIndex()

  const tris = []
  const bounds = []
  for (let i = 0; i < idx.count; i += 3) {
    const a = new T.Vector3().fromBufferAttribute(pos, idx.getX(i))
    const b = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 1))
    const c = new T.Vector3().fromBufferAttribute(pos, idx.getX(i + 2))
    const tr = new T.Triangle(a, b, c)
    tris.push(tr)
    bounds.push(new T.Box3().setFromPoints([a, b, c]))
  }

  // Conservative envelope (+-0.40u half-width, 0.01..0.80u height, +-1.65u length per half-unit)
  const box = new T.Box3(new T.Vector3(-0.40, 0.01, -1.65), new T.Vector3(0.40, 0.80, 1.65))
  const euler = new T.Euler(0, 0, 0, 'YXZ')
  const inv = new T.Matrix4()
  const localTri = new T.Triangle()
  const pose = {}
  const center = new T.Vector3()

  // Sweep every station neighborhood (plus full track every 0.25u, and 0.04u around stations)
  const checkRegions = [
    [25, 45],
    [150, 165],
    [201, 214],
    [239, 252],
  ]
  for (const lane of [0, 1]) {
    const maxS = tramLengths[lane]
    for (const [sA, sB] of checkRegions) {
      for (let s = Math.max(3.43, sA); s <= Math.min(maxS - 3.43, sB); s += 0.04) {
        for (const unit of [0, 1]) {
          tramBody(lane, s, unit, pose)
          inv.makeRotationFromEuler(euler.set(pose.pitch, pose.yaw, 0, 'YXZ')).setPosition(pose.x, pose.y, pose.z).invert()
          center.set(pose.x, pose.y, pose.z)
          for (let j = 0; j < tris.length; j++) {
            if (bounds[j].distanceToPoint(center) > 1.90) continue
            const tr = tris[j]
            localTri.a.copy(tr.a).applyMatrix4(inv)
            localTri.b.copy(tr.b).applyMatrix4(inv)
            localTri.c.copy(tr.c).applyMatrix4(inv)
            if (box.intersectsTriangle(localTri)) {
              assert.fail(`Stop triangle #${j} intersects swept train envelope at lane=${lane}, s=${s.toFixed(2)}, unit=${unit}`)
            }
          }
        }
      }
    }
  }

  mesh.geometry.dispose()
  mesh.material.dispose()
})

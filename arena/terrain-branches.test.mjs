import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { terrain } from './terrain.mjs'
import { sprayMap } from './terrain-sprig.mjs'

test('sprayMap is deterministic 2x2 RGBA with clear borders', () => {
  const [a, b] = [sprayMap(), sprayMap()]
  try {
    for (const { image: im } of [a, b]) assert.ok(im.width === 320 && im.height === 320 && im.data instanceof Uint8Array && im.data.length === 409600)
    assert.deepEqual(a.image.data, b.image.data)
    for (let t = 0; t < 4; t++) {
      let sum = 0
      for (let i = 0; i < 25600; i++) {
        const [x, y] = [i % 160, (i / 160) | 0]
        const al = a.image.data[(((t >> 1) * 160 + y) * 320 + (t & 1) * 160 + x) * 4 + 3]
        if (x < 2 || x >= 158 || y < 2 || y >= 158) assert.equal(al, 0)
        sum += al
      }
      assert.ok(sum >= 25600 * 255 * 0.28 && sum <= 25600 * 255 * 0.79)
    }
  } finally {
    for (const t of [a, b]) t.dispose()
  }
})

test('terrain updates, culls, and disposes upland branches', () => {
  const [scene, cam] = [new T.Scene(), new T.PerspectiveCamera(51, 1.6, 0.1, 1400)]
  const [sys, peak] = [terrain(scene), [[-344, 78.9, 423], [-337, 69.5, 408]]]
  const draw = (p, t) => (p && (cam.position.set(...p), cam.lookAt(...t), cam.updateMatrixWorld()), sys.update(0, 1 / 60, cam, null))
  const hidden = (o = scene.getObjectByName('Upland branches')) => !o || !o.visible || o.count === 0
  let [disposed, mesh] = [-1, null]
  try {
    sys.setQuality(0)
    sys.surveyPeak(true)
    draw(...peak)
    assert.ok(hidden())
    for (const [q, max] of [[2, 384], [1, 176]]) {
      sys.setQuality(q)
      draw()
      mesh = scene.getObjectByName('Upland branches')
      const [idx, m] = [mesh?.geometry?.index, mesh?.instanceMatrix?.array]
      assert.ok(mesh instanceof T.InstancedMesh && mesh.visible && mesh.count >= 1 && mesh.count <= max)
      assert.ok(mesh.material?.map instanceof T.Texture && idx && idx.count > 0 && idx.count % 3 === 0 && idx.count / 3 <= 248)
      assert.ok(m && m.length >= mesh.count * 16 && m.slice(0, mesh.count * 16).every(Number.isFinite))
    }
    mesh.material.map.addEventListener('dispose', () => disposed++)
    disposed = 0
    draw([0, 38, -55], [-320, 80, 440])
    assert.equal(mesh.count, 0)
    sys.setQuality(2)
    draw(...peak)
    assert.ok(mesh.visible && mesh.count > 0 && mesh.count <= 384)
    sys.surveyPeak(false)
    draw()
    sys.setQuality(0)
    draw()
    assert.ok(hidden())
    assert.equal(disposed, 0)
  } finally {
    sys.dispose()
    if (disposed >= 0) assert.equal(disposed, 1)
  }
})

test('terrain.prepareFlightAsync pre-seeds instanceColor and compiles hidden zero-count understorey trunks & upland branches', async () => {
  const scene = new T.Scene()
  const cam = new T.PerspectiveCamera(51, 1.6, 0.1, 1400)
  const sys = terrain(scene)
  try {
    const trunks = scene.getObjectByName('Hardwood trunks and forks')
    assert.ok(trunks instanceof T.InstancedMesh, 'Expected Hardwood trunks and forks')
    assert.ok(trunks.instanceColor, 'trunks must pre-seed instanceColor at creation before compileAsync')
    assert.equal(trunks.count, 0)
    assert.equal(trunks.visible, false)
    const understoreyGroup = trunks.parent
    assert.ok(understoreyGroup && understoreyGroup.visible === false)

    const compiled = new Map()
    let anyCulledDuringCompile = false
    const renderer = {
      async compileAsync(root) {
        root.traverse(obj => {
          if ((obj.isMesh || obj.isPoints || obj.isLine) && obj.frustumCulled) {
            anyCulledDuringCompile = true
          }
          if (obj.name) {
            compiled.set(obj.name, {
              visible: obj.visible,
              frustumCulled: obj.frustumCulled,
              count: obj.isInstancedMesh ? obj.count : null,
              hasInstanceColor: Boolean(obj.instanceColor),
              understoreyVisible: understoreyGroup.visible,
            })
          }
        })
      },
    }

    await sys.prepareFlightAsync(renderer, cam)

    assert.equal(anyCulledDuringCompile, false, 'all compiled terrain meshes must disable frustumCulled during prepareFlightAsync')
    const trunkRec = compiled.get('Hardwood trunks and forks')
    const boughRec = compiled.get('Upland branches')
    assert.ok(trunkRec, 'prepareFlightAsync must compile Hardwood trunks and forks')
    assert.equal(trunkRec.visible, true)
    assert.ok(trunkRec.count >= 1)
    assert.equal(trunkRec.hasInstanceColor, true)
    assert.equal(trunkRec.understoreyVisible, true)

    assert.ok(boughRec, 'prepareFlightAsync must create and compile Upland branches')
    assert.equal(boughRec.visible, true)
    assert.ok(boughRec.count >= 1)
    assert.equal(boughRec.hasInstanceColor, true)

    // Visibility, count, and parent hierarchy restored cleanly after compileAsync
    const boughsMesh = scene.getObjectByName('Upland branches')
    assert.equal(trunks.parent, understoreyGroup)
    assert.equal(boughsMesh.parent, understoreyGroup)
    assert.equal(trunks.visible, false)
    assert.equal(trunks.count, 0)
    assert.equal(boughsMesh.visible, false)
    assert.equal(boughsMesh.count, 0)
    assert.equal(understoreyGroup.visible, false)
  } finally {
    sys.dispose()
  }
})

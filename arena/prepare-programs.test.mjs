import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import { PerspectiveCamera, Scene, Texture } from 'three'
import { boats } from './boats.mjs'
import { forearms } from './forearms.mjs'
import { preparePrograms } from './prepare-programs.mjs'
import { roads } from './roads.mjs'

// Pre-bundle extensionless Studio shader imports (`armament-optics.mjs` -> `stage/spectrum.js`)
// before loading `airspace.mjs`, matching `webgpu-core.test.mjs`.
function loadBundled(relPath) {
  const entry = import.meta.resolve(relPath)
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        format: 'esm',
        write: false,
        external: ['three', 'three/webgpu', 'three/tsl', 'three/addons/*'],
        target: 'es2022',
      })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    },
  })
  return import(entry).finally(() => hook.deregister())
}

await loadBundled('./armament-optics.mjs')
const { prepareHiddenSceneForCompile } = await import('./airspace.mjs')

test('flight shader samples share ship resources and leave no scene or instance behind', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), traffic = boats(scene)
  const original = scene.children.slice()
  const ship = original.find(o => o.isInstancedMesh)
  let disposed = 0, shared = 0
  for (const part of [ship.geometry, ship.material]) part.addEventListener('dispose', () => shared++)
  function compile(samples, view, target) {
    assert.equal(view, camera)
    assert.equal(target, scene)
    assert.equal(samples.parent, null)
    assert.equal(samples.children.length, 2)
    const [wall, moored] = samples.children
    assert.ok(wall.isMesh && !wall.isInstancedMesh)
    assert.ok(moored.isInstancedMesh && moored.instanceColor)
    moored.addEventListener('dispose', () => disposed++)
    for (const mesh of samples.children) {
      assert.equal(mesh.geometry, ship.geometry)
      assert.equal(mesh.material, ship.material)
    }
  }
  try {
    traffic.prepareFlight({compile}, camera)
    assert.throws(() => traffic.prepareFlight({compile(...args) {
      compile(...args)
      throw new Error('interrupted')
    }}, camera), /interrupted/)
    assert.equal(disposed, 2)
    assert.equal(shared, 0)
    assert.deepEqual(scene.children, original)
    assert.equal(scene.getObjectByName('Causeway Bay Typhoon Shelter').children.length, 0)
  } finally {
    traffic.dispose()
  }
  assert.equal(shared, 2)
  assert.equal(scene.children.length, 0)
})

test('the flight-only enclosure is reused and remains hidden outside free flight', () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), pavement = new Texture()
  const streets = roads(scene, pavement)
  const find = () => scene.getObjectByName('Fortress Hill • acoustic enclosure')
  let sample, disposed = 0
  try {
    assert.equal(find(), undefined)
    streets.prepareFlight({compile(mesh, view, target) {
      assert.equal(view, camera)
      assert.equal(target, scene)
      assert.equal(mesh.visible, false)
      sample = mesh
    }}, camera)
    assert.ok(sample?.isMesh)
    sample.material.addEventListener('dispose', () => disposed++)
    for (const airspace of [true, false, true]) {
      streets.update(0, 1/60, camera, {}, {airspace})
      assert.equal(find(), sample)
      assert.equal(sample.visible, airspace)
    }
  } finally {
    streets.dispose()
    pavement.dispose()
  }
  assert.equal(find(), undefined)
  assert.equal(disposed, 1)
})

test('only linked, still-live programs are inspected in bounded idle slices', () => {
  const reads = [], queue = []
  let now = 0
  const host = {document:{}, performance:{now:() => now}, requestIdleCallback:cb => queue.push(cb)}
  const program = (id, ready = true) => ({
    isReady:() => ready, getUniforms() { reads.push(id); now += 1.1 }
  })
  const renderer = {info:{programs:[program(1), program(2, false), program(3), program(4), program(5)]}}
  const tick = (time = 8) => queue.shift()({timeRemaining:() => time})
  preparePrograms(renderer, () => true, host)
  renderer.info.programs.splice(3, 1)
  renderer.info.programs.push(program(6))
  tick(2)
  assert.deepEqual(reads, [])
  tick()
  assert.deepEqual(reads, [1,3])
  tick()
  assert.deepEqual(reads, [1,3,5])
  assert.equal(queue.length, 0)
})

test('preparation stops at activation, expiry, hidden document or context loss', () => {
  for (const reason of ['playing', 'expired', 'hidden', 'lost', 'unsupported']) {
    const queue = []
    let time = 0
    const renderer = {
      info:{programs:[{isReady:() => true, getUniforms:() => assert.fail(reason)}]},
      getContext:() => ({isContextLost:() => reason === 'lost'})
    }
    const host = {document:{hidden:reason === 'hidden'}, performance:{now:() => time}}
    if(reason !== 'unsupported') host.requestIdleCallback = cb => queue.push(cb)
    preparePrograms(renderer, () => reason !== 'playing', host)
    if (reason === 'expired') time = 261
    queue.shift()?.({timeRemaining:() => 20})
    assert.equal(queue.length, 0)
  }
})

test('prepareHiddenSceneForCompile exposes hidden/zero-count meshes, skips noReflection subtrees in mirror mode, and restores cleanly', () => {
  const scene = new Scene()
  const mat = new T.MeshBasicMaterial()
  const box = new T.BoxGeometry(1, 1, 1)

  // 1. Hidden weather mesh inside hidden group (e.g. Harbour scud / Rain curtains / Promenade pools)
  const weatherGroup = new T.Group()
  weatherGroup.visible = false
  const scud = new T.Mesh(box, mat)
  scud.name = 'Harbour scud'
  scud.visible = false
  weatherGroup.add(scud)
  scene.add(weatherGroup)

  // 2. Visible-but-zero-count InstancedMesh (e.g. Island trams)
  const trams = new T.InstancedMesh(box, mat, 8)
  trams.name = 'Island trams'
  trams.count = 0
  trams.visible = true
  scene.add(trams)

  // 3. Hidden zero-instanceCount InstancedBufferGeometry mesh
  const instGeo = new T.InstancedBufferGeometry()
  instGeo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  instGeo.setAttribute('offset', new T.InstancedBufferAttribute(new Float32Array(12), 3))
  instGeo.instanceCount = 0
  const instMesh = new T.Mesh(instGeo, mat)
  instMesh.name = 'Instanced VFX'
  instMesh.visible = false
  scene.add(instMesh)

  // 4. Hidden noReflection subtree (must compile in combat pass, MUST stay hidden in mirror pass)
  const noReflGroup = new T.Group()
  noReflGroup.userData.noReflection = true
  noReflGroup.visible = false
  const noReflMesh = new T.Mesh(box, mat)
  noReflMesh.name = 'NoRefl street'
  noReflMesh.visible = false
  noReflGroup.add(noReflMesh)
  scene.add(noReflGroup)

  const visNoRefl = new T.Mesh(box, mat)
  visNoRefl.userData.noReflection = true
  visNoRefl.visible = true
  scene.add(visNoRefl)

  // 5. Empty-geometry mesh must NOT be unhidden or crash
  const emptyMesh = new T.Mesh(new T.BufferGeometry(), mat)
  emptyMesh.visible = false
  scene.add(emptyMesh)

  // Combat pass (skipNoReflection: false) exposes all valid hidden/zero-count meshes
  const restoreCombat = prepareHiddenSceneForCompile(scene, { skipNoReflection: false })
  assert.equal(weatherGroup.visible, true)
  assert.equal(scud.visible, true)
  assert.equal(scud.frustumCulled, false)
  assert.equal(trams.visible, true)
  assert.equal(trams.count, 1)
  assert.equal(instMesh.visible, true)
  assert.equal(instGeo.instanceCount, 1)
  assert.equal(noReflGroup.visible, true)
  assert.equal(noReflMesh.visible, true)
  assert.equal(emptyMesh.visible, false)

  // Pre-await restoreVisibility hides hidden meshes AND bumped visible-but-empty meshes (zero Hangar flash)
  // while keeping count/instanceCount = 1 alive for compileAsync's async loop!
  restoreCombat.restoreVisibility()
  assert.equal(weatherGroup.visible, false)
  assert.equal(scud.visible, false)
  assert.equal(scud.frustumCulled, true)
  assert.equal(trams.visible, false)
  assert.equal(trams.count, 1)
  assert.equal(instMesh.visible, false)
  assert.equal(instGeo.instanceCount, 1)

  // Final restore returns every property to exact original state
  restoreCombat()
  assert.equal(trams.visible, true)
  assert.equal(trams.count, 0)
  assert.equal(instGeo.instanceCount, 0)
  assert.equal(noReflGroup.visible, false)
  assert.equal(noReflMesh.visible, false)

  // Mirror pass (skipNoReflection: true) skips noReflection subtrees & hides visible noReflection nodes
  const restoreMirror = prepareHiddenSceneForCompile(scene, { skipNoReflection: true })
  assert.equal(scud.visible, true)
  assert.equal(noReflGroup.visible, false)
  assert.equal(noReflMesh.visible, false)
  assert.equal(visNoRefl.visible, false)
  restoreMirror()
  assert.equal(scud.visible, false)
  assert.equal(visNoRefl.visible, true)

  box.dispose()
  instGeo.dispose()
  emptyMesh.geometry.dispose()
  mat.dispose()
})

test('forearms.prepare unhides 1P Optical layer shields during compileAsync and restores visibility in finally', async () => {
  const world = new Scene()
  const camera = new PerspectiveCamera(70, 1.6, 0.08, 300)
  camera.updateMatrixWorld()

  const root = new T.Group(), bones = [], byName = {}
  const addBone = (name, parent) => {
    const b = new T.Bone()
    b.name = name
    parent.add(b)
    byName[name] = b
    bones.push(b)
    return b
  }
  const hub = addBone('ZGMF-X20A', root)
  for (const s of ['L', 'R']) {
    const upper = addBone('Upper arm.' + s, hub)
    const elbow = addBone('Elbow.' + s, upper)
    const wrist = addBone('Wrist.' + s, elbow)
    addBone('Set.' + s, wrist)
  }
  root.updateMatrixWorld(true)
  const pos = [], skin = [], weight = [], idx = []
  bones.forEach((_, i) => {
    pos.push(i, 0, 0, i + 0.1, 0, 0, i, 0.1, 0)
    skin.push(i, 0, 0, 0, i, 0, 0, 0, i, 0, 0, 0)
    weight.push(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
    idx.push(i * 3, i * 3 + 1, i * 3 + 2)
  })
  const geo = new T.BufferGeometry().setIndex(idx)
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(skin, 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weight, 4))
  const asset = { links: bones.map(b => [b.name]), lod: [geo] }
  const mesh = new T.Group()
  mesh.skeleton = new T.Skeleton(bones)
  const pilot = { root, mesh, byName, asset, mat: { userData: { edgeLight: { value: new T.Vector3() } } } }

  const hands = forearms(world, [asset])
  let compiledScene = null
  const opticalVisDuringCompile = []
  const renderer = {
    isWebGPURenderer: true,
    async compileAsync(sc) {
      compiledScene = sc
      sc.traverse(o => {
        if (o.name === 'Optical layer') opticalVisDuringCompile.push(o.visible)
      })
    },
  }
  await hands.prepare(renderer, camera, pilot)

  assert.ok(compiledScene, 'compileAsync must receive forearms scene')
  assert.equal(opticalVisDuringCompile.length, 2, 'Expected both L/R 1P Optical layer shield meshes')
  assert.deepEqual(opticalVisDuringCompile, [true, true], 'Both 1P Optical layer shields must be visible during compileAsync')

  const opticalVisAfter = []
  compiledScene.traverse(o => {
    if (o.name === 'Optical layer') opticalVisAfter.push(o.visible)
  })
  assert.deepEqual(opticalVisAfter, [false, false], 'Both 1P Optical layer shields must restore to visible=false after prepare')
  geo.dispose()
})

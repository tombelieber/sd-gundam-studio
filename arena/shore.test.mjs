import assert from 'node:assert/strict'
import test from 'node:test'
import { Scene, ShaderLib, Texture, Vector3 } from 'three'
import { coast } from './shore-data.mjs'
import { isLand } from './shore.mjs'
import { shores } from './shore-art.mjs'
import { sites } from './skyline-sites.mjs'
import { buildings, nearBuildings, structures } from './skyline-collision.mjs'
import { createBreachField } from './breach-field.mjs'
import { gridOf } from './chunk-layout.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { promenades } from './roads-promenades.mjs'
import { DECK_X, DECK_Z, floorAt } from './map.mjs'

test('the playable harbour matches both banks, narrow passenger piers and open channels', () => {
  for (const [x, z] of [[-109,87],[-165,66],[-80,108],[-74.7,125.3],[0,-80],[75,-48],[174,-209]]) {
    assert.ok(isLand(x,z), 'Missing land at ' + [x,z])
  }
  for (const [x, z] of [[-97,87],[-140,66],[0,-121],[0,162],[400,0],[-391,-311]]) {
    assert.equal(isLand(x,z), false, 'Unexpected land at ' + [x,z])
    assert.equal(floorAt(x,z), -2.6)
  }
  const berths = sites.filter(site => site.lot[4] === -1)
  assert.equal(berths.length, 7)
  for (const berth of berths) {
    assert.ok(isLand(berth.x, berth.z))
    assert.ok(floorAt(berth.x, berth.z) >= berth.h)
  }
  for (let x = -DECK_X; x <= DECK_X; x++) {
    for (let z = -DECK_Z; z <= DECK_Z; z++) assert.equal(isLand(x,z), false)
  }
})

test('row index and shoreline rings agree across horizontal and vertical edges', () => {
  function contains(x, z) {
    let inside = false
    for (const ring of coast) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const a = ring[i + 1], b = ring[j + 1]
        if ((a > z) !== (b > z) && x < ring[i] + (z - a) * (ring[j] - ring[i]) / (b - a)) inside = !inside
      }
    }
    return inside
  }
  for (let z = -440; z <= 440; z += 8) {
    for (let x = -560.01; x <= 560; x += 29) assert.equal(isLand(x,z), contains(x*10,z*10))
  }
})

test('shore detail stays bounded, adapts to weather and releases the scene', () => {
  const scene = new Scene(), shore = shores(scene)
  function workload(quality) {
    shore.setQuality(quality)
    let triangles = 0, calls = 0
    scene.traverseVisible(o => {
      if (!o.isMesh) return
      o.geometry.computeBoundingSphere()
      assert.ok(Number.isFinite(o.geometry.boundingSphere.radius))
      triangles += o.geometry.index.count / 3 * o.count
      ++calls
    })
    assert.ok(calls <= 6 && triangles < 100000)
    return triangles
  }
  const high = workload(2)
  assert.ok(workload(0) < workload(1) && workload(1) < high)
  assert.equal(workload(2), high)
  const ground = scene.getObjectByName('Victoria Harbour • land, seawalls, paving')
  const lights = scene.getObjectByName('Quay • lights')
  const labels = new Set(lights.geometry.getAttribute('gate').array)
  for (let i = 2; i <= 10; i++) assert.ok(labels.has(i))
  const glow = scene.getObjectByName('Promenade • pools of light')
  shore.update(0,0,null,{})
  assert.equal(glow.visible, false)
  const dry = ground.material.roughness, day = lights.material.color.r
  shore.update(1,.1,null,{wet:1,night:1})
  assert.ok(ground.material.roughness < dry)
  assert.ok(lights.material.color.r > day)
  assert.ok(glow.visible && workload(2) > high)
  assert.ok(workload(0) < high)
  assert.equal(glow.visible, false)
  shore.dispose()
  assert.equal(scene.children.length, 0)
})

test('street trees follow solid ground and avoid buildings and walking routes', () => {
  const scene = new Scene(), shore = shores(scene)
  const trees = scene.getObjectByName('Street and park canopies')
  const data = trees.instanceMatrix.array
  assert.ok(trees.count > 1000)
  for (let i = 0; i < trees.count; i++) {
    const j = i * 16 + 12
    const x = data[j], y = data[j + 1], z = data[j + 2]
    assert.ok(isLand(x, z))
    assert.ok(Math.abs(y - terrainHeight(x, z)) < .01)
    assert.equal(nearBuildings(x, z, .54).length, 0)
    // Keep both running track bends and pitch clear at Wan Chai.
    for (const [a,b] of [[234.92,207.48],[237.82,215.51],[240.72,223.54]]) {
      assert.ok((a - x) ** 2 + (b - z) ** 2 > 10 ** 2)
    }
    // Check a repeatable sample directly against the source lines in metres.
    if (i % 47 !== 0) continue
    for (const path of promenades) {
      for (let k = 3; k < path.length; k += 2) {
        const a = path[k - 2], b = path[k - 1]
        const dx = path[k] - a, dz = path[k + 1] - b
        const u = 5 * x - a, v = 5 * z - b
        const t = Math.max(0, Math.min(1, (dx * u + dz * v) / (dx * dx + dz * dz || 1)))
        assert.ok((u - t * dx) ** 2 + (v - t * dz) ** 2 > 4 ** 2)
      }
    }
  }
  shore.dispose()
})


test('shore detail follows the camera and restores distant trees on leaving', () => {
  const scene = new Scene(), shore = shores(scene)
  const trees = scene.getObjectByName('Street and park canopies')
  const near = scene.getObjectByName('Harbour • windblown branches')
  const pier = scene.getObjectByName('Central Pier 7 • boarding galleries')
  const camera = {position:new Vector3()}
  const replaced = trees.geometry.getAttribute('replaced')
  function visit(x,y,z,q){
    camera.position.set(x,y,z)
    shore.setQuality(q)
    shore.update(2,.016,camera,{night:1,wet:1})
    assert.equal(near.visible,near.count>0)
    assert.ok(near.count<=[0,19,42][q])
    assert.equal(replaced.array.reduce((n,v)=>n+v,0),near.count)
    let triangles=0, calls=0
    scene.traverseVisible(o=>{
      if(!o.isMesh) return
      triangles+=o.geometry.index.count/3*o.count
      calls++
    })
    assert.ok(triangles<200000 && calls<=16)
  }
  visit(-105,0,89,2)
  assert.ok(pier.visible && !pier.userData.noReflection)
  visit(-158,0,64,2)
  visit(78,0,-44,2)
  assert.ok(!pier.visible && near.visible)
  visit(78,0,-44,1)
  assert.ok(near.visible && !near.castShadow)
  visit(78,0,-44,0)
  assert.equal(near.count,0)
  visit(78,0,-44,2)
  assert.ok(near.visible)
  visit(78,155,-44,2)
  assert.equal(near.count,0)
  shore.dispose()
})

test('shore borrows both survey maps and releases its shared grain exactly once', () => {
  const scene = new Scene()
  const layer = r => ({texture:new Texture(),west:-r,east:r,north:-r,south:r})
  const atlas = {...layer(500),outer:layer(1000)}
  const shore = shores(scene,atlas)
  const {material} = scene.getObjectByName('Victoria Harbour • land, seawalls, paving')
  const shader = {...ShaderLib.standard,uniforms:{}}
  material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.hkGround.value,atlas.texture)
  assert.equal(shader.uniforms.hkGroundFar.value,atlas.outer.texture)
  let external=0, grain=0
  for(const layer of [atlas,atlas.outer])layer.texture.addEventListener('dispose',()=>external++)
  material.map.addEventListener('dispose',()=>grain++)
  shore.dispose()
  assert.equal(external,0)
  assert.equal(grain,1)
  atlas.texture.dispose()
  atlas.outer.texture.dispose()
})

test('all seven pier lots fracture across both detail tiers, lights and shadows', () => {
  const scene = new Scene(), field = createBreachField(scene), shore = shores(scene)
  const lots = structures.filter(s=>s.site.lot?.[4]===-1).sort((a,b)=>a.site.x-b.site.x)
  assert.equal(lots.length,7)
  const compile = (material, type='standard') => {
    const shader = {...ShaderLib[type], uniforms:{}}
    material.onBeforeCompile(shader)
    return shader
  }
  const byName = name => scene.getObjectByName(name)
  const first = byName('Central Pier 2 • boarding galleries')
  const surface = compile(first.material)
  const shadow = compile(first.customDepthMaterial,'depth')
  const {breachData,pierLimits} = surface.uniforms
  const rows=[]
  for (const [i,{start}] of lots.entries()) {
    const gate=i+2
    const grid=gridOf(buildings[start])
    rows.push([grid.base,grid.hp])
    const pier=byName('Central Pier '+gate+' • boarding galleries')
    assert.equal(pier.material,first.material)
    assert.equal(pier.customDepthMaterial,first.customDepthMaterial)
    assert.ok(pier.geometry.getAttribute('terminal').array.every(v=>v===gate))
    // Outside stairs must sample their parent structure past the roof edge.
    const bounds=pierLimits.value[gate].toArray()
    const expected=[grid.left, grid.back, grid.left+grid.nx*grid.cw, grid.back+grid.nz*grid.cd]
    assert.ok(expected.every((v,k)=>Math.abs(v-bounds[k])<1e-5))
  }
  for(const shader of [surface,shadow]) {
    assert.equal(shader.uniforms.breachData,breachData)
    assert.equal(shader.uniforms.pierLimits.value,pierLimits.value)
    assert.match(shader.fragmentShader,/breachAt\(ferrySurface\(\),true\)/)
  }
  assert.ok(surface.uniforms.harbourLight)
  assert.doesNotMatch(shadow.fragmentShader,/breachFinish/)
  const promenade = byName('Tsim Sha Tsui • curving rail and trellis')
  assert.equal(compile(promenade.material).uniforms.breachData,undefined)
  for(const name of ['Quay • fittings','Quay • lights','Promenade • pools of light']){
    const mesh = byName(name)
    const tags = new Set(mesh.geometry.getAttribute('terminal').array)
    assert.ok(tags.has(0) && tags.size>1)
    if (mesh.isInstancedMesh && !mesh.material.transparent) {
      for(let gate=2;gate<=8;gate++) assert.ok(tags.has(gate))
    }
    const shader = compile(mesh.material,mesh.material.isMeshBasicMaterial?'basic':'standard')
    assert.equal(shader.uniforms.breachData,breachData)
    assert.match(shader.vertexShader,/instanceMatrix\*locationAtPier/)
    assert.match(shader.fragmentShader,/ferryPoint\.w<\.5/)
  }
  const land = byName('Victoria Harbour • land, seawalls, paving')
  assert.equal(land.geometry.getAttribute('surface').array.filter(v=>v===6).length,12)
  assert.match(compile(land.material).fragmentShader,/breachAt\(quay\.w>5\.5/)
  field.update({damageChunks:rows.sort((a,b)=>a[0]-b[0])})
  assert.ok(breachData.value)
  let depthReleases=0, fieldReleases=0
  first.customDepthMaterial.addEventListener('dispose',()=>depthReleases++)
  breachData.value.addEventListener('dispose',()=>fieldReleases++)
  shore.dispose()
  assert.equal(depthReleases,1)
  assert.equal(fieldReleases,0)
  field.dispose()
  assert.equal(fieldReleases,1)
})

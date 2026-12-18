import assert from 'node:assert/strict'
import test from 'node:test'
import { Box3, PerspectiveCamera, Scene, ShaderLib, Texture, Vector3 } from 'three'
import { architecture } from './architecture.mjs'
import { builders } from './landmark-builders.mjs'
import { landmarks } from './landmarks.mjs'
import { orientation } from './lm-survey.mjs'
import { surveyRegistry } from './survey-registry.mjs'

test('all surveyed landmarks fit three district draws and release their buffers', () => {
  assert.deepEqual(Object.keys(builders).sort(), landmarks.map(site => site.key).sort())
  const scene = new Scene()
  const city = architecture(scene, builders)
  assert.equal(scene.children.length, 3)
  let released = 0
  for (const {geometry} of scene.children) {
    geometry.addEventListener('dispose', () => released++)
  }
  city.dispose()
  assert.equal(released, 3)
  assert.equal(scene.children.length, 0)
})

for (const {key,x,z,w,d,h} of landmarks) {
  test(`${key} geometry matches its collision volume and stays within budget`, t => {
    const scene = new Scene()
    const city = architecture(scene, { [key]: builders[key] })
    t.after(() => city.dispose())
    assert.equal(scene.children.length, 1)
    const {geometry} = scene.children[0]
    const {position, normal, panel} = geometry.attributes
    assert.ok(geometry.index.count > 0 && geometry.index.count < 6000*3)
    assert.equal(geometry.index.count % 3, 0)
    assert.ok(geometry.index.array.every(index => index < position.count))
    assert.equal(normal.count, position.count)
    assert.equal(panel.count, position.count)
    const v = new Vector3(), bounds = new Box3()
    const {cos,sin} = orientation({key})
    for (let i = 0; i < position.count; ++i) {
      assert.ok(Number.isFinite(v.fromBufferAttribute(position,i).lengthSq()))
      // Back-project to measured local axes before comparing the oriented box.
      const dx=v.x-x,dz=v.z-z
      bounds.expandByPoint(v.set(x+dx*cos-dz*sin,v.y,z+dz*cos+dx*sin))
      assert.ok(Math.abs(v.fromBufferAttribute(normal,i).lengthSq()-1) < 1e-5)
      if (key !== 'wheel') assert.equal(panel.getW(i), 0)
    }

    // Allow 30 cm for projecting trim, and the narrower sides of tapered towers.
    const {min,max} = bounds
    assert.ok(min.x >= x-w/2-.06 && max.x <= x+w/2+.06)
    assert.ok(min.z >= z-d/2-.06 && max.z <= z+d/2+.06)
    assert.ok(max.x-min.x > w*.7 && max.z-min.z > d*.7)
    assert.ok(Math.abs(min.y+1) < .001)
    assert.ok(Math.abs(max.y-h) < .1)
  })
}

test('the wheel has fixed supports, a single moving axle and individual upright cabin pivots', t => {
  const scene = new Scene()
  const city = architecture(scene, { wheel: builders.wheel })
  t.after(() => city.dispose())
  const {position,panel} = scene.children[0].geometry.attributes
  const {x} = landmarks.find(site => site.key === 'wheel')
  const pivots = new Set()
  const counts = [0,0,0]
  let axleY
  for (let i = 0; i < panel.count; ++i) {
    const mode = panel.getW(i)
    assert.ok(mode === 0 || mode === 1 || mode === 2)
    counts[mode]++
    if (mode === 1) {
      axleY ??= position.getY(i)-panel.getY(i)
      assert.ok(Math.abs(position.getY(i)-panel.getY(i)-axleY) < 1e-5)
      assert.ok(Math.abs(position.getX(i)-panel.getX(i)-x) < 1e-5)
    } else if (mode === 2) {
      pivots.add(`${panel.getX(i)},${panel.getY(i)}`)
    }
  }
  assert.ok(counts.every(n => n > 0))
  assert.equal(pivots.size, 42)
})

// A draw range can change without invalidating the original vertex indices.
// Check the actual landmark IDs submitted to the GPU, including after a resize.
function visibleLandmarks(scene) {
  const result = new Set()
  for (const {visible,geometry} of scene.children) {
    if (!visible) continue
    const {index,attributes,drawRange} = geometry
    const end = Math.min(index.count,drawRange.start+drawRange.count)
    for (let i=drawRange.start; i<end; i+=3) {
      const k = attributes.landmark.getX(index.getX(i))
      assert.equal(attributes.landmark.getX(index.getX(i+1)), k)
      assert.equal(attributes.landmark.getX(index.getX(i+2)), k)
      if(k>=0) result.add(landmarks[k].key)
    }
  }
  return result
}

test('a survey replaces only its own fallback geometry, once and on success', t => {
  const scene = new Scene()
  const city = architecture(scene,builders)
  t.after(() => city.dispose())
  const remaining = new Set(landmarks.map(site=>site.key))
  city.onReady(0)
  city.onReady(-1)
  assert.deepEqual(visibleLandmarks(scene),remaining)
  for (const {id,landmarkKeys} of surveyRegistry.toReversed()) {
    city.onReady(id)
    for (const key of landmarkKeys) remaining.delete(key)
    assert.deepEqual(visibleLandmarks(scene),remaining)
    const versions = scene.children.map(mesh=>mesh.geometry.index.version)
    city.onReady(id)
    assert.deepEqual(scene.children.map(mesh=>mesh.geometry.index.version),versions)
  }
})

test('supplementary collision sites stay visible until their own survey has loaded', t => {
  const scene = new Scene(), city = architecture(scene,builders)
  t.after(() => city.dispose())
  const waiting = new Set(surveyRegistry.filter(zone=>zone.boxes?.length).map(zone=>zone.id))
  const clearances=new Map()
  for(const zone of surveyRegistry) {
    const elevated=(zone.boxes??[]).filter(b=>b[5]> -1).map(b=>b[5])
    if(elevated.length)clearances.set(zone.id,new Set(elevated))
  }
  function fallbackIds() {
    const undersides=new Map()
    const visible=new Set()
    for (const {geometry,visible:draw} of scene.children) {
      if (!draw) continue
      const {index,attributes:{landmark,position,normal},drawRange} = geometry
      const end=Math.min(index.count,drawRange.start+drawRange.count)
      for (let i=drawRange.start;i<end;i+=3) {
        const j=index.getX(i), district=-landmark.getX(j)
        if (district<=0) continue
        assert.ok(Number.isFinite(position.getX(j)+position.getY(j)+position.getZ(j)))
        if(normal.getY(j)<-.001) {
          // Only a registered elevated plate can face down. Its three
          // corners must share the exact clearance and outward winding.
          const y=position.getY(j), levels=clearances.get(district)
          const ground=levels&&[...levels].find(h=>Math.abs(h-y)<.0001)
          assert.notEqual(ground,undefined)
          const k=index.getX(i+1),l=index.getX(i+2)
          for(const v of [j,k,l]) {
            assert.equal(position.getY(v),y)
            assert.ok(normal.getY(v)<-.999)
          }
          const dx=v=>position.getX(v)-position.getX(j)
          const dz=v=>position.getZ(v)-position.getZ(j)
          assert.ok(dz(k)*dx(l)-dx(k)*dz(l)<0)
          if(!undersides.has(district))undersides.set(district,new Set())
          undersides.get(district).add(ground)
        }
        if(normal.getY(j)>.99) visible.add(district)
      }
    }
    for(const [id,heights] of clearances) {
      assert.deepEqual(undersides.get(id),waiting.has(id)?heights:undefined)
    }
    return visible
  }
  assert.deepEqual(fallbackIds(),waiting)
  for(const zone of surveyRegistry.toReversed()) {
    city.onReady(zone.id)
    waiting.delete(zone.id)
    assert.deepEqual(fallbackIds(),waiting)
  }
})

test('rapid turns preserve visible architecture and never restore replaced models', t => {
  const scene = new Scene(), city = architecture(scene,builders)
  t.after(() => city.dispose())
  const camera = new PerspectiveCamera(38,1.5,.14,3500)
  camera.position.set(0,19,0)
  const ready = surveyRegistry.find(zone=>zone.landmarkKeys.length)
  const retired = new Set(ready?.landmarkKeys)
  if (ready) city.onReady(ready.id)
  for (const {x,z,h,key} of [...landmarks,...landmarks.toReversed()]) {
    camera.lookAt(x,h*.6,z)
    camera.updateMatrixWorld()
    city.update(0,0,camera)
    const visible = visibleLandmarks(scene)
    assert.equal(visible.has(key),!retired.has(key),key)
    for (const hidden of retired) assert.ok(!visible.has(hidden))
    assert.ok(visible.size<landmarks.length)
    const versions = scene.children.map(mesh=>mesh.geometry.index.version)
    city.update(1,1/60,camera)
    assert.deepEqual(scene.children.map(mesh=>mesh.geometry.index.version),versions)
  }
})

test('offices, reflection and relief maps follow weather and release without disposing the shared sky', () => {
  const scene = new Scene()
  const sky = new Texture()
  scene.environment = sky
  const city = architecture(scene,{ifc:builders.ifc})
  const shader = {...ShaderLib.standard,uniforms:{}}
  scene.children[0].material.onBeforeCompile(shader)
  const uniforms = shader.uniforms
  city.setQuality(1)
  city.update(0,0,null,{night:.7,wet:1,lightning:.2,cloud:.8})
  assert.equal(uniforms.lmQuality.value,1)
  assert.equal(uniforms.lmSky.value,sky)
  assert.deepEqual(uniforms.lmWeather.value.toArray(),[.7,1,.2,.8])
  let released = 0
  for (const {value} of Object.values(uniforms)) {
    if (value?.isTexture) value.addEventListener('dispose',()=>released++)
  }
  city.dispose()
  assert.equal(released,3)
  sky.dispose()
  assert.equal(released,4)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferGeometry, BufferAttribute, Mesh, Scene, Texture, ShaderLib } from 'three'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'

test('surveyed releases use the original UVs, replace one draw and leave district buffers intact',()=>{
  const scene=new Scene(),light=districtWeather()
  const district=new Map()
  for(const [id,kind] of [[2,6],[8,10],[10,9]]) {
    const geom=new BufferGeometry().setIndex([0,1,2,3,4,5])
    geom.setAttribute('uv',new BufferAttribute(new Float32Array(12),2))
    geom.setAttribute('surfaceClass',new BufferAttribute(Uint8Array.of(0,0,0,kind,kind,kind),1))
    district.set(id,new Mesh(geom,light.material(new Texture())))
  }
  const released=fallingSurvey(scene,light,id=>district.get(id))
  const mesh=new Mesh(),data=new Float32Array(32)
  mesh.geometry.instanceCount=2
  data.set([0,10,0,5,0,0,0,1,12,10,12,0,1,.1,.2,0])
  data.set([0,20,0,5,0,0,0,1,12,10,12,0,1,.2,.3,0],16)
  const group={mesh,data}
  released.update(group)
  assert.equal(mesh.visible,true)
  const sample=new Mesh()
  released.prepare(sample)
  const shader={...ShaderLib.lambert,uniforms:{}}
  sample.children[0].material.onBeforeCompile(shader)
  assert.match(shader.vertexShader,/turnTier\(rotation,arm/)
  assert.match(shader.fragmentShader,/vPoint.y<dropLimit.y/)
  for(const [profile,id] of [[1,2],[2,8],[3,10]]) {
    const source=district.get(id)
    data[12]=data[28]=profile
    mesh.visible=true
    released.update(group)
    const skin=scene.children[0]
    assert.equal(scene.children.length,1)
    assert.equal(mesh.visible,false)
    assert.equal(skin.visible,true)
    assert.deepEqual([...skin.geometry.index.array],[3,4,5])
    assert.equal(skin.geometry.attributes.uv,source.geometry.attributes.uv)
    assert.equal(skin.material.map,source.material.map)
    assert.ok(shader.uniforms.dropPose.value.every(Number.isFinite))
    assert.equal(shader.uniforms.dropCount.value,2)
    assert.ok(shader.uniforms.dropLimit.value.w>shader.uniforms.dropLimit.value.y)
  }
  // Ring-buffer wrap puts upper tiers ahead of lower tiers; sorting preserves the survey skin.
  const wrapped=new Float32Array(64)
  wrapped.set([0,30,0,5,0,0,0,1,12,10,12,0,1,.4,.6,0],0)
  wrapped.set([0,40,0,5,0,0,0,1,12,10,12,0,1,.6,.8,0],16)
  wrapped.set([0,10,0,5,0,0,0,1,12,10,12,0,1,.1,.2,0],32)
  wrapped.set([0,20,0,5,0,0,0,1,12,10,12,0,1,.2,.4,0],48)
  mesh.geometry.instanceCount=4
  mesh.visible=true
  released.update({mesh,data:wrapped})
  assert.equal(mesh.visible,false)
  assert.equal(scene.children[0].visible,true)
  assert.equal(shader.uniforms.dropCount.value,4)
  for(let j=1;j<4;j++) {
    assert.ok(shader.uniforms.dropPose.value[j*16+3]>shader.uniforms.dropPose.value[(j-1)*16+3])
  }
  mesh.geometry.instanceCount=2
  // Mixed collapses cannot be drawn with a single atlas. Keep the shared
  // debris batch, with no overlapping duplicate of the last tower.
  data[28]=1
  mesh.visible=true
  released.update(group)
  assert.equal(mesh.visible,true)
  assert.equal(scene.children[0].visible,false)
  released.dispose()
  assert.equal(scene.children.length,0)
  for(const source of district.values()) {
    assert.ok(source.geometry.attributes.uv)
    assert.equal(source.geometry.index.count,6)
    source.geometry.dispose()
    source.material.map.dispose()
    source.material.dispose()
  }
  for(const item of [sample,mesh]) {
    item.geometry.dispose()
    item.material.dispose()
  }
})

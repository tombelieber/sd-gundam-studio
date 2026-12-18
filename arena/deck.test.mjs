import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, ShaderLib, Texture } from 'three'
import { deck } from './deck.mjs'
import { DECK_X, DECK_Z } from './map.mjs'

function fixture(t) {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  camera.position.set(0,3,26)
  const source = new Texture(), stencils = new Texture()
  let maskDisposed = false, sourceDisposed = false
  source.addEventListener('dispose',()=>{sourceDisposed=true})
  stencils.addEventListener('dispose',()=>{maskDisposed=true})
  const platform = deck(scene,{extensions:{has:()=>false}},source,()=>stencils)
  platform.setQuality(0)
  const [group] = scene.children
  const [floor, boundary] = group.children
  const shader = {...ShaderLib.standard, uniforms:{}}
  floor.material.onBeforeCompile(shader)
  const u = shader.uniforms
  t.after(()=>{
    platform.dispose()
    assert.equal(scene.children.length,0)
    assert.ok(maskDisposed)
    assert.ok(!sourceDisposed)
    source.dispose()
  })
  return {group,floor,boundary,u,platform,camera}
}

test('deck matches the collider in four draws and cannot reflect itself', t=>{
  const {group,floor,boundary,u} = fixture(t)
  assert.equal(group.children.length,4)
  assert.equal(floor.userData.noReflection,true)
  assert.equal(boundary.userData.noReflection,true)
  assert.equal(boundary.geometry.parameters.radiusTop,11)
  floor.geometry.computeBoundingBox()
  const {min,max}=floor.geometry.boundingBox
  assert.deepEqual([min.x,max.x,min.z,max.z],[-DECK_X,DECK_X,-DECK_Z,DECK_Z])
  assert.ok(Math.max(Math.abs(min.y),Math.abs(max.y)) < 1e-6)
  assert.deepEqual(u.deckExtent.value.toArray(),[2*DECK_X,2*DECK_Z])
  assert.equal(u.deckTeam,boundary.material.uniforms.team)
})

test('the capture path follows the local team, contested state and signed progress', t=>{
  const {u,platform,camera}=fixture(t)
  const frame=(team,owner,capture,contested=false)=>{
    platform.update(1,.016,camera,{wet:.8,rain:.35},{owner,capture,contested},{team})
    return u.deckTeam.value.getHex()
  }
  const home=frame(0,0,-1)
  assert.equal(home,frame(1,1,1))
  const rival=frame(1,0,-.4,true)
  assert.notEqual(home,rival)
  assert.equal(u.deckFight.value,1)
  assert.equal(u.deckClaim.value,.4)
  assert.equal(u.deckClaimant.value.getHex(),rival)
  assert.equal(frame(0,1,1),rival)
  frame(1,-1,.62)
  assert.equal(u.deckClaimant.value.getHex(),home)
  assert.equal(u.deckFight.value,0)
  assert.equal(u.deckRain.value,.35)
  assert.equal(u.deckReflection.value,0)
})

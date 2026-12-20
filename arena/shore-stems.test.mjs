import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Scene, Vector3 } from 'three'
import { chunkById } from './destruction.mjs'
import { damageChanges, mergeDamage } from './network-damage.mjs'
import { contact, resolveStructures } from './sim-structures.mjs'
import { shores } from './shore-art.mjs'
import { piercedStem, plantingLayout, STEM_BASE, STEM_END } from './shore-stems.mjs'

const tree=230964
const c=chunkById(tree)
const from={x:c.x-2.2,y:c.y-.16,z:c.z}
const end={...from,x:c.x+1.8}

test('a round crosses leaves and shears a trunk without granting cover or striking behind the hard stop',()=>{
  const {sites}=plantingLayout()
  assert.equal(new Set(sites.map(s=>s.id)).size,sites.length)
  for(const {id,x,z} of sites){
    const stem=chunkById(id)
    assert.ok(id>=STEM_BASE && id<STEM_END && stem.kind==='tree')
    assert.equal(stem.x,x)
    assert.equal(stem.z,z)
  }
  assert.equal(piercedStem(from,end,[]).id,tree)
  assert.equal(piercedStem(from,{...end,x:c.x-.5},[]),null)
  assert.equal(piercedStem(end,from,[]).id,tree)
  const state={time:12,players:[],events:[],damageChunks:[]}
  const queue=[]
  assert.equal(contact(state,queue,{id:0},2,from,end),undefined)
  resolveStructures(state,queue)
  assert.equal(state.events.length,1)
  assert.equal(state.events[0].type,'fracture')
  assert.equal(state.events[0].kind,'tree')
  const [[id,dmg,,tick]]=state.damageChunks
  assert.equal(id,tree)
  assert.equal(dmg,c.hp)
  assert.equal(tick,1200)
  assert.equal(piercedStem(from,end,state.damageChunks),null)
})

test('trunk, close canopy and shadow fall together, settle on late join and return on repair',()=>{
  const scene=new Scene(),shore=shores(scene)
  const batch=scene.getObjectByName('Street and park canopies')
  const near=scene.getObjectByName('Harbour • windblown branches')
  const shade=scene.getObjectByName('Tree contact shadows')
  const camera={position:new Vector3(c.x,c.y+.6,c.z+5.7)}
  const prior=shade.instanceMatrix.array.slice()
  const read=(m,i)=>{const p=new Matrix4();m.getMatrixAt(i,p);return p}
  const stem=()=>read(batch,c.slot)
  const canopy=()=>{
    for(let i=0;i<near.count;i++){
      const m=read(near,i)
      if(Math.abs(m.elements[12]-c.x)<.0001 && Math.abs(m.elements[14]-c.z)<.0001)return m
    }
  }
  const state={time:2,players:[],events:[],damageChunks:[]},queue=[]
  const draw=time=>shore.update(0,.016,camera,{}, {...state,time})
  draw(2)
  const before=stem()
  assert.deepEqual(canopy(),before)
  contact(state,queue,{id:0},7,from,end)
  resolveStructures(state,queue)
  draw(2.35)
  const middle=stem()
  assert.ok(middle.elements[4]>0)
  assert.deepEqual(canopy(),middle)
  assert.notDeepEqual(shade.instanceMatrix.array,prior)
  draw(3)
  const settled=stem()
  assert.ok(settled.elements[5]<middle.elements[5])
  assert.deepEqual(canopy(),settled)
  const late=mergeDamage([],damageChanges(state.damageChunks))
  state.damageChunks=[]
  draw(4)
  assert.deepEqual(stem(),before)
  assert.deepEqual(shade.instanceMatrix.array,prior)
  state.damageChunks=late
  shore.setQuality(0)
  draw(9)
  assert.deepEqual(stem(),settled)
  shore.setQuality(2)
  draw(10)
  assert.deepEqual(canopy(),settled)
  shore.dispose()
})

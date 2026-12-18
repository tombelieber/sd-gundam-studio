import assert from 'node:assert/strict'
import test from 'node:test'
import { applyDamage, chunkById, firstStructure, MAX_DAMAGE_CHUNKS } from './destruction.mjs'
import { freeAirspace } from './free-airspace.mjs'
import { ceilingAt, floorAt } from './map.mjs'
import { damageChanges, mergeDamage } from './network-damage.mjs'
import { displace } from './sim-flight.mjs'
import { contact, resolveStructures } from './sim-structures.mjs'
import { createMatch } from './sim.mjs'

test('a side impact takes down the ferry roof panels on that support, leaving the other half intact',()=>{
  const state=createMatch('flight',.312)
  state.airspace=freeAirspace()
  const x=200.5
  for(const [z,expected] of [
    [164.1,[4257]],
    [170.5,[4258,30301,30302,30303,30304,30305]],
    [175.5,[4259,30306,30307,30308,30309,30310,30311]]
  ]){
    const before=state.damageChunks, impacts=[]
    state.events=[]
    contact(state,impacts,state.players[0],5,{x:187,y:.55,z},{x,y:.55,z})
    assert.equal(impacts.length,1)
    assert.equal(impacts[0].hit.id,expected[0])
    resolveStructures(state,impacts)
    assert.deepEqual(state.events.map(e=>e.target).sort((a,b)=>a-b),expected)
    const rows=state.damageChunks
    assert.deepEqual(mergeDamage(before,damageChanges(rows,before)),rows)
    assert.deepEqual(mergeDamage([],damageChanges(rows)),rows)
    assert.equal(firstStructure({x,y:4,z},{x,y:0,z},rows),null)
    assert.equal(ceilingAt(x,z,0,rows,-1),Infinity)
    assert.equal(floorAt(x,z,.92,rows),-1)
    const pilot={x,z,y:4,vx:0,vy:0,vz:0}
    displace(pilot,0,0,-8,rows,state.airspace)
    assert.equal(pilot.y,-1)
    if(z<175.5) assert.equal(floorAt(x,175.5,.92,rows),2.221)
  }
  assert.equal(state.damageChunks.length,14)
  assert.equal(floorAt(x,170.5,0,createMatch('flight').damageChunks),1.98)
})

test('canopy failure is atomic at the ledger limit and never emits a roof panel twice',()=>{
  const deck=chunkById(4258)
  const state={damageChunks:[]}
  assert.deepEqual(applyDamage(state,deck.id,deck.hp-1),[])
  assert.deepEqual(applyDamage(state,30303,100),[30303])
  assert.deepEqual(applyDamage(state,deck.id,1),[4258,30301,30302,30304,30305])
  assert.deepEqual(applyDamage(state,deck.id,1),[])
  const rows=[]
  for(let id=1;rows.length<MAX_DAMAGE_CHUNKS-2;id++){
    if(id!==deck.id && chunkById(id))rows.push([id,1])
  }
  const almostFull={damageChunks:rows}
  assert.deepEqual(applyDamage(almostFull,deck.id,deck.hp),[])
  assert.equal(almostFull.damageChunks.length,MAX_DAMAGE_CHUNKS-1)
  assert.deepEqual(almostFull.damageChunks.find(([id])=>id===deck.id),[deck.id,deck.hp-1])
  assert.equal(almostFull.damageChunks.some(([id])=>id>=30301),false)
})

test('measured roof panels fall with their own supports and leave neighbouring surfaces intact',()=>{
  const cases=[
    // Support, exposed panel, muzzle, aim and vertical limit after collapse.
    [30310,30311,[211.18,1.765,176.45],[201.18,1.765,176.45],1.241],
    [11123,30326,[201.792,1.64,226.559],[211.6,.5,228.51],-1],
    [11124,30333,[225.546,1.64,230.891],[217.7,.5,229.33],-1],
    [11133,30323,[204.315,1.24,249.806],[196,.1,244.25],-1],
    [3958,30340,[179,1.3,207.3],[179,1.3,217.3],-1],
    [3962,30341,[180.951,1.3,232.108],[179,1.3,222.3],-1],
    [3959,30342,[177.939,1.3,210.309],[181,1.3,217.7],-1],
    [3963,30343,[186.556,1.3,230.875],[181,1.3,222.56],-1]
  ]
  const point=([x,y,z])=>({x,y,z})
  for(const [id,roof,from,to,limit] of cases){
    const s=createMatch('flight',.3),impacts=[]
    s.airspace=freeAirspace()
    const panel=chunkById(roof)
    assert.equal(firstStructure(point(from),panel,[]).id,roof)
    contact(s,impacts,s.players[0],5,point(from),point(to))
    assert.deepEqual(impacts.map(t=>t.hit.id),[id])
    resolveStructures(s,impacts)
    assert.ok(s.damageChunks.some(([k,hp])=>k===roof && hp===panel.hp))
    assert.equal(floorAt(panel.x,panel.z,0,s.damageChunks),limit)
    for(const [k] of s.damageChunks)if(k!==id) {
      const support=chunkById(id),lost=chunkById(k)
      assert.ok(Math.abs(support.x-lost.x)<(support.w+lost.w)/2)
      assert.ok(Math.abs(support.z-lost.z)<(support.d+lost.d)/2)
      assert.ok(lost.y-lost.h/2>=support.y+support.h/2-1e-6)
    }
    assert.deepEqual(applyDamage({},roof,panel.hp),[roof])
  }
})

test('a spanning roof can cantilever from either end until the last bearing fails',()=>{
  for(const [a,b] of [[11123,11124],[11124,11123]]){
    const s={}
    assert.ok(!applyDamage(s,a,999).includes(30331))
    assert.ok(applyDamage(s,b,999).includes(30331))
    assert.ok(!s.damageChunks.some(([id])=>id===30332))
  }
  // A different tower crossing the same space has no load path into the podium.
  assert.deepEqual(applyDamage({},11076,999),[11076,11077,11078,11079])
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { firstStructure, chunkById } from './destruction.mjs'
import { channels, MAX_CHANNELS } from './impact-channel.mjs'
import { contact, resolveStructures } from './sim-structures.mjs'
import { createMatch, join } from './sim.mjs'
import { damageBytes, damageChanges, mergeDamage } from './network-damage.mjs'
import { encodeBinaryFrame, decodeBinaryFrame, encodeFrame, decodeFrame } from './network-wire.mjs'
import { decodeOpenWorldFrame } from './network-binary-ow.mjs'
import { createInterestManager } from './world-interest.mjs'

const from = {x:-152,y:77,z:98}, to = {...from,z:145}
const pilot = {id:0, team:0}
const state = () => ({players:[],events:[],time:1,damageChunks:[]})
function shoot(s,weapon=2,a=from,b=to) {
  const queue = []
  contact(s,queue,pilot,weapon,a,b)
  resolveStructures(s,queue)
  return queue[0].hit
}
function profile(s) {
  const [id,,list] = s.damageChunks.find(row=>row[2])
  return channels(chunkById(id),list)
}

test('concentrated fire drills into the facade and opens a firing line without destroying the neighbouring windows',()=>{
  const s = state()
  const first = shoot(s)
  const initial = s.damageChunks
  const radius = profile(s)[0].radius
  let z = first.z
  for (let i=1;i<8;i++) {
    const hit = shoot(s)
    assert.equal(hit.id, first.id)
    assert.ok(hit.z > z+.1)
    z = hit.z
  }
  assert.equal(initial[0][1],25)
  assert.equal(profile(s).length,1)
  assert.ok(profile(s)[0].radius > 3*radius)
  assert.equal(profile(s)[0].through,true)
  assert.notEqual(firstStructure(from,to,s.damageChunks).id, first.id)
  const off = {...from,y:80.6}
  assert.equal(firstStructure(off,{...to,y:off.y},s.damageChunks).id,first.id)
  for (let i=0;i<8;i++) shoot(s)
  assert.equal(firstStructure(from,to,s.damageChunks),null)
  assert.equal(firstStructure(to,from,s.damageChunks),null)
  const open = s.damageChunks
  shoot(s,2,off,{...to,y:off.y})
  assert.equal(profile(s).length,2)
  assert.equal(firstStructure(from,to,s.damageChunks),null)
  assert.deepEqual(mergeDamage(open,damageChanges(s.damageChunks,open)),s.damageChunks)
})

test('rail, rifle and converging beams leave different cuts along the actual incoming axis',()=>{
  const a = {x:-138,y:73,z:100}, b = {x:-155,y:79,z:132}
  assert.equal(firstStructure(a,{x:-158,y:79,z:130},[]),null,'grazes the empty space beside the tapered crown')
  const [rail,beam,swarm,burst] = [7,2,6,4].map(w=>{
    const s = state()
    const hit = shoot(s,w,a,b)
    const cut = profile(s)[0]
    assert.ok(Math.hypot(hit.x-cut.x,hit.y-cut.y,hit.z-cut.z)<.065)
    assert.ok((cut.dx*-17+cut.dy*6+cut.dz*32)/Math.hypot(17,6,32)>.999)
    return cut
  })
  assert.ok(rail.depth>beam.depth && rail.radius<swarm.radius)
  assert.ok(burst.radius>swarm.radius && swarm.radius>beam.radius)
  assert.ok(burst.through)
})

test('one volley keeps separated hits, bounds the history and does not multiply damage',()=>{
  const s = state(), queue = []
  for (const y of [74.5,76,78,80]) contact(s,queue,pilot,6,{...from,y},{...to,y},.25)
  assert.equal(queue.length,1)
  resolveStructures(s,queue)
  assert.equal(profile(s).length,4)
  assert.equal(s.damageChunks[0][1],110)
  assert.equal(s.events.length,1)
  shoot(s,9)
  assert.ok(profile(s).length<=MAX_CHANNELS)
})

test('JSON, both binary transports, late join and repair carry only changed channels',()=>{
  const s = createMatch('shared-flight',.1,4)
  join(s,0,0,'A')
  join(s,1,1,'B')
  const mgr = createInterestManager(s.players.length), view = mgr.createView()
  let frame, before = []
  for (let i=0;i<4;i++) {
    if (i===3) s.damageChunks = []
    else shoot(s)
    const update = damageChanges(s.damageChunks,before,true)
    if (i!==3) assert.equal(damageBytes(update),14)
    const json = JSON.parse(encodeFrame(s,0,update))
    assert.ok(Array.isArray(json[11]))
    assert.deepEqual(decodeFrame(json,before).damageChunks,s.damageChunks)
    const buf = encodeBinaryFrame(s,0,update)
    assert.deepEqual(decodeBinaryFrame(buf,before).damageChunks,s.damageChunks)
    if (i===0) {
      const c2Len = buf.byteLength >= 8 && new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(buf.byteLength - 4, true) === 0x32434753
        ? 8 + new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(buf.byteLength - 8, true)
        : 0
      const base = c2Len ? buf.subarray(0, buf.length - c2Len) : buf
      const legacy = base.subarray(0, base.length - 8)
      assert.deepEqual(decodeBinaryFrame(legacy,[]).damageChunks,[[95,25]])
      assert.throws(()=>decodeBinaryFrame(base.subarray(0,base.length-1),[]),RangeError)
    }
    mgr.prepare(s)
    frame = decodeOpenWorldFrame(mgr.buildFrame(view,1,s),before,frame)
    const late = decodeOpenWorldFrame(mgr.buildFrame(mgr.createView(),0,s),[],null)
    assert.deepEqual(frame.damageChunks,s.damageChunks)
    assert.deepEqual(late.damageChunks,s.damageChunks)
    assert.equal(damageChanges(s.damageChunks,s.damageChunks,true),null)
    before = frame.damageChunks
  }
  for (const cuts of [[[0,[1]]],[[1,[2**40]]],[[0,Array(8).fill(2**41)]]]) {
    assert.throws(()=>mergeDamage([],{pairs:[95,25],cuts}),RangeError)
  }
})

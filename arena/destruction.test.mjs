import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_DAMAGE_CHUNKS, applyDamage, chunkBuilding, chunkById, chunkDamage,
  chunkNeighbor, firstStructure
} from './destruction.mjs'
import { gridOf } from './chunk-layout.mjs'
import { blocked, ceilingAt, floorAt, nearby, obstruction } from './map.mjs'
import { buildings } from './skyline-collision.mjs'

const v = (x,y,z) => ({x,y,z})
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-6, a+' != '+b)
const front = v(-151,19,90), rear = v(-151,19,143)
function tunnel() {
  const state={damageChunks:[]}
  for(let i=0;i<2;i++) {
    const hit=firstStructure(front,rear,state.damageChunks)
    const cell=chunkById(hit.id)
    assert.equal(chunkBuilding(cell.building).landmark.key,'ifc')
    assert.deepEqual(applyDamage(state,hit.id,cell.hp),[hit.id])
  }
  return state
}

test('all physical cells have finite volumes and reciprocal neighbors within their own building', () => {
  const end=gridOf(buildings.findLast(b=>gridOf(b))).end
  let occupied=0
  for(let id=1;id<end;id++) {
    const p=chunkById(id)
    if(!p) continue // Empty corners of a rotated or concave lot.
    occupied++
    assert.ok(Number.isFinite(p.x+p.y+p.z))
    for(const span of [p.w,p.h,p.d]) assert.ok(span>0 && span<=8.000001)
    for(const bit of [1,2,4,8,16,32]) {
      const neighbor=chunkNeighbor(id,bit)
      assert.equal(Boolean(p.faces&bit),!neighbor)
      if(neighbor) {
        assert.equal(chunkById(neighbor).building,p.building)
        assert.equal(chunkNeighbor(neighbor,bit&21 ? bit*2 : bit/2),id)
      }
    }
  }
  assert.ok(occupied>29000)
  assert.equal(chunkById(end),null)
})

test('damage snapshots are immutable, sorted, and isolated between rooms', () => {
  const a=v(14,3,30), b=v(14,3,45)
  const cell=chunkById(firstStructure(a,b).id)
  const other=chunkNeighbor(cell.id,1)
  const s={damageChunks:[]}
  for(const invalid of [0,-1,NaN,1.5,Infinity,1e8,'constructor']) {
    assert.equal(chunkById(invalid),null)
    assert.equal(chunkBuilding(invalid),null)
    assert.deepEqual(applyDamage(s,invalid,25),[])
  }
  for(const amount of [-1,0,NaN,Infinity,.9]) assert.deepEqual(applyDamage(s,cell.id,amount),[])
  assert.deepEqual(s.damageChunks,[])
  applyDamage(s,other,12)
  applyDamage(s,cell.id,cell.hp-1)
  const before=Object.freeze(s.damageChunks)
  before.forEach(Object.freeze)
  assert.deepEqual(before,[[cell.id,cell.hp-1],[other,12]])
  assert.equal(nearby(14,38,0,before)[0],nearby(14,38,0)[0])
  close(obstruction(a,b,0,before),1/3)
  assert.deepEqual(applyDamage(s,cell.id,999),[cell.id])
  assert.equal(chunkDamage(s.damageChunks,cell.id),cell.hp)
  assert.notEqual(s.damageChunks[0],before[0])
  assert.equal(s.damageChunks[1],before[1])
  assert.equal(blocked(a,b,0,before),true)
  assert.equal(blocked(a,b,.92,s.damageChunks),false)
  assert.equal(floorAt(14,38,.92,s.damageChunks,0),0)
  assert.equal(floorAt(20,38,.92,s.damageChunks,0),8)
  assert.equal(nearby(14,38,.92,s.damageChunks).length,0)
  assert.equal(firstStructure(a,b,s.damageChunks),null)
  assert.ok(blocked(v(14,1,38),v(14,-1,38),0,s.damageChunks))
  const after=s.damageChunks
  assert.deepEqual(applyDamage(s,cell.id,20),[])
  assert.equal(s.damageChunks,after)
})

test('the surviving walls of a two-sided opening agree for projectiles, pilots and falling fragments', () => {
  const s=tunnel(), rows=s.damageChunks
  const cell=chunkById(rows[0][0])
  const low=cell.y-cell.h/2, high=cell.y+cell.h/2
  assert.equal(blocked(front,rear,.92,rows),false)
  assert.equal(blocked(rear,front,.92,rows),false)
  assert.ok(blocked(v(-146,19,112),v(-146,19,139),.92,rows))
  assert.ok(floorAt(-146,124,.92,rows,17)>70)
  assert.ok(floorAt(-146,124,.92,rows,17,0)<17)
  for(const z of [124,126.28,129]) {
    close(floorAt(-151,z,.92,rows,17),low)
    close(floorAt(-151,z,.92,rows,19,0),low)
    close(ceilingAt(-151,z,.92,rows,17),high)
    assert.ok(floorAt(-151,z,.92,rows)>70)
    assert.ok(floorAt(-151,z,.92,rows,high-3.2+.001)>high)
    close(floorAt(-151,z,.92,rows,high-3.2),low)
    const slabs=nearby(-151,z,0,rows)
    assert.ok(slabs.some(box=>Math.abs(box.h-low)<1e-6))
    assert.ok(slabs.some(box=>Math.abs(box.base-high)<1e-6))
    assert.ok(!slabs.some(box=>box.h>low+1e-6 && (box.base??-1)<high-1e-6))
    const origin=v(-151,19,z)
    close(firstStructure(origin,v(-151,22,z),rows).y,high)
    close(firstStructure(origin,v(-151,13,z),rows).y,low)
  }
})

test('load-bearing failure propagates bottom-up while preserving the supported lower storeys', () => {
  const s=tunnel(), id=s.damageChunks[0][0]
  const loss=chunkNeighbor(id,1), p=chunkById(loss)
  const fallen=applyDamage(s,loss,p.hp)
  assert.ok(fallen.length>30)
  let last=p.y
  for(const target of fallen) {
    const cell=chunkById(target)
    assert.ok(cell.y>=last)
    assert.equal(cell.building,p.building)
    assert.equal(chunkDamage(s.damageChunks,target),cell.hp)
    last=cell.y
  }
  assert.equal(chunkDamage(s.damageChunks,chunkNeighbor(id,8)),0)
  close(floorAt(-151,124,.92,s.damageChunks),p.y-p.h*.5)
  assert.equal(ceilingAt(-151,124,.92,s.damageChunks,17),Infinity)
})

test('staggered breaches fail when the upper floor loses its last connection to a pier', () => {
  const s=tunnel(), west=s.damageChunks.map(([id])=>id)
  const upperWest=west.map(id=>chunkNeighbor(id,4))
  const upperEast=upperWest.map(id=>chunkNeighbor(id,1))
  const hp=chunkById(west[0]).hp
  assert.deepEqual(applyDamage(s,upperEast[0],hp),[upperEast[0]])
  for(const id of upperWest) assert.equal(chunkDamage(s.damageChunks,id),0)
  const fallen=applyDamage(s,upperEast[1],hp)
  for(const id of upperWest) assert.ok(fallen.includes(id))
  assert.ok(fallen.some(id=>chunkById(id).faces&4))
  for(const id of west) assert.equal(chunkDamage(s.damageChunks,chunkNeighbor(id,1)),0)
})

test('a downhill shot can open the exposed foundation below a surveyed street level', () => {
  const point=v(-156.48,3.57,303.85)
  const s={damageChunks:[]}
  const hit=firstStructure(point,point)
  const p=chunkById(hit.id)
  assert.ok(p.plinth<point.y && point.y<p.y-p.h/2)
  assert.equal(p.plinth,Math.max(-3,chunkBuilding(p.building).ground-9))
  assert.ok(blocked(point,point))
  applyDamage(s,p.id,p.hp-1)
  assert.ok(blocked(point,point,0,s.damageChunks))
  applyDamage(s,p.id,1)
  assert.equal(blocked(point,point,0,s.damageChunks),false)
  assert.equal(firstStructure(point,point,s.damageChunks),null)
  assert.ok(floorAt(point.x,point.z,0,s.damageChunks,point.y,0)<point.y)
})

test('a shot ending exactly on a rotated wall or at the floor of a breach still makes contact', () => {
  const p=v(-156.23769550131823,10.23636,126.2223454234368)
  const hit=firstStructure(p,p)
  assert.equal(chunkBuilding(chunkById(hit.id).building).landmark.key,'ifc')
  // This rotated edge is on the projecting podium, outside the narrower
  // glazed shaft. The old unbroken prism extended it to the tower crown.
  close(floorAt(p.x,p.z),13)
  close(Math.max(...nearby(p.x,p.z,0).map(slab=>slab.h)),13)
  close(firstStructure({...p,y:85},p).y,13)
  assert.equal(firstStructure({...p,y:85},{...p,y:13.001}),null)
  assert.ok(floorAt(-148.78,126.28)>80)
  const surface=v(-104.17407612220288,21.044000000000004,253.32833106960211)
  const above={...surface,y:surface.y+.2}
  const hole=firstStructure(above,above)
  const rows=[[hole.id,chunkById(hole.id).hp]]
  const floor=firstStructure(above,surface,rows)
  assert.equal(floor.id,chunkNeighbor(hole.id,8))
  close(floor.t,1)
  assert.equal(firstStructure(above,{...surface,y:surface.y+1e-6},rows),null)
})

test('a full ledger never publishes partial unsupported floors', () => {
  const s=tunnel()
  const loss=chunkNeighbor(s.damageChunks[0][0],1)
  for(let i=200;s.damageChunks.length<MAX_DAMAGE_CHUNKS-2;i++) {
    if(chunkById(i)) s.damageChunks.push([i,1])
  }
  const old=s.damageChunks
  assert.deepEqual(applyDamage(s,loss,1000),[])
  assert.equal(s.damageChunks.length,old.length+1)
  assert.equal(chunkDamage(s.damageChunks,loss),chunkById(loss).hp-1)
  assert.equal(chunkDamage(s.damageChunks,chunkNeighbor(loss,4)),0)
  applyDamage(s,1,1)
  const full=s.damageChunks
  assert.equal(full.length,MAX_DAMAGE_CHUNKS)
  assert.deepEqual(applyDamage(s,2,1000),[])
  assert.equal(s.damageChunks,full)
  assert.deepEqual(applyDamage(s,1,1000),[1])
  assert.equal(s.damageChunks.length,MAX_DAMAGE_CHUNKS)
})

test('collapsed sectionLost bay clears corner collision only when the storey above is AABB-erased', async () => {
  const { cutChannel } = await import('./impact-channel.mjs')
  const { sectionLost } = await import('./impact-support.mjs')
  const id = 55, c = chunkById(id), above = chunkNeighbor(id, 4)
  const list = cutChannel(c, undefined, { x: c.x, y: c.y, z: c.z - 20 }, { x: c.x, y: c.y, z: c.z - c.d / 2 }, 8, c.hp, true)
  assert.equal(sectionLost(c, list), true)
  const cornerA = v(c.x + c.w * 0.48, c.y, c.z - c.d / 2 - 2)
  const cornerB = v(c.x + c.w * 0.48, c.y, c.z + c.d * 0.45)
  // Upper storey intact -> corner outside bore still blocks ray.
  assert.ok(firstStructure(cornerA, cornerB, [[id, c.hp, list]])?.id === id)
  // Upper storey AABB-erased -> collapsed lower sectionLost bay clears corner completely.
  const rows = [[id, c.hp, list], [above, chunkById(above).hp]].sort((a, b) => a[0] - b[0])
  assert.equal(firstStructure(cornerA, cornerB, rows), null)
  assert.ok(floorAt(c.x + c.w * 0.48, c.z, 0, rows, c.y) < c.y)
})

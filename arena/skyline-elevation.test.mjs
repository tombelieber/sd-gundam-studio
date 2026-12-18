import assert from 'node:assert/strict'
import test from 'node:test'
import { surveyContactDistricts } from './survey-registry.mjs'

test('a raised tower has an open underside, including after the podium is breached', async () => {
  // Initialise this test process's simulation with a small fixture over clear water.
  const fixture = {boxes:[
    [100,0,6,4,28.76,9.5], [112,0,3,4,6,0], [124,0,3,4,6],
    [136,0,6,4,9.5], [136,0,6,4,28.76,9.5]
  ]}
  surveyContactDistricts.push(fixture)
  try {
    const {buildings,structures,nearBuildings} = await import('./skyline-collision.mjs')
    const {chunkById,gridOf} = await import('./chunk-layout.mjs')
    const {applyDamage,firstStructure} = await import('./destruction.mjs')
    const {ceilingAt,floorAt} = await import('./map.mjs')
    const {displace} = await import('./sim-flight.mjs')
    const [tower,zero,legacy,podium,hotel] = structures.slice(-5).map(s=>buildings[s.start])
    assert.deepEqual(legacy,{x:124,z:0,w:3,d:4,h:6})
    assert.equal(gridOf(legacy).ground,-1)
    assert.deepEqual(zero,{x:112,z:0,w:3,d:4,h:6,ground:0,base:0})
    assert.equal(gridOf(zero).ground,0)
    assert.ok(nearBuildings(100,0,0).includes(tower))
    assert.equal(tower.base,9.5)
    const grid = gridOf(tower)
    assert.equal(grid.ground,9.5)
    assert.equal(grid.plinth,9.5)
    assert.equal(grid.ny,3)
    const first = chunkById(grid.base), last = chunkById(grid.end-1)
    assert.equal(first.building,grid.id)
    assert.ok(Math.abs(first.y-first.h/2-tower.base)<1e-8)
    assert.ok(Math.abs(last.y+last.h/2-tower.h)<1e-8)
    const ray = y => firstStructure({x:95,y,z:0},{x:105,y,z:0},[])
    assert.equal(ray(4),null)
    assert.equal(ray(10).id,first.id)

    function checkPassage(box,rows) {
      const {x,z,h,base} = box
      assert.equal(floorAt(x,z,.92,rows,0),-2.6)
      assert.equal(floorAt(x,z,.92,rows,h),h)
      assert.equal(ceilingAt(x,z,.92,rows,0),base)
      const p = {x,z,y:0,vx:0,vy:0,vz:0}
      displace(p,0,0,15,rows)
      assert.equal(p.y,base-3.2)
      assert.equal(floorAt(x,z,.92,rows,p.y),-2.6)
      assert.equal(floorAt(x,z,.92,rows,p.y+.01),h)
    }
    checkPassage(tower,[])
    const state = {damageChunks:[]}
    const support = gridOf(podium)
    assert.equal(firstStructure({x:136,y:1,z:0},{x:136,y:12,z:0},[]).id,support.base)
    applyDamage(state,support.base,support.hp)
    checkPassage(hotel,state.damageChunks)
    const g = gridOf(hotel)
    assert.equal(firstStructure({x:136,y:1,z:0},{x:136,y:12,z:0},state.damageChunks).id,g.base)
    applyDamage(state,g.base,g.hp)
    assert.equal(ceilingAt(136,0,.92,state.damageChunks,0),Infinity)
    assert.equal(floorAt(136,0,.92,state.damageChunks,0),-2.6)
  } finally {
    surveyContactDistricts.pop()
  }
})

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { gridOf } from './chunk-layout.mjs'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
import { ceilingAt, floorAt, obstruction } from './map.mjs'
import { move } from './sim-flight.mjs'
import { createMatch } from './sim.mjs'
import { buildings, structures } from './skyline-collision.mjs'
import { outlines } from './skyline-data.mjs'
import { sites } from './skyline-sites.mjs'
import { surveyContactDistricts, surveyRegistry, surveyRoofOf, surveySlotsOf } from './survey-registry.mjs'

const digest = values => createHash('sha256').update(JSON.stringify(values)).digest('hex')

test('new survey bodies preserve every existing contact, cell range and damage tier', () => {
  const rows = surveyContactDistricts.flatMap(area=>area.boxes.map(box=>[area.id,...box]))
  const areas = surveyRegistry.filter(area=>area.boxes.length)
  assert.equal(surveyContactDistricts.length,areas.length)
  assert.deepEqual(new Set(surveyContactDistricts),new Set(areas))
  // The first groups include West Kowloon, the ICC canopy and Wan Chai.
  // Lock coordinates as well as the IDs because two otherwise
  // interchangeable single-cell buildings can have identical damage values.
  assert.equal(digest(rows.slice(0,156)),'003ac127db69c2b2ab9bbeda22cfe3bcf2e4b5756fa7631d7e93a0707772f9c0')
  assert.equal(digest(rows.slice(0,190)),'f98b61d8d83e5fc21e98b550377d2308b0ca1cc73d903acf5389f92c9700ec09')
  assert.equal(digest(rows.slice(0,197)),'e9bb65995095ac435f57b2caa4c5f96a50473363625ab705583187411193073a')
  assert.equal(digest(rows.slice(0,252)),'1cf8b943b3cb1ff63147b5481486d8ef9a28f57a54d9a980590b92d1ff6b1dc5')
  assert.equal(digest(rows.slice(0,313)),'b80b44e42a6c0dbb8dcb681f58b1d187e3174f351f8af95b4cb0848ce02fbb9b')
  assert.equal(digest(rows.slice(0,361)),'83c0c79d1377fe348cb9d8b43951871829613ee2184c1db3e2c46ed5862a817b')
  const ids = structures.slice(0,12407).map(({start})=>{
    const g = gridOf(buildings[start])
    return [g.id,g.base,g.end,g.ny,g.hp]
  })
  assert.equal(digest(ids.slice(0,12202)),'c7f347e06eb181903693ef52fd741b46131a378977730d4e4cc4cb58c4c22a96')
  assert.equal(digest(ids.slice(0,12236)),'12c7f6843f170eff3b9914c55c174a2cd9b0632a66df8c3983b3b22845541ba2')
  assert.equal(digest(ids.slice(0,12243)),'7bfb7cb9d2ae564a2f6889d7bf8f393b4fe41ce40c14c10734b7104d7b893f49')
  assert.equal(digest(ids.slice(0,12298)),'8dbad31d27b369cd74156ef09c7d325107168476fdf31bb034c200ee096a26ed')
  assert.equal(digest(ids.slice(0,12359)),'d1c29b201d91a20d54a2690442bd689705ecc6d3ac5d3c591fb3fd4e0596fcee')
  assert.equal(digest(ids),'021874f0a1a9cd423c2cc21345b0b736fe76d2c23cf246261611513284918bb9')
  const first = structures.length-rows.length
  for (const [i,[,x,z,w,d,h,ground=-1]] of rows.entries()) {
    const {site,start} = structures[first+i]
    assert.deepEqual([site.x,site.z,site.w,site.d,site.h],[x,z,w,d,h])
    const g = gridOf(buildings[start])
    assert.ok(ground<h && g.ground===ground && g.plinth===ground)
  }
})

test('measured roofs retain the previous cell count for every original building', () => {
  const changes = new Map()
  for (const {roofs,outlineIndices} of surveyRegistry) {
    for (const [index,roof,slots] of roofs) {
      const lot = outlines[index]
      assert.ok(lot && outlineIndices.includes(index) && !changes.has(lot))
      changes.set(lot,roof)
      assert.equal(surveyRoofOf(lot),roof)
      assert.equal(surveySlotsOf(lot),slots)
    }
  }
  assert.ok(changes.size>0)
  const original = new Set(sites)
  for (const {site,start,end} of structures) {
    if (!original.delete(site)) continue
    const {lot,ground,h} = site
    const previous = Math.max(ground,Math.min(ground+10,lot[3]/10-3)) + lot[2]/10
    const layers = Math.max(1,Math.ceil((previous-ground)/8))
    assert.equal(h,changes.get(lot) ?? previous)
    assert.ok(h>ground)
    const grid = gridOf(buildings[start])
    assert.equal(grid.ny,layers)
    assert.ok(Math.abs(grid.ch*layers-(h-ground))<1e-8)
    if (surveySlotsOf(lot)) assert.equal(surveySlotsOf(lot),layers)
    if (!changes.delete(lot)) continue
    for (let i=start; i<end; ++i) assert.equal(buildings[i].h,h)
  }
  assert.equal(original.size,0)
  assert.equal(changes.size,0)
})

test('roof damage in one match leaves the next match and static lot mapping untouched', () => {
  const changed = structures.filter(({site})=>surveyRoofOf(site.lot)!==undefined)
  assert.ok(changed.length>0)
  for (const {site,start} of changed) {
    const grid = gridOf(buildings[start])
    let roof
    for (let i=grid.end-grid.stride; i<grid.end && !roof; ++i) roof=chunkById(i)
    assert.ok(roof && Math.abs(roof.y+roof.h/2-site.h)<1e-8)
    const first = createMatch('deck',.25)
    applyDamage(first,roof.id,roof.hp)
    assert.equal(chunkDamage(first.damageChunks,roof.id),roof.hp)
    const next = createMatch('relay',.25)
    assert.equal(chunkDamage(next.damageChunks,roof.id),0)
    assert.deepEqual(chunkById(roof.id),roof)
    assert.equal(surveyRoofOf(site.lot),site.h)
  }
})

test('new waterfront contours preserve every historical support column and damage face', () => {
  const slots = []
  for (let id=1; id<=30239; id++) {
    const c = chunkById(id)
    slots.push(c ? [id,c.building,c.hp,c.glass,c.faces] : null)
  }
  // A concave footprint can lose cells even when its rectangular grid
  // and ID range are unchanged. Existing replays must retain both.
  assert.equal(digest(slots.slice(0,30184)),'b037a4516c3cd136f706b0871fb73503b8f8d00e446161d7bb5caceb334da485')
  assert.equal(digest(slots),'44b973635e3b734250722a9ce533c2f6486c6285f798d2d6b3dcbc32469b5490')
})

test('a pilot can enter Ocean Centre court while the rear wall remains solid', () => {
  const shore = {x:29,y:6,z:-112}
  const patio = {x:42,y:6,z:-112}
  assert.ok(floorAt(39,-112,.92)<2)
  assert.equal(obstruction(shore,patio,.92),1)
  assert.ok(obstruction(shore,{...patio,x:50},.92)<1)
  assert.equal(floorAt(48,-112,.92),10.23)
})

test('all three ferry walkways support landings and leave the measured approaches open', () => {
  for (const [x,z,top,soffit] of [
    [-306.35,55.6,2.631,1.413],[-290.7,58.7,2.622,1.318],[-285.6,39.7,2.623,1.354]
  ]) {
    const pilot = createMatch().players[0]
    const cross = y=>obstruction({x:x-4,y,z},{x:x+4,y,z},.01)
    const water = floorAt(x,z,.92,[],-2.6)
    assert.equal(water,-2.6)
    assert.equal(ceilingAt(x,z,.92,[],water),soffit)
    assert.equal(cross(.7),1)
    assert.ok(cross(2)<1)
    Object.assign(pilot,{x:x-4,z,y:water})
    for (let i=0; i<15; i++) {
      move(pilot,{mx:1},1/30,true)
      assert.equal(pilot.y,water)
    }
    assert.ok(pilot.x>x+3)
    Object.assign(pilot,{x,z,y:9,vx:0,vy:0,vz:0})
    for (let i=0; i<25; i++) move(pilot,{dive:true},1/30,true)
    assert.equal(pilot.y,top)
  }
})

test('the helipad casts a low ceiling while leaving crossfire over the sheds', () => {
  const x=-291,z=50
  const cross = y=>obstruction({x:x-4,y,z},{x:x+4,y,z},.01)
  assert.equal(floorAt(x,z,.92),5.781)
  assert.equal(ceilingAt(x,z,0,[],3.75),5.396)
  assert.equal(cross(4.6),1)
  assert.ok(cross(5.5)<1)
})

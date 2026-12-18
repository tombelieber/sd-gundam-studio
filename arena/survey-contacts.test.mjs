import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { gridOf } from './chunk-layout.mjs'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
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
  const ids = structures.slice(0,12243).map(({start})=>{
    const g = gridOf(buildings[start])
    return [g.id,g.base,g.end,g.ny,g.hp]
  })
  assert.equal(digest(ids.slice(0,12202)),'c7f347e06eb181903693ef52fd741b46131a378977730d4e4cc4cb58c4c22a96')
  assert.equal(digest(ids.slice(0,12236)),'12c7f6843f170eff3b9914c55c174a2cd9b0632a66df8c3983b3b22845541ba2')
  assert.equal(digest(ids),'7bfb7cb9d2ae564a2f6889d7bf8f393b4fe41ce40c14c10734b7104d7b893f49')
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

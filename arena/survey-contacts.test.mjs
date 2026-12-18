import assert from 'node:assert/strict'
import test from 'node:test'
import { gridOf } from './chunk-layout.mjs'
import { applyDamage, chunkById, chunkDamage } from './destruction.mjs'
import { createMatch } from './sim.mjs'
import { buildings, structures } from './skyline-collision.mjs'
import { outlines } from './skyline-data.mjs'
import { sites } from './skyline-sites.mjs'
import { surveyRegistry, surveyRoofOf, surveySlotsOf } from './survey-registry.mjs'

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

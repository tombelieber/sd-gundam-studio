import test from 'node:test'
import assert from 'node:assert/strict'
import { blocked, boxes, DECK_X, DECK_Z, floorAt, groundAt, nearby, obstruction } from './map.mjs'
import { bridgeAt } from './roads-bridges.mjs'
import { buildings } from './skyline-collision.mjs'

const v = (x, y, z) => ({x, y, z})
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-7, `${a} ≠ ${b}`)

test('cover is rotationally fair and leaves the point, spawns and flanking lanes open', () => {
  for (const b of boxes) {
    const dx = Math.abs(b.x)-b.w/2
    const dz = Math.max(0, Math.abs(b.z)-b.d/2)
    assert.ok(Math.hypot(dx,dz) >= 12)
    assert.ok(Math.abs(b.x)+b.w/2 < DECK_X)
    assert.ok(Math.abs(b.z)+b.d/2 < DECK_Z)
    assert.ok(boxes.some(m => m.x === -b.x && m.z === -b.z && m.w === b.w &&
      m.d === b.d && m.h === b.h && m.kind === b.kind))
    for (const m of boxes) {
      if (m !== b) assert.ok(Math.abs(m.x-b.x) >= (m.w+b.w)/2 || Math.abs(m.z-b.z) >= (m.d+b.d)/2)
    }
    assert.equal(floorAt(b.x,b.z),b.h)
    assert.ok(nearby(b.x,b.z,0).includes(b))
    close(obstruction(v(b.x,12,b.z),v(b.x,0,b.z)), (12-b.h)/12)
  }
  for (const sign of [-1,1]) {
    for (const x of [0,7,14]) assert.equal(floorAt(sign*x,sign*53,1),0)
    for (const x of [0,4,44]) {
      assert.equal(blocked(v(sign*x,1,53),v(sign*x,1,-53),1),false)
    }
    assert.equal(blocked(v(-44,1,sign*51),v(44,1,sign*51),1),false)
    assert.equal(blocked(v(-25,1,sign*5),v(25,1,sign*5),1),false)
  }
})

test('inclusive slab intersections work in either direction, also on parallel and degenerate rays', () => {
  const a = v(0,2,0), b = v(30,2,0)
  close(obstruction(a,b),13/30)
  close(obstruction(b,a),9/30)
  close(obstruction(a,b,1),12/30)
  assert.ok(blocked(a,v(13,2,0)))
  assert.ok(blocked(v(13,2,0),v(13,2,0)))
  assert.ok(!blocked(a,a))
  assert.ok(!blocked(v(0,2.4,0),v(30,2.4,0)))
  assert.ok(blocked(v(0,2.4,0),v(30,2.4,0),.11))
  assert.ok(blocked(v(0,2.3,1),v(30,2.3,1)))
  assert.ok(!blocked(v(0,2,1.01),v(30,2,1.01)))
  assert.equal(floorAt(12,0,.99),0)
  assert.equal(floorAt(12,0,1),2.3)
})

test('deck has solid edges below the playing surface and clearance above it', () => {
  assert.equal(groundAt(48,0),0)
  assert.equal(groundAt(48.5,0,1),0)
  assert.equal(groundAt(49.5,0,1),-2.6)
  close(obstruction(v(52,-1,0),v(44,-1,0)),.5)
  close(obstruction(v(0,1,0),v(0,-1,0)),.5)
  assert.equal(blocked(v(0,12,-64),v(0,12,64)),false)
})

test('city queries find the highest roof and exact first intersection from above', () => {
  const high = buildings.reduce((top,b) => !top || b.h > top.h ? b : top, null)
  assert.ok(high, 'city collision dataset is empty')
  const {x,z,h} = high
  assert.equal(floorAt(x,z),h)
  assert.ok(nearby(x,z).some(b => b.h === h))
  close(obstruction(v(x,h+15,z),v(x,h-5,z)),.75)
  assert.equal(blocked(v(x,h+2,z),v(x,h+1,z)),false)
})

test('flight floor and camera agree above hills, elevated roads and open sea', () => {
  const hill = [-437,330], road = [-277.7,285.2]
  assert.ok(groundAt(...hill) > 90)
  assert.ok(bridgeAt(...road) > groundAt(...road) + .5)
  assert.equal(floorAt(...road),bridgeAt(...road))
  for (const [x,z] of [hill,road]) {
    const y = floorAt(x,z)
    close(obstruction(v(x,y+5,z),v(x,y-5,z)),.5)
    assert.ok(blocked(v(x,y+1,z),v(x,y-.01,z)))
  }
  assert.equal(floorAt(60,0),-2.6)
  close(obstruction(v(60,-2,0),v(60,-4,0)),.5)
})

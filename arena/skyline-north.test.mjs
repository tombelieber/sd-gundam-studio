import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { freeLimits } from './flight-limits.mjs'
import { northernOutlines, outerKowloon } from './skyline-mesh.mjs'

test('Kowloon rings preserve the site registry and remain beyond the flight boundary', () => {
  const centres = []
  for (const {x,z,rise,ring} of northernOutlines()) {
    centres.push([x,z,rise])
    assert.ok(ring.length>=3 && rise>0)
    let twiceArea=0
    for (let i=0; i<ring.length; i++) {
      const a=ring[i], b=ring[(i+1)%ring.length]
      assert.ok(a.y<=-freeLimits.z-11)
      assert.ok(a.distanceToSquared(b)>.0)
      twiceArea+=a.x*b.y-b.x*a.y
    }
    assert.ok(twiceArea>.0)
    if (x===636 && z===-691) assert.equal(ring.length,48)
  }
  assert.equal(centres.length,3849)
  // SHA-256 of [x,z,rise] triples in the original reduced survey.
  assert.equal(createHash('sha256').update(JSON.stringify(centres)).digest('hex'),
    'acd329f404a0c304bf3fe6ffbc822ad9b6bb34fc2c554335e5011c965f2674a3')
})

test('the outer skyline and stadium share eight bounded batches', () => {
  let draws=0, bytes=0, triangles=0, stadium=0
  for (const g of outerKowloon()) {
    const {position,normal,finish}=g.attributes
    draws++
    bytes+=position.data.array.byteLength+g.index.array.byteLength
    triangles+=g.index.count/3
    for (let i=0; i<position.count; i++) {
      assert.ok(position.getZ(i)<=-freeLimits.z-11)
      if (finish.getX(i)<27) continue
      stadium++
      assert.ok(Math.abs(position.getX(i)-636)<25)
      assert.ok(Math.abs(position.getZ(i)+691)<31)
      assert.ok(Number.isFinite(position.getY(i)))
      assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5)
    }
    g.dispose()
  }
  assert.equal(draws,8)
  assert.ok(stadium>0 && triangles<84000 && bytes<8500000)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {northPointCutwaters} from './shore-north-point-cutwaters.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {floorAt,obstruction} from './map.mjs'

test('the concrete cutwaters intercept low hits and leave a clear ferry channel',()=>{
  const air=freeAirspace(),footings=northPointCutwaters()
  assert.equal(footings.length,16)
  for(const f of footings) {
    const [u,v]=f.outline.reduce(([x,z],[a,b])=>[x+a/8,z+b/8],[0,0])
    const [a,b]=f.outline[3]
    const x=u+(a-u)*.83,z=v+(b-v)*.83
    assert.ok(Math.abs(floorAt(x,z,0,[],-2.6,3.2,air)-f.h)<1e-6)
    const start={x,y:-2,z},end={x,y:-2.8,z}
    assert.ok(Math.abs(obstruction(start,end,0,[],air)-.7125)<1e-6)
  }
  for(let z=-54;z>=-67;z-=.25)assert.equal(floorAt(694,z,.92,[],-2.6,3.2,air),-2.6)
})

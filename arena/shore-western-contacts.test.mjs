import assert from 'node:assert/strict'
import test from 'node:test'
import {freeAirspace} from './free-airspace.mjs'
import {floorAt, obstruction} from './map.mjs'
import {impact} from './sim-aim.mjs'
import {displace} from './sim-flight.mjs'

test('Western Wholesale Food Market roof heights and loading yards follow the surveyed footprint',()=>{
  const air=freeAirspace()
  for(const [x,z,h] of [[-611.26,32.18,.78],[-601.13,37.02,2.46],[-633.24,45.66,2.44],[-575.8,27.34,1.2]]) {
    const from={x,z,y:12},to={x,z,y:-2}
    assert.equal(floorAt(x,z,0,[],Infinity,3.2,air),h)
    assert.ok(Math.abs(12-14*obstruction(from,to,0,[],air)-h)<1e-6)
    // The existing office keeps its earlier roof even outside free flight.
    assert.equal(floorAt(x,z),h===1.2?1.2:-1)
  }
  for(const [x,z,wall] of [[-616,42,35.57],[-586,35,27.22]]) {
    const p={x,z,y:-1,pitch:0,yaw:0,vx:0,vz:0,vy:0}
    assert.equal(floorAt(x,z,.92,[],-1,3.2,air),-1)
    assert.ok(Math.abs(impact(p,20,[],air).z-wall)<.01)
    displace(p,0,-20,0,[],air)
    assert.ok(p.z>wall+.9 && p.z<wall+1.7)
  }
})

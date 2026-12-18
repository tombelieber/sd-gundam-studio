import assert from 'node:assert/strict'
import test from 'node:test'
import {freeAirspace} from './free-airspace.mjs'
import {obstruction} from './map.mjs'

test('bridge shafts continue down to the sea without closing the ferry channel',()=>{
  const air=freeAirspace()
  const shafts=air.shells.filter(b=>b.x<=730&&b.w===.31&&b.d===.31&&b.h===2.628)
  assert.equal(shafts.length,26)
  assert.ok(shafts.every(b=>b.base<=-3.6))
  for(const y of [-2.5,-2,-1.5,-1,.6]) {
    const shot=x=>obstruction({x,y,z:-59},{x,y,z:-61},0,[],air)
    assert.ok(Math.abs(shot(697.22)-.3525)<1e-6)
    assert.equal(shot(694),1)
  }
})

test('the eastern pier nose reaches the water below the apron',()=>{
  const air=freeAirspace()
  for(const y of [-2.5,-2,-1.5,-1,.1]) {
    const t=obstruction({x:707,y,z:-86},{x:707,y,z:-84},0,[],air)
    assert.ok(Math.abs(-86+2*t+84.91333333333)<1e-6)
  }
})

test('the bridge caps retain clearance and follow the rotated underside',()=>{
  const air=freeAirspace()
  const caps=air.shells.filter(b=>b.d===.46&&b.base===2.4)
  assert.equal(caps.length,23)
  const cap=caps.find(b=>Math.abs(b.x-690.35)<1e-5)
  const up=y=>({x:cap.x,y,z:cap.z})
  assert.equal(obstruction(up(.4),up(2.2),0,[],air),1)
  assert.ok(Math.abs(obstruction(up(.4),up(3.4),0,[],air)-2/3)<1e-6)
})

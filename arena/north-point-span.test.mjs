import assert from 'node:assert/strict'
import test from 'node:test'
import {freeAirspace} from './free-airspace.mjs'
import {createMatch,step} from './sim.mjs'
import {floorAt,ceilingAt,obstruction} from './map.mjs'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6, a+' vs '+b)
const at=(x,y,z)=>({x,y,z})
test('the ferry channel clears a sightline under the real span and retains the elevated deck',()=>{
  const air=freeAirspace()
  const a=at(694,.6,-52),b=at(694,.6,-70)
  // A bullet can also fly below the deck outside the detailed flight
  // district. The ordinary follow camera retains its conservative margin.
  near(obstruction(a,b),1)
  assert.ok(obstruction(a,b,.31)<1)
  for(const pad of [0,.31])near(obstruction(a,b,pad,[],air),1)
  near(floorAt(694,-58,0,[],Infinity,3.2,air),2.798)
  near(ceilingAt(694,-58,.92,[],-1,air),2.598)
  const lower=at(694,0,-58),upper=at(694,5,-58)
  near(5*obstruction(lower,upper,0,[],air),2.598)
  near(5-5*obstruction(upper,lower,0,[],air),2.798)
  const support=at(697.22,.6,-55)
  near(10*obstruction(support,at(697.22,.6,-65),0,[],air),4.705)
  near(floorAt(697.22,-59.86,0,[],-1,3.2,air),2.628)
})

test('boost traverses open water, vertical motion respects both sides and a low roof cannot fit a suit',()=>{
  const s=createMatch('flight'),p=s.players[0]
  const air=s.airspace=freeAirspace()
  Object.assign(p,{x:694,y:-1,z:-47,vz:-70,dashing:true})
  step(s,[{mz:1,boost:true}],.4)
  near(p.z,-75)
  near(p.y,-1)
  Object.assign(p,{z:-58,vz:0})
  step(s,[{jump:true}],.25)
  near(p.y,2.598-3.2)
  Object.assign(p,{y:6})
  step(s,[{dive:true}],.35)
  near(p.y,2.798)
  const roof=floorAt(687,-58,.1,[],-1,3.2,air)
  near(roof,.42)
  assert.ok(ceilingAt(687,-58,.1,[],-1,air)-roof<3.2)
  Object.assign(p,{x:687,y:.42,z:-63,vz:70})
  step(s,[{mz:1,boost:true,yaw:Math.PI}],.2)
  assert.ok(p.z<-59)
})

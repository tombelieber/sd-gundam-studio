import assert from 'node:assert/strict'
import test from 'node:test'
import {northPointPiers} from './shore-north-point-data.mjs'
import {contact,covers,face} from './pier-contact.mjs'
import {freeAirspace} from './free-airspace.mjs'
import {floorAt,obstruction} from './map.mjs'
import {createMatch,step} from './sim.mjs'
import {displace} from './sim-flight.mjs'
import {gridForId} from './chunk-layout.mjs'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' vs '+b)
const point=(x,z,y=0)=>({x,y,z})
test('clearance is circular at a recessed entrance and clipped at the actual vertical interval',()=>{
  const outline=[[0,0],[0,3],[1,3],[1,1],[3,1],[3,0],[0,0]]
  const cast=(a,b,r)=>contact(outline,-1,1,a,b,r)
  assert.equal(covers(outline,2,2,.92),false)
  near(cast(point(2,2),point(0,2),.3),.35)
  near(cast(point(.5,2,3),point(.5,2,-3)),1/3)
  near(cast(point(.5,2),point(.5,2)),0)
  near(cast(point(-2,3.25),point(2,3.25),.25),.5)
  assert.equal(cast(point(-2,3.26),point(2,3.26),.25),Infinity)
  assert.equal(cast(point(.5,2,4),point(3,2,0)),Infinity)
})

test('each wall faces outwards into the harbour or quay',()=>{
  for(const {outline} of northPointPiers)for(let i=0;i<outline.length;i++){
    const a=outline[i],b=outline[(i+1)%outline.length]
    const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2
    const q=face(outline,x,z)
    near(q.distance,0)
    assert.ok(q.span>0)
    assert.ok(covers(outline,x-q.nx*.001,z-q.nz*.001))
    assert.ok(!covers(outline,x+q.nx*.001,z+q.nz*.001))
  }
})

test('both concave roofs block a shot, boom and displacement without changing ordinary match contacts',()=>{
  for(const [site,x,z] of [[northPointPiers[0],677,-71],[northPointPiers[1],698,-76]]){
    const s=createMatch('flight')
    const air=s.airspace=freeAirspace()
    const p=Object.assign(s.players[0],{x,z,y:-1.5,yaw:Math.PI/2,pitch:0})
    step(s,[{weapon:2,fire:true,yaw:p.yaw}],1/30)
    const hit=s.events.find(e=>e.type==='shot')
    assert.ok(hit)
    near(face(site.outline,hit.x,hit.z).distance,0)
    const from=point(x,z,.1),to=point(x+12,z,.1)
    near(obstruction(from,to),1)
    near(obstruction(from,to,0,[],air),(hit.x-x)/12)
    assert.ok(obstruction(from,to,.31,[],air)<(hit.x-x)/12)
    near(floorAt(hit.x+1,z,0,[],4,3.2,air),site.h)
    displace(p,15,0,0,[],air)
    assert.ok(p.x<hit.x-.92)
    assert.equal(s.damageChunks.length,1)
    const [[id,damage,cuts]]=s.damageChunks
    assert.equal(gridForId(id).shell.outline,site.outline)
    assert.equal(damage,25)
    assert.equal(cuts.length,1)
    const recess=obstruction(from,to,0,s.damageChunks,air)
    assert.ok(recess>(hit.x-x)/12 && recess<1)
    near(obstruction(from,to,0,s.damageChunks),1)
  }
  const region=freeAirspace()
  near(floorAt(688,-58,0,[],10,3.2,region),2.798)
  near(floorAt(709.7,-63,0,[],10,3.2,region),2.798)
  near(floorAt(711.6,-57,0,[],10,3.2,region),.34)
})

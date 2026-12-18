import assert from 'node:assert/strict'
import test from 'node:test'
import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'
import {forkRoad,forkVehiclePath} from './roads-fork.mjs'
import {shelteredTraffic,throughTraffic} from './roads-through.mjs'
import {eastCorridor} from './roads-east.mjs'

const network=streetNetwork(roadLines)
const branch=lanes=>network.find(r=>r.lanes===lanes&&r.path[0].x===476.6&&r.path[0].z===81.1)
const edge=(p,i)=>[p.x+p.dx*i,p.z+p.dz*i]
function meets(a,b) {
  assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])<1e-6)
}

test('the four-lane end cut feeds three through lanes and a separated ramp',()=>{
  const road=network.find(r=>r.path.at(-1).x===476.6&&r.path.at(-1).z===81.1)
  const cut=road.path.at(-1)
  const main=forkRoad(branch(3)),ramp=forkRoad(branch(1))
  meets(edge(cut,-1),edge(main.path[0],-1))
  meets(edge(cut,1),edge(ramp.path[0],1))
  meets(edge(main.path[0],1),edge(ramp.path[0],-1))
  const sample=(r,k,z)=>{
    const i=r.path.findIndex(p=>edge(p,k)[1]>=z)
    const [x1,z1]=edge(r.path[i-1],k),[x2,z2]=edge(r.path[i],k)
    return x1+(x2-x1)*(z-z1)/(z2-z1)
  }
  for(let z=81.45;z<89;z+=.05)assert.ok(sample(main,1,z)<sample(ramp,-1,z))
  assert.equal(network.filter(r=>r!==forkRoad(r)).length,2)
  assert.equal(branch(3).path[0].x,476.6)
})

test('the approaching lane reaches the same fork and keeps bus clearance through the bend',()=>{
  const route={...branch(3),cars:[],left:425,right:477,top:81,bottom:154}
  const main=forkRoad(route)
  const traffic=forkVehiclePath(route)
  throughTraffic([route],eastCorridor())
  assert.deepEqual(route.path,traffic)
  const [flight]=shelteredTraffic([route])
  assert.ok(flight.length>route.length+11)
  const first=flight.path.findIndex(p=>p.x===main.path[0].x&&p.z===main.path[0].z)
  assert.ok(first>1)
  for(let i=0;i<=3;i++){
    const p=flight.path[first+i],span=Math.hypot(p.dx,p.dz)
    assert.ok(2*span/3>.60)
    assert.ok(Math.abs(p.x-main.path[i].x)<1e-7)
  }
})

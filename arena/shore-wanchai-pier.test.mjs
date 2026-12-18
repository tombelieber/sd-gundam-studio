import assert from 'node:assert/strict'
import test from 'node:test'
import { hulls, lanes } from './boats-routes.mjs'
import { applyDamage, chunkById, firstStructure } from './destruction.mjs'
import { freeAirspace } from './free-airspace.mjs'
import { ceilingAt, floorAt, obstruction } from './map.mjs'
import { coast } from './shore-data.mjs'
import { wanChaiFenders, wanChaiPierEdge } from './shore-wanchai-pier.mjs'
import { displace } from './sim-flight.mjs'
import { createMatch } from './sim.mjs'

test('only the five Wan Chai pier edges replace the continuous seawall with open fenders',()=>{
  const selected=[]
  for(const ring of coast) {
    for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2) {
      const x=ring[j]/10,z=ring[j+1]/10,vx=ring[i]/10-x,vz=ring[i+1]/10-z
      const length=Math.hypot(vx,vz)
      if(wanChaiPierEdge({x,z,dx:vx/length,dz:vz/length,length}))selected.push([x,z])
    }
  }
  assert.deepEqual(selected,[[203.8,175.5],[202.4,161.6],[201.6,160.9],[197.4,161.3],[196.8,161.8]])
  let posts=0,fixtures=0
  const inside=(x,z)=>assert.ok(x>196.4&&x<205.25&&z>160.4&&z<178.6)
  wanChaiFenders({strip(a,b,c,d){
    assert.ok(a[1]<-3.5 && b[1]<-3.5 && c[1]>-1 && d[1]>-1)
    assert.ok(Math.hypot(b[0]-a[0],b[2]-a[2])<.15)
    for(const [x,,z] of [a,b,c,d])inside(x,z)
    posts++
  }},(x,y,z,w,h,d)=>{
    inside(x,z)
    if(y-h/2<-1.8)assert.ok(w<.3 && d<.3)
    fixtures++
  })
  assert.ok(posts>=450 && posts*2+fixtures*12<1600)
})

test('the passenger berths remain clear for the entire service cycle',()=>{
  // Enclose every heading in a disk. A point at most half a second from a
  // sample can travel less than one unit at the fastest boat speed.
  const out={}
  for(const lane of lanes){
    const {length,beam}=hulls[lane.type]
    const limit=.5*Math.hypot(length,beam)+1
    for(let t=0;t<lane.period;t++){
      lane.sample(t,out)
      assert.ok(Math.abs(out.speed)<=2)
      const dx=Math.max(196.4-out.x,0,out.x-205.25)
      const dz=Math.max(160.4-out.z,0,out.z-178.6)
      assert.ok(Math.hypot(dx,dz)>limit)
    }
  }
  const air=freeAirspace()
  for(const x of [195.9,205.4]){
    const p={x,z:160,y:-2.6,vx:0,vy:0,vz:0}
    displace(p,0,14,0,[],air)
    assert.ok(Math.abs(p.z-174)<1e-6)
    assert.equal(p.y,-2.6)
  }
})

test('pier roof, soffit and fire through the gap agree before and after a breach',()=>{
  const x=200.5,z=170.5
  const p={x,z,y:12,vx:0,vy:0,vz:0}
  displace(p,0,0,-22,[],freeAirspace())
  assert.equal(p.y,floorAt(x,z,.92))
  assert.ok(Math.abs(p.y-1.98)<.01)
  const under={x,z,y:1.47},above={x,z,y:2.54}
  assert.equal(obstruction({...under,x:x-4},{...under,x:x+4},.01),1)
  const hit=firstStructure(under,above,[])
  assert.equal(hit.id,30303)
  assert.ok(Math.abs(hit.y-1.851)<1e-6)
  const state=createMatch('relay',.34)
  const cell=chunkById(hit.id)
  assert.deepEqual(applyDamage(state,cell.id,cell.hp),[cell.id])
  assert.equal(obstruction(under,above,.01,state.damageChunks),1)
  assert.equal(floorAt(x,z,0,state.damageChunks),1.241)
  assert.equal(ceilingAt(x,z,0,state.damageChunks,1.241),Infinity)
  assert.equal(floorAt(x,z),1.98)
  assert.equal(floorAt(201.18,176.3),2.221)
})

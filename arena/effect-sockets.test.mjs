import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Object3D, Vector3 } from 'three'
import { effectSockets } from './model.mjs'
import { launch,hardpoints } from './fx-weapons.mjs'
import { gear } from './fx-gear.mjs'

// Abstract marker transforms only. Real launch and trail code consumes
// these world positions, including nested rotation and blade collapse.
const point=o=>o.getWorldPosition(new Vector3())
function fixture(name,full=true){
  const nodes={}
  const marker=(id,parent,x,y,z)=>{
    const o=nodes[id]=new Object3D()
    o.name=id
    parent?.add(o)
    o.position.set(x,y,z)
    return o
  }
  const body=marker(name,null,.25,1.1,-.5)
  body.rotation.set(.31,-.64,.2)
  body.scale.setScalar(.83)
  if(full)marker('Core',body,0,.5,.2)
  for(const side of ['L','R']){
    const ext='.'+side
    const s=side==='L'?1:-1
    const gun=marker('Muzzle'+ext,body,s,0,1)
    const blade=marker('Blade'+ext,gun,0,0,0)
    marker('Saber'+ext,blade,0,0,1.1)
    const hub=marker('Wing'+ext,body,s,.75,-.3)
    marker('Jet'+ext,body,s*.35,-.21,-.27)
    if(full)marker('Rail'+ext,body,s*.51,-.38,.12)
    for(let i=0;i<4;i++){
      const arm=marker('Plume'+i+ext,hub,s*.1,i*.08,0)
      if(full)marker('Port'+i+ext,arm,s*.36,.04,.13)
    }
  }
  const sockets=effectSockets(nodes)
  return {nodes,sockets,get:(_,name)=>sockets[name]?point(sockets[name]):null}
}
for(const name of ['Kite','Breaker']){
  test(name+' emits at every named marker, including the fourth carrier on each side',()=>{
    const {nodes,get}=fixture(name)
    const names=['Muzzle.R','Muzzle.L','Rail.R','Rail.L','Core',...Array.from({length:8},(_,k)=>
      'Port'+Math.floor(k/2)+(k%2?'.L':'.R'))]
    assert.equal(names.length,hardpoints.length)
    for(const weapon of [4,6]){
      for(let pass=0;pass<2;pass++){
        nodes[name].rotateY(.35)
        nodes['Wing.R'].rotateZ(.17)
        nodes['Blade.L'].rotateX(.42)
        const e={weapon,rank:0,division:1,ports:names.map(()=>new Vector3())}
        launch(e,{id:3},get)
        for(let i=e.first;i<e.limit;i++)assert.ok(e.ports[i].distanceTo(point(nodes[names[i]]))<1e-8,hardpoints[i])
      }
    }
  })
  test(name+' draws each deployed weapon to the live tip and clears the stowed trail',()=>{
    const {nodes,get}=fixture(name)
    const calls=[]
    const player={id:0,hp:1,weapon:1,guard:0,stow:false,x:0,y:0,z:0}
    const effects=gear({line:(a,b)=>calls.push([a.clone(),b.clone()])},get)
    const update=t=>effects.update({players:[player]},player,t,{position:new Vector3(0,2,7)},false)
    update(0)
    assert.equal(calls.length,2)
    for(const [i,side] of ['R','L'].entries()){
      const [base,tip]=calls[i]
      assert.ok(base.distanceTo(point(nodes['Blade.'+side]))<1e-8)
      assert.ok(tip.distanceTo(point(nodes['Saber.'+side]))<1e-8)
      nodes['Blade.'+side].scale.setScalar(.0001)
    }
    update(.02)
    assert.equal(calls.length,2)
  })
  test(name+' incomplete armament does not inherit offsets from an unrelated rig',()=>{
    const {sockets}=fixture(name,false)
    for(const key of ['chest','railL','plume0R','plume3L'])assert.equal(sockets[key],undefined)
  })
}

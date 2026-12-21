import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera, Vector3} from 'three'
import {climateAt,thunderAt} from './weather.mjs'
import {readOptions,getInvitation} from './options.mjs'
import {chase} from './chase.mjs'
import {createMatch} from './sim.mjs'

test('weather opens clear, shifts once through rain, sunset and night and returns to daylight',()=>{
  assert.deepEqual(climateAt(0),climateAt(234))
  assert.equal(climateAt(0)[2],0)
  assert.equal(climateAt(65)[1],1)
  assert.equal(climateAt(116)[1],0)
  assert.equal(climateAt(134)[2],.7)
  assert.equal(climateAt(180)[2],1)
  assert.equal(climateAt(0,'night')[2],1)
  assert.deepEqual(climateAt(2,'sunset'),climateAt(154,'sunset'))
  let last=climateAt(0)
  for(let i=1;i<2350;i++){
    const c=climateAt(i/10)
    assert.ok(c.every((v,n)=>v>=0&&v<=1&&Math.abs(v-last[n])<.02))
    assert.ok(thunderAt(i/10)>=0&&thunderAt(i/10)<1.01)
    last=c
  }
})

test('room invites cannot relabel either public queue as a private friend match',()=>{
  for(const separator of ['#','?']){
    const url='https://studio.example/play'+separator+'room='
    for(const id of ['relay','quick','air-123','!'])assert.equal(getInvitation(url+id),null)
    for(const id of ['c'.repeat(32),'air-'+'3'.repeat(32)])assert.equal(getInvitation(url+id),id)
  }
  const invite='https://studio.example/play?room='+'a'.repeat(32)
  assert.equal(getInvitation(invite+'#room=quick'),null)
  assert.equal(getInvitation(invite+'#room='+'b'.repeat(32)),'b'.repeat(32))
  const settings=readOptions({role:2,quality:'2',weather:'night',relay:true},'Pilot')
  assert.equal(settings.relay,true)
  assert.equal(settings.weather,'night')
  assert.equal(readOptions({relay:'false',weather:'constructor'},'Pilot').relay,false)
})

test('locked close combat keeps both centres separated, on axis and above deck',()=>{
  for(const [d,h] of [[1.95,0],[2.45,0],[4.5,0],[8,0],[3,5],[20,0]]){
    const camera=new PerspectiveCamera(54,1.6,.14,3500)
    const flight=chase(camera)
    const s=createMatch()
    const p=Object.assign(s.players[0],{x:0,y:0,z:6,yaw:0,pitch:Math.atan2(h,d),target:5,weapon:2})
    Object.assign(s.players[5],{x:0,y:h,z:6-d})
    for(let i=0;i<15;i++){
      assert.equal(flight.update(p,{lock:true},1/60,[],i/60,s),false)
      assert.ok(camera.position.y>.45)
    }
    const enemy=new Vector3(0,h+1.6,6-d).project(camera)
    const self=new Vector3(0,1.6,6).project(camera)
    assert.ok(Math.hypot(enemy.x,enemy.y)<.001)
    assert.ok(Math.hypot(self.x*camera.aspect,self.y)>.265)
  }
})

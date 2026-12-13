import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pilot,sets} from './control.mjs'

function advance(p,seconds,x=0,y=0){
 for(let i=0;i<Math.round(seconds*60);i++)p.tick(1/60,x,y)
 return p.frame()
}

test('every set can deploy, perform its own action, recover and stow',()=>{
 for(const id of Object.keys(sets)){
  const p=pilot()
  p.choose(id)
  p.attack()
  const seen=new Set()
  for(let i=0;i<500;i++){
   const f=advance(p,1/60)
   seen.add(f.phase)
   assert.ok(Number.isFinite(f.t))
   if(f.phase==='attack')assert.equal(f.clip,sets[id].clip)
  }
  assert.ok(seen.has('attack'),id)
  assert.equal(p.frame().phase,'ready')
  p.equip()
  assert.equal(advance(p,3).phase,'stowed')
 }
})
test('guard cancels current and queued attacks, stays up and releases even while flying',()=>{
 const p=pilot()
 p.attack()
 advance(p,.25)
 p.attack()
 p.fly()
 p.guard(true)
 assert.equal(advance(p,.3).phase,'guard')
 const f=advance(p,6,1,-1)
 assert.equal(f.clip,'Aegis')
 assert.ok(f.t>1.2&&f.t<2.8)
 assert.ok(f.air>.95&&f.x>0&&f.y<0)
 p.attack()
 p.guard(false)
 assert.equal(advance(p,.5).phase,'ready')
 assert.equal(advance(p,2).phase,'ready')
})
test('last selection wins while returning to the hip, including a queued strike',()=>{
 const p=pilot()
 p.choose('blades')
 advance(p,.15)
 p.choose('wings')
 p.choose('blades')
 p.attack()
 const f=advance(p,1.35)
 assert.equal(f.phase,'attack')
 assert.equal(f.clip,'Rose')
 p.guard(true)
 p.choose('twin')
 assert.equal(advance(p,2).phase,'guard')
 p.guard(false)
 assert.equal(advance(p,3).id,'twin')
})
test('diagonal input is normalized, stops, respects bounds and can recenter',()=>{
 const p=pilot(),a=advance(p,.3,1,1)
 assert.ok(a.x>0&&a.z>0&&a.y===0)
 const b=advance(p,.3)
 advance(p,1)
 assert.equal(b.x,p.frame().x)
 assert.equal(b.z,p.frame().z)
 assert.ok(Math.abs(Math.hypot(a.x,a.z)-.273)<1e-6)
 const c=advance(p,30,-1,1)
 assert.ok(c.x>=-1&&c.z<=1)
 p.reset()
 assert.equal(p.frame().x,0)
 assert.equal(p.frame().y,0)
})
test('release clears a buffered input during draw and cancels held guard',()=>{
 const p=pilot()
 p.equip()
 advance(p,1)
 p.attack()
 assert.equal(advance(p,.2).phase,'draw')
 p.releaseInputs()
 assert.equal(advance(p,.5).phase,'ready')
 p.guard(true)
 advance(p,.3)
 p.releaseInputs()
 assert.equal(advance(p,.4).phase,'ready')
})
test('a reversed handoff keeps the same track and a stowed pair stays docked',()=>{
 for(const id of ['twin','linked','burst']){
   const p=pilot()
   p.choose(id)
   advance(p,2.5)
   p.equip()
   const a=advance(p,.35)
   p.equip()
   const b=advance(p,1/60)
   assert.equal(a.clip,'Arrival')
   assert.equal(b.clip,'Arrival')
   assert.ok(b.t>a.t&&b.t-a.t<.04)
   p.equip()
   const c=advance(p,2)
   assert.equal(c.phase,'stowed')
   assert.equal(c.clip,'Arrival')
   assert.equal(c.t,4.1)
 }
})
test('twin and saber windows alternate and never replay after release',()=>{
 for(const id of ['twin','blades']){
   const p=pilot()
   p.choose(id)
   advance(p,2)
   p.attack()
   const first=advance(p,1/60)
   assert.equal(first.t,sets[id].hits[0][0])
   let next
   for(let i=0;i<80;i++){
     p.tick(1/60,0,0,true)
     if(p.frame().t>=sets[id].hits[1][0]){next=p.frame();break}
   }
   assert.equal(next.t,sets[id].hits[1][0])
   assert.equal(advance(p,2).phase,'ready')
 }
})

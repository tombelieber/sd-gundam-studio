import {test} from 'node:test'
import assert from 'node:assert/strict'
import {banks} from './loadout.mjs'
import {pilot,sets} from './control.mjs'

function settle(p){
 for(let i=0;i<180;i++)p.tick(1/60)
 return p.frame()
}
test('three banks cover all nine choices with four stable keys and a common fourth',()=>{
 const p=pilot()
 const seen=new Set()
 for(const [i,group] of banks.entries()){
    assert.equal(group.length,4)
    assert.equal(new Set(group).size,4)
    assert.equal(group[3],'burst')
    for(let slot=1;slot<=4;slot++){
       p.digit(slot)
       const f=settle(p)
       assert.deepEqual([f.bank,f.slot,f.id,f.selected,f.phase],[i,slot,group[slot-1],group[slot-1],'ready'])
       seen.add(f.id)
    }
    p.cycleBank()
 }
 assert.equal(p.frame().bank,0)
 assert.deepEqual(seen,new Set(Object.keys(sets)))
})
test('each bank remembers its slot, also when a shared choice was picked through the menu',()=>{
 const p=pilot()
 p.digit(2)
 p.cycleBank()
 assert.equal(p.frame().selected,'right')
 p.choose('twin')
 assert.equal(p.frame().bank,1)
 p.cycleBank()
 p.choose('core')
 for(const id of ['linked','twin','core']){
    p.cycleBank()
    assert.equal(p.frame().selected,id)
 }
 p.reset()
 assert.deepEqual([p.frame().bank,p.frame().slot,p.frame().selected],[0,1,'twin'])
 p.cycleBank()
 assert.equal(p.frame().selected,'right')
})
test('switching mid-flight and mid-guard never resets travel or queues a stale action',()=>{
 const p=pilot()
 p.fly()
 for(let i=0;i<31;i++)p.tick(1/60,1,.2)
 p.attack()
 p.guard(true)
 p.tick(.08,1,.2)
 const before=p.frame()
 p.cycleBank()
 p.digit(2)
 const next=p.frame()
 for(const key of ['air','flying','shield','guarding','dx','dy','x','y','z','stride','clock'])assert.equal(next[key],before[key])
 assert.equal(next.selected,'left')
 assert.equal(next.cover,'R')
 assert.equal(settle(p).phase,'guard')
 p.guard(false)
 assert.equal(settle(p).id,'left')
 assert.equal(p.frame().phase,'ready')
})
test('number shortcuts and direct selection agree and invalid input is inert',()=>{
 const p=pilot()
 for(const [digit,id] of [[8,'right'],[9,'left'],[5,'waist'],[6,'core'],[7,'burst']]){
   p.digit(digit)
   assert.equal(p.frame().selected,id)
   assert.equal(banks[p.frame().bank][p.frame().slot-1],id)
 }
 const before=p.frame()
 for(const input of [0,10,NaN,-1])p.digit(input)
 for(const input of ['toString','__proto__','','unlisted'])p.choose(input)
 assert.deepEqual(p.frame(),before)
})

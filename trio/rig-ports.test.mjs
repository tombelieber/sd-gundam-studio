import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {rig} from './rig.js'
import {commonFor} from './common.js'

const soles=['SoleInner','SoleOuter','SoleRear']
for(const [model,pipes,active,drives] of [
 ['destiny',['Sole0','Sole1','Sole2','Sole3','Sole4'],5,['Jet']],
 ['infinite-justice',soles,3,['Jet']],
 ['legend',[...soles,'SoleRearInner'],5,['JetUpper','JetLower']]
]){
 test(model+' only selects open outlets on each foot and engine',()=>{
   const body=new Group()
   for(const side of ['L','R']){
     for(const name of new Set(['Jet',...drives,'Sole',...pipes])){
       const n=new Group()
       n.name=name+side
       body.add(n)
     }
   }
   const r=rig(body)
   for(const s of ['L','R']){
     assert.equal(new Set(r.soles[s]).size,active)
     assert.ok(r.soles[s].every(k=>k.endsWith(s)&&r.n[k]))
     assert.equal(r.soles[s].includes('Sole'+s),model==='legend')
     assert.deepEqual(r.drives[s],drives.map(k=>k+s))
   }
 })
}
test('keep all head gun tests with distinct provenance in both languages',()=>{
 for(const id of ['destiny','infinite-justice','legend']){
   const [clip,...duplicates]=commonFor(id).filter(a=>a.id==='vulcan')
   assert.deepEqual(duplicates,[])
   const demo=id!=='infinite-justice'
   assert.equal(Boolean(clip.demonstration),demo)
   assert.equal(clip.zh.includes('試射'),demo)
   assert.equal(clip.en.includes('test'),demo)
 }
})

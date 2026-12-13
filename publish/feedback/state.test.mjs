import test from 'node:test'
import assert from 'node:assert/strict'
import {apply,createStore,emptyRecord,gridBox,keyOf,region,validate} from './state.mjs'

const art={plate:'F',board:'study-1',cell:2,layer:'art',sha256:'ab'.repeat(32)}
const note={type:'comment',id:'one',text:'  keep the blue line  ',mark:[.1,.2,.4,.5]}
const memory=()=>{
  const entries=new Map([['theme','auto']])
  return {get length(){return entries.size},key:i=>[...entries.keys()][i],
    getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,v)}
}

test('pins and boxes stay inside one cell, including reversed drags and uneven rows',()=>{
  assert.deepEqual(region([.85,.2],[.1,.85]),[.1,.2,.85,.85])
  assert.deepEqual(region([.9,1.1],[-1,.3]),[0,.3,.9,1])
  assert.deepEqual(region([.9,.55],[0,0],true),[.9,.55,.9,.55])
  assert.deepEqual(gridBox({count:6,cols:3,cuts:[0,7,10]},5),[1/3,.7,1/3,.3])
  assert.throws(()=>gridBox({count:4,cols:2,cuts:[0,0,3]},1))
  assert.throws(()=>gridBox({count:6,cols:3},7))
})
test('mark, edit and delete a comment without affecting other cells or the source',()=>{
  const a=emptyRecord(art)
  const b=apply(a,note,1)
  assert.equal(b.notes[0].text,'keep the blue line')
  const c=apply(b,{...note,edit:true,text:'use the old shape',mark:null},2)
  const d=apply(c,{type:'delete-note',id:'one'},3)
  assert.equal(a.notes.length,0)
  assert.equal(c.notes.length,1)
  assert.equal(c.notes[0].mark,null)
  assert.equal(d.notes.length,0)
  assert.equal(keyOf(a),keyOf(d))
  assert.throws(()=>apply(b,note))
  assert.throws(()=>apply(a,{...note,text:' ',mark:null}))
  assert.throws(()=>apply(a,{...note,mark:[.2,0,.1,.7]}))
  assert.throws(()=>apply(a,{...note,mark:[0,0,Infinity,1]}))
  assert.throws(()=>apply(a,{...note,text:'x'.repeat(2001)}))
})
test('removal blocks edits and restoration recovers the earlier decision and notes',()=>{
  const a=apply(apply(emptyRecord(art),note),{type:'status',status:'fix'})
  const removed=apply(a,{type:'remove'})
  assert.equal(removed.status,'removed')
  assert.throws(()=>apply(removed,{type:'status',status:'aligned'}))
  assert.throws(()=>apply(removed,{type:'delete-note',id:'one'}))
  const restored=apply(removed,{type:'restore'})
  assert.equal(restored.status,'fix')
  assert.deepEqual(restored.notes,a.notes)
  assert.throws(()=>validate({...removed,previous:'removed'}))
  assert.throws(()=>apply(a,{type:'status',status:'removed'}))
})
test('identity includes the board, cell, layer, part and actual file version',()=>{
  const storage=memory(),store=createStore(storage)
  const record=store.write(art,note,0)
  for (const change of [{cell:1},{board:'other'},{plate:'A'},{sha256:'a'.repeat(64)},
    {layer:'model'},{layer:'concept'},{layer:'view'}]) {
    assert.equal(store.read({...art,...change}).notes.length,0)
  }
  assert.deepEqual(createStore(storage).all(),[record])
  assert.throws(()=>store.write(art,{type:'remove'},0),/conflict/)
  assert.throws(()=>keyOf({...art,board:'x.y'}))
  assert.throws(()=>keyOf({...art,sha256:'bad'}))
  storage.setItem(keyOf(art),JSON.stringify({...record,cell:9}))
  assert.throws(()=>store.read(art))
  assert.throws(()=>store.all())
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {studioNavigation} from './navigation.js'

function scene(){
 const stack=[null],queue=[]
 let pos=0,depth=0,visible='',selected=''
 const history={
  pushState(state){stack.splice(++pos,Infinity,state)},
  replaceState(state){stack[pos]=state},
  go(delta){queue.push(delta)}
 }
 const kit={
  bookmark(){
   const d=depth,s=selected
   return {depth,restore(){depth=d;selected=s}}
  },
  back(){depth--;selected='';nav.set('menu')}
 }
 const nav=studioNavigation(history,kit,id=>{visible=id;nav.set(id)})
 return {
  set(id,d=depth,item=''){visible=id;depth=d;selected=item;nav.set(id)},
  pop(by=queue.shift()??-1){
   pos+=by;assert(pos>=0&&pos<stack.length)
   nav.pop(stack[pos])
  },
  state(){return [visible,depth,selected,pos,stack.length,queue.length]}
 }
}
test('browser Back peels Kit pieces and plates before dismissing the sheet',()=>{
 const s=scene()
 s.set('menu');s.set('menu',1);s.set('menu',2,'cheek');s.set('menu',2,'lens')
 assert.deepEqual(s.state(),['menu',2,'lens',3,4,0])
 s.pop();assert.deepEqual(s.state(),['menu',1,'',2,4,0])
 s.pop();assert.deepEqual(s.state(),['menu',0,'',1,4,0])
 s.pop();assert.deepEqual(s.state(),['',0,'',0,4,0])
 s.pop(1);s.pop(1);s.pop(1)
 assert.deepEqual(s.state(),['menu',2,'lens',3,4,0])
})
test('choosing an action or the close button dismisses all levels in one step',()=>{
 const s=scene()
 s.set('menu');s.set('menu',1);s.set('menu',2,'lens')
 s.set('');s.pop()
 assert.deepEqual(s.state(),['',2,'',0,4,0])
 s.set('camera');s.set('speed');s.pop()
 assert.deepEqual(s.state(),['',2,'',0,2,0])
})
test('a deep-linked plate keeps its selection when its sheet is dismissed',()=>{
 const s=scene()
 s.set('menu',1);s.set('menu',2,'chin')
 s.set('menu',1);s.pop();s.pop()
 assert.deepEqual(s.state(),['',1,'',0,3,0])
})
test('rapid close and reopen keeps one Pilot dialog entry and supports Forward',()=>{
 const s=scene()
 s.set('moves');s.set('');s.set('moves');s.pop()
 assert.deepEqual(s.state(),['moves',0,'',1,2,0])
 s.pop();assert.deepEqual(s.state(),['',0,'',0,2,0])
 s.pop(1);assert.deepEqual(s.state(),['moves',0,'',1,2,0])
})
test('opening another tool during a pending close keeps the new tool',()=>{
 const s=scene()
 s.set('menu');s.set('menu',1);s.set('');s.set('camera');s.set('speed');s.pop()
 assert.deepEqual(s.state(),['speed',1,'',1,2,0])
 s.pop();assert.deepEqual(s.state(),['',1,'',0,2,0])
})

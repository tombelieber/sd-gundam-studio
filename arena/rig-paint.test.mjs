import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {bakePaint} from './bake-paint.mjs'
import {rigPaint} from './rig-paint.mjs'

test('Studio IDs and mirrored wing widths come from disposable shell copies',()=>{
  const scene=new T.Group()
  let disposed=0
  function add(name,...labels){
    const pivot=new T.Object3D()
    pivot.userData.name=name
    scene.add(pivot)
    for(const label of labels){
      const geometry=new T.PlaneGeometry()
      const material=new T.MeshStandardMaterial({name:label})
      for(const o of [geometry,material])o.addEventListener('dispose',()=>disposed++)
      pivot.add(new T.Mesh(geometry,material))
    }
    return pivot
  }
  const helmet=add('Helmet','Head Gold','Head Core','Head Sensor','Light Lens')
  add('Plume0.L','Cobalt')
  add('Plume0.R','Ultramarine')
  add('Wrist.L','Reflex')
  assert.equal(bakePaint(scene),undefined)
  scene.name='ZGMF-X20A'
  const marks=bakePaint(scene)
  const ids=name=>[...Buffer.from(marks[name],'base64')]
  assert.deepEqual(Object.keys(marks),['Helmet','Plume0.L','Plume0.R'])
  assert.deepEqual(ids('Helmet'),[2,2,2,2,3,3,3,3,4,4,4,4])
  const left=ids('Plume0.L'),right=ids('Plume0.R')
  for(let i=0;i<8;i+=2){
    assert.equal(left[i],1)
    assert.equal(right[i],2)
    assert.equal(left[i+1]+right[i+1],255)
  }
  assert.equal(disposed,0)
  assert.equal(helmet.children.length,4)
})

const head={
  links:[['Base',-1],['Helmet',0],['Plume0.L',0]],
  poses:{bind:[
    [1,2,0,0,0,1,1,2,1,1],
    [1,0,0,0,0,0,1,1,1,1],
    [0,1,0,0,0,0,1,1,1,1]
  ]},
  shellPaint:{Helmet:btoa('\x02'),'Plume0.L':btoa('\x04\x70')}
}
const position=Int16Array.of(0,0,0,512,5120,0,-1024,2048,256)
const rig=Uint8Array.of(0,1,2)
const paint=new Uint8Array(18)
paint[10]=80
paint[16]=113

test('paint follows inverse parent and pivot binds with half-float xyz and normalized finish',()=>{
  const {studioPoint:point,studioFinish:finish}=rigPaint(head,position,rig,paint)
  assert.equal(point.isFloat16BufferAttribute,true)
  assert.equal(finish.normalized,true)
  assert.deepEqual([...finish.array],[0,0,0,2,80,0,4,113,112])
  assert.equal(finish.getX(2)*255,4)
  const at=i=>new T.Vector4().fromBufferAttribute(point,i).toArray().map(n=>n===0?0:n)
  assert.deepEqual(at(0),[0,0,0,0])
  assert.deepEqual(at(1),[.5,.5,0,1])
  assert.deepEqual(at(2),[0,1,.25,2])
})

test('older rigs are neutral and incomplete streams fail before rendering',()=>{
  const old=rigPaint({},position,rig,paint)
  for(const attr of Object.values(old))assert.ok(!attr.array.some(Boolean))
  const broken={...head,shellPaint:{Helmet:''}}
  assert.throws(()=>rigPaint(broken,position,rig,paint),/Incomplete coating/)
})

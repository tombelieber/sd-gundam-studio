import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Object3D,Mesh,MeshStandardMaterial,BufferGeometry,Float32BufferAttribute} from 'three'
import {groupShells} from '../enamel.js'

function packed(name,color,trio=true,emissive=0){
  const unit=new Object3D(),pivot=new Object3D()
  pivot.name='Helmet'
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0],3))
  g.computeVertexNormals()
  unit.add(pivot)
  const material=new MeshStandardMaterial({name,color,metalness:.46,emissive})
  pivot.add(new Mesh(g,material))
  const [batch]=groupShells(unit,null,false,trio)
  const attr=batch.geometry.getAttribute('paint')
  assert.equal(attr.count,3)
  for(let i=1;i<attr.count;i++)assert.equal(attr.getW(i),attr.getW(0))
  return attr.getW(0)
}
test('a blue inset on a navy mast never receives the gold V-fin response',()=>{
  assert.equal(packed('Trim',0x596ba2),Math.fround(.46))
})
test('gold on the shared and alternate palettes uses the same card reflections',()=>{
  for(const [name,rgb] of [['Aureole',0xffc934],['Gold',0xffbb20],['Head Gold',0xffbb20],['Trim',0xffef90]]){
    assert.equal(packed(name,rgb),2,name)
  }
})
test('authored optics keep their own hue, original SF material routing remains intact',()=>{
  assert.equal(packed('Optic',0x02f6ff,true,0x02f6ff),5)
  assert.equal(packed('X19Cyan',0x0ccbea,true,0x0ccbea),5)
  assert.equal(packed('Optic',0xffed27,false,0xffed27),3)
  assert.equal(packed('Head Sensor',0x07defc,false,0x07defc),4)
  assert.equal(packed('Trim',0xffef90,false),2)
})

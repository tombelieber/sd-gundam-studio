import test from 'node:test'
import assert from 'node:assert/strict'
import {rippleField} from './water-ripples.mjs'

const camera = {position:{y:8}}
const me = {id:0,x:-125,z:-15,y:9,vx:0,vz:0,hp:100}
const strike = {x:me.x,y:-3,z:me.z,type:'shot'}
const step = 1/45
function sample(field,x,z) {
  const {width,data}=field.texture.image
  const i=Math.round((x-field.region.x)*field.region.z*width-.5)
  const j=Math.round((z-field.region.y)*field.region.z*width-.5)
  return data[(i+j*width)*4+3]-128
}

test('a finite wake propagates outward and dissipates after the impact', () => {
  const field=rippleField()
  field.impacts([strike])
  field.update(0,step,null,me,camera)
  assert.ok(sample(field,me.x,me.z)<-30)
  assert.equal(sample(field,me.x+1.5,me.z),0)
  for(let i=1;i<=14;i++) field.update(i*step,step,null,me,camera)
  assert.ok(Math.abs(sample(field,me.x+1.5,me.z))>=5)
  assert.ok(Math.abs(sample(field,me.x,me.z))<5)
  for(let i=15;i<110;i++) field.update(i*step,step,null,me,camera)
  assert.equal(field.region.z,0)
  field.dispose()
})

test('the travelling patch keeps waves fixed to world space across every movement quadrant', () => {
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    const here=rippleField(), there=rippleField()
    const next={...me,x:me.x+sx*1.75,z:me.z+sz*3.25}
    for(const field of [here,there]) {
      field.impacts([strike])
      field.update(0,step,null,me,camera)
    }
    here.update(step,step,null,me,camera)
    there.update(step,step,null,next,camera)
    for(let offset=-1;offset<=1;offset+=.25) {
      const x=me.x+offset,z=me.z+.25
      assert.equal(sample(there,x,z),sample(here,x,z))
    }
    here.dispose()
    there.dispose()
  }
})

test('nearby thrust excites the field, air hits and dead suits do not', () => {
  const field=rippleField()
  const pilot={...me,y:-2.6,vz:30}
  field.impacts([{...strike,y:4}])
  field.update(0,step,null,{...pilot,hp:0},camera)
  assert.equal(field.region.z,0)
  field.update(step,step,null,pilot,camera)
  assert.ok(field.region.z>0)
  assert.notEqual(sample(field,me.x,me.z),0)
  field.update(2*step,step,null,pilot,{position:{y:60}})
  assert.equal(field.region.z,0)
  field.dispose()
})

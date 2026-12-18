import assert from 'node:assert/strict'
import test from 'node:test'
import {HalfFloatType,PerspectiveCamera,Scene,Vector3} from 'three'
import {lens} from './lens.mjs'

function setup(floatTarget=true){
  const screen=new Scene(),camera=new PerspectiveCamera()
  const weather={sun:new Vector3(0,1,-1),night:0,cloud:0}
  let frames=0,flag=null
  const optics=lens({
    extensions:{has:()=>floatTarget},
    domElement:{width:1440,height:900},
    setRenderTarget(){},
    render(o){frames++;flag=o.material?.uniforms.distantAA.value??null}
  })
  function draw(q,high,foreground=null,focus=0){
    frames=0
    optics.resize(q)
    optics.render(screen,camera,focus,weather,foreground,new Vector3(),high)
    return {frames,flag}
  }
  return {optics,draw}
}

test('explicit High filters distant shading in the existing half-float composite only',()=>{
  const {optics,draw}=setup()
  const automatic=draw(2,false)
  const frame=optics.frameBuffer
  assert.equal(frame.texture.type,HalfFloatType)
  assert.equal(frame.samples,4)
  assert.equal(automatic.flag,false)
  assert.deepEqual(draw(2,true),{frames:automatic.frames,flag:true})
  assert.equal(optics.frameBuffer,frame)
  assert.equal(draw(2,true,()=>{}).flag,false)
  assert.equal(draw(2,true,null,9).flag,false)
  assert.equal(draw(2,false).flag,false)
  assert.equal(draw(1,true).flag,false)
  assert.deepEqual(draw(0,true),{frames:1,flag:null})
})

test('the direct renderer keeps the foreground on devices without float targets',()=>{
  const {draw}=setup(false)
  let foreground=0
  assert.deepEqual(draw(2,true,()=>{foreground++}),{frames:1,flag:null})
  assert.equal(foreground,1)
})

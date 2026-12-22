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

test('keepHdrOnDrop avoids mid-flight HDR target removal on q 1->0 while dropping bloom',()=>{
  const screen=new Scene(),camera=new PerspectiveCamera()
  const weather={sun:new Vector3(0,1,-1),night:0,cloud:0}
  const draws=[]
  const optics=lens({
    extensions:{has:()=>true},
    domElement:{width:600,height:900},
    setRenderTarget(){},
    render(o){draws.push(o.material?.uniforms?.withBloom?.value??null)}
  },{keepHdrOnDrop:true})

  optics.resize(0)
  assert.equal(optics.frameBuffer,null)

  optics.resize(1)
  const hdr=optics.frameBuffer
  assert.ok(hdr)
  draws.length=0
  optics.render(screen,camera,0,weather,null,new Vector3(),false)
  assert.equal(draws.length,7)
  assert.equal(draws.at(-1),true)

  optics.resize(0)
  assert.ok(optics.frameBuffer)
  assert.equal(optics.frameBuffer.width,600)
  assert.equal(optics.frameBuffer.height,900)
  draws.length=0
  optics.render(screen,camera,0,weather,null,new Vector3(),false)
  assert.equal(draws.length,2)
  assert.equal(draws.at(-1),false)
})

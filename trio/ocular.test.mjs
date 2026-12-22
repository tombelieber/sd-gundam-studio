import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshBasicMaterial,PerspectiveCamera,Raycaster,Vector2,Vector3} from 'three'
import {ocular} from './ocular.js'
import {inspection,surfaces} from './surfaces.js'

const input=process.env.TRIO_MODELS
for(const unit of ['destiny','infinite-justice','legend']){
 test(unit+' · the eye reflections hit the illuminated panes through head motion',{skip:!input},async()=>{
  const bytes=readFileSync(join(input,unit,'model.glb'))
  const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
  const head=model.getObjectByName('Head')
  const anchor=ocular(unit,model),parts=inspection(surfaces(model,new MeshBasicMaterial()))
  const camera=new PerspectiveCamera(26,1.5,.12,120)
  const u={headOn:{value:0},gleam:{value:0},eyes:{value:[new Vector3(),new Vector3()]}}
  const options={clay:false,showFX:true,explode:0}
  const v=new Vector3(),expect=unit==='destiny'?/Eye_light/:unit==='infinite-justice'?/Emerald/:/EyeLight/
  parts.show('A')
  camera.position.set(0,1.75,9)
  camera.lookAt(0,1.75,0)
  camera.updateMatrixWorld()
  for(const turn of [-.17,0,.17]){
   head.rotation.set(.025,turn,.06)
   model.updateMatrixWorld(true)
   anchor.update(camera,u,parts,options,.65)
   assert.ok(u.headOn.value>.8)
   assert.equal(u.gleam.value,.65)
   for(const p of u.eyes.value){
    const hit=parts.pick(camera,p.x*2-1,p.y*2-1)
    assert.match(hit?.id||'',expect,unit+' reflected on '+hit?.id)
    const ray=new Raycaster()
    ray.setFromCamera(new Vector2(p.x*2-1,p.y*2-1),camera)
    const point=ray.intersectObject(head,true)[0].point
    assert.ok(Math.abs(-v.copy(point).applyMatrix4(camera.matrixWorldInverse).z-p.z)<.05)
   }
  }
  assert.ok(anchor.tint.g>.6)
  if(unit==='destiny')assert.ok(anchor.tint.b<.3)
  if(unit==='legend')assert.ok(anchor.tint.b>.8)
  for(const option of [{clay:true},{showFX:false},{solid:'One'},{explode:.25}]){
   anchor.update(camera,u,parts,{...options,...option},1)
   assert.equal(u.headOn.value,0)
  }
  head.rotation.y=Math.PI
  model.updateMatrixWorld(true)
  anchor.update(camera,u,parts,options,1)
  assert.equal(u.headOn.value,0)
  head.rotation.y=0;model.updateMatrixWorld(true)
  parts.show('M')
  anchor.update(camera,u,parts,options,1)
  assert.equal(u.headOn.value,0)
 })
}

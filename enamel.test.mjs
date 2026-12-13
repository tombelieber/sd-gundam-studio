import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {enamel,groupShells} from './enamel.js'

function surface(){
 const scene=new T.Scene()
 const camera=new T.PerspectiveCamera()
 const calls=[]
 const renderer={
   setRenderTarget(target){this.target=target},
   render(_scene,light){
     calls.push({size:this.target.width,direction:light.position.clone().normalize(),map:this.target.depthTexture})
   }
 }
 const paint=enamel(renderer,camera,scene)
 const roots=['Helmet','Torso'].map(name=>{
    const mount=new T.Object3D()
    mount.name=name
    mount.add(new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial()))
    scene.add(mount)
    return mount
 })
 groupShells(scene,paint.material)
 function draw(head,body,clay=false){
   calls.length=0
   roots[0].visible=head
   roots[1].visible=body
   paint.uniforms.clay.value=+clay
   scene.updateMatrixWorld()
   paint.cast()
   assert.equal(scene.overrideMaterial,null)
   return calls.map(s=>[s.size,Math.sign(s.direction.x)])
 }
 return {draw,paint,roots,calls}
}

test('helmet key is local and clay retains the original key',()=>{
 const {draw,paint,calls}=surface()
 assert.deepEqual(draw(false,true),[[2048,-1]])
 assert.deepEqual(draw(true,false),[[2048,1]])
 assert.ok(calls[0].direction.distanceTo(new T.Vector3(.76,1,.57).normalize())<1e-7)
 assert.deepEqual(draw(true,true,true),[[2048,-1]])
 assert.deepEqual(draw(true,false,true),[[2048,-1]])
 assert.equal(paint.uniforms.dualKey.value,false)
})

test('assembled head uses a separate cropped depth map only when visible',()=>{
 const {draw,roots,paint,calls}=surface()
 assert.deepEqual(draw(true,true),[[2048,-1],[1024,1]])
 assert.equal(paint.uniforms.dualKey.value,true)
 assert.equal(paint.uniforms.headShadow.value,calls[1].map)
 assert.notEqual(calls[0].map,calls[1].map)
 const first=paint.uniforms.headViewToLight.value.clone()
 roots[0].position.set(1,2,0)
 draw(true,true)
 assert.ok(!first.equals(paint.uniforms.headViewToLight.value))
 assert.ok(roots[0].position.clone().applyMatrix4(paint.uniforms.headViewToLight.value).setZ(0).length()<.003)
 roots[0].children[0].visible=false
 assert.deepEqual(draw(true,true),[[2048,-1]])
 assert.equal(paint.uniforms.dualKey.value,false)
})

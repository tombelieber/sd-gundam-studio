import * as T from 'three'
import {createRenderer} from '../arena/webgl-context.mjs'
import {centre} from '../pairing'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {enamel,groupShells} from '../enamel'
import {composite} from '../post'
import {shine} from '../gleam'
import {radiators} from '../photons'
import {puppet} from '../motion-player'
import {display} from './display'

export async function stage(canvas,capture=true){
 const {renderer}=createRenderer(canvas,{antialias:false,alpha:true,preserveDrawingBuffer:capture})
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,Math.max(1,innerWidth||0)/Math.max(1,innerHeight||0),.3,80)
 const paint=enamel(renderer,camera,scene),post=composite(renderer,scene,camera,paint.uniforms.opticalCover)
 const input=document.getElementById('model')
 const stream=Uint8Array.from(atob(input.textContent),c=>c.charCodeAt(0))
 input.remove()
 const {scene:model,animations}=await new GLTFLoader().parseAsync(stream.buffer,'')
 const points=groupShells(model,paint.material)
 const actor=puppet(model,animations)
 scene.add(model)
 const wings=[]
 for(const s of [-1,1])for(let i=0;i<4;i++){
   const suffix=s<0?'.R':'.L'
   const node=actor.nodes['Fan'+i+suffix]
   const q=(pitch,bank)=>new T.Quaternion().setFromEuler(new T.Euler(pitch*Math.PI/180,0,-s*bank*Math.PI/180,'YZX'))
   wings.push({i,side:s,node,veil:actor.nodes['Veil'+i+suffix],carrier:actor.nodes['Plume'+i+suffix],leaf:node.parent,fold:q(0,centre(i,'fold')),open:q(0,centre(i,'open'))})
 }
 const glows=radiators(wings,camera)
 const fx=display(scene,camera,actor,glows,paint.uniforms)
 const view=new T.Vector3()
 function prepare(clip,t,drawFX=true,edits) {
   if(drawFX)fx.prepare(clip,t,edits)
   actor.sample(clip,t)

 }
 function draw(clip,t,{paper=false,clay=false,show=true,energy=0,pulse=0,clock=t,wingClock=clock,sky=null,manual=false}={}){
   camera.updateMatrixWorld(true);model.updateMatrixWorld(true)
   const optical=(!clay&&show)?fx.vfx(clip,t,energy,pulse,clock,manual):fx.clear()
   glows.paper.value=+paper
   glows.time.value=wingClock
   const u=post.uniforms
   paint.uniforms.clay.value=u.plain.value=+clay
   paint.uniforms.energy.value=u.energy.value=optical.level
   paint.uniforms.flash.value=u.flare.value=optical.pressure
   u.nebula.value=paper?0:sky??optical.sky
   u.clock.value=clock;u.paper.value=+paper
   view.copy(camera.position).normalize()
   u.pan.value.set(view.x*.097,view.y*.074)
   shine(camera,actor.nodes.Helmet,u,optical.gleam)
   paint.cast();post.draw()
 }
 // Orbit inspection can keep the wing phase moving without resampling
 // poses, camera tracks, shadows, the sky or any other time-dependent layer.
 function refreshWings(clock){
   if(!post.uniforms.energy.value)return
   glows.time.value=clock
   post.draw()
 }
 function resize(scale=1){
   renderer.setPixelRatio(scale)
   const w=Math.max(1,innerWidth||0),h=Math.max(1,innerHeight||0)
   renderer.setSize(w,h,false)
   camera.aspect=w/h
   camera.updateProjectionMatrix()
 }
 resize()
 return {model,renderer,camera,actor,points,wings,resize,prepare,draw,refreshWings}
}

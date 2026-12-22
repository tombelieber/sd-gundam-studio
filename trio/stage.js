import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {createRenderer} from '../arena/webgl-context.mjs'
import {enamel} from '../enamel.js'
import {composite} from '../post.js'
import {surfaces,inspection} from './surfaces.js'
import {optics} from './optics.js'
import {audio} from './audio.js'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {studioEffects} from './studio-fx.js'
import {orbit} from './orbit.js'
import {ocular} from './ocular.js'
import {displayGrade} from './display.js'

export async function stage(canvas,unit,score){
 const {renderer}=createRenderer(canvas,{antialias:false,alpha:true})
 const camera=new T.PerspectiveCamera(26,1,.18,160),scene=new T.Scene()
 const controls=new OrbitControls(camera,canvas)
 controls.enableDamping=true;controls.dampingFactor=.14
 const paint=enamel(renderer,camera,scene)
 const {scene:model}=await new GLTFLoader().loadAsync('trio/'+unit+'/model.glb')
 const eye=ocular(unit,model)
 const grade=displayGrade(camera,eye.tint)
 const post=composite(renderer,scene,camera,paint.uniforms.opticalCover,grade)
 const root=new T.Group()
 root.add(model);scene.add(root)
 const r=rig(model),parts=inspection(surfaces(model,paint.material))
 const emitterPosition=new T.Vector3()
 const origin={gun:'VulcanR',jet:'Pack',slash:'HandR',guard:'Guard',beam:'RifleTip'}
 const sound=audio(unit,(type,emitter)=>{
  const node=r.n[emitter]||r.n[origin[type]]||r.n.Torso||model
  return emitterPosition.setFromMatrixPosition(node.matrixWorld).project(camera).x
 })
 const fx=optics(scene,camera,r.n,paint.uniforms)
 Object.assign(r,fx,{sound:sound.sound})
 score.init?.(r,scene,camera)
 const look=new T.Vector3()
 const options={edits:new Map(),clay:false,paper:false,spin:false,showFX:true,explode:0,
  plates:null,armOnly:false,side:'',solid:null,kitJoints:null,cinema:false}
 const o=options
 const effects=studioEffects({unit,r,fx,options,model,scene,parts})
 const lens=orbit(unit,camera,controls,r,model,scene,parts,o)
 let current,phase
 function pose(clip,t,previous=-1){
  current=clip
  phase=o.pilot?.clock()??t
  sound.begin(previous,t,true)
  fx.begin(phase)
  r.reset()
  o.pilot?.bind?.(r)
  const edited=!!(o.pilot?.active(clip)||o.pose?.active()||o.lab?.active()||o.explode||o.edits.size)
  effects.begin(clip,t,edited)
  restMotion(r,unit,clip.id,t,clip.duration)
  score.animate(r,clip.id,t,clip.duration)
  o.pilot?.apply(r,clip,t)
  o.lab?.apply(r)
  if(o.pose)o.pose.apply(r,clip,t)
  else for(const [joint,angles] of o.edits)r.rot(joint,...angles)
  o.lab?.track?.(r)
  model.updateWorldMatrix(true,true)
  parts.show(o.plates,o.armOnly,o.side,o.solid,o.kitJoints)
  parts.separate(o.explode)
  model.updateWorldMatrix(true,true)
  effects.finish(clip,t,edited)
  scene.updateMatrixWorld(true)
  fx.end()
  sound.flush()
 }
 function resize(){
  const w=innerWidth||1,h=innerHeight||1
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,Math.max(1,Math.sqrt(2500000/(w*h)))))
  renderer.setSize(w,h,false)
  camera.aspect=w/h
  camera.updateProjectionMatrix()
  lens.layout()
 }
 function render(t,dt){
  lens.draw(current,t,dt)
  camera.updateMatrixWorld(true)
  const u=post.uniforms
  const glow=o.showFX&&!o.clay
  const energy=glow?Math.min(1,paint.uniforms.lightCount.value*.23):0
  u.energy.value=paint.uniforms.energy.value=energy
  u.flare.value=paint.uniforms.flash.value=glow?r.fire*.22:0
  u.nebula.value=o.paper?0:.39
  u.plain.value=paint.uniforms.clay.value=+o.clay
  u.paper.value=+o.paper
  u.tabletop.value=o.plates||o.clay||o.paper?1:0
  u.clock.value=phase
  look.copy(camera.position).normalize()
  u.pan.value.set(look.x*.097,look.y*.074)
  eye.update(camera,u,parts,o,r.fire+.15*energy)
  grade.update()
  paint.cast();post.draw()
 }
 resize()
 return {root,model,camera,pose,resize,render,options,controls,sound,r,parts,...lens}
}

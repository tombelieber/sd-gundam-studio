// Offline camera calibration and regression fixture. Consumes the same rigs
// as check.sh. No model data is copied into the application bundle.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {registerHooks} from 'node:module'
import {PerspectiveCamera,Scene,MeshBasicMaterial} from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {optics} from './optics.js'
import {rig} from './rig.js'
import {restMotion} from './common.js'
import {studioEffects} from './studio-fx.js'
import {orbit} from './orbit.js'
import {inspection,surfaces} from './surfaces.js'

const hook=registerHooks({
 resolve(key,context,next){
  if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
  return next(key==='./stage/effects'?'./stage/effects.js':key,context)
 }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())
export const units=Object.keys(library)

export async function fixture(unit,root=process.env.TRIO_MODELS){
 const bytes=readFileSync(join(root,unit,'model.glb'))
 const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
 const camera=new PerspectiveCamera(26,1,.18,160),scene=new Scene()
 const controls=new OrbitControls(camera,null)
 scene.add(model)
 const {actions,score}=library[unit],byId=id=>actions.find(a=>a.id===id)
 const r=rig(model),parts=inspection(surfaces(model,new MeshBasicMaterial()))
 const o={edits:new Map(),clay:false,paper:false,spin:false,showFX:true,explode:0,
  plates:null,armOnly:false,side:'',solid:null,kitJoints:null,cinema:false}
 const fx=optics(scene,camera,r.n)
 Object.assign(r,fx,{sound(){}})
 score.init?.(r,scene,camera)
 const effects=studioEffects({unit,r,fx,options:o,model,scene,parts})
 const app=orbit(unit,camera,controls,r,model,scene,parts,o)
 function pose(clip,t){
  fx.begin(t)
  r.reset()
  effects.begin(clip,t,!!o.explode)
  restMotion(r,unit,clip.id,t,clip.duration)
  score.animate(r,clip.id,t,clip.duration)
  model.updateWorldMatrix(true,true)
  parts.show(o.plates,o.armOnly,o.side,o.solid,o.kitJoints)
  parts.separate(o.explode)
  model.updateWorldMatrix(true,true)
  effects.finish(clip,t)
  scene.updateMatrixWorld(true)
  fx.end()
 }
 return {pose,actions,byId,model,camera,controls,scene,o,parts,app}
}

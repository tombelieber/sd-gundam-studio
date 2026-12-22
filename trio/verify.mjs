import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {library} from './library.js'
import {rig} from './rig.js'
import {surfaces,inspection} from './surfaces.js'
import {restMotion} from './common.js'
import {optics} from './optics.js'

const audit={}
for(const [unit,{actions,score}] of Object.entries(library)){
 const bytes=readFileSync(process.argv[2]+'/'+unit+'/model.glb')
 const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length),'')
 const scene=new T.Scene(), camera=new T.PerspectiveCamera(26,1.6,.3,80)
 camera.position.set(8,3,20);camera.lookAt(0,0,0)
 scene.add(model)
 const r=rig(model)
 const list=surfaces(model,new T.MeshBasicMaterial())
 const shells=inspection(list)
 for(const p of 'ABCDEFGHIJKLMNO')assert.ok(shells.show(p),unit+' '+p)
 shells.show(null)
 const fx=optics(scene,camera,r.n)
 Object.assign(r,fx,{sound(){}})
 score.init?.(r,scene,camera)
 const nodes=Object.values(r.n)
 const record=audit[unit]={sha256:createHash('sha256').update(bytes).digest('hex'),nodes:nodes.length,surfaces:list.length,samples:0,clips:{}}
 const previous=nodes.map(n=>n.quaternion.clone())
 function sample(a,t){
   fx.begin(t);r.reset()
   restMotion(r,unit,a.id,t,a.duration)
   score.animate(r,a.id,t,a.duration)
   scene.updateMatrixWorld(true);fx.end()
 }
 for(const a of actions){
   assert.ok(!record.clips[a.id]&&a.hero<=a.duration&&a.hero>=0&&a.duration>0)
   let step=0,peak='',jump=0
   sample(a,a.hero)
   const first=nodes.map(n=>n.matrixWorld.clone())
   const ticks=Math.ceil(a.duration*60)
   for(let i=0;i<=ticks;i++){
     sample(a,Math.min(a.duration,i/60))
     for(let j=0;j<nodes.length;j++){
       const n=nodes[j],e=n.matrixWorld.elements
       if(!Number.isFinite(e[0]+e[1]+e[2]+e[4]+e[5]+e[6]+e[8]+e[9]+e[10]+e[12]+e[13]+e[14]))throw Error(unit+'/'+a.id+'/'+n.name+' nonfinite '+i)
       if(i){
          const dot=Math.abs(previous[j].dot(n.quaternion))
          if(dot<Math.cos(step/2)){step=n.quaternion.angleTo(previous[j]);peak=n.name+'@'+i}
       }
       previous[j].copy(n.quaternion)
     }
     record.samples++
   }
   sample(a,a.hero)
   nodes.forEach((n,j)=>n.matrixWorld.elements.forEach((v,k)=>jump=Math.max(jump,Math.abs(first[j].elements[k]-v))))
   assert.ok(jump<.0001,unit+'/'+a.id+' drift '+jump)
   record.clips[a.id]={type:a.type,en:a.en,zh:a.zh,hero:a.hero,duration:a.duration,frames:ticks+1,maxStep:+step.toFixed(3),peak}
 }
}
console.log(JSON.stringify(audit,null,2))

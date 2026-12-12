import * as T from 'three'
export function puppet(root,animations){
 const mixer=new T.AnimationMixer(root)
 const nodes={}
 root.traverse(o=>{nodes[o.userData?.name??o.name]=o})
 const clips=Object.fromEntries(animations.map(clip=>[clip.name,clip]))
 let action
 const pick=name=>{
   const clip=clips[name]
   if(!clip)throw new Error('Missing '+name)
   if(action?.getClip()===clip)return
   action?.stop()
   action=mixer.clipAction(clip)
   action.setLoop(T.LoopOnce,1)
   action.clampWhenFinished=true
   action.play()
 }
 function sample(name,t){
   pick(name)
   action.paused=true
   action.time=T.MathUtils.clamp(t,0,clips[name].duration)
   mixer.update(0)
   root.updateMatrixWorld(true)
 }
 return {nodes,clips,sample}
}

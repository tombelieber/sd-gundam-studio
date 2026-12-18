import {Object3D,PerspectiveCamera,Vector3} from 'three'
import {pilotRig} from '../pilot/rig.js'
import {applyMotion} from './articulation.mjs'

const emptyDock={getBoundingClientRect:()=>({width:0})}
const looks={effects:true,clay:false,paper:false}

// The exact Studio hand layer is the owner of all attachment transfers.
// Its presentation camera and turntable must never alter the network pose.
export function driver(rig,asset){
  const camera=new PerspectiveCamera(26,1,.3,80)
  camera.position.z=20
  function sample(clip,time){
    for(let i=0;i<rig.bones.length;i++)rig.pose(i,'rest')
    applyMotion(asset.motion,rig.bones,clip,time)
  }
  const actor={nodes:rig.byName,sample}
  const surface={actor,model:new Object3D(),camera,prepare:sample,draw(){}}
  const manual=pilotRig(surface,{target:new Vector3()},emptyDock)
  function paint(frame,dt){
    manual.paint(frame,dt,looks)
    // Return only the sampled bones. The preceding authored sample is
    // restored internally before the next frame, including interrupted draws.
  }
  return {paint,reset:manual.reset}
}

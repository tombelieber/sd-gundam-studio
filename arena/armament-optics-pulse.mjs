import * as T from 'three'
import { pulseArt,tipAt } from '../stage/pulse.js'
import { lightRig } from './armament-optics-material.mjs'

// One gallery pulse per rail. In a burst each half may be assigned a
// different target. The actor's socket is in world space, but the etched
// arcs, barrel vapour and hot projectile are authored at Studio scale.
export function railOptics(scene,side,light){
  const rig=lightRig(scene),node=new T.Object3D()
  const eye=new T.PerspectiveCamera()
  // Studio indexes the two sides for spark seeds, roll and firing delay.
  // Keep only this side populated so its independently aimed rail cannot
  // draw an extra copy of the opposite discharge.
  const nodes=[]
  nodes[side]=node
  const pulse=pulseArt(rig.group,eye,nodes,side?[new T.Vector4(),light]:[light])
  const beam=rig.group.getObjectByName('Chalk')
  const smoke=rig.group.children.filter(o=>o.name==='Vapour')
  const axis=new T.Vector3(),y=new T.Vector3(),x=new T.Vector3(),z=new T.Vector3()
  const offset=tipAt(node,.008).negate()
  rig.connect()

  function paint(camera,origin,end,time,scale,gain,reduced){
    const length=axis.subVectors(end,origin).length()/scale
    if(length<.04)return
    axis.normalize()
    rig.gain.value=gain
    rig.group.position.copy(origin)
    rig.group.scale.setScalar(scale)
    eye.position.subVectors(camera.position,origin).multiplyScalar(1/scale)
    eye.quaternion.copy(camera.quaternion)
    eye.matrixWorldInverse.copy(camera.matrixWorldInverse)

    // Orient -Y along the barrel, with the barrel tip at the group origin.
    y.copy(axis).negate()
    z.set(0,1,0)
    if(Math.abs(axis.y)>.976)z.set(0,0,1)
    x.crossVectors(y,z).normalize()
    z.crossVectors(x,y)
    node.matrixWorld.makeBasis(x,y,z)
    node.matrixWorld.setPosition(z.copy(offset).applyMatrix4(node.matrixWorld))
    pulse.draw(time,reduced?1:3)
    if(light.w>0){
      light.x=light.x*scale+origin.x
      light.y=light.y*scale+origin.y
      light.z=light.z*scale+origin.z
    }

    // Keep the painted UV scale and head/afterimage timing. The world
    // geometry ends precisely on the contact, even at point-blank range.
    if(beam.visible){
      beam.position.copy(axis).multiplyScalar(length*.5)
      beam.scale.x=length
    }
    for(const wisp of smoke){
      if(!wisp.visible||wisp.scale.x<=length)continue
      wisp.position.copy(axis).multiplyScalar(length*.5)
      wisp.scale.x=length
    }
  }
  return {paint,clear:pulse.clear,dispose:rig.dispose}
}

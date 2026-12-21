import { Matrix4, MathUtils } from 'three'
import { floorAt } from './map.mjs'

function carriers({byName,anchors,asset,bones}) {
  const list=[]
  for(const side of ['R','L'])for(let i=0;i<4;i++){
    const node=byName['Plume'+i+'.'+side]
    const tip=anchors['plume'+i+side]
    if(!node||!tip)continue
    const seat=asset?.poses?.rest?.[bones.indexOf(node)]?.p
    if(!seat)continue
    list.push({node,seat,length:tip.position.y,floor:null})
  }
  return list
}

// The authored flight path surrounds a floating pilot. In battle only the
// free carriers need room above the current deck, sea or damaged rooftop.
// Keep x, z, scale and orientation intact. Aiming owns the final rotation.
export function plumeClearance() {
  const cache=new WeakMap(),inverse=new Matrix4()
  return function clear(pilot,p,state,dt){
    const cue=pilot.mesh.userData.cue
    const swivel=cue?.clip==='Aurora'
    let units=cache.get(pilot)
    if(!units){
      const gear=pilot.mesh.userData.gear
      const readyWings=(gear?.id==='wings'||gear?.id==='burst'||gear?.wol?.podDeploy>.05)&&!gear?.guarding&&(gear?.wol?.podDeploy>.05||gear?.draw>.25)
      if(!swivel&&!readyWings&&cue?.clip!=='Corona'&&cue?.key!=='rescue')return
      units=carriers(pilot)
      cache.set(pilot,units)
    }
    for(const u of units){
      const {node,seat,length}=u
      const departure=node.position.distanceToSquared(seat)
      if(departure<.0001){u.floor=null;continue}
      const m=node.matrixWorld.elements
      const x=m[12],y=m[13],z=m[14]
      const scale=Math.hypot(m[4],m[5],m[6])
      // A free emitter can pivot through a complete firing arc. The
      // retracted carrier only needs the swept width of its current pose.
      // The widest tip occupies a 0.49 model-unit radius. Include the
      // heel and middle fairing when estimating the fixed underside.
      const reach=scale*Math.hypot(length,.49)
      const dx=length*m[4],dy=length*m[5],dz=length*m[6]
      const pad=swivel?reach:scale*.52+.5*Math.max(Math.abs(dx),Math.abs(dz))
      // A zero-height floor query excludes the inside of an intact
      // wall and follows a surviving floor in a breached tower.
      const deck=floorAt(x+(swivel?0:dx*.5),z+(swivel?0:dz*.5),pad,state.damageChunks,p.y+1.6,0,state.airspace)
      const floor=u.floor>deck?MathUtils.damp(u.floor,deck,18,dt):deck
      u.floor=floor
      const bottom=swivel?y-reach:y+Math.min(0,dy)-scale*.52
      const depth=floor+.07-bottom
      if(depth<=0)continue
      // Redirect the bottom of the arc above the surface instead of
      // pinning every outbound unit to the same horizontal plane.
      const lift=(depth+.28*depth/(1+depth*.16))*MathUtils.smoothstep(departure,.0001,.24)
      const a=inverse.copy(node.parent.matrixWorld).invert().elements
      node.position.x+=a[4]*lift
      node.position.y+=a[5]*lift
      node.position.z+=a[6]*lift
      node.updateMatrixWorld(true)
    }
  }
}

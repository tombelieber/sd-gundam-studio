import {move,resetMotion} from './sim-flight.mjs'
import {nearby,obstruction} from './map.mjs'

// Probe the same swept flight motion behind the next 0.28 s of camera travel.
// A hard hit on this frame always wins. A corner ten frames away brings
// the eye in gradually while direct sight is still clear.
export function cameraLead(){
  const pilot={},eye={},pivot={}
  return (me,input,dt,state,from,to,hit)=>{
    if(!me.hp||!me.dashing||!input.boost)return hit
    const dx=to.x-from.x,dy=to.y-from.y,dz=to.z-from.z
    const reach=Math.max(Math.abs(dx),Math.abs(dz))+21
    const low=Math.min(from.y,to.y)-13
    if(!nearby(from.x,from.z,reach,undefined,state.airspace).some(b=>b.h>low))return hit
    resetMotion(pilot)
    pilot.x=me.x;pilot.y=me.y;pilot.z=me.z
    pilot.vx=me.vx;pilot.vy=me.vy;pilot.vz=me.vz
    pilot.boost=me.boost;pilot.dashing=me.dashing
    pilot.yaw=me.yaw;pilot.pitch=me.pitch;pilot.guard=me.guard
    const step=Math.max(1/120,Math.min(1/30,dt))
    for(let t=step;3.6*t<hit;t+=step){
      move(pilot,input,step,state.flight,state.damageChunks,state.airspace)
      pivot.x=pilot.x;pivot.y=pilot.y+1.6;pivot.z=pilot.z
      eye.x=pivot.x+dx;eye.y=pivot.y+dy;eye.z=pivot.z+dz
      hit=Math.min(hit,obstruction(pivot,eye,.31,state.damageChunks,state.airspace)+t*3.6)
    }
    return hit
  }
}

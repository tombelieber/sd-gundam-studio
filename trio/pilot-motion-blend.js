import {Quaternion,Vector3} from 'three'
import {ramp} from '../wing/score.js'

// Only these poses share the same carried load. A sword, detached carrier
// or remote formation owns its entire handover in the authored score.
const poses=new Set(['idle','flight','dash','flip','arrival','guard','shieldLong','rifle','vulcan','aegis'])
const upper=new Set(['guard','shieldLong','rifle','vulcan','aegis'])
const limbs=['Hip','Knee','Foot','Cuff','SkirtFront','SkirtRear','Skirt','Arm','Shoulder','Elbow','Hand','PalmFrame']
const span=['Wing','Vane0','Vane1','Vane2','Vane3','Disc','Socket']
const pair=keys=>keys.flatMap(key=>[key+'L',key+'R'])
const tracks=['Unit','Torso','Head',...pair(limbs),'Shield','ShieldTop','ShieldBottom','RifleSlide','Pack',...pair(span)]
const fans=new Set(['Pack',...pair(span)])
function record(key){
 return {key,fan:fans.has(key),world:/^(?:Arm|Shoulder)/.test(key),
  from:new Vector3(),position:new Vector3(),turn:new Quaternion(),rotation:new Quaternion()}
}

// Blend the reusable joints for a fraction of a second, including the
// first and last frame of a counter. Keep the shoulder axes in Unit space
// so torso yaw never pulls the deployed shield off its bearing.
export function pilotBlend(unit){
 const chest=new Quaternion(),inverse=new Quaternion(),axis=new Quaternion()
 const seat=new Vector3(),target=new Vector3()
 let last='',start=0,duration=0,bound,links,flying=false
 const ij=unit==='infinite-justice'
 function bind(r){
  if(bound===r)return
  bound=r
  links=tracks.filter(key=>r.n[key]).map(record)
 }
 function reset(){last='';duration=0;flying=false}
 function active(id,clock){
  return !!(last&&poses.has(id)&&(last!==id||clock-start<duration))
 }
 function apply(r,id,clock,air,airborne){
  if(!poses.has(id)){reset();return}
  bind(r)
  const n=r.n
  const changing=last!==id||flying!==airborne
  if(changing){
   // A carrier or raised guard needs a longer deceleration than a step.
   if(!last)duration=0
   else if(airborne!==flying||id==='flight'&&(last==='rifle'||last==='aegis'))duration=.34
   else if(last==='flight'||id==='flight')duration=.29
   else if(last==='aegis'||id==='aegis')duration=.27
   else duration=.22
   start=clock
  }
  const keep=airborne&&upper.has(id)&&(last==='flight'||upper.has(last))
  if(air&&upper.has(id))r.move('Unit',0,.312*air,air)
  const blend=duration?1-ramp(clock-start,0,duration):0
  chest.copy(n.Unit.quaternion).multiply(n.Torso.quaternion)
  for(let i=0;i<links.length;i++){
   const link=links[i],node=n[link.key]
   if(changing){
    link.from.copy(link.position)
    link.turn.copy(link.rotation)
   }
   if(link.fan&&keep){
    node.quaternion.copy(link.rotation)
    node.position.copy(link.position)
    continue
   }
   if(link.world)axis.multiplyQuaternions(chest,node.quaternion)
   else axis.copy(node.quaternion)
   if(blend){
    if(ij&&link.key==='Head'){
     // Keep both positions at the collar pivot while interpolating.
     seat.set(0,.635,0).applyQuaternion(axis).sub(node.position)
     target.set(0,.635,0).applyQuaternion(link.turn).sub(link.from)
     seat.lerp(target,blend)
     axis.slerp(link.turn,blend)
     node.position.set(0,.635,0).applyQuaternion(axis).sub(seat)
    }else{
     node.position.lerp(link.from,blend)
     axis.slerp(link.turn,blend)
    }
    if(link.key==='Torso')inverse.copy(n.Unit.quaternion).multiply(axis).invert()
    if(link.world)node.quaternion.multiplyQuaternions(inverse,axis)
    else node.quaternion.copy(axis)
   }
   link.position.copy(node.position)
   link.rotation.copy(axis)
  }
  if(ij&&blend)r.place('Guard','Shield',0,.32,.19,0,0,0)
  last=id;flying=airborne
 }
 return {apply,bind,reset,active}
}

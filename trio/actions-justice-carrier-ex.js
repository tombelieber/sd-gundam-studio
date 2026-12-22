import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {blades} from './actions-justice-blades.js'
import {melee} from './actions-justice-melee.js'
import {tools} from './actions-justice-carrier-tools.js'

const point=new Vector3(),axis=new Euler()
const rot=new Quaternion(),inv=new Quaternion()
const staff={ex:true}
const edge={offset:3.1,scale:2.5/4.9,ex:true}
const cable={offset:6.1,scale:2.65/3.65,ex:true}
const kick={offset:8.75,scale:4.05/3.95,ex:true}

export function finale(r,t,d){
 const q=Math.min(t,d-t)
 const draw=pulse(t,.76,1.46,2.42,3.26)
 const turn=pulse(t,3.1,4.42,4.7,5.87)
 const cut=pulse(t,5.31,5.96,6.12,6.84)
 const pull=pulse(t,7.38,7.94,8.17,8.88)
 const launch=pulse(t,8.22,9.21,10.68,11.58)
 const brake=pulse(t,11.18,11.84,12.19,13.24)
 const coast=pulse(t,.79,1.66,11.72,12.99)
 r.move('Unit',-.44*turn+.24*cut-.35*pull,.18*draw-.07*turn+.24*cut-.18*pull+.32*launch+.14*brake,
  .3*draw+.54*turn+.68*cut-.41*pull+.48*launch-.13*brake)
 r.rot('Unit',.06*turn+.08*cut-.12*pull-.13*brake,.34*turn-.24*cut-.12*brake,
  -.13*draw+.34*turn-.18*cut+.13*pull-.08*brake)
 if(t>=3.1&&t<5.6)melee(r,'edge',(t-edge.offset)/edge.scale,4.9,false,tools,edge)
 if(t>=6.1&&t<8.75)melee(r,'grapple',(t-cable.offset)/cable.scale,3.65,false,tools,cable)
 if(t>=8.75&&t<12.8)melee(r,'griffon',(t-kick.offset)/kick.scale,3.95,false,tools,kick)
 blades(r,'staff',t,d,false,tools,staff)
 // The jets rise behind the head on the last kick. Withdraw along the
 // latch first and turn the whole carrier clear of the shoulders.
 const exit=pulse(t,7.93,8.49,11.84,12.41)
 const flip=pulse(t,8.28,9.32,11.57,12.08)
 const follow=pulse(t,8.59,9.37,11.61,11.97)
 r.move('Pack',0,.53*exit+1.16*flip,-2.98*exit+1.17*follow)
 r.rot('Pack',2.47*flip)
 if(follow>0){
  const pilot=r.n.Unit,carrier=r.n.Pack
  // Counter the hip turn. The hull coasts on the entry heading as the
  // pilot kicks sideways, then falls back into line for the latch.
  pilot.parent.localToWorld(point.set(.14*brake,1.64+.34*launch,-3.84+.47*launch))
  carrier.position.lerp(carrier.parent.worldToLocal(point),follow)
  pilot.parent.getWorldQuaternion(rot)
  rot.multiply(inv.setFromEuler(axis.set(1.01+.09*launch,.13*brake,-.082*brake)))
  carrier.parent.getWorldQuaternion(inv)
  carrier.quaternion.slerp(inv.invert().multiply(rot),follow)
 }
 tools.wings(r,ramp(q,.1,.85),pulse(t,8.52,9.21,11.73,12.38))
 for(let i=0;i<2;i++){
  const s=i?'R':'L',sign=i?-1:1
  const jet=.21*coast+.33*draw+(.46+sign*.15)*turn+.45*cut+.14*pull+.61*launch+.23*brake
  r.jet('Jet'+s,jet,'blue',1.28+jet*1.51+.92*launch,1)
  for(const sole of r.soles[s])r.jet(sole,(i?.62:.39)*brake,'cyan',1.24)
 }
 r.sound('thrust',.86,'Pack','cruise',11.81)
 r.sound('jet',3.39,'Pack')
 r.sound('servo',7.94,'Pack','hinge',.83)
 r.sound('field',8.56,'WingL','blade',3.77)
 r.sound('servo',11.66,'Pack','hinge',.71)
 r.sound('jet',8.5,'Pack')
 r.sound('jet',11.31,'SoleRearR')
}

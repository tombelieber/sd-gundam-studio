import {Euler,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

// Angles are local radians, in the GLB joint order. The shoulder plate
// shares the bearing and the initial short stroke out of the intake.
// Slide, arm ZXY + inward cant, elbow XYZ, wrist XYZ.
export const ready=[.047,-.2,-.77,-.1,0, -.7,0,.12, 2.2,0,.58]
export const raised=[.059,-.18,-2.05,-.15,0, -1.14,0,-.6, 1.88,0,0]
export const empty=[0,-.268,0,0,0, -Math.PI/2+.34,0,0, Math.PI/2,0,0]
export const primary=[.08409,.01014,-1.31196,-.0068,.27025, -.23092,0,.76574, 1.86232,-.24101,1.55665]
export const support=[.109947,-.08939,-1.206193,-.051097,-.297954, -.206986,-.082177,-.938804, .038482,.050085,-.156445]
const seatStart=new Vector3(.147,-.213,.07),seatEnd=new Vector3(-.102,-.12,.078)
const spindle=new Vector3(.154,-.113,-.069)
const palmRotation=new Quaternion().setFromEuler(new Euler(-.00423,-.2409,-.93013))
const joint=new Quaternion(),euler=new Euler()

function blend(a,b,i,k){return a[i]+(b[i]-a[i])*k}
export function arm(r,side,a,b,k,amount=1){
 const s=side==='L'?1:-1
 const upper=r.n['Arm'+side],plate=r.n['Shoulder'+side]
 const elbow=r.n['Elbow'+side],wrist=r.n['Hand'+side]
 upper.position.x+=(s*(1.26+blend(a,b,0,k))-upper.position.x)*amount
 plate.position.x=upper.position.x
 joint.setFromEuler(euler.set(blend(a,b,2,k),blend(a,b,3,k),blend(a,b,1,k),'ZXY'))
 upper.quaternion.slerp(joint,amount)
 r.rot('Arm'+side,0,0,blend(a,b,4,k)*amount)
 plate.quaternion.copy(upper.quaternion)
 r.rot('Shoulder'+side,0,0,-s*.23)
 joint.setFromEuler(euler.set(blend(a,b,5,k),blend(a,b,6,k),blend(a,b,7,k),'XYZ'))
 elbow.quaternion.slerp(joint,amount)
 joint.setFromEuler(euler.set(blend(a,b,8,k),blend(a,b,9,k),blend(a,b,10,k)))
 wrist.quaternion.slerp(joint,amount)
}

// A single primary grip fits between the guard cheeks. The support glove
// cups the narrow barrel behind it. Both poses were solved together on the
// assembled arm lengths and the eccentric left clevis.
export function brace(r,t,finish){
 const back=t-finish
 const time=Math.min(t,3.66-back*(1.03+.21*ramp(back,.24,.59)))
 const lead=ramp(time,2.83,3.51)
 const catchUp=ramp(time,2.91,3.66)
 if(lead)arm(r,'R',ready,primary,lead)
 if(catchUp){
  const offer=pulse(catchUp,.68,.85,.923,1)
  r.rot('ElbowR',.0565*offer,.2233*offer,-.208*offer)
  arm(r,'L',support,support,0,catchUp)
  const spread=.065*pulse(catchUp,.05,.24,.38,.63)
  r.move('ArmL',spread)
  r.move('ShoulderL',spread)
  r.rot('Shield',0,0,-1.24184*ramp(catchUp,0,.53))
  rollSupport(r,catchUp)
  for(let i=0;i<4;i++){
   const unseal=pulse(catchUp,.594,.79,.869-.017*i,.995)
   r.rot('Knuckle'+i+'L',1.18*unseal)
   r.rot('Tip'+i+'L',1.25*unseal)
  }
 }
}

export function rollSupport(r,catchUp){
  const palm=r.n.PalmFrameL
  const arc=pulse(catchUp,.005,.29,.51,.73)
  joint.setFromEuler(euler.set(.16*arc,.109*arc,.947*arc))
  palm.quaternion.slerp(palmRotation,catchUp).premultiply(joint)
  palm.position.copy(seatStart).lerp(seatEnd,catchUp).applyQuaternion(palm.quaternion).negate().add(spindle)
  r.move('PalmFrameL',-.045*arc,-.086*arc,-.051*arc)
}

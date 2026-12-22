import {Quaternion,Vector3} from 'three'
import {ramp} from '../wing/score.js'

// The pauldron's hinge is concentric with the upper arm. The outer plate
// rides on that bearing, with a short outward stroke to clear the intake.
export function pauldron(r,side,time,travel){
 const arm=r.n['Arm'+side],plate=r.n['Shoulder'+side]
 const sign=side==='L'?1:-1
 const engage=ramp(time,0,.11)
 arm.position.x+=sign*travel
 plate.position.x=arm.position.x
 plate.quaternion.copy(arm.quaternion)
 r.rot('Shoulder'+side,0,0,-sign*(.268-.038*engage))
}

const bearingR=new Vector3(-.119,.029,.113).normalize()
const bearingL=new Vector3(.154,-.113,-.069).normalize()
const aim=new Vector3(),pivot=new Quaternion(),identity=new Quaternion()

// Aim the eccentric ball at the recess inside the glove. Counter-rotate
// the glove by the same amount to preserve both the grip and the bore.
export function seat(r,side,k,x,y,z){
 if(!k)return
 const hand=r.n['Hand'+side],palm=r.n['PalmFrame'+side]
 const axis=side==='L'?bearingL:bearingR
 aim.set(x,y,z).applyQuaternion(palm.quaternion).add(palm.position).normalize()
 pivot.setFromUnitVectors(axis,aim).slerp(identity,1-k)
 hand.quaternion.multiply(pivot)
 palm.position.applyQuaternion(pivot.invert())
 palm.quaternion.premultiply(pivot)
}

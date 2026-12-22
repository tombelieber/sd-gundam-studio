import {Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'

const half=Math.PI/2
const turn=new Quaternion(),x=new Vector3(1,0,0)
const bends=[.87,.40,.62]
const digits=Object.fromEntries(['L','R'].map(side=>[side,Array.from({length:12},(_,j)=>
 'Finger'+(1+Math.floor(j/3))+'_'+(1+j%3)+side)]))

// Carry the grip aft on the shoulder bearing before uncurling. The clamp
// is beyond arm's reach. Roll the stock outside the lower rack, fold the
// handle clear of the palm and let the rifle coast into the catch from aft.
// The same transfer run backwards puts the rifle in the opposite hand.
export function stow(r,k,swap=0){
 if(!k&&!swap)return
 const side=swap?'L':'R',s=swap?1:-1,f=swap?1-swap:k
 if(f===1){
  r.rot('RifleGrip',-half)
  return r.place('Rifle','Clamp',0,0,0,0,0,0)
 }
 const reach=pulse(f,0,.38,.42,.73)
 const wheel=pulse(f,.08,.375,.42,.73)
 const open=pulse(f,.305,.43,.565,.726)
 if(reach>0){
  r.rot('Arm'+side,0,0,s*.39*reach)
  r.rot('Elbow'+side,.12*wheel)
  r.n['Arm'+side].quaternion.premultiply(turn.setFromAxisAngle(x,1.41*wheel))
  r.n['Shoulder'+side].quaternion.premultiply(turn)
  r.rot('Hand'+side,0,0,-s*2.1*wheel)
 }
 if(open>0){
  // Uncurl on the local hinges. The thumb rolls away in palm space
  // before the flared heel passes the bridge of the palm.
  for(let i=0;i<12;i++)r.rot(digits[side][i],bends[i%3]*open)
  r.n['Finger5_1'+side].quaternion.premultiply(turn.setFromAxisAngle(x,-.33*open))
 }
 r.place('Rifle','Grip'+side,-s*.4*ramp(f,.378,.463),1.22*ramp(f,.429,.536),0,0,0,0)
 r.place('Rifle','Torso',s*3.33,.66,-1.63,3.16,s*.50,-s*1.25,ramp(f,.435,.585))
 r.place('Rifle','Torso',s*2.33,.77,-2.71,3.55,s*.14,-s*.66,ramp(f,.56,.75))
 r.place('Rifle','Clamp',0,.72,0,0,0,0,ramp(f,.65,.91))
 r.place('Rifle','Clamp',0,0,0,0,0,0,ramp(f,.779,1))
 r.rot('RifleGrip',-half*ramp(f,.56,.8))
}

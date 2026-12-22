import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'

const both=[['L',1],['R',-1]]
const stance=new Euler()
const root=new Vector3(),tip=new Vector3()

function wings(r,k,lit=0) {
 for (const [s,sign] of both) {
  r.rot('Wing'+s,0,-1.4*sign*k,0)
  if(lit>0) {
   r.n['WingRoot'+s].getWorldPosition(root)
   r.n['WingEnd'+s].getWorldPosition(tip)
   r.line(root,tip.lerpVectors(root,tip,lit),lit,'pink',.088)
   r.glow(tip,lit*.67,'pink',.36)
  }
 }
}

function fingers(r,s,k) {
 if(k<=0)return
 for(let finger=1;finger<=4;finger++)for(let joint=1;joint<=3;joint++){
  const axis=r.n['Finger'+finger+joint+s].rotation
  axis.x+=(-.16-axis.x)*k
 }
}

const rearSwing=new Quaternion()
function store(r,q){
 // Swing clear of the right knee. Tuck the shoulder back in as the
 // wrist carries the post behind the hip, then unwind on the empty hand.
 const open=pulse(q,.03,.265,.655,.844)
 const aft=pulse(q,.11,.513,.677,.841)
 rearSwing.setFromEuler(stance.set(1.06*aft,0,-.705*open+.371*pulse(q,.403,.545,.652,.827)))
 r.n.ArmR.quaternion.premultiply(rearSwing)
 rearSwing.setFromEuler(stance.set(0,0,13*Math.PI/180))
 r.n.ShoulderR.quaternion.slerp(rearSwing.premultiply(r.n.ArmR.quaternion),pulse(q,.01,.18,.7,.844))
 fingers(r,'R',.32*pulse(q,.31,.48,.67,.825))
 r.sound('deploy',.77,'RifleStore')
}

function seatRifle(r,q){
 if(q<=.08)return
 // The stowed foil tips straddle the incoming rifle rail. Open both
 // together, leaving a wider spread already set by the action intact.
 const limit=1.4-1.4*pulse(q,.08,.43,.8,1.1)
 r.n.WingR.rotation.y=Math.max(r.n.WingR.rotation.y,-limit)
 r.n.WingL.rotation.y=Math.min(r.n.WingL.rotation.y,limit)
 if(q<.809){
  // Keep the post centred in the fist until the backswing is complete.
  // Draw out along its own axis before the optic passes the thumb.
  const yaw=1.13*ramp(q,.304,.444)
  const release=ramp(q,.525,.617)
  r.move('Rifle',.12*ramp(q,.59,.639),-.612*release,.155*ramp(q,.581,.638))
  r.rot('Rifle',0,yaw)
  r.place('Rifle','Unit',-1.48,-2.19,-1.8,0,1.58,0,ramp(q,.613,.744))
 }
 const k=ramp(q,.714,.849)
 r.place('Rifle','RifleStore',.51*(1-k),-.21*(1-k),0,0,0,0,ramp(q,.674,.809))
}

export const tools={wings,store,fingers,seatRifle}

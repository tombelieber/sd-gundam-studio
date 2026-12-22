import {Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'
import {arm,ready,empty,rollSupport,support} from './actions-destiny-sword-joints.js'

const {PI,sin}=Math
const joint=new Quaternion(),axis=new Vector3(0,1,0),cross=new Vector3(1,0,0)
const send=[.064,-.16,-1.17,-.03,.1, -.37,-.12,.4, 2.19,.88,.95]
const receive=[0.10327,-0.05805,-1.20141,-0.30903,0.1302,-0.44577,-0.38918,-0.79309,0.12654,0.92898,0.66613,-1.10234]
const trail=[.06358,.31136,-.09247,.00078,-.04984,-.15936,-.08049,.06338,.09765,.99664,.84243,-1.12874]

export function pass(r,t,time,boost,duration){
 r.sound('jet',3.08,'JetR')
 r.sound('thrust',3.05,'JetR','burn',1.08)
 r.sound('jet',4.57,'JetL')
 r.sound('thrust',4.55,'JetL','burn',1.07)
 r.sound('deploy',3.78,'PalmFrameL')
 r.sound('deploy',duration-3.25,'PalmFrameR')
 if(time<2.85)return
 const swing=ramp(time,2.85,3.265)
 const catchUp=ramp(time,2.945,3.53)
 const lower=ramp(time,3.831,4.666)
 const rest=ramp(time,3.48,4.17)
 if(time<3.48)arm(r,'R',ready,send,swing)
 else arm(r,'R',send,empty,rest)
 if(catchUp){
  const offer=ramp(catchUp,.65,1)
  arm(r,'L',support,support,0,catchUp)
  arm(r,'L',receive,trail,lower,offer)
  const spread=.063*pulse(catchUp,.05,.24,.38,.63)
  r.move('ArmL',spread)
  r.move('ShoulderL',spread)
  r.rot('Shield',0,0,(-1.24184+(trail[11]+1.24184)*lower)*ramp(catchUp,0,.53))
  rollSupport(r,catchUp)
  const spin=pulse(time,3.391,3.536,3.947,4.097)
  r.rot('ElbowL',0,-1.365*spin)
  r.n.HandL.quaternion.premultiply(joint.setFromAxisAngle(axis,1.365*spin))
  const bend=pulse(time,3.414,3.47,3.51,3.59)+pulse(time,3.921,3.977,4.069,4.14)
  r.n.HandL.quaternion.premultiply(joint.setFromAxisAngle(cross,-.081*bend))
  r.rot('Shield',0,0,.195*spin)
 }
 for(let i=0;i<4;i++){
  const openR=pulse(time+.014*i,3.08,3.25,3.61,4.02)
  const openL=pulse(time+.014*i,3.523,3.648,3.82,3.982)
  r.rot('Knuckle'+i+'R',1.19*openR)
  r.rot('Tip'+i+'R',1.25*openR)
  r.rot('Knuckle'+i+'L',1.19*openL)
  r.rot('Tip'+i+'L',1.25*openL)
 }
 const turn=pulse(time,2.85,3.25,3.35,3.85)
 const lift=pulse(time,3.21,3.78,4.01,4.9)
 const strike=pulse(t,4.47,4.96,5.09,5.73)
 r.n.Unit.rotation.set(.12*turn-.11*lift,.32*turn-.27*lift,.09*turn-.16*lift,'YXZ')
 r.rot('Head',-.08*turn,-.26*turn+.22*lift,.07*lift)
 r.move('Unit',-.13*turn+.15*lift,.17*lift,-.07*turn+.23*lift)
 r.rot('HipR',-.43*turn-.23*lift)
 r.rot('HipL',.16*turn+.21*lift)
 r.rot('KneeR',.42*turn+.35*lift)
 r.rot('KneeL',-.16*lift)
 r.rot('FootR',.12*turn-.13*lift)
 r.rot('FootL',.17*lift)
 boost(r,'R',.62*turn+.83*strike,t)
 boost(r,'L',.57*lift+.68*strike,t-.016)

}

// Left spindle is offset and rotated relative to the right. Pass the hilt
// between open jaws first, then tuck the spine back under the shield.
export function passBlade(r,time){
 if(time<=3.25)return
 const gap=.59*ramp(time,3.25,3.395)
 const slide=ramp(time,3.422,3.635)
 const catchUp=.575*(1-ramp(time,3.635,3.788))
 if(slide<1)r.place('Sword','HandR',gap,.024,.348,0,3.32,0)
 r.place('Sword','PalmFrameL',-.016,-.312,.224+catchUp,PI/2-2.96-.29612*ramp(time,3.85,4.12),0,-PI/2,slide)
 const arc=sin(PI*slide)
 r.move('Sword',0,.185*arc,.413*arc)
}

import {Matrix4,Quaternion,Vector3} from 'three'
import {seamPose} from './mating'
import {pulse,ramp} from './score'

const {sin,cos,PI}=Math
const v=(...p)=>new Vector3(...p)

// Use the azimuth of a moving shell as its roll reference. A quaternion from
// +Y to the gaze direction alone flips near the opposite pole.
export function watch(w,origin,roll){
 const y=origin.clone().normalize().negate()
 const x=v(y.y,-y.x,0).normalize().applyAxisAngle(y,roll)
 const z=v().crossVectors(x,y)
 return {p:origin,q:new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z))}
}

// A six-second cycle has four entries 90 degrees apart. Each pair slides
// together, crosses the stage on a fixed tangent and returns on a banked arc.
// Construct its frame at absolute time so scrubbing and reversed playback
// use the same orientation through contact and round either pole.
export function flyby(w,t,seed){
 const phase=((t-w.i*1.5)%6+6)%6
 const a=.436-PI/3*(t-phase)
 const link=pulse(phase,.03,.53,1.24,1.78)
 const start=7.55,exit=5.78
 const turn=ramp(phase,1.31,6)
 const active=phase<=1.31
 const tilt=.253*sin(2*a+.39)
 const yaw=active?a:a+PI*(1+turn)
 const altitude=active?tilt:-tilt*cos(turn*PI)+.188*sin(turn*2*PI)
 const radial=v(cos(yaw)*cos(altitude),sin(yaw)*cos(altitude),sin(altitude))
 const side=v(-sin(yaw),cos(yaw),0)
 const up=v().crossVectors(radial,side)
 const length=active?start-(start+exit)*ramp(phase,.59,1.31)
      :exit+(start-exit)*ramp(phase,1.31,2.55)+.31*sin(turn*PI*2)
 const u=sin(PI*turn)
 const pitch=active?PI:PI*ramp(phase,1.31,2.67)+.23*u*cos(phase*3+w.side+seed)
 const direction=radial.clone().multiplyScalar(cos(pitch)).addScaledVector(up,sin(pitch))
 const bank=active?0:PI*(1-ramp(phase,1.85,5.52))+.45*u*sin(phase*2.31+seed+w.i)
 const normal=side.applyAxisAngle(direction,bank)
 const gap=(.744+.225*u*sin(2*phase+seed+w.i))*(1-link)
 const origin=radial.multiplyScalar(length)
 const {p,q}=seamPose(w,origin,direction,normal,gap)
 return {p,q,direction,phase,link}
}

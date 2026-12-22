import {Vector3,Euler,Quaternion} from 'three'
import {ramp,pulse} from '../wing/score.js'
import {pauldron} from './fire-destiny-joints.js'
import {firePalma} from './fire-destiny-palma.js'
import {cannonClock} from './fire-destiny-cannon.js'

export {init} from './actions-destiny-wings-light.js'
export {flashEdge} from './actions-destiny-wings-edge.js'

const sides=['L','R']
const vanes=[.94,.68,.43,.29]
const ready=[.80,.35,.10,.14]
const f=1/60
const centre=new Vector3()

// The high-energy cannon and palm transfers were fitted against these exact
// wing angles. Keep the clearance kick on Vane3 supplied by the weapon driver.
function gunFan(r,id,t,duration){
 let spread=0
 if(id==='palma')spread=.87*pulse(t,.14,.82,duration-.79,duration-.07)
 if(id==='cannonReady'||id==='cannon')spread=.42*ramp(cannonClock(t,duration,id!=='cannon'),.05,.61)
 for(const side of sides){
  const s=side==='L'?1:-1
  const close=1-spread
  const trail=.035*spread*Math.sin(t*3.2)
  r.rot('Wing'+side,.035*spread,0,s*(2.03*spread+trail+.57*close))
  for(let i=0;i<4;i++){
   const open=ramp(spread,.04*i,.88+.04*i)
   r.rot('Vane'+i+side,.025*open,0,s*(vanes[i]*open+trail+ready[i]*close))
  }
 }
 r.destinyLight?.clear()
}

const phases=[.095,.021,.185,.24],stops=[.73,.87,.91,1]
const travel=[.018,.031,.029,.015],fold=[.63,.34,.13,.05]
function hinge(r,side,spread,shut,load,brake,roll,settle){
 const sign=side==='L'?1:-1
 const opening=ramp(spread,side==='L'?.018:0,.99)
 const lower=ramp(shut,.1,.98)
 const slip=roll*sign
 const stress=opening*(-.042*load+.052*brake+.055*slip)
 const flex=stress+.039*settle
 const tip=.57*(1-lower)+1.46*opening+(flex>0?.019*Math.tanh(flex/.019):flex)
 r.rot('Wing'+side,.035*opening+.007*load,0,sign*tip)
 for(let i=0;i<4;i++){
  const k=ramp(spread,phases[i]+(side==='R'?.014:0),stops[i])
  const close=ramp(shut,fold[i]*.36,.78+.245*fold[i])
  const lag=travel[i]*(k*(.57*slip-.62*load+brake)+settle)
  const angle=ready[i]*(1-close)+(vanes[i]-ready[i])*k+lag
  r.rot('Vane'+i+side,.025*k,0,sign*angle)
 }
}

const transition=80*f
const upright=new Quaternion(),angles=new Euler()

// The unarmed hover is part of the reveal. Bring the rifle home first,
// lower the freed trigger arm and draw both feet in under the hips.
function reveal(r,t,duration){
 firePalma(r,t,duration,true)
 const drop=ramp(t,1.282,1.734)
 if(!drop)return
 const fold=ramp(t,1.286,1.861)
 const swell=pulse(t,1.84,2.056,2.115,2.48)
 const settle=pulse(t,2.13,2.273,2.337,2.626)
 r.move('Unit',0,.125*drop+.065*swell-.014*settle,.086*swell-.039*settle)
 r.rot('Unit',-.037*swell+.022*settle)
 r.rot('Head',.094*swell-.021*settle)
 r.rot('ElbowR',1.031*drop)
 r.place('Rifle','Torso',-.055,-.86,-.765,0,-Math.PI/2,0)
 for(const side of sides){
  const s=side==='L'?1:-1
  const hand=side==='L'?ramp(t,1.316,1.835):drop
  for(let i=0;i<4;i++){
   r.rot('Finger'+i+side,(.375+.045*i)*hand)
   r.rot('Knuckle'+i+side,(.51+.045*i)*hand)
   r.rot('Tip'+i+side,(.677+.039*i)*hand)
  }
  r.rot('Thumb'+side,.124*hand,0,s*.158*hand)
  r.n['Hip'+side].quaternion.slerp(upright.setFromEuler(angles.set(s>0?-.108:-.061,.064*s,.046*s)),fold)
  r.n['Knee'+side].quaternion.slerp(upright.setFromEuler(angles.set(.118+.076*swell,0,0)),fold)
  r.rot('Foot'+side,.204*fold+.117*settle,0,-s*.027*fold)
 }
}

// The horizontal glint precedes the V by four source frames. Two frames
// later the central flash opens, then the white core blooms over four more.
export function fan(r,id,t,duration){
 if(id==='palma'||id==='cannonReady'||id==='cannon'||id==='rifle'||id==='vulcan'||id==='holster'){
  gunFan(r,id,t,duration)
  return
 }
 if(id!=='flash'&&id!=='flashSaber')r.destinyLight?.sweep.clear()
 let spread=0,shut=0,shock=0,light=0,lead=0,drive=0,brake=0,roll=0,settle=0
 let ray=0,fade=duration-1.29
 if(id==='folded'){
  shut=ramp(t,.1,1.33)
  for(const side of sides)pauldron(r,side,t,0)
  r.sound('deploy',.19,'WingR')
  r.sound('servo',.1,'WingR','hinge',1.23)
 }else if(id==='spread'||id==='light'){
  reveal(r,t,duration)
  const local=t-transition
  ray=id==='light'?transition+.65:0
  spread=.565*ramp(local,.469,.652)+.435*ramp(local,.646,.766)
  settle=pulse(local,.697,.791,.808,.928)-.39*pulse(local,.84,.938,.954,1.18)
  r.sound('deploy',transition+.478,'WingR')
  r.sound('servo',transition+.469,'WingR','hinge',.459)
 }else if(id==='blast'||id==='arondightEX'||id==='palmaSword'||id==='flash'||id==='flashSaber'){
  ray=id==='palmaSword'?.69:id==='flash'||id==='flashSaber'?.71:.45
  const close=ramp(t,duration-1.01,duration-.18)
  spread=(.565*ramp(t,.039,ray-.025)+.435*ramp(t,ray-.015,ray+.125))*(1-close)
  settle=pulse(t,ray+.05,ray+.141,ray+.152,ray+.312)-.24*pulse(t,ray+.203,ray+.30,ray+.32,ray+.535)
  if(id==='blast'){
   drive=pulse(t,3.19,3.82,4.048,4.62)
   brake=pulse(t,4.095,4.42,4.54,4.965)
   roll=.46*drive-.2*brake
  }else if(id==='arondightEX'){
   drive=pulse(t,3.03,3.38,3.62,4.23)+.81*pulse(t,5.19,5.53,5.77,6.32)+
    .64*pulse(t,8.13,8.51,8.61,8.94)
   brake=pulse(t,5.91,6.24,6.33,6.84)+.83*pulse(t,8.65,8.89,9.05,9.37)
   roll=.48*drive-.67*brake
  }else if(id==='palmaSword'){
   drive=pulse(t,4.48,4.95,5.17,5.61)
   brake=pulse(t,5.28,5.59,5.70,6.21)
   roll=-.62*drive
  }else if(id==='flash'){
   drive=pulse(t,1.69,2.193,2.52,2.92)
   brake=pulse(t,2.52,2.81,2.94,3.38)+.5*pulse(t,3.41,3.89,4.03,4.35)
   roll=.62*drive-.58*brake
  }else{
   drive=pulse(t,2.37,2.84,3.18,3.64)
   brake=pulse(t,3.25,3.53,3.6,4.14)
   roll=.44*drive-.81*brake
  }
  r.sound('deploy',.05,'WingL')
  r.sound('servo',.039,'WingR','hinge',ray+.115)
  r.sound('servo',duration-1.01,'WingR','hinge',.83)
 }else if(id==='flight'){
  spread=ramp(t,.12,.8)
  drive=ramp(t,.36,.72)-.61*ramp(t,.83,1.57)
  settle=pulse(t,.61,.82,.87,1.27)
  r.sound('deploy',.15,'WingR')
  r.sound('servo',.12,'WingR','hinge',.68)
 }else if(id==='dash'){
  ray=.57
  spread=pulse(t,.065,.718,2.715,3.78)
  drive=pulse(t,.957,1.31,1.95,2.395)
  brake=pulse(t,2.012,2.275,2.436,2.839)
  roll=.38*drive-.29*brake
  fade=2.44
  r.sound('servo',.065,'WingR','hinge',.653)
  r.sound('servo',2.715,'WingR','hinge',1.065)
 }else if(id==='arrival'){
  spread=.83*pulse(t,.17,1.01,3.96,5.49)
  drive=pulse(t,.519,.887,1.31,2.26)
  brake=pulse(t,2.32,2.71,2.875,3.78)
  roll=.95*pulse(t,1.17,1.68,1.9,2.47)-.32*brake
  r.sound('servo',.17,'WingR','hinge',.84)
  r.sound('servo',3.96,'WingR','hinge',1.53)
 }else if(id==='flip'){
  ray=.585
  spread=pulse(t,.105,.729,2.92,3.84)
  drive=pulse(t,.433,.776,2.27,2.696)
  brake=pulse(t,2.52,2.84,2.97,3.28)
  roll=pulse(t,.67,1.24,1.55,2.2)-.81*pulse(t,2.08,2.61,2.75,3.11)
  fade=2.68
  r.sound('servo',.105,'WingR','hinge',.624)
  r.sound('servo',2.92,'WingR','hinge',.92)
 }else if(id==='arondight'){
  spread=.877*pulse(t,.141,.898,duration-.907,duration-.13)
  drive=pulse(t,2.997,3.306,3.625,4.113)
  brake=pulse(t,3.698,4.096,4.164,4.52)
  roll=-.64*drive
  r.sound('servo',.141,'WingR','hinge',.757)
  r.sound('servo',duration-.907,'WingR','hinge',.777)
 }else if(id==='sword'){
  spread=.42*ramp(t,.05,.61)
  r.sound('servo',.05,'WingR','hinge',.56)
 }else if(id==='ultimate'){
  spread=.91*pulse(t,1.38,2.16,2.99,3.62)
  r.sound('servo',1.38,'WingR','hinge',.78)
  r.sound('servo',2.99,'WingR','hinge',.63)
 }else if(id==='gg'){
  spread=.53*pulse(t,1.34,2.12,2.91,3.61)
 }else if(id==='gather'){
  spread=.24*pulse(t,1.4,2.15,3,3.57)
 }
 if(ray){
  const dt=t-ray
  lead=dt>-2*f&&dt<16*f?dt+2*f:0
  shock=pulse(dt,5*f,9*f,10*f,21*f)
  light=ramp(dt,5*f,12*f)*(id==='light'?1:1-ramp(t,fade,fade+.304))
  r.fire=Math.max(r.fire,shock*.86)
  if(shock&&!r.destinyLight)r.glow(r.n.Pack.getWorldPosition(centre),shock,'pink',6.43)
  r.sound('burst',ray+6*f,'Pack')
  const start=ray+5*f,end=id==='light'?duration:fade+.304
  r.sound('field',start,'Pack','wings',end-start)
 }
 for(const side of sides)hinge(r,side,spread,shut,drive,brake,roll,settle)
 r.destinyLight?.sample(t,light,shock,drive,brake,roll,lead)
}

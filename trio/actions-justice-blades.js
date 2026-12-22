// X19A Super Lacerta, in absolute Studio seconds. The two-ended grip is
// visible in the pass and turn. The independent pair is a Studio study.
import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {shin} from './actions-justice-melee.js'
import {draw} from './actions-justice-blades-ik.js'

const {sin,PI}=Math
const tips=['SaberTipR','SaberTipL']
const shaft={x:0,y:0,z:0,angle:0,pitch:0,roll:0,dive:0}
const base=new Vector3(),end=new Vector3()
function set(x,y,z,angle,pitch=0,roll=0,dive=0){
 shaft.x=x;shaft.y=y;shaft.z=z;shaft.angle=angle;shaft.pitch=pitch;shaft.roll=roll;shaft.dive=dive
}

// Centre the joined weapon on the right palm. Keep the left elbow, shield
// and Grapple free throughout the subsequent EX beats.
function staffPose(q,t,pass,whirl,ex){
 const carry=ramp(q,2.05,2.32),raise=ramp(q,2.27,2.59)
 const swing=pulse(q,2.20,2.36,2.39,2.53)
 const setBack=ex?ramp(t,2.67,3.15)*ramp(q,2.01,2.37):0
 const arc=ex?pulse(t,5.23,5.64,5.91,6.42):0
 const front=ex?pulse(t,5.41,5.87,6.08,6.40):0
 // Counterbalance the left throws and the right kick. Keep the upper
 // blade outboard while the head turns into the finishing strike.
 const toss=ex?pulse(t,3.28,3.96,4.26,5.18):0
 const tug=ex?pulse(t,6.63,7.18,7.55,8.16):0
 const drag=ex?pulse(t,7.53,7.98,8.21,8.94):0
 const kick=ex?pulse(t,9.12,10.52,11.50,12.10):0
 const recoil=ex?pulse(t,11.28,11.73,11.84,12.20):0
 const load=pass?pulse(t,2.58,2.94,2.99,3.41):0
 const cut=pass?pulse(t,2.93,3.36,3.53,4.22):0
 const through=pass?pulse(t,3.24,3.56,3.68,4.27):0
 const turn=whirl?pulse(t,2.66,3.08,3.29,3.65):0
 const follow=whirl?pulse(t,3.2,3.68,3.93,4.55):0
 const tip=whirl?pulse(t,3.5,3.96,4,4.49):0
 set(-.46-.39*carry+.22*raise-.35*load-.17*through-.52*turn+.16*follow-1.18*setBack+.84*front-.12*toss+.07*tug-.13*drag-.16*kick+.08*recoil,
     .47+.13*carry+.18*raise+.28*load-.69*cut-.15*turn+.33*follow-.52*setBack+.71*arc+.32*front+.19*toss-.15*tug+.24*drag-.21*kick+.16*recoil,
     1.43-.21*swing+.12*raise-.2*load-.16*cut-.41*turn+.013*follow-.55*setBack+.47*front-.17*toss+.16*tug-.17*drag-.21*kick+.11*recoil,
     PI/2-.43*raise-.44*load+1.17*cut-1.8*through+.74*turn-.59*follow+.66*tip-1.08*setBack+1.74*front+.16*toss+.073*tug-.06*drag+.115*kick-.10*recoil,
     .32*swing+.02*raise-.10*cut-.14*turn-.060*follow-.12*setBack+.05*arc-.16*toss+.14*tug-.10*drag-.08*kick+.11*recoil,
     .07*raise+.13*cut-.16*turn+.146*arc-.18*recoil,whirl?pulse(t,2.93,3.16,3.39,3.49):0)
}

const facing=new Euler(),spine=new Euler(),travel=new Vector3(),rise=new Vector3()
// With no rig, evaluate only the transforms needed for historical tips.
function body(r,t,q,pass,whirl,single,weight){
 const gather=pulse(q,.61,.97,1.24,1.71)*weight
 const set=ramp(q,1.13,1.86)*weight
 const lock=pulse(q,1.74,1.92,1.94,2.17)*weight
 const show=ramp(q,2.13,2.55)*weight
 const lean=single?ramp(q,1.28,1.94)*weight:0
 const load=pass?pulse(t,2.52,2.85,2.98,3.38):0
 const drive=pass?pulse(t,2.93,3.35,3.49,4.19):0
 const arrest=pass?pulse(t,3.36,3.75,3.81,4.32):0
 const roll=whirl?ramp(t,2.89,4.27):0
 const turn=whirl?pulse(t,2.62,3.03,3.16,3.69):0
 const strike=whirl?pulse(t,3.09,3.55,3.81,4.46):0
 const brake=whirl?pulse(t,3.65,4.09,4.15,4.55):0
 const rush=drive+strike,check=arrest+brake
 const twist=.12*set-.12*lock+.21*show-.38*lean-.55*load+.56*drive-.35*turn+.49*strike-.39*check
 const yaw=.265*Math.tanh(twist/.265)
 const jolt=pulse(q,1.895,1.934,1.95,2.02)*weight
 facing.set(.06*set+.95*drive+1.03*strike-.12*check,
  2*PI*roll-.2*turn+.39*drive+twist-yaw,-.08*set-.19*drive+.25*strike,'YXZ')
 travel.set(-.11*set-.47*drive+.31*load,.13*set+.21*load-.31*drive+.19*strike,.35*set+.71*rush)
 spine.set(.064*gather-.043*set+.105*lock+.035*jolt+.15*rush-.068*check,yaw,-.07*show-.12*drive+.19*turn)
 // Extend the waist socket as the chest travels over the raised faulds.
 rise.set(0,.051*gather+.023*set+.012*lock+.024*lean+.067*rush+.018*check+.023*turn,0)
 if(!r)return
 r.rot('Unit',0,facing.y)
 r.rot('Unit',facing.x,0,facing.z)
 r.n.Unit.position.add(travel)
 r.n.Torso.position.add(rise)
 r.rot('Torso',spine.x,spine.y,spine.z)
 // The telescoping neck clears the raised collar as the eyes lead the cut.
 r.move('Head',0,.052*ramp(q,.56,1.01)*weight+.029*drive+.023*turn,0)
 r.rot('Head',.054*gather-.052*lock-.015*rush+.044*check+.04*lean+.012*drive,
  -.64*yaw+.15*strike,.048*drive-.096*turn)
 for(let i=0;i<2;i++){
  const s=i?'L':'R',sign=i?1:-1
  // Swing each empty carrier around its own bearing before the greave
  // rises. The undrawn left hilt stays on its closed saddle.
  const lift=ramp(q,i?1.205:1.13,i?1.398:1.33)*weight
  if(!i||!single)r.rot('Carrier'+s,0,0,sign*(.177*lift+.224*rush+.20*check))
  r.rot('Hip'+s,i?-.23*gather+.31*set-.24*drive-.14*strike-.18*brake:-.24*gather-.47*set+.09*drive-.08*strike-.18*arrest,
    .08*sign*set,sign*(-.016*gather+.13*set+.15*rush+.12*check))
  r.rot('Knee'+s,(i?.18:.33)*set+.22*gather+.16*rush+.11*check)
  r.rot('Foot'+s,-.09*set+.20*rush-.17*check,0,.04*sign*set)
  r.rot('Shoulder'+s,i?.05*set+.23*lean+.25*rush:-.09*set+.21*lean,0,
   i?.15*gather+.78*set+.04*rush-.15*lean:-.15*gather-.25*set-.13*lean-.25*rush)
 }
 r.rot('ArmL',-.15*set+.31*show+.24*lean+.31*rush,-.04*show,.36*set+.15*lean+.29*rush)
 r.rot('ElbowL',-.23*set-.21*check)
}

const trailing=[new Vector3(),new Vector3()]
const palm=new Vector3(),pin=new Vector3(),direction=new Vector3(),torsoBind=new Vector3()
const basis=new Quaternion(),turn=new Euler()
const staffLength=2.8

// Reconstruct both tip paths over the previous ten frames. This uses the
// identical reach limit and dive as the live rig. Scrubbing has no history.
function wake(r,t,d){
 const intensity=.76*pulse(t,3.06,3.26,3.48,3.85)
 if(intensity<=.001)return
 const {Unit,Torso,ArmR,ElbowR,HandR,GripR}=r.n
 torsoBind.copy(Torso.position).sub(rise)
 const reach=ElbowR.position.length()+HandR.position.length()-.001
 for(let i=0;i<2;i++)r.n[tips[i]].localToWorld(trailing[i].set(0,staffLength,0))
 const parent=Unit.parent.matrixWorld
 for(let frame=1;frame<=10;frame++){
  const sample=t-frame/60,q=Math.min(sample,d-sample)
  body(null,sample,q,true,false,false,1)
  staffPose(q,sample,true,false,false)
  basis.setFromEuler(turn.set(shaft.pitch,shaft.roll,shaft.angle,'ZXY'))
  pin.copy(GripR.position).applyQuaternion(basis)
  palm.set(shaft.x,shaft.y,shaft.z).sub(pin).sub(ArmR.position).clampLength(.01,reach).add(ArmR.position).add(pin)
  direction.set(0,1,0).applyQuaternion(basis)
  basis.setFromEuler(spine)
  palm.applyQuaternion(basis).add(torsoBind).add(rise)
  direction.applyQuaternion(basis)
  basis.setFromEuler(facing)
  palm.applyQuaternion(basis).add(travel)
  direction.applyQuaternion(basis)
  const fade=1-frame/11,power=intensity*fade*(.71+.29*fade)
  for(let i=0;i<2;i++){
   const length=.46+r.n[tips[i]].position.y+staffLength
   end.copy(palm).addScaledVector(direction,i?-length:length).applyMatrix4(parent)
   // The Spectrum pen narrows each pink stroke to a point. Meet a
   // fainter counterstroke on the same chord to keep the wake continuous.
   r.line(trailing[i],end,power,'pink',.021+.017*fade)
   r.line(end,trailing[i],.64*power,'pink',.018+.018*fade)
   trailing[i].copy(end)
  }
 }
}

function thrust(r,t,q,pass,whirl,tools){
 const set=ramp(q,.7,1.64)
 const rise=pulse(q,1.12,1.37,1.41,1.87)
 const burst=pass?pulse(t,2.86,3.11,3.35,3.78):whirl?pulse(t,2.89,3.27,3.49,3.79):0
 const brake=pass?pulse(t,3.54,3.73,3.79,4.23):whirl?pulse(t,3.77,4.06,4.14,4.45):0
 tools.wings(r,ramp(q,.16,.91))
 for(let i=0;i<2;i++){
  const s=i?'L':'R',sign=i?1:-1
  const power=.21*set+.17*rise+(.67+sign*.09)*burst+(.38-sign*.12)*brake
  r.jet('Jet'+s,power,'blue',1.27+power*1.23)
  const kick=(i?.19:.34)*burst+(i?.51:.32)*brake
  for(const sole of r.soles[s])r.jet(sole,kick,'cyan',.57+.64*kick)
 }
 if(pass||whirl)r.sound('jet',pass?2.92:3.04,'Pack')
}

function light(r,t,q,id,join,ex){
 if(id==='joined')return
 const strike=join?2.5:1.77
 for(let i=0;i<(id==='single'?1:2);i++){
  const at=strike+(!join&&i?.1:0)
  const f=(q-at)*60
  // A single hot end leads, then both opposed blades flare together.
  const spark=pulse(f,i?-6:-3,i?-3:-1,1,8)
  const extend=ramp(f,-1,2),surge=pulse(f,-1,1,3,8)
  if(spark+extend<.001)continue
  const tip=r.n[tips[i]]
  tip.getWorldPosition(base)
  if(extend>.001){
   const length=(join?staffLength:3.06)*extend
   tip.localToWorld(end.set(0,length,0))
   r.line(base,end,extend,'pink',.108+.047*surge+.004*sin(41*t))
  }
  r.glow(base,.57*extend+.43*spark,'pink',.42+.52*spark)
  if(spark>.001)r.glow(base,.86*spark,'white',.29)
 }
 r.sound('slash',strike,'SaberTipR')
 if(id==='lacerta')r.sound('slash',3.21,'SaberR')
 if(id==='staff')r.sound('slash',ex?5.68:3.36,'SaberR')
}

export function blades(r,id,t,d,hold,tools,options){
 const ex=!!options?.ex
 const q=hold?t:Math.min(t,d-t)
 const single=id==='single',join=!single&&id!=='dual'
 const pass=id==='lacerta',whirl=id==='staff'&&!ex
 const weight=ex?1-pulse(t,2.75,3.15,11.80,12.2):1
 if(!ex){
  thrust(r,t,q,pass,whirl,tools)
  r.sound('thrust',.76,'Pack','cruise',d-(hold?.76:1.52))
 }
 body(r,t,q,pass,whirl,single,ex?1-pulse(t,2.75,3.15,12.32,12.72):1)
 tools.store(r,q)
 if(join)staffPose(q,t,pass,whirl,ex)
 else set(-1.20,.28,1.19,1.93,.34,-.10)
 draw(r,'R',q,join,shaft,tools,1)
 if(!single){
  if(!join)set(1.10,.46,1.38,-.173,-.038)
  draw(r,'L',q,join,shaft,tools,weight)
 }
 light(r,t,q,id,join,ex)
 if(pass)wake(r,t,d)
 if(whirl){
  const cross=pulse(t,3.22,3.61,3.73,4.04)
  shin(r,'R',pulse(t,2.70,2.87,4.18,4.43),cross)
  shin(r,'L',pulse(t,2.76,2.94,4.22,4.45),.68*cross)
  r.sound('field',2.70,'ShinR','blade',1.75)
 }
 if(id!=='joined'){
  const at=join?2.5:1.77
  r.sound('field',at,'SaberTipR','blade',d-(hold?at:2*at))
 }
 r.sound('servo',.80,'CarrierR','hinge',.33)
 r.sound('deploy',1.12,'SaberR')
 if(join)r.sound('deploy',1.9,'SaberBandR')
 if(!hold)r.sound('deploy',d-1.13,'CarrierR')
}

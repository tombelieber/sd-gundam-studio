import {Quaternion} from 'three'
import {shieldAction,stowRifle} from './actions-destiny-shield.js'
import {swordAction} from './actions-destiny-sword.js'
import {firePalma} from './fire-destiny-palma.js'
import {cannon} from './fire-destiny-cannon.js'
import {init,fan,flashEdge} from './actions-destiny-wings.js'
import {ramp,pulse} from '../wing/score.js'

export {init}

const {sin,cos}=Math
const identity=new Quaternion()
const sides=['L','R']
const splay=[.16,.045,-.08,-.25]
export const actions=[
 {id:'blast',en:'Extreme Blast Mode',zh:'極致爆發模式',duration:7.8,hero:3.97,plate:'O',type:'attack'},
 {id:'arondight',en:'Arondight · sweep',zh:'斬艦刀・橫斬',duration:7.8,hero:3.45,plate:'M',type:'attack'},
 {id:'arondightEX',en:'Arondight EX',zh:'斬艦刀 EX',duration:12,hero:5.6,plate:'M',type:'attack'},
 {id:'cannon',en:'M2000GX · high energy',zh:'長射程光束砲',duration:6.1,hero:3.167,plate:'L',type:'attack'},
 {id:'palma',en:'Palma Fiocina',zh:'掌中光束砲',duration:4.5,hero:1.7,plate:'F',type:'attack'},
 {id:'flash',en:'Flash Edge 2 · return',zh:'閃光刃二式・迴旋',duration:6.4,hero:2.68,plate:'J',type:'attack'},
 {id:'flashSaber',en:'Flash Edge 2 · sabers',zh:'閃光刃二式・軍刀',duration:6.25,hero:3.08,plate:'J',type:'attack'},
 {id:'palmaSword',en:'Palma + Arondight',zh:'掌中砲與斬艦刀',duration:9.9,hero:4.95,plate:'F',type:'attack'},
 {id:'folded',en:'Fold wings',zh:'收翼',duration:1.5,hero:1.45,plate:'I',type:'state'},
 {id:'spread',en:'Wing spread',zh:'展翼',duration:176/60,hero:161/60,plate:'I',type:'state'},
 {id:'light',en:'Wings of Light',zh:'光之翼',duration:212/60,hero:3,plate:'O',type:'state'},
 {id:'cannonReady',en:'Deploy cannon',zh:'長砲展開',duration:2,hero:1.9,plate:'L',type:'state'},
 {id:'sword',en:'Draw Arondight',zh:'斬艦刀出鞘',duration:3.25,hero:3.08,plate:'M',type:'state'},
 {id:'shieldLong',en:'Extend shield',zh:'實體盾伸展',duration:1.7,hero:1.6,plate:'N',type:'state'},
 {id:'dualSolidus',en:'Paired beam shields',zh:'雙臂光束盾',duration:3.5,hero:3.1,plate:'N',type:'state'},
 {id:'solidus',en:'Solidus Fulgor',zh:'光束盾',duration:2.6,hero:1.9,plate:'N',type:'state'},
 {id:'holster',en:'Stow rifle',zh:'步槍掛腰',duration:1.3,hero:1.3,plate:'L',type:'state'},
]

function release(r,side,k){
 if(k<=0)return
 const palm=r.n['PalmFrame'+side]
 palm.position.multiplyScalar(1-k)
 palm.quaternion.slerp(identity,k)
 for(let i=0;i<4;i++){
  const finger=i+side
  r.rot('Finger'+finger,1.42*k,0,splay[i]*(side==='L'?1:-1)*k)
  r.rot('Knuckle'+finger,1.42*k,0,0)
  r.rot('Tip'+finger,1.25*k,0,0)
 }
 r.rot('Thumb'+side,1.15*k,0,(side==='L'?.8:-.8)*k)
}

function boost(r,side,k,t){
 if(k<=.001)return
 const gain=k*(.92+.08*sin(58*t))
 r.jet('Jet'+side,gain,'cyan',2.66)
 r.rot('CalfHood'+side,.23*k)
 r.rot('CalfPivot'+side,-.1*k)
 r.jet('Calf'+side,gain*.65,'blue',.93)
 for(let i=0;i<5;i++){
  const port='Sole'+i+side
  const length=.49+.12*cos(t*50+i*2)+.04*i
  r.jet(port,.71*gain,'cyan',length)
 }
}

// Hoods lift before the calf chambers rotate, and close only after the
// trailing burn dies. Differential pulses trim the bank and arrest the roll.
function calf(r,side,id,t){
 const left=side==='L',u=t-(left?0:.017)
 let open=0,burn=0
 if(id==='flight'){
  open=ramp(u,.24,.58)
  burn=.71*pulse(u,.62,.79,.86,1.13)+.26*ramp(u,.98,1.49)
 }else if(id==='dash'){
  open=pulse(u,.24,.58,2.62,3.12)
  burn=.31*pulse(u,.64,.87,1.12,1.38)+.83*pulse(u,1.11,1.33,1.64,1.96)
   +.35*pulse(u,2.17,2.31,2.4,2.57)
 }else if(id==='arrival'){
  open=pulse(u,.26,.61,3.23,3.69)
  burn=(left?.48:.69)*pulse(u,.68,.86,2.06,2.48)
   +(left?.62:.34)*pulse(u,2.49,2.64,2.75,3.11)
 }else if(id==='flip'){
  open=pulse(u,.15,.46,3.08,3.62)
  burn=(left?.72:.29)*pulse(u,.54,.73,1.04,1.41)
   +(left?.31:.66)*pulse(u,2.31,2.59,2.71,3.02)
 }else return
 r.rot('CalfHood'+side,.23*open)
 r.rot('CalfPivot'+side,-.1*ramp(open,.34,1))
 if(burn)r.jet('Calf'+side,burn,'blue',.44+.85*burn,id==='dash'?2:1)
}

const helpers={boost,release}
export function animate(r,id,t,duration){
 if(id==='sword'||id==='arondight'||id==='arondightEX'||id==='palmaSword'||id==='blast')swordAction(r,id,t,duration,helpers)
 if(id==='cannon'||id==='cannonReady')cannon(r,t,duration,id==='cannonReady')
 if(id==='cannonReady'){
  // The blue tail is already visible as the bore drops past the face.
  const hinge=pulse(t,1.132,1.1667,1.2,1.283)
  if(hinge)r.glow(r.world('CannonFold'),.79*hinge,'gold',.64)
  r.jet('JetL',.69*ramp(t,.93,1.58)*(1+.033*sin(42*t)),'cyan',3.26)
  r.jet('JetR',.61*ramp(t,1,1.63),'blue',3.04)
  r.sound('servo',.08,'Cannon','hinge',.48)
  r.sound('servo',.85,'CannonFold','hinge',.325)
  r.sound('jet',1.12,'JetL')
 }
 if(id==='flash'||id==='flashSaber')flashEdge(r,id,t,duration,helpers)
 if(id==='palma')firePalma(r,t,duration,false,release)
 if(id==='holster')stowRifle(r,t,true)
 if(id==='guard'||id==='solidus'||id==='shieldLong'||id==='dualSolidus')shieldAction(r,id,t,duration)
 // The two wing displays include the rifle transfer and leg preparation.
 const wingStance=id==='spread'||id==='light'
 if(wingStance)fan(r,id,t,duration)
 for(const side of sides){
  calf(r,side,id,t)
  r.rot('Cuff'+side,.5*r.n['Foot'+side].rotation.x)
  const pitch=r.n['Hip'+side].rotation.x
  r.rot('SkirtFront'+side,Math.min(0,pitch)*.88,0,0)
  r.rot('SkirtRear'+side,Math.max(0,pitch)*.74,0,0)
 }
 if(!wingStance)fan(r,id,t,duration)
}

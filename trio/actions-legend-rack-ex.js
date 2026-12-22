import {Euler,Matrix4,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {mountedFire,remoteFire} from './fire-legend.js'
import {rifle,trim,swing,launchJet,throat} from './actions-legend-rack.js'

// Preserve observed intervals within each take. The rack folding out of the
// dive and the two returns are staged bridges between separate camera cuts.
const frame=1/60,launch=4.2,largeDock=6.05,last=7.5
const sides=['L','R']
const opening=[15,9,6,0,13]
const pods=Array.from({length:10},(_,i)=>({
 i,body:'Pod'+i,tail:'Tail'+i,at:.35+frame*opening[i>>1],
 mouths:i<2?['Tip'+i,...Array.from('ABCD',a=>'Spike'+i+a)]:['Vent'+i+'L','Vent'+i+'R']
}))
const stations=new WeakMap(),ports=new WeakMap()
const point=new Vector3(),axis=new Vector3(),edge=new Vector3(),stroke=new Vector3()
const empty=()=>{}

// Hold the six seated and eight flying side beams to the bore until
// they clear the forward casing. This optical mode belongs to EX only.
function outlets(r){
 let fx=ports.get(r)
 if(!fx){
  fx=Object.create(r)
  fx.beam=(key,k,color,width,length,flash,axis)=>{
   if(key.startsWith('Vent'))r.beam(key,k,color,width,length,flash,axis,true)
   else r.beam(key,k,color,width,length,flash,axis)
  }
  ports.set(r,fx)
 }
 return fx
}

// The first pink pass is the observed one. During the later pass the
// upper pair brakes toward its cups instead. Translate local audio times
// to the absolute scroll clock and let the X5 score keep its own stagger.
function wave(r,t){
 let a=stations.get(r)
 if(!a){
  a=Object.create(r)
  a.seats=pods.map(()=>({p:new Vector3(),q:new Quaternion()}))
  a.sound=(kind,at,marker)=>{
   if((kind==='slash'&&at>4)||marker==='Tail0')return
   r.sound(kind,launch+at,marker)
  }
  a.jet=(key,k,color,length)=>{
   if(key==='Tail0'||key==='Tail1'){
    const remaining=largeDock-a.local
    k*=ramp(remaining,.29,.48)
    length=Math.min(length,.79+1.19*ramp(remaining,.42,.97))
   }
   const i=Number(key.slice(4)),spread=departure(a.local-pods[i].at)
   launchJet(r,key,k,color,length+(i<2?.74:2.37)*spread,a.local-pods[i].at)
  }
  a.line=(from,to,k,color,width)=>{
   if(a.local<4)r.line(from,to,k,color,width)
  }
  stations.set(r,a)
 }
 a.local=t
 for(let i=0;i<10;i++){
  const n=r.n[pods[i].body],seat=a.seats[i]
  seat.p.copy(n.position)
  seat.q.copy(n.quaternion)
 }
 return a
}

const fore=new Vector3(0,0,1)
function departure(age){
 return pulse(age,.06,.53,.59,1.09)
}

// The short units run radially before they turn to face downrange.
// The heavier pair rolls clear of the crown into an opposing bank.
function expand(r,a,t){
 if(t>1.7)return
 for(const p of pods){
  const age=t-p.at,spread=departure(age)
  if(!spread)continue
  const pod=r.n[p.body],seat=a.seats[p.i]
  axis.set(0,0,1).applyQuaternion(seat.q)
  pod.position.addScaledVector(axis,spread*(p.i<2?1.56:3.25))
  if(p.i<2){
   const s=p.i?-1:1
   pod.position.x+=s*2.39*spread
   pod.quaternion.premultiply(turn.setFromAxisAngle(fore,-s*.75*spread))
  }
  throat(r,p.tail,age)
 }
}

function latch(r,p,age){
 if(age<0||age>=10*frame)return
 const f=age/frame,light=pulse(f,0,1,2,10)
 const seat=r.n[p.tail]
 seat.getWorldPosition(point)
 r.glow(point,1.28*light,'gold',.71)
 for(let j=0;j<5;j++){
  const a=1.71*j+.57*p.i,d=.09+.04*f
  edge.set(d*Math.cos(a),d*Math.sin(a),.12-.009*f)
  seat.localToWorld(edge)
  stroke.copy(edge).lerp(point,.48-.026*f)
  r.line(stroke,edge,light,'gold',.017)
 }
}

function recover(r,a,t,duration){
 const left=largeDock-t
 for(let i=0;i<2;i++){
  const p=pods[i],n=r.n[p.body],seat=a.seats[i]
  const park=1-ramp(left,.32,1.19)
  axis.set(0,0,1).applyQuaternion(seat.q)
  point.copy(seat.p).addScaledVector(axis,.96*ramp(left,0,.32))
  n.quaternion.slerp(seat.q,1-ramp(left,.44,1.13))
  n.position.lerp(point,park)
 }
 // Match the two docking offsets of each X5 bank in the flight score.
 for(let i=2;i<10;i++){
  const at=duration-(i<4?1.28:i<6?1.16:i<8?1.13:.57)-(i%2?0:.038)
  latch(r,pods[i],t-at)
 }
 r.sound('deploy',launch+largeDock,'Tail0')
 r.sound('deploy',launch+duration-.608,'Tail8')
}

// f5828, f5831, f5835. On the raised X7, the four rim flares track
// the centre bore. The card gives the grouping, not a count from film.
function finale(r,t){
 const f=(t-last)*60
 // At f5813 the centre rifle is already glowing beside the X5 glints.
 // Hand off to the normal barrel flare as its seven-frame charge starts.
 const seed=pulse(f,-22,-15,-6,-3)
 if(seed>.001){
  r.spark?.('RifleTip',.75*seed,'jade',.37)
  r.glow(r.n.RifleTip.getWorldPosition(point),1.41*seed,'jade',1.04)
 }
 for(const p of pods){
  const large=p.i<2,b=f-(large?7:0),front=p.mouths[0]
  const glint=large?pulse(b,-7,-3,0,4):pulse(b,-18,-12,0,4)
  const flash=pulse(b,-1,0,2,7)
  const k=pulse(b,-1,0,13,29)
  r.sound('burst',launch+last+(large?7*frame:0),front)
  if(!large&&b>0&&b<18){
   const recoil=pulse(b,0,3,4,12)-.14*pulse(b,9,13,14,18)
   r.n[p.body].translateZ(-.055*recoil)
  }
  if(glint<=.001&&k<=.001)continue
  for(const key of p.mouths){
   if(glint>.001){
    r.n[key].getWorldPosition(point)
    r.glow(point,1.46*glint,'jade',large?.46:.85)
   }
   if(k>.001){
    const width=large&&key===front?.078:.051
    r.beam(key,k,'mint',width+.008*flash,18*ramp(b,-1,2),flash,large?front:key)
   }
  }
 }
}

// Main engines sustain the climb. The red soles turn out before the
// braking wash collapses. The last bank is a shorter counter-thrust.
function engines(r,t,rush,brake,final){
 const climb=pulse(t,.92,1.31,1.43,1.87)
 const drive=.64*pulse(t,.05,.37,.86,1.28)+.89*pulse(t,1.03,1.37,1.8,2.19)
   +.35*pulse(t,2.49,2.73,3.98,4.95)+.61*final+.33*pulse(t,8.59,9.1,9.78,10.44)
 const start=pulse(t,.07,.31,.76,1.21)
 const soles=.79*start+.93*climb+.29*rush+.54*final
 const mode=t<2.3?1:0
 for(const side of sides){
  for(const key of r.drives[side])r.jet(key,drive,'blue',1.04+3.06*drive,mode)
  for(const key of r.soles[side])r.jet(key,soles,'cyan',.44+1.94*start+3.36*climb+1.38*final,mode)
  if(brake)r.jet('MantleOutlet'+side,.34*brake,'cyan',.64)
  if(climb)r.jet('CalfAft'+side,.49*climb,'blue',1.27)
 }
 r.sound('jet',launch+1.04,'JetUpperL')
 r.sound('jet',launch+6.69,'JetLowerR')
}

function pilot(r,t,duration,carriage){
 const ready=ramp(t,0,.53)*ramp(duration-t,0,.52)
 const rise=pulse(t,.76,1.24,1.38,1.82)
 const brake=pulse(t,1.31,1.68,1.76,2.08)
 const level=pulse(t,2.01,2.43,2.94,3.67)
 const rush=pulse(t,2.68,3.15,3.25,3.86)
 const bank=pulse(t,3.32,3.91,4.85,5.86)
 const final=pulse(t,6.53,7.14,7.98,8.66)
 const aim=level+final,release=ready-aim
 const kick=pulse(t,last+7*frame,last+.18,last+.20,last+.41)
 carriage(r,ready,0)
 const sight=.17*aim-.16*bank
 r.move('Unit',-.34*rise+.29*brake-.18*final,.17*ready+.34*rise-.14*brake,.33*ready+.67*rise+.44*final-.07*kick)
 r.rot('Unit',.32*rise-.27*brake+.16*rush-.053*aim+.20*final,-.23*rise+.22*brake-.15*bank,.19*ready-.13*rise-.26*bank-.33*aim)
 r.rot('Torso',.036*release-.031*kick,sight)
 r.rot('Head',-.12*rise+.12*brake-.054*release,-sight*.77,.055*bank)
 swing(r,'R',-.23*release+.35*rise-.20*final,.18*release)
 r.rot('ElbowR',-.24*release)
 swing(r,'L',-.21*release+.32*rise+.27*aim,.28*ready)
 r.rot('ElbowL',-.42*release-.17*aim)
 r.rot('HipR',.19*release+.026*rise-.87*brake-.64*aim,0,-.13*ready)
 r.rot('HipL',-.17*release+.48*rise-.45*brake+.51*aim,0,.085*ready)
 r.rot('KneeR',.14*ready+.12*rise-.13*brake)
 r.rot('KneeL',.19*ready+.12*rise-.18*brake)
 r.rot('FootR',.065*ready+.10*rise-.19*brake)
 r.rot('FootL',-.062*ready+.21*rise-.11*brake)
 r.rot('SkirtR',-.33*aim-.39*brake)
 r.rot('SkirtL',-.15*release-.28*brake)
 rifle(r,t+launch,launch+(t<4.5?2.73:last+.05),aim)
 engines(r,t,rush,brake,final)
 return rush
}

const initial=[new Matrix4(),new Matrix4()]
const delta=new Matrix4(),turn=new Quaternion(),angles=new Euler()

// The six detached bodies are still authored children of the split plates.
// Cancel only the frame change of the plate under each free body so the
// loaded X7 pair can tilt forward without rolling the six X5 around it.
function forward(r,t){
 const rail=pulse(t,6.08,6.58,8.26,8.69)
 if(!rail)return
 const tilt=pulse(t,6.29,7.01,8.02,8.46)
 const n=r.n
 n.DiscL.updateWorldMatrix(true,false)
 n.DiscR.updateWorldMatrix(true,false)
 initial[0].copy(n.DiscL.matrixWorld)
 initial[1].copy(n.DiscR.matrixWorld)
 r.move('Pack',0,.60*rail,-.48*rail)
 for(let i=0;i<2;i++){
  const s=i?-1:1
  const disc=n['Disc'+sides[i]]
  disc.quaternion.slerp(turn.setFromEuler(angles.set(1.245,s*.13,-s*.23)),tilt)
  disc.updateWorldMatrix(true,false)
  delta.copy(disc.matrixWorld).invert().multiply(initial[i])
  turn.setFromRotationMatrix(delta)
  for(let j=2+i;j<8;j+=2){
   const node=n[pods[j].body]
   node.position.applyMatrix4(delta)
   node.quaternion.premultiply(turn)
  }
 }
}

function mechanisms(r){
 r.sound('servo',.05,'Pack','hinge',.79)
 r.sound('thrust',.32,'JetUpperL','cruise',3.74)
 r.sound('servo',3.54,'Pack','settle',.84)
 r.sound('thrust',launch+.06,'JetUpperR','burn',2.13)
 r.sound('servo',launch+2.01,'RifleSlide','raise',.42)
 r.sound('thrust',launch+2.49,'JetLowerL','cruise',2.46)
 r.sound('servo',launch+6.08,'Pack','hinge',.93)
 r.sound('servo',launch+8.02,'Pack','settle',.67)
 r.sound('thrust',launch+8.59,'JetLowerR','brake',1.85)
}

export function sequence(r,t,duration,carriage){
 mechanisms(r)
 const fx=outlets(r)
 if(t<4.4){
  mountedFire(fx,t,1.5)
  const hinge=-.39*pulse(t,.01,.82,3.55,4.39)
  for(const side of sides)r.rot('Shoulder'+side,hinge)
 }
 if(t<launch)return
 const local=t-launch,span=duration-launch
 const rush=pilot(r,local,span,carriage)
 const a=wave(fx,local)
 const net=pulse(local,3.53,4,5.18,5.73)
 remoteFire(a,'legendEx',local,span,rush,net,empty)
 expand(r,a,local)
 trim(r,local,rush,largeDock-local)
 recover(r,a,local,span)
 forward(r,local)
 for(let i=0;i<2;i++)latch(r,pods[i],local-largeDock)
 finale(fx,local)
}

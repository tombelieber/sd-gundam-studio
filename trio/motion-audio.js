// The listener is coupled to the suit. Pressure in the feed, electrical
// harmonics and vibration of the carriage travel through its frame. There
// is no ambient wind or distant acoustic reflection in these Studio takes.
import {sampleRate} from '../arena/audio-patches.mjs'

const {sin,PI}=Math
const tau=2*PI

// One second of periodic motor vibration. All carriers, sidebands and
// modulators complete integer cycles. Prime the filters from the same noise
// sequence at the end of the ring so there is no edge at a loop boundary.
function render(kind){
 const pcm=new Float32Array(sampleRate)
 let state=43701011,low=0,mid=0,high=0,energy=0
 for(let i=0;i<pcm.length;i++){
  state=Math.imul(1664525,state)+1013904223|0
  pcm[i]=state/2147483648
 }
 for(let i=-1024;i<pcm.length;i++){
  const white=pcm[i<0?pcm.length+i:i]
  low+=.047*(white-low)
  mid+=.26*(white-mid)
  high+=.74*(white-high)
  if(i<0)continue
  const p=tau*i/sampleRate
  const grain=high-mid,pressure=mid-low
  let x
  switch(kind){
   case 'drive':{
    const rotor=92*p+.52*sin(3*p)+.09*sin(17*p)
    const flange=7*rotor+.44*sin(23*p)
    x=(.5+.21*sin(11*p)+.13*sin(5*p))*sin(rotor)
     +.29*sin(2*rotor+.4*sin(flange))+.13*sin(flange)
     +(.31+.12*sin(17*p))*sin(3*rotor+9*low)
     +1.27*low+2.31*pressure+.52*grain
    break
   }
   case 'joint':{
    const spindle=184*p+.3*sin(9*p)+.075*sin(53*p)
    const teeth=.5+.5*sin(37*p+.41*sin(6*p))
    x=.43*sin(spindle)+.22*sin(spindle*4+.72*sin(spindle))
     +teeth*(.24*sin(spindle*7)+.21*sin(spindle*9)+.82*grain)
     +pressure+.25*low
    break
   }
   case 'clamp':
    x=.83*sin(297*p+.13*sin(11*p))+.46*sin(1811*p)+.33*sin(3013*p)+1.46*grain+.85*pressure
    break
   case 'spool':
    x=.37*sin(388*p+.2*sin(23*p))+.22*sin(1544*p)
     +(.79+.47*sin(68*p))*(grain+pressure)+.31*sin(172*p)
    break
   case 'edge':{
    const arc=121*p+.48*sin(4*p)+.28*sin(11*p)
    x=.71*sin(arc+.31*sin(3*arc))+.38*sin(2*arc+.33*sin(5*arc))
     +.22*sin(487*p+.54*sin(19*p))+.09*sin(23*arc+3*grain)
     +(.2+.14*sin(7*p))*grain+.53*pressure
    break
   }
   case 'screen':
    x=.6*sin(87*p+.42*sin(5*p))+.46*sin(175*p+.09*sin(13*p))
     +.22*sin(438*p+.18*sin(29*p))+.13*sin(1320*p+.52*sin(9*p))
     +pressure*.51+grain*.18
    break
   case 'halo':
    x=.55*sin(138*p+.17*sin(11*p))+.36*sin(276*p+.42*sin(5*p))
     +.21*sin(414*p)+.14*sin(1105*p+.19*sin(61*p))+.1*sin(2216*p)+1.19*pressure
    break
   case 'beacon':
    x=.68*sin(435*p+.1*sin(6*p))+.39*sin(651*p)+.22*sin(874*p+.11*sin(3*p))
     +.13*sin(1743*p)+.25*pressure
    break
   default:throw Error('Unknown motion sample '+kind)
  }
  pcm[i]=Math.tanh(.86*x)
  energy+=pcm[i]*pcm[i]
 }
 const gain=.2/Math.sqrt(energy/pcm.length)
 for(let i=0;i<pcm.length;i++)pcm[i]*=gain
 return pcm
}

// Gain and pitch at landmarks (fractions of authored movement duration).
// A travel motor coasts into its catch. A valve opens under back pressure,
// and a shield settles from its strike transient to a much quieter sustain.
const raise=[[0,0,.56],[.11,.66,.84],[.38,1,1],[.74,.76,.91],[.94,.31,.57],[1,0,.47]]
const settle=[[0,0,.89],[.13,.81,1],[.71,.53,.69],[.86,.21,.48],[.93,.64,.61],[1,0,.49]]
const sustain=[[0,0,.91],[.054,1,1.04],[.16,.74,1],[.69,.68,1.01],[.94,.61,.99],[1,0,.84]]
const boost=[[0,0,.57],[.12,.59,.89],[.27,1,1.08],[.56,.86,1],[.81,.71,.93],[1,0,.65]]
const trim=[[0,0,.8],[.16,.81,1],[.49,.76,.91],[1,0,.62]]
const ping=[[0,0,.83],[.035,.85,.98],[.11,1,1],[.42,.47,1],[.48,.7,1.25],[.74,.31,1.25],[1,0,1.25]]
const snap=[[0,0,1.23],[.025,1,1.1],[.095,.38,.92],[.22,.61,1.06],[.38,.21,.89],[1,0,.73]]
const power=[[0,0,.57],[.16,.32,.86],[.36,1,1.18],[.48,.87,1.23],[.79,.43,1.21],[1,0,1]]

function patch(name,gain,rate,shape){return {name,gain,rate,shape}}
const bank={
 servo:{
  raise:patch('joint',.164,1,raise),settle:patch('joint',.14,.89,settle),
  sweep:patch('joint',.159,1.32,raise),snap:patch('clamp',.37,1,snap),
  hinge:patch('joint',.245,.68,raise),cable:patch('spool',.33,1.16,raise)
 },
 thrust:{
  cruise:patch('drive',.4,.99,sustain),burn:patch('drive',.63,1.21,boost),
  brake:patch('drive',.49,.91,trim),trim:patch('drive',.16,1.27,trim)
 },
 field:{
  blade:patch('edge',.25,1,sustain),shield:patch('screen',.29,1,sustain),
  wings:patch('halo',.26,1.13,sustain)
 },
 signal:{
  heal:patch('beacon',.16,1.12,ping),gg:patch('beacon',.165,.84,ping),
  ultimate:patch('halo',.36,1,power)
 }
}

export const motionSamples=new Map(['drive','joint','clamp','spool','edge','screen','halo','beacon'].map(name=>[name,()=>render(name)]))
export function motionPatch(type,mode,duration){
 if(!(duration>0&&Number.isFinite(duration)&&Object.hasOwn(bank,type)))return
 const modes=bank[type]
 if(Object.hasOwn(modes,mode))return modes[mode]
}

// Retiming changes the length of the envelope, not the pitch of the motor.
// Re-anchor both parameters at their analytically interpolated values.
export function scheduleMotion(v,now,speed){
 const {duration,patch,level,source,rate}=v
 const {shape,gain}=patch
 const progress=v.progress+Math.max(0,now-v.start)*v.speed/duration
 if(progress>=1)return
 const volume=level.gain,pitch=source.playbackRate
 const rejoin=!v.armed&&progress>0
 if(v.armed){
  volume.cancelScheduledValues(now)
  pitch.cancelScheduledValues(now)
 }
 v.armed=true;v.start=now;v.speed=speed;v.progress=progress
 let i=1
 while(shape[i][0]<=progress)i++
 const a=shape[i-1],b=shape[i],k=(progress-a[0])/(b[0]-a[0])
 const atGain=gain*(a[1]+(b[1]-a[1])*k)
 if(rejoin){
  const fade=Math.min(.012,(b[0]-progress)*duration/speed)
  volume.setValueAtTime(0,now)
  volume.linearRampToValueAtTime(atGain,now+fade)
 }else volume.setValueAtTime(atGain,now)
 pitch.setValueAtTime(rate*(a[2]+(b[2]-a[2])*k),now)
 for(;i<shape.length;i++){
  const point=shape[i],when=now+(point[0]-progress)*duration/speed
  volume.linearRampToValueAtTime(point[1]*gain,when)
  pitch.linearRampToValueAtTime(point[2]*rate,when)
 }
 source.stop(now+(1-progress)*duration/speed)
}

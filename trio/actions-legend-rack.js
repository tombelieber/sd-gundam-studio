import {Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'
import {riflePulse} from './fire-guns.js'
import {remoteFire} from './fire-legend.js'

const sides=['L','R']
const forks=Array.from({length:8},(_,j)=>'Spike'+(j>>2)+'ABCD'[j%4])
const x=new Vector3(1,0,0),turn=new Quaternion(),point=new Vector3()

export function swing(r,side,pitch,spread){
 turn.setFromAxisAngle(x,pitch)
 r.n['Arm'+side].quaternion.premultiply(turn)
 r.n['Shoulder'+side]?.quaternion.premultiply(turn)
 r.rot('Arm'+side,0,0,(side==='L'?1:-1)*spread)
}

// Keep the stock in the palm. Shoulder and upper arm follow one bearing.
// The first compression and the delayed shoulder reaction have separate clocks.
export function rifle(r,t,at,aim){
 const f=(t-at)*60
 const kick=pulse(f,0,4,5,17),lag=pulse(f,2,8,10,23),spring=pulse(f,12,21,22,31)
 turn.setFromAxisAngle(x,-.80*aim+.045*kick-.012*lag)
 r.n.ArmR.quaternion.premultiply(turn)
 r.n.ShoulderR.quaternion.premultiply(turn)
 r.rot('ElbowR',-.19*aim-.06*kick)
 r.move('RifleSlide',0,0,.33*aim-.073*kick)
 r.move('Unit',0,-.025*lag,-.136*kick-.058*lag+.033*spring)
 r.rot('Unit',-.025*lag,0,-.063*lag+.02*spring)
 r.rot('Torso',-.018*lag+.009*spring)
 r.rot('Head',.021*lag)
 riflePulse(r,'legend',t,at)
}

// Split and raise the loaded rack before tipping the crown seats forward.
// The raised inspection stop matches the firing hardware without its dive.
export function display(r,id,t){
 const raised=id==='raised'
 const split=ramp(t,.09,.72),lift=raised?ramp(t,.12,.77):0
 const aim=raised?ramp(t,.51,1.39):0
 const catchUp=raised?pulse(t,1.23,1.40,1.41,1.50):pulse(t,.61,.74,.76,.94)
 r.move('Pack',0,.60*lift,-.48*lift)
 r.rot('Head',-.12*lift)
 r.rot('Torso',-.035*catchUp)
 for(const side of sides){
  const s=side==='L'?1:-1
  r.move('Disc'+side,s*.48*split,0,0)
  r.rot('Disc'+side,.92*aim,s*(.075*split+.245*aim),-s*(.12*split-.05*aim))
 }
 r.sound('servo',.09,'DiscL','hinge',raised?1.3:.63)
 r.sound('deploy',.09,'DiscL')
 if(raised)r.sound('deploy',.51,'Pack')
}

const release=[15,9,6,0,13]
const guides=Array.from({length:10},(_,i)=>({
 i,tail:'Tail'+i,pod:'Pod'+i,at:.35+release[i>>1]/60,axis:new Vector3()
}))
const surges=new WeakMap()
const gap=age=>.97*pulse(age,.07,.46,.52,1.03)

// The white centre develops only after the tail clears its cup. Keep the
// expanded mode continuous, allowing for its extra reach at full pressure.
export function launchJet(r,key,k,color,length,age){
 if(k<=.001)return
 const hot=pulse(age,.15,.23,.58,.93)
 const heat=Math.min(1,k+.19*hot)
 const reach=length*(1+.043*hot)/(1+.18*heat)
 r.jet(key,heat,color,reach,2)
}

export function throat(r,key,age){
 const light=pulse(age,.15,.236,.47,.81)
 if(light<=.001)return
 r.n[key].getWorldPosition(point)
 r.glow(point,1.13*light,'cyan',1.21)
 r.glow(point,1.02*light,'white',.68)
}

function inspectLaunch(r,id,t,duration,spark){
 let fx=surges.get(r)
 if(!fx){
  fx=Object.create(r)
  fx.jet=(key,k,color,length)=>{
   const age=fx.time-guides[Number(key.slice(4))].at
   launchJet(r,key,k,color,length+.81*gap(age),age)
  }
  surges.set(r,fx)
 }
 fx.time=t
 const first=id==='waist'?8:0
 for(let i=first;i<10;i++){
  const g=guides[i]
  g.axis.set(0,0,1).applyQuaternion(r.n[g.pod].quaternion)
 }
 remoteFire(fx,id,t,duration,0,0,spark)
 for(let i=first;i<10;i++){
  const g=guides[i],age=t-g.at
  r.n[g.pod].position.addScaledVector(g.axis,gap(age))
  throat(r,g.tail,age)
 }
}

export function survey(r,id,t,duration,carriage,spark){
 const waist=id==='waist',spikes=id==='spikes'
 const ready=ramp(t,.02,.6)*(spikes?ramp(duration-t,0,.58):1)
 const above=spikes?pulse(t,1.81,2.37,2.53,2.99):0
 const kick=waist?pulse(t,.53,.63,.66,.84):pulse(t,.31,.53,.60,.92)
 const follow=waist?pulse(t,.61,.88,1.01,1.46):pulse(t,.55,.96,1.38,1.85)
 const yaw=.16*follow-.13*above,roll=.12*ready-.08*follow-.17*above
 // The hip inspection leaves the loaded disc parked. X7 alone uses the
 // upper seats. Neither pose turns the dormant launchers into extra guns.
 carriage(r,waist?0:ready,0)
 if(waist)for(const side of sides)r.rot('Socket'+side,0,0,(side==='L'?1:-1)*.18*ready)
 r.move('Unit',.11*follow,.13*ready-.067*kick,.16*ready+.24*above)
 r.rot('Unit',.12*follow-.06*kick+.09*above,-.056*ready,roll)
 r.rot('Torso',.068*ready-.045*kick,yaw)
 r.rot('Head',-.087*ready-.06*above,-yaw-.082*follow,-.043*roll)
 swing(r,'L',-.32*ready,.29*ready+.05*follow)
 r.rot('ElbowL',-.37*ready)
 swing(r,'R',spikes?.65*ready+.04*above:-.32*ready,.29*ready+.045*follow)
 r.rot('ElbowR',(spikes?.21:-.28)*ready)
 r.rot('HipL',-.20*ready,0,.095*ready)
 r.rot('HipR',.21*ready,0,-.084*ready)
 r.rot('KneeL',.12*ready)
 r.rot('KneeR',.14*ready)
 r.rot('SkirtL',-.17*ready)
 const drive=.29*ready+.42*kick+.31*above
 for(const side of sides){
  for(const key of r.drives[side])r.jet(key,drive,'blue',.74+1.52*drive,spikes?0:1)
  for(const key of r.soles[side])r.jet(key,.12*ready+.27*kick,'cyan',.53+.38*kick,spikes?0:1)
 }
 const run=spikes?pulse(t,.94,1.66,2.06,3.18):0
 if(spikes)remoteFire(r,id,t,duration,run+.53*above,0,spark)
 else inspectLaunch(r,id,t,duration,spark)
 const pre=spikes?pulse(t,1.485,1.52,1.57,1.65):0
 if(pre)for(const key of forks)r.glow(r.n[key].getWorldPosition(point),.52*pre,'pink',.36)
 if(spikes)r.sound('field',1.57,'Spike0A','blade',1.22)
 r.sound('thrust',waist?.53:.31,'JetUpperL','cruise',spikes?2.68:1.35)
 if(!waist)trim(r,t,above,spikes?duration-.52-t:Infinity)
}

export function counter(r,t){
 const load=pulse(t,.04,.72,2.72,3.78)
 const push=pulse(t,.49,.88,1.08,1.49)
 const guard=pulse(t,.66,.98,2.49,2.88)
 const aim=pulse(t,.83,1.53,2.11,2.86)
 const lock=pulse(t,.17,.65,2.88,3.6)
 const lead=.18*aim-.295*(load-aim)
 r.move('Unit',-.094*load,-.083*load,.28*push+.15*aim)
 r.rot('Unit',.065*push,0,.11*load-.24*aim)
 r.rot('Torso',-.026*push,lead)
 r.rot('Head',-.043*load,-lead*.72)
 r.rot('HipL',-.24*load+.41*aim,0,.061*load)
 r.rot('HipR',.14*load-.52*aim,0,-.093*load)
 r.rot('KneeL',.19*load)
 r.rot('KneeR',.22*load)
 r.rot('FootL',-.08*load)
 r.rot('FootR',.11*load)
 r.rot('SkirtR',-.25*aim)
 rifle(r,t,1.68,aim)
 // Twist on the seated wrist pin, keeping the dorsal crystal normal on
 // the incoming line. The field comes up once the bearing has settled.
 const n=r.n
 swing(r,'L',(-1.368+.036*aim)*lock,.014*lock)
 r.rot('ElbowL',-.70*lock)
 r.rot('HandL',0,0,(-1.63-.53*aim)*lock)
 const seed=pulse(t,.58,.72,.8,1.12)
 if(seed)r.glow(n.Guard.getWorldPosition(point),.68*seed,'cyan',.64)
 r.shield('Guard',guard)
 r.sound('guard',.67,'Guard')
 r.sound('field',.66,'Guard','shield',2.22)
 for(const side of sides){
  for(const key of r.drives[side])r.jet(key,.47*push,'blue',1.86)
  for(const key of r.soles[side])r.jet(key,.27*push,'cyan',.82)
 }
 r.sound('jet',.5,'JetUpperL')
}

// Secondary corrections only. The shared flight score owns all four main
// outlets and the two five-port boot clusters.
export function steering(r,id,t){
 const brake=id==='arrival'?pulse(t,2.28,2.46,2.57,2.78):id==='dash'?pulse(t,2.08,2.22,2.31,2.53):0
 const roll=id==='flip'?pulse(t,.62,.78,.88,1.09)-pulse(t,2.38,2.59,2.72,3.06):0
 const flare=id==='flight'?pulse(t,.57,.67,.8,1.06):id==='dash'?pulse(t,1.2,1.32,1.46,1.84):0
 for(const side of sides){
  const s=side==='L'?1:-1
  const pulseSide=Math.max(0,s*roll)
  if(flare)r.jet('CalfAft'+side,.47*flare,'blue',.48+1.09*flare)
  if(pulseSide)r.jet('CalfSide'+side,.37*pulseSide,'cyan',.36+.49*pulseSide)
  if(brake||pulseSide)r.jet('MantleOutlet'+side,.37*brake+.32*pulseSide,'cyan',.59+.19*brake)
 }
}

// Aft thrust accelerates the cones. Short, opposed radial impulses tip
// the long pair into the run and straighten them ahead of the upper cups.
export function trim(r,t,rush,remaining){
 const bank=pulse(t,1.01,1.19,1.31,1.52)+.72*pulse(remaining,.47,.63,.73,.97)
 if(!bank&&!rush)return
 for(let i=0;i<2;i++){
  const inner='Vernier'+i+(i?'D':'B'),outer='Vernier'+i+(i?'B':'D')
  r.jet(inner,.61*bank,'blue',.33)
  r.jet(outer,.54*rush,'blue',.37)
  r.jet('Vernier'+i+'A',.52*bank,'blue',.37)
  r.jet('Vernier'+i+'C',.63*rush,'blue',.33)
 }
}

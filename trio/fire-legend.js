import {Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'

const frame=1/60
const stations=[[2.64,3.98,1.12],[3.37,2.03,1.05],[4.07,.47,1.73],[3.83,-1.12,1.43],[2.83,-2.64,1.05]]
const recall=[.52,.93,.86,.78,.69],exRecall=[1.01,1.28,1.16,1.13,.57]
// Distinct takes. EX clears the silhouette lower, middle, upper, hips,
// then X7 (f3986/3992/3995/3999/4001). Normal only resolves a radial
// fan by f2205 followed by the top pair f2221. Latch times are inferred.
const exLaunch=[15,9,6,0,13],normalLaunch=[16,0,0,0,0]
// f4963, 4969, 4973, 4977. Rank order is inferred. The reverse shot
// and the cut to the completed lattice are independent observations.
const stagger=[0,0,6,10,14]
const pods=Array.from({length:10},(_,i)=>({
 i,s:i%2?-1:1,rank:i>>1,body:'Pod'+i,tail:'Tail'+i,
 outlets:i<2?['Tip'+i,...Array.from('ABCD',a=>'Spike'+i+a)]:['Vent'+i+'L','Vent'+i+'R']
}))

const fwd=new Vector3(0,0,1)
const offset=new Vector3(),heading=new Vector3(),point=new Vector3()
const turn=new Quaternion(),inverse=new Quaternion(),steering=new Quaternion()
const sides=['L','R']

// EX opening, relative to f3642. The whole rack takes the impulse. All
// ten bodies keep their bind transforms relative to their actual seats.
export function mountedFire(r,t,at){
 const b=t-at,f=b/frame
 const brace=pulse(b,-1.49,-.68,2.05,2.89)
 const split=pulse(b,-1.45,-.89,2.28,2.88)
 const aim=pulse(b,-1.4,-.64,2.04,2.81)
 const kick=pulse(b,0,.055,.067,.24)-.14*pulse(b,.16,.25,.28,.40)
 const thrust=pulse(b,-1.18,-.71,1.96,2.56)
 // Bank into the dive as the two trays lift. Stay clear of the
 // crown before folding the heavy upper pair forward over it.
 r.move('Unit',0,.16*brace+.068*kick,.26*brace-.095*kick)
 r.rot('Unit',1.482*brace,.378*brace,-.269*brace)
 r.rot('Unit',-.017*kick)
 r.rot('Head',-.12*brace,0,-.044*brace)
 r.move('Pack',0,.60*split,-.48*split)
 r.rot('HipL',-.23*brace,0,.17*brace)
 r.rot('HipR',.26*brace,0,-.09*brace)
 r.rot('KneeL',.21*brace)
 r.rot('KneeR',.14*brace)
 r.rot('SkirtL',-.28*brace)
 for(const side of sides){
  const s=side==='L'?1:-1
  r.move('Disc'+side,s*.48*split,0,0)
  r.rot('Disc'+side,.92*aim,s*.32*aim,-s*.07*aim)
  r.rot('Arm'+side,-.39*brace,0,s*.34*brace)
  r.rot('Elbow'+side,-.32*brace,0,0)
  for(const key of r.drives[side])r.jet(key,thrust*(.78+.19*kick),'blue',2.65)
  for(const key of r.soles[side])r.jet(key,thrust*.53,'cyan',1.29)
 }
 r.sound('deploy',at-1.32)
 r.sound('jet',at-1.18)
 r.sound('deploy',at+2.13)

 // Six spots f3604–3641. The L lips face out on the folded trays.
 // Individual holes are unresolved. Use the two real vents per station
 // for the sustained fan, still visible f3763 before the wash at f3764.
 const charge=pulse(f,-39,-33,1,11)
 const power=ramp(f,-1,0)*(1-.59*ramp(f,10,98))*(1-ramp(f,98,122))
 const flash=pulse(f,-1,0,2,10)
 const reach=24*ramp(f,-1,1)
 for(let i=2;i<=7;i++){
  const outlets=pods[i].outlets,front=outlets[0]
  r.sound('charge',at-38*frame,front,'rack')
  r.sound('burst',at,front,'rack')
  if(charge>.001){
   r.spark?.(front,.78*charge,'jade',.81)
   const point=r.n[front].localToWorld(start.set(0,0,0))
   r.glow(point,2.36*charge,'jade',3.48)
   r.glow(point,1.63*charge,'white',1.36)
  }
  if(power>.001)for(const key of outlets)r.beam(key,power,'mint',.098+.028*flash,reach,flash,key)
 }
}

// Sample the actual dock frame on every seek. Translate along its guide
// before banking, and preserve the authored roll by swinging +Z only.
function flight(r,p,t,elapsed,remaining,ex,charge,lattice){
 const {body,tail,s,i,rank}=p
 const slide=ramp(elapsed,0,.32)*ramp(remaining,0,.30)
 if(!slide)return
 const drift=ramp(elapsed,.25,1.12)*ramp(remaining,.29,1.07)
 const steer=ramp(elapsed,.32,1.17)*ramp(remaining,.39,1.14)
 const node=r.n[body],parent=node.parent,unit=r.n.Unit
 offset.copy(fwd).applyQuaternion(node.quaternion)
 node.position.addScaledVector(offset,slide*(rank===0?.96:.75))
 const [x,y,z]=stations[rank]
 const wave=1.8*t+i*.82
 const arc=4*drift*(1-drift)
 const rush=rank===0?charge:0
 const spread=ex?Math.sin(t*2.4+rank)*.26:0
 point.set(s*(x+.075*Math.sin(wave)+spread+arc*.77-rush*.32),
  y+.14*Math.cos(wave)+arc*(rank<2?.58:-.48)-rush*2,
  z+.13*Math.sin(wave*.64)+arc*.41+rush*3.12)
 // During crossfire the two banks hold opposing diagonals. Both outlets
 // share the same heading, including while the formation gently drifts.
 heading.set(-point.x*.13,-point.y*.119,1)
 heading.x+=lattice*(-s*.61-heading.x)
 heading.y+=lattice*(-.21-heading.y)
 heading.normalize().applyQuaternion(unit.getWorldQuaternion(turn))
 heading.applyQuaternion(parent.getWorldQuaternion(inverse).invert())
 steering.setFromUnitVectors(offset,heading)
 node.quaternion.premultiply(turn.identity().slerp(steering,steer))
 node.position.lerp(parent.worldToLocal(unit.localToWorld(point)),drift)
 // The rear stem is inside a cup or latch until clear. Keep the initial
 // plume shorter than the guide gap. Brake once, then coast to contact.
 const burn=ramp(elapsed,.15,.25)*ramp(remaining,.27,.42)
 const ignition=.14*pulse(elapsed,.15,.24,.35,.58)
 const power=.79+.039*Math.sin(42*t+i)+.10*arc+.12*rush+ignition+.07*pulse(remaining,.33,.46,.52,.68)
 // The X7 braking cone sweeps past the upper X5 on its way home.
 const limit=rank===0?1.29+.69*ramp(remaining,.72,1.09):1.28
 const guide=(rank===0?.80:.63)*slide
 const reach=guide+(limit-guide)*ramp(drift,.12,.75)
 r.jet(tail,burn*power*(1-.86*lattice),'blue',reach)
}

const start=new Vector3(),end=new Vector3()
function prongs(r,p,t,at,until){
 r.sound('slash',at,p.outlets[1])
 const age=t-at
 // f2400 has short peripheral points. The forks extend from f2402.
 const k=pulse(age,-frame,2*frame,until-at,until-at+.19)
 if(k<=.001)return
 const length=(.26+1.15*ramp(age,frame,6*frame))*k
 for(let i=1;i<p.outlets.length;i++){
  const node=r.n[p.outlets[i]]
  node.localToWorld(start.set(0,0,0))
  node.localToWorld(end.set(0,0,length))
  r.line(start,end,k,'pink',.063)
 }
}

function volley(r,p,t,at,kind,lattice=false){
 const cluster=p.rank===0
 if(lattice)r.sound('charge',at-7*frame,p.outlets[0])
 r.sound(kind,at,p.outlets[0])
 const b=t-at
 // Only the lattice has a long visible charging interval (f4956–4962).
 const charge=lattice?pulse(b,-7*frame,-frame,0,frame):0
 const k=lattice?pulse(b,-frame,0,9*frame,55*frame):pulse(b,-frame,0,.14,cluster?.29:.26)
 // Finish the small spring rebound even when the short X5 flash is over.
 if(b>0&&b<.29){
  const kick=pulse(b,0,.048,.058,.19)-.14*pulse(b,.14,.21,.22,.29)
  r.n[p.body].translateZ(-(cluster?.079:.054)*kick)
 }
 if(k<=.001&&charge<=.001)return
 const flash=pulse(b,-frame,frame,2*frame,5*frame)
 const reach=(lattice?16:14)*ramp(b,-frame,cluster?2*frame:frame)
 // f5835 establishes the green group. Centre + four is a card-art
 // interpretation. The separate pink fork never lights the centre tube.
 for(let i=0;i<p.outlets.length;i++){
  const key=p.outlets[i]
  if(charge>.001)r.glow(r.n[key].localToWorld(start.set(0,0,0)),.74*charge,'mint',.38)
  // Green shafts launch straight ahead from the circumferential rims.
  // Their pink field alone takes the authored 42-degree blade directions.
  const axis=cluster&&i>0?p.outlets[0]:key
  if(k>.001)r.beam(key,k,'mint',cluster&&i===0?.072:.045,reach,flash,axis)
 }
}

export function remoteFire(r,id,t,duration,rush,net,spark){
 const ex=id==='legendEx',short=id==='spikes',mesh=id==='crossFire'
 const hold=id==='formation'||id==='waist'
 const release=id==='dragoon'?normalLaunch:exLaunch
 const first=.35+frame*(short?release[0]:id==='waist'?release[4]:0)
 r.sound('deploy',first-.12)
 r.sound('jet',first+.15)
 if(!hold){
  r.sound('jet',duration-(short?.98:ex?1.7:1.35))
  if(!short)r.sound('deploy',duration-(ex?exRecall:recall)[1]-.038,'Tail2')
  if(!mesh)r.sound('deploy',duration-(ex?exRecall:recall)[0]-.038,'Tail0')
 }
 for(const p of pods){
  const {i,rank,s}=p
  if((short&&i>=2)||(mesh&&i<2)||(id==='waist'&&i<8))continue
  const launch=.35+frame*release[rank]
  const dock=hold?Infinity:duration-(ex?exRecall:recall)[rank]-.019*(s+1)
  flight(r,p,t,t-launch,dock-t,ex,rush,net)
  if(hold)continue
  const impact=pulse(t-dock,0,frame,2*frame,10*frame)
  if(impact>0)spark(r,r.world(p.body),impact)
  if(rank===0){
   if(id==='dragoon'){
    volley(r,p,t,2.32+7*frame,'burst')
    prongs(r,p,t,2.77,3.61)
   }else if(ex){
    prongs(r,p,t,3,3.22)
    prongs(r,p,t,4.88,5.74)
   }else prongs(r,p,t,1.57,2.6)
  }else if(id==='dragoon'){
   volley(r,p,t,1.72+(rank-1)*.063,'beam')
   volley(r,p,t,2.32,'burst')
  }else{
   if(ex)volley(r,p,t,1.75+.052*rank,'beam')
   volley(r,p,t,(ex?4.03:2.05)+frame*stagger[rank],'burst',true)
  }
 }
}

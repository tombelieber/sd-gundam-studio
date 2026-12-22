import {Euler,Quaternion,Vector3} from 'three'
import {pulse,ramp} from '../wing/score.js'

// Frame offsets within each 60 Hz take. Preserve the observed gaps between
// shots. The earlier of the two carrier-obscured rifle releases is inferred
// from the later star-to-beam interval. No carrier beam belongs to this clip.
const volleys={
 destiny:{times:[73,119,179],first:10,spark:6,cut:14,width:.158,bloom:3.74},
 'infinite-justice':{times:[81,119],first:6,spark:6,cut:9,width:.138,bloom:4.18},
 legend:{times:[84,119,166],first:7,spark:2,cut:8,width:.198,bloom:2.34}
}
const upper=['VulcanL','VulcanR'],lower=['VulcanLowerL','VulcanLowerR']
const sides=['L','R']
const axisX=new Vector3(1,0,0),turn=new Quaternion()
const wrist=new Quaternion().setFromEuler(new Euler(.92,.185,.43))
const at=new Vector3(),end=new Vector3(),ray=new Vector3()

export function gunStance(id,t){
 if(id==='rifle')return pulse(t,.08,.94,3.25,4.13)
 if(id==='vulcan')return pulse(t,.09,.86,2.83,3.42)
 return 0
}

// Arm and shoulder armour share the axle. The gun, fingers and grip keep
// their exact bind transforms. All elevation comes from the carrying links.
function carry(r,unit,k,kick,lag){
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const lift=(dy?.54:ij?.817:.80)*k-.045*kick+.012*lag
 turn.setFromAxisAngle(axisX,-lift)
 r.n.ArmR.quaternion.premultiply(turn)
 r.n.ShoulderR.quaternion.premultiply(turn)
 if(dy){
  // The pin through the eccentric intake bearing sits below the shoulder.
  const y=-.115*(1-Math.cos(lift)),z=-.115*Math.sin(lift)
  r.move('ArmR',0,y,z)
  r.move('ShoulderR',0,y,z)
  const elbow=.097*k-.038*kick
  r.rot('ElbowR',elbow)
  r.rot('HandR',lift-elbow-.025*k-.015*kick,.089*k)
 }else if(ij){
  r.rot('ElbowR',-.025*k-.059*kick)
  // Ease the ball out of its deep seat while the fork turns past the lip.
  // The .106 ball stays captured throughout this .048 excursion.
  r.move('HandR',0,-.048*k,0)
  r.n.HandR.quaternion.slerp(wrist,k)
 }else{
  r.rot('ElbowR',-.19*k-.06*kick)
  r.move('RifleSlide',0,0,.33*k-.073*kick)
 }
 // Counterbalance the gun without rolling the shield through the free hand.
 turn.setFromAxisAngle(axisX,.135*k+.039*lag)
 r.n.ArmL.quaternion.premultiply(turn)
 r.n.ShoulderL.quaternion.premultiply(turn)
}

function runUp(r,unit,f){
 // Only the first approach carries a visible blue arrest pulse. No smoke,
 // sustained pilot flame, or new jets during the subsequent rifle releases.
 const dy=unit==='destiny',lg=unit==='legend'
 if(!dy&&!lg)return
 const at=dy?73:84,d=f-at
 const pack=dy?pulse(d,-51,-42,-34,-22):pulse(d,-38,-31,-25,-14)
 const foot=dy?pulse(d,-36,-25,-18,-6):pulse(d,-33,-25,-21,-13)
 r.sound('jet',(at-(dy?51:38))/60,dy?'JetL':'JetUpperL')
 for(let i=0;i<2;i++){
  const s=sides[i]
  const drive=r.drives[s],boots=r.soles[s]
  if(pack>.001)for(let j=0;j<drive.length;j++)r.jet(drive[j],pack*(j?.68:.86),'blue',1.22+.82*pack)
  const brake=foot*(i===0?.86:.65)
  if(brake>.001)for(let j=0;j<boots.length;j++)r.jet(boots[j],brake,'cyan',.37+.68*brake)
 }
}

// The broad central bloom overtakes the dot, then clears to a narrow shaft.
// The tail leaves the lip: a free travelling length of light, no second flare.
export function riflePulse(r,unit,t,trigger){
 const a=volleys[unit],f=60*(t-trigger)
 r.sound('charge',trigger-a.first/60,'RifleTip')
 r.sound('beam',trigger,'RifleTip')
 if(f<=-a.first-1||f>=a.cut+10)return
 const pre=pulse(f,-a.first-1,-a.first,-a.spark,0)
 const spark=pulse(f,-a.spark-.72,-a.spark,-1,2)
 const flash=pulse(f,-Math.min(a.spark,4),-1.5,1,4.4)
 const cool=pulse(f,.5,2,a.cut-1,a.cut+3)
 const power=pulse(f,-.72,0,a.cut-2,a.cut)
 const tip=r.n.RifleTip
 tip.getWorldPosition(at)
 // The release briefly outgrows the shaft, then folds back onto the lip.
 // Use a separate star so the barrel and the sustained column stay narrow.
 const crest=pulse(f,-Math.min(a.spark,2.8),-.3,.65,3.7)
 const hot=Math.max(pre*.71,spark*.92,flash)
 const radius=a.bloom*crest
 r.glow(at,.48*hot+.21*cool+1.24*crest,'mint',.37+.28*spark+.18*flash+1.25*radius)
 const corona=Math.max(hot*(1-power),crest)
 if(corona>.001)r.spark?.('RifleTip',corona,f>=0?'jade':'mint',.29+.27*spark+.25*flash+radius)
 if(power>.001){
  const breadth=1-ramp(f,2,a.cut)
  const width=a.width*(.29+.71*breadth)
  r.beam('RifleTip',power,'mint',width,18*ramp(f,-.8,1.5),flash)
 }
 const tail=pulse(f,a.cut-1.35,a.cut,a.cut+1,a.cut+10)
 if(tail>.001){
  ray.set(0,0,1).transformDirection(tip.matrixWorld)
  end.copy(at).addScaledVector(ray,18)
  at.addScaledVector(ray,Math.max(0,f-a.cut+.4)*.86)
  r.line(at,end,tail*.7,'mint',a.width*(.265-.16*ramp(f,a.cut,a.cut+9)))
 }
 r.fire=Math.max(r.fire,flash,power*.68)
}

// The shooting leg leads while the off leg folds behind the waist.
// The ankles follow the knee compression before the lighter return swing.
function brace(r,unit,k,kick,lag,recover){
 const dy=unit==='destiny',lg=unit==='legend',ij=!lg&&!dy
 const spread=(lg?1:dy?.9:.7)*(k+.16*kick-.15*lag+.055*recover)
 const fold=lag-.48*recover
 r.rot('HipR',-.65*spread,0,(ij?.115:dy?-.047:-.13)*spread)
 r.rot('HipL',.51*spread,0,(ij?.005:dy?.047:.085)*spread)
 r.rot('KneeR',(ij?-.045:dy?.12:.23)*spread+(ij?.042:dy?.075:.16)*fold)
 r.rot('KneeL',(lg?.2:-.087)*spread+(lg?.14:.075)*fold)
 r.rot('FootR',(ij?-.12:.12)*spread-.065*fold)
 r.rot('FootL',-.105*spread-.044*fold)
 if(lg&&r.n.SkirtR)r.rot('SkirtR',-.34*spread)
 // The front aprons hinge under the keel. Limit the automatic thigh follow
 // while the lead hip is rolled forward or their crowns run into its cheeks.
 if(dy&&r.n.SkirtFrontR)for(let i=0;i<2;i++){
  const side=sides[i],pitch=r.n['Hip'+side].rotation.x
  r.rot('SkirtFront'+side,-Math.min(0,pitch)*.88*k)
 }
}

function rifle(r,unit,t,k){
 const times=volleys[unit].times,f=t*60
 let kick=0,lag=0,recover=0
 for(let i=0;i<times.length;i++){
  const d=f-times[i]
  kick+=pulse(d,0,4,5,17)
  lag+=pulse(d,2,8,10,23)
  recover+=pulse(d,12,21,22,31)
 }
 const dy=unit==='destiny',lg=unit==='legend'
 const yaw=(lg?.203:dy?.076:.012)*k
 const glide=pulse(t,.04,.58,.78,1.42)
 r.move('Unit',0,.18*glide+.04*k-.025*lag,.28*glide+.17*k-.136*kick-.058*lag+.033*recover)
 r.rot('Unit',.05*glide-.025*lag-(dy?.018*lag:0),.12*glide,-(dy?.226:lg?.19:.16)*k-.063*lag+.02*recover)
 r.rot('Torso',dy?0:-.018*lag+.009*recover,yaw)
 if(dy||lg)r.rot('Head',.021*lag-.042*glide,-yaw*.72)
 carry(r,unit,k,kick,lag)
 brace(r,unit,k,kick,lag,recover)
 runUp(r,unit,f)
 for(let i=0;i<times.length;i++)riflePulse(r,unit,t,times[i]/60)
}

// Bilateral ignition, then a visible pair of streaks three frames later.
// The cut identifies two clusters. Cycling their upper and lower pairs and
// filling the brief occultations are staging choices, not observed bore order.
const paired=[78,85,92,97,103,108,113,120,126,131,138,144,150,156,161]
// Separate handling tests for hardware without a recorded discharge.
const bench=[58,64,70,76,81,87,118,124,130,136,142,148]
function headImpulse(beats,f){
 let weight=0
 for(let i=0;i<beats.length;i++){
  const d=f-beats[i]
  if(d>=0&&d<10)weight+=pulse(d,0,2,3,10)
 }
 return weight
}

function burst(r,port,b,distance,twin){
 const flash=pulse(b,-.74,0,3.08,5)
 if(flash>.001){
  r.n[port].getWorldPosition(at)
  const spread=pulse(b,-.58,.26,1.82,4.68)
  const radius=.48+.18*spread+(twin?.66:0)*(.64+.36*spread)
  r.glow(at,(twin?1.44:.57)*flash,'amber',twin?1.26*radius:.41)
  r.spark?.(port,flash,'amber',radius)
 }
 const tracer=pulse(b,2.4,3,twin?6.4:5,8.9)
 if(tracer<=.001)return
 const node=r.n[port]
 node.getWorldPosition(at)
 // Head tracking is held steady during the volley. Undo root recoil since
 // release so an airborne tracer doesn't rock with a subsequent gun pulse.
 ray.set(0,0,1).transformDirection(r.n.Unit.parent.matrixWorld)
 at.addScaledVector(ray,distance)
 ray.set(0,0,1).transformDirection(node.matrixWorld)
 const tail=Math.max(0,b-4.21)*2.2,front=Math.max(.01,b-2.4)*2.2
 end.copy(at).addScaledVector(ray,front)
 at.addScaledVector(ray,tail)
 // Leave room for the sleeve as it catches up with the free streak.
 r.line(at,end,tracer,'amber',twin?.046:.038)
 end.addScaledVector(ray,-Math.min(.06,.45*(front-tail)))
 r.line(at,end,tracer*(twin?.96:.81),'white',twin?.018:.012)
}

function headGuns(r,unit,t,k){
 const twin=unit==='infinite-justice',beats=twin?paired:bench,f=t*60
 const recoil=headImpulse(beats,f)
 r.move('Unit',0,.088*k,.09*k-.037*recoil)
 r.rot('Unit',0,0,(twin?-.155:-.069)*k)
 r.rot('Torso',unit==='destiny'?0:.028*k,.047*k)
 if(!twin)r.rot('Head',-.034*k,-.052*k)
 if(twin)carry(r,unit,.86*k,.19*recoil,0)
 else{
  turn.setFromAxisAngle(axisX,.071*k+.026*recoil)
  r.n.ArmL.quaternion.premultiply(turn)
  r.n.ShoulderL.quaternion.premultiply(turn)
 }
 for(let i=0;i<beats.length;i++){
  const start=beats[i],b=f-start
  const group=twin&&i%2?lower:upper
  const count=twin?2:1
  const shift=b>2.4&&b<9?.037*(recoil-headImpulse(beats,start+3)):0
  for(let j=0;j<count;j++){
   const port=group[twin?j:i%2]
   r.sound('gun',start/60,port)
   if(b>-.74&&b<9)burst(r,port,b,shift,twin)
  }
  r.fire=Math.max(r.fire,(twin?.84:.52)*pulse(b,-.74,0,2,5))
 }
}

export function fireGuns(r,unit,id,t,k){
 if(id==='rifle')rifle(r,unit,t,k)
 else headGuns(r,unit,t,k)
}

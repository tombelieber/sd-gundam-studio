import {Vector3} from 'three'
import {clamp,ramp} from '../wing/score.js'

const sides=['L','R']
const {max,min,sin}=Math
const heel=new Vector3()

// The fixed carrier burners point down beside the boots. During a counter
// the weapon stance can swing a heel through the exhaust. Cut the reach
// back before that happens without swivelling a fixed throat or the foot.
function clearance(r,side,key,power,length){
 const foot=r.n['Foot'+side]
 foot.localToWorld(heel.set(0,-.34,-.445))
 r.n[key].worldToLocal(heel)
 const gap=ramp(Math.hypot(heel.x,heel.y),.39,.67)
 const expansion=(.24+.76*Math.sqrt(power))*(1+.39*power)
 const safe=min(length,max(0,-heel.z-.35)/expansion)
 return safe+(length-safe)*gap
}

// Only take control once launch has handed over to cruise. The authored
// ignition, arrest and dash plumes (including the two-stage boost) stay
// intact. trimJet replaces one queued outlet; it never stacks a second jet.
export function pilotJets(r,unit,id,t,m){
 if(!r.trimJet)return
 const flight=id==='flight',dy=unit==='destiny',ij=unit==='infinite-justice'
 if(id==='idle'&&!m.air){
  // No hover corrections through a planted boot.
  if(m.speed>.08)for(let i=0;i<2;i++){
   const foot=r.soles[sides[i]]
   for(let j=0;j<foot.length;j++)r.trimJet(foot[j],0,'cyan',0,1)
  }
  return
 }
 const take=flight?ramp(t,1.53,1.98):m.air
 if(!take)return
 const pressure=flight?1:take
 const throttle=take*(.29*m.speed+.18*m.push-.21*m.brake)
 const climb=take*(.29*m.dy+.18*m.push+.32*m.brake)
 const turn=take*(.67*m.dx+.33*m.steer)
 for(let i=0;i<2;i++){
  const s=i?-1:1,side=sides[i]
  const main=r.drives[side],boot=r.soles[side]
  const wave=sin(21*m.clock-1.35*i)*take
  const core=pressure*(dy?.34:ij?.44:.38)
  for(let j=0;j<main.length;j++){
   // Destiny's two chambers are stacked on the centreline. Only the
   // paired engines can yaw by metering their left and right banks.
   const diff=dy?-.09*i-.048*(1-2*i)*m.dy*take:-.087-.057*j-.14*s*turn
   const power=clamp((core+throttle)*(1+diff+.023*wave))
   const tail=core+.3*take*m.trail
   const length=.56+(ij?4.31:dy?4.09:3.75)*tail
   r.trimJet(main[j],power,'blue',ij?clearance(r,side,main[j],power,length):length,1)
  }
  for(let j=0;j<boot.length;j++){
   const key=boot[j],lip=r.n[key].position,heel=lip.z<0
   const metering=.809-(heel?0:lip.z>.7?.08:.031)
   const trim=s*turn*(lip.x*s>0?.205:.147)
   const base=pressure*(dy?.32:ij?.28:.21)
   const burn=clamp(base+climb+.09*m.speed*take+.024*take*sin(26*m.clock-i-j*.84))
   const gain=clamp(burn*(metering+trim+(heel?.09:-.055)*m.brake))
   const reach=.31+(dy||ij?1.89:3.34)*(base+.36*take*m.trail)*(heel?1:.89)
   r.trimJet(key,gain,'cyan',reach,1)
  }
  if(dy){
   // Away from the launch clip the hood must lift before the chamber
   // pivots. Keep the shutoff ahead of the reverse hinge stroke.
   if(!flight){
    r.rot('CalfHood'+side,.23*ramp(take,0,.73))
    r.rot('CalfPivot'+side,-.1*ramp(take,.25,.85))
   }
   const open=flight?1:ramp(take,.79,1)
   const burn=clamp(open*(.26+throttle+.11*s*turn+.021*wave))
   r.trimJet('Calf'+side,burn,'blue',.44+.85*burn,1)
  }else if(!ij){
   // CalfSide and the shoulder mouth face outwards. Fire the opposite
   // bank on acceleration and reverse it as the pilot checks the turn.
   const lateral=max(0,-s*m.steer)*take
   const rear=take*(.31*m.speed+.19*m.push)*(1-.22*s*turn)
   const stop=take*.4*m.brake+.34*lateral
   r.trimJet('CalfAft'+side,rear,'blue',.48+1.09*rear,1)
   r.trimJet('CalfSide'+side,.46*lateral,'cyan',.36+.49*lateral,1)
   r.trimJet('MantleOutlet'+side,stop,'cyan',.59+.19*stop,1)
  }
 }
}

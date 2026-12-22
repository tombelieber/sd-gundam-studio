import {pulse,ramp} from '../wing/score.js'

// Time is in the clip's reference seconds. The recordings establish ignition
// and decay intervals. Metering within a bank is inferred from the hardware.
function mainBurn(id,t,dy,ij){
 switch(id){
 case 'flight':
  // The low streak is giving way to another at frame 5 on Destiny.
  // Justice has a shorter four-frame vertical ignition. Legend sustains
  // the climb for eight frames before the taper.
  return dy ? .94*pulse(t,.718,.782,.859,1.006)+.34*ramp(t,.957,1.45)
       : ij ? pulse(t,.733,.80,.871,1.06)+.44*ramp(t,1.03,1.48)
       : .93*pulse(t,.55,.66,.794,1.08)+.38*ramp(t,1.016,1.52)
 case 'dash':{
  // First light -> break spans 13 / 8 / 7 frames. The short twin
  // exhaust on Legend stays compact until the last part of that window.
  const wind=dy?1.083:ij?1.167:1.183
  const push=ramp(t,wind,1.30)
  return .22*pulse(t,.46,.78,1.3,1.59)
    +.78*(dy?push:ij?push*push:push**3)*(1-ramp(t,1.59,2.08))
 }
 case 'arrival':
  if(dy)return .84*pulse(t,.64,.85,2.43,2.58)+.36*pulse(t,2.74,2.82,2.94,3.46)
  return .89*pulse(t,.64,.86,2.48,ij?2.64:2.74)+.23*pulse(t,2.77,2.92,3.18,3.79)
 case 'flip':
  return .86*pulse(t,.52,.711,.84,1.31)+.23*pulse(t,1.19,1.57,2.01,2.34)
    +.55*pulse(t,2.31,2.54,2.66,3.07)
 default:return 0
 }
}

function soleBurn(id,t,dy,ij,left){
 switch(id){
 case 'idle':
  // Small corrections under the lighter foot. The nozzles go completely
  // dark between impulses, including across the playback seam.
  return left?.125*pulse(t,2.71,2.87,2.92,3.16):.095*pulse(t,.71,.88,.92,1.16)
 case 'flight':
  if(dy)return .93*pulse(t,.46,.66,.716,.83)+.32*ramp(t,.86,1.26)
  if(ij)return .63*pulse(t,.54,.757,.83,1.12)+.28*ramp(t,1,1.42)
  return pulse(t,.55,.67,.805,.975)+.21*ramp(t,.96,1.43)
 case 'dash':
  return .34*pulse(t,.55,.82,1.08,1.48)+.63*pulse(t,1.19,1.35,1.71,2.06)
    +.79*pulse(t,2.106,2.31,2.395,2.81)
 case 'arrival':
  if(dy){
   const handoff=left?pulse(t,2.653,2.729,2.782,3.06)
     :pulse(t,2.48,2.58,2.627,2.72)+.76*pulse(t,2.714,2.78,2.85,3.19)
   return .43*pulse(t,.8,1.12,1.84,2.36)+.94*handoff
  }
  // The red soles remain visible during Legend's arrest. Resume trim
  // only after the shin swings beneath the hip.
  return .48*pulse(t,.68,.956,1.83,2.218)+(ij?.73*pulse(t,2.34,2.55,2.75,3.22)
     :.37*pulse(t,2.796,2.934,3.065,3.392))
 case 'flip':
  return .82*pulse(t,.53,.75,.94,1.45)+.17*pulse(t,1.32,1.62,2.16,2.51)
    +.88*pulse(t,2.38,2.657,2.828,3.234)
 }
}

// Place each ignition on a live opening. One sustained sound follows the
// group of adjacent chambers even while their individual pressures change.
function cues(r,id,dy,ij,scale){
 const main=dy?'JetL':ij?'JetR':'JetUpperL'
 const right=dy?'Sole3R':'SoleRearR',left=dy?'Sole3L':'SoleRearL'
 switch(id){
 case 'idle':
  r.sound('thrust',.76*scale,right,'trim',.4*scale)
  r.sound('thrust',2.75*scale,left,'trim',.41*scale)
  break
 case 'flight':{
  const lift=dy?.505:ij?.59:.595
  const start=dy?.747:ij?.762:.58
  const coast=dy?1.036:1.102
  r.sound('jet',lift*scale,right)
  r.sound('thrust',lift*scale,right,'trim',(dy?.322:ij?.517:.374)*scale)
  r.sound('thrust',start*scale,main,'burn',(dy?.251:ij?.292:.49)*scale)
  r.sound('thrust',coast*scale,main,'cruise',(5-coast)*scale)
  break
 }
 case 'dash':{
  const wind=dy?1.083:ij?1.167:1.183
  r.sound('thrust',.536*scale,main,'trim',(wind-.536)*scale)
  r.sound('jet',wind*scale,main)
  r.sound('thrust',wind*scale,main,'burn',(2.058-wind)*scale)
  r.sound('jet',2.174*scale,right)
  r.sound('thrust',2.174*scale,right,'brake',.625*scale)
  break
 }
 case 'arrival':{
  const at=dy?2.519:ij?2.39:2.84
  r.sound('jet',.685*scale,main)
  r.sound('thrust',.685*scale,main,'cruise',(dy?1.873:ij?1.919:2.015)*scale)
  r.sound('jet',at*scale,right)
  r.sound('thrust',at*scale,right,'brake',(dy?.184:ij?.805:.536)*scale)
  if(dy)r.sound('thrust',2.704*scale,left,'brake',.333*scale)
  else r.sound('thrust',2.829*scale,main,'trim',.928*scale)
  break
 }
 case 'flip':
  r.sound('jet',.552*scale,main)
  r.sound('thrust',.552*scale,main,'burn',.744*scale)
  r.sound('thrust',1.373*scale,left,'trim',1.101*scale)
  r.sound('jet',2.357*scale,main)
  r.sound('thrust',2.435*scale,right,'brake',.784*scale)
 }
}

// Use the exported axes without swivelling a marker inside a fixed throat.
// The optical batch reads the final matrices after all carriage motion.
export function flightJets(r,unit,id,t,scale,steer){
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const mode=id==='dash'?2:1
 cues(r,id,dy,ij,scale)
 for(let i=0;i<2;i++){
  const left=i===0,s=left?1:-1,side=left?'L':'R'
  const drive=r.drives[side],foot=r.soles[side]
  for(let j=0;j<drive.length;j++){
   // JetL / JetR on Destiny are the upper and lower outlets on the
   // centreline. Only Justice and Legend can yaw with the back engines.
   const tier=dy?i:j,lead=dy?0:i
   const at=t-.014*tier-.008*lead
   const burn=mainBurn(id,at,dy,ij)
   if(!burn)continue
   const power=burn*(dy?1-.09*tier:.913-.057*tier-.087*s*steer)
   const trail=mainBurn(id,at-.033,dy,ij)
   r.jet(drive[j],power,'blue',.56+(ij?4.31:dy?4.09:3.75)*trail,mode)
  }
  for(let j=0;j<foot.length;j++){
   const key=foot[j],p=r.n[key].position
   const heel=p.z<0,outer=p.x*s>0
   // Fill from heel to toe. Opposite lips trim roll by changing thrust,
   // never by tilting the exhaust cone through the edge of the boot.
   const at=t-.009*(i+j*.46)-(heel?0:.013)
   const burn=soleBurn(id,at,dy,ij,left)
   if(!burn)continue
   const trim=s*steer*(outer?.186:.136)
   const power=burn*(.809+trim-(heel?0:p.z>.7?.08:.031))
   const trail=soleBurn(id,at-.026,dy,ij,left)
   const lift=!dy&&!ij&&id==='flight'?3.34:dy&&id==='arrival'?2.85:1.89
   r.jet(key,power,'cyan',.31+lift*trail*(heel?1:.89),mode)
  }
 }
}

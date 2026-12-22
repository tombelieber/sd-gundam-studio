import {Quaternion,Vector3,Euler} from 'three'
import {ramp,pulse} from '../wing/score.js'
import {flightJets} from './actions-flight-jets.js'
import {flightGaze} from './actions-flight-neck.js'

const {PI,sin,cos}=Math
const turns=2*PI
const durations={idle:4,flight:5,dash:4,arrival:6,flip:4}
const sides=['L','R']
const right=new Vector3(1,0,0),q=new Quaternion()
const wrist=new Quaternion().setFromEuler(new Euler(.92,.185,.43))

// These curves are sampled again at the time of the following link. That
// keeps the lag through a reverse scrub without integrating a spring in rAF.
function travel(id,t){
 switch(id){
 case 'flight':return ramp(t,.67,1.45)+.11*pulse(t,.86,1.17,1.29,1.79)
 case 'dash':return .43*pulse(t,.45,1.09,1.86,2.38)+.57*pulse(t,1.16,1.53,1.96,2.42)
 case 'arrival':return pulse(t,.56,1.31,2.04,2.52)
 case 'flip':return pulse(t,.41,.98,2.35,2.97)
 default:return 0
 }
}
function brace(id,t){
 switch(id){
 case 'dash':return pulse(t,1.95,2.314,2.49,3.22)
 case 'arrival':return pulse(t,2.147,2.473,2.746,3.54)
 case 'flip':return pulse(t,2.442,2.898,2.947,3.55)
 default:return 0
 }
}

// The shield hand can relax. Keep the other hand wrapped around the rifle
// and carry its weight through the elbow and the shoulder bearing.
const fingers=Array.from({length:12},(_,i)=>{
 const d=Math.floor(i/3),j=i%3
 return {dy:['Finger','Knuckle','Tip'][j]+d+'L',ij:'Finger'+(d+1)+(j+1)+'L',
  lg:'Finger'+(d+1)+'_'+(j+1)+'L',opening:(1-.078*d)*(1-.09*j)}
})
function relax(r,dy,ij,k){
 if(k<=0)return
 for(let i=0;i<fingers.length;i++){
  const finger=fingers[i],u=finger.opening*k
  if(dy)r.rot(finger.dy,.71*u)
  else if(ij){
   const joint=r.n[finger.ij].rotation
   joint.x+=u*(-.16-joint.x)
  }else{
   const joint=r.n[finger.lg]
   joint.quaternion.slerp(q.fromArray(joint.userData.openQuat),u)
  }
 }
}
function carry(r,dy,ij,side,swing,open,fold,level){
 const left=side==='L',sign=left?1:-1
 const arm='Arm'+side,plate='Shoulder'+side
 const pitch=swing-(left?0:(dy?.54:ij?.817:.8)*level)
 q.setFromAxisAngle(right,pitch)
 r.n[arm].quaternion.premultiply(q)
 r.n[plate].quaternion.premultiply(q)
 // The long shield travels under the left pauldron. Ease out the last
 // few degrees of abduction while its front lip passes the upper plate.
 const under=ij&&left?.094*ramp(open,.133,.277):0
 r.rot(arm,0,0,sign*(.038+open-under))
 r.rot(plate,0,0,sign*(dy?.37:ij?.26:.085)*open)
 if(dy){
  // Keep the eccentric bearing seated under the intake.
  const y=-.115*(1-cos(pitch)),z=.115*sin(pitch)
  r.move(arm,0,y,z)
  r.move(plate,0,y,z)
 }
 if(left){
  r.rot('ElbowL',-(ij?.275:.54)*fold)
  r.rot('HandL',.13*fold,0,-.066*fold)
 }else if(dy){
  r.rot('ElbowR',.097*level+.18*fold)
  r.rot('HandR',.418*level-.13*fold,.089*level)
 }else if(ij){
  r.rot('ElbowR',-.025*level-.42*fold)
  r.move('HandR',0,-.048*level,0)
  r.n.HandR.quaternion.slerp(wrist,level)
 }else{
  r.rot('ElbowR',-.19*level-.33*fold)
  r.move('RifleSlide',0,0,.33*level)
 }
}
function legs(r,dy,ij,id,t,load,tuck,bank,sway,free){
 const brake=brace(id,t-.048)
 const clear=id==='flight'?ramp(t,.26,.682):
   id==='dash'?pulse(t,.261,.628,2.034,2.451):
   id==='arrival'?pulse(t,.308,.649,2.11,2.534):
   id==='flip'?pulse(t,.244,.547,2.578,3.066):0
 for(let i=0;i<2;i++){
  const side=sides[i],left=i===0,s=left?1:-1
  const follow=travel(id,t-(left?.071:.123))
  const trail=travel(id,t-(left?.134:.171))
  const catchUp=brace(id,t-(left?.129:.183))
  const fold=load+.45*tuck
  let hip=(left?-.39:.11)+(left?(ij?.045:dy?.21:.39):ij?.24:dy?.19:.064)*follow
    -.31*fold-.32*brake+.086*s*bank+.044*s*sway
  let knee=(left?.49:.18)+(left?(ij?.13:dy?.027:-.19):.24)*follow
    +.49*fold+.071*bank*s+.19*catchUp
  let toe=.11+.258*trail-.156*fold-.44*catchUp+.036*s*sway
  let spread=.13-.097*follow+.066*brake+.061*tuck
  if(ij&&!left){
   // Keep the trailing heel forward of Fatum's fixed right burner.
   const pull=id==='arrival'?pulse(t,.764,1.131,2.417,2.666):
     id==='dash'?pulse(t,1.097,1.454,1.811,2.132):0
   hip-=.468*clear+.213*pull
   toe+=.226*trail
  }
  if(ij&&left&&id==='dash')hip-=.102*pulse(t,1.251,1.456,1.772,2.142)
  if(id==='arrival'){
   if(dy||ij){
    // Rifle side out first. Throw the other boot back through the turn.
    const step=pulse(t,2.426,2.682,3.087,4.39)
    if(dy&&left){
     // The open calf cowl passes below the folded cannon. Roll the
     // ankle last to point the boot aft without lifting the cowl.
     hip+=.893*pulse(t,2.354,2.671,3.048,4.315)
     knee-=.157*step
     toe+=.485*pulse(t,2.44,2.712,3.115,4.455)
    }else{
     hip+=(left?.72:-.586)*step
     knee+=(left?-.24:-.17)*step
     toe+=.19*step
    }
    spread+=(left?(dy?-.099:.037):.116)*step
   }else{
    // Present the red soles, then pull one foot under the waist before
    // the other. The rear bank is already throttling down at this point.
    const reveal=pulse(t,2.24,2.466,left?2.581:2.63,left?2.737:2.82)
    hip-=(left?.205:.499)*reveal
    knee-=(left?.537:.264)*reveal
    toe-=.102*reveal
    spread-=.146*reveal
   }
  }
  r.rot('Hip'+side,hip,s*(.11-.106*follow),s*spread)
  r.rot('Knee'+side,knee)
  r.rot('Foot'+side,toe,0,s*(.035+.047*brake))
  // Match the common weapon stance on handover. Release the passive skirt
  // as the hip takes the load, before the main thrust and through recovery.
  if(!dy){
   const rest=left?-.25:-.07
   const target=ij?0:Math.min(rest,.67*hip)
   r.rot('Skirt'+side,rest+(target-rest)*free)
  }
 }
}

// Common Studio flight keeps the carried load. The launch and braking
// takes supply short cues, while the complete roll and return are staged.
export function flightMotion(r,unit,id,time,duration=durations[id]){
 const scale=duration/durations[id],t=time/scale
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const idle=id==='idle',flight=id==='flight',dash=id==='dash',arrival=id==='arrival',flip=id==='flip'
 const phase=turns*time/duration
 const free=ramp(flight?t:Math.min(t,durations[id]-t),0,.256)
 const hover=idle?1:flight?ramp(t,1.28,2.07):0,sway=hover*sin(phase)
 const float=hover*(1-cos(phase))*.5
 const load=idle?0:dash?pulse(t,.19,.65,.9,1.34):pulse(t,.096,.409,.49,.847)
 const run=travel(id,t),halt=brace(id,t)
 const lift=flight?pulse(t,.518,.951,1.01,1.57):0
 const punch=dash?pulse(t,1.237,1.447,1.691,2.054):0
 const level=arrival?pulse(t,dy?2.372:2.443,dy?2.684:2.70,3.54,4.81):0
 const tuck=flip?pulse(t,.877,1.4,2.068,2.66):0
 // The high wing at the onset of Destiny's dash is on the rifle side.
 const handed=ij||dy&&dash?-1:1
 const roll=flip?turns*ramp(t,.856,2.637)*handed:0
 const bank=arrival?-pulse(t,.47,1.483,2.073,2.681)+.48*pulse(t,2.493,2.84,3.078,4.32):
   flip?handed*(-.64*pulse(t,.218,.621,.685,1.054)+.49*pulse(t,2.282,2.658,2.707,3.276)):
   dash?handed*(.58*pulse(t,.33,.996,1.13,1.71)-.484*pulse(t,1.65,2.132,2.28,2.94)):
   flight?handed*pulse(t,.337,.787,.841,1.781):0
 const recoil=idle||flight?0:arrival?pulse(t,3.15,3.782,3.942,5.411):
   flip?pulse(t,2.97,3.24,3.31,3.917):pulse(t,2.52,2.973,3.04,3.743)
 const steer=flip?handed*(pulse(t,.501,.799,.93,1.273)-pulse(t,2.283,2.521,2.719,3.06)):bank
 const arrest=arrival?pulse(t,2.112,2.428,2.501,2.746):halt
 const pitch=(dy?.363:ij?.464:.396)*run+.181*punch-.086*load
    -(arrival&&!dy&&!ij?.366:.242)*arrest+.056*recoil-.13*lift
 const yaw=(arrival?.94:flight?(dy?-.458:.265):.283)*bank
 const lean=(arrival?.379:flight?.169:.392)*bank-(dy?.413:.192)*level+.026*sway
 // Transfer momentum through the turn before the legs pull back. In a
 // roll the centre of mass also crosses a shallow arc around the track.
 const arc=flip?.32*(1-cos(roll)):0
 // Sink onto alternating verniers, then rise as their pressure decays.
 // The heavier second correction lifts the carrier through a deeper arc.
 const x=idle?(ij?.129:dy?.094:.079)*sway:
   arrival?-.883*pulse(t,.72,1.868,1.997,2.853)+.714*pulse(t,2.17,2.964,3.39,5.64):
   flip?-.473*sin(roll):(dy&&flight?-.264:.264)*bank+.059*sway
 const y=idle?(.021-(ij?.19:dy?.167:.144)*sway)*sway:
   .112*sway-.166*load+(ij?.548:dy?.303:.442)*lift+.312*run-.153*punch
   +.158*halt+.156*level-.093*recoil+arc
 const forward=idle?(ij?.141:dy?.104:.086)*float:flight?ramp(t,.722,1.708):dash?1.535*pulse(t,1.217,2.191,2.247,3.861):
    arrival?1.285*pulse(t,.775,2.693,2.779,5.576):flip?pulse(t,.533,2.667,2.787,3.849):0
 r.move('Unit',x,y,forward-.255*load+.091*recoil)
 if(flip)r.rot('Unit',0,0,roll)
 r.rot('Unit',pitch,yaw,lean)
 const chest=(dy?.015:.069)*run+.123*load-.042*arrest+(dy?-.079:ij?-.035:.048)*punch+.015*sway
 const twist=(dy?.076:ij?.019:.16)*level+.095*bank+.029*sway
 r.rot('Torso',chest,twist,.054*bank-.041*sway)
 flightGaze(r,dy,ij,-.71*pitch-.56*chest-.055*level+.028*sway,
   -.42*yaw-.63*twist+.14*sway+.116*sin(roll),-.53*lean+.061*steer)
 legs(r,dy,ij,id,t,load,tuck,bank,sway,free)
 const follow=travel(id,t-.073),late=travel(id,t-.161)
 const spread=.134*follow+.19*halt+.095*load-.103*tuck+.023*sway
 const fold=.201*late+.559*load+.233*tuck+.26*halt+.143*float
 const drift=.062*sway+.049*float+.071*sin(roll)+.046*sin(phase*2)*level
 carry(r,dy,ij,'L',.306*follow-.28*halt-.181*load+.074*bank+.108*level-drift,
   spread+.049*bank+(ij?.128*lift:0),fold+.21*halt,0)
 carry(r,dy,ij,'R',(dy?.162:ij?.221:-.19)*late-.08*arrest+.076*load-.057*bank+.75*drift
   +(dy?.074:ij?.116:.15)*level,
   .72*spread-.058*bank,fold*(1-level),level)
 relax(r,dy,ij,.112*hover*(1-cos(phase))+.16*follow+.248*halt-.113*tuck+.087*lift)
 flightJets(r,unit,id,t,scale,steer)
}

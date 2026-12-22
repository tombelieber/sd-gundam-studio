import {gestureMotion} from './actions-gestures.js'
import {fireGuns,gunStance} from './fire-guns.js'
import {flightMotion} from './actions-flight.js'
const motion=[
 ['idle','Hover','待機',4,1],['flight','Launch','展開飛行',5,2.25],
 ['dash','High boost','高速突進',4,1.7],['arrival','Air brake','空中變向',6,2.7],
 ['flip','Barrel roll','翻飛',4,1.75],['guard','Beam shield','光盾防禦',4,1.95],
 ['rifle','Beam rifle','光束步槍',4.2,2.04],['vulcan','Head guns','頭炮連射',3.5,1.35]
]
const emotes=[['wave','Hello','打招呼'],['salute','Salute','敬禮'],['thanks','Thanks','多謝'],['roger','Understood','收到'],['gather','Group up','集合'],['heal','Need repairs','需要維修'],['ultimate','Ready','準備就緒'],['gg','Good game','打得好']]
export const common=motion.concat(emotes).map(([id,en,zh,duration=5,hero=2.5],i)=>({
  id,en,zh,duration,hero,type:i>=8?'emote':i>=6?'attack':id==='flight'?'state':'motion',
  plate:({guard:'N',rifle:'L',vulcan:'A',flight:'I',dash:'H'})[id]
}))
export function commonFor(id){
  // Retain the mechanism test without presenting an unobserved burst as a recorded attack.
  return common.map(clip=>clip.id==='vulcan'&&id!=='infinite-justice'
    ? {...clip,en:'Head guns · Studio test',zh:'頭炮 · Studio 試射',demonstration:true} : clip)
}
const gestureIds=new Set(emotes.map(([name])=>name))
const locomotion=new Set(['idle','flight','dash','arrival','flip'])
const sides=['L','R']

// Weapon and gesture clips share the same quiet suspended posture. Flight
// takes ownership of the entire pose, including the weight-bearing leg.
export function restMotion(r,unit,id,t,duration=4){
  if(locomotion.has(id))return flightMotion(r,unit,id,t,duration)
  const {rot}=r
  const phase=2*Math.PI*t/duration,hold=gunStance(id,t)
  rot('Head',.027*Math.sin(phase-.55)*(1-hold))
  for(const side of sides){
    const s=side==='L'?1:-1
    rot('Arm'+side,0,0,s*(.06+.032*Math.sin(phase-.76))*(1-hold))
    rot('Hip'+side,s===1?-.39:.11,s*.11,s*.13)
    rot('Knee'+side,s===1?.49:.18)
    rot('Foot'+side,.11,0,s*.035)
    if(r.n['Skirt'+side])rot('Skirt'+side,s===1?-.25:-.07)
  }
  if(id==='rifle'||id==='vulcan')fireGuns(r,unit,id,t,hold)
  if(id==='guard'||gestureIds.has(id))gestureMotion(r,unit,id,t,duration)
}

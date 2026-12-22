// Four visible shortcuts, three independent banks. Use only the authored
// attacks. The carrier has one extra payload in its fourth slot.
const banks={
 destiny:[
  ['rifle','vulcan','cannon','blast'],
  ['arondight','flashSaber','arondightEX','blast'],
  ['palma','flash','palmaSword','blast']
 ],
 'infinite-justice':[
  ['rifle','vulcan','hyper','justiceEX'],
  ['lacerta','staff','griffon','justiceEX'],
  ['edge','grapple','sweep','fatum']
 ],
 legend:[
  ['rifle','vulcan','aegis','legendEx'],
  ['staff','sabers','mounted','legendEx'],
  ['dragoon','crossFire','spikes','legendEx']
 ]
}
// Hold a frame on the attack's own draw, before its first discharge.
// Display states can use very different rack, wing and grip positions.
const readyFrames={
 destiny:{cannon:120,arondight:170},
 'infinite-justice':{lacerta:144,staff:144,griffon:31,edge:75},
 legend:{staff:170,sabers:147,dragoon:96,crossFire:86,spikes:61,mounted:44}
}
const aliases={hello:'wave',understood:'roger',group:'gather',ult:'ultimate'}
export const pilotAlias=id=>Object.hasOwn(aliases,id)?aliases[id]:id

export function pilotLoadout(unit,actions,storage){
 const groups=banks[unit]
 const weapons=['rifle','vulcan',...actions.filter(a=>a.type==='attack'&&a.id!=='rifle'&&a.id!=='vulcan').map(a=>a.id)]
 const key='studio.pilot.v1.'+unit
 let bank=0
 const picks=groups.map(group=>group[0])
 try{
  const saved=JSON.parse(storage?.getItem(key)??'null')
  if(Number.isInteger(saved?.bank)&&groups[saved.bank])bank=saved.bank
  groups.forEach((group,i)=>{
   if(group.includes(saved?.picks?.[i]))picks[i]=saved.picks[i]
  })
 }catch{/* Storage may be unavailable in an embedded viewer. */}
 function choose(id,at=groups[bank].includes(id)?bank:groups.findIndex(group=>group.includes(id))){
  if(!groups[at]?.includes(id))return false
  if(bank!==at||picks[at]!==id){
   bank=at
   picks[bank]=id
   try{storage?.setItem(key,JSON.stringify({bank,picks}))}catch{/* Keep the in-memory selections. */}
  }
  return true
 }
 return {
  weapons,choose,
  get bank(){return bank},
  get slots(){return groups[bank]},
  get selected(){return picks[bank]},
  get readyAt(){return (readyFrames[unit][picks[bank]]??0)/60},
  get ready(){return this.readyAt?picks[bank]:'idle'},
  cycle(){
   const next=(bank+1)%groups.length
   return choose(picks[next],next)
  },
  digit(n){
   // Keep the older direct keys above the four bank slots.
   return Number.isInteger(n)&&n>0&&choose(n<=4?groups[bank][n-1]:weapons[n-1])
  }
 }
}

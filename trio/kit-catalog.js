// A letter is a source plate. A display may include its mating parts, e.g.
// a wrist behind a shield, while the inventory still counts each solid once.
export const letters='ABCDEFGHIJKLMNO'
const displays={
  destiny:{
    I:['spread','IO'], J:['idle','J'], L:['cannonReady','L'],
    M:['sword','M'], N:['solidus','NF'], O:['light','IO']
  },
  'infinite-justice':{
    I:['spread','IJO'], J:['spread','JO'], G:['idle','G'],
    M:['joined','M'], N:['guard','NL'], O:['wingedge','JO']
  },
  legend:{
    I:['disc','IJO'], J:['idle','JO'], G:['bay','G'],
    M:['linked','M'], N:['guard','NF'], O:['spikes','JO']
  }
}
const framing={
  A:[22,7], B:[27,10], C:[31,13], D:[47,13],
  E:[48,11], F:[35,-5], G:[46,10], H:[36,21],
  I:[158,16], J:[153,17], K:[50,10], L:[70,20],
  M:[61,8], N:[12,3], O:[163,11]
}
const angles={
  destiny:{E:[-20,8],F:[23,18],I:[155,12],J:[32,9],K:[65,6],L:[24,21],M:[-65,8],N:[31,7],O:[6,2]},
  'infinite-justice':{E:[113,15],F:[23,18],I:[143,-19],J:[143,-24],K:[117,14],M:[49,29],O:[32,25]},
  legend:{E:[86,6],F:[-9,4],J:[23,43],K:[64,14],M:[-61,31],N:[-26,9],O:[48,19]}
}
const spikes=['Pod0','Pod1']
const rad=Math.PI/180

// Aim a single assembly from the outside, mirroring the orbit on the right.
// Stage angles are radians (+Z front, +X left).
export function kitShot(unit,letter,side){
  if(!/^[A-O]$/.test(letter)){
    return {id:'idle',plates:null,armOnly:false,kitJoints:null,side:'',yaw:.49,pitch:.18,scale:1}
  }
  const [id,plates]=displays[unit][letter]||['idle',letter]
  const [yaw,pitch]=angles[unit][letter]||framing[letter]
  const left='DEFGHKN'.includes(letter)||unit==='destiny'&&'JL'.includes(letter)||unit==='infinite-justice'&&'JO'.includes(letter)
  side??=left?'L':''
  if(unit==='infinite-justice'&&letter==='N')side='L'
  const kitJoints=letter==='O'&&unit==='legend'?spikes:null
  return {id,plates,side,armOnly:letter==='N',kitJoints,yaw:(side==='R'?-yaw:yaw)*rad,pitch:pitch*rad,scale:1}
}

// The same mechanism can participate in several actions. Use the authored
// primary plate first, then allow the other mounts that move in that score.
const additional={
  destiny:{
    D:['flash','flashSaber'], E:['sword','arondight','palma','dualSolidus'],
    F:['dualSolidus','solidus','sword','flashSaber'], I:['light','blast'],
    M:['palmaSword','blast'], O:['folded','spread']
  },
  'infinite-justice':{
    E:['grapple','single','dual'], F:['grapple','single','dual','joined','linked'],
    H:['griffon'], I:['spread','wingedge','sweep'], J:['lifted','wingedge','sweep','fatum'],
    K:['single','dual','joined','linked'], L:['guard'], N:['edgeheld','clawout','grapple'],
    O:['lifted','spread','sweep','fatum']
  },
  legend:{
    E:['aegis','arsenal'], F:['linked','arsenal','aegis'], G:['linked','sabers','staff'],
    I:['formation','dragoon','spikes','crossFire'], J:['mounted','waist','spikes','legendEx','disc','raised'],
    K:['formation','dragoon','crossFire'], L:['aegis','arsenal'], O:['formation','dragoon','legendEx']
  }
}
const flight=new Set(['flight','dash','flip','arrival'])

export function kitModes(unit,plate,side,actions){
  return actions.filter(({type,id,plate:source})=>{
    if(type==='emote')return false
    if(!plate||id==='idle')return true
    // A right crystal exists on Legend, but only the left shield has a score.
    if(plate==='N'&&side==='R')return unit==='destiny'&&id==='dualSolidus'
    if(plate==='L'&&side&&unit!=='legend'){
      const gun=id==='rifle'||id==='stowed'||id==='holster'
      if(gun?side==='L':side==='R')return false
    }
    if(plate==='M'&&side==='L'&&id==='single')return false
    if('EF'.includes(plate)){
      if(side==='L'&&['rifle','single'].includes(id))return false
      if(side==='R'&&['aegis','guard','solidus','grapple'].includes(id))return false
      if(id==='rifle'||id==='guard')return true
    }
    return source===plate||additional[unit][plate]?.includes(id)||flight.has(id)&&'ABCDGHIJO'.includes(plate)
  })
}

export function kitGroups(unit,tr){
  const destiny=unit==='destiny'
  return [
    [tr('Body','機身'),destiny?'ABCK':'ABC'],
    [tr('Arms & legs','四肢'),'DEFGH'],
    [unit==='legend'?tr('Backpack','背包'):tr('Backpack & wings','背包及機翼'),destiny?'IO':unit==='legend'?'I':'IJO'],
    [tr('Armament','武裝'),destiny?'JLMN':unit==='legend'?'JKLMNO':'KLMN']
  ]
}

export function pairedPlate(unit,plate){
  if(!plate)return false
  if(plate==='N')return unit!=='infinite-justice'
  if(plate==='M')return unit!=='destiny'
  if(plate==='L')return unit!=='legend'
  return 'DEFGHJKO'.includes(plate)
}

export function kitRoute(unit,params,actions){
  const raw=params.get('plate')||''
  const plate=/^[A-O]$/.test(raw)?raw:''
  const shot=kitShot(unit,plate)
  const wanted=params.get('mode')||params.get('clip')
  const sideParam=params.get('side')
  const both=plate==='N'&&wanted==='dualSolidus'&&unit==='destiny'
  let side=both?'':shot.side
  if(pairedPlate(unit,plate)){
    if(/^[LR]$/.test(sideParam))side=sideParam
    else if(wanted&&!kitModes(unit,plate,side,actions).some(a=>a.id===wanted)){
      if(kitModes(unit,plate,'R',actions).some(a=>a.id===wanted))side='R'
    }
  }
  const modes=kitModes(unit,plate,side,actions)
  const id=defaultMode(unit,plate,side,modes,wanted)
  return {plate,side,id,fallback:raw!==plate||Boolean(wanted&&wanted!==id)||Boolean(sideParam&&sideParam!==side)}
}

export function defaultMode(unit,plate,side,modes,wanted){
  if(modes.some(a=>a.id===wanted))return wanted
  if(plate==='N'&&side==='R'&&unit==='destiny')return 'dualSolidus'
  const {id}=kitShot(unit,plate,side)
  return modes.some(a=>a.id===id)?id:'idle'
}

export const triangleCount=rows=>rows.reduce((sum,row)=>sum+row.tris,0)
export const pageSize=24

function normalize(text){
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'')
}

export function searchParts(rows,query,plateName,jointName=()=>''){
  if(/^[A-O]$/i.test(query.trim()))return rows.filter(row=>row.plate===query.trim().toUpperCase())
  const terms=query.trim().split(/\s+/).map(normalize).filter(Boolean)
  if(!terms.length)return rows
  const titles=new Map(),joints=new Map()
  return rows.filter(row=>{
    if(!titles.has(row.plate))titles.set(row.plate,plateName(row.plate))
    if(!joints.has(row.joint))joints.set(row.joint,jointName(row.joint))
    const text=normalize([row.id,row.label,row.joint,row.family,row.familyLabel,titles.get(row.plate),joints.get(row.joint)].join(' '))
    return terms.every(t=>text.includes(t)||t===row.plate.toLowerCase())
  })
}

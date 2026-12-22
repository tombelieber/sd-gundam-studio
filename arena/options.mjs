import {parseHello,protocol} from './network-wire.mjs'
import {validRoom,isPublicRoom} from './network-admission.mjs'

export function getInvitation(url){
  // New links keep private room IDs out of HTTP. Existing query links still work.
  const link=new URL(url)
  const id=new URLSearchParams(link.hash.slice(1)).get('room')??link.searchParams.get('room')
  return !isPublicRoom(id)&&validRoom(id)?id:null
}
export const cleanName=s=>parseHello([protocol,0,s])?.name||'Pilot'
const inList=(value,list)=>list.includes(value)?value:list[0]
const inRange=(value,min,max,fallback)=>Number.isFinite(value)?Math.max(min,Math.min(value,max)):fallback
export function readOptions(data,name,reduced=false){
  return {
    name:cleanName(data?.name||name),role:inList(data?.role,[0,1,2]),
    mode:inList(data?.mode,['pvp','flight','deck','relay','clash']),
    modeVer:data?.modeVer===2?2:2,
    relay:data?.clash!==true&&data?.relay===true,
    ...(data?.clash===true&&{clash:true}),
    quality:inList(data?.quality,['auto','2','1','0']),
    fpsCap:inList(String(data?.fpsCap??'auto'),['auto','60','120']),
    ios120:inList(String(data?.ios120??'auto'),['auto','on','off']),
    weather:inList(data?.weather,['auto','sun','storm','sunset','night']),
    volume:inRange(data?.volume,0,1,.6),sensitivity:inRange(data?.sensitivity,.2,4,1),
    autoLock:data?.autoLock!==false,
    reduced:typeof data?.reduced==='boolean'?data.reduced:reduced,
    muted:data?.muted===true,markers:data?.markers!==false,hints:data?.hints!==false,diagnostics:data?.diagnostics===true
  }
}
export function preferences(){
  let data
  try{data=JSON.parse(localStorage.pilotOptions)}catch{}
  // Migrate unversioned saved default ('flight') once to the new Open-World PvP default.
  if(data&&data.modeVer!==2&&data.mode==='flight')data={...data,mode:'pvp',modeVer:2}
  const value=readOptions(data,'Pilot '+(1000+Math.floor(Math.random()*9000)),matchMedia('(prefers-reduced-motion: reduce)').matches)
  function save(){
    try{localStorage.pilotOptions=JSON.stringify(value)}catch{}
  }
  save()
  return {value,save}
}

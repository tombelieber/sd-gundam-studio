import { arsenal } from './arsenal.mjs'

const clamp=x=>Math.max(0,Math.min(1,x))
const ease=x=>{const t=clamp(x);return t*t*(3-2*t)}
const lerp=(a,b,t)=>a+(b-a)*t
// Wind-up / contact / travel / return on the Studio clock. The server
// determines the instant of contact. Visual recovery may yield to a new action.
const cues={
  cut:['Rose',.32,.994,1.35,1.55,.18],
  back:['Rose',1.60,2.218,2.59,2.93,.18],
  finish:['Rose',1.73,2.275,2.74,3.57,.54],
  rifleR:['Crosslight',.64,1.176,1.42,1.84,.223],
  rifleL:['Crosslight',2.12,2.625,2.944,3.43,.223],
  link:['Arrival',5.83,6.018,6.35,6.69,.53],
  drones:['Aurora',.57,2.957,3.44,5.48,.91],
  salvo:['Aurora',.57,2.957,3.44,5.48,.75],
  rails:['Corona',1.74,2.423,3.02,3.82,.48],
  beam:['Corona',1.76,2.429,3.22,3.82,.75],
  all:['Corona',.83,2.387,3.51,4.79,.465],
  rescue:['Rescue',0,1.21,1.55,2.32,.83]
}

function cueName(e,weapon,studio){
  if(weapon===1)return e.combo===3?'finish':e.combo===2?'back':'cut'
  if(e.type==='heal')return 'rescue'
  // Studio remaps single-hand shots in weaponBlend. Direct players need
  // the authored offhand window, including its slide and socket travel.
  if(!studio&&weapon===10)return 'rifleL'
  if(weapon===2||weapon>8)return weapon===2&&e.hand===2?'rifleL':'rifleR'
  return ['salvo','all','link','drones','rails','beam'][weapon-3]
}
export const contactTime=key=>cues[key][2]

function cueTime(key,weapon,time,studio,stopped=false){
  const [clip,a,b,c,d,length]=cues[key]
  const delay=arsenal[weapon].windup
  const v=clamp(time/length)
  const pos=time<0?lerp(a,b,ease(1+time/(delay||1))):
    v<.4?lerp(b,c,v/.4):lerp(c,d,(v-.4)/.6)
  const commit=time<0?clamp(1+time/(delay||1)):1-ease((v-.62)/.38)
  // Keep `time` (3D rig pose clock) monotonic and tightly bounded to the ready stance
  // so linked barrels never split and wings never retract/re-launch mid-fire.
  // Drive Studio volumetric beam shaders with monotonic `beamTime` across the full exposure.
  let track=pos
  let beamTrack=pos
  if(studio&&time>=0){
    if(key==='link'){
      track=lerp(b,b+.085,v)
      beamTrack=lerp(b,Math.min(d,b+.58),v)
    }
    if(key==='cut')track=beamTrack=lerp(b,1.344,v)
    if(key==='back')track=beamTrack=lerp(b,2.50,v)
    if(key==='drones'||key==='salvo'){
      track=lerp(b,b+.28,v)
      beamTrack=lerp(b,c,v)
    }
    if(key==='all'){
      track=lerp(b,b+.28,v)
      beamTrack=lerp(b,c,v)
    }
    // Advance rails through Corona's extended firing window (b..c) so electromagnetic
    // railOptics lightning arcs, white-hot slug, and Mach vapour play in full without folding.
    if(key==='rails')track=beamTrack=lerp(b,c,v)
    if(key==='beam'){
      track=lerp(b,b+.28,v)
      beamTrack=lerp(b,lerp(c,d,.58),v)
    }
  }
  return {key,clip,time:track,beamTime:beamTrack,contact:b,commit,weapon,elapsed:time,progress:v,weight:1-ease((v-.69)/.31),stopped}
}

export function gestures(studio=true){
  let key,weapon,age,stop=0,hit=0,rattle=0,side=1,pulse=0,spawn=-1
  let launched=false,preview=0
  function reset(){
    key=null;stop=hit=rattle=pulse=0;spawn=-1;launched=false;preview=0
  }
  function event(e,p,players,reduced){
    if(e.type==='hit'){
      if(e.target===p.id){
        const from=players[e.id]
        const x=from?(from.x-p.x)*Math.cos(p.yaw)+(from.z-p.z)*Math.sin(p.yaw):0
        side=Math.abs(x)<.3?(e.id%2===0?1:-1):Math.sign(x)
        hit=e.blocked?.18:Math.min(1,.14+(e.amount||30)/138)
        rattle=0
        if(e.blocked)pulse=1
      }
      if(!reduced&&(e.id===p.id||e.target===p.id)){
        // Freeze just the local contact poses. Physics, players, timers,
        // the network clock and input keep advancing through the impact.
        stop=Math.max(stop,e.weapon===1?(e.combo===3?.065:.038):e.weapon===4?.034:
          e.weapon===7||e.weapon===8?.024:0)
      }
      return
    }
    if(e.type==='kill'){
      if(!reduced&&e.id===p.id&&e.target!==p.id){
        stop=Math.max(stop,.055)
      }
      return
    }
    if(e.id!==p.id)return
    if(e.type==='spawn'){reset();spawn=0;return}
    if(e.type==='guard'){
      if(!preview||weapon!==e.guard+8)key=null
      pulse=.52
      return
    }
    if(e.type==='lower'&&preview===e.seq){key=null;preview=0;return}
    if(!['shot','slash','burst','missile','dragoon','prime','heal'].includes(e.type))return
    weapon=e.weapon??({shot:p.weapon,slash:1,burst:4,missile:3,dragoon:6,heal:3}[e.type])??p.weapon
    key=cueName(e,weapon,studio)
    preview=e.preview?e.seq:0
    launched=e.type!=='prime'
    age=launched?0:-arsenal[weapon].windup
    spawn=-1
  }
  function sample(p){
    const act=key?cueTime(key,weapon,age,studio,stop>0):null
    const impact=hit*Math.exp(-13*rattle)*Math.sin(rattle*39)
    return {act,impact,side,pulse,hit:hit*Math.exp(-21*rattle),spawn,stopped:stop>0}
  }
  function tick(p,dt){
    pulse=Math.max(0,pulse-dt*5.5)
    rattle+=dt
    if(spawn>=0){
      if(p.dashing||(spawn+=dt)>.84)spawn=-1
    }
    const delay=Math.min(dt,stop)
    stop-=delay
    if(!key)return
    if(p.stow||(!launched&&p.guard)){key=null;return}
    age+=dt-delay
    if(!launched){
      // A delayed server frame must not produce a false discharge.
      // A local prime may outlive its clip while the packet travels.
      // Keep it short of the exact zero used by the rig's release flag.
      age=Math.min(age,preview?-.009:0)
      if(p.weapon!==weapon)key=null
    }else if(age>=cues[key][5])key=null
  }
  return {tick,sample,event,reset}
}

// Keep the Studio on the Arena's sample clock without starting a match mixer,
// its wind bed, or the map simulation. Cues are addressed in clip seconds.
import {sampleRate,synthCached} from '../arena/audio-patches.mjs'
import {motionSamples,motionPatch,scheduleMotion} from './motion-audio.js'
import {validRate} from './transport.js'
import {firingAudio} from './firing-audio.js'
import {softStop} from '../arena/audio-headroom.mjs'

function score(unit){
 const justice=unit==='infinite-justice', legend=unit==='legend'
 const pitch=justice ? 1.08 : legend ? .92 : 1
 // [patch, gain, rate, initial pan offset, sweep, start delay]
 return {
  beam:[[legend?'remoteGun':'shot',1,pitch,-.11,.15,0]],
  gun:[['repeater',.68,pitch*1.44,-.12,0,0]],
  slash:[[justice?'slash':legend?'backhand':'scythe',1,pitch,-.56,1.14,0],
         ['airfoil',.43,pitch*.96,.37,-.39,.067]],
  jet:[[justice?'lift':'dash',.77,pitch,-.19,-.23,0],
       ['inertial',.55,pitch*1.08,.19,.26,.027]],
  deploy:[['equip',.88,pitch,-.12,0,0],['equip',.54,pitch*.67,.17,0,.082]],
  guard:[['guard',.95,pitch,.13,0,0],['shield',.43,pitch*1.22,-.10,0,.092]],
  burst:[[legend?'burst':justice?'rails':'core',1.08,pitch,0,0,0],
         [legend?'remoteGun':'inertial',.53,pitch*.91,-.41,-.22,.04],
         [legend?'remoteGun':'airfoil',.52,pitch*1.15,.37,.24,.088]]
 }
}

const clamp=x=>Math.max(-1,Math.min(1,x))
const maxVoices=12

export function audio(unit,panFor,host){
 host??=globalThis
 const cues=score(unit),buffers=new Map(),voices=new Set(),fire=firingAudio(unit)
 // Deferred mode resolves the actual emitter after the clip animates all pivots.
 const events=Array.from({length:32},()=>({type:'',at:0,marker:null,layers:null,fire:false,motion:null,duration:0,elapsed:0}))
 const moving=Array(maxVoices).fill(null)
 const tuning=unit==='infinite-justice'?1.082:unit==='legend'?.916:1
 let recover=false,primed=false
 let following=0,count=0,next=0,defer=false,rateScale=1
 const pending=[...new Set([...fire.recipes.keys(),...Object.values(cues).flat().map(layer=>layer[0]),...motionSamples.keys()])]
 const doc=host.document
 let ctx,bus,disposed=false,muted=false,previous=-1,current=-1,task
 const idle=host.requestIdleCallback && host.cancelIdleCallback

 function buffer(name){
  if(!buffers.has(name)){
   const data=fire.recipes.get(name)?.()??motionSamples.get(name)?.()??synthCached(name)
   const pcm=ctx.createBuffer(1,data.length,sampleRate)
   pcm.getChannelData(0).set(data)
   buffers.set(name,pcm)
  }
  return buffers.get(name)
 }
 function prepare(deadline){
  task=undefined
  if(disposed||muted||doc?.hidden||!pending.length)return
  if(!deadline||deadline.timeRemaining()>10||deadline.didTimeout)buffer(pending.shift())
  queue()
 }
 function queue(){
  if(task!=null||!pending.length||disposed||muted||doc?.hidden)return
  task=idle?host.requestIdleCallback(prepare,{timeout:480}):setTimeout(prepare,85)
 }
 async function unlock(){
  if(disposed||muted||doc?.hidden)return false
  try{
   if(!ctx){
    const Audio=host.AudioContext??host.webkitAudioContext
    if(!Audio)return false
    ctx=new Audio({latencyHint:'interactive'})
    bus=softStop(ctx,ctx.destination)
    doc?.addEventListener('visibilitychange',visibility)
   }
   if(ctx.state!=='running')await ctx.resume()
   if(disposed||muted||doc?.hidden)return false
   queue()
   return ctx.state==='running'
  }catch{
   if(!bus&&ctx){
    ctx.close().catch(()=>{})
    ctx=null
   }
   return false
  }
 }
 function stop(){
  previous=current=-1
  primed=recover=false
  count=next=0
  if(!ctx||!voices.size)return
  const now=ctx.currentTime
  for(const voice of voices){
   if(voice.patch){
    const gain=voice.level.gain
    if(gain.cancelAndHoldAtTime)gain.cancelAndHoldAtTime(now)
    else gain.cancelScheduledValues(now)
    moving[voice.slot]=null
   }
   voice.level.gain.setTargetAtTime(0,now,.003)
   voice.source.stop(now+.016)
  }
  following=0
  voices.clear()
 }
 function visibility(){
  if(doc.hidden)stop()
  else queue()
 }
 function mute(value){
  muted=!!value
  if(muted)stop()
  else if(ctx)queue()
 }
 function begin(from,to,deferred=false){
  defer=deferred
  count=next=0
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to<from){
   stop()
   return
  }
  // A scrub or a stopped transport releases everything. Only a resumed
  // forward frame may rejoin an already active motor, at its current phase.
  const jump=current>=0&&Math.abs(from-current)>1e-6
  if(jump&&following)stop()
  recover=jump||!primed
  if(to>from)primed=!muted&&!doc?.hidden&&ctx?.state==='running'
  previous=from
  current=to
 }
 function speed(value){
  if(!validRate(value))return
  rateScale=value
  for(const v of voices){
   if(v.firing)v.source.playbackRate.value=v.rate*rateScale
   else if(v.patch&&v.speed!==value)scheduleMotion(v,ctx.currentTime,value)
  }
 }
 function follow(){
  const now=ctx.currentTime
  for(let i=0;i<moving.length;i++){
   const v=moving[i]
   if(!v||!v.pan)continue
   const x=panFor?.(v.type,v.marker,v.at)
   if(!Number.isFinite(x))continue
   const center=.76*clamp(x)
   if(Math.abs(v.center-center)<.002)continue
   v.center=center
   v.pan.setTargetAtTime(center,now,.013)
  }
 }
 function travel(e,center,now){
  if(voices.size>=maxVoices)return
  const slot=moving.indexOf(null)
  const patch=e.motion,marker=e.marker,at=e.at,type=e.type
  const source=ctx.createBufferSource(),level=ctx.createGain(),stereo=ctx.createStereoPanner?.()
  source.buffer=buffer(patch.name)
  source.loop=true
  level.gain.value=0
  source.connect(level)
  if(stereo){
   stereo.pan.setValueAtTime(center,now)
   level.connect(stereo).connect(bus)
  }else level.connect(bus)
  // Slightly separate paired activators and repeated wrist cycles in pitch.
  const rate=tuning*patch.rate*(1+.014*Math.sin(at*29)+(marker?.endsWith('L')?.018:0))
  const v={source,level,pan:stereo?.pan,center,rate,slot,patch,type,marker,at,
   start:now,speed:rateScale,progress:e.elapsed/e.duration,duration:e.duration,armed:false}
  moving[slot]=v;following++
  voices.add(v)
  source.onended=()=>{
   source.disconnect()
   level.disconnect()
   stereo?.disconnect()
   if(moving[slot]===v){moving[slot]=null;following--}
   voices.delete(v)
  }
  source.start(now)
  scheduleMotion(v,now,rateScale)
 }
 function play([name,gain,rate,pan,sweep,delay],center,now,firing){
  if(voices.size>=maxVoices)return
  const pcm=buffer(name)
  const source=ctx.createBufferSource(),level=ctx.createGain()
  source.buffer=pcm
  source.playbackRate.value=firing?rate*rateScale:rate
  level.gain.value=gain
  source.connect(level)
  const stereo=ctx.createStereoPanner?.()
  const at=now+delay
  if(stereo){
   stereo.pan.setValueAtTime(clamp(center+pan),at)
   if(sweep)stereo.pan.linearRampToValueAtTime(clamp(center+pan+sweep),at+pcm.duration/source.playbackRate.value*.61)
   level.connect(stereo).connect(bus)
  }else level.connect(bus)
  const voice={source,level,firing,rate}
  voices.add(voice)
  source.onended=()=>{
   source.disconnect()
   level.disconnect()
   stereo?.disconnect()
   voices.delete(voice)
  }
  source.start(at)
 }
 function sound(type,at,marker,mode,duration){
  // Each trigger belongs to (previous, current]. A cue at zero belongs to
  // the first forward step. Pausing on a key and repeated scrubs stay silent.
  if(previous<0||current<=previous||!Number.isFinite(at)||at>current)return
  const rejoin=at<=previous&&!(at===0&&previous===0)
  if(rejoin&&(!recover||!(at+duration>current+.012)))return
  if(disposed||muted||doc?.hidden||ctx?.state!=='running'||count===events.length)return
  const selected=fire.resolve(type,marker,mode)
  const motion=motionPatch(type,mode,duration)
  if(!motion&&(rejoin||!selected&&!Object.hasOwn(cues,type)))return
  for(let i=0;i<count;i++){
   const other=events[i]
   if(other.type===type&&other.at===at&&other.marker===marker)return
  }
  const e=events[count++]
  e.type=type;e.at=at;e.marker=marker
  e.layers=selected||cues[type]
  e.fire=!!selected;e.motion=motion;e.duration=duration;e.elapsed=rejoin?current-at:0
  if(!defer)flush()
 }
 function flush(){
  if(following)follow()
  if(next>=count||ctx?.state!=='running')return
  // Resolve every cached sample before reading the clock, so even a cold
  // simultaneous volley uses the same release instant across both channels.
  for(let i=next;i<count;i++){
   const e=events[i]
   if(e.motion)buffer(e.motion.name)
   else for(const layer of e.layers)buffer(layer[0])
  }
  const now=ctx.currentTime
  for(;next<count;next++){
   const e=events[next]
   const x=panFor?.(e.type,e.marker,e.at)
   const center=Number.isFinite(x)?clamp(x)*.76:0
   if(e.motion)travel(e,center,now)
   else for(const layer of e.layers)play(layer,center,now,e.fire)
  }
 }
 function dispose(){
  if(disposed)return
  disposed=true
  stop()
  if(task!=null){
   if(idle)host.cancelIdleCallback(task)
   else clearTimeout(task)
  }
  doc?.removeEventListener('visibilitychange',visibility)
  ctx?.close().catch(()=>{})
  buffers.clear()
  ctx=bus=null
 }
 return {unlock,mute,begin,sound,flush,speed,stop,dispose}
}

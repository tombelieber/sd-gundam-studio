import assert from 'node:assert/strict'
import test from 'node:test'
import {audio} from './audio.js'
import {firingAudio} from './firing-audio.js'
import {sampleRate} from '../arena/audio-patches.mjs'
import {peakLimit,shoulder} from '../arena/audio-headroom.mjs'

// Keep the actual synth, buffer contents, mixer graph and limiter. Mock only
// the Web Audio device clock, graph nodes and lifetime callbacks.
function device(t){
 const starts=[],jobs=new Set()
 let time=0,buffers=0,peakVoices=0
 const active=new Set()
 const param=()=>({setTargetAtTime(){},setValueAtTime(v){this.value=v},linearRampToValueAtTime(){}})
 class Node {
  connect(to){this.to=to;return to}
  disconnect(){this.to=null}
 }
 class Context {
  state='running'
  destination=new Node()
  get currentTime(){return time}
  createGain(){return Object.assign(new Node(),{gain:param()})}
  createWaveShaper(){return new Node()}
  createStereoPanner(){return Object.assign(new Node(),{pan:param()})}
  createBuffer(channels,length,hz){
   assert.equal(channels,1)
   assert.equal(hz,sampleRate)
   buffers++
   const pcm=new Float32Array(length)
   return {getChannelData:()=>pcm,duration:length/hz}
  }
  createBufferSource(){
   return Object.assign(new Node(),{
    playbackRate:param(),
    start(at){
     this.end=at+this.buffer.duration/this.playbackRate.value
     active.add(this)
     peakVoices=Math.max(peakVoices,active.size)
     starts.push({source:this,pan:this.to.to.pan.value,gain:this.to.gain.value,at,
      preamp:this.to.to.to.gain.value,pcm:this.buffer.getChannelData(0),rate:this.playbackRate.value})
    },
    stop(){this.onended();active.delete(this)}
   })
  }
  async close(){this.state='closed'}
 }
 const replace=(key,value)=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,key)
  Object.defineProperty(globalThis,key,{value,configurable:true})
  t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]})
 }
 replace('document',new EventTarget())
 replace('AudioContext',Context)
 replace('requestIdleCallback',fn=>{jobs.add(fn);return fn})
 replace('cancelIdleCallback',fn=>jobs.delete(fn))
 function advance(to){
  time=to
  for(const source of active)if(time>=source.end)source.stop()
 }
 function warm(){
  for(const fn of jobs){jobs.delete(fn);fn({timeRemaining:()=>30})}
 }
 return {starts,advance,warm,active,jobs,get buffers(){return buffers},get peakVoices(){return peakVoices}}
}

test('charge, ignition and decay are finite, bounded and cached in mono at the SF sample rate',()=>{
 for(const unit of ['destiny','infinite-justice','legend']){
  const {recipes}=firingAudio(unit)
  let bytes=0
  for(const [name,render] of recipes){
   const data=render()
   bytes+=data.byteLength
   assert.equal(Math.abs(data[0]),0)
   assert.equal(Math.abs(data.at(-1)),0)
   assert.ok(data.every(x=>Math.abs(x)<1))
   const onset=data.findIndex(x=>Math.abs(x)>.03)
   assert.ok(onset>=0&&onset<sampleRate*(name.endsWith('Wind') ? .005 : .001),name)
  }
  assert.ok(bytes<600*1024)
 }
})

for(const value of [.125,.25,.5,.75,1,1.5,2])test('the 42-frame cannon charge ends at release at '+value+'×',async t=>{
 const d=device(t),s=audio('destiny')
 t.after(()=>s.dispose())
 await s.unlock()
 d.warm()
 s.speed(2)
 s.speed(value)
 s.begin(2.29,2.3,true)
 s.sound('charge',2.3,'CannonTip')
 s.flush()
 const voice=d.starts[0]
 assert.equal(voice.pcm.length/sampleRate/voice.rate,.7/value)
 d.advance(.012)
 s.speed(1)
 assert.equal(voice.source.playbackRate.value,1)
 s.speed(value)
 assert.equal(voice.source.playbackRate.value,value)
 s.begin(2.99,3,true)
 s.sound('burst',3,'CannonTip')
 s.flush()
 assert.equal(d.starts.length,2)
 s.speed(2)
 assert.equal(d.starts[1].source.playbackRate.value,2)
})

test('paired white barrels resolve pan after the pose with one clock and distinct detuning',async t=>{
 const d=device(t)
 let x=-.6
 const s=audio('infinite-justice',(_,marker)=>marker==='CannonTipL'?x:-x)
 t.after(()=>s.dispose())
 await s.unlock()
 d.warm()
 const warmed=d.buffers
 d.advance(9)
 s.begin(2.31,2.32,true)
 for(const side of 'LRL')s.sound('beam',2.2+7/60,'CannonTip'+side)
 assert.equal(d.starts.length,0)
 x=.6
 s.flush();s.flush()
 assert.equal(d.starts.length,2)
 const [l,r]=d.starts
 assert.ok(l.pan>0&&r.pan<0)
 assert.equal(l.at,9);assert.equal(r.at,9)
 assert.notEqual(l.rate,r.rate)
 assert.equal(l.pcm,r.pcm)
 assert.equal(d.buffers,warmed)
})

test('mute, pause, reverse, hidden and scrub frames cannot release a pending shot',async t=>{
 const d=device(t),s=audio('destiny')
 t.after(()=>s.dispose())
 const fire=()=>s.sound('beam',1,'RifleTip')
 s.begin(.99,1);fire()
 await s.unlock()
 for(const [a,b] of [[-1,1.5],[1.1,.9],[1,1],[1,1.1],[.94,.96]]){
  s.begin(a,b,true);fire();s.flush()
 }
 s.begin(.99,1,true);fire();s.mute(true);s.flush()
 assert.equal(d.starts.length,0)
 s.mute(false)
 document.hidden=true;document.dispatchEvent(new Event('visibilitychange'))
 s.begin(.99,1);fire()
 assert.equal(d.starts.length,0)
 document.hidden=false;document.dispatchEvent(new Event('visibilitychange'))
 s.begin(.99,1);fire();fire()
 assert.equal(d.starts.length,1)
 s.begin(-1,.91)
 assert.equal(d.active.size,0)
 s.dispose()
 assert.equal(d.jobs.size,0)
})

test('rapid pulses and a ten-pod salvo respect the voice budget and retain stereo headroom',async t=>{
 const d=device(t),s=audio('legend',(_,key)=>Number(key.match(/\d/)[0])%2?-.7:.7)
 t.after(()=>s.dispose())
 await s.unlock()
 d.warm()
 for(let i=0;i<4;i++){
  d.advance(i*.063)
  s.begin(Math.max(0,i*.063-.01),i*.063+.01,true)
  for(const p of [2+2*i,3+2*i])s.sound('beam',i*.063,'Vent'+p+'L')
  s.flush()
 }
 d.advance(.6)
 s.begin(.58,.6,true)
 for(let p=0;p<10;p++)s.sound('burst',.6,p<2?'Tip'+p:'Vent'+p+'L')
 s.flush()
 assert.equal(d.starts.length,18)
 const banks=d.starts.slice(8)
 let peak=0,power=0
 for(let i=0;i<sampleRate*.8;i++){
  let l=0,r=0
  for(const v of banks){
   const phase=(v.pan+1)*Math.PI/4
   const x=(v.pcm[Math.floor(i*v.rate)]||0)*v.gain
   l+=x*Math.cos(phase);r+=x*Math.sin(phase)
  }
  peak=Math.max(peak,Math.abs(l),Math.abs(r))
  power+=l*l+r*r
 }
 assert.ok(peak*banks[0].preamp<1,'no input clipping before wave shaper')
 assert.ok(shoulder(peak)<peakLimit)
 assert.ok(power>100)
 s.begin(.62,.66,true)
 for(let i=0;i<22;i++)s.sound('beam',.63+i*.001,'Tip1')
 s.flush()
 assert.equal(d.peakVoices,12)
 d.advance(2)
 assert.equal(d.active.size,0)
})

test('right and left palm impulses follow their sockets and the four CIWS origins stay separate',async t=>{
 const d=device(t)
 const pan=(_,marker)=>marker.endsWith('L') ? .46 : -.46
 const palm=audio('destiny',pan)
 await palm.unlock()
 d.warm()
 for(const [at,marker] of [[1.5,'PalmaR'],[1.5+40/60,'PalmaL']]){
  d.advance(at)
  palm.begin(at-.01,at,true)
  palm.sound('beam',at,marker)
  palm.flush()
 }
 assert.equal(d.starts.length,2)
 assert.ok(d.starts[0].pan<0&&d.starts[1].pan>0)
 assert.equal(d.starts[0].pcm,d.starts[1].pcm)
 assert.notEqual(d.starts[0].rate,d.starts[1].rate)
 palm.dispose()
 const guns=audio('infinite-justice',pan)
 await guns.unlock()
 d.warm()
 for(let i=0;i<18;i++){
  const at=3+i/15
  d.advance(at)
  guns.begin(at-.01,at,true)
  for(const outlet of ['VulcanL','VulcanR','VulcanLowerL','VulcanLowerR']){
   guns.sound('gun',at,outlet)
  }
  guns.flush()
 }
 assert.equal(d.starts.length,74)
 assert.ok(d.peakVoices<=8)
 guns.dispose()
})

test('the six mounted chambers hold 38-frame pressure and release for 122 frames',async t=>{
 const d=device(t),s=audio('legend')
 await s.unlock()
 d.warm()
 const count=d.buffers
 for(const [type,when] of [['charge',1.5-38/60],['burst',1.5]]){
  d.advance(when)
  s.begin(when-.01,when,true)
  for(let i=2;i<8;i++)s.sound(type,when,'Vent'+i+(i%2?'R':'L'),'rack')
  s.flush()
 }
 assert.equal(d.starts.length,12)
 assert.equal(d.buffers,count)
 assert.ok(d.starts.slice(0,6).every(v=>v.pcm.length===38*sampleRate/60))
 const launch=d.starts.slice(6)
 assert.equal(new Set(launch.map(v=>v.rate)).size,6)
 for(const v of launch){
  assert.equal(v.at,1.5)
  assert.ok(Math.abs(v.pcm.length/sampleRate/v.rate-122/60)<1/60)
 }
 const rms=a=>Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)/a.length)
 const wave=launch[0].pcm
 assert.ok(rms(wave.subarray(sampleRate,1.5*sampleRate))>.03)
 assert.ok(rms(wave.subarray(-.2*sampleRate))<rms(wave.subarray(0,.2*sampleRate))*.45)
 s.dispose()
})

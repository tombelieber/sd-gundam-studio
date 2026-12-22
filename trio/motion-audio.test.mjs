import assert from 'node:assert/strict'
import test from 'node:test'
import {sampleRate} from '../arena/audio-patches.mjs'
import {audio} from './audio.js'
import {motionPatch,motionSamples} from './motion-audio.js'

function harness(t){
 const sources=[],buffers=[],jobs=new Set()
 class Param {
  points=[]
  setValueAtTime(value,at){this.points.push([at,value])}
  linearRampToValueAtTime(value,at){this.points.push([at,value])}
  setTargetAtTime(value,at){this.points.push([at,value])}
  cancelScheduledValues(at){this.points=this.points.filter(p=>p[0]<at)}
 }
 class Node {
  connect(to){this.next=to;return to}
  disconnect(){this.next=null}
 }
 const ctx={
  currentTime:0,state:'running',destination:new Node(),close:async()=>{},
  createGain:()=>Object.assign(new Node(),{gain:new Param()}),
  createStereoPanner:()=>Object.assign(new Node(),{pan:new Param()}),
  createWaveShaper:()=>new Node(),
  createBuffer(ch,n,hz){
   const data=new Float32Array(n)
   buffers.push(data)
   return {duration:n/hz,getChannelData:()=>data}
  },
  createBufferSource(){
   const source=Object.assign(new Node(),{
    playbackRate:new Param(),
    start(at){this.startTime=at;sources.push(this)},
    stop(at){this.endTime=at}
   })
   return source
  }
 }
 const host={
  AudioContext:class {constructor(){return ctx}},
  requestIdleCallback(fn){jobs.add(fn);return fn},
  cancelIdleCallback(fn){jobs.delete(fn)}
 }
 const camera={x:0}
 const sound=audio('legend',()=>camera.x,host)
 t.after(()=>sound.dispose())
 function warm(){
  for(const fn of jobs){jobs.delete(fn);fn({timeRemaining:()=>25})}
 }
 return {ctx,camera,sources,buffers,sound,warm}
}

test('mono motion cycles have a fixed memory budget and a continuous filtered wrap',()=>{
 let bytes=0
 for(const [key,make] of motionSamples){
  const a=make()
  assert.equal(a.length,sampleRate)
  assert.ok(a.every(x=>Math.abs(x)<1))
  const rms=Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)/a.length)
  assert.ok(Math.abs(rms-.2)<1e-6,key)
  const steps=a.slice(1).map((v,i)=>Math.abs(v-a[i])).sort()
  assert.ok(Math.abs(a[0]-a.at(-1))<steps[Math.floor(.999*steps.length)],key)
  assert.deepEqual(a,make())
  bytes+=a.byteLength
 }
 assert.ok(bytes<=768000)
})

test('every motif resolves to a cached patch with a quiet entry and exit',()=>{
 const families={field:'shield blade wings',signal:'heal ultimate gg',servo:'snap sweep settle raise hinge cable',thrust:'cruise burn brake trim'}
 for(const [type,modes] of Object.entries(families))for(const mode of modes.split(' ')){
  const patch=motionPatch(type,mode,1)
  assert.ok(motionSamples.has(patch.name))
  assert.equal(patch.shape[0][1],0)
  assert.equal(patch.shape.at(-1)[1],0)
  assert.equal(patch.shape.at(-1)[0],1)
  assert.ok(patch.shape.every(([x,g,p],i)=>p>0&&g>=0&&(!i||x>patch.shape[i-1][0])))
 }
 for(const value of [0,-1,Infinity,NaN,undefined])assert.equal(motionPatch('field','blade',value),undefined)
 assert.equal(motionPatch('field','rack',1),undefined)
})

test('track a powered blade through its swing without retriggering or recaching',async t=>{
 const {ctx,camera,sources,buffers,sound,warm}=harness(t)
 await sound.unlock()
 warm()
 const count=buffers.length
 ctx.currentTime=9
 sound.begin(.99,1,true)
 for(let i=0;i<2;i++)sound.sound('field',1,'SaberTipR','blade',4)
 camera.x=-2
 sound.flush()
 const [voice]=sources,pan=voice.next.next.pan
 assert.equal(voice.loop,true)
 assert.equal(voice.endTime,13)
 assert.deepEqual(pan.points,[[9,-.76]])
 ctx.currentTime=10
 sound.begin(1,2,true)
 camera.x=.5
 sound.flush()
 assert.deepEqual(pan.points.at(-1),[10,.38])
 sound.flush()
 assert.equal(pan.points.length,2)
 assert.equal(buffers.length,count)
 assert.equal(sources.length,1)
 voice.onended()
 camera.x=-.4
 sound.flush()
 assert.equal(pan.points.length,2)
})

test('changing speed preserves motion phase, mute holds then releases the motor and a stale end cannot steal its slot',async t=>{
 const {ctx,sources,sound,camera}=harness(t)
 await sound.unlock()
 function play(){
  sound.begin(0,.1)
  sound.sound('thrust',0,'JetL','cruise',4)
 }
 play()
 ctx.currentTime=1
 sound.speed(.5)
 const old=sources[0]
 assert.equal(old.endTime,7)
 ctx.currentTime=3
 sound.speed(2)
 assert.equal(old.endTime,4)
 assert.deepEqual(old.next.gain.points.at(-1),[4,0])
 sound.mute(true)
 assert.equal(old.endTime,3.016)
 play()
 assert.equal(sources.length,1)
 sound.mute(false)
 play()
 old.onended()
 camera.x=.75
 sound.flush()
 assert.equal(sources.length,2)
 assert.equal(sources[1].endTime,5)
 assert.ok(sources[1].next.next.pan.points.at(-1)[1]>.5)
 sound.begin(-1,1,true)
 assert.equal(sources[1].endTime,3.016)
})

test('new voices respect the combined twelve-source budget',async t=>{
 const {sound,sources}=harness(t)
 await sound.unlock()
 sound.begin(0,.2,true)
 sound.sound('beam',.1,'RifleTip')
 for(let i=0;i<16;i++)sound.sound('servo',.1,'Arm'+i,'settle',.58)
 sound.flush()
 assert.equal(sources.length,12)
 assert.equal(sources.filter(v=>v.loop).length,11)
})

test('seek and pause are silent, resume rejoins only the remaining flight envelope and never replays its ignition',async t=>{
 const {ctx,sound,sources}=harness(t)
 await sound.unlock()
 function frame(a,b){
  sound.begin(a,b,true)
  sound.sound('jet',.5,'JetL')
  sound.sound('thrust',1,'JetL','cruise',4)
  sound.flush()
 }
 frame(-1,2.3)
 frame(2.3,2.3)
 assert.equal(sources.length,0)
 ctx.currentTime=10
 frame(2.3,2.32)
 assert.equal(sources.length,1)
 assert.ok(sources[0].loop)
 assert.equal(sources[0].endTime,12.68)
 assert.equal(sources[0].next.gain.points[0][1],0)
 frame(2.32,2.34)
 assert.equal(sources.length,1)
 sound.stop()
 ctx.currentTime=11
 sound.speed(.5)
 frame(2.34,2.35)
 assert.equal(sources.length,2)
 assert.equal(sources[1].endTime,16.3)
 ctx.currentTime=12
 frame(5.2,5.22)
 assert.equal(sources[1].endTime,12.016)
 assert.equal(sources.length,2)
 frame(-1,.3)
 frame(.3,.31)
 assert.equal(sources.length,2)
})

test('eighth speed and a mid-burn return to 1x preserve the active exhaust phase',async t=>{
 const {ctx,sources,sound}=harness(t)
 await sound.unlock()
 sound.speed(.125)
 sound.begin(0,.1)
 sound.sound('thrust',0,'JetL','cruise',4)
 const [motor]=sources
 assert.equal(motor.endTime,32)
 ctx.currentTime=8
 sound.speed(1)
 assert.equal(motor.endTime,11)
 assert.equal(sources.length,1)
 assert.deepEqual(motor.next.gain.points.at(-1),[11,0])
})

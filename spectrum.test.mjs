import assert from 'node:assert/strict'
import {test} from 'node:test'
import {lightStill,swarmBeat,swarmFlash} from './wing/score.js'
import {elapsed,moment,study} from './stage/spectrum-score.js'

const modes={flash:'mint',volley:'mint',link:'amber',burst:'veil',glint:'jade',ray:'jade',plasma:'rose',ruby:'ruby'}
const exposure=(mode,seconds)=>moment(modes[mode],elapsed(mode,seconds),study[mode][1],.77)
test('each still shows the effect and every new cycle clears the previous stroke',()=>{
 assert.deepEqual(Object.keys(study).sort(),Object.keys(modes).sort())
 for(const mode of Object.keys(modes)){
  const [lead,hold,period,still]=study[mode]
  assert(lead<still&&still<lead+hold,mode)
  const preview=exposure(mode)
  assert.deepEqual(preview,exposure(mode,still))
  assert(preview.power>.5,mode+' needs a visible still')
  const rest=exposure(mode,period-1/60)
  assert(!rest||(rest.power<.001&&rest.tail===0),mode+' needs a quiet interval')
  assert.deepEqual(exposure(mode,period),exposure(mode,0))
 }
})
test('seeking across effects and long playback preserve the same light envelope',()=>{
 for(const [mode,kind] of Object.entries(modes)){
  const [lead,hold,period]=study[mode]
  const hit=exposure(mode,lead+.08)
  for(let i=0;i<period*60;i++){
   const current=exposure(mode,i/60)
   if(!current)continue
   for(const value of Object.values(current).flat()){
    if(typeof value==='number')assert(Number.isFinite(value),kind)
   }
   const repeat=exposure(mode,period*37+i/60)
   for(const k of ['charge','rush','power','tail','heat']){
    assert(Math.abs(repeat[k]-current[k])<1e-9,mode+' '+k)
   }
  }
  assert.deepEqual(exposure(mode,lead+.08),hit)
  for(const time of [NaN,Infinity,-1,hold+1])assert.equal(moment(kind,time,hold),null)
 }
})
test('the chest disc precedes the travelling stroke and amber has its own short accent',()=>{
 const red=t=>moment('ruby',t,.712)
 assert(red(-.038).ball>.99&&red(-.038).tail===0)
 assert(red(.15).ball<.001&&red(.15).tail===1)
 assert(red(.864).tail>0&&red(.864).heat===0)
 assert(moment('amber',.03,.09).flash>.99)
 assert(moment('amber',.24,.09).power<.001)
})

test('every paused swarm preview catches overlapping pulses on a frame boundary',()=>{
 for(let seed=0;seed<10000;seed++){
  const t=lightStill('swarm',seed)
  assert(Math.abs(t*60-Math.round(t*60))<1e-10)
  let light=0
  for(let i=0;i<8;i++)light+=swarmFlash(swarmBeat(t,i,seed))
  assert(light>1.5,'Dark layout '+seed)
 }
 assert.equal(lightStill('shoot',12),1.1)
 assert.equal(lightStill('spread',12),undefined)
})

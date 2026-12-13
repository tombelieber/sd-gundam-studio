// One deterministic clock for the editor, slow motion and frame stepping.
// gate 0 = locked, 1 = hovering in the fork, 2 = outside the plate.
// Render the initial pose synchronously. The first animation frame starts
// the clock, since its timestamp can predate the end of scene setup.
export const frameDelta=(last,now)=>last?Math.max(0,Math.min(.09,(now-last)/1000)):0
export const clamp=x=>Math.min(1,Math.max(0,x))
export function ramp(x,start,end){
  const u=clamp((x-start)/(end-start))
  return u*u*(3-2*u)
}
export const pulse=(x,a,b,c,d)=>ramp(x,a,b)*(1-ramp(x,c,d))
export const scatter=x=>{const y=Math.sin(42.801*x+38.36)*87325.19;return y-Math.floor(y)}
export const swarmBeat=(t,i,seed)=>(t+i*.205+scatter(i+seed)*.34)%1.84
export const swarmFlash=beat=>pulse(beat,.34,.417,.54,.665)
// A paused preview should show the selected light. The flight pattern varies
// on every visit, so score the actual eight clocks over one turn.
export function lightStill(id,seed){
 if(id!=='swarm')return ({shoot:1.1,twin:2.35,pierce:1.12})[id]
 let best=0,at=0
 for(let f=0;f<110;f++){
    let sum=0
    for(let i=0;i<8;i++)sum+=swarmFlash(swarmBeat(f/60,i,seed))
    if(sum>best){best=sum;at=f/60}
 }
 return at
}
export const mix=(a,b,u)=>a+(b-a)*u
export const poses={
 spread:['展開',1,0,0,'full'], fold:['正常',0,0,0,'fold'],
 open:['展開',1,2,0,'empty'], bare:['正常',0,2,0,'bare'],
 light:['展開',1,2,1,'light'], down:['窄 Y',0,2,1,'breadth'], wide:['闊 Y',0,2,1,'breadth'],
}
export const rows=['龍騎兵掛載','龍騎兵離架','光之翼','收翼角度']
export const actions={
 hinges:['展開・收合',4.8,'full'], ready:['預備發射',3.2,'ready'], launch:['噴射分離',3.3,'lift'],
 ignite:['光翼展開',4.8,'light'], cruise:['巡航',5,'full'], boost:['強推進',4.5,'light'],
 cooling:['散熱氣流',4.5,'root'], recall:['回收扣合',3.5,'ready'],
 drift:['移動',4.5,'solo'], dash:['加速',3.4,'jet'], shoot:['射擊',3.2,'shot'],
 swarm:['環繞連射',12,'shot'], twin:['雙機合刃',4.5,'duet'], pierce:['近戰貫穿',6,'duet'],
 yShift:['窄闊切換',4.8,'breadth']
}
export const titles=Object.fromEntries(Object.entries(poses).map(([id,[label,k,gate,light]])=>
 [id,label+' · '+rows[light?2:gate?1:0]]))
for(const [id,[label]] of Object.entries(actions))titles[id]=label
titles.reel='連續演出'
export const single=['drift','dash','shoot','twin']
const edit=[['hinges',0,2.4],['ready',0,1.7],['launch',1.03,2.2],['ignite',.23,2.91],
 ['boost',0,3.84],['drift',0,1.9],['dash',.16,2.32],['shoot',0,2.45],['swarm',0,5.55],
 ['twin',.06,2.75],['pierce',0,5.65],['recall',0,3.5],['hinges',2.49,4.8]]
export const duration=id=>id==='reel'?edit.reduce((z,[,a,b])=>z+b-a,0):actions[id]?.[1]||6
export function frame(id,t,base='spread'){
 if(id==='reel'){
    for(const [clip,a,b] of edit){
       if(t<=b-a+.00001)return frame(clip,t+a,clip==='boost'?'light':'spread')
       t-=b-a
    }
    return frame('hinges',4.8)
 }
 const phase=poses[id]||poses[base]||poses.spread
 let [,k,gate,light]=phase
 let aperture=phase===poses.wide?1:0
 let power=0,heat=0,stress=0,bank=0,burst=0,fan=0
 const r=(a,b)=>ramp(t,a,b),p=(a,b,c,d)=>pulse(t,a,b,c,d)
 const wave=Math.sin(t*2*Math.PI/duration(id))
 if(id==='yShift'){
    k=0;light=1;gate=2
    aperture=p(.26,1.68,2.8,4.4)
 }
 if(id==='hinges')k=p(.24,2.04,2.71,4.54)
 if(['launch','ready','recall','ignite'].includes(id)){
    k=id==='ignite'?k:1
    gate=light=0
    if(id==='ignite'){
       gate=2;light=r(.27,2.25);burst=p(.22,.54,.6,1.6)
    }else if(id==='recall'){
       light=1-r(.01,.83)
       gate=2-r(.56,2.02)-r(2.34,2.93)
       stress=p(2.72,2.95,2.99,3.27)
    }else{
       gate=r(.13,.96)
       if(id==='launch'){
          gate+=r(1.13,2.23)
          burst=p(1.02,1.22,1.27,1.73)
          stress=p(1.18,1.34,1.49,1.93)
       }
    }
 }
 if(['cruise','boost','cooling'].includes(id)){
   const b=id==='boost',cool=id==='cooling'
   power=cool?.13*p(.04,1,2.45,3.83):b?.24+.76*p(.32,1.08,2.76,4.23):.34+.068*wave
   burst=b?p(.68,.98,1.04,1.56):0
   heat=cool?.17+.83*p(.1,1.03,2.6,4.32):.72*power
   bank=(b?.14:.086)*wave
   fan=(.028+.038*Math.sin(3.1*t))*power
 }
 const ref=poses[id]?.[4]||actions[id][2]
 return {id,t,k,gate,light,aperture,power,heat,stress,bank,burst,fan,ref,
   shot:single.includes(id)?'single':['swarm','pierce'].includes(id)?'field':'pack'}
}
// Switching a still is a short gesture. Retract the light before docking,
// clear the blue parts before sending a new wave out of the gold slots.
export function interpolate(a,b,u){
 if(!a||a.shot!=='pack'||b.shot!=='pack'||u>=1)return b
 const o={...b}
 for(const key of ['power','heat','bank','stress','burst','fan','k','aperture'])o[key]=mix(a[key],b[key],ramp(u,0,1))
 o.gate=mix(a.gate,b.gate,ramp(u,a.light>b.light?.32:0,b.light>a.light?.61:1))
 o.light=mix(a.light,b.light,ramp(u,b.gate>a.gate?.54:0,b.gate<a.gate?.42:1))
 return o
}

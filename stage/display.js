import {pendantExtension} from '../parts/silhouette.json'
import * as T from 'three'
import fan from '../fans.json'
import {palette,layer} from './effects'
import {irises} from './iris'
import {ribbons} from './ribbons'
import {cue} from '../director'
const {smoothstep:ease}=T.MathUtils
const ice=[.107,.649,1.],green=[.071,.988,.436],rose=[1.,.067,.439],gold=[1,.647,.035],lilac=[.501,.32,1.]
const bell=(t,key,width)=>Math.exp(-(((t-key)/width)**2))
const gate=(t,a,b,c,d)=>ease(t,a,b)*(1-ease(t,c,d))
const tip=fan.length.map(v=>v-fan.socket)
export function display(scene,camera,actor,radiators){
 const fx=palette(scene,camera)
 const shield=irises(actor,layer)
 const trails=ribbons(scene,camera,actor)
 const p=(key,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(actor.nodes[key].matrixWorld)
 const axis=(name,x,y,z)=>new T.Vector3(x,y,z).transformDirection(actor.nodes[name].matrixWorld)
 const unit=(x,y,z)=>axis('ZGMF-X20A',x,y,z)
 function line(key,local,d,color,t,start,end,size,seed=0){
   if(actor.nodes[key].scale.x<.001)return
   const power=gate(t,start,start+.066,end,end+.159)
   if(power<=.001)return
   const o=p(key,...local)
   const q=o.clone().addScaledVector(d,19*ease(t,start,start+.174))
   fx.stroke(o.clone().addScaledVector(d,-.45),q,size,color,power*.94,t,seed,.67)
   fx.glow(o,size*4.7,color,power*(.91+.33*bell(t,start+.06,.064)),t,seed*.072)
 }
 function vfx(clip,t,energy,flash,clock,orbital=false){
   fx.clear()
   trails.draw(clip,t)
   const ripple=clip==='Aegis'?bell(t,1.544,.086)+.86*bell(t,2.094,.086):0
   shield(ripple,clock)
   let level=energy,pressure=flash,gleam=0,sky=0
   const two=(fn)=>{for(const side of ['L','R'])fn(side,side==='L'?1:-1)}
   const both=(side,start,end,tint=green,width=.333)=>{
      const key='Set.'+side
      line(key,[0,3.34,-.454],axis(key,0,1,0),tint,t,start,end,width,side==='L'?.184:2.41)
   }
   if(clip==='Unfurl'){
      const data=cue(t)
      level=Math.max(level,data.intensity);pressure+=data.shock;gleam=data.charge
      sky=gate(t,2.026,2.57,4.07,5.64)*.34
   }
   if(clip==='Float')gleam=.077*bell(t,1.913,.36)
   if(clip==='Arrival'){
      const sweep=gate(t,1.24,1.73,3.95,4.944)
      sky=sweep*.83;gleam=.29*bell(t,2.16,.153)+.09*bell(t,3.74,.111)
      for(const s of [-1,1]){
        const v=p('Backpack',.55*s,-.698,-.47)
        fx.glow(v,3.2,ice,(.68+sweep*.31)*(.89+.085*Math.sin(18.*clock)),clock)
      }
   }
   if(clip==='Crosslight'){
      for(const [start,stop,tag] of [[1.176,1.446,'R'],[2.625,2.954,'L']]){
         const k=bell(t,start+.063,.06)
         pressure+=.77*k;gleam+=.4*bell(t,start-.135,.082)
         both(tag,start,stop)
      }
      sky=.13
   }
   if(clip==='Aegis'){
      const k=gate(t,.872,1.17,2.755,3.257)
      pressure+=ripple*.285
      gleam=bell(t,.899,.077)*.31
      if(actor.nodes['Halo.L'].scale.x>.01){
        const c=[.444,.771,1.]
        for(const x of [-1,1])fx.glow(p('Halo.L',x*.99,.021,.02),1.46,c,.274+ripple*.847,t,x*.32)
        fx.glow(p('Halo.L',.174,.13,.045),1.42,c,ripple*.81,t)
      }
      sky=.18*k
   }
   if(clip==='Rose'){
      two((tag,s)=>{
        const key='Bloom.'+tag
         if(actor.nodes[key].getWorldScale(new T.Vector3()).y<.001)return
        const w=gate(t,s<0?.318:.498,s<0?.584:.874,3.53,3.85)
        fx.glow(p(key),1.41,rose,w*.79,t,s*.6)
        fx.stroke(p(key,0,-.1),p(key,0,3.12),.527,rose,w*1.09,t,s,.32)
      })
      pressure+=.31*(bell(t,.994,.054)+bell(t,2.218,.064))
      gleam=.47*bell(t,.74,.088)+.35*bell(t,1.98,.091)
   }
   if(clip==='Comet'){
      const u=gate(t,.714,1.103,3.146,3.635)
      sky=.61*u;pressure+=bell(t,.984,.094)*.449;gleam=bell(t,.74,.097)*.52
      two((tag,s)=>{
         const origin=p('Backpack',s*.546,-.696,-.617)
         const dir=unit(s*.167,-.83,-.52)
         fx.glow(origin,2.1,ice,u,t)
         fx.stroke(origin,origin.clone().addScaledVector(dir,6.39+u*.521),.707,ice,u*1.14,clock,s,.17)
         for(let k=0;k<3;k++){
           const a=p('Fan'+k+'.'+tag,0,1.308,.02)
           const b=p('Fan'+k+'.'+tag,0,1.62+tip[k],-.147)
           fx.stroke(a,b,.257,ice,u*.52,t,k,.44)
         }
      })
   }
   if(clip==='Aurora'){
      level=Math.max(level,gate(t,.94,1.203,4.22,4.83))
      pressure+=.864*bell(t,1.156,.087)+.614*bell(t,3.08,.093)
      gleam=.64*bell(t,.842,.09)+.188*bell(t,2.722,.079)
      sky=.42*level
      two((tag,s)=>{
        for(let i=0;i<4;i++){
          const key='Plume'+i+'.'+tag
          const a=p(key),end=p(key,0,tip[i],0)
          const k=gate(t,1.12,1.41,4.487,4.869)
          fx.glow(a,1.72,ice,k*(.985+Math.sin(15*t+i)*.184),t,i*.17)
          fx.stroke(a,end,.419,ice,k*.791,clock,i,.246)
          const v=axis(key,0,1,0)
          line(key,[0,tip[i],0],v,green,t,2.957+.035*i,3.251+.048*i,.284,i+s)
        }
      })
   }
   if(clip==='Corona'){
      level=Math.max(level,gate(t,1.104,1.336,3.855,4.461))
      pressure+=.64*bell(t,1.297,.083)+.674*bell(t,2.475,.096)+.284*bell(t,3.025,.079)
      gleam=.63*bell(t,2.211,.084)
      const t0=2.387
      two((tag,s)=>{
         both(tag,t0,3.46,green,.349)
         const key='Offset.'+tag
         line(key,[0,-1.186-pendantExtension,.128],axis(key,0,-1,0),lilac,t,t0+.036,3.53,.319,1.7+s)
      })
      const warm=gate(t,1.726,2.411,3.19,3.631)
      fx.glow(p('ZGMF-X20A',0,-.34,1.248),2.45,gold,warm*1.517,t)
      line('ZGMF-X20A',[0,-.36,1.24],unit(0,.025,1),rose,t,t0+.042,3.551,.463,3.21)
      sky=.213*level
   }
   level=radiators.sample(clock,level,pressure)
   return {level,pressure,gleam,sky}
 }
 function clear(){
    fx.clear();shield(0,0,false);trails.draw('',0);radiators.sample(0,0,0,false)
    return {level:0,pressure:0,gleam:0,sky:0}
 }
 return {prepare:trails.prepare,vfx,clear}
}

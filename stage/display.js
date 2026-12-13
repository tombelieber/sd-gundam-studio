import {pilotLight} from '../pilot/optics.js'
import {air} from '../wing/flow'
import {spectrum,forward,chestPoint,enamelPoint} from './spectrum'
import {pulseArt} from './pulse'
import * as T from 'three'
import fan from '../fans.json'
import {palette,layer} from './effects'
import {irises} from './iris'
import {ribbons} from './ribbons'
import {cue} from '../director'
const {smoothstep:ease}=T.MathUtils
const ice=[.107,.649,1.],rose=[1.,.067,.439]
const bell=(t,key,width)=>Math.exp(-(((t-key)/width)**2))
const gate=(t,a,b,c,d)=>ease(t,a,b)*(1-ease(t,c,d))
const tip=fan.length.map(v=>v-fan.socket)
export function display(scene,camera,actor,radiators,uniforms){
 const color=spectrum(scene,uniforms)
 const pulse=pulseArt(scene,camera,['R','L'].map(s=>actor.nodes['Offset.'+s]),uniforms.pulseLight.value)
 const fx=palette(scene,camera),wind=air(scene,camera)
 const shield=irises(actor,layer)
 const trails=ribbons(scene,camera,actor)
 const p=(key,x=0,y=0,z=0)=>new T.Vector3(x,y,z).applyMatrix4(actor.nodes[key].matrixWorld)
 const axis=(name,x,y,z)=>new T.Vector3(x,y,z).transformDirection(actor.nodes[name].matrixWorld)
 function vfx(clip,t,energy,flash,clock,orbital=false){
   fx.clear();pulse.clear();wind.clear();color.clear()
   trails.draw(clip,t)
   const ripple=clip==='Aegis'?bell(t,1.544,.086)+.86*bell(t,2.094,.086):0
   shield(ripple,clock)
   let level=energy,pressure=flash,gleam=0,sky=0
   const two=(fn)=>{for(const side of ['L','R'])fn(side,side==='L'?1:-1)}
   const both=(side,start,end)=>{
      const node=actor.nodes['Slide.'+side]
      if(node.scale.y>.001)color.emit('mint',enamelPoint(node),forward(node),t-start,end-start,side==='L'?.31:3.72,1.09)
   }
   if(orbital?.phase){
      pilotLight(clip,t,actor.nodes,color,pulse)
      if(orbital.air>.01)wind.drive(actor.nodes,{power:.77*orbital.air,heat:.45*orbital.air},clock)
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
      wind.drive(actor.nodes,{power:.27+.42*sweep,heat:.23*sweep},clock)
   }
   if(clip==='Crosslight'){
      for(const [start,stop,tag] of [[1.176,1.446,'R'],[2.625,2.954,'L']]){
         const k=bell(t,start+.063,.06)
         pressure+=.77*k;gleam+=.4*bell(t,start-.135,.082)
         const hand=orbital?.id==='left'?'L':tag
         if(actor.nodes['Set.'+hand].scale.x>.001)both(hand,start,stop)
      }
      sky=.13
   }
   if(clip==='Aegis'){
      const k=gate(t,.872,1.17,2.755,3.257)
      pressure+=ripple*.285
      gleam=bell(t,.899,.077)*.31
      for(const side of ['L','R']){
        const key='Halo.'+side
        if(actor.nodes[key].scale.x<.01)continue
        const c=[.444,.771,1.]
        for(const x of [-1,1])fx.glow(p(key,x*.99,.021,.02),1.46,c,.274+ripple*.847,t,x*.32)
        fx.glow(p(key,.174,.13,.045),1.42,c,ripple*.81,t)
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
      wind.drive(actor.nodes,{power:u,heat:.69*u},clock)
   }
   if(clip==='Aurora'){
      level=Math.max(level,gate(t,.94,1.203,4.22,4.83))
      pressure+=.864*bell(t,1.156,.087)+.614*bell(t,3.08,.093)
      gleam=.64*bell(t,.842,.09)+.188*bell(t,2.722,.079)
      sky=.42*level
      two((tag,s)=>{
        for(let i=0;i<4;i++){
          const key='Plume'+i+'.'+tag
          const across=s*fan.flank[i]*fan.width[i]
          const lip=[across*((fan.profile.tip+fan.profile.outside)*.5-fan.offset),tip[i],0]
          const a=p(key,across*(fan.profile.heelCentre-fan.offset),fan.profile.heel,0),end=p(key,...lip)
          const k=gate(t,1.12,1.41,4.487,4.869)
          fx.glow(a,1.72,ice,k*(.985+Math.sin(15*t+i)*.184),t,i*.17)
          fx.stroke(a,end,.419,ice,k*.791,clock,i,.246)
          const v=axis(key,0,1,0)
          const start=2.957+.035*i
          color.emit('jade',end,v,t-start,3.251+.048*i-start,i+s*4,.851)
        }
      })
   }
   if(clip==='Corona'){
      level=Math.max(level,gate(t,1.104,1.336,3.855,4.461))
      pressure+=.64*bell(t,1.297,.083)+.674*bell(t,2.475,.096)+.284*bell(t,3.025,.079)
      gleam=.63*bell(t,2.211,.084)
      const t0=2.387
      two(tag=>both(tag,t0,3.46))
      pulse.draw(t-t0-.036)
      const node=actor.nodes['ZGMF-X20A']
      color.emit('ruby',chestPoint(node),forward(node,0,.025,1),t-t0-.042,1.122,2.87,.95)
      sky=.213*level
   }
   wind.flush();color.flush()
   level=radiators.sample(clock,level,pressure)
   return {level,pressure,gleam,sky}
 }
 function clear(){
    fx.clear();pulse.clear();wind.clear();color.clear();wind.flush();shield(0,0,false);trails.draw('',0);radiators.sample(0,0,0,false)
    return {level:0,pressure:0,gleam:0,sky:0}
 }
 return {prepare:trails.prepare,vfx,clear}
}

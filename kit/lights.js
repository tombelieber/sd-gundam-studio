import {pendantExtension} from '../parts/silhouette.json'
import {glowing,radiance} from './handheld'
import * as T from 'three'
import {radiators} from '../photons'
import {palette,blend} from '../stage/effects'
import fan from '../fans.json'
import {isSolo} from './poses'

const ice=[.21,.68,1.27],opal=[.72,.96,1],violet=[.31,.21,1.09],mint=[.051,1,.424]
const end=fan.length[0]-fan.socket
const point=(node,x,y,z)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld)
export const wingsOn=s=>s.plate==='O'||!s.part&&['light','loose','wake'].includes(s.mode)
export function lightStudy(scene,camera,joints,parts){
 const wings=[]
 for(const side of [1,-1])for(let i=0;i<4;i++){
    const key=i+(side>0?'.L':'.R')
    wings.push({node:joints['Fan'+key],i,side,veil:joints['Veil'+key],carrier:joints['Plume'+key]})
 }
 const glows=radiators(wings,camera),fx=palette(scene,camera)
 // Keep each effect on the same movable holder as its selectable shell.
 // This preserves individual part selection and exploded-view offsets.
 const holders=new Map(parts.filter(p=>p.entry.plate==='O').map(p=>[p.entry.mount,p.holder]))
 for(const w of wings){
   const holder=holders.get(w.veil.userData.name)
   for(const effect of w.effects)holder.attach(effect)
 }
 const tips=parts.filter(p=>p.entry.id.startsWith('K01')).map(p=>p.holder)
 const litTips=s=>s.plate==='K'&&s.mode==='glow'&&!s.part&&!s.clay
 const pearl=[1.1,.78,.42],amber=[1.22,.32,.091]
 const pin=(node,v)=>point(node,0,-1.186-pendantExtension-v,.128)
 const solo=wings[0].carrier
 const axis=(side,i)=>-side*fan.flank[i]*fan.offset*fan.width[i]
 const centre=axis(1,0)
 const ripple=new T.Mesh(new T.RingGeometry(.185,.473,144,4),
   new T.ShaderMaterial({...blend,forceSinglePass:true,side:T.DoubleSide,uniforms:{time:{value:0}},
     vertexShader:`varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
     fragmentShader:`varying vec2 p;
      uniform float time;
      void main(){float d=length(p);float a=atan(p.y,p.x);
        float phase=sin(2.*a+time*2.5);
        float r=.303+.009*phase;
        float edge=abs(d-r);
        float k=exp(-38.*edge)*.44+exp(-417.*edge)+.49*exp(-202.*abs(edge-.042));
        gl_FragColor=vec4(vec3(.14,1.,.72)*k*(.71+.45*phase),0.);
     }`}))
 ripple.layers.set(1);ripple.rotation.x=Math.PI/2-.22
 ripple.position.set(centre+.05,end+.078,0);solo.add(ripple)
 const local=(x,y,z=0)=>point(solo,centre+x,y,z)
 function plume(node,x,scale,t){
   const at=(v,x1=0,z=0)=>point(node,x+x1*scale,-.057-v*scale,z*scale)
   const k=.82+.13*Math.cos(t*12.6)
   fx.glow(at(.051),scale*1.73,ice,1.12*k,t,.177)
   fx.glow(at(.024),scale*.43,opal,1.35,t)
   fx.stroke(at(-.024),at(1.705),.492*scale,ice,1.04*k,t,.19,.074)
   fx.stroke(at(.001),at(.934),.201*scale,opal,.881,t,.366,.05)
   for(let j=0;j<8;j++){
      const a=2.39996*j+.185*t
      const d=.143*(1.67+Math.sin(a*2.73))
      const h=1.56+.56*Math.cos(j*5.683+t*2.)
      fx.stroke(at(.012,.044*Math.cos(a),.054*Math.sin(a)),at(h,d*Math.cos(a),d*Math.sin(a)),
              scale*(j%2?.086:.122),j%2?violet:ice,.397,t,.372*j,.061)
   }
 }
 function sparks(t,charged){
    const loc=(v,r,a)=>charged?local(.038+r*Math.cos(a),end+v,r*Math.sin(a)):local(.135+r*Math.cos(a),-.061-v,r*Math.sin(a))
    for(let j=0;j<39;j++){
       const ph=(.017+t*(charged?.65:1.195)+j*.617834)%1
       const th=j*4.099+t*.12
       const v=ph*(charged?1.177:1.566)
       const r=(.164+.166*Math.sin(j*3.473))*(.56+1.59*ph)
       const p=loc(v,r,th)
       const q=loc(v+.031+(j%5)*.018,r*1.11,th)
       fx.stroke(p,q,.009+j%3*.0031,charged?mint:ice,Math.sin(ph*Math.PI)*1.37,t,j,.083)
    }
 }
 function frame(s,t){
   fx.clear()
   if(glowing(s))radiance(fx,joints,s,t)
   const soloOn=isSolo(s)&&!s.clay
   const lit=wingsOn(s)&&!s.clay
   glows.paper.value=+s.paper
   const energy=glows.sample(t,1,.17,lit)
   ripple.visible=soloOn&&s.mode==='ray'
   if(!s.clay&&!s.part&&['pulse','wake','loose'].includes(s.mode)){
      for(const w of wings)plume(w.carrier,axis(w.side,w.i)-w.side*fan.flank[w.i]*.144,s.mode==='loose'?.81:.487,t+w.i)
   }
   if(soloOn&&s.mode==='thrust'){plume(solo,centre+.145,1,t);sparks(t,false)}
   if(soloOn&&['glint','ray'].includes(s.mode)){
      const center=local(.042,end+.031)
      const k=1.03+.12*Math.sin(6.434*t)
      for(let i=0;i<3;i++)fx.glow(center,1.363-i*.126,mint,k*(1-.22*i),t,i*1.042+.105*t)
      if(ripple.visible){
         ripple.material.uniforms.time.value=t
         ripple.scale.setScalar(.98+.083*Math.sin(t*4.21))
         fx.stroke(center,local(-.028,end+2.141),.209,mint,1.016,t,.391,.631)
         fx.stroke(center,local(-.022,end+1.834),.09,opal,.86,t,.07,.55)
         sparks(t,true)
      }
   }
   if(litTips(s)){
     for(const tip of tips){
       const pos=pin(tip,.024),pulse=1+.12*Math.cos(t*9.4)
       fx.glow(pos,.96,amber,pulse*.91,t,.18)
       fx.glow(pos,.446,pearl,pulse*1.27,t,.67)
       fx.stroke(pos,pin(tip,.84),.184,amber,.91,t,.147,.184)
       fx.stroke(pos,pin(tip,.683),.082,pearl,.984,t,.164,.208)
       for(let i=0;i<13;i++){
         const k=(i*.631+t*1.64)%1
         const r=.038+.215*k*k,theta=i*2.39996
         const pt=f=>point(tip,r*Math.sin(theta),-1.22-pendantExtension-.77*(k+f),.128+r*Math.cos(theta))
         fx.stroke(pt(0),pt(.086),.011,pearl,Math.sin(k*Math.PI)*1.08,t,i,.071)
       }
     }
   }
   return energy
 }
 // Reserve a camera margin for the light cones. Geometry stays the source for selection.
 function bounds(s){
   if(glowing(s))return radiance(fx,joints,s)
   if(litTips(s))return tips.map(tip=>pin(tip,.882))
   if(!isSolo(s)||s.clay)return []
   if(s.mode==='thrust')return [local(.152,-1.921),local(.491,-.681),local(-.181,-.68)]
   if(s.mode==='ray')return [local(-.029,end+2.162),local(.487,end),local(-.432,end)]
   if(s.mode==='glint')return [local(0,end+.47),local(.413,end),local(-.366,end)]
   return []
 }
 return {frame,bounds,live:s=>!s.angle&&!s.clay&&(glowing(s)||wingsOn(s)||litTips(s)||s.mode==='pulse'||isSolo(s)&&['glint','thrust','ray'].includes(s.mode))}
}

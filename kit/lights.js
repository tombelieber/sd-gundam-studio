import {spectrum,forward,chestPoint,enamelPoint} from '../stage/spectrum'
import {study,elapsed} from '../stage/spectrum-score'
import {pulseArt,tipAt} from '../stage/pulse'
import {glowing} from './handheld'
import * as T from 'three'
import {radiators} from '../photons'
import {palette} from '../stage/effects'
import {tailPort} from '../wing/flow'
import {localNose} from '../wing/mating'
import {isSolo} from './poses'

const ice=[.21,.68,1.27],opal=[.72,.96,1],violet=[.31,.21,1.09]
const point=(node,x,y,z)=>new T.Vector3(x,y,z).applyMatrix4(node.matrixWorld)
export const wingsOn=s=>s.plate==='O'||!s.part&&['light','loose','wake'].includes(s.mode)
export function lightStudy(scene,camera,joints,parts,uniforms){
 // In exploded views the shell holder can move relative to its pivot.
 const shells=new Map(parts.filter(p=>p.entry.mesh.startsWith('Airfoil')).map(p=>[p.entry.mount,p.holder]))
 const wings=[]
 for(const side of [1,-1])for(let i=0;i<4;i++){
    const key=i+(side>0?'.L':'.R')
    wings.push({node:joints['Fan'+key],i,side,veil:joints['Veil'+key],carrier:shells.get('Plume'+key)})
 }
 const glows=radiators(wings,camera),fx=palette(scene,camera)
 // Keep each effect on the same movable holder as its selectable shell.
 // This preserves individual part selection and exploded-view offsets.
 const holders=new Map(parts.filter(p=>p.entry.plate==='O').map(p=>[p.entry.mount,p.holder]))
 for(const w of wings){
   const holder=holders.get(w.veil.userData.name)
   for(const effect of w.effects)holder.attach(effect)
 }
 const tips=['R','L'].map(side=>parts.find(p=>p.entry.id==='K01'+side).holder)
 const pulse=pulseArt(scene,camera,tips,uniforms.pulseLight.value)
 const litTips=s=>s.plate==='K'&&s.mode==='glow'&&!s.part&&!s.clay
 const solo=wings[0].carrier
 const tip=localNose(wings[0])
 const tail=tailPort(wings[0])
 const nose=(d,x=0,z=0)=>point(solo,tip.x+x,tip.y+d,z)
 const chest=parts.find(p=>p.entry.id==='B05').holder
 const spectra=spectrum(scene,uniforms)
 const illuminated=s=>!s.clay&&!s.part&&!s.split&&(glowing(s)||
    s.plate==='B'&&s.mode==='ruby'||s.plate==='J'&&['ray','glint','plasma'].includes(s.mode))
 function launch(s,exposure){
    const {mode}=s
    const t=elapsed(mode,exposure),hold=study[mode][1]
    if(mode==='link'){
       for(const side of [1,-1]){
          const root=joints['Set.R']
          spectra.emit('amber',point(root,side*.263,-.58,-.49),forward(root),t,hold,2.18*side,1.24)
       }
    }else if(glowing(s)){
       const long=mode==='burst'
       for(const id of mode==='volley'?['L','R']:[long?'R':'L']){
          const node=joints['Slide.'+id]
          spectra.emit(long?'veil':'mint',enamelPoint(node),forward(node),t,hold,id==='R'?3.72:.31)
       }
    }else if(mode==='ruby'){
       spectra.emit('ruby',chestPoint(chest),forward(chest,0,0,1),t,hold,2.87)
    }else{
       const blade=mode==='plasma'
       const beat=mode==='glint'?-.039-.037*Math.cos(t*Math.PI*2/1.21):t
       spectra.emit(blade?'rose':'jade',nose(0),forward(solo),beat,hold,.77,1,blade?2.17:16)
       if(blade&&!s.context)plume(tail,.868,t)
    }
 }
 function plume(port,scale,t){
   const at=(v,x=0,z=0)=>port(v*scale,x*scale,z*scale)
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
 function sparks(t){
    const port=tail
    const loc=(v,r,a)=>port(v,r*Math.cos(a),r*Math.sin(a))
    for(let j=0;j<39;j++){
       const ph=(.017+t*1.195+j*.617834)%1
       const th=j*4.099+t*.12
       const v=ph*1.566
       const r=(.164+.166*Math.sin(j*3.473))*(.56+1.59*ph)
       const p=loc(v,r,th)
       const q=loc(v+.031+(j%5)*.018,r*1.11,th)
       fx.stroke(p,q,.009+j%3*.0031,ice,Math.sin(ph*Math.PI)*1.37,t,j,.083)
    }
 }
 function frame(s,t,exposure){
   pulse.clear()
   fx.clear()
   spectra.clear()
   const soloOn=isSolo(s)&&!s.clay
   const lit=wingsOn(s)&&!s.clay
   glows.paper.value=+s.paper
   const energy=glows.sample(t,1,.17,lit)
   if(illuminated(s))launch(s,exposure)
   spectra.flush()
   if(!s.clay&&!s.part&&['pulse','wake','loose'].includes(s.mode)){
      for(const w of wings)plume(tailPort(w),s.mode==='loose'?.81:.487,t+w.i)
   }
   if(soloOn&&s.mode==='thrust'){plume(tail,1,t);sparks(t)}
   if(litTips(s))pulse.draw(exposure)
   return energy
 }
 // Reserve negative space for the streaks and let their far ends leave the frame. Geometry stays the source for selection.
 function bounds(s){
   if(illuminated(s)&&glowing(s)&&s.mode!=='link'){
      const long=s.mode==='burst'
      const part=joints[long?'Slide.R':'Slide.L']
      return [enamelPoint(part).addScaledVector(forward(part),long?4.68:3.044)]
   }
   if(illuminated(s)&&s.mode==='ruby')return [chestPoint(chest).addScaledVector(forward(chest,0,0,1),3.678)]
   if(illuminated(s)&&s.mode==='plasma')return [nose(2.66),tail(1.18)]
   if(illuminated(s)&&s.mode==='ray')return [nose(2.35),nose(0,.487),nose(0,-.432)]
   if(litTips(s))return tips.map(tip=>tipAt(tip,s.context?1.95:4.38))
   if(!isSolo(s)||s.clay)return []
   if(s.mode==='thrust')return [tail(1.921),tail(.681,.34),tail(.681,-.34)]
   if(s.mode==='glint')return [nose(.47),nose(0,.413),nose(0,-.366)]
   return []
 }
 return {frame,bounds,expose:pulse.expose,exposeColor:draw=>spectra.expose(camera,draw),litTips,illuminated,
   live:s=>!s.angle&&!s.clay&&(illuminated(s)||wingsOn(s)||litTips(s)||s.mode==='pulse'||isSolo(s)&&s.mode==='thrust')}
}

import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {direct,fitting,safeArea} from './cameras.js'
import {joints} from './joints.js'
import {measureInsets} from '../ui/panels.js'

export function inspection(surface,ui){
 const controls=new OrbitControls(surface.camera,ui.stage)
 controls.minDistance=5.4;controls.maxDistance=36;controls.autoRotateSpeed=1.45;controls.enablePan=false
 const frame=fitting(surface,controls)
 const edits=joints(surface)
 const {camera}=surface
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let inset,dirty=true,ambient=false,wingClock=0,lastItem,lastTime
 const offset=()=>{inset=null;dirty=true}
 function fit(capture=false){
    const k=capture?1:Math.min(2,Math.max(1.42,devicePixelRatio),Math.sqrt(4360000/(innerWidth*innerHeight)))
    surface.resize(k)
    offset()
 }
 function paint(item,t,state){
   edits.release()
   surface.prepare(item.name,t,state.effects&&!state.clay,edits)
   edits.pose(state.extra&&!state.clay&&state.effects)
   if(!state.clean){
      inset??=measureInsets(ui,state.cinema)
      const {t,b,r,l}=inset
      camera.aspect=Math.max(56,innerWidth-l-r)/Math.max(56,innerHeight-b-t)
   }
   if(state.cinema)direct(camera,surface.model,item.name,t,state.match)
   else frame.frame(item.name,state.playing,state.extra)
   if(!state.clean)safeArea(camera,inset)
   ambient=!state.playing&&!state.clay&&state.effects
   if(!ambient||item!==lastItem||t!==lastTime)wingClock=state.clock??t
   lastItem=item
   lastTime=t
   surface.draw(item.name,t,{wingClock,paper:state.paper,clay:state.clay,show:state.effects,energy:state.extra,clock:state.clock??t})
   dirty=false
 }
 function orbit(yaw,pitch,mode='orbit'){
    frame.orbit(yaw,pitch,mode)
    dirty=true
 }
 function releaseView(){
    const vec=camera.position.clone().normalize()
    const yaw=T.MathUtils.radToDeg(Math.atan2(vec.x,vec.z))
    const pitch=T.MathUtils.radToDeg(Math.asin(vec.y))
    orbit(yaw,Math.min(73,Math.max(-73,pitch)))
 }
 function invalidate(){dirty=true}
 function loop(dt){
   if(controls.autoRotate)controls.update(dt)
   if(ambient&&!reduced.matches){
      wingClock+=dt
      if(!dirty)surface.refreshWings(wingClock)
   }
 }
 controls.addEventListener('change',invalidate)
 return {mode:()=>frame.view,fit,paint,invalidate,edits,releaseView,offset,orbit,controls,loop,get dirty(){return dirty}}
}

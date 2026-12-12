import {direct} from './cameras'
import {place} from '../lens'

// A single timestamp is sufficient to render any frame offline, including the trails.
export function recording(surface,album){
 const {model,renderer,camera,points,wings,actor}=surface
 const motions=Object.fromEntries(album.map(s=>[s.name,s]))
 const order=['Float','Arrival','Crosslight','Rose','Aegis','Comet','Unfurl','Aurora','Corona']
 const total=album.reduce((sum,item)=>sum+item.span,0)
 const take=(seconds)=>{
    let t=Math.min(total-.00001,Math.max(0,seconds))
    for(const name of order){
       if(t<motions[name].span)return [name,t]
       t-=motions[name].span
    }
    throw Error(String(seconds))
 }
 renderer.info.autoReset=false
 const draw=(time,clip,options={})=>{
    const [name,t]=clip?[clip,time]:take(time)
    renderer.info.reset()
    surface.prepare(name,t,true)
    if(options.view)place(camera,...options.view)
    else direct(camera,model,name,t)
    surface.draw(name,t,options)
    return renderer.info.render.calls
 }
 window.drawAt=draw
 window.measure=()=>({meshes:points.length,wings:wings.length,seconds:total,tracks:Object.values(actor.clips).reduce((t,k)=>t+k.tracks.length,0),gl:renderer.capabilities.isWebGL2,order,cues:order.map(n=>[n,motions[n].span])})
 draw(0)
}

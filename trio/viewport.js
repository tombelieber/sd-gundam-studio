// The WebGL surface stays full-bleed. Reserve real CSS pixels only where an
// overlay covers the subject, including the portrait Pilot controls.
export function stageRect(ui,operator,{piloting,tab}){
 const w=innerWidth||1,h=innerHeight||1
 const rect={l:0,r:0,t:0,b:0}
 if(document.documentElement.classList.contains('clean'))return rect
 const portrait=h>1.02*w
 const landscape=h<=510&&w>=h
 const gap=landscape?4:12
 const dock=ui.dock.getBoundingClientRect()
 let floor=dock.height?h-dock.top+gap:0
 let top=portrait?ui.brand.getBoundingClientRect().bottom+gap:landscape?5:Math.min(50,h*.061)
 if(piloting)floor=Math.min(h*.46,operator.bottomInset()+gap)
 if(tab){
  const p=ui.panel.getBoundingClientRect()
  if(w<768&&!landscape)floor=h-p.top+gap
  else if(p.left+p.width/2<w*.5)rect.l=(p.right+gap)/w
  else rect.r=(w-p.left+gap)/w
 }
 rect.b=Math.min(.64,Math.max(0,floor/h))
 rect.t=Math.min((1-rect.b)*.5,top/h)
 return rect
}

export function kitTap(stage,onTap){
 let press
 stage.addEventListener('pointerdown',event=>{
  press=event.isPrimary&&event.button===0?{x:event.clientX,y:event.clientY,id:event.pointerId}:null
 })
 stage.addEventListener('pointermove',event=>{
  if(press&&Math.hypot(press.x-event.clientX,press.y-event.clientY)>5)press=null
 })
 stage.addEventListener('pointercancel',()=>press=null)
 stage.addEventListener('pointerup',event=>{
  if(press&&press.id===event.pointerId)onTap(event)
  press=null
 })
}

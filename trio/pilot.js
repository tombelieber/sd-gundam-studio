import {translate,actionTitle} from './locale.js'
import {pilotControl} from './pilot-control.js'
import {pilotAlias} from './pilot-loadout.js'
import {pilotHUD} from './pilot-hud.js'
import {pilotInput} from './pilot-input.js'
import {pilotMotion} from './pilot-motion.js'
export {pilotAlias}

export function pilot(ctx){
 const {host,canvas,unit,actions,play,read,app,language}=ctx
 const doc=host.ownerDocument,win=doc.defaultView
 const reduced=win.matchMedia('(prefers-reduced-motion: reduce)')
 const motion=pilotMotion(unit)
 const tr=ctx.tr??((en,zh)=>translate(language(),en,zh))
 const actionLabel=ctx.actionLabel??(clip=>actionTitle(language(),unit,clip))
 let hud,input,storage
 try{storage=win.localStorage}catch{/* Embedded viewers can block storage. */}
 const machine=pilotControl({unit,actions,play,storage,changed:()=>hud?.refresh()})
 const {state}=machine
 hud=pilotHUD({host,canvas,unit,actions,tr,actionLabel,onPanel:ctx.onPanel},machine,()=>input.release())
 function enabled(){
  if(doc.hidden||doc.body.getAttribute('aria-busy')==='true'||host.closest('[hidden],[inert]')||doc.documentElement.classList.contains('clean')||hud.panel.open)return false
  const view=read?.()
  return !view||view.piloting&&!view.tab
 }
 function reset(){
  hud.closePanel()
  input.clear()
  motion.reset()
  machine.reset()
 }
 function home(){
  reset()
  play(machine.resting(),0)
 }
 input=pilotInput({canvas,buttons:app?.controls?.mouseButtons,hud,machine,enabled,reset:home})
 function update(dt,root){
  const {x,y}=input.direction()
  if(x||y)machine.move()
  motion.update(dt,root,x,y,state.flying,reduced.matches,state.active==='dash',state)
  if(state.drawing&&motion.drawn())machine.drawn()
 }
 function release(){
  hud.closePanel()
  input.release()
 }
 function emote(input){
  const id=pilotAlias(input)
  if(actions.some(a=>a.id===id&&a.type==='emote'))return machine.perform(id)
  return false
 }
 function destroy(){
  reset()
  input.destroy()
  hud.box.remove()
 }
 return {
  motion,update,reset,release,destroy,rack:hud.box,
  sample:machine.sample,resting:machine.resting,emote,
  languageChanged:hud.languageChanged,closePanel:hud.closePanel,openPanel:hud.openPanel,
  bottomInset:()=>host.hidden?0:win.innerHeight-hud.box.getBoundingClientRect().top
 }
}

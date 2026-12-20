import {MOUSE} from 'three'
import {weaponRack} from './rack.js'
import {pilot} from './control.mjs'
import {pilotRig} from './rig.js'

const phases={ready:'就緒',attack:'攻擊中',draw:'取出中',stow:'收納中',stowed:'已收納',guard:'防禦中',emote:'演出中'}
const directions=new Set(['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'])
const held=new Set([...directions,'ShiftLeft','ShiftRight','Space'])
function text(el,value){
 if(el.dataset.label!==value){el.dataset.label=value;el.textContent=value}
}
function press(el,down){
 const v=String(down)
 if(el.getAttribute('aria-pressed')!==v)el.setAttribute('aria-pressed',v)
}

export function actionDeck(surface,view,ui,enter,leave){
 const machine=pilot(),keys=new Set(),guards=new Set(),attacks=new Set()
 const rack=weaponRack(ui,button,machine)
 const {controls}=view
 const orbitButton=controls.mouseButtons.LEFT
 const stick=ui.stick.querySelector('i')
 const emoteButtons=ui.emotes?[...ui.emotes.querySelectorAll('[data-emote]')]:[]
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let rig,enabled=false,joystick,sx=0,sy=0,saved
 const focus=()=>ui.stage.focus({preventScroll:true})
 const snapshot=()=>machine.frame()
 function clear(){
   guards.clear();attacks.clear();keys.clear()
   joystick=null;sx=sy=0
   controls.mouseButtons.LEFT=orbitButton
   machine.releaseInputs()
 }
 function update(f){
   rack(f)
   if(ui.cover.value!==f.cover)ui.cover.value=f.cover
   if(ui.arsenal.value!==f.selected)ui.arsenal.value=f.selected
   if(ui.deck.dataset.phase!==f.phase)ui.deck.dataset.phase=f.phase
   const emoteId=f.emote||''
   if(ui.deck.dataset.emote!==emoteId)ui.deck.dataset.emote=emoteId
   for(const btn of emoteButtons)press(btn,btn.dataset.emote===emoteId)
   const status=f.phase!=='ready'?phases[f.phase]:f.flying?'飛行中':f.dx||f.dy?'移動中':phases.ready
   text(ui.modeState,status)
   text(ui.equip.querySelector('span'),f.armed?'收納':'取出')
   text(ui.strike.querySelector('span'),f.selected==='blades'?'斬擊':'開火')
   text(ui.fly.querySelector('span'),f.flying?'降落':'飛行')
   press(ui.fly,f.flying)
   press(ui.guard,f.guarding)
   const firing=String(f.phase==='attack'||f.counter!==undefined)
   if(ui.strike.dataset.active!==firing)ui.strike.dataset.active=firing
   stick.style.transform='translate('+f.dx*57+'%,'+(-f.dy*57)+'%)'
 }
 function reset(){
   clear()
   machine.reset()
   rig.reset()
   view.orbit(0,4)
   update(snapshot())
 }
 function toggle(){
   enabled=!enabled
   document.documentElement.classList.toggle('piloting',enabled)
   ui.deck.hidden=!enabled
   ui.footer.hidden=enabled
   press(ui.pilot,enabled)
   text(ui.pilot.querySelector('span'),enabled?'返回動作庫':'操控')
   if(enabled){
     saved={view:view.mode(),position:surface.camera.position.clone(),target:controls.target.clone(),up:surface.camera.up.clone()}
     enter()
     view.edits.release()
     rig??=pilotRig(surface,controls,ui.deck)
     reset()
     rig.layout()
     focus()
   }else{
     clear()
     rig.release()
     view.orbit(20,5,saved.view)
     controls.target.copy(saved.target)
     surface.camera.up.copy(saved.up)
     surface.camera.position.copy(saved.position)
     controls.update()
     leave()
     ui.pilot.focus({preventScroll:true})
   }
 }
 function button(command){
   return ()=>{command();focus()}
 }
 ui.pilot.onclick=toggle
 ui.centerPilot.onclick=button(reset)
 ui.fly.onclick=button(machine.fly)
 ui.equip.onclick=button(machine.equip)
 ui.cover.onchange=button(()=>machine.selectCover(ui.cover.value))
 ui.arsenal.onchange=button(()=>machine.choose(ui.arsenal.value))
 function emote(id){
   guards.clear();attacks.clear()
   machine.emote(id)
 }
 for(const btn of emoteButtons){
   btn.onclick=button(()=>emote(btn.dataset.emote))
 }
 function hold(set,down,id){
   const old=set.size
   if(down)set.add(id)
   else set.delete(id)
   if(Boolean(old)!==Boolean(set.size)){
      if(set===guards){
        attacks.clear()
        machine.guard(!!set.size)
      }
      else if(set.size)machine.attack()
   }
 }
 function bind(el,set){
   el.onpointerdown=e=>{
     if(e.button!==0)return
     e.preventDefault()
     focus()
     el.setPointerCapture(e.pointerId)
     hold(set,true,e.pointerId)
   }
   el.onpointerup=el.onpointercancel=el.onlostpointercapture=e=>hold(set,false,e.pointerId)
   // Assistive activation without a pointer.
   el.onclick=e=>{
     if(e.detail!==0||e.pointerType)return
     if(set===attacks)machine.attack()
     else hold(guards,!guards.has('toggle'),'toggle')
   }
 }
 bind(ui.guard,guards)
 bind(ui.strike,attacks)
 function move(e){
   if(e.pointerId!==joystick)return
   const r=ui.stick.getBoundingClientRect()
   sx=(e.clientX-r.left-r.width/2)/(r.width*.31)
   sy=(r.top+r.height/2-e.clientY)/(r.height*.31)
   if(Math.hypot(sx,sy)<.12)sx=sy=0
 }
 ui.stick.onpointerdown=e=>{
   if(e.button!==0||joystick!=null)return
   e.preventDefault();focus()
   joystick=e.pointerId
   ui.stick.setPointerCapture(joystick)
   move(e)
 }
 ui.stick.onpointermove=move
 ui.stick.onpointerup=ui.stick.onpointercancel=ui.stick.onlostpointercapture=e=>{
   if(joystick===e.pointerId){joystick=null;sx=sy=0}
 }
 function key(e,down){
   if(!enabled||down&&(e.metaKey||e.ctrlKey||e.altKey||e.target.matches('input,select')))return
   const code=e.code
   if(down&&code.startsWith('Shift')&&e.target!==ui.stage)return
   if(held.has(code)){
     if(down&&code==='Space'&&e.target.matches('button'))return
     if(down)keys.add(code)
     else keys.delete(code)
     if(code.startsWith('Shift')){
        // OrbitControls swaps pan and rotate while Shift is down. Keep the
        // primary drag available for orbiting during a held guard.
        controls.mouseButtons.LEFT=keys.has('ShiftLeft')||keys.has('ShiftRight')?MOUSE.PAN:orbitButton
        hold(guards,down,code)
     }
     if(code==='Space'&&(!down||!e.repeat))hold(attacks,down,code)
   }else{
     const digit=/^(?:Digit|Numpad)([1-9])$/.exec(code)
     const fn={KeyQ:machine.cycleCover,KeyE:machine.equip,KeyF:machine.fly,KeyR:machine.cycleBank,Home:reset}[code]
     if(fn){if(down&&!e.repeat)fn()}
     else if(digit){if(down&&!e.repeat)machine.digit(Number(digit[1]))}
     else return
   }
   e.preventDefault()
 }
 window.addEventListener('keydown',e=>key(e,true))
 window.addEventListener('keyup',e=>key(e,false))
 window.addEventListener('blur',clear)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()})
 new ResizeObserver(()=>{if(enabled)rig.layout()}).observe(ui.deck)
 window.addEventListener('resize',()=>{if(enabled)rig.layout()})
 const axis=(first,second)=>+(keys.has(first)||keys.has(second))
 function tick(dt,state){
   machine.tick(dt,sx+axis('KeyD','ArrowRight')-axis('KeyA','ArrowLeft'),sy+axis('KeyW','ArrowUp')-axis('KeyS','ArrowDown'),!!attacks.size)
   const f=snapshot()
   update(f)
   if(reduced.matches&&f.clip==='Float')f.t=0
   rig.paint(f,dt,reduced.matches?{...state,reduced:true}:state)
 }
 return {toggle,tick,snapshot,emote,get enabled(){return enabled}}
}

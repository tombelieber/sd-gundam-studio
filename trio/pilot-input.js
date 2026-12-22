import {MOUSE} from 'three'

const movement=new Set(['KeyA','KeyD','KeyW','KeyS','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'])
const held={Space:'fire',ShiftLeft:'guard',ShiftRight:'guard',KeyV:'flight'}
export const signalKeys={Z:'wave',X:'salute',C:'thanks',B:'roger',N:'gather',M:'heal',J:'ultimate',K:'gg'}
const maneuvers={KeyG:'dash',KeyT:'arrival',KeyL:'flip'}

// The playfield remains an OrbitControls surface. A short click may fire,
// but only the dedicated action key and pad own a continuous trigger.
export function pilotInput({canvas,buttons,hud,machine,enabled,reset}){
 const win=canvas.ownerDocument.defaultView,doc=canvas.ownerDocument
 const listener=new AbortController()
 const on=(el,type,fn,capture=false)=>el.addEventListener(type,fn,{capture,signal:listener.signal})
 const keys=new Set(),pointers=new Set()
 const {box,stick,fire,guard,fly,menu}=hud
 const orbit=buttons?.LEFT
 const axes={x:0,y:0}
 let joystick=null,sx=0,sy=0,bounds,tap,flightPress
 const focus=()=>canvas.focus({preventScroll:true})
 function shiftOrbit(){
  // OrbitControls normally changes rotate to pan under Shift.
  if(buttons)buttons.LEFT=keys.has('ShiftLeft')||keys.has('ShiftRight')?MOUSE.PAN:orbit
 }
 function clear(){
  keys.clear()
  pointers.clear()
  shiftOrbit()
  joystick=tap=flightPress=null
  sx=sy=axes.x=axes.y=0
  hud.steer(0,0)
 }
 function release(){
  clear()
  machine.release()
 }
 const home=()=>{clear();reset();focus()}
 const axis=(a,b)=>+(keys.has(a)||keys.has(b))
 function direction(){
  const h=sx+axis('KeyD','ArrowRight')-axis('KeyA','ArrowLeft')
  const v=sy+axis('KeyW','ArrowUp')-axis('KeyS','ArrowDown')
  const scale=Math.max(1,Math.hypot(h,v))
  const x=h/scale,y=v/scale
  if(x!==axes.x||y!==axes.y){
   axes.x=x
   axes.y=y
   hud.steer(x,y)
  }
  return axes
 }
 function steer(e){
  if(e.pointerId!==joystick)return
  sx=(e.clientX-bounds.left-bounds.width/2)/(.29*bounds.width)
  sy=(bounds.top+bounds.height/2-e.clientY)/(.29*bounds.height)
  if(Math.hypot(sx,sy)<.13)sx=sy=0
 }
 function bind(el,down,up,activate){
  on(el,'pointerdown',e=>{
   if(e.button!==0||!enabled())return
   e.preventDefault()
   focus()
   el.setPointerCapture(e.pointerId)
   down(e)
  })
  for(const end of ['pointerup','pointercancel','lostpointercapture'])on(el,end,up)
  if(activate)on(el,'click',e=>{
   if(e.detail===0&&!e.pointerType&&enabled())activate()
  })
 }
 bind(stick,e=>{
  if(joystick!==null)return
  joystick=e.pointerId
  bounds=stick.getBoundingClientRect()
  steer(e)
 },e=>{if(e.pointerId===joystick){joystick=null;sx=sy=0}})
 on(stick,'pointermove',steer)
 for(const [el,kind] of [[guard,'guard'],[fire,'fire']]){
  bind(el,e=>machine.hold(kind,e.pointerId,true),e=>machine.hold(kind,e.pointerId,false),()=>{
   if(kind==='fire')machine.attack()
   else machine.hold(kind,'assist',!machine.state.guarding)
  })
 }
 bind(fly,e=>{
  if(flightPress)return
  flightPress={id:e.pointerId,at:e.timeStamp}
  machine.hold('flight',e.pointerId,true)
 },e=>{
  if(e.pointerId!==flightPress?.id)return
  const tap=e.type==='pointerup'&&e.timeStamp-flightPress.at<280
  flightPress=null
  if(tap)machine.toggleFlight()
  machine.hold('flight',e.pointerId,false)
 },machine.toggleFlight)
 on(menu,'pointerdown',release)
 on(menu,'change',()=>{machine.select(menu.value);focus()})
 on(box,'click',e=>{
  const el=e.target.closest('button')
  if(!el||!enabled())return
  const {slot,action,command}=el.dataset
  if(slot)machine.select(+slot)
  else if(action)machine.perform(action)
  else if(command==='cycle')machine.select('cycle')
  else if(command==='stow')machine.stow()
  else if(command==='reset')home()
  else if(command==='cover')machine.cycleCover()
  else return
  if(e.detail>0)focus()
 })

 // Capture before orbit's start callback can dismiss a panel. Never turn
 // the click that closed a panel into a shot.
 on(win,'pointerdown',e=>{
  if(e.target!==canvas){
   tap=null
   if(!box.contains(e.target)&&(keys.size||joystick!==null||flightPress||machine.state.guarding||machine.state.firing))release()
   return
  }
  if(!enabled()){tap=null;return}
  pointers.add(e.pointerId)
  tap=pointers.size===1&&e.button===0&&e.pointerType==='mouse'&&!e.ctrlKey&&!e.altKey&&!e.metaKey
   ?{x:e.clientX,y:e.clientY,id:e.pointerId}:null
 },true)
 function moved(e){
  return Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>5
 }
 on(win,'pointermove',e=>{if(tap?.id===e.pointerId&&moved(e))tap=null})
 on(win,'pointerup',e=>{
  pointers.delete(e.pointerId)
  if(!tap||tap.id!==e.pointerId)return
  const shot=e.target===canvas&&e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!moved(e)&&enabled()
  tap=null
  if(shot)machine.attack()
 })
 on(win,'pointercancel',e=>{pointers.delete(e.pointerId);tap=null})
 on(win,'keydown',e=>{
  if(e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||e.isComposing||!enabled())return
  if(e.target.closest?.('input,textarea,select,[contenteditable=true],[role=dialog]'))return
  const code=e.code,kind=held[code]
  if(e.target.closest?.('button,a')&&(kind||movement.has(code)))return
  if(e.repeat||keys.has(code)){
   if(keys.has(code))e.preventDefault()
   return
  }
  if(movement.has(code)||kind){
   keys.add(code)
   if(kind==='guard')shiftOrbit()
   if(kind)machine.hold(kind,code,true)
  }else if(code==='KeyR')machine.select('cycle')
  else if(code==='KeyF')machine.toggleFlight()
  else if(code==='KeyE')machine.stow()
  else if(code==='KeyQ'&&machine.state.covers.length>1)machine.cycleCover()
  else if(code==='KeyQ')machine.perform('dash')
  else if(code==='Home')home()
  else if(maneuvers[code])machine.perform(maneuvers[code])
  else if(/^Key[A-Z]$/.test(code)&&signalKeys[code[3]])machine.perform(signalKeys[code[3]])
  else if(/^(Digit|Numpad)[0-9]$/.test(code))machine.select(+code.at(-1)||10)
  else if(code==='Minus'||code==='NumpadSubtract')machine.select(11)
  else return
  e.preventDefault()
 })
 on(win,'keyup',e=>{
  if(!keys.delete(e.code))return
  const kind=held[e.code]
  if(kind==='guard')shiftOrbit()
  if(kind)machine.hold(kind,e.code,false)
 })
 on(win,'blur',release)
 on(win,'pagehide',release)
 on(doc,'visibilitychange',()=>{if(doc.hidden)release()})
 return {direction,clear,release,destroy(){clear();listener.abort()}}
}

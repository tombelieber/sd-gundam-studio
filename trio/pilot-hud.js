import {pilotCSS} from './pilot-style.js'
import {pilotIcon as icon} from './pilot-icons.js'
import {signalKeys} from './pilot-input.js'

const melee=new Set(['arondight','arondightEX','flashSaber','palmaSword','lacerta','sweep','staff','griffon','justiceEX','sabers'])
const command=(id,key,op='')=>'<button type="button" class="tc-'+id+'" data-command="'+op+'" aria-keyshortcuts="'+key+'">'+icon(id)+'</button>'
const keycap=key=>'<kbd aria-hidden="true">'+key+'</kbd>'
function label(el,title,key){
 el.title=key?title+' · '+key:title
 el.setAttribute('aria-label',title)
}
const press=(el,active)=>el.setAttribute('aria-pressed',String(active))

export function pilotHUD({unit,host,canvas,actions,actionLabel,tr,onPanel},machine,release){
 const doc=host.ownerDocument
 const clips=new Map(actions.map(a=>[a.id,a]))
 const name=id=>actionLabel(clips.get(id))
 const box=doc.createElement('div')
 box.className='trio-controls'
 box.dataset.unit=unit
 box.setAttribute('role','group')
 box.innerHTML='<style>'+pilotCSS+'</style>'+
  '<div class="tc-wheel" role="group" aria-keyshortcuts="W A S D ArrowLeft ArrowRight ArrowUp ArrowDown"><i></i>'+keycap('WASD')+'</div>'+
  '<div class="tc-dock"><div class="tc-slots" role="group">'+
  '<button type="button" class="tc-bank" data-command="cycle" aria-keyshortcuts="R">'+
    keycap('R')+icon('cycle')+'<i aria-hidden="true"><b></b><b></b><b></b></i></button>'+
  [1,2,3,4].map(n=>'<button type="button" data-slot="'+n+'" aria-keyshortcuts="'+n+'"></button>').join('')+
  '</div><div class="tc-line">'+
  '<label class="tc-pick"><div><span></span><small></small></div><select></select></label>'+
  '<button type="button" class="tc-cover" data-command="cover" aria-keyshortcuts="Q"></button>'+
  '<button type="button" class="tc-emote" aria-haspopup="dialog">'+icon('emote')+'</button>'+
  command('reset','Home','reset')+'</div></div>'+
  '<div class="tc-pad">'+command('guard','Shift')+command('flight','F V')+command('dash','G','')+
  command('stow','E','stow')+command('strike','Space')+'</div>'+
  '<dialog class="tc-panel" aria-labelledby="tc-title"><h2><span id="tc-title"></span><button type="button">'+icon('close')+'</button></h2>'+
  '<div class="tc-signals"></div></dialog>'
 host.append(box)
 const get=s=>box.querySelector(s)
 const stick=get('.tc-wheel'),knob=get('.tc-wheel i'),fire=get('.tc-strike'),fly=get('.tc-flight')
 const guard=get('.tc-pad .tc-guard'),cover=get('.tc-cover'),stow=get('.tc-stow')
 const dash=get('.tc-dash'),bank=get('.tc-bank'),menu=get('select'),opener=get('.tc-emote')
 const slotButtons=[...box.querySelectorAll('[data-slot]')]
 const dots=[...bank.querySelectorAll('b')]
 const panel=get('dialog'),close=get('h2 button'),signals=get('.tc-signals')
 const {state}=machine,{rack}=state
 cover.hidden=state.covers.length===1
 dash.dataset.action='dash'
 for(const [el,key] of [[fire,'Space'],[fly,'F'],[guard,'Shift'],[dash,'G'],[stow,'E']]){
  el.insertAdjacentHTML('beforeend',keycap(key))
 }
 const gestures=[],shortcuts={...signalKeys,T:'arrival',L:'flip'}
 for(const [key,id] of Object.entries(shortcuts)){
  const button=doc.createElement('button')
  button.type='button'
  button.setAttribute('aria-keyshortcuts',key)
  button.innerHTML='<span></span>'+keycap(key)
  button.dataset.emote=id
  signals.append(button)
  gestures.push(button)
 }
 function closePanel(){
  if(!panel.open)return false
  panel.close()
  onPanel?.(false)
  canvas.focus({preventScroll:true})
  return true
 }
 function openPanel(){
  if(panel.open)return
  release()
  panel.showModal()
  onPanel?.(true)
 }
 opener.onclick=openPanel
 panel.oncancel=e=>{e.preventDefault();closePanel()}
 close.onclick=closePanel
 panel.onkeydown=e=>{
  if(e.repeat||e.metaKey||e.altKey||e.ctrlKey||e.isComposing||!/^Key[A-Z]$/.test(e.code))return
  const id=shortcuts[e.code[3]]
  if(!id)return
  e.preventDefault()
  closePanel()
  machine.perform(id)
 }
 panel.onclick=e=>{
  if(e.target===panel){
   const rect=panel.getBoundingClientRect()
   if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closePanel()
   return
  }
  const id=e.target.closest('[data-emote]')?.dataset.emote
  if(id){closePanel();machine.perform(id)}
 }
 function refresh(){
  const {selected,guarding,flying,cover:side,parked:stowed,firing,active}=state
  const type=side==='L'?tr('Left shield','左盾'):side==='both'?tr('Paired shields','雙盾'):tr('Physical shield','實體盾')
  label(bank,tr('Cycle weapon bank','切換武裝組')+' '+(rack.bank+1)+'/3','R')
  bank.dataset.bank=rack.bank
  dots.forEach((dot,i)=>dot.toggleAttribute('data-on',i===rack.bank))
  slotButtons.forEach((button,i)=>{
   const id=rack.slots[i]
   if(button.dataset.choice!==id){
    button.dataset.choice=id
    button.innerHTML=keycap(i+1)+icon(id)
   }
   press(button,id===selected)
   label(button,name(id),i+1)
  })
  menu.value=selected
  get('.tc-pick span').textContent=name(selected)
  get('.tc-pick').title=name(selected)
  const pending=!firing&&machine.pendingFire
  const requested=machine.requested
  get('.tc-pick small').textContent=firing?tr('Firing','攻擊中'):pending?tr('Preparing','準備攻擊'):
   requested?'→ '+name(requested):guarding?tr('Guarding','防禦中')+' · '+type:
   state.emote||['dash','arrival','flip'].includes(active)?name(active):stowed?tr('Stowed','已收納'):
   flying?tr('Flying','飛行中'):tr('Ready','就緒')
  label(cover,tr('Change shield','切換盾牌')+' · '+type,'Q')
  cover.innerHTML=icon(side==='L'?'guard':side)
  label(guard,tr('Hold to guard','按住防禦')+' · '+type,'Shift')
  label(stow,stowed?tr('Draw rifle','拔槍'):tr('Stow rifle','收槍'),'E')
  stow.querySelector('svg').style.transform=stowed?'rotate(180deg)':''
  label(fly,flying?tr('Land','降落'):tr('Fly','飛行'),'F')
  fly.title+=' · '+tr('Tap to toggle flight or hold to fly','輕觸切換飛行，或按住飛行')+' · V'
  label(fire,melee.has(selected)?tr('Strike','斬擊'):tr('Fire','開火'),'Space')
  fire.dataset.firing=String(firing)
  fire.setAttribute('aria-busy',String(pending))
  fire.disabled=!machine.canFire()
  press(guard,guarding)
  press(stow,stowed)
  press(fly,flying)
  press(dash,active==='dash')
  press(opener,!!state.emote)
  for(const button of gestures)press(button,active===button.dataset.emote)
 }
 function languageChanged(){
  box.setAttribute('aria-label',tr('Pilot controls','操控'))
  label(stick,tr('Move','移動'),'WASD')
  label(dash,tr('Dash','突進'),'G')
  label(get('.tc-reset'),tr('Reset position','重設位置'),'Home')
  label(menu,tr('Select weapon','選擇武器'))
  get('.tc-slots').setAttribute('aria-label',tr('Weapon shortcuts','武裝快捷鍵'))
  label(opener,tr('Moves & emotes','動作及表情'))
  get('#tc-title').textContent=opener.title
  label(close,tr('Close','關閉'),'Esc')
  for(const button of gestures)button.firstElementChild.textContent=name(button.dataset.emote)
  menu.replaceChildren(...rack.weapons.map(id=>{
   const option=doc.createElement('option')
   option.value=id
   option.textContent=name(id)
   return option
  }))
  refresh()
 }
 function steer(x,y){
  knob.style.transform='translate('+x*60+'%,'+(-y*60)+'%)'
 }
 languageChanged()
 return {box,stick,guard,fly,fire,menu,panel,steer,refresh,languageChanged,openPanel,closePanel}
}

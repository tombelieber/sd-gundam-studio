import {icon} from '../ui/icons.js'
import {speeds} from './transport.js'
import {suitName} from './locale.js'

const doc=document.documentElement
const tabNames=['menu','states','joints','camera']
const pressed=(el,yes)=>el.setAttribute('aria-pressed',String(yes))
const number=n=>String(n).padStart(2,'0')
const speaker=muted=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3Z M'+(muted?'16 10l5 5m0-5-5 5':'15 8q4 4 0 8m3-11q7 7 0 14')+'"/></svg>'
function make(parent,tag,content,style){
 const el=document.createElement(tag)
 if(style)el.className=style
 if(content!==undefined)el.textContent=content
 parent.append(el)
 return el
}
function label(el,text){
 el.title=text
 el.setAttribute('aria-label',text)
}

export function studioConsole(ctx,kit,pack,editor){
 const {unit,ui,o,read,tr,actions,app,actionLabel}=ctx
 const deck=kit||pack,body=ui.panelBody
 const art=clip=>'trio/'+unit+'/clips/'+clip.id+'.webp'
 let frame=-1
 function timeline(){
  const {clip,t}=read()
  const f=Math.round(t*60)
  if(f===frame)return
  frame=f
  ui.meter.value=f
  ui.meter.style.setProperty('--progress',(100*f/+ui.meter.max).toFixed(3)+'%')
  ui.now.textContent=t.toFixed(2)
  ui.meter.setAttribute('aria-valuetext',t.toFixed(2)+' / '+clip.duration.toFixed(2))
 }
 function labels(){
  const {clip,queued,playing,piloting,muted,loop,tab,rate}=read()
  document.title=suitName(doc.lang,unit)
  ui.stage.setAttribute('aria-label',document.title+' 3D')
  for(const [id,en,zh] of [
   ['menu',kit?'Parts':'Actions',kit?'零件':'動作'],['states','States','形態'],['joints','Joints','關節'],
   ['camera','Cameras','鏡頭'],['theme','Background','背景'],['clay','Clay','灰模'],['show','Hide interface','隱藏介面'],
   ['restore','Show interface','顯示介面'],['step','Next frame','下一幀'],['stepBack','Previous frame','上一幀'],
   ['loop','Loop','循環'],['speed','Speed','速度'],['meter','Timeline','時間軸'],['sound',muted?'Sound':'Mute',muted?'音效':'靜音'],
   ['play',playing?'Pause':'Play',playing?'暫停':'播放'],['dismiss','Close','關閉']
  ])label(ui[id],tr(en,zh))
  for(const key of tabNames){
   const el=ui[key]
   el.setAttribute('aria-expanded',String(tab===key))
   if(key!=='menu')el.querySelector('span').textContent=el.title
  }
  if(tab)ui.panelTitle.textContent=ui[tab].title
  ui.play.innerHTML=icon(playing?'pause':'play')
  const toggle=piloting?tr('Exit','退出'):tr('Pilot','操控')
  label(ui.pilotToggle,toggle)
  ui.pilotToggle.innerHTML=icon(piloting?'exit':'rig')+toggle+'<kbd aria-hidden="true">P</kbd>'
  ui.pilotToggle.hidden=!!deck
  ui.sound.innerHTML=speaker(muted)
  ui.dock.hidden=piloting;ui.controls.hidden=!piloting
  for(const [el,on] of [[ui.loop,loop],[ui.sound,!muted],[ui.clay,o.clay],[ui.pilotToggle,piloting],[ui.theme,o.paper]])pressed(el,on)
  const title=deck?.label()
  ui.seq.textContent=title?.sequence??number(actions.indexOf(clip)+1)+' / '+actions.length
  ui.cue.textContent=queued?'→ '+actionLabel(queued):title?.title??actionLabel(clip)
  ui.cue.setAttribute('aria-busy',String(!!queued))
  if(tab){
   const active=body.querySelector('.kit-current')
   if(active){
    active.textContent=actionLabel(queued||clip)
    active.parentNode.ariaLabel=tr('States','形態')+' · '+active.textContent
    active.parentNode.setAttribute('aria-busy',String(!!queued))
   }
   if(!pack)for(const b of body.querySelectorAll('[data-clip]'))pressed(b,b.dataset.clip===(queued||clip).id)
  }
  ui.menu.title+=' · '+ui.cue.textContent
  ui.menu.setAttribute('aria-label',ui.menu.title)
  const plate=kit?.currentPlate()
  const src=plate?'trio/'+unit+'/plates/'+plate+'.webp':art(clip)
  if(ui.thumb.getAttribute('src')!==src){ui.thumb.hidden=false;ui.thumb.src=src}
  ui.speed.textContent=speeds.find(([n])=>rate===n)[1]+'×'
  ui.meter.max=Math.round(clip.duration*60)
  ui.length.textContent=clip.duration.toFixed(2)
  doc.dataset.paper=o.paper?'yes':'no'
  frame=-1
  timeline()
 }
 function grid(title){
  if(title)make(body,'h3',title)
  const group=make(body,'div',undefined,'grid')
  return (text,go,active,key)=>{
   const b=make(group,'button',text)
   if(key)b.insertAdjacentHTML('afterbegin',icon(key))
   if(active!==undefined)pressed(b,active)
   b.onclick=go
   return b
  }
 }
 function cameras(){
  const add=grid()
  const shots=[
   ['Reframe','重新構圖','home'],['Close-up','特寫','zoom',.32,.04,1,true],
   ['Front','正面','front',0,0],['Rear','背面','back',Math.PI,0],
   ['Left','左側','side',Math.PI/2,0],['Right','右側','side',-Math.PI/2,0],
   ['Above','俯視','fold',0,1.55],['Below','仰視','fold',0,-1.55]
  ]
  for(const [en,cn,key,...args] of shots){
   if(en==='Close-up'&&o.plates)continue
   add(tr(en,cn),()=>{ctx.close();ctx.home(...args)},undefined,key).dataset.shot=en
  }
  const row=grid(tr('Playback','播放'))
  for(const [key,en,cn,symbol] of [['spin','Orbit','自轉','spin'],['cinema','Tracking shot','運鏡','film'],['showFX','Effects','光效','spark']]){
   if(key==='cinema'&&deck)continue
   row(tr(en,cn),()=>{
    if(key==='spin')app.release()
    o[key]=!o[key]
    if(key==='cinema'){
     o.spin=false
     if(!o.cinema)ctx.home()
    }
    ctx.close()
   },o[key],symbol).dataset.toggle=key
  }
 }
 function rates(){
  const add=grid()
  for(const [scale,text] of speeds)add(text+'×',()=>{ctx.setRate(scale);ctx.close()},scale===read().rate).dataset.rate=scale
 }
 function library(tab){
  const kinds=tab==='states'?['state']:['attack','motion','emote']
  const groups={attack:tr('Armament','武裝'),motion:tr('Flight & defense','飛行及防禦'),emote:tr('Emotes','動作表情')}
  for(const kind of kinds){
   if(groups[kind])make(body,'h3',groups[kind])
   const grid=make(body,'div',undefined,'grid cards')
   for(const clip of actions){
    if(clip.type!==kind)continue
    const b=make(grid,'button')
    b.dataset.clip=clip.id
    pressed(b,read().clip===clip)
    const img=make(b,'img')
    img.alt='';img.loading='lazy';img.decoding='async';img.onerror=()=>img.hidden=true;img.src=art(clip)
    make(b,'b',actionLabel(clip))
    const meta=make(b,'small')
    make(meta,'span',number(actions.indexOf(clip)+1))
    make(meta,'span',clip.duration.toFixed(2)+' s')
    b.onclick=()=>ctx.choose(clip.id)
   }
  }
 }
 ui.thumb.onerror=()=>ui.thumb.hidden=true
 for(const id of [...tabNames,'speed']){
  ui[id].onclick=()=>read().tab===id?ctx.close():ctx.open(id)
 }
 ui.dismiss.onclick=()=>ctx.close()
 function panel(tab){
  ui.panel.hidden=!tab
  if(!tab){
   delete doc.dataset.panel
   return
  }
  doc.dataset.panel=ui.panel.dataset.tab=tab
  body.replaceChildren()
  if(tab==='camera')cameras()
  else if(tab==='speed')rates()
  else if(tab==='joints')editor.panel(body,tab)
  else if(deck)deck.panel(body,tab)
  else library(tab)
  body.scrollTop=0
 }
 return {labels,panel,timeline}
}

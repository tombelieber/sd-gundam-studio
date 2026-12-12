import {icon,attachIcons} from './icons.js'
export const expanded=(el,on)=>el.setAttribute('aria-expanded',String(on))
export const active=(el,on)=>el.setAttribute('aria-pressed',String(!!on))
export function fill(input){
 const k=(+input.value-Number(input.min||0))/(+input.max-Number(input.min||0))
 input.style.setProperty('--fill',100*k+'%')
}
export function crossfade(){
 for(const control of document.querySelectorAll('input[type=range]'))fill(control)
}
export function panels(ui,album,onPick,onLayout,onOpen){
 attachIcons()
 const tabs=[[ui.menu,ui.library,'動作庫'],[ui.lens,ui.camera,'鏡頭'],[ui.rig,ui.pose,'關節'],[ui.glow,ui.light,'光翼']]
 let selected=null
 function show(next,restoreFocus=false){
    const before=selected
    selected=next
    ui.tray.hidden=!next
    ui.tray.dataset.group=next?.id||''
    for(const [opener,surface,title] of tabs){
       const visible=next===surface
       surface.hidden=!visible
       expanded(opener,visible)
       if(visible)ui.panelTitle.textContent=title
       if(restoreFocus&&before===surface)opener.focus({preventScroll:true})
    }
    ui.tray.scrollTop=0
    if(next)onOpen(next)
    onLayout()
 }
 function close(focus=false){if(selected)show(null,focus)}
 for(const [opener,surface] of tabs)opener.onclick=()=>{
    const next=selected===surface?null:surface
    show(next)
    if(next&&opener.matches(':focus-visible')){
       const first=next.querySelector('[aria-pressed=true]:enabled,button:enabled,select')
       first?.focus({preventScroll:true})
    }
 }
 ui.tray.querySelector('.close').onclick=()=>close(true)
 const cards=album.map((entry,i)=>{
   const btn=document.createElement('button')
   const img=new Image()
   img.src=entry.shot;img.alt='';img.draggable=false
   btn.append(img,entry.title)
   btn.dataset.action=entry.name
   btn.title=entry.title+' · '+entry.span.toFixed(1)+'s'
   btn.onclick=()=>{close(true);onPick(i)}
   ui.cards.append(btn)
   return btn
 })
 function choose(index){
    const item=album[index]
    ui.poster.src=item.shot
    ui.name.textContent=item.title
    ui.index.textContent=(index+1+'').padStart(2,'0')+' / '+(''+album.length).padStart(2,'0')
    ui.menu.setAttribute('aria-label','動作庫 · '+item.title)
    cards.forEach((btn,i)=>active(btn,index===i))
    ui.meter.max=Math.round(item.span*item.rate)
    ui.end.textContent=item.span.toFixed(2)
 }
 function controls(playing){
    const name=playing?'暫停':'播放'
    ui.play.innerHTML=icon(playing?'pause':'play')
    ui.play.setAttribute('aria-label',name)
    ui.play.title=name+' · Space'
 }
 function progress(t){
   ui.meter.value=Math.round(t*60)
   ui.meter.setAttribute('aria-valuetext',t.toFixed(2)+' 秒')
   ui.now.textContent=t.toFixed(2)
   fill(ui.meter)
 }
 function minimal(on){
    if(on)close()
    document.documentElement.classList.toggle('minimal',on)
    ui.showUI.hidden=!on
    onLayout()
 }
 ui.hideUI.onclick=()=>minimal(true)
 ui.showUI.onclick=()=>minimal(false)
 const observer=new ResizeObserver(onLayout)
 for(const node of [ui.tray,ui.transport,ui.heading,ui.utilities])observer.observe(node)
 return {close,choose,controls,progress,minimal,get selected(){return selected}}
}

export function measureInsets(ui,director){
 const r=ui.transport.getBoundingClientRect()
 if(!r.width)return {t:0,r:0,l:0,b:0}
 const w=innerWidth,h=innerHeight
 const panel=ui.tray.getBoundingClientRect()
 const bottom=panel.width&&w<768&&!(h<=515&&w>h)
 const b=Math.max(0,h-(bottom?panel.top:r.top)+(director?0:8))
 const narrow=w/h<1.37||w<767
 const header=Math.max(ui.heading.getBoundingClientRect().bottom,ui.utilities.getBoundingClientRect().bottom)
 const t=narrow?header+7:Math.min(.076*h,header+4)
 return {t,b,r:!bottom&&panel.width?w-panel.left+10:0,l:0}
}

import {webgl2UnavailableMessage} from './arena/webgl-context.mjs'
import {actionDeck} from './pilot/deck'
import {stage} from './stage/player'
import {recording} from './stage/take'
import {inspection} from './stage/inspect'
import {inspector} from './stage/joints'
import {stillTimes} from './stage/cameras'
import {panels,active,crossfade} from './ui/panels'

const params=new URLSearchParams(location.search)
const ui=Object.fromEntries([...document.querySelectorAll('[id]')].map(el=>[el.id,el]))
const album=JSON.parse(ui.libraryData.textContent)
ui.libraryData.remove()
const doc=document.documentElement
const sequence=Object.fromEntries(album.map((s,i)=>[s.name,i]))
const views={Unfurl:[22,4],Arrival:[24,6],Crosslight:[17,5],Rose:[24,2],Aegis:[18,4],Comet:[-23,6],Aurora:[-14,6],Corona:[23,1],Float:[20,2]}
const hero={Aurora:3.17,Corona:2.555,Rose:1.035,Aegis:1.71,Arrival:.6}
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))
function studio(surface){
 const view=inspection(surface,ui)
 const {controls,edits}=view
 const state={playing:false,cinema:false,match:undefined,extra:0,
    paper:doc.dataset.theme==='paper',clay:false,effects:true,clean:params.has('clean')}
 let item,seconds=0,preview=false,cine=true,speed=1,repeat=false
 const panel=panels(ui,album,select,view.offset,el=>{
   if(el===ui.pose){
      pause()
      spin(false)
      pose.refresh()
      crossfade()
   }else if(el===ui.library){pause();spin(false)}
 })
 const pose=inspector(edits,ui,()=>{pause();change()})
 function change(){
   const folded=edits.opening()<.5
   ui.fanAuto.disabled=edits.fold===null
   ui.spread.value=edits.opening()*100
   active(ui.fold,folded)
   ui.fold.querySelector('span').textContent=folded?'展翼':'收翼'
   for(const [b,v] of [[ui.cine,cine],[ui.spin,controls.autoRotate],[ui.clay,state.clay],[ui.theme,state.paper],
      [ui.effects,state.effects],[ui.wing,state.extra],[ui.loop,repeat]])active(b,v)
   ui.wing.disabled=state.clay||!state.effects
   ui.effects.disabled=state.clay
   crossfade()
   view.invalidate()
 }
 function spin(on){
   controls.autoRotate=on
   active(ui.spin,on)
 }
 function free(reset=true){
    if(state.cinema){
       state.cinema=false
       state.match=undefined
       if(reset)view.releaseView()
       view.offset()
    }
    cine=false
    active(ui.cine,false)
 }
 function toCinema(){
   spin(false)
   state.cinema=cine=true
   active(ui.cine,true)
   view.offset()
 }
 const speeds=[1,.5,.25]
 function pause(){
    if(state.playing){
       state.playing=false
       panel.controls(false)
       view.invalidate()
    }
 }
 function play(){
   if(state.playing){pause();return}
   if(panel.selected===ui.pose||panel.selected===ui.library)panel.close()
   if((preview&&!edits.edited)||seconds>=item.span-.00001)seconds=0
   state.match=undefined
   preview=false
   if(cine)toCinema()
   state.playing=true
   panel.controls(true)
   last=performance.now()
   view.invalidate()
 }
 function select(i,initial=false){
   pause()
   edits.clear()
   spin(false)
   item=album[i]
   seconds=initial?0:hero[item.name]??item.hero
   preview=!initial
   state.match=undefined
   state.cinema=false
   state.extra=0
   panel.choose(i)
   panel.progress(seconds)
   view.orbit(...views[item.name])
   change()
   view.offset()
 }
 function scrub(t){
    pause()
    state.match=undefined
    preview=false
    seconds=clamp(t,0,item.span)
    panel.progress(seconds)
    view.invalidate()
 }
 const move=step=>scrub((Math.round(seconds*item.rate)+step)/item.rate)
 function still(i){
    select(sequence.Arrival)
    toCinema()
    scrub(stillTimes[i])
    state.match=i
    panel.close()
 }
 ui.play.onclick=play
 ui.previous.onclick=()=>move(-1)
 ui.next.onclick=()=>move(1)
 ui.meter.onpointerdown=pause
 ui.meter.oninput=()=>scrub(+ui.meter.value/item.rate)
 ui.speed.onclick=()=>{
    speed=speeds[(speeds.indexOf(speed)+1)%speeds.length]
    ui.speed.textContent=speed+'×'
 }
 ui.loop.onclick=()=>{repeat=!repeat;active(ui.loop,repeat)}
 for(const [key,angles] of Object.entries({home:[22,4],portrait:[22,5,'face'],front:[0,0],profile:[90,3],reverse:[180,2],back:[149,13,'back']})){
    ui[key].onclick=()=>{free(false);spin(false);view.orbit(...angles);panel.close()}
 }
 ui.spin.onclick=()=>{free();spin(!controls.autoRotate)}
 ui.cine.onclick=()=>{if(cine)free();else toCinema()}
 for(const btn of document.querySelectorAll('[data-shot]'))btn.onclick=()=>still(+btn.dataset.shot)
 controls.addEventListener('start',()=>{
    spin(false)
    free()
    if(panel.selected===ui.library)panel.close()
 })
 ui.theme.onclick=()=>{
    state.paper=!state.paper
    doc.dataset.theme=state.paper?'paper':'space'
    try{localStorage.setItem('atelierColor',doc.dataset.theme)}catch{}
    change()
 }
 ui.clay.onclick=()=>{state.clay=!state.clay;change()}
 ui.effects.onclick=()=>{state.effects=!state.effects;change()}
 ui.wing.onclick=()=>{state.extra=1-state.extra;change()}
 ui.fold.onclick=()=>{edits.fold=edits.opening()<.5?0:1;change()}
 ui.spread.oninput=()=>{edits.fold=1-(+ui.spread.value/100);change()}
 ui.fanAuto.onclick=()=>{edits.fold=null;change()}
 const deck=actionDeck(surface,view,ui,()=>{
   pause()
   panel.close()
   spin(false)
 },()=>{view.offset();change()})
 const minimal=()=>doc.classList.contains('minimal')
 window.addEventListener('keydown',e=>{
   if(e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented)return
   if(e.code==='KeyP'&&!e.target.matches('input,select')&&!state.clean){
      if(!e.repeat){panel.minimal(false);deck.toggle()}
      e.preventDefault()
      return
   }
   if(e.key==='Escape'){
      if(minimal())panel.minimal(false)
      else if(deck.enabled)deck.toggle()
      else if(panel.selected)panel.close(true)
      return
   }
   if(e.target.matches('input,select'))return
   if(e.key.toLowerCase()==='h')panel.minimal(!minimal())
   else if(deck.enabled)return
   else if(e.code==='Space'&&(!e.target.matches('button')||e.target===ui.play||e.target===ui.menu)){
      if(!e.repeat)play()
   }else if(e.key==='ArrowRight')move(1)
   else if(e.key==='ArrowLeft')move(-1)
   else return
   e.preventDefault()
 })
 window.addEventListener('resize',()=>view.fit(state.clean))
 document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
 let last=performance.now()
 function tick(now){
    const delta=clamp((now-last)/1000,0,.08)
    last=now
    if(!document.hidden){
       if(deck.enabled){
          deck.tick(delta,state)
          requestAnimationFrame(tick)
          return
       }
       view.loop(delta)
       if(state.playing){
          seconds+=speed*delta
          if(seconds>=item.span){
             if(repeat)seconds%=item.span
             else {seconds=item.span;pause()}
          }
          panel.progress(seconds)
          view.invalidate()
       }
       if(view.dirty){
          view.paint(item,seconds,state)
          if(panel.selected===ui.pose&&!state.playing){pose.refresh();crossfade()}
          if(panel.selected===ui.light&&edits.fold===null){
             const f=edits.opening(),folded=f<.5
             ui.spread.value=f*100
             active(ui.fold,folded)
             ui.fold.querySelector('span').textContent=folded?'展翼':'收翼'
             crossfade()
          }
       }
    }
    requestAnimationFrame(tick)
 }
 view.fit(state.clean)
 select(sequence[params.get('clip')]??0,true)
 if(params.has('shot'))still(clamp(parseInt(params.get('shot'))||0,0,stillTimes.length-1))
 else{
    if(params.has('t')||params.has('time'))scrub(Number(params.get('time')??params.get('t'))||0)
    if(params.has('v')){
       const args=params.get('v').split(',').map(Number)
       if(args.length===2&&args.every(Number.isFinite))view.orbit(args[0],clamp(args[1],-85,85))
    }
    if(params.has('cine'))toCinema()
 }
 if(params.has('glow'))state.extra=clamp(+params.get('glow')||0,0,1)
 if(params.has('fold'))edits.fold=clamp(+params.get('fold')||0,0,1)
 if(params.has('clay'))state.clay=true
 if(params.has('paper')){state.paper=true;doc.dataset.theme='paper'}
 if(params.has('qa'))window.diagnostics=()=>({
    pilot:deck.enabled?deck.snapshot():null,...state,clip:item.name,time:seconds,preview,pan:pose.target(),edited:edits.edited,controls:Object.fromEntries(
        Object.entries(surface.actor.nodes).map(([key,n])=>[key,[...n.position,...n.quaternion,...n.scale]])),
    root:surface.model.uuid,spin:controls.autoRotate,distance:controls.getDistance(),
    camera:surface.camera.projectionMatrix.toArray(),dirty:view.dirty
 })
 panel.controls(false)
 change()
 const startEmote=params.get('emote')
 if((params.has('pilot')||startEmote)&&!state.clean){
   deck.toggle()
   if(params.has('v')){
     const args=params.get('v').split(',').map(Number)
     if(args.length===2&&args.every(Number.isFinite))view.orbit(args[0],clamp(args[1],-85,85))
   }
   if(startEmote)deck.emote(startEmote)
 }
 tick(last)
 if(params.has('play')&&!deck.enabled)play()
}
async function start(){
 const surface=await stage(ui.stage,params.has('take')||params.has('qa'))
 if(params.has('take'))recording(surface,album)
 else studio(surface)
 ui.boot.remove()
 document.body.setAttribute('aria-busy','false')
}
start().catch(err=>{
 console.error(err)
 ui.boot.textContent=err?.code==='WEBGL2_UNAVAILABLE'?webgl2UnavailableMessage:'模型未能載入。請用支援 WebGL 2 嘅瀏覽器開啟。'
 document.body.setAttribute('aria-busy','false')
})

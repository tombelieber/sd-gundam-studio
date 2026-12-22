import {studioNavigation} from './navigation.js'
import {saveCatalog} from './offline.js'
import {changeover} from './changeover.js'
import {stage} from './stage.js'
import {library} from './library.js'
import {pilot} from './pilot.js'
import {poseEditor,poseCSS} from './pose-editor.js'
import {kit,kitCSS} from './kit.js'
import {packLab,packCSS} from './pack-lab.js'
import {translate,actionTitle,partName} from './locale.js'
import {studioConsole} from './console.js'
import {kitTap,stageRect} from './viewport.js'
import {attachIcons} from '../ui/icons.js'
import {frameDelta} from '../wing/score.js'
import gallery from './gallery.json' with {type:'json'}

const doc=document.documentElement
const params=new URLSearchParams(location.search)
const ui=Object.fromEntries([...document.querySelectorAll('[id]')].map(x=>[x.id,x]))
const unit=Object.hasOwn(library,params.get('unit'))?params.get('unit'):'destiny'
const {score,actions,name,code,hero}=library[unit]
const mode=params.get('view')
const language=()=>doc.lang.startsWith('zh')?'zh':'en'
const tr=(en,zh)=>translate(doc.lang,en,zh)
const actionLabel=clip=>actionTitle(doc.lang,unit,clip)
const plateName=letter=>partName(doc.lang,unit,letter)
const byId=id=>actions.find(a=>a.id===id)
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
const style=document.createElement('style')
style.textContent=kitCSS+packCSS+poseCSS
document.head.append(style)
attachIcons()
ui.code.textContent=code
document.title=ui.name.textContent=name

function fail(error){
 console.error(error)
 ui.boot.hidden=false
 ui.boot.textContent=tr('Unable to load this model.','模型載入失敗。')
 const retry=document.createElement('button')
 retry.textContent=tr('Retry','重試');retry.onclick=()=>location.reload()
 ui.boot.append(retry)
}

async function start(){
 const app=await stage(ui.stage,unit,score)
 const {options:o,sound,controls}=app
 let clip=byId('idle'),t=0,playing=false,muted=true,loop=false,rate=1,last=0
 let tab='',manualTheme=false,dirty=true,piloting=false,preview=false,auto=true
 let needsLayout=true,exploded=0,resume=null
 const transition=changeover()
 const read=()=>({clip,t,queued:transition.target,playing:playing||transition.active,rate,loop,piloting,tab,muted})
 const redraw=()=>dirty=true
 const requestLayout=()=>{needsLayout=true;redraw()}
 const ctx={app,o,unit,ui,actions,byId,params,language,tr,actionLabel,plateName,read,redraw,refresh,
  play,choose,change,present,seek,home,pause,setRate,open,close,focusJoint:(...args)=>editor.focus(...args)}
 const editor=o.pose=poseEditor(ctx)
 const inspector=mode==='Kit'?kit(ctx):null
 const lab=o.lab=mode==='Wings'?packLab(ctx):null
 const deck=inspector||lab
 const navigation=studioNavigation(history,inspector,id=>{
  if(piloting){
   if(id==='moves')operator.openPanel()
   else operator.closePanel()
  }else if(id&&id!=='moves')open(id,false)
  else close(false)
 })
 const onPanel=visible=>navigation.set(visible?'moves':'')
 const operator=deck?null:pilot({...ctx,onPanel,host:ui.controls,canvas:ui.stage,play:(id,at=0)=>play(id,true,at)})
 const dock=studioConsole(ctx,inspector,lab,editor)
 function refresh(){dock.labels();redraw()}
 function layout(){
  if(needsLayout){
   needsLayout=false
   app.layout(stageRect(ui,operator,read()))
  }
 }
 function home(...args){
  o.spin=false
  o.cinema=false
  auto=!args.length
  if(args.length)app.view(...args)
  else if(deck)deck.home()
  else if(piloting)app.view(.28,.105,innerHeight<430?1.035:1.11)
  else app.preset(gallery[unit][clip.id][preview?'hero':'play'])
  redraw()
 }
 function play(id,run=false,at){
  transition.cancel()
  const next=byId(id)||byId('idle')
  if(clip!==next)o.pose?.reset({keepSplit:mode==='Kit'})
  clip=next
  sound.stop()
  preview=!run&&at==null
  t=Math.max(0,Math.min(clip.duration,at??(run?0:clip.hero)))
  playing=run
  app.pose(clip,t)
  refresh()
 }
 function pause(){
  transition.cancel()
  playing=false;sound.stop()
  refresh()
 }
 function change(id,run,done){
  pause()
  const proceed=()=>{play(id,run);done?.()}
  if(reduced.matches||!run)proceed()
  else{
   transition.queue(clip,t,proceed,byId(id))
   refresh()
  }
 }
 // Turn a Kit state selection into a physical demonstration, then hold
 // on the catalog frame so the selected surfaces stay available to inspect.
 function present(id){
  change(id,!reduced.matches,()=>{
   if(playing)transition.hold(clip)
   else app.reframe()
  })
 }
 function choose(id){
  close()
  editor.reset()
  expand()
  change(id,!reduced.matches,()=>{if(!o.cinema)home()})
 }
 function expand(){
  if(!preview)return
  preview=false
  if(auto&&!deck&&!o.cinema&&!o.spin)home()
 }
 function seek(time){
  pause()
  expand()
  t=Math.max(0,Math.min(clip.duration,time))
  dock.timeline()
 }
 function setRate(value){
  rate=value
  sound.speed(rate)
  refresh()
 }
 function toggle(){
  if(playing||transition.active){pause();return}
  if(preview||t>=clip.duration)t=0
  expand()
  playing=true
  refresh()
 }
 function open(id,historyEntry=true){
  if(piloting)return
  const previous=tab
  if(historyEntry)navigation.set(id)
  if(id==='joints')pause()
  tab=id
  dock.panel(id)
  refresh()
  requestLayout()
  if(previous!==id&&document.activeElement?.matches(':focus-visible'))ui.dismiss.focus({preventScroll:true})
 }
 function close(historyEntry=true){
  if(!tab)return
  const previous=tab
  tab=''
  dock.panel('')
  refresh()
  requestLayout()
  if(historyEntry)navigation.set('')
  ui[previous].focus({preventScroll:true})
 }
 addEventListener('popstate',e=>navigation.pop(e.state))
 function hide(){
  close()
  operator?.release()
  ui.restore.hidden=!doc.classList.toggle('clean')
  requestLayout()
  ui.stage.focus({preventScroll:true})
 }
 function pilotMode(){
  if(!operator)return
  close()
  operator.reset()
  piloting=!piloting
  o.pilot=piloting?operator.motion:null
  if(piloting){
   resume={id:clip.id,t,playing,preview,auto,cinema:o.cinema,spin:o.spin,
    edits:o.edits,explode:o.explode,restore:app.bookmark()}
   o.pose=null;o.edits=new Map();o.explode=exploded=0
   play(operator.resting(),true,0)
   home()
  }else{
   play(resume.id,resume.playing,resume.t)
   o.pose=editor;o.edits=resume.edits;o.explode=exploded=resume.explode
   app.pose(clip,t)
   preview=resume.preview;auto=resume.auto
   resume.restore()
   o.cinema=resume.cinema;o.spin=resume.spin
   resume=null
  }
  requestLayout()
  ui.stage.focus({preventScroll:true})
 }
 controls.addEventListener('change',redraw)
 controls.addEventListener('start',()=>{
  app.release()
  o.spin=auto=false
  redraw()
 })
 if(inspector)kitTap(ui.stage,e=>{
  if(inspector.pick(e)&&!tab)open('menu')
 })
 ui.pilotToggle.onclick=pilotMode
 ui.sound.onclick=()=>{muted=!muted;sound.mute(muted);if(!muted)sound.unlock();refresh()}
 ui.theme.onclick=()=>{o.paper=!o.paper;manualTheme=true;refresh()}
 ui.clay.onclick=()=>{o.clay=!o.clay;refresh()}
 ui.loop.onclick=()=>{loop=!loop;refresh()}
 ui.play.onclick=toggle
 ui.meter.oninput=()=>seek(+ui.meter.value/60)
 ui.step.onclick=()=>seek(t+1/60)
 ui.stepBack.onclick=()=>seek(t-1/60)
 ui.show.onclick=ui.restore.onclick=hide
 document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey)return
  if(e.key==='Escape'){
   if(doc.classList.contains('clean'))hide()
   else if(tab==='menu'&&inspector?.back())return
   else if(tab)close()
   else if(operator?.closePanel())e.preventDefault()
   else if(piloting)pilotMode()
   else inspector?.back()
   return
  }
  if(e.target.matches('input,select,textarea,[contenteditable]'))return
  if(e.repeat&&e.code!=='ArrowRight'&&e.code!=='ArrowLeft')return
  if(e.code==='KeyH')return hide()
  if(e.code==='KeyP'&&!doc.classList.contains('clean'))return pilotMode()
  if(piloting)return
  if(e.code==='Home'){home();e.preventDefault();return}
  const id={ArrowRight:'step',ArrowLeft:'stepBack',Space:'play'}[e.code]
  if(id&&!(e.code==='Space'&&e.target.matches('button'))){e.preventDefault();ui[id].click()}
 })
 function theme(changes=[]){
  if(changes.some(c=>c.attributeName==='data-mode'))manualTheme=false
  if(!manualTheme)o.paper=doc.dataset.mode==='light'
  operator?.languageChanged()
  if(tab)open(tab,false)
  else refresh()
  requestLayout()
 }
 new MutationObserver(theme).observe(doc,{attributes:true,attributeFilter:['lang','data-mode']})
 const observer=new ResizeObserver(requestLayout)
 for(const el of [ui.panel,ui.dock,ui.brand,operator?.rack])if(el)observer.observe(el)
 addEventListener('resize',()=>{app.resize();requestLayout()})
 addEventListener('pagehide',e=>{
  sound.stop();last=0
  if(!e.persisted){operator?.destroy();sound.dispose();controls.dispose();observer.disconnect()}
 })
 document.addEventListener('visibilitychange',()=>{sound.stop();last=0;redraw()})
 function advance(dt){
  if(!playing)return -1
  let prev=t
  t+=dt*rate
  if(piloting){
   const at=operator.sample(clip,t)
   if(at===null)return -1
   t=at
  }
  if(!piloting&&inspector&&transition.reached(clip,t)){
   t=clip.hero
   playing=false
   refresh()
   return prev
  }
  if(t<clip.duration)return prev
  t=clip.duration
  if(!piloting&&lab?.ended(clip))return -1
  if((loop||piloting)&&clip.type!=='state'){
   t=(prev+dt*rate)%clip.duration
   return 0
  }
  if(loop&&!piloting){change(clip.id,true);return -1}
  playing=false;refresh()
  return prev
 }
 function frame(now){
  const dt=frameDelta(last,now);last=now
  try{
   if(piloting)operator.update(dt*rate,app.root)
   lab?.tick(dt)
   const transit=transition.advance(dt*rate)
   if(transit!==null){t=transit;redraw()}
   if(dirty||playing||piloting||o.spin){
    dirty=false
    const prev=advance(dt)
    app.pose(clip,t,prev)
    if(exploded!==o.explode){
     exploded=o.explode
     if(!o.cinema)app.reframe()
    }
    layout()
    app.render(t,dt)
    dock.timeline()
   }
   requestAnimationFrame(frame)
  }catch(error){fail(error)}
 }
 sound.mute(true)
 theme()
 if(deck)deck.init()
 else{
  const act=byId(params.get('clip'))||byId(params.get('mode'))||byId(({destiny:'flash','infinite-justice':'lacerta',legend:'legendEx'})[unit]||hero)
  play(act.id,false)
  home()
  if(mode==='Pilot'){
   pilotMode()
   if(params.has('emote'))operator.emote(params.get('emote'))
  }
 }
 ui.boot.hidden=true
 document.body.setAttribute('aria-busy','false')
 layout()
 app.render(t,0)
 requestAnimationFrame(frame)
 saveCatalog(actions)
}
start().catch(fail)

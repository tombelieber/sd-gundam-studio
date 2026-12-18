import {webgl2UnavailableMessage} from '../arena/webgl-context.mjs'
import {boards,playlist} from './handheld'
import {adjustment,chosen} from './mounts'
import {viewer} from './view'
import {modes,defaultMode,isGroup} from './poses'
import {canUncap,rearSpread} from './costume'
import {subset} from './copy'
const $=id=>document.getElementById(id)
const manifest=JSON.parse($('record').textContent)
const {items,plates}=manifest
const byID=id=>items.find(p=>p.id===id)
const names=Object.fromEntries(plates.map(p=>[p.id,p]))
const state={plate:'*',mode:'side',part:'',side:'',split:0,bend:adjustment['*'][1],context:false,clay:false,
 paper:document.documentElement.classList.contains('paper'),spin:false,bare:false}
const rows=() => items.filter(o=>chosen(o,state))
const eligible=p=>p.plate===state.plate && (isGroup(state)||!state.side||!p.side||p.side===state.side)
const params=new URLSearchParams(location.search)
let app,source,toast
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on))
function range(key,value){
 state[key]=value
 $(key).value=value
 $(key).style.setProperty('--progress',value+'%')
 $(key+'Text').textContent=value+'%'
}
function setMode(key,next){
 state[key]=next;pressed($(key),next)
 if(key==='spin')app.spin(next)
 else if(key==='context'){
    $('context').querySelector('span').textContent=next?'獨立檢視':'裝上全機'
    $('splitRow').hidden=state.plate==='J'&&state.mode!=='set'&&!state.context||!!state.part&&!next
    document.querySelector('footer').hidden=$('bendRow').hidden&&$('splitRow').hidden
    app.update(state)
 }else app.update(state,false)
}
const caption=id=>({I:'背包連翼',J:'龍騎兵',K:'腰砲'}[id]||names[id]?.label)
let reel
function stopReel(){clearInterval(reel);reel=null}
function applyMode(mode,keepFocus=false){
 if(keepFocus)stopReel()
 if(!modes[state.plate]?.some(o=>o[0]===mode))return
 state.mode=mode
 app.replay()
 range('split',0)
 if(state.plate==='*')range('bend',mode==='rear'?rearSpread:adjustment['*'][1])
 if(['I','J'].includes(state.plate))range('bend',mode==='fold'?0:mode==='set'?87:100)
 if(state.plate==='K')range('bend',0)
 if(state.plate==='F')range('bend',mode==='fist-review'?100:7)
 update(false)
 if(keepFocus)document.querySelector('#modes [aria-pressed=true]')?.focus({preventScroll:true})
}
function drawModes(){
 const area=$('modes'),spec=modes[state.plate]
 area.hidden=!!state.part||!spec
 area.replaceChildren()
 if(area.hidden)return
 for(const [code,label] of spec){
    const b=document.createElement('button')
    b.dataset.mode=code;b.textContent=label;pressed(b,state.mode===code)
    b.onclick=()=>applyMode(code,true)
    area.appendChild(b)
 }
 if(state.plate==='L'){
   const study=document.createElement('button')
   study.id='artReview'
   study.textContent='圖稿對照 ↗'
   study.onclick=()=>location.assign('Review/L/Compare.html')
   area.appendChild(study)
   const b=document.createElement('button')
   b.id='reel'
   b.textContent=reel?'停止播放':'連續播放'
   pressed(b,!!reel)
   b.onclick=()=>{
     if(reel){stopReel();drawModes()}
     else{
       let index=0
       reel=setInterval(()=>applyMode(playlist[++index%playlist.length][0]),1650)
       applyMode(playlist[0][0])
     }
     $('reel').focus({preventScroll:true})
   }
   area.appendChild(b)
 }
 if(canUncap(state)){
    const cap=document.createElement('button')
    cap.id='bare'
    cap.textContent='空夾'
    cap.title='移除或裝回兩側劍柄'
    pressed(cap,state.bare)
    cap.onclick=()=>{
       state.bare=!state.bare
       update(false)
       $('bare').focus({preventScroll:true})
    }
    area.appendChild(cap)
 }
}
function update(reset=true){
 const plate=names[state.plate],part=byID(state.part)
 const sequence=boards.findIndex(([key])=>state.mode===key)
 const comparison={I:{spread:'I-craft-root',fold:'I-craft-fold',light:'I-craft-fx',release:'I-craft-loose',wake:'I-craft-loose',pulse:'I-craft-loose'},J:{thrust:'J-craft-thrust',ray:'J-craft-light',glint:'J-craft-light'},K:{leg:'K-craft-orient-leg90',side:state.bare?'K-craft-orient-v3side':'K-craft-orient',forward:'K-craft-orient-'+(state.bare?'v3open':'short'),inlay:'K-SurfaceA',glow:'K-PulseA',rear:'K-craft-orient-sdhang90','rear-clear':'K-craft-orient-sdrear90',detail:'K-craft-only'},F:{'fist-review':'F-fist-close'},L:{single:'L-study',twin:'L-craft-twin',rear:'L-craft-rest',long:'L-long',pair:'L-pair',burst:'L-fx',link:'L-states',joined:'L-turn',flash:'L-states'}}
 const target=comparison[state.plate]?.[state.mode]
 const albumPlate=plate?.id==='K'&&state.mode==='side'&&!part?'C':state.plate
 $('album').href='Parts.html'+(plate?'#'+albumPlate+(part?'/piece/'+part.id:target?'/compare/'+target:''):'')
 $('nano').href='Timeline.html'+(plate?'#'+plate.id:'')+(plate?.id==='L'&&!part&&sequence>=0?(sequence?'/L-states/'+(sequence+1):'/L-pair'):'')
 if(!part&&plate?.id==='K'&&target)$('nano').href='Timeline.html#'+albumPlate+'/'+target
 $('wingLab').hidden=!plate||!['I','J','O'].includes(plate.id)
 const labs={release:'ready',pulse:'launch',wake:'ignite',loose:'swarm',thrust:'dash',ray:'shoot',glint:'shoot',single:'drift',set:'spread'}
 const slot=state.plate==='O'?'light':labs[state.mode]||state.mode
 $('wingLab').href='Wings.html?mode='+encodeURIComponent(slot)+'&from='+state.plate
 const waist=plate&&['C','K'].includes(plate.id)
 $('waist').href='CK.html#'+(waist?(state.mode==='leg'?'leg-study':state.mode==='inlay'?'extended':state.mode==='glow'?'light':state.mode.startsWith('rear')?'rear':['forward','inlay','glow'].includes(state.mode)?'open':plate.id==='K'?'badge':'side'):'leg')
 $('waist').classList.toggle('draft',!!waist)
 const current=rows()
 drawModes()
 const showSide=!!state.side&&!isGroup(state)
 $('code').textContent=part?part.id+'  /  '+plate.label:plate?plate.id+'  /  '+plate.en.toUpperCase():'ZGMF-X20A'

 $('name').textContent=part?part.label:plate?caption(plate.id)+(showSide?(state.side==='L'?' · 左':' · 右'):''):'全機'
 $('stats').textContent=current.length+' 件  /  '+current.reduce((a,x)=>a+x.triangles,0).toLocaleString('en-US')+' tris'
 $('back').hidden=!plate;$('context').hidden=!plate
 $('heading').textContent=plate?caption(plate.id):'部件目錄'
 $('total').textContent=plate?'':plates.length+' 組 · '+items.length+' 件'
 $('source').textContent=plate?plate.source:'STUDIO 05   /   '+items.length+' PARTS'
 $('hint').hidden=!!plate
 $('stats').title='顯示中嘅零件數量及三角面數。光效著色器只供預覽。'
 document.querySelector('.sides').hidden=!showSide
 document.querySelectorAll('[data-side]').forEach(b=>pressed(b,b.dataset.side===state.side))
 $('splitRow').hidden=state.plate==='J'&&state.mode!=='set'&&!state.context||!!state.part&&!state.context
 const a=adjustment[state.plate]
 $('bendRow').hidden=!a||!!state.part||isGroup(state)||state.plate==='J'&&state.mode!=='set'
 $('bendLabel').textContent=a?.[0]||''
 document.querySelector('footer').hidden=$('bendRow').hidden&&$('splitRow').hidden
 pressed($('context'),state.context)
 $('context').querySelector('span').textContent=state.context?'獨立檢視':'裝上全機'
 const list=$('list')
 const saved=[list.scrollLeft,list.scrollTop]
 const focus=list.contains(document.activeElement)
 list.replaceChildren()
 function row(code,title,go,number,current=false,src=''){
   const b=document.createElement('button')
   const label=document.createElement('span')
   const key=document.createElement('code')
   key.textContent=code;label.textContent=title
   b.dataset.id=code
   b.append(key)
   if(src){
     const img=document.createElement('img');img.alt='';img.src=src
     b.append(img)
   }
   b.append(label)
   if(number!=null){
     const count=document.createElement('small')
     count.textContent=number
     b.append(count)
   }
   b.setAttribute('aria-current',String(current))
   b.onclick=go
   list.append(b)
 }
 if(!plate){
   for(const p of plates)row(p.id,caption(p.id),()=>open(p.id),items.filter(x=>x.plate===p.id).length,false,p.shot)
 }else{
   const children=items.filter(eligible)
   row(state.plate,'完整檢視',()=>open(plate.id,'',state.side),state.part?null:current.length,!state.part,plate.shot)
   if(plate.id==='C')row('K','腰連側甲',()=>open('K'),null,false,names.K.shot)
   if(plate.id==='K')row('C','腰部本體',()=>open('C'),null,false,names.C.shot)
   if(plate.id==='I')row('J','龍騎兵',()=>open('J'),null,false,names.J.shot)
   if(plate.id==='J')row('I','背包連翼',()=>open('I'),null,false,names.I.shot)
   for(const entry of children)row(entry.id,(entry.side&&!showSide?(entry.side==='R'?'右・':'左・'):'')+entry.label,()=>open(plate.id,entry.id),null,entry===part)
 }
 if(!reset)list.scrollTo(...saved)
 const button=list.querySelector('[aria-current=true]')
 if(button)button.scrollIntoView({block:'nearest',inline:'nearest'})
 if(focus)(button||list.firstChild).focus({preventScroll:true})
 app.dimensions();app.update(state)
}
function open(code,part='',which=''){
 stopReel()
 if(!names[code])code='*'
 const picked=byID(part)
 if(picked?.plate!==code)part=''
 const changes=code!==state.plate
 state.plate=code;state.part=part
 const paired='DEFGHKLMN'.includes(code)
 state.side=paired?(picked?.side||which||(!changes&&state.side)||'L'):''
 if(changes){
   state.mode=defaultMode(code)
   state.context=false
   range('bend',adjustment[code]?.[1]||0)
 }
 range('split',0)
 update(changes)
}
function back(){
 if(state.part)open(state.plate,'',state.side)
 else if(state.plate!=='*')open('*')
}
function notify(msg){
 $('message').textContent=msg;$('message').hidden=false
 clearTimeout(toast);toast=setTimeout(()=>$('message').hidden=true,2100)
}
async function download(){
 const b=$('download'),picked=rows(),label=state.part||[(state.plate==='*'?'Unit':state.plate+(isGroup(state)?'':state.side)),state.mode,canUncap(state)&&state.bare?'bare':''].filter(Boolean).join('-')
 b.disabled=true;b.setAttribute('aria-busy','true')
 try{
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    const glb=subset(source,new Set(picked.map(o=>o.id)),app.jointPose())
    const blob=new Blob([glb],{type:'model/gltf-binary'}),uri=URL.createObjectURL(blob)
    const a=document.createElement('a');a.href=uri;a.download='X20A-'+label+'.glb'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(uri),10000)
    notify(['flash','volley','link','burst','plasma','ruby','thrust','glint','ray','glow','loose','light','pulse','wake'].includes(state.mode)?'已匯出模型姿態，動態光效只供預覽':'已匯出　'+label)
 }catch(e){console.error(e);notify('匯出失敗，請重試')}
 finally{b.disabled=false;b.setAttribute('aria-busy','false')}
}
async function boot(){
 source=Uint8Array.from(atob($('model').textContent),c=>c.charCodeAt(0))
 $('model').remove()
 const canvas=document.querySelector('canvas')
 app=await viewer(canvas,source,manifest,p=>{
   if(state.plate===p.plate){
     if(state.part===p.id)return
     open(p.plate,p.id,p.side)
   }else open(p.plate,'',p.side)
 })
 $('clay').onclick=()=>setMode('clay',!state.clay)
 pressed($('theme'),state.paper)
 $('theme').onclick=()=>{
   state.paper=!state.paper;pressed($('theme'),state.paper)
   document.documentElement.classList.toggle('paper',state.paper)
   try{localStorage.setItem('platePaper',state.paper?'1':'0')}catch{}
   app.update(state,false)
 }
 $('spin').onclick=()=>setMode('spin',!state.spin)
 $('reset').onclick=()=>{setMode('spin',false);app.update(state)}
 $('back').onclick=back
 $('context').onclick=()=>setMode('context',!state.context)
 if (typeof PUBLIC_STUDIO === 'undefined') $('download').onclick=download
 document.querySelectorAll('[data-side]').forEach(b=>b.onclick=()=>{
   const s=b.dataset.side
   let p=state.part?.replace(/[RL]$/,s)
   if(!byID(p))p=''
   open(state.plate,p,s)
 })
 for(const k of ['split','bend'])$(k).oninput=e=>{
    range(k,+e.target.value);app.update(state,'frame')
 }
 addEventListener('keydown',e=>{if(e.key==='Escape')back()})
 new ResizeObserver(()=>{app.dimensions();app.update(state,'frame')}).observe(canvas)
 range('bend',state.bend)
 state.bare=params.get('bare')==='1'
 const start=byID(params.get('part'))
 open(start?.plate||params.get('plate'),start?.id,params.get('side')==='R'?'R':'')
 if(params.get('mode')&&!state.part)applyMode(params.get('mode'))
 if(params.get('split')>0){range('split',Math.min(100,+params.get('split')));app.update(state)}
 app.render()
 $('load').hidden=true
 document.body.setAttribute('aria-busy','false')
}
boot().catch(err=>{
 console.error(err)
 $('load').textContent=err?.code==='WEBGL2_UNAVAILABLE'?webgl2UnavailableMessage:'模型載入失敗，請使用支援 WebGL 2 嘅瀏覽器。'
 document.body.setAttribute('aria-busy','false')
})

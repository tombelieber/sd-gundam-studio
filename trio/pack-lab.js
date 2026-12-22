import {packControls,packJoints} from './pack-controls.js'
import {packView} from './pack-view.js'

const flight=['flight','dash','arrival','flip']
const combined=['ride','fatum','blast','legendEx']
const sets={
 destiny:{
  plates:'IO',hero:'light',states:['idle','folded','spread','light'],weapons:['blast'],
  reel:['folded','spread','light','flight','dash','arrival']
 },
 'infinite-justice':{
  plates:'IJO',hero:'wingedge',states:['idle','spread','wingedge','lifted','ride'],
  weapons:['hyper','sweep','fatum'],reel:['spread','wingedge','lifted','hyper','sweep']
 },
 legend:{
  plates:'IJKO',hero:'formation',states:['idle','disc','raised','waist','formation'],
  weapons:['mounted','spikes','crossFire','dragoon','legendEx'],
  reel:['disc','raised','mounted','waist','formation','spikes','crossFire','dragoon']
 }
}

export function packRoute(unit,params){
 const set=sets[unit]
 const ids=[...set.states,...set.weapons,...flight,'reel']
 for(const key of ['clip','mode']){
  const id=params.get(key)
  if(ids.includes(id))return id
  if(unit==='destiny'&&id==='fold')return 'folded'
 }
 return set.hero
}

export function packLab(ctx){
 const {unit,app,o,tr,byId,read}=ctx
 const set=sets[unit],view=packView(ctx),controls=packControls(unit,app.r,tr)
 const reduced=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
 const name=a=>ctx.actionLabel?.(a)??tr(a.en,a.zh)
 let reel=false,display=null,elapsed=0,page
 function scope(whole){
  o.plates=whole?null:set.plates
  o.armOnly=false;o.side='';o.solid=null
 }
 function home(keepAngle=false){
  o.cinema=false
  view.frame(reel?'reel':read().clip.id,keepAngle)
 }
 function init(){
  const route=packRoute(unit,ctx.params)
  reel=route==='reel'
  const id=reel?set.reel[0]:route
  scope(combined.includes(id))
  ctx.play(id,reel&&!reduced(),reel?0:undefined)
  home()
 }
 function mount(whole){
  if(whole===!o.plates)return
  app.sound?.stop()
  scope(whole)
  const {clip,t}=read()
  app.pose(clip,t)
  home(true)
  ctx.refresh()
  display?.()
 }
 function select(id){
  const series=id==='reel'
  if(series)id=set.reel[0]
  controls.reset()
  reel=false
  ctx.close()
  ctx.change(id,series||!reduced(),()=>{
   view.release()
   reel=series
   if(combined.includes(id)&&o.plates){
    scope(true)
    const {clip,t}=read()
    app.pose(clip,t)
   }
   home()
   ctx.refresh()
  })
 }
 function label(){
  const {clip}=read()
  const sequence=reel?tr('Sequence','連播')+' · '+(set.reel.indexOf(clip.id)+1)+' / '+set.reel.length
    :o.plates?tr('Pack only','背包'):tr('Whole unit','全機')
  return {sequence,title:name(clip)}
 }
 // Use the shared return through the original action. A deployed state
 // traverses its own score backwards before the following take starts.
 function ended(clip){
  const {loop}=read()
  if(!reel){
   if(!loop||clip.type!=='state')return false
   ctx.change(clip.id,true,()=>display?.())
   return true
  }
  const next=set.reel[set.reel.indexOf(clip.id)+1]
  if(next||loop)ctx.change(next||set.reel[0],true,()=>display?.())
  else{
   // The final action is docked. Leave Play ready to replay the sequence.
   ctx.play(set.reel[0],false,0)
   display?.()
  }
  return true
 }
 function tick(dt){
  if(controls.tick(dt))ctx.redraw()
  if(!display)return
  elapsed+=dt
  if(elapsed<.1)return
  elapsed=0
  if(read().tab!==page){display=null;return}
  display()
 }
 function panel(body,tab){
  if(tab!=='menu'&&tab!=='states')return false
  page=tab
  const watchers=[]
  const el=(tag,parent,cls,text)=>{
   const node=document.createElement(tag)
   if(cls)node.className=cls
   if(text!==undefined)node.textContent=text
   parent.append(node)
   return node
  }
  const root=el('div',body,'pack-lab')
  const heading=text=>el('h3',root,'',text)
  function button(parent,text,fn,active){
   const b=el('button',parent,'',text)
   b.type='button'
   b.onclick=fn
   if(active){
    let was
    watchers.push(()=>{
     const on=active()
     if(on!==was)b.setAttribute('aria-pressed',String(was=on))
    })
   }
   return b
  }
  const scopeBar=el('div',root,'pack-bar')
  for(const [text,whole] of [[tr('Pack only','背包'),false],[tr('Whole unit','全機'),true]]){
   const b=button(scopeBar,text,()=>mount(whole),()=>whole===!o.plates)
   b.dataset.mount=whole?'unit':'pack'
  }
  function clips(ids){
   const grid=el('div',root,'grid pack-clips')
   for(const id of ids){
    const a=byId(id)
    const b=button(grid,name(a),()=>select(id),()=>!reel&&read().clip===a)
    b.dataset.clip=id
    if(tab==='menu')el('small',b,'',a.duration.toFixed(1)+' s')
   }
  }
  if(tab==='menu'){
   const start=button(root,tr('Play sequence','連續演出'),()=>select('reel'),()=>reel)
   start.className='pack-reel';start.dataset.clip='reel'
   el('small',start,'',tr('Clips','片段')+' × '+set.reel.length)
   heading(tr('Flight','飛行'))
   clips(flight)
   heading(unit==='legend'?tr('Remote units','龍騎兵'):tr('Armament','武裝'))
   clips(set.weapons)
  }else{
   clips(set.states)
   heading(tr('Pack joints','背包關節'))
   const selector=el('select',root,'pack-pick')
   selector.ariaLabel=tr('Pack joints','背包關節')
   for(const j of packJoints(unit,tr)){
    el('option',selector,'',j.name).value=j.id
   }
   selector.value=controls.hinge.id
   selector.onchange=()=>{controls.select(selector.value);display()}
   const sides=el('div',root,'pack-bar')
   for(const [label,s] of [[tr('Left','左'),'L'],[tr('Both','兩邊'),''],[tr('Right','右'),'R']]){
    const b=button(sides,label,()=>{controls.select(selector.value,s);display()},()=>controls.side===s)
    b.dataset.side=s
   }
   const dial=el('div',root,'pack-dial')
   const edit=fn=>{
    ctx.pause()
    fn()
    ctx.redraw()
    display()
   }
   const jog=step=>button(dial,step<0?'−5°':'+5°',()=>edit(()=>controls.set(step,true)))
   const minus=jog(-5)
   const range=el('input',dial)
   range.type='range';range.step='1'
   range.oninput=()=>edit(()=>controls.set(+range.value))
   const plus=jog(5)
   const line=el('div',root,'pack-readout')
   const output=el('output',line)
   button(line,tr('Reset','重設'),()=>edit(()=>controls.reset(false)))
   button(line,tr('Reset all','全部重設'),()=>edit(()=>controls.reset()))
   let previous=''
   watchers.push(()=>{
    const j=controls.hinge
    const values=controls.values()
    const key=[j.id,controls.side,...values].join('/')
    if(previous===key)return
    previous=key
    sides.hidden=!j.paired
    range.ariaLabel=selector.selectedOptions[0].textContent
    range.min=Math.min(j.min,...values);range.max=Math.max(j.max,...values);range.value=values[0]
    minus.disabled=values.every(x=>x<=j.min)
    plus.disabled=values.every(x=>x>=j.max)
    const title=values.map(x=>x+'°').join(' / ')
    range.setAttribute('aria-valuetext',title)
    output.textContent=values[0]===values[1]?values[0]+'°':title
   })
   if(unit==='legend'){
    heading(tr('Pod focus','追蹤龍騎兵'))
    const pods=el('select',root,'pack-pick')
    pods.ariaLabel=tr('Pod focus','追蹤龍騎兵')
    el('option',pods,'',tr('All pods','全部龍騎兵')).value=-1
    const labels=[tr('X7 · Crown','X7 · 頂部'),tr('X5 · Upper','X5 · 上層'),tr('X5 · Middle','X5 · 中層'),tr('X5 · Lower','X5 · 下層'),tr('X5 · Waist','X5 · 腰側')]
    for(let i=0;i<10;i++){
     const text=labels[i>>1]+' · '+(i%2?tr('Right','右'):tr('Left','左'))
     el('option',pods,'',text).value=i
    }
    pods.value=view.pod
    const adjust=button(root,tr('Adjust pod','調校龍騎兵'),()=>{
     const i=view.pod
     if(i<0)return
     ctx.focusJoint('J',i%2?'R':'L','Pod'+i)
     ctx.open('joints')
    })
    adjust.hidden=view.pod<0
    pods.onchange=()=>{
     view.focus(+pods.value,reel?'reel':read().clip.id)
     adjust.hidden=view.pod<0
    }
   }
  }
  display=()=>{for(const watch of watchers)watch()}
  display()
  return true
 }
 return {init,panel,label,home,ended,tick,reset:()=>controls.reset(),
  active:controls.active,apply:controls.apply,track:view.track}
}

export const packCSS=`
.pack-lab{display:grid;grid-template-columns:minmax(0,1fr);gap:7px}
.pack-lab .pack-bar,.pack-lab .pack-readout{display:flex;align-items:center;gap:3px}
.pack-lab .pack-bar{border-radius:16px;background:color-mix(in srgb,var(--dim) 9%,transparent);padding:3px}
.pack-lab .pack-bar button{flex:1;min-width:0;padding-inline:5px}
.pack-lab button,.pack-lab input,.pack-lab select{min-height:44px;min-width:0;overflow-wrap:anywhere}
.pack-lab select,.pack-lab input{font-size:16px}
.pack-lab .pack-pick{width:100%;appearance:auto;border-radius:13px;padding:0 10px}
.pack-lab option{background:var(--base);color:var(--fg)}
.pack-lab .pack-dial{display:grid;align-items:center;grid-template-columns:48px minmax(0,1fr) 48px;gap:7px}
.pack-lab .pack-dial button{padding:0;background:color-mix(in srgb,var(--accent) 10%,transparent);color:var(--accent)}
.pack-lab button[aria-pressed=true]{background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--accent)}
.pack-lab button:disabled{opacity:.46;cursor:default}
.pack-lab .pack-readout output{flex:1;min-width:0;padding-inline-start:8px;color:var(--accent);font-weight:700;font-variant-numeric:tabular-nums}
.pack-lab .pack-readout button{padding-inline:8px}
.pack-lab .pack-reel{justify-content:space-between;background:color-mix(in srgb,var(--accent) 13%,transparent);color:var(--accent);text-align:left}
.pack-lab small{font-size:11px;color:var(--dim);font-weight:550;font-variant-numeric:tabular-nums}
.pack-lab .pack-reel small{text-align:right}
.pack-lab .pack-clips button{flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;padding:9px 11px}
`

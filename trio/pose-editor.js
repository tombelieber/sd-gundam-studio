import {poseCatalog} from './pose-catalog.js'
import {poseRig} from './pose-rig.js'

const rad=Math.PI/180
const axes=['X','Y','Z']
const pressed=(el,on)=>el.setAttribute('aria-pressed',String(on))

// The Kit's physical side and a mechanism's local side are different. For
// instance the left shield contains both jaws. Use the actual solid list.
function visibleParts({app,o}){
 return o.plates?app.parts?.list?.(o.plates,o.armOnly,o.side,o.solid,o.kitJoints):null
}
export function poseSelection(ctx,solids=visibleParts(ctx)){
 const {unit,app,o,tr}=ctx
 const included=solids&&new Set(solids.map(part=>part.joint))
 if(included?.has('HeadShell'))included.add('Head')
 const groups=poseCatalog(unit,tr)
 const allowed=(row,key,side)=>{
  if(!key||!app.r.n[key])return false
  if(included)return included.has(key)
  if(!o.plates)return true
  return [...row.plates].some(p=>o.plates.includes(p))&&(!row.right||!o.side||o.side===side)
 }
 for(const group of groups){
  for(const row of group.rows){
   row.L=allowed(row,row.name,'L')?row.name:null
   row.R=allowed(row,row.right,'R')?row.right:null
  }
  group.rows=group.rows.filter(row=>row.L||row.R)
 }
 return groups.filter(group=>group.rows.length)
}

export function poseEditor(ctx){
 const {o,tr,app}=ctx
 const rig=poseRig(ctx)
 const wings=ctx.params?.get('view')==='Wings'
 let key=wings?(ctx.unit==='legend'?'DiscL':'WingL'):'Head',side='L',request,lastSolid
 let afterReset
 function apply(r,clip,t){
  rig.apply(r,clip,t)
  // Redraw is asynchronous. Read the newly automatic hinge on the first
  // re-sampled frame, never the outgoing manual transform.
  if(afterReset){
   const update=afterReset
   afterReset=null
   update()
  }
 }
 function focus(letter,which='',joint=''){
  request={letter,which,joint}
 }
 function panel(body,tab='joints'){
  if(tab!=='joints')return
  afterReset=null
  const visible=visibleParts(ctx),groups=poseSelection(ctx,visible)
  const rows=groups.flatMap(group=>group.rows)
  const match=name=>name&&rows.find(row=>row.L===name||row.R===name)
  const solid=o.solid&&app.parts?.solids?.find(item=>item.id===o.solid)
  if(!request&&solid&&lastSolid!==o.solid)focus(solid.plate,solid.side,solid.joint)
  lastSolid=o.solid
  if(request?.which)side=request.which
  const preferred=request?.joint
  const primary=request?.letter==='I'?match('Pack'):null
  let row=match(preferred)||primary||rows.find(item=>request?.letter&&item.plates.includes(request.letter))||match(key)||rows[0]
  if(!row)return
  const previous=request?preferred:key
  if(row.right&&previous===row.R)side='R'
  else if(row.right&&previous===row.L)side='L'
  request=null
  const root=element(body,'div')
  root.className='pose-editor'
  function element(parent,tag,text){
   const el=parent.ownerDocument.createElement(tag)
   if(text!=null)el.textContent=text
   parent.append(el)
   return el
  }
  function button(parent,label,action){
   const b=element(parent,'button',label)
   b.type='button';b.onclick=action
   return b
  }
  function select(parent,name,label){
   const el=element(parent,'select')
   el.id=name;el.setAttribute('aria-label',label)
   return el
  }
  function slider(parent,id,label,min,max,unit,change){
   const line=element(parent,'label')
   const title=element(line,'span',label)
   const input=element(line,'input'),value=element(line,'output')
   input.id=id;input.type='range';input.min=min;input.max=max;input.step=1
   value.setAttribute('for',id)
   input.oninput=()=>edit(()=>change(+input.value))
   function write(v,auto=false){
    input.value=Math.round(v)
    const text=auto?tr('Auto','自動'):input.value+unit
    value.textContent=auto?'—':text
    input.setAttribute('aria-valuetext',text)
    input.setAttribute('aria-label',title.textContent)
   }
   return {line,title,write}
  }
  const top=element(root,'div');top.className='pose-top'
  const area=select(top,'pose-group',tr('Part group','部位分類'))
  for(const [i,group] of groups.entries())element(area,'option',group.title).value=i
  const sides=element(top,'div');sides.className='pose-switch'
  const left=button(sides,tr('Left','左'),()=>choose(row,'L'))
  const right=button(sides,tr('Right','右'),()=>choose(row,'R'))
  const joint=select(root,'joint',tr('Joint','關節'))
  area.onchange=()=>choose(groups[+area.value].rows[0],side)
  joint.onchange=()=>choose(match(joint.value),side)

  const hands=element(root,'div')
  const dial=slider(hands,'pose-grip',tr('Grip','握力'),0,100,'%',v=>rig.curl(side,v/50-1))
  const presets=element(hands,'div');presets.className='pose-switch'
  const modes=[[tr('Open','打開'),-1],[tr('Hold','握柄'),0],[tr('Fist','握拳'),1],[tr('Auto','自動'),null]]
  const buttons=modes.map(([label,k])=>button(presets,label,()=>edit(()=>rig.curl(side,k))))
  const drive=element(root,'div');drive.className='pose-drive'
  const travel=slider(drive,'pose-travel','',0,100,'%',v=>rig.deploy(key,v/100))
  const auto=button(drive,tr('Auto','自動'),()=>edit(()=>rig.deploy(key,null),true))
  const turns=axes.map((axis,i)=>slider(root,'pose-'+axis,axis,-180,180,'°',degrees=>rig.rotate(key,i,degrees*rad)))
  const separate=slider(root,'pose-explode',tr('Explode','拆件'),0,100,'%',value=>{o.explode=value/100})
  separate.line.hidden=!!(o.plates&&(o.solid||visible?.length<2))
  const bottom=element(root,'div');bottom.className='pose-switch'
  button(bottom,tr('Reset joint','重設關節'),()=>edit(()=>rig.resetOne(key),true))
  button(bottom,tr('Reset all','全部重設'),()=>edit(rig.reset,true))

  function edit(change,reset=false){
   change()
   values()
   if(reset&&!drive.hidden)afterReset=()=>{if(root.isConnected&&!drive.hidden)displayTravel()}
   ctx.redraw()
  }
  function displayTravel(){
   const k=rig.travel.get(key)
   travel.write(100*(k??rig.controls.get(key).read()),k==null)
   pressed(auto,k==null)
  }
  function values(){
   const angles=o.edits.get(key)
   turns.forEach((control,i)=>control.write((angles?.[i]||0)/rad))
   separate.write(o.explode*100)
   if(!hands.hidden){
    const k=rig.grip.get(side)??null
    dial.write(50+50*(k??0),k===null)
    buttons.forEach((b,i)=>pressed(b,modes[i][1]===k))
   }
   if(!drive.hidden)displayTravel()
  }
  let currentOptions=''
  function choose(next,which){
   row=next
   if(row.right)side=row[which]?which:row.L?'L':'R'
   key=row[side]||row.L
   const index=groups.findIndex(group=>group.rows.includes(row))
   area.value=index
   left.disabled=!row.right||!row.L
   right.disabled=!row.R
   pressed(left,!!row.right&&side==='L')
   pressed(right,!!row.right&&side==='R')
   if(currentOptions!==index+side){
    currentOptions=index+side
    joint.replaceChildren()
    for(const item of groups[index].rows){
     element(joint,'option',item.label).value=item[side]||item.L||item.R
    }
   }
   joint.value=key
   const control=rig.controls.get(key)
   hands.hidden=row.plates!=='F'
   drive.hidden=!control
   if(control)travel.title.textContent=control.label()
   values()
  }
  choose(row,side)
 }
 return {panel,focus,reset:rig.reset,apply,active:rig.active}
}

export const poseCSS=`
.pose-editor{display:grid;grid-template-columns:minmax(0,1fr);gap:5px}
.pose-editor .pose-top{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);align-items:center;gap:5px}
.pose-editor .pose-switch{display:flex;gap:3px}
.pose-editor button,.pose-editor select,.pose-editor input{min-height:44px;min-width:0;touch-action:manipulation}
.pose-editor input,.pose-editor select{font-size:16px}
.pose-editor button{flex:1;padding:4px;min-width:44px;overflow-wrap:anywhere;background-color:color-mix(in srgb,var(--fg) 6%,transparent)}
.pose-editor button[aria-pressed=true]{color:var(--accent);background-color:color-mix(in srgb,var(--accent) 14%,transparent)}
.pose-editor input[type=range]{touch-action:pan-y}
.pose-editor button:disabled{opacity:.45;cursor:default}
.pose-editor select{width:100%;appearance:auto;background:transparent;box-shadow:none;border-radius:12px;padding-inline:8px}
.pose-editor option{background:var(--base);color:var(--fg)}
#panel .pose-editor label{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,3fr) 3.6em;align-items:center;gap:7px;margin:0 4px;font-size:13px;font-weight:650}
#panel .pose-editor .pose-drive label{grid-template-columns:minmax(0,1.3fr) minmax(0,2fr) 3.6em}
.pose-editor label span{overflow-wrap:anywhere}
.pose-editor output{text-align:right;color:var(--dim);font-variant-numeric:tabular-nums}
.pose-editor .pose-drive{display:grid;grid-template-columns:minmax(0,1fr) minmax(44px,20%);gap:3px}
`

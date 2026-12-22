import {kitShot,kitRoute,kitModes,defaultMode,letters,pairedPlate,triangleCount,pageSize} from './kit-catalog.js'
import {kitPanel} from './kit-panel.js'
export {kitCSS} from './kit-style.js'

function level(plate='',side='',parent=null){
  return {plate,side,parent,part:null,mounted:false,query:'',joint:'',page:0,split:0}
}

// The navigation stack belongs to the inspector. A plate stays selected even
// when its mount is on display, and playing a pose never re-enters the plate.
export function kit(ctx){
  const {tr,unit,app,o,actions,plateName}=ctx
  const {parts}=app
  const counts=new Map([...letters].map(p=>[p,0]))
  for(const item of parts.solids)counts.set(item.plate,counts.get(item.plate)+1)
  let node=level(),rows=parts.solids,tris=triangleCount(rows),fallback=false
  const shot=()=>kitShot(unit,node.plate,node.side)
  const modes=()=>kitModes(unit,node.plate,node.side,actions)
  const name=()=>node.part?.label||(node.plate?plateName(node.plate):tr('Assembly','全機'))
  function label(){
    const tag=node.plate?node.plate+(node.side?' · '+node.side:''):tr('KIT','分件')
    const count=node.part?tris.toLocaleString()+' △':rows.length.toLocaleString()+tr(' pcs',' 件')
    const {clip}=ctx.read()
    const title=clip.id==='idle'?name():name()+' · '+ctx.actionLabel(clip)
    return {sequence:tag+' · '+(fallback?tr('Default','預設'):count),title}
  }
  function home(){
    o.cinema=false
    const {yaw,pitch,scale}=shot()
    app.view(yaw,pitch,scale)
    ctx.redraw()
  }
  function apply(wanted,{keepAngle=false,reset=false}={}){
    const {plate,side,mounted,part}=node
    const {plates,armOnly,kitJoints}=shot()
    o.kitPlate=mounted?null:plate
    o.plates=mounted?null:plates
    o.kitJoints=mounted?null:kitJoints
    o.armOnly=!mounted&&!part&&armOnly
    o.side=mounted?'':side
    o.solid=part?.id||null
    o.explode=part?0:node.split
    rows=part?[part]:plate?parts.list(plates,armOnly,side,null,kitJoints):parts.solids
    tris=triangleCount(rows)
    const {clip,t}=ctx.read()
    const id=defaultMode(unit,plate,side,modes(),wanted)
    if(reset||id!==clip.id)ctx.play(id,false)
    else{
      ctx.pause()
      app.pose(clip,t)
      ctx.refresh()
    }
    if(keepAngle)app.reframe()
    else home()
    ctx.redraw()
  }
  function rerender(focus){
    if(ctx.read().tab!=='menu')return
    ctx.open('menu')
    if(focus)ctx.ui.panel.querySelector(focus)?.focus({preventScroll:true})
  }
  function init(){
    const route=kitRoute(unit,ctx.params,actions)
    node=level()
    if(route.plate)node=level(route.plate,route.side,node)
    fallback=route.fallback
    apply(route.id,{reset:true})
  }
  function clear(){
    node=level()
    fallback=false
    o.kitPlate=o.plates=o.kitJoints=o.solid=null
    o.armOnly=false
    o.side=''
    o.explode=0
    rows=parts.solids
    tris=triangleCount(rows)
  }
  function plate(letter,hit){
    fallback=false
    const {clip}=ctx.read()
    const defaults=kitShot(unit,letter)
    const side=hit&&pairedPlate(unit,letter)?hit.side:defaults.side
    node.split=o.explode
    node=level(letter,side,node.plate?level():node)
    apply(hit||clip.id!=='idle'?clip.id:defaults.id)
    rerender('[data-kit-back]')
  }
  function part(item,siblings,focus='[data-kit-back]'){
    const {clip}=ctx.read()
    if(item.id===node.part?.id)return
    fallback=false
    const owner=node.part?node.parent:node
    const letter=owner.plate||item.plate
    const side=owner.plate?owner.side:pairedPlate(unit,letter)?item.side:kitShot(unit,letter).side
    const next=level(letter,side,owner)
    next.part=item
    next.siblings=siblings
    if(!node.part)owner.split=o.explode
    owner.page=Math.max(0,Math.floor(siblings.indexOf(item)/pageSize))
    next.mounted=node.mounted
    node=next
    apply(clip.id,{keepAngle:true})
    rerender(focus)
  }
  function step(by){
    const group=node.siblings
    const i=group.findIndex(row=>row.id===node.part.id)
    part(group[(i+by+group.length)%group.length],group,by>0?'[data-kit-next]':'[data-kit-prev]')
  }
  function back(){
    if(!node.parent)return false
    const previous=node
    node=node.parent
    fallback=false
    apply(ctx.read().clip.id)
    rerender()
    const panel=ctx.ui.panel
    if(ctx.read().tab==='menu'){
      const key=previous.part?'part':'plate'
      const id=previous.part?.id||previous.plate
      const target=Array.from(panel.querySelectorAll('[data-'+key+']')).find(b=>b.dataset[key]===id)
      if(target){target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'})}
    }
    return true
  }
  function side(which){
    node.split=o.explode
    if(node.side===which&&!node.part)return
    const {clip}=ctx.read()
    fallback=false
    if(node.part){
      const twin=parts.opposite(node.part.id)
      if(!twin||twin.side!==which)return
      node.part=twin
      node.side=which
      if(node.parent.plate){
        node.parent.side=which
        node.parent.query=node.parent.joint=''
      }
      const {plates,armOnly,kitJoints}=shot()
      node.siblings=parts.list(plates,armOnly,which,null,kitJoints)
      if(node.parent.plate)node.parent.page=Math.floor(node.siblings.indexOf(twin)/pageSize)
    }else{
      node.side=which
      node.query=node.joint=''
      node.page=0
    }
    apply(clip.id)
    rerender('[data-side="'+which+'"]')
  }
  function mount(){
    node.split=o.explode
    node.mounted=!node.mounted
    apply(ctx.read().clip.id,{keepAngle:true})
    rerender('[data-kit-mount]')
  }
  function mode(id){
    fallback=false
    node.split=o.explode
    ctx.close()
    const next=defaultMode(unit,node.plate,node.side,modes(),id)
    ctx.present(next)
  }
  function edit(){
    const {part,plate,side}=node
    ctx.focusJoint(part?.plate||plate,part?.side||side,part?.joint||'')
    ctx.open('joints')
  }
  function panel(body,tab){
    const {plate:letter,part:item}=node
    const pair=pairedPlate(unit,letter)
    const twin=pair&&item?parts.opposite(item.id):null
    const {plates,armOnly,kitJoints}=shot()
    const dual=pair&&['L','R'].every(s=>parts.list(plates,armOnly,s,null,kitJoints).length>0)
    kitPanel(body,tab,ctx,{node,rows,tris,counts,fallback,dual,twin,modes:modes(),title:name()},
      {back,plate,part,side,step,mount,mode,edit})
  }
  function pick(event){
    const {left,top,width,height}=ctx.ui.stage.getBoundingClientRect()
    if(!width||!height)return false
    const x=2*(event.clientX-left)/width-1,y=1-2*(event.clientY-top)/height
    if(Math.abs(x)>1||Math.abs(y)>1)return false
    const hit=parts.pick(app.camera,x,y)
    if(!hit||node.part?.id===hit.id)return false
    const {plates,armOnly,kitJoints}=shot()
    const scope=node.part?parts.list(plates,armOnly,node.side,null,kitJoints):rows
    if(node.plate&&scope.includes(hit))part(hit,scope)
    else plate(hit.plate,hit)
    return true
  }
  function bookmark(){
    const saved=node
    return {depth:node.parent?.parent?2:node.parent?1:0,restore(){
      if(node===saved)return
      node=saved
      fallback=false
      apply(ctx.read().clip.id)
    }}
  }
  return {init,clear,home,back,bookmark,label,pick,panel,currentPlate:()=>node.plate,currentSide:()=>node.side}
}

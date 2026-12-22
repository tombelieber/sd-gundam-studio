import {icon} from '../ui/icons.js'
import {jointLabel} from './locale-joints.js'
import {kitGroups,pageSize,searchParts} from './kit-catalog.js'

function add(parent,tag,cls='',text){
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text!==undefined)el.textContent=text
  parent.append(el)
  return el
}
function button(parent,label,fn,pressed){
  const b=add(parent,'button','',label)
  b.type='button'
  b.onclick=fn
  if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed))
  return b
}
function arrow(parent,label,key,fn){
  const b=button(parent,undefined,fn)
  b.innerHTML=icon(key)
  b.title=b.ariaLabel=label
  return b
}
function thumb(parent,unit,letter){
  const img=add(parent,'img','kit-thumb')
  img.loading='lazy'
  img.alt=''
  img.decoding='async';img.onerror=()=>img.hidden=true
  img.width=img.height=54
  img.src='trio/'+unit+'/plates/'+letter+'.webp'
}
function overview(el,{tr,unit,plateName},{counts},go){
  for(const [title,group] of kitGroups(unit,tr)){
    add(el,'h3','',title)
    const grid=add(el,'div','kit-plates')
    for(const letter of group){
      const b=button(grid,undefined,()=>go.plate(letter))
      b.dataset.plate=letter
      thumb(b,unit,letter)
      const text=add(b,'span')
      add(text,'small','',letter+'  ·  '+counts.get(letter)+tr(' pcs',' 件'))
      add(text,'strong','',plateName(letter))
    }
  }
}

function partsList(host,ctx,view,go){
  const {tr,plateName}=ctx
  const {node,rows}=view
  const jointName=name=>jointLabel(ctx.language(),ctx.unit,name)||name
  const filters=add(host,'div','kit-filters')
  const search=add(filters,'input','kit-search')
  search.type='search'
  search.enterKeyHint='search'
  search.autocomplete='off'
  search.spellcheck=false
  search.placeholder=search.ariaLabel=node.plate?tr('Find a part or joint','搵零件或關節'):tr('Search all parts','搜尋全部零件')
  search.value=node.query
  const joints=node.plate?new Set(rows.map(row=>row.joint)):null
  if(joints?.size>1){
    const select=add(filters,'select','kit-joints')
    select.ariaLabel=tr('All joints','全部關節')
    add(select,'option','',select.ariaLabel).value=''
    for(const name of joints){
      const option=add(select,'option','',jointName(name))
      option.title=option.value=name
    }
    select.value=node.joint
    select.onchange=()=>{
      node.joint=select.value
      node.page=0
      render()
    }
  }
  const results=add(host,'div','kit-results')
  search.oninput=()=>{
    node.query=search.value
    node.page=0
    render()
  }
  search.onkeydown=event=>{
    if(event.isComposing)return
    if(event.key==='Escape'&&search.value){
      event.preventDefault()
      event.stopPropagation()
      search.value=''
      search.oninput()
    }else if(event.key==='Enter'){
      event.preventDefault()
      results.querySelector('[data-part]')?.focus()
    }
  }
  function render(){
    results.replaceChildren()
    if(!node.plate&&!node.query.trim())return overview(results,ctx,view,go)
    const selected=node.joint?rows.filter(row=>row.joint===node.joint):rows
    const group=searchParts(selected,node.query,plateName,jointName)
    const pages=Math.ceil(group.length/pageSize)
    node.page=Math.min(node.page,Math.max(0,pages-1))
    const start=node.page*pageSize
    const count=add(results,'div','kit-range')
    count.setAttribute('role','status')
    if(!group.length){
      count.textContent=tr('No matches. Try a shorter name.','搵唔到，試吓打少幾個字。')
      return
    }
    count.textContent=(pages>1?(start+1)+'–'+Math.min(start+pageSize,group.length)+' / ':'')
      +group.length.toLocaleString()+tr(group.length===1?' part':' parts',' 件')
    function change(by){
      node.page+=by
      render()
      const first=results.querySelector('[data-part]')
      first.focus({preventScroll:true})
      results.scrollIntoView({block:'start'})
    }
    function pageButtons(box){
      arrow(box,tr('Previous page','上一頁'),'previous',()=>change(-1)).disabled=!node.page
      arrow(box,tr('Next page','下一頁'),'next',()=>change(1)).disabled=node.page+1===pages
    }
    if(pages>1)pageButtons(count)
    for(const row of group.slice(start,start+pageSize)){
      const b=button(results,undefined,()=>go.part(row,group))
      b.dataset.part=row.id
      b.title=row.id+' · '+row.joint
      const text=add(b,'span')
      add(text,'strong','',row.label)
      const origin=node.plate===row.plate?'':row.plate+' · '+plateName(row.plate)+' · '
      add(text,'small','',origin+jointName(row.joint))
      add(b,'small','kit-tris',row.tris.toLocaleString()+' △')
    }
    if(pages>1)pageButtons(add(results,'div','kit-end'))
  }
  render()
}

function split(host,{tr,o,redraw}){
  const line=add(host,'label','kit-split')
  add(line,'span','',tr('Separate','拆件'))
  const range=add(line,'input')
  range.type='range'
  range.min=0
  range.max=100
  range.value=Math.round(o.explode*100)
  range.ariaLabel=tr('Exploded view','拆件距離')
  const output=add(line,'output','',range.value+'%')
  range.oninput=()=>{
    o.explode=range.valueAsNumber/100
    output.textContent=range.value+'%'
    redraw()
  }
}
function states(host,ctx,view,go){
  const {tr,read,actionLabel}=ctx
  const {clip,queued}=read()
  const current=(queued||clip).id
  for(const [type,title] of [['state',tr('Configurations','形態')],['attack',tr('Armament','武裝')],['motion',tr('Flight & defense','飛行及防禦')]]){
    const clips=view.modes.filter(a=>a.type===type)
    if(!clips.length)continue
    add(host,'h3','',title)
    const grid=add(host,'div','grid kit-modes')
    for(const clip of clips){
      const b=button(grid,actionLabel(clip),()=>go.mode(clip.id),clip.id===current)
      b.dataset.clip=b.dataset.mode=clip.id
    }
  }
}
function controls(host,ctx,view,go){
  const {tr,actionLabel,read}=ctx
  const {node,dual,twin}=view
  if(dual&&(!node.part||twin)){
    const box=add(host,'div','kit-sides')
    const arms=node.plate==='L'
    const left=arms?(ctx.unit==='destiny'?tr('Long cannon','長炮'):tr('Left shield','左盾')):tr('Left','左')
    const right=arms?tr('Rifle','步槍'):tr('Right','右')
    for(const [s,label] of [['L',left],['',tr('Both','兩邊')],['R',right]]){
      if(!s&&node.part)continue
      const active=(node.part?.side||node.side)===s
      const b=button(box,label,()=>go.side(s),active)
      b.dataset.side=s
    }
  }
  const row=add(host,'div','kit-tools')
  const mode=button(row,undefined,()=>ctx.open('states'))
  mode.innerHTML=icon('spark')
  const {queued,clip}=read()
  add(mode,'span','kit-current',actionLabel(queued||clip))
  mode.setAttribute('aria-busy',String(!!queued))
  mode.ariaLabel=tr('States','形態')+' · '+mode.textContent
  const joint=button(row,tr('Joints','關節'),go.edit)
  joint.insertAdjacentHTML('afterbegin',icon('rig'))
  if(!node.part)split(host,ctx)
}
export function kitPanel(body,tab,ctx,view,go){
  const {tr,plateName,unit}=ctx
  const {node,rows,tris,fallback,title}=view
  const {plate,part}=node
  const host=add(body,'div','kit-inspector')
  if(fallback){
    const notice=add(host,'p','kit-notice',tr('This combination is unavailable. Showing the default.','冇呢個組合，已顯示預設形態。'))
    notice.setAttribute('role','status')
  }
  if(plate&&tab==='menu'){
    const top=add(host,'div','kit-nav')
    const target=node.parent.query.trim()||node.parent.joint?tr('Back to results','返回搜尋結果'):node.parent.plate?plateName(node.parent.plate):tr('Assembly','全機')
    const back=button(top,'‹  '+target,go.back)
    back.dataset.kitBack=''
    const mount=button(top,node.mounted?tr('Isolate','獨立檢視'):tr('Mount','裝上全機'),go.mount,node.mounted)
    mount.dataset.kitMount=''
  }
  const summary=add(host,'div','kit-summary')
  if(plate&&!part)thumb(summary,unit,plate)
  const text=add(summary,'div')
  const prefix=plate?(part?.plate||plate)+' · ':''
  add(text,'strong','',prefix+title)
  const total=!plate?view.counts.size+' '+tr('groups','組')+' · ':''
  add(text,'small','',total+rows.length.toLocaleString()+tr(rows.length===1?' part':' parts',' 件')+' · '+tris.toLocaleString()+tr(' tris',' 個三角面'))
  if(tab==='states')return states(host,ctx,view,go)
  if(part){
    add(text,'code','',part.id+' · '+part.joint)
    if(node.siblings.length>1){
      const box=add(host,'div','kit-step')
      arrow(box,tr('Previous part','上一件'),'previous',()=>go.step(-1)).dataset.kitPrev=''
      add(box,'span','',jointLabel(ctx.language(),unit,part.joint)||part.joint)
      arrow(box,tr('Next part','下一件'),'next',()=>go.step(1)).dataset.kitNext=''
    }
  }
  if(plate)controls(host,ctx,view,go)
  if(!part)partsList(host,ctx,view,go)
  if(!plate)split(host,ctx)
}

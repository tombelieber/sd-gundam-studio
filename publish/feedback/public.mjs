import {createEditor,node,button} from './editor.mjs'
import {prepare,openLibrary} from './files.mjs'
import css from './library.css'

const zh = () => document.documentElement.lang==='zh-HK'
const light = () => document.documentElement.dataset.mode==='light'
const t = (en,hk) => zh()?hk:en
const trigger = document.getElementById('image-notes')
const editor = createEditor({zh,light,changed:()=>{
  if (library.open && !editor.active()) render()
}})
const root = editor.host.shadowRoot
const library = node('dialog','','library')
library.setAttribute('aria-labelledby','library-heading')
const input = node('input')
input.type='file'
input.hidden=true
input.multiple=true
input.accept='.studio,.png,.jpg,.jpeg,.webp'
root.append(node('style',css),library,input)
const size = 12
const urls = new Map()
const revoke = () => { for (const url of urls.values())URL.revokeObjectURL(url);urls.clear() }
let db, catalog, feedback, add, filters, pages, download
let entries = [], removed = false, page = 0, plate = '', epoch = 0, importing = false

function tell(text='',error=false) {
  feedback.textContent=text || t('Stored only in this browser.','圖片同筆記只儲存喺呢個瀏覽器。')
  feedback.classList.toggle('danger',error)
}
function busy(flag) {
  catalog.setAttribute('aria-busy',String(flag))
  add.disabled=flag
}
function empty() {
  const box=node('div','','blank')
  box.innerHTML='<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M24 6H8a3 3 0 0 0-3 3v22a3 3 0 0 0 3 3h23a3 3 0 0 0 3-3V18M5 28l10-10 7 7 5-5 7 7M33 4v10M28 9h10"/><circle cx="14" cy="12" r="2"/></svg>'
  box.append(node('h3',removed?t('No removed images','未有移除嘅圖片'):t('Review a reference','加入參考圖')))
  if(!removed) {
    box.append(node('p',t('Add an image, mark a detail and leave a note. Images stay on this device.','揀一張圖，圈出細節再留言。圖片只會留喺呢部裝置。')),
      node('p','JPG · PNG · WebP · .studio','muted'),
      button(t('Choose images','選擇圖片'),()=>input.click(),'primary'))
  }
  return box
}
async function edit(view) {
  const current=++epoch
  busy(true)
  let source
  try {
    const file=await db.load(view.sha256)
    if (!library.open || current!==epoch) return
    source=URL.createObjectURL(file)
    editor.open({...view,source},{onClose:()=>{
      URL.revokeObjectURL(source)
      if(library.open)render(view.key)
    }})
  } catch {
    if (source) URL.revokeObjectURL(source)
    tell(t('Could not load the image.','未能載入圖片。'),true)
  } finally { if (current===epoch) busy(false) }
}
function card(view,source,record) {
  const tile=button('',()=>edit(view),'thumb')
  tile.dataset.key=view.key
  const sample=node('span','','sample')
  const frame=node('span')
  const img=new Image()
  const [x,y,w,h]=view.box
  img.alt=''
  img.draggable=false
  Object.assign(img.style,{left:-100*x/w+'%',top:-100*y/h+'%',width:100/w+'%',height:100/h+'%'})
  const fit=()=>{
    const ratio=img.naturalWidth*w/(img.naturalHeight*h)
    if(!ratio)return
    const width=Math.min(sample.clientWidth,sample.clientHeight*ratio)
    frame.style.width=width+'px'
    frame.style.height=width/ratio+'px'
  }
  img.onload=fit
  img.src=source
  frame.append(img)
  sample.append(frame)
  resize.observe(sample)
  sample.fit=fit
  const title=node('span',view.layer==='image'?view.title:view.plate+' · #'+view.cell+' / '+view.board)
  title.title=view.title
  const labels={pending:t('Review','待核對'),aligned:t('Aligned','已對齊'),fix:t('Needs work','要修正'),removed:t('Restore','復原圖片')}
  const info=node('span',labels[record.status],'caption')
  info.dataset.status=record.status
  if(record.notes.length)info.append(node('span',record.notes.length+t(record.notes.length===1?' note':' notes',' 則筆記')))
  tile.append(sample,title,info)
  return tile
}
const resize=new ResizeObserver(changes=>changes.forEach(e=>e.target.fit?.()))
function filterRows(records) {
  const visible=entries.filter(row=>(records.get(row.key).status==='removed')===removed)
  const plates=[...new Set(visible.map(row=>row.plate))].sort()
  if(!plates.includes(plate))plate=''
  const options=node('select')
  const all=t('All parts','全部部件')
  options.setAttribute('aria-label',all)
  options.append(new Option(all,''),...plates.map(id=>new Option(id==='local'?t('Personal','個人圖片'):id,id)))
  options.value=plate
  options.hidden=plates.length<2
  options.onchange=()=>{plate=options.value;page=0;render()}
  const tabs=[t('Images','圖片'),t('Removed','已移除')].map((value,i)=>{
    const tab=button(value,()=>{removed=!!i;page=0;plate='';render()})
    tab.setAttribute('aria-pressed',removed===!!i)
    return tab
  })
  add.hidden=!entries.length
  if (entries.length)filters.replaceChildren(...tabs,options)
  else filters.replaceChildren()
  return visible.filter(row=>!plate || row.plate===plate)
}
async function render(focusKey) {
  if(!library.open)return
  const current=++epoch
  const scroll=catalog.scrollTop
  resize.disconnect()
  revoke()
  busy(true)
  catalog.replaceChildren()
  try {
    const records=new Map(entries.map(row=>[row.key,editor.read(row)]))
    const visible=filterRows(records)
    const total=Math.max(1,Math.ceil(visible.length/size))
    page=Math.min(total-1,page)
    pages.hidden=total===1
    const prev=button('‹',()=>{page--;render()})
    prev.disabled=page===0
    prev.setAttribute('aria-label',t('Previous page','上一頁'))
    const next=button('›',()=>{page++;render()})
    next.disabled=page===total-1
    next.setAttribute('aria-label',t('Next page','下一頁'))
    pages.replaceChildren(prev,node('span',(page+1)+' / '+total),next)
    download.hidden=!entries.length
    const rows=visible.slice(page*size,(page+1)*size)
    if(!rows.length)catalog.append(empty())
    const ids=[...new Set(rows.map(row=>row.sha256))]
    const files=await Promise.all(ids.map(id=>db.load(id)))
    if (current!==epoch || !library.open)return
    ids.forEach((id,i)=>urls.set(id,URL.createObjectURL(files[i])))
    const tiles=rows.map(row=>card(row,urls.get(row.sha256),records.get(row.key)))
    catalog.append(...tiles)
    if(focusKey){
      catalog.scrollTop=scroll
      tiles.find(el=>el.dataset.key===focusKey)?.focus({preventScroll:true})
    } else catalog.scrollTop=0
  } catch {
    tell(t('Could not read the local images.','未能讀取本機圖片。'),true)
  } finally { if (current===epoch) busy(false) }
}
async function list() {
  entries=(await db.list()).sort((a,b)=>b.created-a.created || a.order-b.order)
}
input.onchange=async()=>{
  const files=[...input.files]
  input.value=''
  if(!files.length || importing || !library.open)return
  importing=true
  busy(true)
  tell(t('Reading images…','讀取圖片中…'))
  try {
    const rows=await db.save(await prepare(files))
    if(!library.open)return
    await list()
    removed=rows.every(row=>editor.read(row).status==='removed')
    plate=''
    page=0
    tell()
    await render()
    if(rows.length===1 && library.open)await edit(rows[0])
  } catch {
    tell(t('Could not add files. Check the format, size (24 MB per image) and free space.','未能加入。請檢查格式、檔案大小（每張上限 24 MB）同儲存空間。'),true)
  } finally {importing=false;busy(false)}
}
library.onclose=()=>{epoch++;resize.disconnect();revoke();library.replaceChildren();trigger.focus()}
trigger.onclick=async()=>{
  if (library.open)return
  editor.host.toggleAttribute('data-light',light())
  const heading=node('h2',t('Image notes','圖像筆記'))
  heading.id='library-heading'
  const header=node('header')
  add=button(t('+ Add images','＋ 加入圖片'),()=>input.click(),'primary')
  const close=button('×',()=>library.close(),'x')
  close.setAttribute('aria-label',t('Close','關閉'))
  header.append(heading,add,close)
  filters=node('div','','filters')
  catalog=node('div','','catalog busy')
  const footer=node('footer')
  feedback=node('output')
  feedback.role='status'
  tell()
  download=button(t('Export notes','匯出筆記'),()=>{
    if(editor.exportNotes())tell(t('Notes file prepared.','筆記檔已準備好。'))
    else tell(t('Could not export notes.','未能匯出筆記。'),true)
  })
  pages=node('div','','pages')
  footer.append(feedback,download,pages)
  library.replaceChildren(header,filters,catalog,footer)
  library.showModal()
  editor.track(library,()=>library.close())
  busy(true)
  try {
    db??=await openLibrary()
    await list()
    if(library.open)await render()
  } catch {
    tell(t('Browser storage unavailable. Allow site data and reopen.','未能使用瀏覽器儲存空間。請允許網站資料後重開。'),true)
    catalog.setAttribute('aria-busy','false')
  }
}

import css from './review.css'
import {sheetHistory} from './back.mjs'
import {createStore, emptyRecord, keyOf} from './state.mjs'
import {mountSurface} from './surface.mjs'

export const node = (tag, text='', className='') => Object.assign(document.createElement(tag), {className,textContent:text})
export function button(text, click, cls='') {
  const b = node('button',text,cls)
  b.type = 'button'
  b.onclick = click
  return b
}

function language(zh) {
  const t = (en,hk) => zh ? hk : en
  return {
    close:t('Close','關閉'), remove:t('Remove image','移除圖片'), restore:t('Restore image','復原圖片'),
    reject:t('Remove this image?','移除呢張圖片？'), erase:t('Delete this note?','刪除呢則筆記？'),
    details:t('This image will be excluded from review. You can restore it with its notes.','呢張圖會退出參考集。可以連同筆記一齊復原。'),
    cancel:t('Cancel','取消'), del:t('Delete','刪除'), edit:t('Edit','編輯'), deleted:t('Image removed','已移除圖片'),
    title:t('Notes','圖像筆記'), pending:t('Review','待核對'), aligned:t('Aligned','已對齊'), fix:t('Needs work','要修正'),
    removed:t('Removed','已移除'), mark:t('Marked area','已標記位置'), save:t('Save note','儲存筆記'),
    update:t('Save edit','儲存修改'), clear:t('Clear mark','清除標記'), pin:t('Marker','標記'),
    text:t('Add a comment…','寫低想保留或修改嘅地方…'), empty:t('No notes on this image yet.','呢張圖未有筆記。'),
    hint:t('Click to pin or drag to mark an area.','點一下落標記，或者拖出一個框。'),
    saved:t('Saved on this device','已儲存喺呢部裝置'), local:t('Stored in this browser','只儲存喺呢個瀏覽器'),
    conflict:t('Changed in another tab. Reopen the image to see the latest notes.','其他分頁已經修改。請重新開圖查看最新筆記。'),
    storage:t('Could not save. Check browser storage.','未能儲存。請檢查瀏覽器儲存空間。'),
    failed:t('Image unavailable','未能載入圖片'), more:t('More notes','更多筆記'),
    export:t('Export notes','匯出筆記'), exported:t('Notes file prepared','筆記檔已準備好'),
    draft:t('Discard the unsaved note?','放棄未儲存嘅筆記？'), discard:t('Discard','放棄')
  }
}

export function createEditor({zh=()=>true, light=()=>false, changed=()=>{}, exported=()=>{}}={}) {
  const host = node('div')
  host.setAttribute('data-image-notes','')
  document.body.append(host)
  const root = host.attachShadow({mode:'open'})
  const track = sheetHistory()
  const dialog = node('dialog','','editor')
  const confirm = node('dialog','','confirm')
  const style = node('style',css)
  root.append(style, dialog, confirm)
  const store = createStore({
    get length() { return localStorage.length },
    getItem:k=>localStorage.getItem(k), key:i=>localStorage.key(i),
    setItem:(k,v)=>localStorage.setItem(k,v)
  })
  const read = subject => {
    try { return store.read(subject) } catch { return emptyRecord(subject) }
  }
  let record, current, surface, editing, mark, labels, limit, returnTo, closing = false
  const get = id => root.getElementById(id)
  const form = node('textarea')
  form.maxLength = 2000
  form.rows = 2
  form.oninput = updateForm
  const hasDraft = () => Boolean(mark || form.value.trim())
  function ask(title,description,action,yes) {
    if (confirm.open) return
    const heading = node('h3',title)
    heading.id = 'question'
    confirm.setAttribute('aria-labelledby',heading.id)
    const controls = node('div','','actions')
    const cancel = button(labels.cancel,()=>confirm.close())
    controls.append(cancel,button(action,()=>{confirm.close();yes()},'danger fill'))
    confirm.replaceChildren(heading)
    if(description)confirm.append(node('p',description))
    confirm.append(controls)
    confirm.showModal()
    cancel.focus()
  }
  function reset() {
    mark = editing = null
    form.value = ''
    updateForm()
  }
  function updateForm() {
    if (!get('save')) return
    get('save').disabled = !hasDraft()
    get('save').textContent = editing ? labels.update : labels.save
    get('clear').hidden = !mark
    get('cancel').hidden = !editing
    surface?.update(record.notes, mark, editing)
  }
  const message = (text,error=false) => {
    if (!get('feedback')) return
    get('feedback').textContent = text
    get('feedback').classList.toggle('danger',error)
  }
  function commit(command) {
    try { record = store.write(current,command,record.updated) }
    catch(e) {
      message(e.message === 'Revision conflict' ? labels.conflict : labels.storage,true)
      return false
    }
    if (command.type === 'comment' || command.type === 'remove' || command.id === editing) reset()
    if (['remove','restore'].includes(command.type)) render()
    else refresh()
    changed(current,record)
    message(labels.saved)
    return true
  }
  function exportNotes() {
    try {
      const packet = {version:1,reviews:store.all()}
      const bytes = new Blob([JSON.stringify(packet,null,2)+'\n'],{type:'application/json'})
      const a = node('a')
      a.download = 'studio-review.json'
      a.href = URL.createObjectURL(bytes)
      root.append(a)
      a.click()
      a.remove()
      setTimeout(()=>URL.revokeObjectURL(a.href),30000)
      message(labels.exported)
      exported(packet)
      return true
    } catch { message(labels.storage,true);return false }
  }
  function highlight(id) {
    const notes = get('notes')
    const i = record.notes.findIndex(n=>n.id === id)
    if (record.notes.length-i > limit) { limit=record.notes.length-i;refresh() }
    for (const item of notes.querySelectorAll('article')) {
      item.classList.toggle('selected', item.dataset.id===id)
      if (item.dataset.id===id) item.scrollIntoView({block:'nearest'})
    }
    surface.focus(id)
  }
  function noteRow(note,i) {
    const row = node('article')
    row.dataset.id = note.id
    const top = node('div','','line')
    const index = node('span',String(i+1),'number')
    const stamp = node('time',new Date(note.at).toLocaleString(zh()?'zh-HK':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}))
    const edit = () => {
      const start = () => {
        editing = note.id
        form.value = note.text
        mark = note.mark
        updateForm()
        form.focus()
      }
      if (hasDraft()) ask(labels.draft,'',labels.discard,start)
      else start()
    }
    top.append(index,stamp,button(labels.edit,edit,'small'),button(labels.del,
      ()=>ask(labels.erase,note.text,labels.del,()=>commit({type:'delete-note',id:note.id})),'small danger'))
    row.append(top)
    const text = note.text || labels.mark
    row.append(note.mark ? button(text,()=>highlight(note.id),'body') : node('p',text))
    return row
  }
  function refresh() {
    get('remove').hidden = record.status==='removed'
    if (record.status==='removed') return
    for (const b of get('states').children) b.setAttribute('aria-pressed', b.value === record.status)
    get('count').textContent = String(record.notes.length)
    const list = get('notes')
    const offset = Math.max(0,record.notes.length-limit)
    const rows = record.notes.slice(offset).map((n,i)=>noteRow(n,i+offset)).reverse()
    if (offset) rows.push(button(labels.more,()=>{limit+=24;refresh()}))
    if (!rows.length) rows.push(node('p',labels.empty,'muted'))
    list.replaceChildren(...rows)
    updateForm()
  }
  function requestRemove() {
    ask(labels.reject,hasDraft()?labels.details+' '+labels.draft:labels.details,labels.remove,()=>commit({type:'remove'}))
  }
  const finish = () => {
    if (!dialog.open) return
    closing = true
    surface?.disconnect()
    surface = null
    dialog.close()
    dialog.replaceChildren()
    const done = returnTo
    returnTo = null
    current = null
    closing = false
    done?.()
  }
  const dismiss = () => hasDraft() ? ask(labels.draft,'',labels.discard,finish) : finish()
  function render() {
    surface?.disconnect()
    surface = null
    const top = node('header')
    const title = node('h2',current.title)
    title.id = 'title'
    dialog.setAttribute('aria-labelledby','title')
    const close = button('×',dismiss,'x')
    close.setAttribute('aria-label',labels.close)
    top.append(node('span',labels.title,'eyebrow'),title,close)
    const footer = node('footer')
    const feedback = node('span',labels.local)
    feedback.id='feedback'
    feedback.role='status'
    const remove = button(labels.remove,requestRemove,'danger')
    remove.id = 'remove'
    footer.append(feedback,button(labels.export,exportNotes),remove)
    const body = node('div','','split')
    dialog.replaceChildren(top, body, footer)
    if (record.status==='removed') {
      body.className = 'gone'
      body.append(node('h3',labels.deleted),button(labels.restore,()=>commit({type:'restore'}),'primary'))
      refresh()
      return
    }
    const area = node('section','','image-side')
    const stage = node('div','','stage')
    area.append(stage,node('p',labels.hint,'hint'))
    const sidebar = node('aside')
    const decisions = node('div','','states')
    decisions.id = 'states'
    for (const status of ['pending','aligned','fix']) {
      const action = button(labels[status],()=>commit({type:'status',status}))
      action.value = status
      decisions.append(action)
    }
    form.placeholder = labels.text
    form.setAttribute('aria-label',labels.text)
    const compose = node('div','','compose')
    const actions = node('div','','actions')
    const save = button(labels.save,()=>{
      if (!hasDraft()) return
      commit({type:'comment',id:editing || crypto.randomUUID(),text:form.value,mark,edit:Boolean(editing)})
    },'primary')
    save.id='save'
    const clear = button(labels.clear,()=>{mark=null;updateForm()},'small')
    clear.id='clear'
    const cancel = button(labels.cancel,reset,'small')
    cancel.id='cancel'
    actions.append(clear,cancel,save)
    compose.append(form,actions)
    const heading = node('h3',labels.title)
    const count = node('span','','count')
    count.id='count'
    heading.append(count)
    const list = node('div','','notes')
    list.id='notes'
    sidebar.append(decisions, compose, heading, list)
    body.append(area,sidebar)
    surface = mountSurface(stage,current,labels,m=>{mark=m;updateForm()},highlight)
    refresh()
  }
  dialog.oncancel = e => { e.preventDefault();dismiss() }
  dialog.onkeydown = e => {
    e.stopPropagation()
    if(e.key==='Enter' && (e.ctrlKey||e.metaKey) && !get('save')?.disabled) get('save')?.click()
  }
  confirm.onkeydown = e=>e.stopPropagation()
  function open(subject, options={}) {
    if (dialog.open) return
    current = subject
    record = read(current)
    labels = language(zh())
    host.toggleAttribute('data-light',Boolean(light()))
    returnTo = options.onClose
    mark = editing = null
    limit = 24
    form.value=''
    render()
    dialog.showModal()
    track(dialog,()=>confirm.open ? confirm.close() : dismiss())
    dialog.querySelector('.x').focus({preventScroll:true})
    if (options.remove && record.status !== 'removed') requestRemove()
  }
  addEventListener('storage', e=>{
    if (!store.owns(e.key) && e.key!==null) return
    if (current && (!e.key || e.key === keyOf(current))) {
      if (!hasDraft()) {record=read(current);render()}
      else message(labels.conflict,true)
    }
    changed()
  })
  return {open,read,host,track,exportNotes,active:()=>dialog.open && !closing,close:finish}
}

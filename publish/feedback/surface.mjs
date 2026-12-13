import {region} from './state.mjs'

const percent = value => value * 100 + '%'

export function mountSurface(host, subject, labels, onPick, onSelect) {
  const [x, y, w, h] = subject.box || [0,0,1,1]
  const canvas = document.createElement('div')
  canvas.className = 'photo'
  canvas.tabIndex = 0
  canvas.role = 'group'
  canvas.setAttribute('aria-label', labels.hint)
  const image = new Image()
  image.alt = subject.title
  image.draggable = false
  Object.assign(image.style, {left:percent(-x / w), top:percent(-y / h), width:percent(1 / w), height:percent(1 / h)})
  const marks = document.createElement('div')
  marks.className = 'marks'
  canvas.append(image, marks)
  host.replaceChildren(canvas)
  host.setAttribute('aria-busy', 'true')
  let connected = true, notes = [], pending = null, editing = null, focused = null
  function fit() {
    if (!image.naturalWidth || !host.clientWidth || !host.clientHeight) return
    const ratio = image.naturalWidth * w / (image.naturalHeight * h)
    const width = Math.min(host.clientWidth - 24, (host.clientHeight - 24) * ratio)
    canvas.style.width = width + 'px'
    canvas.style.height = width / ratio + 'px'
  }
  const resize = new ResizeObserver(fit)
  resize.observe(host)
  image.onload = () => {
    if (!connected) return
    fit()
    host.setAttribute('aria-busy','false')
  }
  image.onerror = () => {
    if (!connected) return
    host.setAttribute('aria-busy','false')
    host.textContent = labels.failed
  }
  image.src = subject.source

  function place(mark, number, id) {
    const [a,b,c,d] = mark
    const node = document.createElement(id ? 'button' : 'span')
    node.className = 'spot' + (id && id !== focused ? '' : ' selected')
    if (id) {
      node.setAttribute('aria-label', labels.pin + ' ' + number)
      node.onclick = () => { focused = id; draw(); onSelect(id) }
    }
    Object.assign(node.style,{left:percent(a), top:percent(b), width:percent(c-a), height:percent(d-b)})
    if (a === c && b === d) node.classList.add('point')
    const tag = document.createElement('b')
    tag.textContent = number
    if (a > .91) tag.style.left = '-12px'
    if (b < .1) tag.style.top = '12px'
    node.append(tag)
    marks.append(node)
  }
  function draw() {
    marks.replaceChildren()
    notes.forEach((note, i) => {
      if (note.mark && editing !== note.id) place(note.mark, i+1, note.id)
    })
    if (pending) place(pending, editing ? notes.findIndex(n => n.id === editing)+1 : '+')
  }

  let drag
  function xy(e) {
    const rect = canvas.getBoundingClientRect()
    return [(e.clientX-rect.left)/rect.width, (e.clientY-rect.top)/rect.height]
  }
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button || e.target.closest('button')) return
    canvas.setPointerCapture(e.pointerId)
    drag = {id:e.pointerId, at:xy(e), prev:pending}
  }
  canvas.onpointermove = e => {
    if (drag?.id !== e.pointerId) return
    pending = region(drag.at,xy(e))
    draw()
  }
  canvas.onpointerup = e => {
    if (drag?.id !== e.pointerId) return
    const end = xy(e)
    const tiny = Math.abs(drag.at[0]-end[0])*canvas.clientWidth < 6 || Math.abs(drag.at[1]-end[1])*canvas.clientHeight < 6
    pending = region(drag.at, end, tiny)
    focused = drag = null
    draw()
    onPick(pending)
  }
  canvas.onpointercancel = () => {
    if (drag) { pending = drag.prev; drag = null; draw() }
  }
  canvas.onkeydown = e => {
    if (e.target !== canvas) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      pending = [.5,.5,.5,.5]
    } else if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      const [a,b] = pending || [.5,.5]
      const dx = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft')
      const dy = (e.key === 'ArrowDown') - (e.key === 'ArrowUp')
      pending = region([a+dx*.02,b+dy*.02],[0,0],true)
    } else return
    draw()
    onPick(pending)
  }
  return {
    update(list,mark,id) { notes = list; pending = mark; editing = id; draw() },
    focus(id) { focused = id;draw() },
    disconnect() { connected = false; resize.disconnect() }
  }
}

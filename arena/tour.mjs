import { Vector3 } from 'three'
import { Circuit, elapsed, gates, radius } from './tour-route.mjs'
import { rings } from './tour-rings.mjs'
import { isZhLocale, normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'

const ink = '#07131fee'
const gold = '#ffcc60'
const mint = '#75ffde'
const white = '#fffdf6'
const font = 'system-ui, sans-serif'
const canvasSizes = new WeakMap()
function readCanvasSize(canvas) {
  let cached = canvasSizes.get(canvas)
  if (cached) return cached
  if (typeof ResizeObserver === 'function' && typeof canvas.nodeType === 'number') {
    const entry = { w: canvas.clientWidth || 0, h: canvas.clientHeight || 0 }
    try {
      const ro = new ResizeObserver(() => {
        entry.w = canvas.clientWidth || 0
        entry.h = canvas.clientHeight || 0
      })
      ro.observe(canvas)
      canvasSizes.set(canvas, entry)
      return entry
    } catch {}
  }
  return { w: canvas.clientWidth, h: canvas.clientHeight }
}

function panel(ctx, x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x + 6, y)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w - 6, y + h)
  ctx.lineTo(x, y + h)
  ctx.closePath()
  ctx.fill()
}

function lapBar(ctx, lap, langOrZh, w, h) {
  const code = typeof langOrZh === 'string' ? (normalizeLocale(langOrZh) || 'en') : (langOrZh ? 'zh-HK' : 'en')
  const zh = isZhLocale(code)
  const tr = (en, zhText) => translate(en, zhText, code)
  const { index, time, finish, record, best, flash } = lap
  const gate = gates[index]
  const compact = h < 460 || w < 500
  const y = h < 460 ? 53 : 71
  const x = w / 2
  const color = flash > .2 || finish ? mint : gold
  const title = finish ? record
    ? tr('NEW BEST', '個人最佳')
    : tr('LAP COMPLETE', '完成一圈')
    : zh ? gate.zh : gate.en
  const counter = Math.min(index + 1, gates.length) + '/' + gates.length
  ctx.save()
  ctx.translate(x, y)
  if (compact) ctx.scale(Math.min(.85, (w - 20) / 310), .85)
  panel(ctx, -155, 0, 310, 32, ink)
  panel(ctx, -155, 0, 60, 32, color)
  ctx.fillStyle = '#112031'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.font = 'bold 13px ' + font
  ctx.fillText(counter, -125, 16)
  ctx.fillStyle = color
  ctx.fillText(title, -24, 16, 131)
  ctx.fillStyle = white
  ctx.font = 'bold 17px ui-monospace, monospace'
  ctx.fillText(elapsed(time), 96, 16)
  for (let i = 0; i < gates.length; i++) {
    panel(ctx, -155 + i * 25.25, 33, 25, 3, i < index ? mint : i === index ? gold : '#132334aa')
  }
  if (finish || !lap.moving) {
    const pb = best ? tr('BEST ' + elapsed(best), '最佳 ' + elapsed(best)) : ''
    const go = tr('FLY THROUGH THE GOLD RINGS', '穿過金環 • 起步計時')
    const done = record ? tr('12 GATES CLEARED', '完成 12 個飛環') : pb
    const text = finish ? done : go + (pb ? '   ' + pb : '')
    ctx.font = '700 11px ' + font
    const width = Math.min(290, ctx.measureText(text).width + 30)
    panel(ctx, -width / 2, 42, width, 22, ink)
    ctx.fillStyle = white
    ctx.fillText(text, 0, 53, width - 20)
  }
  ctx.restore()
}

// Keep the arrow in the right half-plane when the target is behind us.
// Projecting through the near plane would invert both screen coordinates.
const v = new Vector3()
export function pointer(camera, center, w, h) {
  v.copy(center).applyMatrix4(camera.matrixWorldInverse)
  const x = v.x * camera.projectionMatrix.elements[0]
  const y = -v.y * camera.projectionMatrix.elements[5]
  const depth = -v.z
  const radial = h * .5 * camera.projectionMatrix.elements[5] * radius / Math.max(.1, depth)
  const inside = depth > .1 && Math.abs(x) < depth * .77 && Math.abs(y) < depth * .62
  if (inside) {
    return {
      x: w * .5 * (1 + x / depth), y: h * .5 * (1 + y / depth),
      radial, visible: true
    }
  }
  const angle = Math.hypot(x, y) < 1e-6 ? 0 : Math.atan2(y * h, x * w)
  const dx = Math.cos(angle), dy = Math.sin(angle)
  const r = 1 / Math.hypot(dx / (w * .36), dy / (h * .24))
  return { x: w / 2 + dx * r, y: h / 2 + dy * r, visible: false, angle }
}

function guide(ctx, camera, lap, w, h) {
  const gate = gates[lap.index]
  const aim = pointer(camera, gate.center, w, h)
  const distance = lap.to.distanceTo(gate.center)
  const label = Math.round(distance * 5) + ' m'
  ctx.save()
  if (!aim.visible) {
    ctx.translate(aim.x, aim.y)
    ctx.rotate(aim.angle)
    ctx.fillStyle = gold
    ctx.strokeStyle = '#14253f'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(14, 0)
    ctx.lineTo(-8, -9)
    ctx.lineTo(-4, 0)
    ctx.lineTo(-8, 9)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
    ctx.restore()
    return
  }
  // Keep the centre of the opening clear, especially on final approach.
  if (distance > radius * 1.4) {
    let y = aim.y - aim.radial - 21
    if (y < 118) y = aim.y + aim.radial + 23
    if (y < h - 48) {
      panel(ctx, aim.x - 35, y - 10, 70, 20, ink)
      ctx.fillStyle = gold
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 12px ' + font
      ctx.fillText(label, aim.x, y, 55)
    }
  }
  ctx.restore()
}

export function tour(scene) {
  const lap = new Circuit()
  const hoops = rings(scene)
  let view
  function start(me) {
    lap.start(me)
    hoops.update(0, lap)
  }
  function stop() {
    lap.active = false
    view = null
    hoops.hide()
  }
  function update(t, dt, camera, _weather, state, me) {
    if (!lap.active) return
    if (!state?.flight || !me) return stop()
    view = camera
    lap.step(me, dt)
    if (lap.active) hoops.update(t, lap)
    else stop()
  }
  function draw(ctx, lang) {
    if (!lap.active || !view) return
    const { w, h } = readCanvasSize(ctx.canvas)
    if (!lap.finish) guide(ctx, view, lap, w, h)
    lapBar(ctx, lap, lang, w, h)
  }
  function dispose() {
    stop()
    hoops.dispose()
  }
  return { start, stop, get active() { return lap.active }, get index() {return lap.index}, get finish() {return !!lap.finish}, update, draw, dispose }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

function makeMiniDom() {
  class MiniClassList {
    constructor() { this.set = new Set() }
    add(k) { this.set.add(k) }
    remove(k) { this.set.delete(k) }
    toggle(k, force) {
      const next = force === undefined ? !this.set.has(k) : !!force
      if (next) this.set.add(k); else this.set.delete(k)
      return next
    }
    contains(k) { return this.set.has(k) }
  }
  class MiniEl {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase()
      this.attrs = { ...attrs }
      this.dataset = {}
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('data-')) this.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = String(v)
      }
      this.hidden = 'hidden' in attrs
      this.classList = new MiniClassList()
      this.style = {}
      this.textContent = ''
      this.children = []
      this.listeners = new Map()
      this.rect = { left: 0, top: 0, width: 200, height: 48 }
    }
    setAttribute(k, v) { this.attrs[k] = String(v) }
    getAttribute(k) { return this.attrs[k] ?? null }
    getBoundingClientRect() { return this.rect }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, [])
      this.listeners.get(type).push(fn)
    }
    dispatch(type, ev) {
      for (const fn of this.listeners.get(type) || []) fn(ev)
    }
    setPointerCapture() {}
    remove() {}
  }

  const byAction = {}
  const zoomBtns = [3, 2, 1, 0].map(i => {
    const b = new MiniEl('button', { 'data-zoom': i, 'aria-pressed': i === 0 ? 'true' : 'false' })
    return b
  })
  const cycleSpan = new MiniEl('span')
  cycleSpan.textContent = '3P'
  for (const act of ['menu', 'score', 'cycle', 'lens', 'ping', 'bank', '1', '2', '3', '4', 'swap', 'guard', 'cover', 'stow', 'lock', 'boost', 'jump', 'dive', 'fire']) {
    const b = new MiniEl('button', { 'data-action': act })
    b.span = act === 'cycle' ? cycleSpan : new MiniEl('span')
    b.path = new MiniEl('path')
    b.querySelector = sel => sel === 'span' ? b.span : sel === 'path' ? b.path : null
    byAction[act] = b
  }
  const stick = new MiniEl('div')
  stick.firstElementChild = new MiniEl('i')
  const zoomRail = new MiniEl('div', { hidden: '' })
  zoomRail.rect = { left: 100, top: 180, width: 200, height: 48 }
  zoomRail.querySelectorAll = sel => sel === 'button[data-zoom]' ? zoomBtns : []

  const hud = new MiniEl('div')
  hud.querySelector = sel => sel === '.pilot-stick' ? stick : sel === '.pilot-scope-zoom' ? zoomRail : null
  hud.querySelectorAll = sel => {
    if (sel === 'button' || sel === 'button[data-action]' || sel.includes('.pilot-tools')) return Object.values(byAction)
    return []
  }
  const canvas = new MiniEl('canvas')

  const origDoc = globalThis.document
  const origMatch = globalThis.matchMedia
  const origWin = globalThis.innerWidth
  globalThis.innerWidth = 390
  globalThis.matchMedia = () => ({ matches: true })
  globalThis.document = {
    documentElement: { lang: 'en', classList: new MiniClassList() },
    body: { append() {} },
    createElement: () => hud
  }
  return {
    hud, canvas, zoomRail, zoomBtns, byAction,
    restore() {
      globalThis.document = origDoc
      globalThis.matchMedia = origMatch
      globalThis.innerWidth = origWin
    }
  }
}

test('touchControls exposes guided 1P/3P badge, interactive sniper zoom tap/drag, and 2-finger pinch zoom', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return { format: 'module', source: "export default ''", shortCircuit: true }
    }
  })
  t.after(() => cssHook.deregister())
  const { touchControls } = await import('./input-touch.mjs')
  const dom = makeMiniDom()
  const turns = []
  const zoomSets = []
  const zoomSteps = []
  const state = {
    cover: 3, stow: false, weapon: 5, bank: 1,
    move() {},
    turn(dx, dy) { turns.push([dx, dy]) },
    action() {}
  }
  try {
    const tc = touchControls(dom.canvas, state, new AbortController().signal, {
      onScopeZoom: d => zoomSteps.push(d),
      onScopeZoomSet: idx => zoomSets.push(idx)
    })
    tc.show(true, true, true)
    assert.equal(dom.zoomRail.hidden, true, 'zoom rail stays hidden outside sniper scope')
    assert.equal(dom.byAction.cycle.span.textContent, '3P')

    // Switch to 1P cockpit -> badge flips to 1P and aria-pressed lights up
    tc.setViewState({ cockpit: true, scoped: false, zoomIndex: 0 })
    assert.equal(dom.byAction.cycle.span.textContent, '1P')
    assert.equal(dom.byAction.cycle.getAttribute('aria-pressed'), 'true')

    // Enter sniper scope -> interactive zoom rail becomes visible
    tc.setViewState({ cockpit: false, scoped: true, zoomIndex: 0 })
    assert.equal(dom.zoomRail.hidden, false)
    assert.equal(dom.zoomBtns[3].getAttribute('aria-pressed'), 'true') // 2x (data-zoom=0)

    // Tap directly on 8x button (data-zoom=2)
    dom.hud.dispatch('pointerdown', {
      currentTarget: dom.hud, pointerId: 1, pointerType: 'touch', clientX: 225, clientY: 204,
      target: { closest: sel => sel === '.pilot-scope-zoom' ? dom.zoomRail : sel === 'button[data-zoom]' ? dom.zoomBtns[1] : null },
      preventDefault() {}
    })
    assert.deepEqual(zoomSets, [2])
    assert.equal(dom.zoomBtns[1].getAttribute('aria-pressed'), 'true')

    // Drag along horizontal portrait rail to 16x (right edge)
    dom.hud.dispatch('pointermove', { currentTarget: dom.hud, pointerId: 1, pointerType: 'touch', clientX: 295, clientY: 204 })
    dom.hud.dispatch('pointerup', { currentTarget: dom.hud, pointerId: 1 })
    assert.equal(zoomSets.at(-1), 3)

    // 2-finger pinch-out on canvas zooms IN without spinning camera aim
    turns.length = 0
    const canvasTarget = { closest: () => null }
    dom.canvas.dispatch('pointerdown', { currentTarget: dom.canvas, pointerId: 10, pointerType: 'touch', clientX: 100, clientY: 400, target: canvasTarget, preventDefault() {} })
    dom.canvas.dispatch('pointerdown', { currentTarget: dom.canvas, pointerId: 11, pointerType: 'touch', clientX: 200, clientY: 400, target: canvasTarget, preventDefault() {} })
    dom.canvas.dispatch('pointermove', { currentTarget: dom.canvas, pointerId: 11, pointerType: 'touch', clientX: 260, clientY: 400 })
    assert.deepEqual(zoomSteps, [1])
    assert.equal(turns.length, 0, 'pinch gesture must not rotate sniper aim')
    // Pinch-in zooms OUT
    dom.canvas.dispatch('pointermove', { currentTarget: dom.canvas, pointerId: 11, pointerType: 'touch', clientX: 190, clientY: 400 })
    assert.deepEqual(zoomSteps, [1, -1])
    dom.canvas.dispatch('pointerup', { currentTarget: dom.canvas, pointerId: 10 })
    dom.canvas.dispatch('pointerup', { currentTarget: dom.canvas, pointerId: 11 })

    // Hide resets view state cleanly
    tc.hide()
    assert.equal(dom.zoomRail.hidden, true)
    assert.equal(dom.byAction.cycle.span.textContent, '3P')
  } finally {
    dom.restore()
  }
})

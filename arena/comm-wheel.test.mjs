import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'

function createFakeDom() {
  class FakeClassList {
    constructor() { this.set = new Set() }
    add(...names) { for (const n of names) if (n) this.set.add(n) }
    remove(...names) { for (const n of names) this.set.delete(n) }
    toggle(name, force) {
      if (force === undefined) {
        if (this.set.has(name)) { this.set.delete(name); return false }
        this.set.add(name); return true
      }
      if (force) this.set.add(name)
      else this.set.delete(name)
      return !!force
    }
    contains(name) { return this.set.has(name) }
  }

  class FakeElement extends EventTarget {
    constructor(tag) {
      super()
      this.tagName = tag.toUpperCase()
      this.children = []
      this.parentElement = null
      this.classList = new FakeClassList()
      this.dataset = {}
      this.attributes = new Map()
      this.style = {}
      this.hidden = false
      this._textContent = ''
    }
    set className(val) {
      this.classList.set = new Set(String(val || '').split(/\s+/).filter(Boolean))
    }
    get className() { return [...this.classList.set].join(' ') }
    set textContent(val) { this._textContent = String(val ?? '') }
    get textContent() {
      if (this.children.length === 0) return this._textContent
      return this.children.map(c => c.textContent).join('')
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)) }
    getAttribute(k) { return this.attributes.get(k) ?? null }
    append(...nodes) {
      for (const n of nodes) {
        n.parentElement = this
        this.children.push(n)
      }
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null
      this.children = []
      this.append(...nodes)
    }
    remove() {
      if (!this.parentElement) return
      const idx = this.parentElement.children.indexOf(this)
      if (idx >= 0) this.parentElement.children.splice(idx, 1)
      this.parentElement = null
    }
    getBoundingClientRect() {
      return {left: 460, top: 180, width: 360, height: 360}
    }
  }

  const head = new FakeElement('head')
  const body = new FakeElement('body')
  const doc = {
    head,
    body,
    pointerLockElement: null,
    createElement: tag => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag)
  }
  return {doc}
}

test('comm-wheel supports hold-C flick-release, quick-tap sticky mode, dynamic Ult %, cooldown, and SVG wedge geometry', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.cwheel-root{}'", shortCircuit: true}
    }
  })
  t.after(() => hooks.deregister())

  const {doc} = createFakeDom()
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc)
    else delete globalThis.document
  })
  globalThis.document = doc

  const {createCommWheel, buildWedgePath, COMM_ITEMS} = await import('./comm-wheel.mjs')

  assert.equal(COMM_ITEMS.length, 8)
  const path0 = buildWedgePath(0)
  assert.ok(path0.startsWith('M ') && path0.includes(' A ') && path0.endsWith('Z'))

  let ultCharge = 64
  const triggered = []
  const openStates = []
  const mount = doc.createElement('div')
  doc.body.append(mount)

  const wheel = createCommWheel(mount, {
    lang: 'en',
    cooldownMs: 1000,
    tapThresholdMs: 220,
    getUltPct: () => ultCharge,
    onTrigger: payload => triggered.push(payload),
    onOpenChange: open => openStates.push(open)
  })
  t.after(() => wheel.dispose())

  // 1. Hold C -> flick up (12:00 = Hello) -> release C triggers Hello!
  wheel.handleCommKey(true, 1000)
  assert.equal(wheel.isOpen(), true)
  assert.equal(wheel.getSelectedIndex(), -1)

  // Pointer-lock delta upward selects slice 0 (hello)
  doc.pointerLockElement = mount
  wheel.handleCommMove(0, -60, null, 1050)
  assert.equal(wheel.getSelectedIndex(), 0)
  const res1 = wheel.handleCommKey(false, 1300)
  assert.equal(res1.emoteId, 'hello')
  assert.equal(res1.chatText, '👋 Hello!')
  assert.equal(wheel.isOpen(), false)
  assert.equal(triggered.length, 1)

  // 2. Anti-spam cooldown blocks immediate re-trigger within 1000ms
  wheel.handleCommKey(true, 1500)
  wheel.moveDelta(0, -60, 1520)
  const blocked = wheel.handleCommKey(false, 1800)
  assert.equal(blocked, null)
  assert.equal(triggered.length, 1)

  // 3. Quick tap C (<220ms) stays open in sticky mode until confirm/click or C again
  wheel.handleCommKey(true, 2600)
  wheel.handleCommKey(false, 2700)
  assert.equal(wheel.isOpen(), true)
  assert.equal(wheel.isSticky(), true)

  // Select Ultimate Status (slice 5, bottom-left) via unlocked pointer coordinates
  doc.pointerLockElement = null
  // Stage center is (460+180=640, 180+180=360); bottom-left is dx=-70, dy=+70 -> (570, 430)
  wheel.handleCommMove(0, 0, {clientX: 570, clientY: 430}, 2750)
  assert.equal(wheel.getSelectedIndex(), 5)
  const resUlt = wheel.confirm(2800)
  assert.equal(resUlt.emoteId, 'ult')
  assert.equal(resUlt.ultPct, 64)
  assert.deepEqual(resUlt.extra, {ultPct: 64})
  assert.equal(resUlt.chatText, '⚡ Ultimate charging (64%)')
  assert.equal(wheel.isOpen(), false)

  // 4. Ready ult (100%) + bilingual zh-HK switch + Salute emote
  ultCharge = 100
  wheel.setLang('zh-HK')
  wheel.open({sticky: true, now: 4200})
  const resUltReady = wheel.triggerIndex(5, 4250)
  assert.equal(resUltReady.chatText, '⚡ 大絕（全彈發射）已就緒！(100%)')

  wheel.open({sticky: true, now: 5600})
  // Tap C again while sticky closes/cancels
  wheel.handleCommKey(true, 5650)
  assert.equal(wheel.isOpen(), false)

  // Trigger Salute (index 7, 10:30)
  wheel.open({sticky: true, now: 7000})
  const resSalute = wheel.triggerIndex(7, 7050)
  assert.equal(resSalute.emoteId, 'salute')
  assert.equal(resSalute.chatText, '✨ 機師敬禮！')
  assert.equal(openStates[0], true)
  assert.equal(openStates.at(-1), false)

  // 5. SVG icons, ARIA attributes, and 7-locale labels
  wheel.setLang('ja')
  const findWedge = node => {
    if (!node) return null
    const cls = String(node.className || node.getAttribute?.('class') || '')
    if (cls.split(/\s+/).includes('cwheel-wedge')) return node
    for (const ch of node.children || []) {
      const hit = findWedge(ch)
      if (hit) return hit
    }
    return null
  }
  const wedge = findWedge(mount)
  assert.ok(wedge, 'comm wheel renders wedge elements')
  assert.equal(wedge.getAttribute('role'), 'button')
  assert.ok(wedge.getAttribute('aria-label')?.length > 0)
})

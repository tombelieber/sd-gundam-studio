import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {
  EXCLUDED_TOUCH_SELECTORS,
  THERMAL_DURATION_MS,
  THERMAL_INTERVAL_MS,
  VIRTUAL_CENTER,
  VIRTUAL_SPAN,
  computeLookDelta,
  createIosProMotionController,
  detectIosProMotionSupport
} from './ios-promotion.mjs'
import {readOptions} from './options.mjs'

function createMockElement(tag = 'div') {
  const attrs = new Map()
  const listeners = new Map()
  const children = []
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    classList: { toggle() {}, add() {}, remove() {} },
    hidden: false,
    textContent: '',
    dataset: {},
    style: {},
    scrollLeft: 0,
    scrollTop: 0,
    scrollCalls: [],
    parent: null,
    children,
    setAttribute(k, v) { attrs.set(k, String(v)) },
    getAttribute(k) { return attrs.get(k) ?? null },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') n.parent = el
        children.push(n)
      }
    },
    remove() {
      if (el.parent) {
        const idx = el.parent.children.indexOf(el)
        if (idx >= 0) el.parent.children.splice(idx, 1)
        el.parent = null
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    emit(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event)
    },
    scrollTo(opts) {
      el.scrollCalls.push(opts)
      if (opts?.left !== undefined) el.scrollLeft = opts.left
      if (opts?.top !== undefined) el.scrollTop = opts.top
    }
  }
  return el
}

function installMockDom(t) {
  const prevDoc = globalThis.document
  const body = createMockElement('body')
  const head = createMockElement('head')
  globalThis.document = {
    body,
    head,
    hidden: false,
    createElement: tag => createMockElement(tag)
  }
  t.after(() => {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
  })
  return { body, head }
}

function createFakeRaf() {
  let nextId = 1
  const queue = new Map()
  return {
    schedule(fn) {
      const id = nextId++
      queue.set(id, fn)
      return id
    },
    cancel(id) {
      queue.delete(id)
    },
    flush() {
      const entries = [...queue.entries()]
      queue.clear()
      for (const [, fn] of entries) fn()
    },
    pendingCount() {
      return queue.size
    }
  }
}

test('detectIosProMotionSupport gates strictly to iOS/iPadOS or ?ios120=1 and excludes Desktop/Android', () => {
  // Desktop browsers -> strictly false
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 0
  }), false)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    platform: 'Win32',
    maxTouchPoints: 10
  }), false)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0',
    platform: 'Linux x86_64',
    maxTouchPoints: 0
  }), false)
  // macOS Chrome with CDP touch emulation (maxTouchPoints: 5) -> strictly false
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 5
  }), false)
  // Android Chrome -> strictly false
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 5
  }), false)
  // setting: 'on' on desktop without ?ios120=1 still strictly false
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    setting: 'on'
  }), false)

  // iPhone / iPad / iPod Safari -> false by default unless adaptive flag explicitly enabled
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5
  }), false)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true
  }), true)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    platform: 'iPod',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true
  }), true)
  // iPadOS desktop-class Safari (MacIntel + maxTouchPoints > 1) -> true with adaptive opt-in or 'on'
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true
  }), true)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.2 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    setting: 'on'
  }), true)

  // Query overrides
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0',
    platform: 'Linux x86_64',
    maxTouchPoints: 0,
    search: '?ios120=1'
  }), true)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    search: '?ios120=0'
  }), false)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0',
    platform: 'Linux x86_64',
    maxTouchPoints: 0,
    search: '?ios120=1',
    setting: 'off'
  }), false)
  assert.equal(detectIosProMotionSupport({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    setting: 'off'
  }), false)
})

test('non-iOS controller mounts zero DOM elements and stays inactive', t => {
  const { body, head } = installMockDom(t)
  const ctrl = createIosProMotionController({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 5
  })
  ctrl.setActive({ combat: true, paused: false, hidden: false })
  assert.deepEqual(ctrl.getState(), {
    supported: false,
    active: false,
    wakeActive: false,
    lookActive: false,
    thermalBackoff: false,
    lookDeltasSent: 0
  })
  assert.equal(body.children.length, 0)
  assert.equal(head.children.length, 0)
  ctrl.dispose()
})

test('wake element and look surface auto-pause in Hangar, menus, and hidden tab', t => {
  const { body } = installMockDom(t)
  const raf = createFakeRaf()
  let clock = 1000
  const ctrl = createIosProMotionController({
    container: body,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true,
    now: () => clock,
    scheduleFrame: raf.schedule,
    cancelFrame: raf.cancel
  })

  // Starts paused in Hangar (combat === false)
  assert.deepEqual(ctrl.getState(), {
    supported: true,
    active: false,
    wakeActive: false,
    lookActive: false,
    thermalBackoff: false,
    lookDeltasSent: 0
  })
  const wakeEl = body.children.find(el => el.dataset.iosPromotionWake === '1')
  const lookEl = body.children.find(el => el.dataset.iosPromotionLook === '1')
  assert.ok(wakeEl, 'wake element should be mounted on iOS')
  assert.ok(lookEl, 'look surface should be mounted on iOS')
  assert.equal(wakeEl.style.width, '2px')
  assert.equal(wakeEl.style.height, '2px')
  assert.equal(wakeEl.style.opacity, '0.001')
  assert.equal(wakeEl.style.pointerEvents, 'none')
  assert.equal(wakeEl.getAttribute('aria-hidden'), 'true')
  assert.equal(lookEl.style.left, '42%')
  assert.equal(lookEl.style.right, '0px')
  assert.equal(lookEl.style.zIndex, '7')
  assert.equal(lookEl.style.overflow, 'scroll')
  assert.equal(lookEl.style.webkitOverflowScrolling, 'touch')
  assert.equal(lookEl.style.overscrollBehavior, 'contain')
  assert.equal(lookEl.style.touchAction, 'pan-x pan-y')
  assert.equal(lookEl.hidden, true)
  assert.equal(raf.pendingCount(), 0)

  // Activate combat -> both wake and look run
  ctrl.setActive({ combat: true, paused: false, hidden: false })
  let s = ctrl.getState()
  assert.equal(s.active, true)
  assert.equal(s.wakeActive, true)
  assert.equal(s.lookActive, true)
  assert.equal(lookEl.hidden, false)
  assert.equal(lookEl.style.pointerEvents, 'auto')
  assert.equal(raf.pendingCount(), 1)
  raf.flush()
  assert.ok(wakeEl.scrollCalls.length >= 1)
  assert.equal(wakeEl.scrollCalls[0].behavior, 'smooth')

  // Pause (menu/chat/overlay) -> auto-pause
  ctrl.setActive({ paused: true })
  s = ctrl.getState()
  assert.equal(s.wakeActive, false)
  assert.equal(s.lookActive, false)
  assert.equal(s.active, false)
  assert.equal(lookEl.hidden, true)
  assert.equal(lookEl.style.pointerEvents, 'none')
  assert.equal(raf.pendingCount(), 0)

  // Resume then hide tab -> auto-pause
  ctrl.setActive({ paused: false, hidden: true })
  s = ctrl.getState()
  assert.equal(s.wakeActive, false)
  assert.equal(s.lookActive, false)
  assert.equal(raf.pendingCount(), 0)

  // Return to Hangar -> auto-pause
  ctrl.setActive({ combat: false, hidden: false })
  s = ctrl.getState()
  assert.equal(s.wakeActive, false)
  assert.equal(s.lookActive, false)

  // Dispose removes DOM nodes cleanly
  ctrl.dispose()
  assert.equal(body.children.length, 0)
})

test('thermal / Low Power Mode backoff tolerates 60Hz (16.67ms), trips after >= 24ms sustained for >= 3000ms, and auto-recovers', t => {
  const { body } = installMockDom(t)
  const raf = createFakeRaf()
  const ctrl = createIosProMotionController({
    container: body,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    allowAdaptiveIos120: true,
    scheduleFrame: raf.schedule,
    cancelFrame: raf.cancel
  })
  ctrl.setActive({ combat: true, paused: false, hidden: false })

  // Fast 120Hz frames (8.33ms) stay active indefinitely
  for (let i = 0; i < 500; i++) {
    assert.equal(ctrl.recordFrameInterval(8.33), false)
  }
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)

  // Normal 60Hz Worker/Safari frames (16.67ms) for 5 seconds NEVER falsely trip thermalBackoff
  for (let i = 0; i < 300; i++) {
    assert.equal(ctrl.recordFrameInterval(16.67), false)
  }
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)

  // Single GC spike never trips thermal backoff
  assert.equal(ctrl.recordFrameInterval(45), false)
  assert.equal(ctrl.recordFrameInterval(8.33), false)
  assert.equal(ctrl.getState().thermalBackoff, false)

  // Sustained thermal throttling (26ms >= 24ms) for < 3000ms does not trip yet
  const slowMs = THERMAL_INTERVAL_MS + 2.0
  const beforeTrip = Math.floor((THERMAL_DURATION_MS - 150) / slowMs)
  for (let i = 0; i < beforeTrip; i++) {
    assert.equal(ctrl.recordFrameInterval(slowMs), false)
  }
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)

  // Continuing past 3000ms trips thermalBackoff and halts wake loop while keeping lookActive true
  let tripped = false
  for (let i = 0; i < 40; i++) {
    if (ctrl.recordFrameInterval(slowMs)) {
      tripped = true
      break
    }
  }
  assert.equal(tripped, true)
  const state = ctrl.getState()
  assert.equal(state.thermalBackoff, true)
  assert.equal(state.wakeActive, false)
  assert.equal(state.lookActive, true)
  assert.equal(raf.pendingCount(), 0)

  // Sustained smooth recovery (16.6ms <= 18.5ms for >= 4000ms) automatically clears thermalBackoff
  for (let i = 0; i < 260; i++) ctrl.recordFrameInterval(16.6)
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)
  assert.equal(raf.pendingCount(), 1)

  // Explicit resetThermalBackoff restores wake after tripping again
  for (let i = 0; i < 160; i++) ctrl.recordFrameInterval(28)
  assert.equal(ctrl.getState().thermalBackoff, true)
  ctrl.resetThermalBackoff()
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)
  assert.equal(raf.pendingCount(), 1)

  // Changing setting also resets thermal backoff cleanly
  for (let i = 0; i < 160; i++) ctrl.recordFrameInterval(28)
  assert.equal(ctrl.getState().thermalBackoff, true)
  ctrl.setActive({ setting: 'on' })
  assert.equal(ctrl.getState().thermalBackoff, false)
  assert.equal(ctrl.getState().wakeActive, true)
  ctrl.dispose()
})

test('scroll delta math, sensitivity scaling, recenter invariance, excluded rects, and MessagePort delivery', t => {
  const { body } = installMockDom(t)
  const received = []
  const portMessages = []
  let clock = 500

  const excluded = [{ left: 700, top: 200, right: 840, bottom: 380 }]
  const ctrl = createIosProMotionController({
    container: body,
    search: '?ios120=1',
    getExcludedRects: () => excluded,
    now: () => clock,
    onLookDelta: (dx, dy, dt) => received.push({ dx, dy, dt })
  })
  ctrl.attachLookPort({ postMessage: msg => portMessages.push(msg) })
  ctrl.setActive({ combat: true, paused: false, hidden: false })

  // Pure delta helper: finger right => scrollLeft decreases => +dx; finger up => scrollTop increases => +dy
  assert.deepEqual(computeLookDelta(VIRTUAL_CENTER - 20, VIRTUAL_CENTER + 10, VIRTUAL_CENTER, VIRTUAL_CENTER, 1), { dx: 20, dy: 10 })
  assert.deepEqual(computeLookDelta(VIRTUAL_CENTER + 12, VIRTUAL_CENTER - 8, VIRTUAL_CENTER, VIRTUAL_CENTER, 2), { dx: -24, dy: -16 })

  const lookEl = body.children.find(el => el.dataset.iosPromotionLook === '1')
  assert.equal(lookEl.scrollLeft, VIRTUAL_CENTER)
  assert.equal(lookEl.scrollTop, VIRTUAL_CENTER)

  // Sensitivity scaling and dual delivery (callback + MessagePort)
  ctrl.setSensitivity(1.5)
  clock = 508
  ctrl.processScroll(VIRTUAL_CENTER - 10, VIRTUAL_CENTER + 6, clock)
  assert.equal(received.length, 1)
  assert.deepEqual(received[0], { dx: 15, dy: 9, dt: 8 })
  assert.equal(portMessages.length, 1)
  assert.deepEqual(portMessages[0], { type: 'look', dx: 15, dy: 9, t: 508 })
  assert.equal(ctrl.getState().lookDeltasSent, 1)

  // Recenter invariance: synthetic scroll event at center emits ZERO delta
  lookEl.scrollLeft = VIRTUAL_CENTER - 40
  lookEl.scrollTop = VIRTUAL_CENTER + 30
  ctrl.recenter()
  assert.equal(lookEl.scrollLeft, VIRTUAL_CENTER)
  assert.equal(lookEl.scrollTop, VIRTUAL_CENTER)
  clock = 520
  lookEl.emit('scroll')
  assert.equal(received.length, 1, 'recenter must not emit a phantom snap delta')
  assert.equal(portMessages.length, 1)

  // Excluded touch rects block look deltas during button contact
  assert.equal(ctrl.isPointExcluded(750, 250), true)
  assert.equal(ctrl.isPointExcluded(500, 150), false)
  lookEl.emit('touchstart', { touches: [{ clientX: 750, clientY: 250 }] })
  ctrl.processScroll(VIRTUAL_CENTER - 30, VIRTUAL_CENTER + 20, 530)
  assert.equal(received.length, 1, 'touch starting on excluded button rect must not emit look delta')
  lookEl.emit('touchend')

  // Edge hit triggers recenter automatically
  clock = 540
  lookEl.scrollLeft = 20
  lookEl.scrollTop = VIRTUAL_SPAN - 20
  ctrl.processScroll(20, VIRTUAL_SPAN - 20, clock)
  assert.equal(lookEl.scrollLeft, VIRTUAL_CENTER)
  assert.equal(lookEl.scrollTop, VIRTUAL_CENTER)

  // getLookPort lazily creates a MessageChannel when none attached
  ctrl.attachLookPort(null)
  const port2 = ctrl.getLookPort()
  if (typeof MessageChannel === 'function') {
    assert.ok(port2 && typeof port2.close === 'function')
    const msgs = []
    port2.onmessage = e => msgs.push(e.data)
    port2.start?.()
    clock = 550
    ctrl.processScroll(VIRTUAL_CENTER - 4, VIRTUAL_CENTER, clock)
    assert.equal(ctrl.getState().lookDeltasSent, 3)
  }

  ctrl.dispose()
})

test('EXCLUDED_TOUCH_SELECTORS covers every touch UI cluster and options.mjs persists ios120', () => {
  for (const sel of ['.pilot-stick', '.pilot-actions', '.pilot-weapons', '.pilot-defense', '.pilot-tools', '.pilot-scope-zoom']) {
    assert.ok(EXCLUDED_TOUCH_SELECTORS.includes(sel), `missing excluded selector ${sel}`)
  }

  assert.equal(readOptions(undefined, 'P1').ios120, 'auto')
  assert.equal(readOptions({ ios120: 'on' }, 'P1').ios120, 'on')
  assert.equal(readOptions({ ios120: 'off' }, 'P1').ios120, 'off')
  assert.equal(readOptions({ ios120: 'auto' }, 'P1').ios120, 'auto')
  assert.equal(readOptions({ ios120: 'bogus' }, 'P1').ios120, 'auto')
})

test('input() exposes getIos120State, attachIosLookPort, and routes look deltas safely without pointer lock', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return { format: 'module', source: "export default ''", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())

  const body = createMockElement('body')
  const head = createMockElement('head')
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    matchMedia: globalThis.matchMedia,
    location: globalThis.location,
    innerWidth: globalThis.innerWidth
  }
  const listeners = { window: new Map(), document: new Map(), canvas: new Map() }
  const add = (bucket, type, fn) => {
    if (!listeners[bucket].has(type)) listeners[bucket].set(type, new Set())
    listeners[bucket].get(type).add(fn)
  }
  const emit = (bucket, type, event) => {
    for (const fn of [...(listeners[bucket].get(type) ?? [])]) fn(event)
  }
  const canvas = {
    style: {},
    parentElement: { appendChild() {} },
    addEventListener(type, fn, opts) { add('canvas', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.canvas.get(type)?.delete(fn)) },
    requestPointerLock() { return Promise.resolve() }
  }
  const mkBtn = action => ({
    ...createMockElement('button'),
    querySelector: () => ({ textContent: '', setAttribute() {} }),
    dataset: { action }
  })
  const mkEl = tag => {
    const el = createMockElement(tag)
    el.firstElementChild = createMockElement('i')
    el.querySelectorAll = sel => sel.startsWith('.') ? [] : ['menu','score','cycle','lens','ping','bank','1','2','3','guard','shield','cover','stow','ult','skill','lock','boost','jump','dive','fire'].map(mkBtn)
    el.querySelector = () => el
    return el
  }
  globalThis.innerWidth = 844
  globalThis.location = { search: '?ios120=1' }
  globalThis.matchMedia = q => ({ matches: q.includes('coarse') })
  globalThis.window = {
    addEventListener(type, fn, opts) { add('window', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.window.get(type)?.delete(fn)) },
    getSelection: () => ({ removeAllRanges() {} })
  }
  globalThis.document = {
    activeElement: null,
    pointerLockElement: null,
    hidden: false,
    body,
    head,
    documentElement: { lang: 'en', classList: { toggle() {}, add() {}, remove() {} } },
    createElement: mkEl,
    hasFocus: () => true,
    addEventListener(type, fn, opts) { add('document', type, fn); opts?.signal?.addEventListener?.('abort', () => listeners.document.get(type)?.delete(fn)) },
    exitPointerLock() {}
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  })

  const { input } = await import('./input.mjs')
  const ctrl = input(canvas, { ios120: 'auto' })
  assert.equal(ctrl.getIos120State().supported, true)
  assert.equal(ctrl.getIos120State().wakeActive, false)

  const portMsgs = []
  ctrl.attachIosLookPort({ postMessage: m => portMsgs.push(m) })
  ctrl.activate(0, 0, 5, false, false, true, false)
  assert.equal(ctrl.getIos120State().wakeActive, true)
  assert.equal(ctrl.getIos120State().lookActive, true)

  // Scroll look rotates yaw/pitch and forwards to attached MessagePort
  ctrl.iosPromotion.processScroll(VIRTUAL_CENTER - 20, VIRTUAL_CENTER + 10, 100)
  const snap = ctrl.sample(1 / 60)
  assert.ok(snap.yaw > 0, `expected positive yaw, got ${snap.yaw}`)
  assert.ok(snap.pitch > 0, `expected positive pitch, got ${snap.pitch}`)
  assert.equal(portMsgs.length, 1)
  assert.equal(portMsgs[0].type, 'look')

  // Hidden tab pauses ProMotion wake + look immediately
  globalThis.document.hidden = true
  emit('document', 'visibilitychange', {})
  assert.equal(ctrl.getIos120State().wakeActive, false)
  assert.equal(ctrl.getIos120State().lookActive, false)

  ctrl.dispose()
})

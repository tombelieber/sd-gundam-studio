import assert from 'node:assert/strict'
import test from 'node:test'

function makeEl(id) {
  const attrs = new Map()
  return {
    id,
    open: false,
    className: '',
    textContent: '',
    innerHTML: '',
    ariaLabel: '',
    scrollTop: 0,
    disabled: false,
    onclick: null,
    style: {},
    dataset: {},
    children: [],
    append() {},
    prepend() {},
    focus() {},
    showModal() { this.open = true },
    close() { this.open = false },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) { attrs.set(k, String(v)) },
    getAttribute(k) { return attrs.get(k) ?? null },
    removeAttribute(k) { attrs.delete(k) },
    querySelector() { return null },
    querySelectorAll() { return [] },
    getBoundingClientRect() { return { top: 0, left: 0, right: 400, bottom: 300 } }
  }
}

function setupDom(lang = 'en') {
  const els = new Map()
  const get = id => {
    if (!els.has(id)) els.set(id, makeEl(id))
    return els.get(id)
  }
  const origDoc = globalThis.document
  const origWin = globalThis.window
  const origNav = globalThis.navigator
  const origLoc = globalThis.location
  const origMM = globalThis.matchMedia
  const origAdd = globalThis.addEventListener
  const origRemove = globalThis.removeEventListener
  const listeners = new Map()

  const body = get('body')
  const matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  globalThis.matchMedia = matchMedia
  globalThis.addEventListener = () => {}
  globalThis.removeEventListener = () => {}
  globalThis.document = {
    documentElement: { lang, dataset: {} },
    body,
    activeElement: null,
    getElementById: get,
    createElement: tag => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  }
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    history: { state: null, pushState() {}, back() {}, replaceState() {} },
    matchMedia
  }
  const swEvents = []
  let reloads = 0
  let updated = 0
  let activated = 0
  const sw = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    async getRegistration() {
      return {
        async update() { updated++ },
        waiting: {
          postMessage(msg) {
            activated++
            swEvents.push(msg)
            for (const fn of [...(listeners.get('controllerchange') || [])]) fn()
          }
        }
      }
    }
  }
  Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker: sw }, configurable: true })
  Object.defineProperty(globalThis, 'location', {
    value: { origin: 'https://sd-gundam-studio.tomtang3.ai', reload() { reloads++ } },
    configurable: true
  })

  return {
    get,
    stats: () => ({ reloads, updated, activated, swEvents }),
    restore() {
      globalThis.document = origDoc
      globalThis.window = origWin
      globalThis.matchMedia = origMM
      globalThis.addEventListener = origAdd
      globalThis.removeEventListener = origRemove
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true })
      Object.defineProperty(globalThis, 'location', { value: origLoc, configurable: true })
    }
  }
}

test('outdated client disconnects show Reload latest version and activate waiting SW instead of relaunching', async () => {
  const dom = setupDom('zh-HK')
  try {
    const { panel } = await import('./panel.mjs')
    const launches = []
    const ui = panel({}, {
      launch: (...args) => launches.push(args),
      leave() {},
      open() {},
      dismiss() {}
    })
    ui.disconnected('Incompatible arena version', 'pvp')
    assert.match(dom.get('body').innerHTML, /重新載入最新版本/)

    const btn = dom.get('rejoin')
    await btn.onclick()
    assert.equal(btn.disabled, true)
    assert.equal(btn.getAttribute('aria-busy'), 'true')
    assert.equal(launches.length, 0)
    assert.equal(dom.stats().updated, 1)
    assert.equal(dom.stats().activated, 1)
    assert.deepEqual(dom.stats().swEvents, ['activate'])
    assert.equal(dom.stats().reloads, 1)
  } finally {
    dom.restore()
  }
})

test('Connection timed out still offers Try again and relaunches online room', async () => {
  const dom = setupDom('en')
  try {
    const { panel } = await import('./panel.mjs')
    const launches = []
    const ui = panel({}, {
      launch: (...args) => launches.push(args),
      leave() {},
      open() {},
      dismiss() {}
    })
    ui.disconnected('Connection timed out', 'pvp')
    assert.match(dom.get('body').innerHTML, /Try again/)
    dom.get('rejoin').onclick()
    assert.deepEqual(launches, [['online', 'pvp']])
    assert.equal(dom.stats().reloads, 0)
  } finally {
    dom.restore()
  }
})

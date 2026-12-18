import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { installGameModeGuards, setGameModeActive } from './game-mode-guards.mjs'

function prevented(target, type, fields = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), fields)
  target.dispatchEvent(event)
  return event.defaultPrevented
}

test('game mode toggles root styles and clears selection only on entry', () => {
  const calls = []
  const doc = { documentElement: { classList: { toggle: (...args) => calls.push(args) } } }
  const win = { getSelection: () => ({ removeAllRanges: () => calls.push('clear') }) }
  setGameModeActive(true, doc, win)
  setGameModeActive(false, doc, win)
  assert.deepEqual(calls, [['in-game', true], 'clear', ['in-game', false]])
})

test('guards distinguish gameplay, paused dialog, text dragging and pinch gestures', () => {
  const doc = new EventTarget(), win = new EventTarget(), canvas = new EventTarget()
  const controller = new AbortController()
  let active = false, dialog = true
  doc.querySelector = selector => selector === 'dialog[open]' && dialog
  doc.matches = selector => selector === 'input, textarea'
  installGameModeGuards({ canvas, doc, win, isActive: () => active, signal: controller.signal })
  for (active of [false, true]) {
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) assert.ok(prevented(doc, type))
    assert.ok(prevented(doc, 'touchmove', { touches: [{}, {}] }))
    assert.equal(prevented(doc, 'touchmove', { touches: [{}] }), active)
    assert.equal(prevented(canvas, 'touchstart'), active)
    for (const type of ['selectstart', 'contextmenu', 'dblclick', 'dragstart']) {
      assert.equal(prevented(doc, type), active, type)
    }
    assert.equal(prevented(win, 'wheel', { ctrlKey: true }), active)
    assert.equal(prevented(win, 'wheel'), false)
  }
  active = dialog = false
  delete doc.matches
  assert.ok(prevented(doc, 'dragstart'))
  assert.ok(prevented(win, 'wheel', { ctrlKey: true }))
  controller.abort()
  assert.equal(prevented(doc, 'gesturestart'), false)
  assert.equal(prevented(win, 'wheel', { ctrlKey: true }), false)
})

test('canvas pinch cancels page zoom without consuming a weapon wheel step', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('/input-touch.css')) return next(url, context)
      return { format: 'module', source: "export default ''", shortCircuit: true }
    }
  })
  t.after(() => hooks.deregister())
  const { input } = await import('./input.mjs')
  const classList = { toggle() {}, remove() {} }
  const hud = Object.assign(new EventTarget(), {
    classList, remove() {},
    querySelector: () => ({ setAttribute() {} }),
    querySelectorAll: () => ['lock', 'guard', 'score'].map(action => ({
      dataset: { action }, setAttribute() {}
    }))
  })
  const doc = Object.assign(new EventTarget(), {
    documentElement: { lang: 'en', classList }, body: { append() {} }, createElement: () => hud
  })
  const globals = { document: doc, window: new EventTarget(), innerWidth: 1440, matchMedia: () => ({ matches: false }) }
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => { if (old) Object.defineProperty(globalThis, key, old); else delete globalThis[key] })
    globalThis[key] = value
  }
  const canvas = Object.assign(new EventTarget(), { style: {} })
  const controls = input(canvas)
  try {
    controls.activate(0, 0, 2)
    assert.ok(prevented(canvas, 'wheel', { ctrlKey: true, deltaY: 1 }))
    assert.equal(controls.weapon, 2)
    assert.ok(prevented(canvas, 'wheel', { deltaY: 1 }))
    assert.notEqual(controls.weapon, 2)
    assert.equal(prevented(hud, 'touchstart'), false)
    hud.hidden = false
    for (const type of ['touchstart', 'selectstart', 'dragstart']) assert.ok(prevented(hud, type))
    controls.deactivate()
    assert.equal(prevented(canvas, 'wheel', { ctrlKey: true, deltaY: 1 }), false)
  } finally {
    controls.dispose()
  }
})

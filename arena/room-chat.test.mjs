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
      this.value = ''
      this.focused = false
      this.scrollTop = 0
      this.scrollHeight = 120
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
    get firstElementChild() { return this.children[0] || null }
    setAttribute(k, v) { this.attributes.set(k, String(v)) }
    getAttribute(k) { return this.attributes.get(k) ?? null }
    removeAttribute(k) { this.attributes.delete(k) }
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
    focus() { this.focused = true }
    blur() { this.focused = false }
  }

  const head = new FakeElement('head')
  const body = new FakeElement('body')
  const doc = {
    head,
    body,
    createElement: tag => new FakeElement(tag)
  }
  return {doc, FakeElement}
}

test('room-chat sanitizes text, prevents XSS via textContent, handles Enter/Escape/fade/history bounds', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.rchat-root{}'", shortCircuit: true}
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

  const {createRoomChat, sanitizeChatText, formatChatEntry} = await import('./room-chat.mjs')

  // Pure sanitization
  assert.equal(sanitizeChatText('  hello\n\tworld\x00!  '), 'hello world !')
  assert.equal(sanitizeChatText('   '), '')
  assert.equal(sanitizeChatText('a'.repeat(200), 160).length, 160)

  const entry = formatChatEntry({
    id: 'm1',
    pilotId: 2,
    name: 'Tom',
    country: 'HK',
    text: '<img src=x onerror=alert(1)>'
  })
  assert.equal(entry.flag, '🇭🇰')
  assert.equal(entry.text, '<img src=x onerror=alert(1)>')

  // Full DOM mount + OW workflow
  const sent = []
  const openEvents = []
  const mount = doc.createElement('div')
  doc.body.append(mount)

  const chat = createRoomChat(mount, {
    lang: 'en',
    maxMessages: 3,
    fadeAfterMs: 30,
    onSend: text => sent.push(text),
    onOpenChange: open => openEvents.push(open)
  })
  t.after(() => chat.dispose())

  const {log, form, input} = chat.getElements()
  assert.equal(chat.isOpen(), false)
  assert.equal(form.hidden, true)

  // Push normal chat with XSS payload -> strictly safe textContent, never parsed as HTML
  const xss = '<script>alert("xss")</script>'
  chat.pushMessage({id: '1', pilotId: 0, name: 'Kira', country: 'JP', text: xss, teamTone: 'self'})
  assert.equal(chat.getMessages().length, 1)
  assert.equal(log.children.length, 1)
  assert.ok(log.children[0].textContent.includes('🇯🇵'))
  assert.ok(log.children[0].textContent.includes(xss))
  // Duplicate id is ignored cleanly
  assert.equal(chat.pushMessage({id: '1', pilotId: 0, name: 'Kira', country: 'JP', text: xss}), null)

  // Push comm-wheel emote line
  chat.pushEmote({pilotId: 1, name: 'Athrun', country: 'HK', emoteId: 'ult', extra: {ultPct: 100}})
  assert.equal(log.children.length, 2)
  assert.ok(log.children[1].classList.contains('is-emote'))
  assert.ok(log.children[1].textContent.includes('🇭🇰'))
  assert.ok(log.children[1].textContent.includes('100%'))

  // History stays bounded to maxMessages (3)
  chat.pushMessage({id: '3', pilotId: 2, name: 'Shinn', country: 'US', text: 'msg 3'})
  chat.pushMessage({id: '4', pilotId: 3, name: 'Mu', country: 'SG', text: 'msg 4'})
  assert.equal(chat.getMessages().length, 3)
  assert.equal(log.children.length, 3)

  // Idle fade kicks in when closed
  await new Promise(r => setTimeout(r, 55))
  assert.equal(mount.classList.contains('is-faded'), true)

  // Opening chat wakes feed, focuses input, and fires onOpenChange(true)
  chat.open()
  assert.equal(chat.isOpen(), true)
  assert.equal(mount.classList.contains('is-faded'), false)
  assert.equal(form.hidden, false)
  assert.equal(input.focused, true)
  assert.deepEqual(openEvents, [true])

  // Typing + Enter sends sanitized message, stops propagation, closes & returns control
  input.value = '  GG everyone!  '
  let stopped = false
  let prevented = false
  const enterEvt = new Event('keydown')
  enterEvt.key = 'Enter'
  enterEvt.code = 'Enter'
  enterEvt.stopPropagation = () => { stopped = true }
  enterEvt.preventDefault = () => { prevented = true }
  input.dispatchEvent(enterEvt)

  assert.equal(stopped, true)
  assert.equal(prevented, true)
  assert.deepEqual(sent, ['GG everyone!'])
  assert.equal(chat.isOpen(), false)
  assert.equal(form.hidden, true)
  assert.deepEqual(openEvents, [true, false])

  // Escape cancels cleanly without sending or propagating
  chat.open()
  input.value = 'draft that should be cancelled'
  let escStopped = false
  const escEvt = new Event('keydown')
  escEvt.key = 'Escape'
  escEvt.code = 'Escape'
  escEvt.stopPropagation = () => { escStopped = true }
  escEvt.preventDefault = () => {}
  input.dispatchEvent(escEvt)

  assert.equal(escStopped, true)
  assert.equal(sent.length, 1)
  assert.equal(chat.isOpen(), false)
  assert.equal(input.value, '')

  // Bilingual switch
  chat.setLang('zh-HK')
  assert.equal(mount.lang, 'zh-HK')
})

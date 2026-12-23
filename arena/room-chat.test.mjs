import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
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

  // open(prefillText) prefills @Mention cleanly (preserving trailing space & sanitizing control chars)
  chat.open('@Kira\x00 ')
  assert.equal(chat.isOpen(), true)
  assert.equal(input.value, '@Kira  ')
  chat.open('@Athrun ')
  assert.equal(input.value, '@Athrun ')
  chat.close({clearInput: true})
  assert.equal(input.value, '')
})

test('room-chat renders structured room-state events, XSS safety, 7 locales, dedup, and statusBar memoization', async t => {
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

  const {createRoomChat, formatChatEntry} = await import('./room-chat.mjs')

  // Multi-locale formatting across all 7 supported locales
  const cases = [
    ['en', 'joined the room', 'left the room', 'disconnected', 'was removed from the room'],
    ['zh-HK', '已加入房間', '已離開房間', '已斷線', '已被移出房間'],
    ['zh-TW', '已加入房間', '已離開房間', '已斷線', '已被移出房間'],
    ['zh-CN', '已加入房间', '已离开房间', '已断线', '已被移出房间'],
    ['ja', 'がルームに参加しました', 'がルームを退出しました', 'の接続が切れました', 'がルームから退出させられました'],
    ['ko', '님이 방에 입장했습니다', '님이 방을 나갔습니다', '님의 연결이 끊어졌습니다', '님이 방에서 퇴장되었습니다'],
    ['th', 'เข้าร่วมห้องแล้ว', 'ออกจากห้องแล้ว', 'หลุดการเชื่อมต่อ', 'ถูกนำออกจากห้อง']
  ]
  for (const [locale, joined, left, disc, kicked] of cases) {
    assert.equal(formatChatEntry({event: 'join', name: 'Amuro'}, {lang: locale}).text, joined)
    assert.equal(formatChatEntry({event: 'leave', name: 'Amuro'}, {lang: locale}).text, left)
    assert.equal(formatChatEntry({event: 'disconnect', name: 'Amuro'}, {lang: locale}).text, disc)
    assert.equal(formatChatEntry({event: 'kick', name: 'Amuro'}, {lang: locale}).text, kicked)
  }

  // Fallback notice without text is dropped safely
  assert.equal(formatChatEntry({event: 'notice', text: '   '}), null)

  const mount = doc.createElement('div')
  doc.body.append(mount)
  const chat = createRoomChat(mount, {lang: 'en', maxMessages: 20, fadeAfterMs: 0})
  t.after(() => chat.dispose())

  const {statusBar, log} = chat.getElements()
  assert.equal(statusBar.hidden, true)

  // setRoomStatus renders label + occupancy and clears on chat.clear()
  chat.setRoomStatus({online: true, label: 'Free Flight · PvP · Public world #1', occupied: 4, hardCap: 100})
  assert.equal(statusBar.hidden, false)
  assert.equal(statusBar.dataset.mode, 'online')
  assert.ok(statusBar.textContent.includes('Free Flight · PvP · Public world #1'))
  assert.ok(statusBar.textContent.includes('4/100'))
  // Identical memoized call keeps text unchanged
  chat.setRoomStatus({online: true, label: 'Free Flight · PvP · Public world #1', occupied: 4, hardCap: 100})
  assert.ok(statusBar.textContent.includes('4/100'))

  // Local mode status updates dynamically with setLang
  chat.setRoomStatus({online: false, label: 'AI practice'})
  assert.equal(statusBar.dataset.mode, 'local')
  assert.ok(statusBar.textContent.includes('Local'))
  chat.setLang('zh-HK')
  assert.ok(statusBar.textContent.includes('本機'))
  chat.setLang('en')

  // Structured events: welcome, join (with XSS name), leave, disconnect, kick, notice, world_reset, overtime
  const xssName = '<img src=x onerror=alert(1)>'
  chat.pushRoomEvent({event: 'welcome', roomLabel: 'Free Flight · PvP', occupied: 1, hardCap: 100})
  const j1 = chat.pushRoomEvent({id: 'e-1', event: 'join', pilotId: 1, name: xssName, country: 'JP', teamTone: 'rival', occupied: 2, hardCap: 100})
  assert.ok(j1)
  // Dedup by event id
  assert.equal(chat.pushRoomEvent({id: 'e-1', event: 'join', pilotId: 1, name: xssName, occupied: 2, hardCap: 100}), null)
  chat.pushRoomEvent({id: 'e-2', event: 'leave', pilotId: 1, name: 'Kira', country: 'HK', teamTone: 'ally', occupied: 1, hardCap: 100})
  chat.pushRoomEvent({id: 'e-3', event: 'disconnect', pilotId: 2, name: 'Athrun', country: 'TW', teamTone: 'ally', occupied: 1, hardCap: 100})
  chat.pushRoomEvent({id: 'e-4', event: 'kick', pilotId: 3, name: 'Shinn', occupied: 1, hardCap: 100})
  chat.pushRoomEvent({id: 'e-5', event: 'notice', text: '<script>bad()</script> Maintenance in 5m'})
  chat.pushRoomEvent({id: 'e-6', event: 'world_reset'})
  chat.pushRoomEvent({id: 'e-7', event: 'overtime'})

  assert.equal(log.children.length, 8)
  const [welcomeEl, joinEl, leaveEl, discEl, kickEl, noticeEl, resetEl, otEl] = log.children

  assert.ok(welcomeEl.classList.contains('is-event'))
  assert.equal(welcomeEl.dataset.event, 'welcome')
  assert.ok(welcomeEl.textContent.includes('Joined Free Flight · PvP'))
  assert.ok(welcomeEl.textContent.includes('1/100'))

  assert.equal(joinEl.dataset.event, 'join')
  assert.ok(joinEl.textContent.includes('→'))
  assert.ok(joinEl.textContent.includes('🇯🇵'))
  assert.ok(joinEl.textContent.includes(xssName))
  assert.ok(joinEl.textContent.includes('joined the room'))
  assert.ok(joinEl.textContent.includes('2/100'))

  assert.equal(leaveEl.dataset.event, 'leave')
  assert.ok(leaveEl.textContent.includes('←'))
  assert.ok(leaveEl.textContent.includes('🇭🇰'))
  assert.ok(leaveEl.textContent.includes('left the room'))

  assert.equal(discEl.dataset.event, 'disconnect')
  assert.ok(discEl.textContent.includes('disconnected'))

  assert.equal(kickEl.dataset.event, 'kick')
  assert.ok(kickEl.textContent.includes('was removed from the room'))

  assert.equal(noticeEl.dataset.event, 'notice')
  assert.ok(noticeEl.textContent.includes('[Notice]'))
  assert.ok(noticeEl.textContent.includes('<script>bad()</script> Maintenance in 5m'))

  assert.equal(resetEl.dataset.event, 'world_reset')
  assert.ok(resetEl.textContent.includes('Victoria Harbour landmarks restored'))

  assert.equal(otEl.dataset.event, 'overtime')
  assert.ok(otEl.textContent.includes('Overtime!'))

  // clear() also resets status bar
  chat.clear()
  assert.equal(log.children.length, 0)
  assert.equal(statusBar.hidden, true)
})

test('room-chat skips auto-focus on coarse touch pointers', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.rchat-root{}'", shortCircuit: true}
    }
  })
  t.after(() => hooks.deregister())

  const {doc} = createFakeDom()
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window')
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc)
    else delete globalThis.document
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin)
    else delete globalThis.window
  })
  globalThis.document = doc
  globalThis.window = {matchMedia: q => ({matches: false, media: q})}

  const {createRoomChat} = await import('./room-chat.mjs')
  const mount = doc.createElement('div')
  const chat = createRoomChat(mount, {lang: 'en', onSend() {}})
  t.after(() => chat.dispose())
  const {input} = chat.getElements()
  let focused = 0
  input.focus = () => { focused++ }
  chat.open()
  assert.equal(chat.isOpen(), true)
  assert.equal(focused, 0, 'coarse touch devices must not auto-focus chat input on open')
  chat.close()
})

test('room-chat.css keeps closed Desktop, Portrait & Landscape .rchat-log free of clipped top lines', () => {
  const css = fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8')
  const desktopBlock = css.slice(0, css.indexOf('@media (max-width: 640px)'))
  assert.match(desktopBlock, /\.rchat-root:not\(\.is-open\) \.rchat-log\s*\{\s*max-height:\s*none;\s*overflow:\s*hidden;\s*\}/,
    'Closed desktop .rchat-log must not clip top line via fixed max-height scrolling')
  assert.match(desktopBlock, /\.rchat-root:not\(\.is-open\) \.rchat-log > \.rchat-line:nth-last-child\(n \+ 5\)\s*\{\s*display:\s*none;\s*\}/,
    'Closed desktop .rchat-log must cap to latest 4 whole messages while .is-open stays scrollable')
  const portraitBlock = css.slice(
    css.indexOf('@media (max-width: 640px)'),
    css.indexOf('@media (max-height: 499px) and (orientation: landscape)')
  )
  // Left safe lane clear of center Gundam & ICC bearing (402px: left 18 + width 136 = right 154, 47px clear of x=201)
  assert.match(portraitBlock, /width:\s*min\(136px,\s*calc\(50vw - 54px\)\)/,
    'Portrait closed .rchat-root must stay inside the left safe lane clear of center x=50% and ICC bearing')
  // Exact 3-line container height: 3 * 22px + 2 * 4px = 74px, overflow hidden, older rows hidden
  assert.match(portraitBlock, /\.rchat-root:not\(\.is-open\) \.rchat-log\s*\{[\s\S]*?gap:\s*4px;[\s\S]*?max-height:\s*74px;[\s\S]*?overflow:\s*hidden;/,
    'Portrait closed .rchat-log must lock exact 74px whole-line height with overflow:hidden')
  assert.match(portraitBlock, /\.rchat-root:not\(\.is-open\) \.rchat-log > \.rchat-line:nth-last-child\(n \+ 4\)\s*\{\s*display:\s*none;\s*\}/,
    'Portrait closed .rchat-log must show only latest 3 lines so 3+ messages never slice top line')
  assert.match(portraitBlock, /\.rchat-root:not\(\.is-open\) \.rchat-line\s*\{[\s\S]*?height:\s*22px;[\s\S]*?padding:\s*3px 7px;[\s\S]*?line-height:\s*16px;/,
    'Portrait closed .rchat-line must lock exact 22px integer single-line height (3+16+3)')
  // Landscape 874x402 keeps right <= 280px (left 144.5 + width 130 = 274.5px clear of #notice at 292px)
  const landscape499 = css.slice(
    css.indexOf('@media (max-height: 499px) and (orientation: landscape)'),
    css.indexOf('@media (max-height: 385px) and (orientation: landscape)')
  )
  assert.match(landscape499, /width:\s*min\(130px,\s*16vw\)/)
  // Short Safari landscape (874x348 & 874x292) docks left below Emote/Chat (right <= 265px) with exact 2-line integer height
  const shortLand = css.slice(css.indexOf('@media (max-height: 385px) and (orientation: landscape)'))
  assert.match(shortLand, /width:\s*min\(226px,\s*26vw\)/)
  assert.match(shortLand, /max-height:\s*48px;[\s\S]*?overflow:\s*hidden;/)
  assert.match(shortLand, /\.rchat-line:nth-last-child\(n \+ 3\)\s*\{\s*display:\s*none;\s*\}/)
  assert.match(shortLand, /@media \(max-height: 320px\) and \(orientation: landscape\)[\s\S]*?max-height:\s*36px;[\s\S]*?height:\s*17px;/)
})

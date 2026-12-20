import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {registerHooks} from 'node:module'

function pilot(id, overrides = {}) {
  return {
    id, team: id % 2, role: id % 3, name: 'Pilot ' + id, bot: false,
    x: 0, y: 2, z: 0, hp: 420, maxHp: 420, respawn: 0,
    kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0,
    vacant: false, distant: false, ...overrides
  }
}

function createFakeDom() {
  class FakeClassList {
    constructor() { this.set = new Set() }
    add(...names) { for (const n of names) for (const p of String(n || '').split(/\s+/)) if (p) this.set.add(p) }
    remove(...names) { for (const n of names) this.set.delete(n) }
    toggle(name, force) {
      const on = force === undefined ? !this.set.has(name) : Boolean(force)
      if (on) this.set.add(name); else this.set.delete(name)
      return on
    }
    contains(name) { return this.set.has(name) }
  }

  class FakeEl extends EventTarget {
    constructor(tag) {
      super()
      this.tagName = tag.toUpperCase()
      this.children = []
      this.parentElement = null
      this.classList = new FakeClassList()
      this.dataset = {}
      this.attributes = new Map()
      this.style = {setProperty(k, v) { this[k] = v }}
      this.hidden = false
      this._text = ''
      this.title = ''
      this.tabIndex = -1
      this.colSpan = 1
    }
    get isConnected() { return this.parentElement !== null }
    set className(v) { this.classList.set = new Set(String(v || '').split(/\s+/).filter(Boolean)) }
    get className() { return [...this.classList.set].join(' ') }
    set textContent(v) { this._text = String(v ?? '') }
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text }
    get firstElementChild() { return this.children[0] || null }
    setAttribute(k, v) { this.attributes.set(k, String(v)) }
    getAttribute(k) { return this.attributes.get(k) ?? null }
    removeAttribute(k) { this.attributes.delete(k) }
    append(...nodes) {
      for (const n of nodes) {
        if (n.tagName === '#FRAGMENT') {
          this.append(...n.children)
          n.children = []
        } else {
          if (n.parentElement) n.remove()
          n.parentElement = this
          this.children.push(n)
        }
      }
    }
    insertBefore(node, ref) {
      if (node.parentElement) node.remove()
      node.parentElement = this
      const idx = ref ? this.children.indexOf(ref) : -1
      if (idx >= 0) this.children.splice(idx, 0, node)
      else this.children.push(node)
      return node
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
    findAll(pred, acc = []) {
      if (pred(this)) acc.push(this)
      for (const c of this.children) c.findAll(pred, acc)
      return acc
    }
    findOne(pred) {
      return this.findAll(pred)[0] || null
    }
  }

  const head = new FakeEl('head')
  const body = new FakeEl('body')
  return {
    head,
    body,
    doc: {
      head,
      body,
      createElement: tag => new FakeEl(tag),
      createDocumentFragment: () => new FakeEl('#fragment')
    }
  }
}

test('scoreboard.mjs strictly avoids innerHTML / insertAdjacentHTML for XSS safety', () => {
  const src = fs.readFileSync('arena/scoreboard.mjs', 'utf8')
  assert.equal(/\binnerHTML\b/.test(src), false, 'scoreboard.mjs must never use innerHTML')
  assert.equal(/\bouterHTML\b/.test(src), false, 'scoreboard.mjs must never use outerHTML')
  assert.equal(/\binsertAdjacentHTML\b/.test(src), false, 'scoreboard.mjs must never use insertAdjacentHTML')
})

test('interactive scoreboard supports peek hint, RMB unlock, hover inspection card, inline row actions, backdrop & close button', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.stand-root{}'", shortCircuit: true}
    }
  })
  t.after(() => hooks.deregister())

  const {doc, body} = createFakeDom()
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc)
    else delete globalThis.document
  })
  globalThis.document = doc

  const {scoreboard} = await import('./scoreboard.mjs')
  const root = doc.createElement('div')
  body.append(root)

  const mentions = []
  const locates = []
  const waves = []
  let closes = 0
  let invites = 0

  const board = scoreboard(root, 'en', {
    onInvite: async () => { invites++; return {ok: true} },
    onClose: () => closes++,
    onMention: p => mentions.push(p),
    onLocate: p => locates.push(p),
    onWave: p => waves.push(p)
  })
  t.after(() => board.dispose())

  const me = pilot(0, {name: 'Tom', country: 'HK', ping: 22, role: 0, kills: 4, deaths: 1, damage: 920})
  const kira = pilot(1, {name: 'Kira<script>', country: 'JP', ping: 84, role: 1, x: 40, y: 12, z: -20, kills: 2, deaths: 2, damage: 540, hp: 310, maxHp: 420})
  const koPilot = pilot(2, {name: 'Athrun', country: 'US', ping: 165, role: 2, x: 80, y: 4, z: 30, hp: 0, maxHp: 420, respawn: 2.4, kills: 1, deaths: 3, damage: 300})
  const pvpState = {flight: true, pvp: true, activeCount: 3, rtt: 22, players: [me, kira, koPilot]}
  const room = {online: true, room: 'pvp', edge: 'HKG', region: 'apac', hardCap: 100}

  // 1. Peek mode: shows RMB hint pill, hides close button & inspector, ignores clicks/hovers
  board.show(pvpState, me, false, room)
  assert.equal(root.classList.contains('stand-live'), true)
  assert.equal(root.classList.contains('stand-interactive'), false)
  const hint = root.findOne(el => el.classList.contains('stand-interact-hint'))
  const closeBtn = root.findOne(el => el.classList.contains('stand-close-btn'))
  const inspector = root.findOne(el => el.classList.contains('stand-inspector'))
  assert.equal(hint.textContent, 'RMB · Use Mouse')
  assert.equal(hint.dataset.mode, 'peek')
  assert.equal(closeBtn.hidden, true)
  assert.equal(inspector.hidden, true)

  const kiraRow = root.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '1')
  kiraRow.dispatchEvent(new Event('mouseenter'))
  assert.equal(inspector.hidden, true, 'peek mode does not open hover inspector')

  // 2. Interactive mode: swaps hint pill, reveals close button, keeps stable row DOM references
  board.setInteractive(true)
  assert.equal(board.isInteractive(), true)
  assert.equal(root.classList.contains('stand-interactive'), true)
  assert.equal(hint.textContent, 'Tab / Esc · Return')
  assert.equal(hint.dataset.mode, 'interactive')
  assert.equal(closeBtn.hidden, false)
  assert.equal(root.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '1'), kiraRow, 'row node preserved without thrash')

  // 3. Hovering a player row displays Liquid Glass inspection card with country, ping tier, role, stats, and status
  kiraRow.dispatchEvent(new Event('mouseenter'))
  assert.equal(inspector.hidden, false)
  assert.equal(inspector.dataset.pilotId, '1')
  assert.equal(inspector.dataset.mode, 'hover')
  assert.ok(inspector.textContent.includes('🇯🇵'))
  assert.ok(inspector.textContent.includes('Japan'))
  assert.ok(inspector.textContent.includes('84ms'))
  assert.ok(inspector.textContent.includes('Fair'))
  assert.ok(inspector.textContent.includes('Vanguard'))
  assert.ok(inspector.textContent.includes('Kira<script>'))
  assert.ok(inspector.textContent.includes('310/420 HP'))

  // Hovering a KO pilot shows respawning timer
  const koRow = root.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '2')
  koRow.dispatchEvent(new Event('mouseenter'))
  assert.ok(inspector.textContent.includes('Respawning · 3s'))
  assert.ok(inspector.textContent.includes('United States'))
  assert.ok(inspector.textContent.includes('165ms'))
  assert.ok(inspector.textContent.includes('High'))
  koRow.dispatchEvent(new Event('mouseleave'))
  assert.equal(inspector.hidden, true)

  // 4. Clicking Kira row expands compact inline action bar directly beneath Kira's row
  kiraRow.dispatchEvent(new Event('click'))
  assert.equal(kiraRow.classList.contains('stand-selected'), true)
  assert.equal(inspector.hidden, false)
  assert.equal(inspector.dataset.mode, 'selected')
  const actionRow = root.findOne(el => el.classList.contains('stand-action-row'))
  assert.ok(actionRow, 'inline action row rendered')
  const tbody = kiraRow.parentElement
  assert.equal(tbody.children.indexOf(actionRow), tbody.children.indexOf(kiraRow) + 1)

  const mentionBtn = actionRow.findOne(el => el.dataset.action === 'mention')
  const locateBtn = actionRow.findOne(el => el.dataset.action === 'locate')
  const waveBtn = actionRow.findOne(el => el.dataset.action === 'wave')
  assert.ok(mentionBtn.textContent.includes('@'))
  assert.ok(mentionBtn.textContent.includes('Kira<script>'))
  assert.ok(locateBtn.textContent.includes('Locate on Map'))
  assert.ok(waveBtn.textContent.includes('Say Hi'))

  mentionBtn.dispatchEvent(new Event('click'))
  locateBtn.dispatchEvent(new Event('click'))
  waveBtn.dispatchEvent(new Event('click'))
  assert.equal(mentions.length, 1)
  assert.equal(mentions[0].id, 1)
  assert.equal(mentions[0].name, 'Kira<script>')
  assert.equal(locates.length, 1)
  assert.equal(locates[0].id, 1)
  assert.equal(waves.length, 1)
  assert.equal(waves[0].id, 1)

  // 5. Clicking self row switches inline bar to Room Chat / Locate / Wave
  const myRow = root.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '0')
  myRow.dispatchEvent(new Event('click'))
  assert.equal(myRow.classList.contains('stand-selected'), true)
  assert.equal(kiraRow.classList.contains('stand-selected'), false)
  const selfActionRow = root.findOne(el => el.classList.contains('stand-action-row'))
  const selfChatBtn = selfActionRow.findOne(el => el.dataset.action === 'mention')
  assert.ok(selfChatBtn.textContent.includes('Room Chat'))

  // Clicking self row again collapses inline bar cleanly
  myRow.dispatchEvent(new Event('click'))
  assert.equal(root.findOne(el => el.classList.contains('stand-action-row')), null)

  // 6. Copy Invite button works with 1 click
  const inviteBtn = root.findOne(el => el.classList.contains('stand-invite-btn'))
  inviteBtn.dispatchEvent(new Event('click'))
  await Promise.resolve()
  assert.equal(invites, 1)
  assert.equal(inviteBtn.textContent, 'Copied!')

  // 7. Close button and dark backdrop close cleanly; clicks inside panel do NOT close
  closeBtn.dispatchEvent(new Event('click'))
  assert.equal(closes, 1)

  // Backdrop click with target === root closes
  const backdropClick = new Event('click')
  Object.defineProperty(backdropClick, 'target', {value: root})
  root.dispatchEvent(backdropClick)
  assert.equal(closes, 2)

  // Dragging out from inside panel to backdrop does NOT close
  const panelDown = new Event('pointerdown')
  Object.defineProperty(panelDown, 'target', {value: myRow})
  root.dispatchEvent(panelDown)
  const dragOutClick = new Event('click')
  Object.defineProperty(dragOutClick, 'target', {value: root})
  root.dispatchEvent(dragOutClick)
  assert.equal(closes, 2)

  // 8. Team mode (5v5) also supports interactive hover/click + zh-HK localization
  const zhRoot = doc.createElement('div')
  body.append(zhRoot)
  const zhBoard = scoreboard(zhRoot, 'zh-HK', {onClose: () => closes++, onMention: p => mentions.push(p)})
  t.after(() => zhBoard.dispose())
  const rival = pilot(5, {name: 'EnemyAce', team: 1, country: 'TW', ping: 48, kills: 5, deaths: 1, assists: 2, damage: 1200})
  zhBoard.show({
    flight: false, clash: true, score: [10, 8], remaining: 140, overtime: false, winner: null, rtt: 22,
    players: [me, rival]
  }, me, false, {online: true, room: 'clash', edge: 'HKG', region: 'apac', hardCap: 10})
  const zhHint = zhRoot.findOne(el => el.classList.contains('stand-interact-hint'))
  assert.equal(zhHint.textContent, '按右鍵使用滑鼠')
  zhBoard.setInteractive(true)
  assert.equal(zhHint.textContent, 'Tab / Esc · 返回')
  const rivalRow = zhRoot.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '5')
  rivalRow.dispatchEvent(new Event('click'))
  const zhInsp = zhRoot.findOne(el => el.classList.contains('stand-inspector'))
  assert.equal(zhInsp.hidden, false)
  assert.ok(zhInsp.textContent.includes('台灣'))
  assert.ok(zhInsp.textContent.includes('48ms'))
  assert.ok(zhInsp.textContent.includes('良好'))
  const zhMention = zhRoot.findOne(el => el.dataset.action === 'mention')
  zhMention.dispatchEvent(new Event('click'))
  assert.equal(mentions[mentions.length - 1].name, 'EnemyAce')
})

test('interactive scoreboard top-anchors layout and ignores touch pre-click hover to prevent mid-tap jump', async t => {
  const css = fs.readFileSync('arena/scoreboard.css', 'utf8')
  const interactiveRule = css.match(/\.stand-live\.stand-interactive\s*\{[^}]+\}/)
  assert.ok(interactiveRule, 'expected .stand-live.stand-interactive rule in scoreboard.css')
  assert.match(interactiveRule[0], /align-items:\s*start/)
  assert.match(interactiveRule[0], /align-content:\s*start/)

  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.stand-root{}'", shortCircuit: true}
    }
  })
  t.after(() => hooks.deregister())

  const {doc, body} = createFakeDom()
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc)
    else delete globalThis.document
  })
  globalThis.document = doc

  const {scoreboard} = await import('./scoreboard.mjs')
  const root = doc.createElement('div')
  body.append(root)
  const board = scoreboard(root, 'en')
  t.after(() => board.dispose())

  const me = pilot(0, {name: 'Tom', country: 'HK', ping: 22})
  const bastion = pilot(1, {name: 'Bastion', country: 'JP', ping: 44, team: 0})
  const echo = pilot(3, {name: 'Echo', country: 'US', ping: 112, team: 1})
  board.show({
    flight: false, clash: true, score: [0, 0], remaining: 180, overtime: false, winner: null, rtt: 22,
    players: [me, bastion, echo]
  }, me, false, null)
  board.setInteractive(true)

  const bastionRow = root.findOne(el => el.tagName === 'TR' && el.dataset.pilotId === '1')
  const inspector = root.findOne(el => el.classList.contains('stand-inspector'))
  assert.equal(inspector.hidden, true)

  // Simulate mobile touch tap sequence: touch pointerenter + pointerdown + synthetic mouseenter
  const touchEnter = new Event('pointerenter')
  Object.defineProperty(touchEnter, 'pointerType', {value: 'touch'})
  bastionRow.dispatchEvent(touchEnter)
  const touchDown = new Event('pointerdown')
  Object.defineProperty(touchDown, 'pointerType', {value: 'touch'})
  bastionRow.dispatchEvent(touchDown)
  bastionRow.dispatchEvent(new Event('mouseenter'))

  // Inspector MUST remain hidden before click completes so rows cannot jump mid-tap
  assert.equal(inspector.hidden, true, 'touch hover must not un-hide inspector before click')

  // Completing the tap via click cleanly selects Bastion and reveals both action row & inspector
  bastionRow.dispatchEvent(new Event('click'))
  assert.equal(bastionRow.classList.contains('stand-selected'), true)
  assert.equal(inspector.hidden, false)
  assert.equal(inspector.dataset.pilotId, '1')
  assert.equal(inspector.dataset.mode, 'selected')
  const actionRow = root.findOne(el => el.classList.contains('stand-action-row'))
  assert.ok(actionRow)
  assert.equal(actionRow.dataset.pilotId, '1')
})

import assert from 'node:assert/strict'
import fs from 'node:fs'
import {registerHooks} from 'node:module'
import test from 'node:test'
import {banks, pilotState} from './input-state.mjs'
import {ultRing, weaponMark, weapons} from './weapon-readout.mjs'
import {
  drawKillFeed,
  drawMapCannonWarning,
  drawMeleeClashSpark,
  drawTeamUpPill,
  drawUltThreatChevron
} from './hud-tactical.mjs'
import {evaluateTeamUps} from './team-up.mjs'

function makeMockCtx() {
  const texts = []
  const noop = () => {}
  const grad = {addColorStop: noop}
  const ctx = new Proxy({
    font: '',
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    measureText: s => ({width: String(s).length * 7}),
    fillText: s => texts.push(String(s))
  }, {get: (o, k) => o[k] ?? noop})
  return {ctx, texts}
}

test('input-state keeps Strike Freedom defaults and supports data-driven altMask re-tap on Destiny / IJ / Legend', () => {
  assert.deepEqual(banks, [[8, 5, 6], [1, 2, 7]])
  const sf = pilotState()
  assert.equal(sf.unit, 0)
  assert.equal(sf.weapon, 5)
  sf.key('Digit3', true, 10)
  sf.key('Digit3', false, 20)
  assert.equal(sf.weapon, 6)
  sf.key('Digit3', true, 30)
  assert.equal(sf.dragoonMode, 1)

  const altEvents = []
  const des = pilotState({
    unit: 1,
    onAltMode: (mask, slot, form) => altEvents.push([mask, slot, form])
  })
  assert.equal(des.unit, 1)
  des.key('Digit1', true, 10)
  des.key('Digit1', false, 20)
  assert.equal(des.altMask, 1, 're-tapping Destiny slot 1 toggles beam rifle <-> vulcan altMask')
  assert.deepEqual(altEvents, [[1, 1, 0]])
  const snap = des.sample(0.016)
  assert.equal(snap.unit, 1)
  assert.equal(snap.altMask, 1)
  assert.equal(snap.slotIdx, 1)

  // Form switch keeps independent per-form altMask
  des.key('KeyR', true, 30)
  des.key('KeyR', false, 40)
  assert.equal(des.bank, 1)
  assert.equal(des.altMask, 0)
  des.key('Digit4', true, 50) // opposite bank slot 1
  des.key('Digit4', false, 60)
  assert.equal(des.bank, 0)
  assert.equal(des.altMask, 1)

  des.setUnit(2)
  assert.equal(des.unit, 2)
  assert.equal(des.altMask, 0)
})

test('weapon-readout renders dynamic unit labels, morphing Dual-Ult rings, and altMode badge', () => {
  const origPath2D = globalThis.Path2D
  globalThis.Path2D = class {}
  try {
    // Destiny Form 0 = M2000GX PIERCE (map-cannon), Form 1 = ARONDIGHT PALMA EX (single-combo)
    const d0 = makeMockCtx()
    ultRing(d0.ctx, {unit: 1, sp: 100, mobilityMode: 0}, 'en', 1.0, false, {unit: 1, bank: 0})
    assert.ok(d0.texts.includes('PIERCE'), `expected PIERCE for Destiny Form 0, got ${d0.texts}`)

    const d1 = makeMockCtx()
    ultRing(d1.ctx, {unit: 1, sp: 100, mobilityMode: 1}, 'en', 1.0, false, {unit: 1, bank: 1})
    assert.ok(d1.texts.includes('PALMA EX'), `expected PALMA EX for Destiny Form 1, got ${d1.texts}`)

    // IJ Form 0 = FATUM, Form 1 = GRF EX
    const ij0 = makeMockCtx()
    ultRing(ij0.ctx, {unit: 2, sp: 100, mobilityMode: 0}, 'en', 1.0, false, {unit: 2, bank: 0})
    assert.ok(ij0.texts.includes('FATUM'), `expected FATUM for IJ Form 0, got ${ij0.texts}`)

    const ij1 = makeMockCtx()
    ultRing(ij1.ctx, {unit: 2, sp: 100, mobilityMode: 1}, 'en', 1.0, false, {unit: 2, bank: 1})
    assert.ok(ij1.texts.includes('GRF EX'), `expected GRF EX for IJ Form 1, got ${ij1.texts}`)

    // Dynamic slot labels for Legend Form 1 (DRAGOON)
    const leg = makeMockCtx()
    const p = {unit: 3, role: 0, hp: 450, maxHp: 450, sp: 50, weapon: 8, ammo: 6, guard: 0, stow: false}
    weapons(leg.ctx, p, 'en', {unit: 3, bank: 1, slotIdx: 1, altMask: 0, weapon: 8}, 1.0)
    assert.ok(leg.texts.includes('DRG'), `expected DRG form pill, got ${leg.texts}`)
    assert.ok(leg.texts.includes('PODS') && leg.texts.includes('CROSS') && leg.texts.includes('SPIKE'), `expected Legend slots, got ${leg.texts}`)

    // Alt-mode badge & label switch for Destiny slot 1
    const alt = makeMockCtx()
    weapons(alt.ctx, {unit: 1, role: 0, hp: 450, maxHp: 450, sp: 50, weapon: 8, ammo: 6, guard: 0, stow: false}, 'en', {unit: 1, bank: 0, slotIdx: 1, altMask: 1, weapon: 8}, 1.0)
    assert.ok(alt.texts.includes('CIWS') && alt.texts.includes('ALT'), `expected CIWS + ALT badge, got ${alt.texts}`)

    // Dynamic weaponMark resolves unit weapon names cleanly
    const mk = weaponMark(2, 0, 'en', 1, 0, 2, 0)
    assert.equal(mk.name, 'M2000GX Cannon')
    const mkZh = weaponMark(2, 0, 'zh-HK', 1, 0, 2, 0)
    assert.equal(mkZh.name, '長射程光束砲')
  } finally {
    if (origPath2D === undefined) delete globalThis.Path2D
    else globalThis.Path2D = origPath2D
  }
})

test('hud-tactical renders mapWarn, ultThreat, clash spark, Team-Up pill, and kill feed unit badges', () => {
  const origPath2D = globalThis.Path2D
  globalThis.Path2D = class {}
  try {
    const rec = makeMockCtx()
    assert.equal(drawMapCannonWarning(rec.ctx, 1280, 720, {at: 10, duration: 1.0}, 10.3, 'en', false), true)
    assert.ok(rec.texts.includes('WARNING // MAP CANNON'))
    assert.equal(drawMapCannonWarning(rec.ctx, 1280, 720, {at: 10, duration: 1.0}, 12.0, 'en', false), false)

    rec.texts.length = 0
    assert.equal(drawUltThreatChevron(rec.ctx, 1280, 720, {at: 10, duration: 2.0, x: 40, z: -20}, {x: 0, z: 0, yaw: 0}, 10.2, 'en', false), true)
    assert.ok(rec.texts.includes('EX INCOMING'))

    rec.texts.length = 0
    assert.equal(drawMeleeClashSpark(rec.ctx, 1280, 720, 0.12, 'zh-HK', false), true)
    assert.ok(rec.texts.includes('拼刀！'))
    assert.equal(drawMeleeClashSpark(rec.ctx, 1280, 720, 0.9, 'en', false), false)

    const teamUps = evaluateTeamUps([
      {id: 0, team: 0, unit: 0},
      {id: 1, team: 0, unit: 2},
      {id: 2, team: 1, unit: 1},
      {id: 3, team: 1, unit: 3}
    ])
    rec.texts.length = 0
    const p0 = drawTeamUpPill(rec.ctx, 20, 20, teamUps, {id: 0, team: 0}, 'en', 1)
    assert.ok(p0 && rec.texts.some(s => s.includes('ETERNAL PAIR')))
    rec.texts.length = 0
    const p1 = drawTeamUpPill(rec.ctx, 20, 20, teamUps, {id: 2, team: 1}, 'zh-HK', 1)
    assert.ok(p1 && rec.texts.some(s => s.includes('ZAFT 王牌')))

    // Kill feed shows SF / DES / IJ / LEG micro badges
    rec.texts.length = 0
    const state = {pvp: false, players: [{id: 0, unit: 0}, {id: 1, unit: 1}, {id: 2, unit: 2}, {id: 3, unit: 3}]}
    drawKillFeed(rec.ctx, [
      {name: 'Shinn', target: 'Athrun', killerId: 1, victimId: 2, killerUnit: 1, victimUnit: 2, weapon: 2, team: 1, t: 1.0},
      {name: 'Rey', target: 'Kira', killerId: 3, victimId: 0, killerUnit: 3, victimUnit: 0, weapon: 2, team: 1, t: 1.0}
    ], 12, 80, {id: 0, team: 0}, state, 1.2, 'en')
    assert.ok(rec.texts.includes('DES') && rec.texts.includes('IJ') && rec.texts.includes('LEG') && rec.texts.includes('SF'))
  } finally {
    if (origPath2D === undefined) delete globalThis.Path2D
    else globalThis.Path2D = origPath2D
  }
})

test('scoreboard renders SF / DES / IJ / LEG unit badges alongside pilot rows without innerHTML', async t => {
  const cssHook = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.stand-root{}'", shortCircuit: true}
    }
  })
  t.after(() => cssHook.deregister())

  class FakeClassList {
    constructor() { this.set = new Set() }
    add(...ns) { for (const n of ns) for (const p of String(n || '').split(/\s+/)) if (p) this.set.add(p) }
    remove(...ns) { for (const n of ns) this.set.delete(n) }
    toggle(n, f) { const on = f === undefined ? !this.set.has(n) : !!f; if (on) this.set.add(n); else this.set.delete(n); return on }
    contains(n) { return this.set.has(n) }
  }
  class FakeEl extends EventTarget {
    constructor(tag) {
      super()
      this.tagName = tag.toUpperCase()
      this.children = []
      this.parentElement = null
      this.classList = new FakeClassList()
      this.dataset = {}
      this.attrs = new Map()
      this.style = {setProperty(k, v) { this[k] = v }}
      this.hidden = false
      this._text = ''
    }
    set className(v) { this.classList.set = new Set(String(v || '').split(/\s+/).filter(Boolean)) }
    get className() { return [...this.classList.set].join(' ') }
    set textContent(v) { this._text = String(v ?? '') }
    get textContent() { return this.children.length ? this.children.map(c => c.textContent).join('') : this._text }
    setAttribute(k, v) { this.attrs.set(k, String(v)) }
    getAttribute(k) { return this.attrs.get(k) ?? null }
    removeAttribute(k) { this.attrs.delete(k) }
    append(...nodes) { for (const n of nodes) { if (n.parentElement) n.remove(); n.parentElement = this; this.children.push(n) } }
    insertBefore(n, ref) { if (n.parentElement) n.remove(); n.parentElement = this; const i = ref ? this.children.indexOf(ref) : -1; if (i >= 0) this.children.splice(i, 0, n); else this.children.push(n); return n }
    replaceChildren(...nodes) { for (const c of this.children) c.parentElement = null; this.children = []; this.append(...nodes) }
    remove() { if (!this.parentElement) return; const i = this.parentElement.children.indexOf(this); if (i >= 0) this.parentElement.children.splice(i, 1); this.parentElement = null }
    findAll(pred, acc = []) { if (pred(this)) acc.push(this); for (const c of this.children) c.findAll(pred, acc); return acc }
  }
  const prevDoc = globalThis.document
  globalThis.document = {head: new FakeEl('head'), body: new FakeEl('body'), createElement: tag => new FakeEl(tag)}
  t.after(() => { globalThis.document = prevDoc })

  const {scoreboard} = await import('./scoreboard.mjs')
  const root = globalThis.document.createElement('div')
  globalThis.document.body.append(root)
  const board = scoreboard(root, 'en')
  t.after(() => board.dispose())

  const players = [
    {id: 0, team: 0, role: 0, unit: 0, name: 'Kira', hp: 400, maxHp: 450},
    {id: 1, team: 0, role: 0, unit: 2, name: 'Athrun', hp: 400, maxHp: 450},
    {id: 2, team: 1, role: 0, unit: 1, name: 'Shinn', hp: 400, maxHp: 450},
    {id: 3, team: 1, role: 0, unit: 3, name: 'Rey', hp: 400, maxHp: 450}
  ]
  board.show({flight: false, clash: true, score: [10, 8], remaining: 120, winner: null, players}, players[0], false)
  const badges = root.findAll(el => el.classList.contains('stand-unit-badge')).map(el => el.textContent)
  assert.deepEqual(badges, ['SF', 'IJ', 'DES', 'LEG'])
})

test('play.html, hangar.mjs, and main.mjs wire 4-unit picker, in-match swap, and active-unit-only SW cache', () => {
  const html = fs.readFileSync(new URL('./play.html', import.meta.url), 'utf8')
  const hangarSrc = fs.readFileSync(new URL('./hangar.mjs', import.meta.url), 'utf8')
  const mainSrc = fs.readFileSync(new URL('./main.mjs', import.meta.url), 'utf8')

  const unitIdx = html.indexOf('id="units"')
  const roleIdx = html.indexOf('id="roles"')
  assert.ok(unitIdx > 0 && roleIdx > unitIdx, '#units selector must appear directly above #roles in play.html')
  for (const tag of ['SF', 'DES', 'IJ', 'LEG']) {
    assert.ok(html.includes(`>${tag}<`), `play.html must include ${tag} unit pill`)
  }
  assert.ok(html.includes('id="swapUnitBar"'), 'play.html must include #swapUnitBar container for respawn swap')

  assert.match(hangarSrc, /options\.unit\s*=\s*unit/)
  assert.match(hangarSrc, /actions\.ensureUnit\(uid\)/)
  assert.match(hangarSrc, /aria-busy/)
  assert.match(hangarSrc, /ZGMF-X20A/)

  assert.match(mainSrc, /join\(current\.state,0,opts\.role,opts\.name,opts\.unit\?\?0\)/)
  assert.match(mainSrc, /connect\(\{[\s\S]*?unit:opts\.unit\?\?0/)
  assert.match(mainSrc, /unit:opts\.unit\?\?0,\s*lowGpu:effLowGpu/)
  assert.match(mainSrc, /sendSwapUnit\?\.\(uid\)/)
  assert.match(mainSrc, /const startupRigs=\[paths\.rigs\?\.\[0\],paths\.rigs\?\.\[activeUnit\]\]/)
  assert.equal(/\.\.\.\(paths\.rigs\|\|\[\]\)/.test(mainSrc), false, 'SW cache-play must not eagerly backfill all 4 unit rigs')
})

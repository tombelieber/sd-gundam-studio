import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {
  shouldShowStandings,
  shortRoomCode,
  formatDistance,
  formatRoomMeta,
  collectRoomRoster,
  buildMiniRoster,
  resolvePlayerPing,
  resolvePlayerRegion
} from './room-roster.mjs'

function pilot(id, overrides = {}) {
  return {
    id, team: id % 2, role: id % 3, name: 'Pilot ' + id, bot: false,
    x: 0, y: 0, z: 0, hp: 420, maxHp: 420,
    kills: 0, deaths: 0, assists: 0, damage: 0, healing: 0,
    vacant: false, distant: false, ...overrides
  }
}

test('shouldShowStandings hides offline solo flight and shows every multiplayer mode', () => {
  const me = pilot(0)
  assert.equal(shouldShowStandings(null, me, null), false)
  assert.equal(shouldShowStandings({flight: true, players: [me]}, me, null), false)
  assert.equal(shouldShowStandings({flight: true, players: [me]}, me, {online: false}), false)
  assert.equal(shouldShowStandings({flight: true, players: [me]}, me, {online: true}), true)
  assert.equal(shouldShowStandings({flight: true, pvp: true, players: [me]}, me, {online: true}), true)
  assert.equal(shouldShowStandings({flight: false, players: [me]}, me, null), true)
  assert.equal(shouldShowStandings({flight: false, players: [me]}, me, {online: true}), true)
})

test('shortRoomCode and formatDistance format compact labels cleanly', () => {
  assert.equal(shortRoomCode(''), '')
  assert.equal(shortRoomCode('fly-r0-0123456789abcdef0123456789a3f91c'), '#A3F91C')
  assert.equal(shortRoomCode('wf-1234567890abcdef12345678'), '#12345678'.slice(0, 1) + '345678')
  assert.equal(formatDistance(0, false), '0 m')
  assert.equal(formatDistance(425.4, false), '425 m')
  assert.equal(formatDistance(1460, false), '1.5 km')
  assert.equal(formatDistance(Infinity, false), 'Far')
  assert.equal(formatDistance(Infinity, true), '遠處')
})

test('formatRoomMeta distinguishes public world, friend room, and public 5v5 match', () => {
  const follow = 'fw-f-0123456789abcdef0123456789334455'
  const worldState = {flight: true, pvp: false, activeCount: 38, rtt: 16.4, players: [pilot(0)]}
  const pubWorld = formatRoomMeta(worldState, {
    online: true, room: 'flight', hardCap: 100, followCode: follow, edge: 'HKG', region: 'apac'
  }, 'zh-HK')
  assert.equal(pubWorld.kind, '公開世界')
  assert.equal(pubWorld.code, '#334455')
  assert.equal(pubWorld.route, '香港 · HKG')
  assert.equal(pubWorld.pilots, 38)
  assert.equal(pubWorld.cap, 100)
  assert.equal(pubWorld.ping, '16 ms')

  const followedWorld = formatRoomMeta({flight: true, pvp: false, activeCount: 2, players: [pilot(0)]}, {
    online: true, room: follow, hardCap: 100, followCode: follow, edge: 'HKG', region: 'apac'
  }, 'zh-HK')
  assert.equal(followedWorld.kind, '公開世界')
  assert.equal(followedWorld.code, '#334455')
  assert.equal(followedWorld.route, '香港 · HKG')

  const followedPvp = formatRoomMeta({flight: true, pvp: true, activeCount: 3, players: [pilot(0)]}, {
    online: true, room: 'fw-p-0123456789abcdef0123456789abcdef', hardCap: 100, region: 'wnam'
  }, 'en')
  assert.equal(followedPvp.kind, 'Public world')
  assert.equal(followedPvp.code, '#ABCDEF')
  assert.equal(followedPvp.route, 'Western North America')

  const friendRoom = formatRoomMeta({flight: true, pvp: true, activeCount: 4, players: [pilot(0)]}, {
    online: true, room: 'ffa-r0-0123456789abcdef0123456789c0ffee', hardCap: 64, edge: 'SIN', region: 'apac'
  }, 'en')
  assert.equal(friendRoom.kind, 'Friend room')
  assert.equal(friendRoom.code, '#C0FFEE')
  assert.equal(friendRoom.route, 'Singapore · SIN')
  assert.equal(friendRoom.pilots, 4)
  assert.equal(friendRoom.cap, 64)

  const matchPlayers = [
    pilot(0, {bot: false}), pilot(1, {bot: false}), pilot(2, {bot: true}), pilot(3, {vacant: true})
  ]
  const match = formatRoomMeta({flight: false, rtt: 28, players: matchPlayers}, {
    online: true, room: 'quick', hardCap: 10, edge: 'NRT', region: 'apac'
  }, 'en')
  assert.equal(match.kind, 'Public match')
  assert.equal(match.code, '')
  assert.equal(match.pilots, 2)
  assert.equal(match.cap, 10)
  assert.equal(match.ping, '28 ms')
})

test('collectRoomRoster pins self first, sorts peaceful by distance and PvP by kills/damage, and reports hidden overflow', () => {
  const me = pilot(2, {name: 'Me', x: 0, y: 2, z: 0, kills: 1, damage: 100})
  const farAway = pilot(0, {name: 'Far', distant: true, kills: 9, damage: 900})
  const unnamedDistant = pilot(1, {name: '', distant: true, kills: 0, damage: 0})
  const nearClose = pilot(3, {name: 'Close', x: 10, y: 2, z: 0, kills: 2, damage: 300, deaths: 1})
  const nearFar = pilot(4, {name: 'Mid', x: 40, y: 6, z: 0, kills: 5, damage: 600, deaths: 0})
  const empty = pilot(5, {vacant: true})

  const peaceful = collectRoomRoster({flight: true, pvp: false, activeCount: 64, players: [farAway, unnamedDistant, me, nearClose, nearFar, empty]}, me, 4)
  assert.deepEqual(peaceful.rows.map(r => r.player.id), [2, 3, 4, 0])
  assert.equal(peaceful.rows[0].isMe, true)
  assert.equal(peaceful.rows[1].dist, 50)
  assert.equal(peaceful.rows[1].alt, 25)
  assert.equal(peaceful.rows[3].distant, true)
  assert.equal(peaceful.rows[3].alt, null)
  assert.equal(peaceful.total, 64)
  assert.equal(peaceful.shown, 4)
  assert.equal(peaceful.hidden, 60)

  const pvp = collectRoomRoster({flight: true, pvp: true, activeCount: 5, players: [farAway, unnamedDistant, me, nearClose, nearFar, empty]}, me, 24)
  assert.deepEqual(pvp.rows.map(r => r.player.id), [2, 4, 3, 0, 1])
  assert.equal(pvp.hidden, 0)
})

test('buildMiniRoster hides offline mode, shows waiting copy solo, slices overflow, and excludes AI in 5v5', () => {
  const me = pilot(2, {name: 'Tom', x: 0, y: 2, z: 0, team: 0})
  assert.equal(buildMiniRoster({flight: true, players: [me]}, me, {online: false}), null)
  assert.equal(buildMiniRoster({flight: true, players: [me]}, me, {online: true, maxRows: -1}), null)

  const soloZh = buildMiniRoster({flight: true, activeCount: 1, players: [me]}, me, {online: true, maxRows: 4, zh: true})
  assert.equal(soloZh.header, '房間 1 人')
  assert.equal(soloZh.rows.length, 1)
  assert.equal(soloZh.rows[0].tag, '你')
  assert.equal(soloZh.footer, '已連線 · 等待機師加入')

  const soloEn = buildMiniRoster({flight: true, activeCount: 1, players: [me]}, me, {online: true, maxRows: 4, zh: false})
  assert.equal(soloEn.header, '1 IN ROOM')
  assert.equal(soloEn.rows[0].tag, 'YOU')
  assert.equal(soloEn.footer, 'Live · Waiting for pilots')

  const swarm = [
    me,
    pilot(3, {name: 'Kira', x: 20, y: 2, z: 0}),
    pilot(4, {name: 'Athrun', x: 60, y: 2, z: 0}),
    pilot(5, {name: 'Shinn', x: 120, y: 2, z: 0}),
    pilot(6, {name: 'Mu', x: 300, y: 2, z: 0}),
    pilot(7, {name: 'Rey', distant: true})
  ]
  const desktop = buildMiniRoster({flight: true, activeCount: 6, players: swarm}, me, {online: true, maxRows: 4, zh: false, touch: false})
  assert.equal(desktop.total, 6)
  assert.equal(desktop.rows.length, 4)
  assert.equal(desktop.hidden, 2)
  assert.deepEqual(desktop.rows.map(r => r.name), ['Tom', 'Kira', 'Athrun', 'Shinn'])
  assert.equal(desktop.rows[1].tag, '100 m')
  assert.equal(desktop.footer, '+2 more · TAB')

  const touchZh = buildMiniRoster({flight: true, activeCount: 6, players: swarm}, me, {online: true, maxRows: 4, zh: true, touch: true})
  assert.equal(touchZh.footer, '另有 2 人')

  const match = [
    me,
    pilot(0, {name: 'BotA', bot: true, team: 0}),
    pilot(1, {name: 'AllyHuman', bot: false, team: 0, kills: 2, deaths: 1}),
    pilot(4, {name: 'BotB', bot: true, team: 1}),
    pilot(5, {name: 'EnemyHuman', bot: false, team: 1, kills: 3, deaths: 0})
  ]
  const fiveVFive = buildMiniRoster({flight: false, players: match}, me, {online: true, maxRows: 4, zh: false})
  assert.equal(fiveVFive.total, 3)
  assert.equal(fiveVFive.header, '3 IN ROOM')
  assert.deepEqual(fiveVFive.rows.map(r => r.name), ['Tom', 'AllyHuman', 'EnemyHuman'])
  assert.equal(fiveVFive.rows[1].tag, '2/1')
  assert.equal(fiveVFive.rows[2].teamTone, 'rival')
})

test('resolvePlayerPing, resolvePlayerRegion, collectRoomRoster, and buildMiniRoster expose country flags and live ping', () => {
  const me = pilot(0, {name: 'Tom', country: 'HK', ping: 22})
  const jp = pilot(1, {name: 'Kira', country: 'JP', ping: 78, x: 10, y: 2, z: 0})
  const us = pilot(2, {name: 'Ace', country: 'US', ping: 165, x: 20, y: 2, z: 0})
  const bot = pilot(3, {name: 'GundamAI', bot: true, country: null, ping: null, x: 30, y: 2, z: 0})
  const fallbackMe = pilot(4, {name: 'LocalMe', country: null, ping: null})

  const state = {flight: true, pvp: true, activeCount: 4, rtt: 19, edgeColo: 'HKG', players: [me, jp, us, bot]}
  const room = {online: true, edge: 'HKG', region: 'apac'}

  assert.equal(resolvePlayerPing(me, state, true), 22)
  assert.equal(resolvePlayerPing(fallbackMe, state, true), 19)
  assert.equal(resolvePlayerPing(bot, state, false), null)
  assert.equal(resolvePlayerRegion(fallbackMe, state, room, true, 'en').flag, '🇭🇰')
  assert.equal(resolvePlayerRegion(bot, state, room, false, 'en').flag, '🤖')

  const roster = collectRoomRoster(state, me, 24, room, 'en')
  assert.equal(roster.rows[0].flag, '🇭🇰')
  assert.equal(roster.rows[0].country, 'HK')
  assert.equal(roster.rows[0].pingText, '22ms')
  assert.equal(roster.rows[0].pingTone, 'good')
  assert.equal(roster.rows[1].flag, '🇯🇵')
  assert.equal(roster.rows[1].pingText, '78ms')
  assert.equal(roster.rows[1].pingTone, 'warn')
  assert.equal(roster.rows[2].flag, '🇺🇸')
  assert.equal(roster.rows[2].pingText, '165ms')
  assert.equal(roster.rows[2].pingTone, 'bad')
  assert.equal(roster.rows[3].flag, '🤖')
  assert.equal(roster.rows[3].pingText, 'BOT')
  assert.equal(roster.rows[3].pingTone, 'bot')

  const mini = buildMiniRoster(state, me, {online: true, maxRows: 4, zh: false, room})
  assert.equal(mini.rows[0].flag, '🇭🇰')
  assert.equal(mini.rows[0].pingText, '22ms')
  assert.equal(mini.rows[0].pingTone, 'good')
  assert.equal(mini.rows[1].flag, '🇯🇵')
  assert.equal(mini.rows[1].pingText, '78ms')
  assert.equal(mini.rows[1].pingTone, 'warn')
  assert.equal(mini.rows[2].flag, '🇺🇸')
  assert.equal(mini.rows[2].pingText, '165ms')
  assert.equal(mini.rows[2].pingTone, 'bad')
})

test('scoreboard renders country flag LEFT of username and color-coded PING column across all modes', async t => {
  const hooks = registerHooks({
    load(url, context, next) {
      if (!url.endsWith('.css')) return next(url, context)
      return {format: 'module', source: "export default '.stand-root{}'", shortCircuit: true}
    }
  })
  t.after(() => hooks.deregister())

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
    }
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
          n.parentElement = this
          this.children.push(n)
        }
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
    findAll(pred, acc = []) {
      if (pred(this)) acc.push(this)
      for (const c of this.children) c.findAll(pred, acc)
      return acc
    }
  }

  const head = new FakeEl('head')
  const body = new FakeEl('body')
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  t.after(() => {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc)
    else delete globalThis.document
  })
  globalThis.document = {
    head,
    body,
    createElement: tag => new FakeEl(tag),
    createDocumentFragment: () => new FakeEl('#fragment')
  }

  const {scoreboard} = await import('./scoreboard.mjs')
  const root = document.createElement('div')
  body.append(root)
  const board = scoreboard(root, 'en')
  t.after(() => board.dispose())

  // 1. Open World PvP mode
  const me = pilot(0, {name: 'Tom', country: 'HK', ping: 24, kills: 3, damage: 600})
  const jp = pilot(1, {name: 'Kira', country: 'JP', ping: 88, x: 20, kills: 1, damage: 250})
  board.show(
    {flight: true, pvp: true, activeCount: 2, rtt: 24, players: [me, jp]},
    me,
    false,
    {online: true, room: 'pvp', edge: 'HKG', region: 'apac', hardCap: 100}
  )
  const pvpHeaders = root.findAll(el => el.tagName === 'TH' && el.scope === 'col')
  assert.deepEqual(pvpHeaders.map(th => th.textContent), ['Pilot', 'K', 'D', 'DMG', 'Range', 'PING'])
  const pvpPilots = root.findAll(el => el.classList.contains('stand-pilot'))
  assert.equal(pvpPilots.length, 2)
  // Verify flag sits directly to the LEFT of name
  const flagIdx = pvpPilots[0].children.findIndex(c => c.classList.contains('stand-flag'))
  const nameIdx = pvpPilots[0].children.findIndex(c => c.classList.contains('stand-name'))
  assert.ok(flagIdx >= 0 && nameIdx === flagIdx + 1)
  assert.equal(pvpPilots[0].children[flagIdx].textContent, '🇭🇰')
  assert.equal(pvpPilots[1].children[flagIdx].textContent, '🇯🇵')
  const pvpPings = root.findAll(el => el.classList.contains('stand-stat-ping'))
  assert.equal(pvpPings[0].textContent, '24ms')
  assert.equal(pvpPings[0].dataset.pingTone, 'good')
  assert.equal(pvpPings[1].textContent, '88ms')
  assert.equal(pvpPings[1].dataset.pingTone, 'warn')

  // 2. Peaceful Sightseeing mode
  board.show(
    {flight: true, pvp: false, activeCount: 2, rtt: 24, players: [me, jp]},
    me,
    false,
    {online: true, room: 'flight', edge: 'HKG', region: 'apac', hardCap: 100}
  )
  const peaceHeaders = root.findAll(el => el.tagName === 'TH' && el.scope === 'col')
  assert.deepEqual(peaceHeaders.map(th => th.textContent), ['Pilot', 'Range', 'Alt', 'PING'])

  // 3. Team Zone Control / Clash mode (humans + bots)
  const allyBot = pilot(2, {name: 'WingBot', team: 0, bot: true, country: null, ping: null})
  const rival = pilot(3, {name: 'EnemyUS', team: 1, bot: false, country: 'US', ping: 162})
  board.show(
    {
      flight: false,
      clash: true,
      score: [12, 9],
      remaining: 180,
      overtime: false,
      winner: null,
      rtt: 24,
      players: [me, allyBot, rival]
    },
    me,
    false,
    {online: true, room: 'clash', edge: 'HKG', region: 'apac', hardCap: 10}
  )
  const teamTables = root.findAll(el => el.classList.contains('stand-team-table'))
  assert.equal(teamTables.length, 2)
  const teamHeaders = teamTables[0].findAll(el => el.tagName === 'TH' && el.scope === 'col')
  assert.deepEqual(teamHeaders.map(th => th.textContent), ['Pilot', 'K', 'D', 'A', 'DMG', 'HEAL', 'PING'])
  const allTeamPings = root.findAll(el => el.classList.contains('stand-stat-ping'))
  assert.equal(allTeamPings.map(c => c.textContent).join(','), '24ms,BOT,162ms')
  assert.equal(allTeamPings[1].dataset.pingTone, 'bot')
  assert.equal(allTeamPings[2].dataset.pingTone, 'bad')
  // Verify bot gets clean 🤖 badge without faking a country, and rival gets 🇺🇸
  const teamFlags = root.findAll(el => el.classList.contains('stand-flag'))
  assert.deepEqual(teamFlags.map(f => f.textContent), ['🇭🇰', '🤖', '🇺🇸'])
})

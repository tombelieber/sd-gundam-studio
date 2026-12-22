import test from 'node:test'
import assert from 'node:assert/strict'
import {
  headingDegrees,
  compassBearing,
  compassCardinals,
  killFeedColors,
  lowHpAlpha,
  reticleResourceState,
  miniRosterMaxRows,
  drawMiniRoster,
  autoHealState,
  drawAutoHealBadge,
  COMM_ITEMS,
  selectCommSlice,
  formatCommChatLine,
  formatCommBubble,
  collectOverheadEmotes,
  drawOverheadEmotes,
  drawKillFeed,
  drawTopControls,
  drawUltCallout
} from './hud-tactical.mjs'
import {arsenal} from './arsenal.mjs'

function makeMockCtx(drawn = []) {
  const noop = () => {}
  return new Proxy({
    createLinearGradient: () => ({addColorStop: noop}),
    fillText: text => drawn.push(String(text)),
    measureText: text => ({width: String(text).length * 6})
  }, {get: (obj, key) => obj[key] ?? noop})
}

test('headingDegrees and compassBearing normalize yaw and bearings to [0, 360)', () => {
  assert.equal(headingDegrees(0), 0)
  assert.equal(headingDegrees(Math.PI / 2), 90)
  assert.equal(headingDegrees(Math.PI), 180)
  assert.equal(headingDegrees(-Math.PI / 2), 270)
  assert.equal(headingDegrees(NaN), 0)

  assert.equal(compassBearing({x: 0, z: 0}, {x: 0, z: -10}), 0)
  assert.equal(compassBearing({x: 0, z: 0}, {x: 10, z: 0}), 90)
  assert.equal(compassBearing({x: 0, z: 0}, {x: 0, z: 10}), 180)
  assert.equal(compassBearing({x: 0, z: 0}, {x: -10, z: 0}), 270)
  assert.equal(compassBearing({x: 5, z: 5}, {x: 5, z: 5}), null)
  assert.equal(compassCardinals(false).length, 8)
  assert.equal(compassCardinals(true)[0], '北')
})

test('killFeedColors separates FFA PvP self highlights from team matches', () => {
  const me = {id: 0, team: 0}
  const ffaOwn = killFeedColors({killerId: 0, victimId: 1, team: 0}, me, true)
  assert.equal(ffaOwn.accent, '#5de8ff')
  const ffaOther = killFeedColors({killerId: 1, victimId: 2, team: 1}, me, true)
  assert.equal(ffaOther.accent, null)
  assert.notEqual(ffaOther.killerColor, '#ff6255')
  const ffaDeath = killFeedColors({killerId: 2, victimId: 0, team: 1}, me, true)
  assert.equal(ffaDeath.accent, '#ff6255')

  const teamAlly = killFeedColors({killerId: 3, victimId: 1, team: 0}, me, false)
  assert.equal(teamAlly.killerColor, '#5de8ff')
  assert.equal(teamAlly.victimColor, '#ff6255')
  assert.equal(teamAlly.accent, null)
})

test('lowHpAlpha activates only at or below 25% HP and respects reduced motion', () => {
  assert.equal(lowHpAlpha(420, 420, 1, false), 0)
  assert.equal(lowHpAlpha(106, 420, 1, false), 0)
  assert.equal(lowHpAlpha(0, 420, 1, false), 0)
  const low = lowHpAlpha(50, 420, 0.3, false)
  assert.ok(low > 0.05 && low <= 0.26)
  const r1 = lowHpAlpha(50, 420, 0.1, true)
  const r2 = lowHpAlpha(50, 420, 1.4, true)
  assert.equal(r1, r2)
})

test('reticleResourceState reports recharging ammo and critically low boost', () => {
  const dry = reticleResourceState({weapon: 6, ammo: 1, boost: 12}, arsenal)
  assert.equal(dry.recharging, true)
  assert.ok(Math.abs(dry.ammoFrac - 1 / arsenal[6].cost) < 1e-6)
  assert.equal(dry.lowBoost, true)

  const ok = reticleResourceState({weapon: 2, ammo: 12, boost: 80}, arsenal)
  assert.equal(ok.recharging, false)
  assert.equal(ok.lowBoost, false)
})

test('miniRosterMaxRows and drawMiniRoster render country flags left of names and color-coded live ping', () => {
  assert.equal(miniRosterMaxRows(20, false), -1)
  assert.equal(miniRosterMaxRows(30, false), 0)
  assert.equal(miniRosterMaxRows(160, false), 4)
  assert.equal(miniRosterMaxRows(160, true), 3)

  const drawn = []
  const g = makeMockCtx(drawn)

  const me = {id: 0, team: 0, role: 0, name: 'Tom', country: 'HK', ping: 22, x: 0, y: 2, z: 0, hp: 420, kills: 0, deaths: 0}
  const p2 = {id: 1, team: 0, role: 1, name: 'Kira', country: 'JP', ping: 74, x: 20, y: 2, z: 0, hp: 420, kills: 0, deaths: 0}
  const p3 = {id: 2, team: 0, role: 2, name: 'Athrun', country: 'US', ping: 148, x: 40, y: 2, z: 0, hp: 420, kills: 0, deaths: 0}
  const state = {flight: true, pvp: false, activeCount: 3, rtt: 22, players: [me, p2, p3]}

  const desktop = drawMiniRoster(g, 1244, 150, 560, 1280, state, me, {online: true}, true, false, 0)
  assert.ok(desktop && desktop.right === 1244 && desktop.right - desktop.left === 218 && desktop.bottom <= 560)
  assert.ok(drawn.includes('房間 3 人') && drawn.includes('TAB') && drawn.includes('Kira'))
  assert.ok(drawn.includes('🇭🇰') && drawn.includes('🇯🇵') && drawn.includes('🇺🇸'))
  assert.ok(drawn.includes('22ms') && drawn.includes('74ms') && drawn.includes('148ms'))

  // Verify flag is drawn before the name (left of name)
  assert.ok(drawn.indexOf('🇭🇰') < drawn.indexOf('Tom'))
  assert.ok(drawn.indexOf('🇯🇵') < drawn.indexOf('Kira'))

  drawn.length = 0
  const mobile = drawMiniRoster(g, 378, 92, 340, 390, state, me, {online: true}, false, true, 0)
  assert.ok(mobile && mobile.right === 378 && mobile.right - mobile.left === 158 && mobile.bottom <= 340)
  assert.ok(drawn.includes('3 IN ROOM') && !drawn.includes('TAB'))
  assert.ok(drawn.includes('🇭🇰') && drawn.includes('22ms'))

  const narrow = drawMiniRoster(g, 308, 92, 300, 320, state, me, {online: true}, false, true, 0)
  assert.ok(narrow && narrow.right === 308 && narrow.right - narrow.left === 124 && narrow.bottom <= 300)

  const headerOnly = drawMiniRoster(g, 308, 92, 122, 320, state, me, {online: true}, false, true, 0)
  assert.ok(headerOnly && headerOnly.bottom - headerOnly.top === 24)

  assert.equal(drawMiniRoster(g, 308, 92, 110, 320, state, me, {online: true}, false, true, 0), null)
  assert.equal(drawMiniRoster(g, 1244, 150, 560, 1280, state, me, {online: false}, false, false, 0), null)
})

test('autoHealState and drawAutoHealBadge activate only when player.autoHealing is true and injured', () => {
  assert.equal(autoHealState({hp: 200, maxHp: 300, autoHealing: false}).active, false)
  assert.equal(autoHealState({hp: 300, maxHp: 300, autoHealing: true}).active, false)
  assert.equal(autoHealState({hp: 0, maxHp: 300, autoHealing: true}).active, false)

  const active = autoHealState({hp: 180, maxHp: 300, autoHealing: true}, 1.2, false)
  assert.equal(active.active, true)
  assert.ok(active.pulse > 0.5 && active.pulse <= 1.0)

  const drawn = []
  const g = makeMockCtx(drawn)
  assert.equal(drawAutoHealBadge(g, {hp: 180, maxHp: 300, autoHealing: false}, 1280, 720, 1.0, false), null)

  const boxEn = drawAutoHealBadge(g, {hp: 180, maxHp: 300, autoHealing: true}, 1280, 720, 1.0, false)
  assert.ok(boxEn && boxEn.right > boxEn.left && boxEn.bottom > boxEn.top)
  assert.ok(drawn.includes('AUTO-HEAL'))

  drawn.length = 0
  const boxZh = drawAutoHealBadge(g, {hp: 180, maxHp: 300, autoHealing: true}, 390, 844, 1.0, true, {touch: true})
  assert.ok(boxZh && boxZh.left >= 0 && boxZh.right <= 390)
  assert.ok(drawn.includes('自動修復中'))
})

test('comm catalog, slice angle math, and overhead emote projection & drawing work accurately', () => {
  assert.equal(COMM_ITEMS.length, 8)
  assert.equal(selectCommSlice(0, 0), -1)
  assert.equal(selectCommSlice(10, -10, 26), -1)
  assert.equal(selectCommSlice(0, -60), 0) // Hello (12:00)
  assert.equal(selectCommSlice(60, -60), 1) // Thanks (1:30)
  assert.equal(selectCommSlice(60, 0), 2) // Understood (3:00)
  assert.equal(selectCommSlice(60, 60), 3) // Group Up (4:30)
  assert.equal(selectCommSlice(0, 60), 4) // Need Healing (6:00)
  assert.equal(selectCommSlice(-60, 60), 5) // Ult Status (7:30)
  assert.equal(selectCommSlice(-60, 0), 6) // Good Game (9:00)
  assert.equal(selectCommSlice(-60, -60), 7) // Salute (10:30)

  assert.equal(formatCommChatLine('hello', {lang: 'en'}), '👋 Hello!')
  assert.equal(formatCommChatLine('hello', {lang: 'zh-HK'}), '👋 哈囉！')
  assert.equal(formatCommChatLine('ult', {lang: 'en', ultPct: 100}), '⚡ Ultimate is ready! (100%)')
  assert.equal(formatCommChatLine('ult', {lang: 'en', ultPct: 64}), '⚡ Ultimate charging (64%)')
  assert.equal(formatCommBubble('ult', {lang: 'zh-HK', ultPct: 100}), '⚡ 大絕就緒 100%')

  // Identity camera looking down -Z
  const identity = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]
  const proj = new Float32Array(16)
  proj[5] = 1.732
  const cam = {
    near: 0.1,
    far: 1000,
    matrixWorldInverse: {elements: identity},
    projectionMatrix: {elements: proj}
  }
  const players = [
    {id: 1, x: 0, y: 0, z: -20, emote: 'hello', emoteUntil: 5000, emoteExtra: null},
    {id: 2, x: 2, y: 0, z: -25, emote: 'ult', emoteElapsed: 0.5, emoteExtra: {ultPct: 88}},
    {id: 3, x: 0, y: 0, z: 20, emote: 'hello', emoteUntil: 5000} // behind camera -> skipped
  ]
  const projected = collectOverheadEmotes(players, cam, 1280, 720, 3000, {meId: 1, zh: false})
  assert.equal(projected.length, 2)
  assert.equal(projected[0].emoteId, 'ult') // sorted back-to-front by depth
  assert.equal(projected[1].emoteId, 'hello')

  const drawn = []
  const g = makeMockCtx(drawn)
  const count = drawOverheadEmotes(g, projected, 1280, 720, 3000, false)
  assert.equal(count, 2)
  assert.ok(drawn.includes('👋 Hello!'))
  assert.ok(drawn.includes('⚡ ULT 88%'))
})

test('7-locale compass, compact mobile kill feed with YOU tag, and drawUltCallout locale handling', () => {
  assert.equal(compassCardinals('en')[0], 'N')
  assert.equal(compassCardinals('zh-HK')[0], '北')
  assert.equal(compassCardinals('ja')[0], '北')
  assert.equal(compassCardinals('ko')[0], '북')
  assert.equal(compassCardinals('th')[0], 'น')

  const drawn = []
  const g = makeMockCtx(drawn)
  const me = {id: 1, team: 0}
  const feed = [
    {name: 'VeryLongPilotCallsignOne', target: 'Me', weapon: 1, killerId: 2, victimId: 1, killerTeam: 1, victimTeam: 0, t: 0.6},
    {name: 'Me', target: 'TargetTwo', weapon: 5, killerId: 1, victimId: 3, killerTeam: 0, victimTeam: 1, t: 0.8},
    {name: 'Third', target: 'Fourth', weapon: 2, killerId: 4, victimId: 5, killerTeam: 0, victimTeam: 1, t: 0.9}
  ]
  const origPath2D = globalThis.Path2D
  globalThis.Path2D = class {}
  try {
    drawKillFeed(g, feed, 12, 84, me, {pvp: true}, 1.0, 'en', {compact: true, maxRows: 2, maxWidth: 210})
    assert.ok(drawn.includes('YOU'), 'self kill feed rows display crisp YOU badge')
    assert.ok(drawn.some(t => t.endsWith('…')), 'long pilot names truncate with ellipsis in compact mobile kill feed')
    assert.equal(drawn.includes('Third'), false, 'compact mobile kill feed caps to 2 rows')

    drawn.length = 0
    drawUltCallout(g, 1280, 720, 0.4, 'en', false)
    assert.ok(drawn.some(t => /FULL BURST|ULTIMATE/i.test(t)), 'string locale "en" must render English ult callout, not Chinese')
    assert.equal(drawn.some(t => /全彈|大絕/.test(t)), false)
  } finally {
    if (origPath2D === undefined) delete globalThis.Path2D
    else globalThis.Path2D = origPath2D
  }
})

test('drawTopControls always guides V 1P/3P switching and renames Z to FRAME in 1P', () => {
  const state = {flight: true, pvp: true, activeCount: 4, players: [{}, {}, {}, {}], airspace: {}}
  const out3p = []
  drawTopControls(makeMockCtx(out3p), 16, 16, {online: true, cockpit: false, worldCap: 100}, state, 'en', false)
  assert.ok(out3p.includes('V'), '3P top bar must always display V view switch key')
  assert.ok(out3p.includes('1P VIEW'), '3P top bar must label V as 1P VIEW')
  assert.equal(out3p.includes('COCKPIT'), false, 'top bar must not show ambiguous COCKPIT label')

  const out1p = []
  drawTopControls(makeMockCtx(out1p), 16, 16, {online: true, cockpit: true, worldCap: 100}, state, 'en', false)
  assert.ok(out1p.includes('V'), '1P top bar must keep V view switch key visible')
  assert.ok(out1p.includes('3P VIEW'), '1P top bar must label V as 3P VIEW')
  assert.ok(out1p.includes('Z'), '1P top bar must show Z key for 3D cockpit frame')
  assert.ok(out1p.includes('FRAME'), '1P top bar must label Z as FRAME (not COCKPIT)')
  assert.equal(out1p.includes('COCKPIT'), false)
})

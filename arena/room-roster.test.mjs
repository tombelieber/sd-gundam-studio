import test from 'node:test'
import assert from 'node:assert/strict'
import {shouldShowStandings, shortRoomCode, formatDistance, formatRoomMeta, collectRoomRoster, buildMiniRoster} from './room-roster.mjs'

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

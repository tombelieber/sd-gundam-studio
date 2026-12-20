import {isPublicRoom, isFollow} from './network-admission.mjs'
import {roomMode, modeName} from './battle-modes.mjs'
import {routeLabels} from './network-location.mjs'
import {playerFlagInfo, pingTone, formatPing, pingBars} from './country-flag.mjs'

export function shouldShowStandings(state, me, room) {
  if (!state || !me) return false
  if (state.flight && !room?.online) return false
  return true
}

export function shortRoomCode(code) {
  if (typeof code !== 'string' || !code) return ''
  const clean = code.replace(/[^a-zA-Z0-9]/g, '')
  if (!clean) return ''
  return '#' + clean.slice(-6).toUpperCase()
}

export function formatDistance(meters, zh = false) {
  if (!Number.isFinite(meters)) return zh ? '遠處' : 'Far'
  if (meters < 1000) return Math.round(meters) + ' m'
  return (meters / 1000).toFixed(1) + ' km'
}

export function resolvePlayerPing(player, state, isMe = false) {
  if (!player || player.bot) return null
  if (Number.isFinite(player.ping) && player.ping >= 0) return Math.round(player.ping)
  if (Number.isFinite(player.rttMs) && player.rttMs >= 0) return Math.round(player.rttMs)
  if (Number.isFinite(player.rtt) && player.rtt >= 0) return Math.round(player.rtt)
  if (isMe && Number.isFinite(state?.rtt) && state.rtt >= 0) return Math.round(state.rtt)
  return null
}

export function resolvePlayerRegion(player, state, room, isMe = false, lang = 'en') {
  const fallback = isMe ? (room?.edge || state?.edgeColo || '') : ''
  return playerFlagInfo(player, {fallback, lang})
}

export function formatRoomMeta(state, room, lang = 'en') {
  const t = (en, zh) => (lang === 'zh-HK' ? zh : en)
  const rawRoom = room?.room || ''
  const follow = isFollow(rawRoom)
  const pub = isPublicRoom(rawRoom) || follow
  const title = modeName(roomMode(rawRoom), t)
  const slotLabel = pub && Number.isInteger(room?.slot) && room.slot >= 1 ? ` #${room.slot}` : ''
  const kind = state?.flight
    ? (pub ? t('Public world', '公開世界') + slotLabel : t('Friend room', '朋友房'))
    : (pub ? t('Public match', '公開對戰') : t('Friend room', '朋友房'))
  const code = pub && isFollow(room?.followCode)
    ? shortRoomCode(room.followCode)
    : follow
      ? shortRoomCode(rawRoom)
      : !pub
        ? shortRoomCode(rawRoom)
        : ''
  const {entry, region} = routeLabels(t, {edge: room?.edge, region: room?.region})
  const route = entry || region
  const pilots = state?.flight
    ? (state.activeCount ?? state.players.filter(p => p && !p.vacant).length)
    : state.players.filter(p => p && !p.vacant && !p.bot).length
  const cap = room?.hardCap ?? state?.players?.length ?? 10
  const ping = Number.isFinite(state?.rtt) ? Math.round(state.rtt) + ' ms' : ''
  return {title, kind, code, route, pilots, cap, ping}
}

export function collectRoomRoster(state, me, maxRows = 24, room = null, lang = 'en') {
  const active = state.players.filter(p => p && !p.vacant)
  const total = state.activeCount ?? active.length
  const pvp = !!state.pvp
  const entries = active.map(p => {
    const isMe = p.id === me.id
    const distant = !isMe && !!p.distant
    const dist = isMe ? 0 : distant ? Infinity : Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z) * 5
    const alt = distant ? null : Math.max(0, Math.round(5 * (p.y + 3)))
    const ping = resolvePlayerPing(p, state, isMe)
    const region = resolvePlayerRegion(p, state, room, isMe, lang)
    return {
      player: p,
      isMe,
      distant,
      dist,
      alt,
      ping,
      pingText: formatPing(ping, !!p.bot),
      pingTone: pingTone(ping, !!p.bot),
      pingBars: pingBars(ping, !!p.bot),
      country: region.code,
      flag: region.flag,
      regionLabel: region.label,
      regionTitle: region.title
    }
  })
  entries.sort((a, b) => {
    if (a.isMe !== b.isMe) return a.isMe ? -1 : 1
    if (a.distant !== b.distant) return a.distant ? 1 : -1
    if (!a.distant) {
      if (pvp) {
        if (b.player.kills !== a.player.kills) return b.player.kills - a.player.kills
        if (b.player.damage !== a.player.damage) return b.player.damage - a.player.damage
        if (a.player.deaths !== b.player.deaths) return a.player.deaths - b.player.deaths
        return a.player.id - b.player.id
      }
      if (a.dist !== b.dist) return a.dist - b.dist
      return a.player.id - b.player.id
    }
    if (pvp) {
      if (b.player.kills !== a.player.kills) return b.player.kills - a.player.kills
      if (b.player.damage !== a.player.damage) return b.player.damage - a.player.damage
    }
    const aNamed = a.player.name ? 1 : 0
    const bNamed = b.player.name ? 1 : 0
    if (bNamed !== aNamed) return bNamed - aNamed
    return a.player.id - b.player.id
  })
  const rows = entries.slice(0, maxRows)
  const hidden = Math.max(0, total - Math.min(rows.length, total))
  return {rows, total, shown: rows.length, hidden}
}

export function buildMiniRoster(state, me, {online = false, maxRows = 4, zh = false, touch = false, room = null} = {}) {
  if (!online || !state || !me || maxRows < 0) return null
  const lang = zh ? 'zh-HK' : 'en'
  const fallback = zh ? '機師' : 'Pilot'
  const you = zh ? '你' : 'YOU'
  let total = 0
  let rows = []
  if (state.flight) {
    const roster = collectRoomRoster(state, me, Math.max(1, maxRows), room, lang)
    total = roster.total
    const entries = maxRows > 0 ? roster.rows.slice(0, maxRows) : []
    rows = entries.map(({player, isMe, distant, dist, ping, pingTone: pTone, country, flag, regionTitle}) => {
      const dead = !!state.pvp && player.hp <= 0
      const kills = player.kills ?? 0
      let tag, tagTone
      if (isMe) {
        if (state.pvp && kills > 0) {
          tag = kills + ' KO'
          tagTone = 'gold'
        } else {
          tag = you
          tagTone = 'self'
        }
      } else if (dead) {
        tag = 'KO'
        tagTone = 'ko'
      } else {
        tag = formatDistance(dist, zh)
        tagTone = Number.isFinite(dist) && dist < 220 ? 'near' : distant ? 'far' : 'mid'
      }
      return {
        id: player.id,
        name: player.name || fallback + ' #' + (player.id + 1),
        role: Number.isInteger(player.role) && player.role >= 0 && player.role <= 2 ? player.role : 0,
        isMe,
        teamTone: isMe ? 'self' : state.pvp ? 'pvp' : 'ally',
        muted: (!isMe && distant) || dead,
        tag,
        tagTone,
        country,
        flag,
        regionTitle,
        ping,
        pingText: ping != null ? formatPing(ping, false) : '',
        pingTone: pTone
      }
    })
  } else {
    const humans = state.players.filter(p => p && !p.vacant && !p.bot)
    total = humans.length
    humans.sort((a, b) => {
      const aMe = a.id === me.id
      const bMe = b.id === me.id
      if (aMe !== bMe) return aMe ? -1 : 1
      const aAlly = a.team === me.team
      const bAlly = b.team === me.team
      if (aAlly !== bAlly) return aAlly ? -1 : 1
      const kDiff = (b.kills ?? 0) - (a.kills ?? 0)
      if (kDiff !== 0) return kDiff
      return a.id - b.id
    })
    const shown = maxRows > 0 ? humans.slice(0, maxRows) : []
    rows = shown.map(p => {
      const isMe = p.id === me.id
      const dead = p.hp <= 0
      const ping = resolvePlayerPing(p, state, isMe)
      const region = resolvePlayerRegion(p, state, room, isMe, lang)
      return {
        id: p.id,
        name: p.name || fallback + ' #' + (p.id + 1),
        role: Number.isInteger(p.role) && p.role >= 0 && p.role <= 2 ? p.role : 0,
        isMe,
        teamTone: isMe ? 'self' : p.team === me.team ? 'ally' : 'rival',
        muted: dead,
        tag: dead ? 'KO' : isMe ? you : (p.kills ?? 0) + '/' + (p.deaths ?? 0),
        tagTone: dead ? 'ko' : isMe ? 'self' : p.team === me.team ? 'near' : 'rival',
        country: region.code,
        flag: region.flag,
        regionTitle: region.title,
        ping,
        pingText: ping != null ? formatPing(ping, false) : '',
        pingTone: pingTone(ping, false)
      }
    })
  }
  const hidden = maxRows > 0 ? Math.max(0, total - rows.length) : total
  const header = zh ? `房間 ${total} 人` : `${total} IN ROOM`
  let footer = ''
  if (maxRows > 0) {
    if (hidden > 0) {
      footer = touch
        ? (zh ? `另有 ${hidden} 人` : `+${hidden} more`)
        : (zh ? `另有 ${hidden} 人 · TAB` : `+${hidden} more · TAB`)
    } else if (total <= 1) {
      footer = zh ? '已連線 · 等待機師加入' : 'Live · Waiting for pilots'
    }
  }
  const footerTone = hidden > 0 ? 'more' : 'wait'
  return {total, rows, hidden, header, footer, footerTone, pvp: !!state.pvp}
}

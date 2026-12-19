import {isPublicRoom, isFollow} from './network-admission.mjs'
import {roomMode, modeName} from './battle-modes.mjs'
import {routeLabels} from './network-location.mjs'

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

export function formatRoomMeta(state, room, lang = 'en') {
  const t = (en, zh) => (lang === 'zh-HK' ? zh : en)
  const rawRoom = room?.room || ''
  const follow = isFollow(rawRoom)
  const pub = isPublicRoom(rawRoom) || follow
  const title = modeName(roomMode(rawRoom), t)
  const kind = state?.flight
    ? (pub ? t('Public world', '公開世界') : t('Friend room', '朋友房'))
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

export function collectRoomRoster(state, me, maxRows = 24) {
  const active = state.players.filter(p => p && !p.vacant)
  const total = state.activeCount ?? active.length
  const pvp = !!state.pvp
  const entries = active.map(p => {
    const isMe = p.id === me.id
    const distant = !isMe && !!p.distant
    const dist = isMe ? 0 : distant ? Infinity : Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z) * 5
    const alt = distant ? null : Math.max(0, Math.round(5 * (p.y + 3)))
    return {player: p, isMe, distant, dist, alt}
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

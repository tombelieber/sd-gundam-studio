import styles from './scoreboard.css'
import {shouldShowStandings, formatRoomMeta, formatDistance, collectRoomRoster} from './room-roster.mjs'

const stats = ['kills', 'deaths', 'assists', 'damage', 'healing']
const language = {
  en: {
    teams: ['Your team', 'Rivals'], you: 'You', far: 'Far', pilotFallback: 'Pilot',
    live: 'Zone control', clash: 'Kowloon Clash', unit: ' KO', overtime: 'Overtime',
    roles: ['Striker', 'Vanguard', 'Medic'], winning: 'Winner', draw: 'Draw', owner: 'Holding', contest: 'Contested',
    labels: ['Pilot', 'K', 'D', 'A', 'DMG', 'HEAL'],
    full: ['Pilot', 'Kills', 'Deaths', 'Assists', 'Damage dealt', 'Healing'],
    rosterTitle: 'Room roster',
    peacefulSub: 'Peaceful · No player damage',
    pvpSub: 'Free-for-all PvP',
    peacefulLabels: ['Pilot', 'Range', 'Alt'],
    peacefulFull: ['Pilot', 'Distance', 'Altitude'],
    pvpLabels: ['Pilot', 'K', 'D', 'DMG', 'Range'],
    pvpFull: ['Pilot', 'Kills', 'Deaths', 'Damage dealt', 'Distance'],
    more: n => `+ ${n} more pilots across Victoria Harbour`
  },
  'zh-HK': {
    teams: ['我方', '敵方'], you: '你', far: '遠處', pilotFallback: '機師',
    live: '據點爭奪', clash: '九龍激戰', unit: ' 擊破', overtime: '加時',
    roles: ['突擊', '防衛', '支援'], winning: '勝方', draw: '和局', owner: '佔領中', contest: '爭奪中',
    labels: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療'],
    full: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療'],
    rosterTitle: '房間機師列表',
    peacefulSub: '和平飛行 · 互不傷害',
    pvpSub: '自由對戰',
    peacefulLabels: ['機師', '距離', '高度'],
    peacefulFull: ['機師', '距離', '高度'],
    pvpLabels: ['機師', '擊破', '陣亡', '傷害', '距離'],
    pvpFull: ['機師', '擊破', '陣亡', '傷害', '距離'],
    more: n => `另外 ${n} 位機師位於維港遠處`
  }
}

function write(node, value) {
  const text = String(value)
  if (node.textContent !== text) node.textContent = text
}

function append(parent, tag, cls, text) {
  const el = document.createElement(tag)
  if (cls) el.className = 'stand-' + cls
  if (text != null) write(el, text)
  parent.append(el)
  return el
}

function renderPills(container, meta, includeOccupancy = true) {
  container.replaceChildren()
  const items = [
    meta.code ? meta.kind + ' · ' + meta.code : meta.kind,
    meta.route,
    includeOccupancy ? meta.pilots + ' / ' + meta.cap : '',
    meta.ping
  ].filter(Boolean)
  for (const label of items) append(container, 'span', 'pill', label)
}

function appendRoleBadge(parent) {
  const badge = append(parent, 'span', 'role-badge')
  const role = append(badge, 'span', 'role')
  role.setAttribute('role', 'img')
  return role
}

function row(body, copy) {
  const tr = append(body, 'tr')
  const pilot = append(append(tr, 'th'), 'div', 'pilot')
  pilot.parentElement.scope = 'row'
  const role = appendRoleBadge(pilot)
  const name = append(pilot, 'bdi', 'name')
  const tag = append(pilot, 'span', 'tag')
  const cells = stats.map(() => append(tr, 'td'))
  return (player, id, final) => {
    const mine = player.id === id
    tr.classList.toggle('stand-me', mine)
    tr.classList.toggle('stand-out', !final && player.hp <= 0)
    if (role.title !== copy.roles[player.role]) {
      role.dataset.role = player.role
      role.title = copy.roles[player.role]
      role.setAttribute('aria-label', role.title)
    }
    write(name, player.name)
    write(tag, mine ? copy.you : player.bot ? 'AI' : '')
    for (let i = 0; i < cells.length; i++) write(cells[i], player[stats[i]])
  }
}

function squad(parent, copy, side) {
  const team = append(parent, 'div', side ? 'rivals' : 'allies')
  const cap = append(team, 'div', 'banner')
  append(cap, 'strong', '', copy.teams[side])
  const status = append(cap, 'span', 'status')
  const score = append(cap, 'span', 'score')
  const bar = append(team, 'div', 'meter')
  const fill = append(bar, 'div')
  const table = append(team, 'table', 'table')
  table.setAttribute('aria-label', copy.teams[side])
  const header = append(append(table, 'thead'), 'tr')
  copy.labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.setAttribute('aria-label', copy.full[index])
  })
  const body = append(table, 'tbody')
  const rows = new Map()
  return (state, me, final) => {
    const index = side ? 1 - me.team : me.team
    const points = state.score[index]
    const result = state.winner === -1 ? copy.draw : state.winner === index ? copy.winning : ''
    write(status, final ? result : state.owner === index ? copy.owner : '')
    // Preserve 99% until the server actually awards the last point.
    const precision = final ? 100 : 1
    const shown = Math.floor(points * precision + 1e-8) / precision
    const text = state.clash ? shown + copy.unit : shown + '%'
    if (score.textContent !== text) {
      write(score, text)
      fill.style.transform = 'scaleX(' + (state.clash ? 1 : shown / 100) + ')'
    }
    // Stable seat order prevents a kill or a bot handoff moving a row under the eye.
    for (const player of state.players) {
      if (player.team !== index) continue
      if (!rows.has(player.id)) rows.set(player.id, row(body, copy))
      rows.get(player.id)(player, me.id, final)
    }
  }
}

function createRoomView(root, copy, lang, pvp) {
  const zh = lang === 'zh-HK'
  const panel = append(root, 'div', 'panel')
  panel.lang = lang
  const titleBar = append(panel, 'div', 'live-title stand-room-bar')
  const titleGroup = append(titleBar, 'span', 'room-heading')
  const beacon = append(titleGroup, 'span', 'beacon')
  beacon.setAttribute('aria-hidden', 'true')
  const titleText = append(titleGroup, 'span', 'room-title')
  const pills = append(titleBar, 'span', 'room-pills')

  const card = append(panel, 'div', pvp ? 'room stand-room-pvp' : 'room')
  const cap = append(card, 'div', 'banner')
  append(cap, 'strong', '', copy.rosterTitle)
  append(cap, 'span', 'status', pvp ? copy.pvpSub : copy.peacefulSub)
  const count = append(cap, 'span', 'score')
  const countNow = document.createElement('em')
  const countCap = document.createElement('small')
  count.append(countNow, countCap)
  append(append(card, 'div', 'meter'), 'div').style.transform = 'scaleX(1)'

  const scroll = append(card, 'div', 'room-scroll')
  const table = append(scroll, 'table', 'table stand-room-table')
  table.setAttribute('aria-label', copy.rosterTitle)
  const labels = pvp ? copy.pvpLabels : copy.peacefulLabels
  const full = pvp ? copy.pvpFull : copy.peacefulFull
  const header = append(append(table, 'thead'), 'tr')
  labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.setAttribute('aria-label', full[index])
  })
  const body = append(table, 'tbody')
  const more = append(card, 'div', 'room-more')
  more.hidden = true

  return (state, me, room) => {
    const meta = formatRoomMeta(state, room, lang)
    write(titleText, meta.title)
    renderPills(pills, meta, false)
    write(countNow, meta.pilots)
    write(countCap, '/ ' + meta.cap)
    const {rows, hidden} = collectRoomRoster(state, me, 24)
    const frag = document.createDocumentFragment()
    for (const entry of rows) {
      const {player, isMe, distant, dist, alt} = entry
      const tr = document.createElement('tr')
      if (isMe) tr.className = 'stand-me'
      else if (distant) tr.className = 'stand-out'
      else if (pvp && player.hp <= 0) tr.className = 'stand-out'
      const th = append(tr, 'th')
      th.scope = 'row'
      const pilot = append(th, 'div', 'pilot')
      const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
      const role = appendRoleBadge(pilot)
      role.dataset.role = roleIndex
      role.title = copy.roles[roleIndex]
      role.setAttribute('aria-label', role.title)
      append(pilot, 'bdi', 'name', player.name || copy.pilotFallback + ' #' + (player.id + 1))
      const tagText = isMe ? copy.you : distant ? copy.far : ''
      if (tagText) append(pilot, 'span', distant ? 'tag stand-tag-far' : 'tag', tagText)
      const rangeText = isMe ? '—' : formatDistance(dist, zh)
      if (pvp) {
        append(tr, 'td', '', player.kills ?? 0)
        append(tr, 'td', '', player.deaths ?? 0)
        append(tr, 'td', '', player.damage ?? 0)
        append(tr, 'td', '', rangeText)
      } else {
        append(tr, 'td', '', rangeText)
        append(tr, 'td', '', alt == null ? '—' : alt + ' m')
      }
      frag.append(tr)
    }
    body.replaceChildren(frag)
    if (hidden > 0) {
      write(more, copy.more(hidden))
      more.hidden = false
    } else {
      more.hidden = true
    }
  }
}

export function scoreboard(root, lang = 'en') {
  const copy = language[lang] || language.en
  const style = append(document.head, 'style', '', styles)
  root.classList.add('stand-root')
  root.hidden = true
  let panel, mode, pills, clock, squads, roomUpdate, team, layoutKind = '', lastRender = 0

  function show(state, me, final = false, room = null) {
    if (!shouldShowStandings(state, me, room)) return hide()
    const isFlightRoom = !!(state.flight && room?.online)
    const nextKind = isFlightRoom ? (state.pvp ? 'room-pvp' : 'room-peaceful') : 'teams'
    const now = performance.now()
    const opening = root.hidden
    if (!opening && isFlightRoom && nextKind === layoutKind && now - lastRender < 200) return

    if (nextKind !== layoutKind || (!isFlightRoom && (!panel || team !== me.team))) {
      root.replaceChildren()
      layoutKind = nextKind
      if (isFlightRoom) {
        team = undefined
        roomUpdate = createRoomView(root, copy, lang, !!state.pvp)
        panel = root.firstElementChild
      } else {
        roomUpdate = null
        team = me.team
        panel = append(root, 'div', 'panel')
        panel.lang = lang
        const title = append(panel, 'div', 'live-title')
        mode = append(title, 'span')
        pills = append(title, 'span', 'room-pills')
        pills.hidden = true
        clock = append(title, 'span')
        const teams = append(panel, 'div', 'teams')
        squads = [0, 1].map(side => squad(teams, copy, side))
      }
    }

    if (isFlightRoom) {
      roomUpdate(state, me, room)
      lastRender = now
    } else {
      write(mode, state.clash ? copy.clash : state.contested ? copy.contest : copy.live)
      if (room?.online && !final) {
        renderPills(pills, formatRoomMeta(state, room, lang))
        pills.hidden = false
      } else {
        pills.hidden = true
      }
      const secs = Math.ceil(state.remaining)
      write(clock, state.overtime ? copy.overtime : Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'))
      for (const update of squads) update(state, me, final)
    }

    root.classList.toggle('stand-live', !final)
    if (root.hidden) root.hidden = false
  }

  function hide() {
    lastRender = 0
    if (!root.hidden) root.hidden = true
  }

  function dispose() {
    style.remove()
    root.replaceChildren()
    root.classList.remove('stand-root', 'stand-live')
    layoutKind = ''
    lastRender = 0
    hide()
  }

  return { show, hide, dispose }
}

import styles from './scoreboard.css'
import {
  shouldShowStandings,
  formatRoomMeta,
  formatDistance,
  collectRoomRoster,
  resolvePlayerPing,
  resolvePlayerRegion
} from './room-roster.mjs'
import {pingTone, formatPing, pingBars} from './country-flag.mjs'

const stats = ['kills', 'deaths', 'assists', 'damage', 'healing']
const teamStatKeys = ['pilot', 'k', 'd', 'a', 'dmg', 'heal', 'ping']
const pvpStatKeys = ['pilot', 'k', 'd', 'dmg', 'range', 'ping']
const peacefulStatKeys = ['pilot', 'range', 'alt', 'ping']
const language = {
  en: {
    teams: ['Your team', 'Rivals'], you: 'You', far: 'Far', pilotFallback: 'Pilot',
    live: 'Zone control', clash: 'Kowloon Clash', unit: ' KO', overtime: 'Overtime',
    roles: ['Striker', 'Vanguard', 'Medic'], winning: 'Winner', draw: 'Draw', owner: 'Holding', contest: 'Contested',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '+' + d + ' Lead', trail: d => '-' + d + ' Trail', tied: 'Tied',
    labels: ['Pilot', 'K', 'D', 'A', 'DMG', 'HEAL', 'PING'],
    full: ['Pilot', 'Kills', 'Deaths', 'Assists', 'Damage dealt', 'Healing', 'Ping (ms)'],
    rosterTitle: 'Room roster',
    peacefulSub: '🕊 Peaceful Sightseeing Only · No PvP Damage',
    pvpSub: '⚔ Open World PvP · Combat ON · 3.5s Respawn',
    peacefulLabels: ['Pilot', 'Range', 'Alt', 'PING'],
    peacefulFull: ['Pilot', 'Distance', 'Altitude', 'Ping (ms)'],
    pvpLabels: ['Pilot', 'K', 'D', 'DMG', 'Range', 'PING'],
    pvpFull: ['Pilot', 'Kills', 'Deaths', 'Damage dealt', 'Distance', 'Ping (ms)'],
    more: n => `+ ${n} more pilots across Victoria Harbour`,
    invite: 'Copy Invite',
    copied: 'Copied!'
  },
  'zh-HK': {
    teams: ['我方', '敵方'], you: '你', far: '遠處', pilotFallback: '機師',
    live: '據點爭奪', clash: '九龍激戰', unit: ' 擊破', overtime: '加時',
    roles: ['突擊', '防衛', '支援'], winning: '勝方', draw: '和局', owner: '佔領中', contest: '爭奪中',
    ko: 'KO', ace: '#1', mvp: '★',
    lead: d => '領先 +' + d, trail: d => '落後 -' + d, tied: '平手',
    labels: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲'],
    full: ['機師', '擊破', '陣亡', '助攻', '傷害', '治療', '延遲 (ms)'],
    rosterTitle: '房間機師列表',
    peacefulSub: '🕊 純遊覽飛行模式 · 不可互相傷害',
    pvpSub: '⚔ 百人自由混戰 PvP · 可互相攻擊 · 3.5 秒重生',
    peacefulLabels: ['機師', '距離', '高度', '延遲'],
    peacefulFull: ['機師', '距離', '高度', '延遲 (ms)'],
    pvpLabels: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲'],
    pvpFull: ['機師', '擊破', '陣亡', '傷害', '距離', '延遲 (ms)'],
    more: n => `另外 ${n} 位機師位於維港遠處`,
    invite: '複製邀請',
    copied: '已複製！'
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

function pingTier(rtt, label) {
  const ms = Number.isFinite(rtt) ? rtt : Number.parseFloat(label)
  if (!Number.isFinite(ms)) return ''
  return ms < 60 ? 'good' : ms <= 130 ? 'mid' : 'high'
}

function renderPills(container, meta, includeOccupancy = true, rtt = NaN) {
  container.replaceChildren()
  const items = [
    {label: meta.code ? meta.kind + ' · ' + meta.code : meta.kind, ping: false},
    {label: meta.route, ping: false},
    {label: includeOccupancy ? meta.pilots + ' / ' + meta.cap : '', ping: false},
    {label: meta.ping, ping: true}
  ].filter(item => item.label)
  for (const item of items) {
    const el = append(container, 'span', item.ping ? 'pill stand-pill-ping' : 'pill', item.label)
    if (item.ping) {
      const tier = pingTier(rtt, item.label)
      if (tier) el.dataset.tier = tier
    }
  }
}

function appendRoleBadge(parent) {
  const badge = append(parent, 'span', 'role-badge')
  const role = append(badge, 'span', 'role')
  role.setAttribute('role', 'img')
  return {badge, role}
}

function appendFlagSpan(parent) {
  const flag = append(parent, 'span', 'flag')
  flag.setAttribute('role', 'img')
  return flag
}

function updateFlagSpan(node, region) {
  write(node, region.flag || '')
  if (region.title) {
    if (node.title !== region.title) node.title = region.title
    node.setAttribute('aria-label', region.title)
  } else {
    if (node.title) node.title = ''
    node.removeAttribute('aria-label')
  }
  if (region.code) node.dataset.code = region.code
  else delete node.dataset.code
  node.classList.toggle('stand-flag-bot', Boolean(region.isBot && !region.code))
}

function createPingCell(tr) {
  const td = append(tr, 'td', 'stat-ping')
  const wrap = append(td, 'span', 'ping-wrap')
  const bars = append(wrap, 'span', 'ping-bars')
  bars.setAttribute('aria-hidden', 'true')
  const b1 = document.createElement('i')
  const b2 = document.createElement('i')
  const b3 = document.createElement('i')
  bars.append(b1, b2, b3)
  const val = append(wrap, 'span', 'ping-ms')
  return {td, bars, b1, b2, b3, val}
}

function updatePingCell(pingCell, pingMs, isBot) {
  const tone = pingTone(pingMs, isBot)
  const text = formatPing(pingMs, isBot)
  const level = pingBars(pingMs, isBot)
  pingCell.td.dataset.pingTone = tone
  pingCell.td.dataset.bars = String(level)
  write(pingCell.val, text)
  const showBars = tone === 'good' || tone === 'warn' || tone === 'bad'
  pingCell.bars.hidden = !showBars
  if (showBars) {
    pingCell.b1.classList.toggle('is-lit', level >= 1)
    pingCell.b2.classList.toggle('is-lit', level >= 2)
    pingCell.b3.classList.toggle('is-lit', level >= 3)
  }
}

function proxLevel(isMe, dist) {
  if (isMe) return 'self'
  if (!Number.isFinite(dist)) return 'far'
  return dist < 150 ? 'near' : dist <= 400 ? 'mid' : 'far'
}

function row(body, copy, lang) {
  const tr = append(body, 'tr')
  const pilot = append(append(tr, 'th'), 'div', 'pilot')
  pilot.parentElement.scope = 'row'
  const {badge, role} = appendRoleBadge(pilot)
  const flag = appendFlagSpan(pilot)
  const name = append(pilot, 'bdi', 'name')
  const tag = append(pilot, 'span', 'tag')
  const stateTag = append(pilot, 'span', 'tag')
  const statClasses = ['stat-k', 'stat-d', 'stat-a', 'stat-dmg', 'stat-heal']
  const cells = stats.map((_, i) => append(tr, 'td', statClasses[i]))
  const pingCell = createPingCell(tr)
  return (player, id, final, summary, state, room) => {
    const mine = player.id === id
    const dead = !final && player.hp <= 0
    tr.classList.toggle('stand-me', mine)
    tr.classList.toggle('stand-out', dead)
    const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
    if (role.title !== copy.roles[roleIndex]) {
      badge.dataset.role = roleIndex
      role.dataset.role = roleIndex
      role.title = copy.roles[roleIndex]
      role.setAttribute('aria-label', role.title)
    }
    const region = resolvePlayerRegion(player, state, room, mine, lang)
    updateFlagSpan(flag, region)
    write(name, player.name || copy.pilotFallback + ' #' + (player.id + 1))
    write(tag, mine ? copy.you : player.bot ? 'AI' : '')
    tag.classList.toggle('stand-tag-you', mine)
    if (dead) {
      write(stateTag, copy.ko)
      stateTag.className = 'stand-tag stand-tag-ko'
    } else if (player.id === summary.mvpId && summary.maxKills > 0) {
      write(stateTag, copy.mvp)
      stateTag.className = 'stand-tag stand-tag-ace'
    } else {
      write(stateTag, '')
      stateTag.className = 'stand-tag'
    }
    for (let i = 0; i < cells.length; i++) {
      const value = player[stats[i]] ?? 0
      const cell = cells[i]
      write(cell, value)
      if (i === 0) {
        cell.classList.toggle('stand-top', summary.maxKills > 0 && value === summary.maxKills)
        cell.classList.toggle('stand-zero', value === 0)
      } else if (i === 1) {
        cell.classList.toggle('stand-zero-good', value === 0)
      } else if (i === 2) {
        cell.classList.toggle('stand-zero', value === 0)
      } else if (i === 3) {
        const has = value > 0 && summary.maxDmg > 0
        cell.classList.toggle('stand-has-bar', has)
        cell.classList.toggle('stand-top', summary.maxDmg > 0 && value === summary.maxDmg)
        cell.classList.toggle('stand-zero', value === 0)
        cell.style.setProperty('--pct', has ? (value / summary.maxDmg).toFixed(3) : '0')
      } else if (i === 4) {
        const has = value > 0 && summary.maxHeal > 0
        cell.classList.toggle('stand-has-bar', has)
        cell.classList.toggle('stand-zero', value === 0)
        cell.style.setProperty('--pct', has ? (value / summary.maxHeal).toFixed(3) : '0')
      }
    }
    const pingMs = resolvePlayerPing(player, state, mine)
    updatePingCell(pingCell, pingMs, !!player.bot)
  }
}

function squad(parent, copy, side, lang) {
  const team = append(parent, 'div', side ? 'rivals' : 'allies')
  const cap = append(team, 'div', 'banner')
  append(cap, 'strong', '', copy.teams[side])
  const status = append(cap, 'span', 'status')
  const score = append(cap, 'span', 'score')
  const bar = append(team, 'div', 'meter')
  const fill = append(bar, 'div')
  const table = append(team, 'table', 'table stand-team-table')
  table.setAttribute('aria-label', copy.teams[side])
  const header = append(append(table, 'thead'), 'tr')
  copy.labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.dataset.stat = teamStatKeys[index]
    th.setAttribute('aria-label', copy.full[index])
  })
  const body = append(table, 'tbody')
  const rows = new Map()
  return (state, me, final, room) => {
    const index = side ? 1 - me.team : me.team
    const points = state.score[index]
    const otherPoints = state.score[1 - index]
    const result = state.winner === -1 ? copy.draw : state.winner === index ? copy.winning : ''
    if (final) {
      write(status, result)
      delete status.dataset.mood
    } else if (state.clash) {
      const diff = points - otherPoints
      write(status, diff > 0 ? copy.lead(diff) : diff < 0 ? copy.trail(-diff) : copy.tied)
      status.dataset.mood = diff > 0 ? 'lead' : diff < 0 ? 'trail' : 'tied'
    } else {
      write(status, state.owner === index ? copy.owner : '')
      delete status.dataset.mood
    }
    // Preserve 99% until the server actually awards the last point.
    const precision = final ? 100 : 1
    const shown = Math.floor(points * precision + 1e-8) / precision
    const text = state.clash ? shown + copy.unit : shown + '%'
    if (score.textContent !== text) write(score, text)
    if (state.clash) {
      const total = state.score[0] + state.score[1]
      fill.style.transform = 'scaleX(' + (total > 0 ? Math.max(0.05, shown / total) : 0.5).toFixed(3) + ')'
    } else {
      fill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, shown / 100)).toFixed(3) + ')'
    }
    let maxKills = 0, maxDmg = 0, maxHeal = 0, mvpId = -1, mvpScore = 0
    const members = []
    for (const player of state.players) {
      if (player.team !== index) continue
      members.push(player)
      const k = player.kills ?? 0
      const a = player.assists ?? 0
      const d = player.damage ?? 0
      const h = player.healing ?? 0
      if (k > maxKills) maxKills = k
      if (d > maxDmg) maxDmg = d
      if (h > maxHeal) maxHeal = h
      const composite = k * 250 + a * 90 + d * 0.25 + h * 0.25
      if (composite > mvpScore) {
        mvpScore = composite
        mvpId = player.id
      }
    }
    const summary = {maxKills, maxDmg, maxHeal, mvpId}
    // Stable seat order prevents a kill or a bot handoff moving a row under the eye.
    for (const player of members) {
      if (!rows.has(player.id)) rows.set(player.id, row(body, copy, lang))
      rows.get(player.id)(player, me.id, final, summary, state, room)
    }
  }
}

function createInvitePill(parent, copy, onInvite) {
  if (!onInvite) return null
  const btn = append(parent, 'button', 'invite-btn', copy.invite)
  btn.type = 'button'
  btn.setAttribute('aria-label', copy.invite)
  let timer = null
  btn.addEventListener('pointerdown', e => e.stopPropagation())
  btn.addEventListener('click', async e => {
    e.stopPropagation()
    const res = await onInvite()
    if (res?.ok && btn.isConnected) {
      write(btn, copy.copied)
      btn.classList.add('is-copied')
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!btn.isConnected) return
        write(btn, copy.invite)
        btn.classList.remove('is-copied')
      }, 1800)
    }
  })
  return btn
}

function createRoomView(root, copy, lang, pvp, onInvite) {
  const zh = lang === 'zh-HK'
  const panel = append(root, 'div', 'panel')
  panel.lang = lang
  const titleBar = append(panel, 'div', 'live-title stand-room-bar')
  const titleGroup = append(titleBar, 'span', 'room-heading')
  const beacon = append(titleGroup, 'span', 'beacon')
  beacon.setAttribute('aria-hidden', 'true')
  const titleText = append(titleGroup, 'span', 'room-title')
  const pills = append(titleBar, 'span', 'room-pills')
  createInvitePill(titleBar, copy, onInvite)

  const card = append(panel, 'div', pvp ? 'room stand-room-pvp' : 'room')
  const cap = append(card, 'div', 'banner')
  append(cap, 'strong', '', copy.rosterTitle)
  append(cap, 'span', 'status', pvp ? copy.pvpSub : copy.peacefulSub)
  const count = append(cap, 'span', 'score')
  const countNow = document.createElement('em')
  const countCap = document.createElement('small')
  count.append(countNow, countCap)
  const meterFill = append(append(card, 'div', 'meter'), 'div')

  const scroll = append(card, 'div', 'room-scroll')
  const table = append(scroll, 'table', 'table stand-room-table')
  table.setAttribute('aria-label', copy.rosterTitle)
  const labels = pvp ? copy.pvpLabels : copy.peacefulLabels
  const full = pvp ? copy.pvpFull : copy.peacefulFull
  const keys = pvp ? pvpStatKeys : peacefulStatKeys
  const header = append(append(table, 'thead'), 'tr')
  labels.forEach((label, index) => {
    const th = append(header, 'th', '', label)
    th.scope = 'col'
    th.dataset.stat = keys[index]
    th.setAttribute('aria-label', full[index])
  })
  const body = append(table, 'tbody')
  const more = append(card, 'div', 'room-more')
  more.hidden = true

  return (state, me, room) => {
    const meta = formatRoomMeta(state, room, lang)
    write(titleText, meta.title)
    renderPills(pills, meta, false, state.rtt)
    write(countNow, meta.pilots)
    write(countCap, '/ ' + meta.cap)
    const occRatio = Math.max(0.03, Math.min(1, meta.pilots / Math.max(1, meta.cap)))
    meterFill.style.transform = 'scaleX(' + occRatio.toFixed(3) + ')'
    const {rows, hidden} = collectRoomRoster(state, me, 24, room, lang)
    let topKills = 0, maxDmg = 0, aceId = -1, aceDmg = -1, maxAlt = 120
    for (const entry of rows) {
      const p = entry.player
      if (pvp) {
        const k = p.kills ?? 0
        const d = p.damage ?? 0
        if (k > topKills || (k === topKills && k > 0 && d > aceDmg)) {
          topKills = k
          aceDmg = d
          aceId = p.id
        }
        if (d > maxDmg) maxDmg = d
      } else if (entry.alt != null && entry.alt > maxAlt) {
        maxAlt = entry.alt
      }
    }
    const frag = document.createDocumentFragment()
    for (const entry of rows) {
      const {player, isMe, distant, dist, alt, ping, country, flag, regionTitle} = entry
      const dead = pvp && player.hp <= 0
      const tr = document.createElement('tr')
      if (isMe) tr.className = 'stand-me'
      else if (distant || dead) tr.className = 'stand-out'
      const th = append(tr, 'th')
      th.scope = 'row'
      const pilot = append(th, 'div', 'pilot')
      const roleIndex = Number.isInteger(player.role) && player.role >= 0 && player.role < copy.roles.length ? player.role : 0
      const {badge, role} = appendRoleBadge(pilot)
      badge.dataset.role = roleIndex
      role.dataset.role = roleIndex
      role.title = copy.roles[roleIndex]
      role.setAttribute('aria-label', role.title)
      const flagSpan = appendFlagSpan(pilot)
      updateFlagSpan(flagSpan, {code: country, flag, title: regionTitle, isBot: !!player.bot})
      append(pilot, 'bdi', 'name', player.name || copy.pilotFallback + ' #' + (player.id + 1))
      if (isMe) append(pilot, 'span', 'tag stand-tag-you', copy.you)
      else if (distant) append(pilot, 'span', 'tag stand-tag-far', copy.far)
      if (pvp) {
        if (dead) append(pilot, 'span', 'tag stand-tag-ko', copy.ko)
        else if (topKills > 0 && player.id === aceId) append(pilot, 'span', 'tag stand-tag-ace', copy.ace)
      }
      const rangeText = isMe ? '—' : formatDistance(dist, zh)
      if (pvp) {
        const k = player.kills ?? 0
        const d = player.deaths ?? 0
        const dmg = player.damage ?? 0
        const kCell = append(tr, 'td', 'stat-k', k)
        if (topKills > 0 && k === topKills) kCell.classList.add('stand-top')
        if (k === 0) kCell.classList.add('stand-zero')
        const dCell = append(tr, 'td', 'stat-d', d)
        if (d === 0) dCell.classList.add('stand-zero-good')
        const dmgCell = append(tr, 'td', 'stat-dmg', dmg)
        if (dmg > 0 && maxDmg > 0) {
          dmgCell.classList.add('stand-has-bar')
          dmgCell.style.setProperty('--pct', (dmg / maxDmg).toFixed(3))
          if (dmg === maxDmg) dmgCell.classList.add('stand-top')
        } else {
          dmgCell.classList.add('stand-zero')
        }
        const rangeCell = append(tr, 'td', 'stat-range', rangeText)
        rangeCell.dataset.prox = proxLevel(isMe, dist)
      } else {
        const rangeCell = append(tr, 'td', 'stat-range', rangeText)
        rangeCell.dataset.prox = proxLevel(isMe, dist)
        const altCell = append(tr, 'td', 'stat-alt')
        if (alt == null) {
          write(altCell, '—')
          altCell.classList.add('stand-zero')
        } else {
          const val = document.createElement('span')
          val.textContent = String(alt)
          const unit = document.createElement('small')
          unit.textContent = ' m'
          altCell.append(val, unit)
          if (alt > 0) {
            altCell.classList.add('stand-has-bar')
            altCell.style.setProperty('--pct', Math.min(1, alt / maxAlt).toFixed(3))
          }
        }
      }
      const pingCell = createPingCell(tr)
      updatePingCell(pingCell, ping, !!player.bot)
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

export function scoreboard(root, lang = 'en', {onInvite} = {}) {
  const copy = language[lang] || language.en
  const style = append(document.head, 'style', '', styles)
  root.classList.add('stand-root')
  root.hidden = true
  let panel, mode, pills, inviteBtn, clock, squads, roomUpdate, team, layoutKind = '', lastRender = 0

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
        inviteBtn = null
        roomUpdate = createRoomView(root, copy, lang, !!state.pvp, onInvite)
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
        inviteBtn = createInvitePill(title, copy, onInvite)
        if (inviteBtn) inviteBtn.hidden = true
        clock = append(title, 'span')
        const teams = append(panel, 'div', 'teams')
        squads = [0, 1].map(side => squad(teams, copy, side, lang))
      }
    }

    if (isFlightRoom) {
      roomUpdate(state, me, room)
      lastRender = now
    } else {
      write(mode, state.clash ? copy.clash : state.contested ? copy.contest : copy.live)
      if (room?.online && !final) {
        renderPills(pills, formatRoomMeta(state, room, lang), true, state.rtt)
        pills.hidden = false
        if (inviteBtn) inviteBtn.hidden = false
      } else {
        pills.hidden = true
        if (inviteBtn) inviteBtn.hidden = true
      }
      const secs = Math.ceil(state.remaining)
      write(clock, state.overtime ? copy.overtime : Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0'))
      for (const update of squads) update(state, me, final, room)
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

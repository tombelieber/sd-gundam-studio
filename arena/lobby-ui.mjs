import {modeName} from './battle-modes.mjs'

const REGIONS = ['apac', 'wnam', 'enam', 'weur']

function regionLabel(region, t) {
  switch (region) {
    case 'apac': return t('APAC · Hong Kong / Asia', 'APAC · 香港 / 亞太')
    case 'wnam': return t('WNAM · US West', 'WNAM · 北美西部')
    case 'enam': return t('ENAM · US East', 'ENAM · 北美東部')
    case 'weur': return t('WEUR · Europe', 'WEUR · 歐洲')
    default: return String(region || 'APAC').toUpperCase()
  }
}

function regionShort(region) {
  return String(region || 'apac').toUpperCase()
}

function formatClock(ts) {
  if (!Number.isFinite(ts) || ts <= 0) return '—'
  try {
    return new Date(ts).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false})
  } catch {
    return '—'
  }
}

function node(tag, props, text, ...children) {
  const el = document.createElement(tag)
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue
      if (k === 'className') el.className = v
      else if (k === 'dataset') Object.assign(el.dataset, v)
      else if (k.startsWith('on') && typeof v === 'function') el[k] = v
      else if (k === 'disabled' || k === 'hidden') el[k] = Boolean(v)
      else el.setAttribute(k, String(v))
    }
  }
  if (text != null && text !== '') el.textContent = String(text)
  if (children.length) el.append(...children.filter(Boolean))
  return el
}

export function roomModeTone(mode) {
  if (mode === 'pvp') return 'pvp'
  if (mode === 'flight') return 'flight'
  return 'match'
}

export function roomModePillText(mode, t) {
  if (mode === 'pvp') return t('⚔ PVP · COMBAT ON', '⚔ 自由混戰 PVP · 可互攻')
  if (mode === 'flight') return t('🕊 PEACEFUL · NO PVP', '🕊 遊覽飛行 · 純和平')
  if (mode === 'clash') return t('5V5 · KOWLOON CLASH', '5V5 · 九龍激戰')
  if (mode === 'relay') return t('5V5 · SKY RELAY', '5V5 · 維港接力')
  return t('5V5 · DECK CONTROL', '5V5 · 甲板搶點')
}

export function roomDisplayTitle(room, t) {
  const slot = Number.isInteger(room.slot) && room.slot >= 1 ? room.slot : 1
  if (room.mode === 'pvp') return t(`Victoria Harbour PvP #${slot}`, `維港百人混戰房 #${slot}`)
  if (room.mode === 'flight') return t(`Victoria Harbour Sightseeing #${slot}`, `維港遊覽飛行房 #${slot}`)
  return modeName(room.mode === 'clash' ? 'clash' : room.mode === 'relay', t) + ` #${slot}`
}

export async function fetchLobbyRooms(signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, {once: true})
  const timer = setTimeout(abort, 8000)
  try {
    const res = await fetch('/battle/rooms', {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    })
    if (!res.ok) return {ok: false, rooms: [], totalPlayers: 0, activeRooms: 0, updatedAt: Date.now()}
    const data = await res.json()
    if (!data || !Array.isArray(data.rooms)) {
      return {ok: false, rooms: [], totalPlayers: 0, activeRooms: 0, updatedAt: Date.now()}
    }
    return {ok: true, ...data}
  } catch {
    return {ok: false, rooms: [], totalPlayers: 0, activeRooms: 0, updatedAt: Date.now()}
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export function renderLobbyStrip(buttonEl, data, t) {
  if (!buttonEl) return
  const loading = !data
  const rooms = data?.rooms ?? []
  const activeRooms = Number(data?.activeRooms || 0)
  const totalPlayers = Number(data?.totalPlayers || 0)
  const pvpCap = data?.openWorldCap?.pvp?.hard || 100
  const hot = rooms[0] || null

  const beacon = node('span', {className: activeRooms > 0 ? 'lobby-dot is-live' : 'lobby-dot', 'aria-hidden': 'true'})
  const title = node('strong', {className: 'lobby-strip-title'}, t('Game Lobby', '遊戲大廳'))
  let summaryText
  if (loading) {
    summaryText = t('Checking live rooms…', '讀取在線房間…')
  } else if (activeRooms > 0) {
    summaryText = t(
      `${activeRooms} live room${activeRooms === 1 ? '' : 's'} · ${totalPlayers} online`,
      `${activeRooms} 個活躍房 · ${totalPlayers} 人在線`
    )
  } else {
    summaryText = t(`0 active · Room #1 ready (0/${pvpCap})`, `目前 0 房 · 1 號百人房就緒`)
  }
  const summary = node('span', {className: 'lobby-strip-meta'}, summaryText)

  let preview = null
  if (hot) {
    const tone = roomModeTone(hot.mode)
    const modeTag = hot.mode === 'pvp' ? t('⚔ PVP', '⚔ 混戰') : hot.mode === 'flight' ? t('🕊 PEACEFUL', '🕊 遊覽') : '5V5'
    preview = node(
      'span',
      {className: 'lobby-strip-pill', dataset: {tone}},
      `${modeTag} · ${regionShort(hot.region)} #${hot.slot} · ${hot.players}/${hot.hardCap}`
    )
  }

  const head = node('span', {className: 'lobby-strip-head'}, '', beacon, title, summary)
  const copy = node('span', {className: 'lobby-strip-copy'}, '', head, preview)
  const cue = node('span', {className: 'lobby-strip-cue', 'aria-hidden': 'true'}, t('Rooms ›', '選房 ›'))

  buttonEl.replaceChildren(copy, cue)
  buttonEl.setAttribute('aria-label', `${title.textContent} · ${summaryText}`)
}

export function mountLobbyPanel({
  body,
  signal,
  t,
  initialData = null,
  onData,
  onJoinRoom,
  onQuickJoin,
  onCreateOwn
}) {
  let state = initialData || {
    ok: false,
    rooms: [],
    totalPlayers: 0,
    activeRooms: 0,
    yourRegion: 'apac',
    openWorldCap: {pvp: {soft: 64, hard: 100}, flight: {soft: 64, hard: 100}},
    updatedAt: 0
  }
  let modeFilter = 'all'
  let regionFilter = 'all'
  let loading = !initialData

  const root = node('div', {className: 'lobby-wrap'})
  const statsBar = node('div', {className: 'lobby-stats'})
  const filterBar = node('div', {className: 'lobby-filters'})
  const noticeSlot = node('div', {className: 'lobby-notice', hidden: true})
  const listWrap = node('div', {className: 'lobby-list', role: 'list'})
  const footerBar = node('div', {className: 'lobby-footer'})
  root.append(statsBar, filterBar, noticeSlot, listWrap, footerBar)
  body.replaceChildren(root)

  async function refresh() {
    if (signal.aborted) return
    loading = true
    render()
    const fresh = await fetchLobbyRooms(signal)
    if (signal.aborted) return
    loading = false
    if (fresh.ok || !state.updatedAt) {
      state = fresh
      onData?.(fresh)
    }
    render()
  }

  function filteredRooms() {
    return (state.rooms || []).filter(r => {
      if (modeFilter === 'pvp' && r.mode !== 'pvp') return false
      if (modeFilter === 'flight' && r.mode !== 'flight') return false
      if (modeFilter === 'match' && (r.mode === 'pvp' || r.mode === 'flight')) return false
      if (regionFilter !== 'all' && r.region !== regionFilter) return false
      return true
    })
  }

  function render() {
    if (signal.aborted) return
    const rooms = filteredRooms()
    const totalRooms = Number(state.activeRooms || state.rooms?.length || 0)
    const totalPlayers = Number(state.totalPlayers || 0)
    const yourRegion = state.yourRegion || 'apac'
    const pvpCap = state.openWorldCap?.pvp?.hard || 100
    const flightCap = state.openWorldCap?.flight?.hard || 100

    // 1. Live telemetry strip (inspired by GM panel RoomsView)
    const liveDot = node('span', {className: totalRooms > 0 ? 'lobby-dot is-live' : 'lobby-dot', 'aria-hidden': 'true'})
    const countText = node(
      'span',
      {className: 'lobby-stat-main'},
      t(
        `${totalRooms} active room${totalRooms === 1 ? '' : 's'} · ${totalPlayers} pilot${totalPlayers === 1 ? '' : 's'} online`,
        `${totalRooms} 個活躍公開房 · ${totalPlayers} 位機師在線`
      )
    )
    const fillRule = node(
      'span',
      {className: 'lobby-rule-pill'},
      t('Fills Room #1 first', '1 號房滿先開新房')
    )
    const refreshBtn = node(
      'button',
      {
        type: 'button',
        id: 'lobbyRefresh',
        className: 'lobby-refresh-btn',
        'aria-busy': loading ? 'true' : 'false',
        disabled: loading,
        onclick: () => refresh()
      },
      t('Refresh', '刷新')
    )
    const updatedTag = node('span', {className: 'lobby-updated'}, formatClock(state.updatedAt))
    statsBar.replaceChildren(
      node('div', {className: 'lobby-stat-left'}, '', liveDot, countText, fillRule),
      node('div', {className: 'lobby-stat-right'}, '', updatedTag, refreshBtn)
    )

    // 2. Filter bar (Mode segmented control + Region select)
    const modeGroup = node('div', {className: 'lobby-seg', role: 'group', 'aria-label': t('Filter by mode', '按模式篩選')})
    const modeOpts = [
      ['all', t('All', '全部')],
      ['pvp', t('⚔ PvP', '⚔ 混戰 PvP')],
      ['flight', t('🕊 Peaceful', '🕊 遊覽飛行')],
      ['match', '5v5']
    ]
    for (const [key, label] of modeOpts) {
      const btn = node(
        'button',
        {
          type: 'button',
          className: 'lobby-seg-btn',
          'aria-pressed': String(modeFilter === key),
          dataset: {filter: key},
          onclick: () => {
            modeFilter = key
            render()
          }
        },
        label
      )
      modeGroup.append(btn)
    }

    const regionSelect = node('select', {
      id: 'lobbyRegionFilter',
      className: 'lobby-region-select',
      'aria-label': t('Filter by region', '按地區篩選'),
      onchange: e => {
        regionFilter = e.target.value
        render()
      }
    })
    regionSelect.append(node('option', {value: 'all'}, t('All regions', '所有地區')))
    for (const reg of REGIONS) {
      regionSelect.append(node('option', {value: reg}, regionLabel(reg, t)))
    }
    regionSelect.value = regionFilter
    filterBar.replaceChildren(modeGroup, regionSelect)

    // 3. Maintenance / pause banner if GM configured
    const notices = []
    if (state.maintenance?.enabled) {
      notices.push(state.maintenance.message || t('Servers are undergoing maintenance.', '伺服器維護中，暫時未能入房。'))
    } else {
      if (state.pauseMatchmaking) notices.push(t('Public matchmaking is temporarily paused.', '公開房配對暫時暫停。'))
      if (state.pausePvp) notices.push(t('PvP is temporarily paused by GM.', 'GM 已暫時暫停 PvP 模式。'))
    }
    if (notices.length) {
      noticeSlot.hidden = false
      noticeSlot.textContent = notices.join(' · ')
    } else {
      noticeSlot.hidden = true
      noticeSlot.textContent = ''
    }

    // 4. Room cards or smart empty state
    if (loading && rooms.length === 0 && !state.updatedAt) {
      listWrap.replaceChildren(
        node('div', {className: 'lobby-skeleton', 'aria-busy': 'true'}, t('Loading live rooms…', '正在讀取實時房間…'))
      )
    } else if (rooms.length === 0) {
      const emptyCard = node('div', {className: 'lobby-empty'})
      emptyCard.append(
        node('strong', {}, totalRooms === 0
          ? t('No active public rooms yet', '目前未有活躍公開房')
          : t('No rooms match this filter', '暫時冇符合篩選條件嘅房間')),
        node('p', {}, t(
          'Public worlds pack pilots into Room #1 first before opening Room #2. Launch Room #1 below or create your own private room.',
          '公開世界會優先集中填滿 1 號房再開啟 2 號房。點下面即開 1 號公開房，或者開自己嘅私人朋友房。'
        ))
      )
      const starters = node('div', {className: 'lobby-starters'})
      const startPvp = node(
        'button',
        {
          type: 'button',
          className: 'lobby-starter-btn',
          dataset: {tone: 'pvp'},
          onclick: () => onQuickJoin?.('pvp')
        },
        '',
        node('span', {className: 'lobby-mode-pill', dataset: {tone: 'pvp'}}, t('⚔ PVP · COMBAT ON', '⚔ 自由混戰 PVP · 可互攻')),
        node('b', {}, t(`Start Room #1 · 0/${pvpCap}`, `開啟 1 號百人混戰房 · 0/${pvpCap}`)),
        node('small', {}, t('Large Victoria Harbour map · No AI · 3.5s respawn', '維港百人大圖 · 全真人無 AI · 3.5 秒重生'))
      )
      const startFlight = node(
        'button',
        {
          type: 'button',
          className: 'lobby-starter-btn',
          dataset: {tone: 'flight'},
          onclick: () => onQuickJoin?.('flight')
        },
        '',
        node('span', {className: 'lobby-mode-pill', dataset: {tone: 'flight'}}, t('🕊 PEACEFUL · NO PVP', '🕊 遊覽飛行 · 純和平')),
        node('b', {}, t(`Start Room #1 · 0/${flightCap}`, `開啟 1 號遊覽飛行房 · 0/${flightCap}`)),
        node('small', {}, t('Sightseeing only · Zero player damage · Shared destruction', '純遊覽飛行模式 · 不可互攻 · 共享拆樓'))
      )
      starters.append(startPvp, startFlight)
      emptyCard.append(starters)
      listWrap.replaceChildren(emptyCard)
    } else {
      const frag = document.createDocumentFragment()
      for (const r of rooms) {
        const tone = roomModeTone(r.mode)
        const isFull = r.players >= r.hardCap
        const isHot = !isFull && r.players >= r.softCap
        const pct = Math.min(100, Math.round((r.players / Math.max(1, r.hardCap)) * 100))
        const isOpenWorld = r.mode === 'pvp' || r.mode === 'flight'

        const statusLabel = isFull ? t('FULL', '已滿') : isHot ? t('NEAR FULL', '將滿') : 'LIVE'
        const statusTone = isFull ? 'full' : isHot ? 'hot' : 'live'

        const card = node('button', {
          type: 'button',
          className: 'lobby-card',
          role: 'listitem',
          disabled: isFull,
          dataset: {tone, roomId: r.id},
          onclick: () => {
            if (!isFull) onJoinRoom?.(r)
          }
        })

        const topRow = node(
          'div',
          {className: 'lobby-card-top'},
          '',
          node('span', {className: 'lobby-mode-pill', dataset: {tone}}, roomModePillText(r.mode, t)),
          node('span', {className: 'lobby-status-pill', dataset: {status: statusTone}}, statusLabel)
        )

        const regionTag = node('span', {className: 'lobby-region-tag'}, regionShort(r.region))
        const nearTag = r.region === yourRegion
          ? node('span', {className: 'lobby-near-tag'}, t('Nearest', '最近'))
          : null
        const titleRow = node(
          'div',
          {className: 'lobby-card-title'},
          '',
          node('strong', {}, roomDisplayTitle(r, t)),
          node('span', {className: 'lobby-card-tags'}, '', regionTag, nearTag)
        )

        const occFill = node('span', {
          className: 'lobby-occ-fill',
          dataset: {status: statusTone}
        })
        occFill.style.width = `${Math.max(4, pct)}%`
        const occBar = node('span', {className: 'lobby-occ-bar', 'aria-hidden': 'true'}, '', occFill)
        const occLabel = node('span', {className: 'lobby-occ-num'}, `${r.players} / ${r.hardCap}`)
        const dmgLabel = isOpenWorld
          ? node('span', {className: 'lobby-dmg'}, t(`Damage ${r.damagePct}%`, `破壞度 ${r.damagePct}%`))
          : node('span', {className: 'lobby-dmg'}, t('AI fill', 'AI 補位'))
        const joinCue = node('span', {className: 'lobby-join-cue'}, isFull ? t('Full', '已滿') : t('Join ›', '加入 ›'))

        const metricsRow = node(
          'div',
          {className: 'lobby-card-metrics'},
          '',
          node('span', {className: 'lobby-occ-wrap'}, '', occLabel, occBar),
          dmgLabel,
          joinCue
        )

        card.append(topRow, titleRow, metricsRow)
        frag.append(card)
      }
      listWrap.replaceChildren(frag)
    }

    // 5. Bottom action bar: Quick Join (fill 1-by-1) + Create Own Private Room
    const quickMode = modeFilter === 'flight' ? 'flight' : 'pvp'
    const quickLabel = quickMode === 'flight'
      ? t('🕊 Auto-Join Peaceful Room #1', '🕊 快速加入遊覽飛行房')
      : t('⚔ Auto-Join PvP Room #1', '⚔ 快速加入百人混戰 PvP')
    const quickBtn = node('button', {
      type: 'button',
      id: 'lobbyQuickJoin',
      className: quickMode === 'flight' ? 'primary is-peaceful' : 'primary',
      onclick: () => onQuickJoin?.(quickMode)
    }, quickLabel)
    const createBtn = node('button', {
      type: 'button',
      id: 'lobbyCreateRoom',
      className: 'ghost',
      onclick: () => onCreateOwn?.(quickMode)
    }, t('+ Create Own Private Room', '+ 開自己嘅私人朋友房'))
    footerBar.replaceChildren(quickBtn, createBtn)
  }

  render()
  // Always refresh live data when opening the lobby dialog.
  refresh()
  const interval = setInterval(() => {
    if (!signal.aborted && !document.hidden) refresh()
  }, 15_000)
  signal.addEventListener('abort', () => clearInterval(interval), {once: true})
}

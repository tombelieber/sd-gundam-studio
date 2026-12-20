import {isValidReplayCode, normalizeReplayCode} from './replay-format.mjs'
import {REPLAY_HUD_CSS} from './replay-hud-styles.mjs'
import {formatClock} from './replay-hud.mjs'

const RECENT_KEY = 'sdgundam.recentReplays'

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('replayHudStyles')) return
  const style = document.createElement('style')
  style.id = 'replayHudStyles'
  style.textContent = REPLAY_HUD_CSS
  document.head.append(style)
}

export function loadRecentReplays() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter(r => r && isValidReplayCode(r.code)).slice(0, 10) : []
  } catch {
    return []
  }
}

export function saveRecentReplay(info) {
  if (!info || !isValidReplayCode(info.code)) return
  try {
    const list = loadRecentReplays().filter(r => r.code !== info.code)
    list.unshift({
      code: info.code,
      mode: info.mode || 'flight',
      roomLabel: info.roomLabel || 'Victoria Harbour',
      durationSec: Number(info.durationSec) || 0,
      peakHumans: Number(info.peakHumans) || 0,
      totalKills: Number(info.totalKills) || 0,
      endedAt: Date.now()
    })
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 10)))
  } catch {}
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]))
}

function modeLabel(mode, t) {
  if (mode === 'pvp') return t('PvP', '混戰')
  if (mode === 'flight') return t('Peaceful', '和平')
  if (mode === 'clash') return t('City Clash', '城市戰')
  if (mode === 'relay') return t('Relay', '據點')
  return t('5v5', '5v5')
}

export function mountReplayBrowser({container, t, toast, onWatchCode, onWatchFile}) {
  ensureStyles()
  let activeMode = 'all'
  let activeSort = 'featured'

  container.innerHTML =
    `<form class="rp-form" id="replayCodeForm">` +
      `<input id="replayCodeInput" name="replayCode" type="text" maxlength="12" autocomplete="off" spellcheck="false" ` +
      `placeholder="${escapeHtml(t('6-CHAR CODE', '輸入 6 位代碼'))}" aria-label="${escapeHtml(t('Replay share code', '重播分享碼'))}">` +
      `<button type="submit" class="primary" id="replayWatchBtn">${escapeHtml(t('Watch', '觀看'))}</button>` +
    `</form>` +
    `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:6px">` +
      `<div class="rp-filters" id="replayFilters" role="group" aria-label="${escapeHtml(t('Replay filters', '篩選'))}" style="margin:0"></div>` +
      `<label class="ghost" style="cursor:pointer;display:inline-flex;align-items:center;padding:6px 10px;border-radius:8px;font-size:12px;font-weight:700">` +
        `<span>${escapeHtml(t('Open .sgrep', '開啟 .sgrep'))}</span>` +
        `<input id="replayFileInput" type="file" accept=".sgrep,.gz" hidden>` +
      `</label>` +
    `</div>` +
    `<div id="replayList" class="rp-list" aria-busy="true"></div>`

  const form = container.querySelector('#replayCodeForm')
  const input = container.querySelector('#replayCodeInput')
  const filtersEl = container.querySelector('#replayFilters')
  const listEl = container.querySelector('#replayList')
  const fileInput = container.querySelector('#replayFileInput')

  form.onsubmit = e => {
    e.preventDefault()
    const code = normalizeReplayCode(input.value)
    if (!isValidReplayCode(code)) {
      toast(t('Enter a valid 6-character replay code', '請輸入有效嘅 6 位重播代碼'))
      return
    }
    onWatchCode(code)
  }

  fileInput.onchange = async () => {
    const file = fileInput.files?.[0]
    if (!file) return
    const buf = new Uint8Array(await file.arrayBuffer())
    onWatchFile(buf, file.name)
  }

  function renderFilters() {
    filtersEl.innerHTML = ''
    const defs = [
      ['featured', 'all', t('Featured', '精選')],
      ['recent', 'all', t('Latest', '最新')],
      ['kills', 'pvp', t('PvP', '混戰')],
      ['featured', 'match', t('5v5', '5v5')],
      ['recent', 'flight', t('Peaceful', '和平')]
    ]
    for (const [sort, mode, label] of defs) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'rh-btn'
      const active = activeMode === mode && activeSort === sort
      b.setAttribute('aria-pressed', String(active))
      b.style.color = active ? '#fff' : ''
      b.textContent = label
      b.onclick = () => {
        activeMode = mode
        activeSort = sort
        renderFilters()
        loadList()
      }
      filtersEl.append(b)
    }
  }

  async function loadList() {
    listEl.setAttribute('aria-busy', 'true')
    listEl.innerHTML = `<div class="rp-empty">${escapeHtml(t('Loading replays…', '載入重播清單中…'))}</div>`
    let items = []
    try {
      const res = await fetch(`/api/replays/recent?mode=${encodeURIComponent(activeMode)}&sort=${encodeURIComponent(activeSort)}&limit=16`, {
        cache: 'no-store'
      })
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data?.replays)) items = data.replays
      }
    } catch {}
    listEl.removeAttribute('aria-busy')
    const mine = loadRecentReplays()
    const seen = new Set(items.map(r => r.code))
    const merged = activeMode === 'all' && activeSort === 'recent'
      ? [...mine.filter(r => !seen.has(r.code)), ...items]
      : items
    if (!merged.length) {
      const fallback = activeMode === 'all' ? mine : []
      if (!fallback.length) {
        listEl.innerHTML = `<div class="rp-empty">${escapeHtml(t(
          'No recorded matches yet. Play a PvP/5v5 match or save a clip from Pause menu to get your 6-character Share Code!',
          '暫時仲未有錄製場次。打一場 PvP/5v5 或喺暫停選單撳「儲存重播片段」即可拎到 6 位分享碼！'
        ))}</div>`
        return
      }
      renderCards(fallback)
      return
    }
    renderCards(merged)
  }

  function renderCards(list) {
    listEl.innerHTML = ''
    for (const r of list) {
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'rp-card'
      const badgeCls = r.mode === 'pvp' ? 'rp-card-badge pvp' : 'rp-card-badge'
      const pinHtml = r.pinned ? `<span class="rp-card-badge pin">★ ${escapeHtml(t('PROMO', '精選'))}</span>` : ''
      card.innerHTML =
        `<div class="rp-card-top">` +
          `<span style="display:inline-flex;align-items:center;gap:6px">` +
            `<span class="rp-card-code">${escapeHtml(r.code)}</span>` +
            `<span class="${badgeCls}">${escapeHtml(modeLabel(r.mode, t))}</span>` +
            pinHtml +
          `</span>` +
          `<span style="font-size:11.5px;opacity:.72">${escapeHtml(formatClock(r.durationSec))}</span>` +
        `</div>` +
        `<div style="font-size:13px;font-weight:700">${escapeHtml(r.roomLabel || 'Victoria Harbour')}</div>` +
        `<div class="rp-card-stats">` +
          `<span>👥 ${Number(r.peakHumans) || 0}</span>` +
          `<span>⚔ ${Number(r.totalKills) || 0}</span>` +
          (Number(r.damageChunks) > 0 ? `<span>💥 ${Number(r.damageChunks)}</span>` : '') +
        `</div>`
      card.onclick = () => onWatchCode(r.code)
      listEl.append(card)
    }
  }

  renderFilters()
  loadList()
}

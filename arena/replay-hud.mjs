import {REPLAY_HUD_CSS} from './replay-hud-styles.mjs'
import {REPLAY_SPEEDS} from './replay-player.mjs'
import {copyTextWithFallback} from './auth-ui-form.mjs'

let styleInjected = false
function ensureStyles() {
  if (styleInjected || typeof document === 'undefined') return
  styleInjected = true
  const style = document.createElement('style')
  style.id = 'replayHudStyles'
  style.textContent = REPLAY_HUD_CSS
  document.head.append(style)
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export function replayShareUrl(code, opts = {}) {
  const origin = typeof location !== 'undefined' ? location.origin : 'https://sd-gundam-studio.tomtang3.ai'
  const u = new URL('/play', origin)
  u.searchParams.set('replay', code)
  if (opts.clean) u.searchParams.set('clean', '1')
  if (Number.isFinite(opts.t) && opts.t > 0) u.searchParams.set('t', String(Math.round(opts.t)))
  return u.href
}

export function createReplayHud(root, {
  t,
  toast,
  onLeave,
  onTogglePlay,
  onSeek,
  onSetSpeed,
  onHighlight,
  onSelectPilot,
  onSetCamera,
  onToggleSmooth,
  onSetFov,
  onSetWeather,
  onToggleClean,
  onDownload
}) {
  ensureStyles()
  let code = ''
  let weatherVal = 'auto'
  let scrubbing = false
  let lastPilotSig = ''
  let lastHighlightSig = ''
  let lastPlayState = null
  let lastTimeText = ''
  let lastScrubMax = ''
  let lastScrubCursor = -1
  let lastCamMode = ''
  let lastSmooth = null
  let lastFov = null
  let lastSpeed = null
  let els = {}

  function build() {
    root.innerHTML = ''
    const topWrap = document.createElement('div')

    const top = document.createElement('div')
    top.className = 'rh-top'

    const left = document.createElement('div')
    left.className = 'rh-group rh-glass'
    left.style.padding = '4px 6px'

    const backBtn = mkBtn('← ' + t('Hangar', '機庫'), onLeave)
    const codeBtn = document.createElement('button')
    codeBtn.type = 'button'
    codeBtn.className = 'rh-btn'
    codeBtn.setAttribute('aria-label', t('Copy replay link', '複製重播連結'))
    codeBtn.innerHTML = `<span class="rh-code" data-role="code">LOCAL</span> <span aria-hidden="true">📋</span>`
    codeBtn.onclick = () => {
      if (!code) return toast(t('Local replay file', '本機重播檔案'))
      copyTextWithFallback(codeBtn, replayShareUrl(code), null, toast, t)
    }

    const modeBadge = document.createElement('span')
    modeBadge.className = 'rh-btn'
    modeBadge.style.pointerEvents = 'none'
    modeBadge.style.opacity = '.85'
    modeBadge.textContent = 'REPLAY'

    left.append(backBtn, codeBtn, modeBadge)

    const right = document.createElement('div')
    right.className = 'rh-group rh-glass'
    right.style.padding = '4px 6px'

    const weatherSel = document.createElement('select')
    weatherSel.className = 'rh-select'
    weatherSel.id = 'replayWeather'
    weatherSel.name = 'replayWeather'
    weatherSel.setAttribute('aria-label', t('Weather override', '天氣切換'))
    for (const [val, label] of [
      ['auto', t('Weather: Auto', '天氣：自動')],
      ['sun', t('Sun', '晴天')],
      ['sunset', t('Sunset', '黃昏')],
      ['storm', t('Storm', '暴風雨')],
      ['night', t('Night', '夜景')]
    ]) {
      const opt = document.createElement('option')
      opt.value = val
      opt.textContent = label
      weatherSel.append(opt)
    }
    weatherSel.value = weatherVal
    weatherSel.onchange = () => {
      weatherVal = weatherSel.value
      onSetWeather(weatherVal)
    }

    const camWrap = document.createElement('div')
    camWrap.className = 'rh-group'
    camWrap.setAttribute('role', 'group')
    camWrap.setAttribute('aria-label', t('Camera mode', '鏡頭模式'))
    const camButtons = {}
    for (const [key, label] of [['follow', '3P'], ['first', '1P'], ['free', t('Free-Cam', '自由鏡頭')]]) {
      const b = mkBtn(label, () => onSetCamera(key))
      b.dataset.cam = key
      camButtons[key] = b
      camWrap.append(b)
    }

    const smoothBtn = mkBtn(t('Glide', '平滑'), onToggleSmooth)
    smoothBtn.dataset.role = 'smooth'
    const dlBtn = mkBtn('↓ .sgrep', onDownload)
    const cleanBtn = mkBtn(t('Clean Feed (H)', '純淨畫面 (H)'), onToggleClean)
    cleanBtn.dataset.role = 'clean'

    right.append(camWrap, smoothBtn, weatherSel, dlBtn, cleanBtn)
    top.append(left, right)

    const mid = document.createElement('div')
    mid.className = 'rh-mid'
    const pilotsBar = document.createElement('div')
    pilotsBar.className = 'rh-pilots rh-glass'
    pilotsBar.setAttribute('role', 'group')
    pilotsBar.setAttribute('aria-label', t('Active pilots', '在場機師'))

    const fovWrap = document.createElement('div')
    fovWrap.className = 'rh-group rh-glass'
    fovWrap.style.padding = '4px 10px'
    const fovLabel = document.createElement('label')
    fovLabel.htmlFor = 'replayFov'
    fovLabel.style.fontSize = '11px'
    fovLabel.style.fontWeight = '750'
    fovLabel.textContent = 'FOV 54°'
    const fovInput = document.createElement('input')
    fovInput.type = 'range'
    fovInput.id = 'replayFov'
    fovInput.name = 'replayFov'
    fovInput.min = '22'
    fovInput.max = '85'
    fovInput.value = '54'
    fovInput.style.width = '84px'
    fovInput.style.accentColor = '#49e1ff'
    fovInput.oninput = () => onSetFov(Number(fovInput.value))
    fovWrap.append(fovLabel, fovInput)

    mid.append(pilotsBar, fovWrap)
    topWrap.append(top, mid)

    const dock = document.createElement('div')
    dock.className = 'rh-dock rh-glass'

    const timelineWrap = document.createElement('div')
    timelineWrap.className = 'rh-timeline-wrap'
    const pips = document.createElement('div')
    pips.className = 'rh-pips'
    const scrub = document.createElement('input')
    scrub.type = 'range'
    scrub.id = 'replayScrub'
    scrub.name = 'replayScrub'
    scrub.className = 'rh-scrub'
    scrub.setAttribute('aria-label', t('Replay timeline', '重播時間軸'))
    scrub.min = '0'
    scrub.max = '1'
    scrub.step = '0.05'
    scrub.value = '0'
    scrub.onpointerdown = () => { scrubbing = true }
    scrub.onpointerup = () => { scrubbing = false }
    scrub.oninput = () => onSeek(Number(scrub.value))
    scrub.onchange = () => { scrubbing = false; onSeek(Number(scrub.value)) }
    timelineWrap.append(pips, scrub)

    const controls = document.createElement('div')
    controls.className = 'rh-controls'

    const leftCtrl = document.createElement('div')
    leftCtrl.className = 'rh-group'
    const playBtn = mkBtn('⏸', onTogglePlay, 'primary')
    playBtn.setAttribute('aria-label', t('Play or pause', '播放 / 暫停'))
    const back5 = mkBtn('-5s', () => onSeek(-5, true))
    const fwd5 = mkBtn('+5s', () => onSeek(5, true))
    const prevHl = mkBtn('⏮ ' + t('Prev', '上一個'), () => onHighlight(-1))
    const nextHl = mkBtn(t('Next', '下一個') + ' ⏭', () => onHighlight(1))
    const timeEl = document.createElement('span')
    timeEl.className = 'rh-time'
    timeEl.textContent = '00:00 / 00:00'
    leftCtrl.append(playBtn, back5, fwd5, prevHl, nextHl, timeEl)

    const speeds = document.createElement('div')
    speeds.className = 'rh-speeds'
    speeds.setAttribute('role', 'group')
    speeds.setAttribute('aria-label', t('Playback speed', '播放速度'))
    const speedButtons = {}
    for (const sp of REPLAY_SPEEDS) {
      const sb = document.createElement('button')
      sb.type = 'button'
      sb.className = 'rh-speed'
      sb.textContent = `${sp}×`
      sb.onclick = () => onSetSpeed(sp)
      speedButtons[sp] = sb
      speeds.append(sb)
    }

    controls.append(leftCtrl, speeds)

    const hint = document.createElement('div')
    hint.className = 'rh-hint'
    hint.textContent = t(
      'Space Play/Pause · [ ] Pilot · P/N Highlight · F Free-Cam (WASD + Q/E + Shift/Alt + Drag + Z/X FOV) · G Glide · H Clean Feed',
      'Space 播放/暫停 · [ ] 切換機師 · P/N 精彩時刻 · F 自由鏡頭 (WASD + Q/E + 拖曳 + Z/X FOV) · G 平滑 · H 純淨畫面'
    )

    dock.append(timelineWrap, controls, hint)
    root.append(topWrap, dock)

    els = {
      codeSpan: codeBtn.querySelector('[data-role="code"]'),
      modeBadge,
      camButtons,
      smoothBtn,
      fovWrap,
      fovLabel,
      fovInput,
      pips,
      scrub,
      playBtn,
      timeEl,
      speedButtons
    }
  }

  function mkBtn(label, onclick, cls = '') {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'rh-btn' + (cls ? ' ' + cls : '')
    b.textContent = label
    b.onclick = onclick
    return b
  }

  function show({replayCode = '', modeLabel = 'REPLAY', weather = 'auto', clean = false} = {}) {
    code = replayCode || ''
    weatherVal = weather || 'auto'
    lastPilotSig = ''
    lastHighlightSig = ''
    lastPlayState = null
    lastTimeText = ''
    lastScrubMax = ''
    lastScrubCursor = -1
    lastCamMode = ''
    lastSmooth = null
    lastFov = null
    lastSpeed = null
    build()
    els.codeSpan.textContent = code || 'LOCAL'
    els.modeBadge.textContent = modeLabel
    root.classList.toggle('clean-feed', Boolean(clean))
    root.hidden = false
  }

  function hide() {
    root.hidden = true
    root.classList.remove('clean-feed')
    root.innerHTML = ''
    els = {}
  }

  function setClean(clean) {
    root.classList.toggle('clean-feed', Boolean(clean))
  }

  function update(snap, camState) {
    if (root.hidden || !els.scrub) return
    const playing = Boolean(snap.playing)
    if (playing !== lastPlayState) {
      lastPlayState = playing
      els.playBtn.textContent = playing ? '⏸' : '▶'
    }
    const timeText = `${formatClock(snap.cursor)} / ${formatClock(snap.durationSec)}`
    if (timeText !== lastTimeText) {
      lastTimeText = timeText
      els.timeEl.textContent = timeText
    }
    const maxStr = String(Math.max(0.1, snap.durationSec))
    if (maxStr !== lastScrubMax) {
      lastScrubMax = maxStr
      els.scrub.max = maxStr
    }
    if (!scrubbing && (Math.abs(snap.cursor - lastScrubCursor) >= 0.05 || snap.cursor === 0 || snap.cursor >= snap.durationSec)) {
      lastScrubCursor = snap.cursor
      els.scrub.value = String(snap.cursor)
    }

    if (camState.mode !== lastCamMode) {
      lastCamMode = camState.mode
      for (const [k, btn] of Object.entries(els.camButtons)) {
        btn.setAttribute('aria-pressed', String(camState.mode === k))
      }
      const freeDisplay = camState.mode === 'free' ? '' : 'none'
      els.smoothBtn.style.display = freeDisplay
      els.fovWrap.style.display = freeDisplay
    }
    const smoothFlag = Boolean(camState.smooth)
    if (smoothFlag !== lastSmooth) {
      lastSmooth = smoothFlag
      els.smoothBtn.setAttribute('aria-pressed', String(smoothFlag))
    }
    if (camState.fov !== lastFov) {
      lastFov = camState.fov
      els.fovLabel.textContent = `FOV ${camState.fov}°`
      els.fovInput.value = String(camState.fov)
    }

    if (lastSpeed === null || Math.abs(snap.speed - lastSpeed) >= 0.005) {
      lastSpeed = snap.speed
      for (const [sp, btn] of Object.entries(els.speedButtons)) {
        btn.setAttribute('aria-pressed', String(Math.abs(snap.speed - Number(sp)) < 0.01))
      }
    }

    const hlSig = `${snap.durationSec}:${snap.highlights.length}`
    if (hlSig !== lastHighlightSig) {
      lastHighlightSig = hlSig
      els.pips.innerHTML = ''
      const dur = Math.max(0.1, snap.durationSec)
      for (const h of snap.highlights) {
        const pip = document.createElement('span')
        pip.className = `rh-pip ${h.type || 'kill'}`
        pip.style.left = `${Math.max(0, Math.min(100, ((h.t || 0) / dur) * 100))}%`
        pip.title = `${formatClock(h.t)} · ${h.type}${h.pilot ? ' · ' + h.pilot : ''}`
        els.pips.append(pip)
      }
    }

    const pilotSig = snap.activePlayers
      .slice(0, 12)
      .map(p => `${p.id}:${p.name}:${Math.round((p.hp / Math.max(1, p.maxHp)) * 20)}:${p.kills || 0}:${p.id === snap.focusId ? 1 : 0}`)
      .join('|')
    if (pilotSig !== lastPilotSig) {
      lastPilotSig = pilotSig
      const bar = els.fovWrap.parentElement.querySelector('.rh-pilots')
      bar.innerHTML = ''
      for (const p of snap.activePlayers.slice(0, 12)) {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'rh-pilot'
        b.setAttribute('aria-pressed', String(p.id === snap.focusId))
        b.onclick = () => onSelectPilot(p.id)
        const pct = Math.max(0, Math.min(100, Math.round((p.hp / Math.max(1, p.maxHp)) * 100)))
        b.innerHTML =
          `<span class="rh-pilot-name">${escapeHtml(p.name || 'Pilot')}</span>` +
          `<span class="rh-pilot-meta"><span>K${p.kills || 0}</span><span>${pct}%</span></span>` +
          `<span class="rh-hp${pct < 30 ? ' low' : ''}"><i style="width:${pct}%"></i></span>`
        bar.append(b)
      }
    }
  }

  return {show, hide, setClean, update}
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]))
}

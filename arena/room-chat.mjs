import styles from './room-chat.css'
import {countryToFlag} from './country-flag.mjs'
import {formatCommChatLine, getCommItem} from './hud-tactical.mjs'
import {normalizeLocale} from './locale.mjs'

const ROOM_EVENTS = new Set([
  'join', 'leave', 'disconnect', 'kick', 'welcome', 'notice', 'world_reset', 'overtime'
])
const PILOT_EVENTS = new Set(['join', 'leave', 'disconnect', 'kick'])

const COPY = {
  en: {
    roomTag: '[Room]',
    localTag: '[Local]',
    roomChan: 'Room',
    localChan: 'Local',
    placeholder: 'Type message · Enter to send',
    hint: 'Enter to send · Esc to cancel',
    send: 'Send',
    mobileBtn: 'Chat',
    mobileAria: 'Open room chat',
    regionAria: 'Room text chat',
    pilotFallback: 'Pilot',
    joined: 'joined the room',
    left: 'left the room',
    disconnected: 'disconnected',
    kicked: 'was removed from the room',
    welcomePrefix: 'Joined',
    localWelcomePrefix: 'Entered',
    worldReset: 'Victoria Harbour landmarks restored',
    overtime: 'Overtime! Clear the zone to win',
    noticeTag: '[Notice]'
  },
  'zh-HK': {
    roomTag: '[房間]',
    localTag: '[本機]',
    roomChan: '房間',
    localChan: '本機',
    placeholder: '輸入訊息 · 按 Enter 傳送',
    hint: 'Enter 傳送 · Esc 取消',
    send: '傳送',
    mobileBtn: '對話',
    mobileAria: '開啟房間對話',
    regionAria: '房間文字對話',
    pilotFallback: '機師',
    joined: '已加入房間',
    left: '已離開房間',
    disconnected: '已斷線',
    kicked: '已被移出房間',
    welcomePrefix: '已加入',
    localWelcomePrefix: '已進入',
    worldReset: '維港建築已全部修復',
    overtime: '加時賽！佔領或清空據點即可獲勝',
    noticeTag: '[公告]'
  },
  'zh-TW': {
    roomTag: '[房間]',
    localTag: '[本機]',
    roomChan: '房間',
    localChan: '本機',
    placeholder: '輸入訊息 · 按 Enter 傳送',
    hint: 'Enter 傳送 · Esc 取消',
    send: '傳送',
    mobileBtn: '對話',
    mobileAria: '開啟房間對話',
    regionAria: '房間文字對話',
    pilotFallback: '機師',
    joined: '已加入房間',
    left: '已離開房間',
    disconnected: '已斷線',
    kicked: '已被移出房間',
    welcomePrefix: '已加入',
    localWelcomePrefix: '已進入',
    worldReset: '維港建築已全部修復',
    overtime: '延長賽！佔領或清空據點即可獲勝',
    noticeTag: '[公告]'
  },
  'zh-CN': {
    roomTag: '[房间]',
    localTag: '[本地]',
    roomChan: '房间',
    localChan: '本地',
    placeholder: '输入消息 · 按 Enter 发送',
    hint: 'Enter 发送 · Esc 取消',
    send: '发送',
    mobileBtn: '聊天',
    mobileAria: '打开房间聊天',
    regionAria: '房间文字聊天',
    pilotFallback: '机师',
    joined: '已加入房间',
    left: '已离开房间',
    disconnected: '已断线',
    kicked: '已被移出房间',
    welcomePrefix: '已加入',
    localWelcomePrefix: '已进入',
    worldReset: '维港建筑已全部修复',
    overtime: '加时赛！占领或清空据点即可获胜',
    noticeTag: '[公告]'
  },
  ja: {
    roomTag: '[ルーム]',
    localTag: '[ローカル]',
    roomChan: 'ルーム',
    localChan: 'ローカル',
    placeholder: 'メッセージ入力 · Enter で送信',
    hint: 'Enter 送信 · Esc キャンセル',
    send: '送信',
    mobileBtn: 'チャット',
    mobileAria: 'ルームチャットを開く',
    regionAria: 'ルームテキストチャット',
    pilotFallback: 'パイロット',
    joined: 'がルームに参加しました',
    left: 'がルームを退出しました',
    disconnected: 'の接続が切れました',
    kicked: 'がルームから退出させられました',
    welcomePrefix: '参加:',
    localWelcomePrefix: '開始:',
    worldReset: 'ビクトリア・ハーバーの建造物が修復されました',
    overtime: 'オーバータイム！エリアを制圧して勝利せよ',
    noticeTag: '[お知らせ]'
  },
  ko: {
    roomTag: '[방]',
    localTag: '[로컬]',
    roomChan: '방',
    localChan: '로컬',
    placeholder: '메시지 입력 · Enter 로 전송',
    hint: 'Enter 전송 · Esc 취소',
    send: '전송',
    mobileBtn: '채팅',
    mobileAria: '방 채팅 열기',
    regionAria: '방 텍스트 채팅',
    pilotFallback: '파일럿',
    joined: '님이 방에 입장했습니다',
    left: '님이 방을 나갔습니다',
    disconnected: '님의 연결이 끊어졌습니다',
    kicked: '님이 방에서 퇴장되었습니다',
    welcomePrefix: '입장:',
    localWelcomePrefix: '시작:',
    worldReset: '빅토리아 하버 건물이 복구되었습니다',
    overtime: '오버타임! 거점을 점령해 승리하세요',
    noticeTag: '[공지]'
  },
  th: {
    roomTag: '[ห้อง]',
    localTag: '[โลคัล]',
    roomChan: 'ห้อง',
    localChan: 'โลคัล',
    placeholder: 'พิมพ์ข้อความ · กด Enter เพื่อส่ง',
    hint: 'Enter ส่ง · Esc ยกเลิก',
    send: 'ส่ง',
    mobileBtn: 'แชท',
    mobileAria: 'เปิดแชทห้อง',
    regionAria: 'แชทข้อความในห้อง',
    pilotFallback: 'นักบิน',
    joined: 'เข้าร่วมห้องแล้ว',
    left: 'ออกจากห้องแล้ว',
    disconnected: 'หลุดการเชื่อมต่อ',
    kicked: 'ถูกนำออกจากห้อง',
    welcomePrefix: 'เข้าร่วม',
    localWelcomePrefix: 'เข้าสู่',
    worldReset: 'อาคารอ่าววิกตอเรียได้รับการซ่อมแซมแล้ว',
    overtime: 'ต่อเวลาพิเศษ! ยึดพื้นที่เพื่อชนะ',
    noticeTag: '[ประกาศ]'
  }
}

function eventIcon(event) {
  if (event === 'join') return '→'
  if (event === 'leave' || event === 'disconnect' || event === 'kick') return '←'
  if (event === 'welcome') return '●'
  if (event === 'notice') return '📢'
  if (event === 'world_reset') return '✦'
  if (event === 'overtime') return '⚡'
  return ''
}

function eventActionText(event, copy) {
  if (event === 'join') return copy.joined
  if (event === 'leave') return copy.left
  if (event === 'disconnect') return copy.disconnected
  if (event === 'kick') return copy.kicked
  return ''
}

/**
 * Strip control characters/newlines, collapse whitespace, trim, and bound length safely.
 */
export function sanitizeChatText(raw, maxLength = 160) {
  if (typeof raw !== 'string') return ''
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength).trim() : cleaned
}

/**
 * Normalize an incoming chat / emote / system payload into a render-ready entry.
 */
export function formatChatEntry(msg, {lang = 'en', maxLength = 160} = {}) {
  const code = normalizeLocale(lang) || 'en'
  const copy = COPY[code] || COPY.en
  const event = typeof msg?.event === 'string' && ROOM_EVENTS.has(msg.event) ? msg.event : ''
  const kind = event
    ? 'system'
    : (msg?.kind === 'system' ? 'system' : msg?.kind === 'emote' ? 'emote' : 'chat')
  const isPilotEvent = PILOT_EVENTS.has(event)
  const occupied = Number.isInteger(msg?.occupied) && msg.occupied >= 0 ? msg.occupied : null
  const hardCap = Number.isInteger(msg?.hardCap) && msg.hardCap > 0 ? msg.hardCap : null
  const roomLabel = sanitizeChatText(String(msg?.roomLabel ?? ''), 80)
  const local = Boolean(msg?.local)
  const rawText = sanitizeChatText(String(msg?.text ?? ''), maxLength)

  let text = rawText
  if (event === 'world_reset') text = copy.worldReset
  else if (event === 'overtime') text = copy.overtime
  else if (event === 'welcome') {
    const prefix = local ? copy.localWelcomePrefix : copy.welcomePrefix
    text = roomLabel ? `${prefix} ${roomLabel}` : (rawText || prefix)
  } else if (isPilotEvent) {
    text = eventActionText(event, copy)
  } else if (event === 'notice') {
    if (!rawText) return null
    text = rawText
  }

  if (!text) return null

  const country = typeof msg?.country === 'string' ? msg.country.trim().toUpperCase() : ''
  const flag = msg?.flag || (country ? countryToFlag(country) : '')
  const needName = kind !== 'system' || isPilotEvent
  const name = needName
    ? sanitizeChatText(
        String(msg?.name || (Number.isInteger(msg?.pilotId) && msg.pilotId >= 0 ? `${copy.pilotFallback} #${msg.pilotId + 1}` : copy.pilotFallback)),
        32
      )
    : ''
  const item = msg?.emoteId ? getCommItem(msg.emoteId) : null
  const tone = msg?.tone || item?.tone || ''
  return {
    id: msg?.id != null ? String(msg.id) : '',
    pilotId: Number.isInteger(msg?.pilotId) ? msg.pilotId : -1,
    name,
    country,
    flag,
    team: Number.isInteger(msg?.team) ? msg.team : -1,
    teamTone: msg?.teamTone || 'neutral',
    text,
    ts: Number.isFinite(msg?.ts) ? msg.ts : Date.now(),
    kind,
    event,
    occupied,
    hardCap,
    roomLabel,
    local,
    emoteId: msg?.emoteId || '',
    tone
  }
}

/**
 * Mount an Overwatch 2-style Liquid Glass room text chat overlay.
 * Uses strictly safe DOM creation (`textContent`, ZERO `innerHTML`) and pauses game controls via `onOpenChange`.
 */
export function createRoomChat(root, {
  lang = 'en',
  maxMessages = 50,
  maxLength = 160,
  fadeAfterMs = 8000,
  online = true,
  showMobileToggle = true,
  onSend = null,
  onOpenChange = null
} = {}) {
  let curLang = normalizeLocale(lang) || 'en'
  let isOnline = Boolean(online)
  let opened = false
  let visible = true
  let fadeTimer = null
  let statusMemo = {online: null, label: '', count: '', visible: false}
  const messages = []
  const seenIds = new Set()

  const style = document.createElement('style')
  style.textContent = styles
  document.head.append(style)

  const ownContainer = !root || root === document.body
  const host = ownContainer ? document.createElement('div') : root
  host.classList.add('rchat-root')
  host.setAttribute('role', 'region')
  if (ownContainer) (root || document.body).append(host)

  const statusBar = document.createElement('div')
  statusBar.className = 'rchat-status'
  statusBar.hidden = true

  const statusMain = document.createElement('div')
  statusMain.className = 'rchat-status-main'

  const statusDot = document.createElement('span')
  statusDot.className = 'rchat-status-dot'
  statusDot.setAttribute('aria-hidden', 'true')

  const statusLabel = document.createElement('span')
  statusLabel.className = 'rchat-status-label'

  statusMain.append(statusDot, statusLabel)

  const statusCount = document.createElement('span')
  statusCount.className = 'rchat-status-count'

  statusBar.append(statusMain, statusCount)

  const log = document.createElement('div')
  log.className = 'rchat-log'
  log.setAttribute('aria-live', 'polite')
  log.setAttribute('aria-relevant', 'additions')

  const form = document.createElement('form')
  form.className = 'rchat-form'
  form.hidden = true

  const chan = document.createElement('span')
  chan.className = 'rchat-chan'

  const input = document.createElement('input')
  input.className = 'rchat-input'
  input.type = 'text'
  input.maxLength = maxLength
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('enterkeyhint', 'send')

  const sendBtn = document.createElement('button')
  sendBtn.className = 'rchat-send'
  sendBtn.type = 'submit'

  form.append(chan, input, sendBtn)

  const hint = document.createElement('div')
  hint.className = 'rchat-hint'
  hint.hidden = true

  const mobileBtn = document.createElement('button')
  mobileBtn.className = 'rchat-mobile-btn'
  mobileBtn.type = 'button'
  mobileBtn.hidden = !showMobileToggle
  const mobileIcon = document.createElement('span')
  mobileIcon.textContent = '💬'
  mobileIcon.setAttribute('aria-hidden', 'true')
  const mobileLabel = document.createElement('span')
  mobileBtn.append(mobileIcon, mobileLabel)

  host.append(statusBar, log, form, hint, mobileBtn)

  function getCopy() {
    return COPY[curLang] || COPY.en
  }

  function applyCopy() {
    const c = getCopy()
    host.lang = curLang
    host.setAttribute('aria-label', c.regionAria)
    chan.textContent = isOnline ? c.roomChan : c.localChan
    input.placeholder = c.placeholder
    input.setAttribute('aria-label', c.placeholder)
    sendBtn.textContent = c.send
    hint.textContent = c.hint
    mobileLabel.textContent = c.mobileBtn
    mobileBtn.setAttribute('aria-label', c.mobileAria)
  }

  function clearFadeTimer() {
    if (fadeTimer != null) {
      clearTimeout(fadeTimer)
      fadeTimer = null
    }
  }

  function scheduleFade() {
    clearFadeTimer()
    if (opened || !(fadeAfterMs > 0)) return
    fadeTimer = setTimeout(() => {
      fadeTimer = null
      if (!opened) host.classList.add('is-faded')
    }, fadeAfterMs)
  }

  function wakeFeed() {
    host.classList.remove('is-faded')
    scheduleFade()
  }

  function scrollToBottom() {
    if (typeof log.scrollHeight === 'number') {
      log.scrollTop = log.scrollHeight
    }
  }

  function renderEntryNode(entry) {
    const c = getCopy()
    const row = document.createElement('div')
    row.className = 'rchat-line'
    if (entry.kind === 'emote') {
      row.classList.add('is-emote')
      if (entry.tone) row.dataset.tone = entry.tone
    } else if (entry.kind === 'system') {
      row.classList.add('is-system')
      if (entry.event) {
        row.classList.add('is-event')
        row.dataset.event = entry.event
      }
    }

    if (entry.kind === 'system' && entry.event) {
      const icon = document.createElement('span')
      icon.className = 'rchat-ev-icon'
      icon.setAttribute('aria-hidden', 'true')
      icon.textContent = eventIcon(entry.event)
      row.append(icon)

      if (PILOT_EVENTS.has(entry.event)) {
        if (entry.flag) {
          const flag = document.createElement('span')
          flag.className = 'rchat-flag'
          flag.textContent = entry.flag
          if (entry.country) flag.title = entry.country
          row.append(flag)
        }
        const nameSpan = document.createElement('bdi')
        nameSpan.className = 'rchat-name'
        nameSpan.dataset.tone = entry.teamTone
        nameSpan.textContent = entry.name
        const msgSpan = document.createElement('span')
        msgSpan.className = 'rchat-ev-msg'
        msgSpan.textContent = entry.text
        row.append(nameSpan, msgSpan)
      } else if (entry.event === 'notice') {
        const tag = document.createElement('span')
        tag.className = 'rchat-ev-tag'
        tag.textContent = c.noticeTag
        const textSpan = document.createElement('span')
        textSpan.className = 'rchat-text'
        textSpan.textContent = entry.text
        row.append(tag, textSpan)
      } else {
        const msgSpan = document.createElement('span')
        msgSpan.className = 'rchat-ev-msg'
        msgSpan.textContent = entry.text
        row.append(msgSpan)
      }

      if (entry.occupied !== null && entry.hardCap !== null) {
        const count = document.createElement('span')
        count.className = 'rchat-ev-count'
        count.textContent = `${entry.occupied}/${entry.hardCap}`
        row.append(count)
      }
      return row
    }

    if (entry.kind === 'system') {
      const textSpan = document.createElement('span')
      textSpan.className = 'rchat-text'
      textSpan.textContent = entry.text
      row.append(textSpan)
      return row
    }

    if (entry.kind === 'chat') {
      const tag = document.createElement('span')
      tag.className = 'rchat-tag'
      tag.textContent = isOnline ? c.roomTag : c.localTag
      row.append(tag)
    }

    if (entry.flag) {
      const flag = document.createElement('span')
      flag.className = 'rchat-flag'
      flag.textContent = entry.flag
      if (entry.country) flag.title = entry.country
      row.append(flag)
    }

    const nameSpan = document.createElement('bdi')
    nameSpan.className = 'rchat-name'
    nameSpan.dataset.tone = entry.teamTone
    nameSpan.textContent = entry.name

    const sep = document.createElement('span')
    sep.className = 'rchat-sep'
    sep.textContent = ':'

    const textSpan = document.createElement('span')
    textSpan.className = 'rchat-text'
    textSpan.textContent = entry.text

    row.append(nameSpan, sep, textSpan)
    return row
  }

  function pushMessage(msg) {
    const entry = formatChatEntry(msg, {lang: curLang, maxLength})
    if (!entry) return null
    if (entry.id) {
      if (seenIds.has(entry.id)) return null
      seenIds.add(entry.id)
      if (seenIds.size > maxMessages * 3) {
        const first = seenIds.values().next().value
        if (first !== undefined) seenIds.delete(first)
      }
    }
    messages.push(entry)
    log.append(renderEntryNode(entry))
    while (messages.length > maxMessages) {
      messages.shift()
      if (log.firstElementChild) log.firstElementChild.remove()
    }
    wakeFeed()
    scrollToBottom()
    return entry
  }

  function pushEmote(msg) {
    if (!msg) return null
    const ultPct = msg.extra?.ultPct ?? msg.ultPct
    const formatted = msg.text || formatCommChatLine(msg.emoteId, {lang: curLang, ultPct})
    if (!formatted) return null
    return pushMessage({
      ...msg,
      kind: 'emote',
      text: formatted
    })
  }

  function pushSystem(text) {
    return pushMessage({kind: 'system', text})
  }

  function pushRoomEvent(evt) {
    if (!evt || typeof evt !== 'object') return null
    return pushMessage({...evt, kind: 'system'})
  }

  function setRoomStatus(info) {
    if (!info || !info.label) {
      if (statusMemo.visible) {
        statusBar.hidden = true
        statusMemo = {online: null, label: '', count: '', visible: false}
      }
      return
    }
    const onlineFlag = Boolean(info.online)
    const label = sanitizeChatText(String(info.label), 80)
    if (!label) {
      if (statusMemo.visible) {
        statusBar.hidden = true
        statusMemo = {online: null, label: '', count: '', visible: false}
      }
      return
    }
    const countText = onlineFlag && Number.isInteger(info.occupied) && info.occupied >= 0 && Number.isInteger(info.hardCap) && info.hardCap > 0
      ? `${info.occupied}/${info.hardCap}`
      : (onlineFlag ? '' : getCopy().localChan)
    if (
      statusMemo.visible &&
      statusMemo.online === onlineFlag &&
      statusMemo.label === label &&
      statusMemo.count === countText
    ) {
      return
    }
    statusMemo = {online: onlineFlag, label, count: countText, visible: true}
    statusBar.dataset.mode = onlineFlag ? 'online' : 'local'
    statusLabel.textContent = label
    statusCount.textContent = countText
    statusCount.hidden = !countText
    statusBar.hidden = false
  }

  function applyPrefill(prefillText) {
    if (typeof prefillText !== 'string' || !prefillText.length) return false
    // Strip control chars while preserving intentional trailing spaces (e.g. '@Pilot ').
    // eslint-disable-next-line no-control-regex
    const clean = prefillText.replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, maxLength)
    if (!clean.trim()) return false
    input.value = clean
    const end = clean.length
    input.setSelectionRange?.(end, end)
    return true
  }

  function shouldAutoFocus() {
    const mm = globalThis.window?.matchMedia || globalThis.matchMedia
    if (typeof mm !== 'function') return true
    return Boolean(mm('(pointer: fine)')?.matches)
  }

  function open(prefillText) {
    if (!visible) return false
    if (opened) {
      applyPrefill(prefillText)
      if (shouldAutoFocus()) input.focus?.({preventScroll: true})
      return true
    }
    opened = true
    clearFadeTimer()
    host.classList.remove('is-faded')
    host.classList.add('is-open')
    form.hidden = false
    hint.hidden = !shouldAutoFocus()
    const filled = applyPrefill(prefillText)
    onOpenChange?.(true)
    if (shouldAutoFocus()) input.focus?.({preventScroll: true})
    if (filled) {
      const end = input.value.length
      input.setSelectionRange?.(end, end)
    }
    scrollToBottom()
    return true
  }

  function close({clearInput = true} = {}) {
    if (!opened) return false
    opened = false
    if (clearInput) input.value = ''
    input.blur?.()
    form.hidden = true
    hint.hidden = true
    host.classList.remove('is-open')
    onOpenChange?.(false)
    scheduleFade()
    return true
  }

  function submitCurrent() {
    const clean = sanitizeChatText(input.value, maxLength)
    close({clearInput: true})
    if (clean) {
      onSend?.(clean)
    }
    return clean
  }

  const onFormSubmit = e => {
    e.preventDefault()
    e.stopPropagation()
    submitCurrent()
  }

  const onInputKeyDown = e => {
    e.stopPropagation()
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape' || e.code === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation?.()
      close({clearInput: true})
      return
    }
    if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault()
      e.stopImmediatePropagation?.()
      submitCurrent()
    }
  }

  const onInputKeyUp = e => {
    e.stopPropagation()
  }

  const onStopPointer = e => {
    e.stopPropagation()
  }

  const onMobileClick = e => {
    e.preventDefault()
    e.stopPropagation()
    open()
  }

  form.addEventListener('submit', onFormSubmit)
  input.addEventListener('keydown', onInputKeyDown)
  input.addEventListener('keyup', onInputKeyUp)
  form.addEventListener('pointerdown', onStopPointer)
  form.addEventListener('mousedown', onStopPointer)
  statusBar.addEventListener('pointerdown', onStopPointer)
  log.addEventListener('pointerdown', onStopPointer)
  mobileBtn.addEventListener('pointerdown', onStopPointer)
  mobileBtn.addEventListener('click', onMobileClick)

  applyCopy()

  return {
    open,
    close,
    toggle() {
      return opened ? !close() : open()
    },
    isOpen: () => opened,
    pushMessage,
    pushEmote,
    pushSystem,
    pushRoomEvent,
    setRoomStatus,
    poke: wakeFeed,
    setVisible(next) {
      visible = Boolean(next)
      if (!visible && opened) close({clearInput: true})
      host.hidden = !visible
    },
    setLang(nextLang) {
      curLang = normalizeLocale(nextLang) || 'en'
      applyCopy()
      if (statusMemo.visible && !statusMemo.online) {
        const countText = getCopy().localChan
        statusMemo = {...statusMemo, count: countText}
        statusCount.textContent = countText
        statusCount.hidden = !countText
      }
    },
    setOnline(nextOnline) {
      isOnline = Boolean(nextOnline)
      applyCopy()
    },
    clear() {
      clearFadeTimer()
      messages.length = 0
      seenIds.clear()
      log.replaceChildren()
      host.classList.remove('is-faded')
      setRoomStatus(null)
    },
    getMessages: () => messages.slice(),
    getElements: () => ({root: host, statusBar, log, form, input, sendBtn, mobileBtn}),
    dispose() {
      clearFadeTimer()
      if (opened) close({clearInput: true})
      form.removeEventListener('submit', onFormSubmit)
      input.removeEventListener('keydown', onInputKeyDown)
      input.removeEventListener('keyup', onInputKeyUp)
      form.removeEventListener('pointerdown', onStopPointer)
      form.removeEventListener('mousedown', onStopPointer)
      statusBar.removeEventListener('pointerdown', onStopPointer)
      log.removeEventListener('pointerdown', onStopPointer)
      mobileBtn.removeEventListener('pointerdown', onStopPointer)
      mobileBtn.removeEventListener('click', onMobileClick)
      style.remove()
      if (ownContainer) host.remove()
      else {
        host.replaceChildren()
        host.classList.remove('rchat-root', 'is-open', 'is-faded')
      }
    }
  }
}

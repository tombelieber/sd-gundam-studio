import styles from './room-chat.css'
import {countryToFlag} from './country-flag.mjs'
import {formatCommChatLine, getCommItem} from './hud-tactical.mjs'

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
    pilotFallback: 'Pilot'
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
    pilotFallback: '機師'
  }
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
  const copy = COPY[lang] || COPY.en
  const kind = msg?.kind === 'system' ? 'system' : msg?.kind === 'emote' ? 'emote' : 'chat'
  const text = sanitizeChatText(String(msg?.text ?? ''), maxLength)
  if (!text) return null
  const country = typeof msg?.country === 'string' ? msg.country.trim().toUpperCase() : ''
  const flag = msg?.flag || (country ? countryToFlag(country) : '')
  const name = kind === 'system'
    ? ''
    : sanitizeChatText(
        String(msg?.name || (Number.isInteger(msg?.pilotId) ? `${copy.pilotFallback} #${msg.pilotId + 1}` : copy.pilotFallback)),
        32
      )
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
  let curLang = lang === 'zh-HK' ? 'zh-HK' : 'en'
  let isOnline = Boolean(online)
  let opened = false
  let visible = true
  let fadeTimer = null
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

  host.append(log, form, hint, mobileBtn)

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

  function open() {
    if (!visible) return false
    if (opened) {
      input.focus?.({preventScroll: true})
      return true
    }
    opened = true
    clearFadeTimer()
    host.classList.remove('is-faded')
    host.classList.add('is-open')
    form.hidden = false
    hint.hidden = false
    onOpenChange?.(true)
    input.focus?.({preventScroll: true})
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
    poke: wakeFeed,
    setVisible(next) {
      visible = Boolean(next)
      if (!visible && opened) close({clearInput: true})
      host.hidden = !visible
    },
    setLang(nextLang) {
      curLang = nextLang === 'zh-HK' ? 'zh-HK' : 'en'
      applyCopy()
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
    },
    getMessages: () => messages.slice(),
    getElements: () => ({root: host, log, form, input, sendBtn, mobileBtn}),
    dispose() {
      clearFadeTimer()
      if (opened) close({clearInput: true})
      form.removeEventListener('submit', onFormSubmit)
      input.removeEventListener('keydown', onInputKeyDown)
      input.removeEventListener('keyup', onInputKeyUp)
      form.removeEventListener('pointerdown', onStopPointer)
      form.removeEventListener('mousedown', onStopPointer)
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

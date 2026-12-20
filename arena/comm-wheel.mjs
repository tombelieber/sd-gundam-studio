import styles from './comm-wheel.css'
import {
  COMM_ITEMS,
  COMM_BY_ID,
  getCommItem,
  selectCommSlice,
  formatCommChatLine,
  formatCommBubble,
  collectOverheadEmotes,
  drawOverheadEmotes
} from './hud-tactical.mjs'

export {
  COMM_ITEMS,
  COMM_BY_ID,
  getCommItem,
  selectCommSlice,
  formatCommChatLine,
  formatCommBubble,
  collectOverheadEmotes,
  drawOverheadEmotes
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const COPY = {
  en: {
    cancel: 'Cancel',
    hintKey: 'C / ESC',
    caption: 'Move cursor to choose · Release C or Click',
    cooldown: s => `Wait ${s}s`,
    mobileBtn: 'Emote',
    mobileAria: 'Open communication wheel',
    wheelAria: 'Communication and action wheel'
  },
  'zh-HK': {
    cancel: '取消',
    hintKey: 'C / ESC',
    caption: '移動游標選擇 · 放開 C 或點擊觸發',
    cooldown: s => `冷卻 ${s}s`,
    mobileBtn: '動作',
    mobileAria: '開啟動作指令輪',
    wheelAria: '動作與通訊指令輪'
  }
}

function polarToSvg(degCompass, r) {
  const rad = ((degCompass - 90) * Math.PI) / 180
  return [r * Math.cos(rad), r * Math.sin(rad)]
}

/**
 * Generate an SVG annular wedge path for slice index 0..7 (12:00 clockwise).
 */
export function buildWedgePath(index, innerR = 56, outerR = 162, gapDeg = 2.6) {
  const centerDeg = index * 45
  const startDeg = centerDeg - 22.5 + gapDeg / 2
  const endDeg = centerDeg + 22.5 - gapDeg / 2
  const [ox1, oy1] = polarToSvg(startDeg, outerR)
  const [ox2, oy2] = polarToSvg(endDeg, outerR)
  const [ix2, iy2] = polarToSvg(endDeg, innerR)
  const [ix1, iy1] = polarToSvg(startDeg, innerR)
  return [
    `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    'Z'
  ].join(' ')
}

export function buildRimArcPath(index, rimR = 166, gapDeg = 4.2) {
  const centerDeg = index * 45
  const startDeg = centerDeg - 22.5 + gapDeg / 2
  const endDeg = centerDeg + 22.5 - gapDeg / 2
  const [x1, y1] = polarToSvg(startDeg, rimR)
  const [x2, y2] = polarToSvg(endDeg, rimR)
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rimR} ${rimR} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS
    ? document.createElementNS(SVG_NS, tag)
    : document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v))
  }
  return el
}

/**
 * Mount a 100% Overwatch-style 8-slice Communication & Action Wheel.
 * Supports hold-C + flick + release-C, quick-tap-C sticky mode, pointer-lock deltas, unlocked mouse, and touch taps.
 */
export function createCommWheel(root, {
  lang = 'en',
  deadzone = 26,
  maxRadius = 136,
  tapThresholdMs = 220,
  cooldownMs = 1200,
  showMobileToggle = true,
  getUltPct = null,
  onTrigger = null,
  onOpenChange = null
} = {}) {
  let curLang = lang === 'zh-HK' ? 'zh-HK' : 'en'
  let opened = false
  let sticky = false
  let visible = true
  let openedAt = 0
  let lastTriggerAt = -Infinity
  let selected = -1
  let vx = 0
  let vy = 0
  let pointerAngleDeg = 0
  let cooldownTimer = null

  const style = document.createElement('style')
  style.textContent = styles
  document.head.append(style)

  const ownContainer = !root || root === document.body
  const host = ownContainer ? document.createElement('div') : root
  host.classList.add('cwheel-root')
  if (ownContainer) (root || document.body).append(host)

  const backdrop = document.createElement('div')
  backdrop.className = 'cwheel-backdrop'
  backdrop.hidden = true
  backdrop.setAttribute('role', 'dialog')
  backdrop.setAttribute('aria-modal', 'false')

  const stage = document.createElement('div')
  stage.className = 'cwheel-stage'

  const svg = createSvgEl('svg', {
    class: 'cwheel-svg',
    viewBox: '-180 -180 360 360',
    'aria-hidden': 'true'
  })

  const wedges = []
  const rims = []
  for (let i = 0; i < COMM_ITEMS.length; i++) {
    const item = COMM_ITEMS[i]
    const wedge = createSvgEl('path', {
      class: 'cwheel-wedge',
      d: buildWedgePath(i),
      'data-index': i,
      'data-id': item.id,
      'data-tone': item.tone
    })
    const rim = createSvgEl('path', {
      class: 'cwheel-wedge-rim',
      d: buildRimArcPath(i),
      'data-tone': item.tone
    })
    svg.append(wedge, rim)
    wedges.push(wedge)
    rims.push(rim)
  }

  // Directional pointer chevron orbiting just outside the center hub
  const pointer = createSvgEl('polygon', {
    class: 'cwheel-pointer',
    points: '0,-55 -6,-45 6,-45'
  })
  svg.append(pointer)

  // HTML radial label overlay (crisp subpixel typography & native emoji)
  const itemsLayer = document.createElement('div')
  itemsLayer.className = 'cwheel-items'
  const itemNodes = COMM_ITEMS.map((item, i) => {
    const [x, y] = polarToSvg(item.angleDeg, 110)
    const node = document.createElement('div')
    node.className = 'cwheel-item'
    node.dataset.index = String(i)
    node.dataset.id = item.id
    node.style.left = `${(50 + (x / 360) * 100).toFixed(2)}%`
    node.style.top = `${(50 + (y / 360) * 100).toFixed(2)}%`

    const icon = document.createElement('span')
    icon.className = 'cwheel-item-icon'
    icon.textContent = item.icon

    const label = document.createElement('span')
    label.className = 'cwheel-item-label'

    const sub = document.createElement('span')
    sub.className = 'cwheel-item-sub'

    node.append(icon, label, sub)
    itemsLayer.append(node)
    return {node, icon, label, sub, item}
  })

  // Center cancel / preview hub
  const hub = document.createElement('button')
  hub.type = 'button'
  hub.className = 'cwheel-hub'
  const hubIcon = document.createElement('span')
  hubIcon.className = 'cwheel-hub-icon'
  const hubTitle = document.createElement('span')
  hubTitle.className = 'cwheel-hub-title'
  const hubSub = document.createElement('span')
  hubSub.className = 'cwheel-hub-sub'
  hub.append(hubIcon, hubTitle, hubSub)

  const caption = document.createElement('div')
  caption.className = 'cwheel-caption'

  stage.append(svg, itemsLayer, hub, caption)
  backdrop.append(stage)

  const mobileBtn = document.createElement('button')
  mobileBtn.type = 'button'
  mobileBtn.className = 'cwheel-mobile-btn'
  mobileBtn.hidden = !showMobileToggle
  const mobileIcon = document.createElement('span')
  mobileIcon.textContent = '👋'
  mobileIcon.setAttribute('aria-hidden', 'true')
  const mobileLabel = document.createElement('span')
  mobileBtn.append(mobileIcon, mobileLabel)

  host.append(backdrop, mobileBtn)

  function getCopy() {
    return COPY[curLang] || COPY.en
  }

  function currentUltPct() {
    const raw = typeof getUltPct === 'function' ? getUltPct() : 0
    if (!Number.isFinite(raw)) return 0
    return Math.max(0, Math.min(100, Math.round(raw)))
  }

  function getCooldownRemaining(now = performance.now()) {
    const rem = cooldownMs - (now - lastTriggerAt)
    return rem > 0 ? rem : 0
  }

  function updateVisualState(now = performance.now()) {
    const c = getCopy()
    const zh = curLang === 'zh-HK'
    const ultPct = currentUltPct()
    const cdRem = getCooldownRemaining(now)

    for (let i = 0; i < COMM_ITEMS.length; i++) {
      const active = i === selected
      wedges[i].classList.toggle('is-active', active)
      rims[i].classList.toggle('is-active', active)
      itemNodes[i].node.classList.toggle('is-active', active)
      if (COMM_ITEMS[i].id === 'ult') {
        itemNodes[i].sub.textContent = `${ultPct}%`
      } else {
        itemNodes[i].sub.textContent = ''
      }
    }

    if (selected >= 0) {
      const activeItem = COMM_ITEMS[selected]
      pointer.classList.add('is-visible')
      pointer.setAttribute('data-tone', activeItem.tone)
      pointer.setAttribute('transform', `rotate(${pointerAngleDeg.toFixed(1)})`)
      hub.dataset.active = 'true'
      hub.dataset.tone = activeItem.tone
      hubIcon.textContent = activeItem.icon
      hubTitle.textContent = zh ? activeItem.zh : activeItem.en
      if (cdRem > 0) {
        hub.classList.add('is-cooldown')
        hubSub.textContent = c.cooldown((cdRem / 1000).toFixed(1))
      } else {
        hub.classList.remove('is-cooldown')
        hubSub.textContent = activeItem.id === 'ult' ? `${ultPct}%` : ''
      }
    } else {
      pointer.classList.remove('is-visible')
      hub.dataset.active = 'false'
      delete hub.dataset.tone
      hubIcon.textContent = ''
      hubTitle.textContent = c.cancel
      if (cdRem > 0) {
        hub.classList.add('is-cooldown')
        hubSub.textContent = c.cooldown((cdRem / 1000).toFixed(1))
      } else {
        hub.classList.remove('is-cooldown')
        hubSub.textContent = c.hintKey
      }
    }
  }

  function applyCopy() {
    const c = getCopy()
    const zh = curLang === 'zh-HK'
    host.lang = curLang
    backdrop.setAttribute('aria-label', c.wheelAria)
    caption.textContent = c.caption
    mobileLabel.textContent = c.mobileBtn
    mobileBtn.setAttribute('aria-label', c.mobileAria)
    for (const entry of itemNodes) {
      entry.label.textContent = zh ? entry.item.zh : entry.item.en
    }
    updateVisualState()
  }

  function open({sticky: nextSticky = false, now = performance.now()} = {}) {
    if (!visible) return false
    opened = true
    sticky = Boolean(nextSticky)
    openedAt = now
    vx = 0
    vy = 0
    selected = -1
    backdrop.hidden = false
    host.classList.add('is-open')
    updateVisualState(now)
    onOpenChange?.(true)
    return true
  }

  function close() {
    if (!opened) return false
    opened = false
    sticky = false
    selected = -1
    vx = 0
    vy = 0
    backdrop.hidden = true
    host.classList.remove('is-open')
    if (cooldownTimer != null) {
      clearTimeout(cooldownTimer)
      cooldownTimer = null
    }
    onOpenChange?.(false)
    return true
  }

  function triggerIndex(index, now = performance.now()) {
    if (!Number.isInteger(index) || index < 0 || index >= COMM_ITEMS.length) return null
    const cdRem = getCooldownRemaining(now)
    if (cdRem > 0) {
      updateVisualState(now)
      return null
    }
    const item = COMM_ITEMS[index]
    const ultPct = currentUltPct()
    const extra = item.id === 'ult' ? {ultPct} : null
    lastTriggerAt = now
    const payload = {
      emoteId: item.id,
      item,
      ultPct,
      extra,
      chatText: formatCommChatLine(item.id, {lang: curLang, ultPct}),
      bubbleText: formatCommBubble(item.id, {lang: curLang, ultPct})
    }
    close()
    onTrigger?.(payload)
    return payload
  }

  function setVector(nx, ny, now = performance.now()) {
    const r = Math.hypot(nx, ny)
    if (r > maxRadius && r > 0) {
      const s = maxRadius / r
      vx = nx * s
      vy = ny * s
    } else {
      vx = nx
      vy = ny
    }
    const next = selectCommSlice(vx, vy, deadzone)
    if (next >= 0) {
      pointerAngleDeg = ((Math.atan2(vx, -vy) * 180) / Math.PI + 360) % 360
    }
    selected = next
    updateVisualState(now)
    return selected
  }

  function moveDelta(dx, dy, now = performance.now()) {
    if (!opened) return -1
    return setVector(vx + (Number(dx) || 0), vy + (Number(dy) || 0), now)
  }

  function movePointer(clientX, clientY, now = performance.now()) {
    if (!opened) return -1
    const rect = stage.getBoundingClientRect?.()
    const cx = rect && rect.width > 0 ? rect.left + rect.width / 2 : (globalThis.innerWidth || 1280) / 2
    const cy = rect && rect.height > 0 ? rect.top + rect.height / 2 : (globalThis.innerHeight || 720) / 2
    return setVector(clientX - cx, clientY - cy, now)
  }

  function handleCommMove(dx, dy, event = null, now = performance.now()) {
    if (!opened) return -1
    const locked = Boolean(typeof document !== 'undefined' && document.pointerLockElement)
    if (!locked && event && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
      return movePointer(event.clientX, event.clientY, now)
    }
    return moveDelta(dx, dy, now)
  }

  function pressKey(now = performance.now()) {
    if (opened && sticky) {
      close()
      return false
    }
    if (opened) return true
    return open({sticky: false, now})
  }

  function releaseKey(now = performance.now()) {
    if (!opened) return null
    if (selected >= 0) {
      const res = triggerIndex(selected, now)
      if (opened) close()
      return res
    }
    if (!sticky && now - openedAt < tapThresholdMs) {
      sticky = true
      return null
    }
    close()
    return null
  }

  function handleCommKey(down, now = performance.now()) {
    return down ? pressKey(now) : releaseKey(now)
  }

  function confirm(now = performance.now()) {
    if (!opened) return null
    if (selected >= 0) return triggerIndex(selected, now)
    close()
    return null
  }

  const onBackdropMove = e => {
    if (!opened) return
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      movePointer(e.clientX, e.clientY)
    }
  }

  const onBackdropDown = e => {
    if (!opened) return
    e.stopPropagation()
    const targetIdx = e.target?.getAttribute?.('data-index')
    if (targetIdx != null && targetIdx !== '') {
      const parsed = Number(targetIdx)
      if (Number.isInteger(parsed)) {
        selected = parsed
        triggerIndex(parsed)
        return
      }
    }
    if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) {
      movePointer(e.clientX, e.clientY)
    }
    confirm()
  }

  const onHubClick = e => {
    e.preventDefault()
    e.stopPropagation()
    close()
  }

  const onMobileClick = e => {
    e.preventDefault()
    e.stopPropagation()
    open({sticky: true})
  }

  const onStopPointer = e => e.stopPropagation()

  const onKeyDown = e => {
    if (!opened) return
    if (e.key === 'Escape' || e.code === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation?.()
      close()
    }
  }

  backdrop.addEventListener('pointermove', onBackdropMove)
  backdrop.addEventListener('pointerdown', onBackdropDown)
  hub.addEventListener('pointerdown', onStopPointer)
  hub.addEventListener('click', onHubClick)
  mobileBtn.addEventListener('pointerdown', onStopPointer)
  mobileBtn.addEventListener('click', onMobileClick)
  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('keydown', onKeyDown, true)
  }

  applyCopy()

  return {
    open,
    close,
    pressKey,
    releaseKey,
    handleCommKey,
    moveDelta,
    movePointer,
    handleCommMove,
    confirm,
    triggerIndex,
    isOpen: () => opened,
    isSticky: () => sticky,
    getSelectedIndex: () => selected,
    getCooldownRemaining,
    setVisible(next) {
      visible = Boolean(next)
      if (!visible && opened) close()
      host.hidden = !visible
    },
    setLang(nextLang) {
      curLang = nextLang === 'zh-HK' ? 'zh-HK' : 'en'
      applyCopy()
    },
    getElements: () => ({root: host, backdrop, stage, svg, hub, mobileBtn, wedges, items: itemNodes}),
    dispose() {
      if (opened) close()
      backdrop.removeEventListener('pointermove', onBackdropMove)
      backdrop.removeEventListener('pointerdown', onBackdropDown)
      hub.removeEventListener('pointerdown', onStopPointer)
      hub.removeEventListener('click', onHubClick)
      mobileBtn.removeEventListener('pointerdown', onStopPointer)
      mobileBtn.removeEventListener('click', onMobileClick)
      if (typeof globalThis.removeEventListener === 'function') {
        globalThis.removeEventListener('keydown', onKeyDown, true)
      }
      style.remove()
      if (ownContainer) host.remove()
      else {
        host.replaceChildren()
        host.classList.remove('cwheel-root', 'is-open')
      }
    }
  }
}

export const EXCLUDED_TOUCH_SELECTORS = [
  '.pilot-stick',
  '.pilot-actions',
  '.pilot-weapons',
  '.pilot-defense',
  '.pilot-tools',
  '.pilot-scope-zoom'
]

export const THERMAL_INTERVAL_MS = 24.0
export const THERMAL_DURATION_MS = 3000
export const THERMAL_RECOVERY_MS = 18.5
export const THERMAL_RECOVERY_DURATION_MS = 4000
export const VIRTUAL_SPAN = 4096
export const VIRTUAL_CENTER = VIRTUAL_SPAN / 2

const THERMAL_WINDOW_SIZE = 32
const THERMAL_MAX_SAMPLE_MS = 500
const WAKE_INTERVAL_MS = 240
const RECENTER_IDLE_MS = 140
const EDGE_MARGIN_PX = 96
const IOS_UA_RE = /\b(?:iPhone|iPad|iPod)\b/i
const ANDROID_UA_RE = /Android/i
const NON_SAFARI_UA_RE = /\b(?:Chrome|Chromium|CriOS|FxiOS|Edg|EdgiOS|OPR|Firefox)\b/i

const defaultNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function')
  ? performance.now()
  : Date.now()

function readIos120Param(search) {
  if (!search) return null
  try {
    const raw = String(search)
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw)
    return params.get('ios120')
  } catch {
    return null
  }
}

export function detectIosProMotionSupport({
  userAgent,
  maxTouchPoints,
  platform,
  search,
  setting = 'auto',
  allowAdaptiveIos120 = false
} = {}) {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  const mtp = maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0)
  const plat = platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')
  const srch = search ?? (typeof location !== 'undefined' ? location.search : '')
  const opt = setting ?? 'auto'
  const param = readIos120Param(srch)

  if (param === '0' || opt === 'off') return false
  if (param === '1') return true
  if (ANDROID_UA_RE.test(ua)) return false

  const isIosDevice = IOS_UA_RE.test(ua)
  const isIpadOs = plat === 'MacIntel' && Number(mtp) > 1 && !NON_SAFARI_UA_RE.test(ua)
  if (!isIosDevice && !isIpadOs) return false

  if (opt === 'on') return true
  return opt === 'auto' && allowAdaptiveIos120 === true
}

export function computeLookDelta(scrollLeft, scrollTop, lastLeft, lastTop, sensitivity = 1) {
  const s = Number.isFinite(sensitivity) ? sensitivity : 1
  // Natural iOS touch scroll: dragging finger right decreases scrollLeft (positive yaw);
  // dragging finger up increases scrollTop (positive pitch).
  const rawDx = lastLeft - scrollLeft
  const rawDy = scrollTop - lastTop
  return {
    dx: Number.isFinite(rawDx) ? rawDx * s : 0,
    dy: Number.isFinite(rawDy) ? rawDy * s : 0
  }
}

function medianOf(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) * 0.5
}

function averageOf(values) {
  let sum = 0
  for (let i = 0; i < values.length; i++) sum += values[i]
  return values.length ? sum / values.length : 0
}

function pointInRect(x, y, r) {
  return r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}

export function createIosProMotionController({
  container,
  onLookDelta,
  getExcludedRects,
  search,
  setting = 'auto',
  allowAdaptiveIos120 = false,
  userAgent,
  maxTouchPoints,
  platform,
  sensitivity = 1,
  useLookOverlay = true,
  now = defaultNow,
  scheduleFrame,
  cancelFrame,
  createChannel
} = {}) {
  const envOpts = { userAgent, maxTouchPoints, platform, search }
  let currentSetting = setting ?? 'auto'
  let adaptiveAllowed = allowAdaptiveIos120 === true
  let supported = detectIosProMotionSupport({ ...envOpts, setting: currentSetting, allowAdaptiveIos120: adaptiveAllowed })
  let combat = false
  let paused = false
  let hidden = false
  let thermalBackoff = false
  let suspended = false
  let suspendReason = ''
  let disposed = false
  const lookOverlayEnabled = useLookOverlay !== false
  let lookSensitivity = Number.isFinite(sensitivity) ? Math.max(0.2, Math.min(4, sensitivity)) : 1
  let lookDeltasSent = 0

  // Thermal / Low Power Mode tracking
  const intervals = []
  let slowElapsedMs = 0
  let fastElapsedMs = 0
  let lookListenersAttached = false

  // Scroll look tracking
  let lastLeft = VIRTUAL_CENTER
  let lastTop = VIRTUAL_CENTER
  let lastLookAt = now()
  let touchingLook = false
  let excludedTouch = false
  let ignoreRecenterEvent = false
  let recenterTimer = null

  // Wake loop tracking
  let wakeRaf = null
  let wakeTimer = null
  let lastWakeAt = -Infinity
  let wakeTargetHigh = true

  // DOM nodes (mounted ONLY when supported === true)
  let wakeEl = null
  let lookEl = null
  let styleEl = null
  let mounted = false

  // MessageChannel port support for direct 120Hz Render Worker streaming
  let ownedChannel = null
  let lookPort = null

  const raf = scheduleFrame ?? (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    ? fn => window.requestAnimationFrame(fn)
    : null)
  const caf = cancelFrame ?? (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function'
    ? id => window.cancelAnimationFrame(id)
    : null)

  const canUseDom = () => typeof document !== 'undefined' && typeof document.createElement === 'function'
  const resolveContainer = () => container ?? (typeof document !== 'undefined' ? document.body : null)

  function isEligible() {
    return !disposed && !suspended && supported && combat && !paused && !hidden && currentSetting !== 'off'
  }

  function isWakeActive() {
    return isEligible() && !thermalBackoff
  }

  function isLookActive() {
    return isEligible()
  }

  function isPointExcluded(clientX, clientY) {
    if (typeof getExcludedRects !== 'function') return false
    const rects = getExcludedRects()
    if (!Array.isArray(rects) || !rects.length) return false
    for (let i = 0; i < rects.length; i++) {
      if (pointInRect(clientX, clientY, rects[i])) return true
    }
    return false
  }

  function applyScrollPosition(el, left, top, smooth = false) {
    if (!el) return
    if (typeof el.scrollTo === 'function') {
      try {
        el.scrollTo({ left, top, behavior: smooth ? 'smooth' : 'instant' })
        return
      } catch {
        // Older WebKit rejects behavior: 'instant'; fall back to direct assignment.
      }
    }
    if ('scrollLeft' in el) el.scrollLeft = left
    if ('scrollTop' in el) el.scrollTop = top
  }

  function clearRecenterTimer() {
    if (recenterTimer !== null) {
      clearTimeout(recenterTimer)
      recenterTimer = null
    }
  }

  function recenter() {
    clearRecenterTimer()
    lastLeft = VIRTUAL_CENTER
    lastTop = VIRTUAL_CENTER
    if (!lookEl) return
    const curLeft = Number(lookEl.scrollLeft) || 0
    const curTop = Number(lookEl.scrollTop) || 0
    if (Math.abs(curLeft - VIRTUAL_CENTER) <= 1 && Math.abs(curTop - VIRTUAL_CENTER) <= 1) return
    ignoreRecenterEvent = true
    applyScrollPosition(lookEl, VIRTUAL_CENTER, VIRTUAL_CENTER, false)
  }

  function scheduleRecenter() {
    clearRecenterTimer()
    if (disposed || touchingLook) return
    recenterTimer = setTimeout(() => {
      recenterTimer = null
      if (!touchingLook) recenter()
    }, RECENTER_IDLE_MS)
  }

  function emitDelta(dx, dy, timestamp = now()) {
    if (!isLookActive()) return false
    if (!dx && !dy) return false
    const dt = Math.max(0, timestamp - lastLookAt)
    lastLookAt = timestamp
    lookDeltasSent++
    if (typeof onLookDelta === 'function') {
      onLookDelta(dx, dy, dt)
    }
    if (lookPort && typeof lookPort.postMessage === 'function') {
      try {
        lookPort.postMessage({ type: 'look', dx, dy, t: timestamp })
      } catch {
        // Detached or closed port must never break input loop.
      }
    }
    return true
  }

  function processScroll(scrollLeft, scrollTop, timestamp = now()) {
    if (disposed) return { dx: 0, dy: 0 }
    if (ignoreRecenterEvent) {
      ignoreRecenterEvent = false
      if (Math.abs(scrollLeft - VIRTUAL_CENTER) <= 2 && Math.abs(scrollTop - VIRTUAL_CENTER) <= 2) {
        lastLeft = VIRTUAL_CENTER
        lastTop = VIRTUAL_CENTER
        return { dx: 0, dy: 0 }
      }
    }
    if (!isLookActive() || excludedTouch) {
      lastLeft = scrollLeft
      lastTop = scrollTop
      return { dx: 0, dy: 0 }
    }
    const { dx, dy } = computeLookDelta(scrollLeft, scrollTop, lastLeft, lastTop, lookSensitivity)
    lastLeft = scrollLeft
    lastTop = scrollTop
    if (dx !== 0 || dy !== 0) {
      emitDelta(dx, dy, timestamp)
    }
    // Only snap-recenter mid-scroll if approaching a virtual boundary so inertia is never interrupted.
    if (
      scrollLeft < EDGE_MARGIN_PX || scrollLeft > VIRTUAL_SPAN - EDGE_MARGIN_PX ||
      scrollTop < EDGE_MARGIN_PX || scrollTop > VIRTUAL_SPAN - EDGE_MARGIN_PX
    ) {
      recenter()
    } else {
      scheduleRecenter()
    }
    return { dx, dy }
  }

  function onLookScroll() {
    if (!lookEl) return
    processScroll(Number(lookEl.scrollLeft) || 0, Number(lookEl.scrollTop) || 0, now())
  }

  function onLookScrollEnd() {
    if (!touchingLook) recenter()
  }

  function onLookTouchStart(e) {
    touchingLook = true
    clearRecenterTimer()
    const t = e?.touches?.[0]
    if (t && isPointExcluded(t.clientX, t.clientY)) {
      excludedTouch = true
    } else {
      excludedTouch = false
      lastLookAt = now()
      if (lookEl) {
        lastLeft = Number(lookEl.scrollLeft) || VIRTUAL_CENTER
        lastTop = Number(lookEl.scrollTop) || VIRTUAL_CENTER
      }
    }
  }

  function onLookTouchEnd() {
    touchingLook = false
    excludedTouch = false
    scheduleRecenter()
  }

  function stopWakeLoop() {
    if (wakeRaf !== null && caf) {
      caf(wakeRaf)
    }
    wakeRaf = null
    if (wakeTimer !== null) {
      clearTimeout(wakeTimer)
      wakeTimer = null
    }
  }

  function tickWake() {
    if (!isWakeActive() || !wakeEl) {
      stopWakeLoop()
      return
    }
    const t = now()
    if (t - lastWakeAt >= WAKE_INTERVAL_MS) {
      lastWakeAt = t
      wakeTargetHigh = !wakeTargetHigh
      applyScrollPosition(wakeEl, 0, wakeTargetHigh ? 40 : 4, true)
    }
    if (raf) {
      wakeRaf = raf(tickWake)
    } else {
      wakeTimer = setTimeout(() => {
        wakeTimer = null
        tickWake()
      }, WAKE_INTERVAL_MS)
    }
  }

  function syncDomState() {
    if (!mounted) return
    const lookOn = isLookActive()
    const domLookOn = lookOn && lookOverlayEnabled
    if (lookEl) {
      lookEl.hidden = !domLookOn
      if (lookEl.style) {
        lookEl.style.pointerEvents = domLookOn ? 'auto' : 'none'
      }
      if (domLookOn) {
        recenter()
      } else {
        touchingLook = false
        excludedTouch = false
        clearRecenterTimer()
      }
    }
    if (isWakeActive() && wakeEl) {
      if (wakeRaf === null && wakeTimer === null) {
        lastWakeAt = -Infinity
        if (raf) wakeRaf = raf(tickWake)
        else tickWake()
      }
    } else {
      stopWakeLoop()
    }
  }

  function mountDom() {
    if (mounted || disposed || !supported || !canUseDom()) return
    const parent = resolveContainer()
    if (!parent || typeof parent.append !== 'function') return

    // Minimal style rule to hide scrollbars cleanly on the invisible look surface.
    if (typeof document.head?.append === 'function') {
      styleEl = document.createElement('style')
      if (styleEl.dataset) styleEl.dataset.iosPromotionStyle = '1'
      else styleEl.setAttribute?.('data-ios-promotion-style', '1')
      styleEl.textContent = '.ios-promotion-wake::-webkit-scrollbar,.ios-promotion-look::-webkit-scrollbar{display:none}'
      document.head.append(styleEl)
    }

    // 2x2px fixed off-edge smooth-scroll wake element to nudge iOS ProMotion to 120Hz.
    // Must use overflow:scroll (never hidden) so WebKit treats it as a real scrollable
    // compositor layer and keeps ProMotion elevated at 120Hz during combat.
    wakeEl = document.createElement('div')
    wakeEl.className = 'ios-promotion-wake'
    wakeEl.setAttribute?.('aria-hidden', 'true')
    if (wakeEl.dataset) wakeEl.dataset.iosPromotionWake = '1'
    else wakeEl.setAttribute?.('data-ios-promotion-wake', '1')
    if (wakeEl.style) {
      Object.assign(wakeEl.style, {
        position: 'fixed',
        left: '0px',
        top: '0px',
        width: '2px',
        height: '2px',
        opacity: '0.001',
        pointerEvents: 'none',
        overflow: 'scroll',
        webkitOverflowScrolling: 'touch',
        scrollbarWidth: 'none',
        zIndex: '0',
        contain: 'strict'
      })
    }
    const wakeSpacer = document.createElement('div')
    if (wakeSpacer.style) {
      wakeSpacer.style.width = '2px'
      wakeSpacer.style.height = '120px'
    }
    wakeEl.append?.(wakeSpacer)
    parent.append(wakeEl)

    // Right-side native compositor scroll look surface stacked BELOW .pilot-controls (z-index: 8).
    lookEl = document.createElement('div')
    lookEl.className = 'ios-promotion-look'
    lookEl.hidden = true
    lookEl.setAttribute?.('aria-hidden', 'true')
    if (lookEl.dataset) lookEl.dataset.iosPromotionLook = '1'
    else lookEl.setAttribute?.('data-ios-promotion-look', '1')
    if (lookEl.style) {
      Object.assign(lookEl.style, {
        position: 'fixed',
        left: '42%',
        right: '0px',
        top: '0px',
        bottom: '0px',
        zIndex: '7',
        overflow: 'scroll',
        webkitOverflowScrolling: 'touch',
        overscrollBehavior: 'contain',
        touchAction: 'pan-x pan-y',
        scrollbarWidth: 'none',
        background: 'transparent',
        pointerEvents: 'none'
      })
    }
    const lookSpacer = document.createElement('div')
    if (lookSpacer.style) {
      Object.assign(lookSpacer.style, {
        width: `${VIRTUAL_SPAN}px`,
        height: `${VIRTUAL_SPAN}px`,
        pointerEvents: 'none'
      })
    }
    lookEl.append?.(lookSpacer)
    attachLookListeners()
    parent.append(lookEl)
    applyScrollPosition(lookEl, VIRTUAL_CENTER, VIRTUAL_CENTER, false)

    mounted = true
    syncDomState()
  }

  function attachLookListeners() {
    if (!lookEl || lookListenersAttached) return
    lookEl.addEventListener?.('scroll', onLookScroll, { passive: true })
    lookEl.addEventListener?.('scrollend', onLookScrollEnd, { passive: true })
    lookEl.addEventListener?.('touchstart', onLookTouchStart, { passive: true })
    lookEl.addEventListener?.('touchend', onLookTouchEnd, { passive: true })
    lookEl.addEventListener?.('touchcancel', onLookTouchEnd, { passive: true })
    lookListenersAttached = true
  }

  function detachLookListeners() {
    if (!lookEl || !lookListenersAttached) return
    try {
      lookEl.removeEventListener?.('scroll', onLookScroll)
      lookEl.removeEventListener?.('scrollend', onLookScrollEnd)
      lookEl.removeEventListener?.('touchstart', onLookTouchStart)
      lookEl.removeEventListener?.('touchend', onLookTouchEnd)
      lookEl.removeEventListener?.('touchcancel', onLookTouchEnd)
    } catch {}
    lookListenersAttached = false
  }

  function unmountDom() {
    stopWakeLoop()
    clearRecenterTimer()
    if (lookEl) {
      detachLookListeners()
      lookEl.remove?.()
      lookEl = null
    }
    if (wakeEl) {
      wakeEl.remove?.()
      wakeEl = null
    }
    if (styleEl) {
      styleEl.remove?.()
      styleEl = null
    }
    mounted = false
  }

  function suspend(reason = 'watchdog') {
    if (disposed || suspended) return getState()
    suspended = true
    suspendReason = String(reason || 'watchdog')
    touchingLook = false
    excludedTouch = false
    try { stopWakeLoop() } catch {}
    try { clearRecenterTimer() } catch {}
    detachLookListeners()
    if (lookEl) {
      try { lookEl.hidden = true } catch {}
      try { if (lookEl.style) lookEl.style.pointerEvents = 'none' } catch {}
    }
    return getState()
  }

  function resume() {
    if (disposed || !suspended) return getState()
    suspended = false
    suspendReason = ''
    if (supported && !mounted) mountDom()
    else attachLookListeners()
    resetThermalBackoff()
    return getState()
  }

  function resetThermalBackoff() {
    thermalBackoff = false
    intervals.length = 0
    slowElapsedMs = 0
    fastElapsedMs = 0
    syncDomState()
  }

  function recordFrameInterval(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return false
    if (ms > THERMAL_MAX_SAMPLE_MS) {
      // Tab background / long stall resets sustained slow window instead of tripping falsely.
      slowElapsedMs = 0
      fastElapsedMs = 0
      intervals.length = 0
      return false
    }
    if (!isEligible()) return false

    if (thermalBackoff) {
      if (ms <= THERMAL_RECOVERY_MS) {
        fastElapsedMs += ms
        if (fastElapsedMs >= THERMAL_RECOVERY_DURATION_MS) {
          resetThermalBackoff()
        }
      } else {
        fastElapsedMs = 0
      }
      return false
    }

    intervals.push(ms)
    if (intervals.length > THERMAL_WINDOW_SIZE) intervals.shift()

    const median = medianOf(intervals)
    const avg = averageOf(intervals)
    if (median >= THERMAL_INTERVAL_MS && avg >= THERMAL_INTERVAL_MS) {
      slowElapsedMs += ms
      if (intervals.length >= 4 && slowElapsedMs >= THERMAL_DURATION_MS) {
        thermalBackoff = true
        fastElapsedMs = 0
        stopWakeLoop()
        return true
      }
    } else {
      slowElapsedMs = 0
    }
    return false
  }

  function setActive(opts = {}) {
    if (disposed) return getState()
    let supportChanged = false
    if (opts.setting !== undefined && opts.setting !== currentSetting) {
      currentSetting = opts.setting
      suspended = false
      suspendReason = ''
      supportChanged = true
    }
    if (opts.allowAdaptiveIos120 !== undefined && Boolean(opts.allowAdaptiveIos120) !== adaptiveAllowed) {
      adaptiveAllowed = Boolean(opts.allowAdaptiveIos120)
      supportChanged = true
    }
    if (supportChanged) {
      const nextSupported = detectIosProMotionSupport({ ...envOpts, setting: currentSetting, allowAdaptiveIos120: adaptiveAllowed })
      supported = nextSupported
      resetThermalBackoff()
      if (!supported) unmountDom()
    }
    if (opts.combat !== undefined) combat = Boolean(opts.combat)
    if (opts.paused !== undefined) paused = Boolean(opts.paused)
    if (opts.hidden !== undefined) hidden = Boolean(opts.hidden)

    if (supported && !suspended && !mounted) mountDom()
    syncDomState()
    return getState()
  }

  function setSensitivity(s) {
    if (Number.isFinite(s)) {
      lookSensitivity = Math.max(0.2, Math.min(4, s))
    }
    return lookSensitivity
  }

  function attachLookPort(port) {
    if (ownedChannel) {
      try { ownedChannel.port1?.close?.() } catch {}
      try { ownedChannel.port2?.close?.() } catch {}
      ownedChannel = null
    }
    lookPort = port || null
    return lookPort
  }

  function getLookPort() {
    if (ownedChannel) return ownedChannel.port2
    if (lookPort) return lookPort
    const factory = createChannel ?? (typeof MessageChannel === 'function' ? () => new MessageChannel() : null)
    if (!factory) return null
    ownedChannel = factory()
    lookPort = ownedChannel.port1
    return ownedChannel.port2
  }

  function getState() {
    const wakeActive = isWakeActive()
    const lookActive = isLookActive()
    return {
      supported,
      active: wakeActive || lookActive,
      wakeActive,
      lookActive,
      thermalBackoff,
      lookDeltasSent
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    unmountDom()
    if (ownedChannel) {
      try { ownedChannel.port1?.close?.() } catch {}
      try { ownedChannel.port2?.close?.() } catch {}
      ownedChannel = null
    }
    lookPort = null
  }

  if (supported) mountDom()

  return {
    setActive,
    suspend,
    resume,
    isSuspended: () => suspended,
    getSuspendReason: () => suspendReason,
    recordFrameInterval,
    resetThermalBackoff,
    setSensitivity,
    getLookPort,
    attachLookPort,
    getState,
    isPointExcluded,
    processScroll,
    recenter,
    dispose
  }
}

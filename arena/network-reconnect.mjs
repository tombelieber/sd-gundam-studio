export const RECONNECT_DELAYS_MS = Object.freeze([450, 1100, 2200, 4000])

const RECOVERABLE_REASONS = new Set([
  'Connection lost',
  'Connection timed out',
  'Unable to reach the arena',
  'Connection failed',
  'Network too slow',
  'Input limit exceeded',
  'Server busy. Try again.',
  'Server temporarily unavailable. Try again.'
])

export function isRecoverableDisconnect(reason, { reconnecting = false } = {}) {
  if (!reason || typeof reason !== 'string') return false
  if (RECOVERABLE_REASONS.has(reason)) return true
  if (reconnecting && reason === 'Already playing') return true
  return false
}

function waitDelay(ms, signal) {
  return new Promise(resolve => {
    if (signal?.aborted || ms <= 0) return resolve(!signal?.aborted)
    const done = ok => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve(ok)
    }
    const onAbort = () => done(false)
    const timer = setTimeout(() => done(true), ms)
    timer?.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function defaultWaitOnline(maxMs, signal) {
  return new Promise(resolve => {
    if (signal?.aborted) return resolve(false)
    if (typeof navigator === 'undefined' || navigator.onLine !== false) return resolve(true)
    const done = ok => {
      clearTimeout(timer)
      if (typeof removeEventListener === 'function') removeEventListener('online', onOnline)
      signal?.removeEventListener('abort', onAbort)
      resolve(ok)
    }
    const onOnline = () => done(true)
    const onAbort = () => done(false)
    const timer = setTimeout(() => done(true), maxMs)
    timer?.unref?.()
    if (typeof addEventListener === 'function') addEventListener('online', onOnline, { once: true })
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * In-place reconnect loop for dropped realtime sessions (DO deploys, infra
 * restarts, mobile network handoffs). Keeps gameplay canvas mounted while
 * backing off and stops immediately on fatal or user-aborted states.
 */
export function createReconnectController({
  delaysMs = RECONNECT_DELAYS_MS,
  jitterMs = 300,
  onlineWaitMs = 12000,
  random = Math.random,
  isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false,
  waitOnline = defaultWaitOnline,
  attemptConnect,
  onState,
  onGiveUp,
  signal
} = {}) {
  let active = false
  let pendingAbort = null

  function emit(state) {
    onState?.(state)
  }

  function cancel() {
    if (pendingAbort) {
      pendingAbort.abort()
      pendingAbort = null
    }
    if (active) {
      active = false
      emit({ active: false, attempt: 0, maxAttempts: delaysMs.length, waitingOnline: false, reason: '' })
    }
  }

  async function start(initialReason) {
    if (active || signal?.aborted) return false
    if (!isRecoverableDisconnect(initialReason)) {
      onGiveUp?.(initialReason)
      return false
    }
    active = true
    const maxAttempts = delaysMs.length
    const localAbort = new AbortController()
    pendingAbort = localAbort
    const onOuterAbort = () => localAbort.abort()
    signal?.addEventListener('abort', onOuterAbort, { once: true })

    let lastReason = initialReason
    let dropSlot = false
    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (localAbort.signal.aborted) return false
        emit({ active: true, attempt, maxAttempts, waitingOnline: false, reason: initialReason })
        const base = delaysMs[attempt - 1] ?? 1000
        const jitter = jitterMs > 0 ? Math.round(random() * jitterMs) : 0
        const waited = await waitDelay(base + jitter, localAbort.signal)
        if (!waited || localAbort.signal.aborted) return false

        if (!isOnline()) {
          emit({ active: true, attempt, maxAttempts, waitingOnline: true, reason: initialReason })
          const resumed = await waitOnline(onlineWaitMs, localAbort.signal)
          if (!resumed || localAbort.signal.aborted) return false
          emit({ active: true, attempt, maxAttempts, waitingOnline: false, reason: initialReason })
        }

        try {
          const ok = await attemptConnect({
            attempt,
            maxAttempts,
            dropSlot: dropSlot || attempt > 1,
            initialReason,
            signal: localAbort.signal
          })
          if (localAbort.signal.aborted) return false
          if (ok) {
            active = false
            pendingAbort = null
            emit({ active: false, attempt, maxAttempts, waitingOnline: false, reason: '' })
            return true
          }
        } catch (err) {
          if (localAbort.signal.aborted) return false
          lastReason = err?.message || 'Connection failed'
          if (lastReason === 'Room full' && attempt === 1) {
            // Public shard hit capacity during deploy rollover; retry without pinning the old slot.
            dropSlot = true
            continue
          }
          if (!isRecoverableDisconnect(lastReason, { reconnecting: true })) {
            active = false
            pendingAbort = null
            emit({ active: false, attempt, maxAttempts, waitingOnline: false, reason: '' })
            onGiveUp?.(lastReason)
            return false
          }
        }
      }
      if (!localAbort.signal.aborted) {
        active = false
        pendingAbort = null
        emit({ active: false, attempt: maxAttempts, maxAttempts, waitingOnline: false, reason: '' })
        onGiveUp?.(lastReason)
      }
      return false
    } finally {
      signal?.removeEventListener('abort', onOuterAbort)
      if (pendingAbort === localAbort) pendingAbort = null
      if (active) {
        active = false
        emit({ active: false, attempt: 0, maxAttempts, waitingOnline: false, reason: '' })
      }
    }
  }

  return {
    start,
    cancel,
    get active() { return active }
  }
}

export const DO_RETRY_DELAYS_MS = [200, 600, 1200]

const TRANSIENT_DO_RE = /network connection lost|durable object|reset|overloaded|timeout/i

export function isTransientDoError(err) {
  if (!err || typeof err !== 'object') return false
  if (err.retryable === true) return true
  return TRANSIENT_DO_RE.test(String(err.message || ''))
}

export async function withTimeout(promise, timeoutMs, message = 'Durable Object RPC timeout') {
  if (!(timeoutMs > 0)) return await promise
  let timer
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error(message), { retryable: true }))
    }, timeoutMs)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    clearTimeout(timer)
  }
}

export async function callDoWithRetry(
  getStub,
  fn,
  {
    delays = DO_RETRY_DELAYS_MS,
    sleep = ms => new Promise(r => setTimeout(r, ms)),
    attemptTimeoutMs = 0,
    timeoutMessage = 'Durable Object RPC timeout'
  } = {}
) {
  let lastErr
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const stub = getStub()
      return await withTimeout(Promise.resolve().then(() => fn(stub)), attemptTimeoutMs, timeoutMessage)
    } catch (err) {
      lastErr = err
      if (!isTransientDoError(err) || attempt === delays.length) throw err
      await sleep(delays[attempt])
    }
  }
  throw lastErr
}

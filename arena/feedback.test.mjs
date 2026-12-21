import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { SUPPORTED_LOCALES } from './locale.mjs'
import { createFeedbackStore, FEEDBACK_STATUSES } from './feedback-store.mjs'
import {
  FEEDBACK_CATEGORIES,
  feedbackRequest,
  formatFeedbackEmail,
  isValidEmail,
  notifyFeedback,
  validateFeedbackPayload
} from './feedback.mjs'
import { FEEDBACK_COPY, resolveFeedbackCopy } from './feedback-ui.mjs'

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') {
      return {
        shortCircuit: true,
        url: 'data:text/javascript,export class DurableObject { constructor(ctx, env){ this.ctx = ctx; this.env = env } }'
      }
    }
    return next(specifier, context)
  }
})
const { default: worker, PilotAccounts } = await import('./worker.mjs')
hook.deregister()

function sqliteBacking(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const kv = new Map()
  return {
    kv: { get: k => kv.get(k), put: (k, v) => kv.set(k, v) },
    sql: {
      exec(text, ...args) {
        if (text.startsWith('CREATE TABLE')) return db.exec(text)
        const result = db.prepare(text).all(...args)
        return { toArray: () => result }
      }
    },
    transactionSync(fn) {
      db.exec('BEGIN')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    }
  }
}

function makeEnv(t, extras = {}) {
  const objects = new Map()
  const env = {
    PILOTS: {
      idFromName: name => name,
      get: name => {
        if (!objects.has(name)) {
          const storage = sqliteBacking(t)
          objects.set(name, new PilotAccounts({ storage }, env))
        }
        return objects.get(name)
      }
    },
    ...extras
  }
  return { env, objects }
}

function postFeedback(body, { origin = 'https://sd-gundam-studio.tomtang3.ai', ip = '203.0.113.5', fetchSite = 'same-origin', method = 'POST' } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'Origin': origin,
    'CF-Connecting-IP': ip
  }
  if (fetchSite !== null) headers['Sec-Fetch-Site'] = fetchSite
  return new Request('https://sd-gundam-studio.tomtang3.ai/api/feedback', {
    method,
    headers,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  })
}

function collectStrings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj)
  else if (Array.isArray(obj)) for (const item of obj) collectStrings(item, out)
  else if (obj && typeof obj === 'object') for (const v of Object.values(obj)) collectStrings(v, out)
  return out
}

test('validateFeedbackPayload enforces bounds, strips control chars, and handles honeypot', () => {
  assert.equal(validateFeedbackPayload(null), null)
  assert.equal(validateFeedbackPayload({ category: 'other', message: 'hello world' }), null)
  assert.equal(validateFeedbackPayload({ category: 'bug', message: 'hi' }), null)
  assert.equal(validateFeedbackPayload({ category: 'bug', message: 'a'.repeat(1201) }), null)

  assert.deepEqual(validateFeedbackPayload({ category: 'idea', message: 'hi', website: 'spam.example' }), { honeypot: true })

  const ok = validateFeedbackPayload({
    category: 'BUG',
    message: 'Line 1\u0007\r\nLine 2\u0000',
    contact: ' pilot@example.com\u0007 ',
    surface: 'updates',
    locale: 'zh-HK',
    revision: 'abc123',
    viewport: '390x844',
    pilotName: 'Kira\u0007Yamato'
  })
  assert.equal(ok.honeypot, false)
  assert.equal(ok.category, 'bug')
  assert.equal(ok.message, 'Line 1\nLine 2')
  assert.equal(ok.contact, 'pilot@example.com')
  assert.equal(ok.surface, 'updates')
  assert.equal(ok.locale, 'zh-HK')
  assert.equal(ok.revision, 'abc123')
  assert.equal(ok.viewport, '390x844')
  assert.equal(ok.pilotName, 'KiraYamato')

  assert.equal(isValidEmail('pilot@example.com'), true)
  assert.equal(isValidEmail('@handle'), false)
  assert.equal(isValidEmail('bad\n@example.com'), false)
})

test('createFeedbackStore supports submit, rate limit, list filters, status updates, and delivery log', t => {
  const store = createFeedbackStore(sqliteBacking(t))
  const now = 1_700_000_000_000

  const r1 = store.submit({ category: 'bug', message: 'First bug report', contact: 'a@b.com', pilot: 'Ace', surface: 'hangar', locale: 'en' }, 'hash-a', now)
  const r2 = store.submit({ category: 'idea', message: 'Add new stage', contact: '', pilot: '', surface: 'updates', locale: 'zh-HK' }, 'hash-a', now + 1000)
  const r3 = store.submit({ category: 'praise', message: 'Super smooth flight', contact: '', pilot: 'Pilot 2', surface: 'hangar', locale: 'ja' }, 'hash-a', now + 2000)
  const r4 = store.submit({ category: 'balance', message: 'Should be rate limited', contact: '', pilot: '', surface: 'hangar', locale: 'en' }, 'hash-a', now + 3000)

  assert.equal(r1.accepted, true)
  assert.equal(r2.accepted, true)
  assert.equal(r3.accepted, true)
  assert.equal(r4.accepted, false)
  assert.equal(r4.error, 'rate')

  assert.equal(store.updateStatus(r1.id, 'planned').ok, true)
  assert.equal(store.updateStatus(r1.id, 'invalid-status').ok, false)
  assert.equal(store.recordDelivery(r1.id, 'email:ok').ok, true)

  const all = store.list()
  assert.equal(all.items.length, 3)
  assert.equal(all.counts.new, 2)
  assert.equal(all.counts.planned, 1)
  assert.equal(FEEDBACK_STATUSES.includes('planned'), true)

  const bugs = store.list({ category: 'bug', status: 'planned' })
  assert.equal(bugs.items.length, 1)
  assert.equal(bugs.items[0].delivery, 'email:ok')

  const older = store.list({ beforeId: r3.id, limit: 1 })
  assert.equal(older.items.length, 1)
  assert.equal(older.items[0].id, r2.id)
})

test('feedback endpoint enforces write-only, origin, size limit, honeypot, and rate limit', async t => {
  const sent = []
  const { env, objects } = makeEnv(t, {
    FEEDBACK_TO_EMAIL: 'owner@example.test',
    FEEDBACK_FROM_EMAIL: 'feedback@tomtang3.ai',
    EMAIL: { send: async msg => { sent.push(msg); return { messageId: 'm1' } } }
  })

  // GET blocked (write-only, zero public readback)
  const getRes = await worker.fetch(postFeedback(undefined, { method: 'GET' }), env)
  assert.equal(getRes.status, 405)

  // Cross-origin blocked
  const evilRes = await worker.fetch(postFeedback({ category: 'bug', message: 'evil attempt' }, { origin: 'https://evil.example' }), env)
  assert.equal(evilRes.status, 403)

  // Oversized payload blocked
  const bigRes = await worker.fetch(new Request('https://sd-gundam-studio.tomtang3.ai/api/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Origin': 'https://sd-gundam-studio.tomtang3.ai',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Length': '9000'
    },
    body: JSON.stringify({ category: 'bug', message: 'hello world' })
  }), env)
  assert.equal(bigRes.status, 413)

  // Honeypot silently returns 202 without storing or sending email
  const hpRes = await feedbackRequest(postFeedback({ category: 'idea', message: 'spam link', website: 'https://spam.example' }), env)
  assert.equal(hpRes.status, 202)
  assert.deepEqual(await hpRes.json(), { ok: true, id: null })
  assert.equal(sent.length, 0)
  assert.equal(objects.size, 0)

  // Real submission accepted + emailed with replyTo
  const okRes = await feedbackRequest(postFeedback({
    category: 'bug',
    message: '<script>alert(1)</script> Wing shield visual offset in hangar',
    contact: 'player@example.com',
    surface: 'hangar',
    locale: 'zh-HK',
    pilotName: 'Freedom01'
  }), env)
  assert.equal(okRes.status, 202)
  const okJson = await okRes.json()
  assert.equal(okJson.ok, true)
  assert.ok(okJson.id >= 1)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].from, 'feedback@tomtang3.ai')
  assert.equal(sent[0].to, 'owner@example.test')
  assert.equal(sent[0].replyTo, 'player@example.com')
  assert.equal(sent[0].html.includes('<script>'), false)
  assert.equal(sent[0].html.includes('&lt;script&gt;'), true)

  // Rate limit kicks in on 4th post from same IP
  assert.equal((await feedbackRequest(postFeedback({ category: 'idea', message: 'second valid feedback' }), env)).status, 202)
  assert.equal((await feedbackRequest(postFeedback({ category: 'idea', message: 'third valid feedback' }), env)).status, 202)
  assert.equal((await feedbackRequest(postFeedback({ category: 'idea', message: 'fourth blocked feedback' }), env)).status, 429)

  // Unauthenticated caller cannot spoof "(verified)" in pilotName
  await feedbackRequest(postFeedback({ category: 'idea', message: 'checking spoofed verified tag', pilotName: 'Admin (verified)' }, { ip: '203.0.113.9' }), env)
  assert.equal(sent.at(-1).text.includes('(verified)'), false)

  // Global hourly outbound notification cap prevents email flooding across many IPs
  const sentBeforeCap = sent.length
  for (let i = 0; i < 25; i++) {
    await feedbackRequest(postFeedback({ category: 'idea', message: `flood message number ${i}` }, { ip: `203.0.114.${i + 1}` }), env)
  }
  assert.ok(sent.length - sentBeforeCap <= 20, `expected <=20 outbound emails in window, got ${sent.length - sentBeforeCap}`)
})

test('notifyFeedback supports email, Discord webhook, Telegram bot, and graceful failure', async () => {
  const emailMsg = formatFeedbackEmail({
    id: 7,
    category: 'idea',
    message: 'Love the new harbour map!',
    contact: '@pilot_handle',
    pilot: 'Pilot7',
    surface: 'updates',
    locale: 'en',
    country: 'HK',
    colo: 'HKG',
    revision: 'rev1',
    viewport: '1440x900',
    ts: 1_700_000_000_000
  })
  assert.equal('replyTo' in emailMsg, false)
  assert.match(emailMsg.subject, /\[SD Gundam Feedback\]\[IDEA\] Pilot7/)

  const origFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return new Response('ok', { status: 200 })
  }
  try {
    const summary = await notifyFeedback({
      EMAIL: { send: async () => { throw new Error('boom') } },
      FEEDBACK_TO_EMAIL: 'owner@example.test',
      FEEDBACK_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/abc',
      FEEDBACK_TELEGRAM_TOKEN: 'tok123',
      FEEDBACK_TELEGRAM_CHAT_ID: '999'
    }, { id: 9, category: 'bug', message: 'Minor UI overlap', pilot: 'Test', surface: 'hangar', locale: 'en' })
    assert.equal(summary, 'email:err,webhook:ok,telegram:ok')
    assert.equal(calls.length, 2)
    assert.ok(typeof calls[0].body.content === 'string')
    assert.equal(calls[1].body.chat_id, '999')
  } finally {
    globalThis.fetch = origFetch
  }
})

test('all 7 feedback locales are complete, player-facing, IP-clean, and free of HK slang in zh-TW', () => {
  const hkSlang = /[呢唔嘅睇撳畀喺咗啲佢咁]/
  const forbidden = [
    /gmail\.com/i,
    /\/Users\//i,
    /\bdurable\s*objects?\b/i,
    /\bsqlite\b/i,
    /\bcloudflare\b/i,
    /\bwrangler\b/i,
    /\bGTA\b/i,
    /\bOverwatch\b/i,
    /\bOW2?\b/,
    /Widowmaker|奪命女|夺命女|黑百合/i,
    /Liquid\s+Glass|液態玻璃|液态玻璃/i
  ]

  for (const locale of SUPPORTED_LOCALES) {
    const copy = resolveFeedbackCopy(locale)
    assert.equal(copy, FEEDBACK_COPY[locale])
    for (const cat of FEEDBACK_CATEGORIES) {
      assert.ok(copy.categories[cat]?.length > 0, `Missing category label ${locale}:${cat}`)
    }
    for (const str of collectStrings(copy)) {
      assert.ok(str.length > 0)
      for (const re of forbidden) {
        assert.equal(re.test(str), false, `Forbidden term (${re}) leaked in feedback locale ${locale}: ${str}`)
      }
    }
    if (locale !== 'en') {
      assert.notEqual(copy.modalTitle, FEEDBACK_COPY.en.modalTitle)
    }
    if (locale === 'zh-TW') {
      assert.equal(hkSlang.test(collectStrings(copy).join(' ')), false, 'HK slang leaked in zh-TW feedback copy')
    }
  }
})

test('private feedback is wired across worker, DO, hangar, and standalone /updates page', () => {
  const workerSrc = fs.readFileSync('arena/worker.mjs', 'utf8')
  const accountsSrc = fs.readFileSync('arena/auth-accounts.mjs', 'utf8')
  const playHtml = fs.readFileSync('arena/play.html', 'utf8')
  const updatesMjs = fs.readFileSync('publish/updates.mjs', 'utf8')
  const updatesHtml = fs.readFileSync('publish/updates.html', 'utf8')
  assert.match(workerSrc, /\/api\/feedback/)
  assert.match(accountsSrc, /submitFeedback/)
  assert.match(accountsSrc, /listFeedback/)
  assert.match(playHtml, /id="feedbackBtn"/)
  assert.match(updatesMjs, /mountFeedbackForm/)
  assert.match(updatesHtml, /\.fb-section/)
})

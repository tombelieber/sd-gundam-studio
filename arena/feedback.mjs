import { HttpError, readBody, readToken, reply } from './auth-scope.mjs'
import { hash } from './auth-digest.mjs'
import { ingressColo } from './network-fast.mjs'
import { normalizeCountry } from './network-regions.mjs'
import { normalizeLocale } from './locale.mjs'

export const FEEDBACK_CATEGORIES = Object.freeze(['bug', 'idea', 'balance', 'praise'])

const CATEGORY_SET = new Set(FEEDBACK_CATEGORIES)
const SURFACE_SET = new Set(['hangar', 'updates'])
const REV_RE = /^[a-zA-Z0-9._-]{0,24}$/
const VP_RE = /^\d{2,4}x\d{2,4}$/
const SAFE_HOST = /^(?:localhost|127\.0\.0\.1)$/
const PROD_ORIGIN = 'https://sd-gundam-studio.tomtang3.ai'
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"']{1,64}@[^\s@<>()[\]\\,;:"']{1,190}\.[^\s@<>()[\]\\,;:"']{2,24}$/

function stripControl(value, keepNewlines = false) {
  const re = keepNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g
  return String(value ?? '').replace(re, '')
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function isValidEmail(raw) {
  if (typeof raw !== 'string') return false
  const s = raw.trim()
  return s.length >= 5 && s.length <= 120 && EMAIL_RE.test(s)
}

function feedbackObject(env, origin) {
  const ns = env.PILOTS
  return ns.get(ns.idFromName('feedback/' + origin), { locationHint: 'apac' })
}

function accountsObject(env, origin) {
  const ns = env.PILOTS
  return ns.get(ns.idFromName('accounts/' + origin), { locationHint: 'apac' })
}

function isTransientDoError(err) {
  if (!err || typeof err !== 'object') return false
  if (err.retryable === true) return true
  return /network connection lost|durable object|reset|overloaded/i.test(String(err.message || ''))
}

function checkFeedbackSite(request) {
  const url = new URL(request.url)
  const local = url.protocol === 'http:' && SAFE_HOST.test(url.hostname)
  if (!local && url.origin !== PROD_ORIGIN) throw new HttpError(403)
  if (request.method !== 'POST') throw new HttpError(405)
  const site = request.headers.get('Sec-Fetch-Site')
  const origin = request.headers.get('Origin')
  if (site !== null && site !== 'same-origin') throw new HttpError(403)
  if (origin !== url.origin) throw new HttpError(403)
  return { url, local }
}

export function validateFeedbackPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (typeof body.website === 'string' && body.website.trim().length > 0) {
    return { honeypot: true }
  }
  const category = typeof body.category === 'string' ? body.category.trim().toLowerCase() : ''
  if (!CATEGORY_SET.has(category)) return null

  if (typeof body.message !== 'string') return null
  const message = stripControl(body.message, true).replace(/\r\n?/g, '\n').trim()
  if (message.length < 5 || message.length > 1200) return null

  const contact = stripControl(typeof body.contact === 'string' ? body.contact : '').trim().slice(0, 120)
  const rawSurface = typeof body.surface === 'string' ? body.surface.trim().toLowerCase() : 'hangar'
  const surface = SURFACE_SET.has(rawSurface) ? rawSurface : 'hangar'
  const locale = normalizeLocale(typeof body.locale === 'string' ? body.locale : 'en') || 'en'
  const revision = typeof body.revision === 'string' && REV_RE.test(body.revision.trim()) ? body.revision.trim() : ''
  const viewport = typeof body.viewport === 'string' && VP_RE.test(body.viewport.trim()) ? body.viewport.trim() : ''
  const pilotName = stripControl(typeof body.pilotName === 'string' ? body.pilotName : '').trim().slice(0, 24)

  return { honeypot: false, category, message, contact, surface, locale, revision, viewport, pilotName }
}

export function formatFeedbackEmail(entry) {
  const cat = String(entry.category || 'idea').toUpperCase()
  const pilot = entry.pilot || 'Guest'
  const snippet = stripControl(entry.message || '').replace(/\s+/g, ' ').trim().slice(0, 48)
  const rawSubject = `[SD Gundam Feedback][${cat}] ${pilot} — ${snippet}`
  const subject = stripControl(rawSubject).slice(0, 120)
  const tsIso = new Date(entry.ts || Date.now()).toISOString()

  const metaLines = [
    `ID: #${entry.id ?? 'pending'}`,
    `Category: ${cat}`,
    `Pilot: ${pilot}`,
    `Contact: ${entry.contact || '(none)'}`,
    `Surface: ${entry.surface || 'hangar'}`,
    `Locale: ${entry.locale || 'en'}`,
    `Region/Colo: ${entry.country || '--'} / ${entry.colo || 'LOC'}`,
    `Revision: ${entry.revision || '--'}`,
    `Viewport: ${entry.viewport || '--'}`,
    `Time: ${tsIso}`
  ]
  const text = `${entry.message}\n\n---\n${metaLines.join('\n')}`

  const metaRowsHtml = [
    ['Category', cat],
    ['Pilot', pilot],
    ['Contact', entry.contact || '(none)'],
    ['Surface', entry.surface || 'hangar'],
    ['Locale', entry.locale || 'en'],
    ['Region / Edge', `${entry.country || '--'} / ${entry.colo || 'LOC'}`],
    ['Revision', entry.revision || '--'],
    ['Viewport', entry.viewport || '--'],
    ['Time (UTC)', tsIso]
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#64748b;font-weight:600;white-space:nowrap">${escapeHtml(k)}</td>` +
        `<td style="padding:4px 0;color:#0f172a;word-break:break-word">${escapeHtml(v)}</td></tr>`
    )
    .join('')

  const html =
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0">` +
    `<div style="font-size:12px;font-weight:700;letter-spacing:.06em;color:#0284c7;text-transform:uppercase">SD Gundam Studio · Private Feedback #${escapeHtml(entry.id ?? '')}</div>` +
    `<div style="margin:14px 0;padding:16px;background:#ffffff;border-radius:10px;border:1px solid #e2e8f0;color:#0f172a;font-size:15px;line-height:1.55;white-space:pre-wrap">${escapeHtml(entry.message)}</div>` +
    `<table style="border-collapse:collapse;font-size:13px;width:100%">${metaRowsHtml}</table>` +
    `</div>`

  const payload = { subject, text, html }
  if (isValidEmail(entry.contact)) payload.replyTo = entry.contact.trim()
  return payload
}

function formatPlainAlert(entry) {
  const cat = String(entry.category || 'idea').toUpperCase()
  const pilot = entry.pilot || 'Guest'
  const lines = [
    `[SD Gundam Feedback #${entry.id ?? ''}] ${cat}`,
    entry.message,
    `Pilot: ${pilot} · Surface: ${entry.surface || 'hangar'} · Lang: ${entry.locale || 'en'}`,
    entry.contact ? `Contact: ${entry.contact}` : null,
    `Region: ${entry.country || '--'}/${entry.colo || 'LOC'} · Rev: ${entry.revision || '--'} · ${entry.viewport || '--'}`
  ].filter(Boolean)
  return lines.join('\n')
}

export async function notifyFeedback(env, entry) {
  const tasks = []

  if (env?.EMAIL && typeof env.EMAIL.send === 'function' && env?.FEEDBACK_TO_EMAIL) {
    tasks.push({
      name: 'email',
      run: async () => {
        const msg = formatFeedbackEmail(entry)
        await env.EMAIL.send({
          from: env.FEEDBACK_FROM_EMAIL || 'feedback@tomtang3.ai',
          to: env.FEEDBACK_TO_EMAIL,
          ...msg
        })
      }
    })
  }

  if (env?.FEEDBACK_WEBHOOK_URL) {
    tasks.push({
      name: 'webhook',
      run: async () => {
        const target = String(env.FEEDBACK_WEBHOOK_URL)
        const isDiscord = /discord(?:app)?\.com\/api\/webhooks\//i.test(target)
        const body = isDiscord
          ? { content: formatPlainAlert(entry).slice(0, 1900) }
          : {
              id: entry.id,
              category: entry.category,
              message: entry.message,
              contact: entry.contact,
              pilot: entry.pilot,
              surface: entry.surface,
              locale: entry.locale,
              country: entry.country,
              colo: entry.colo,
              revision: entry.revision,
              viewport: entry.viewport,
              ts: entry.ts
            }
        const res = await fetch(target, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        })
        if (!res.ok) throw new Error('webhook_' + res.status)
      }
    })
  }

  if (env?.FEEDBACK_TELEGRAM_TOKEN && env?.FEEDBACK_TELEGRAM_CHAT_ID) {
    tasks.push({
      name: 'telegram',
      run: async () => {
        const url = `https://api.telegram.org/bot${encodeURIComponent(env.FEEDBACK_TELEGRAM_TOKEN)}/sendMessage`
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: env.FEEDBACK_TELEGRAM_CHAT_ID,
            text: formatPlainAlert(entry).slice(0, 3900)
          })
        })
        if (!res.ok) throw new Error('telegram_' + res.status)
      }
    })
  }

  if (!tasks.length) return 'none'
  const results = await Promise.allSettled(tasks.map(t => t.run()))
  return results
    .map((r, i) => `${tasks[i].name}:${r.status === 'fulfilled' ? 'ok' : 'err'}`)
    .join(',')
}

export async function feedbackRequest(request, env, ctx) {
  try {
    const site = checkFeedbackSite(request)
    if (site.url.search || request.headers.has('Upgrade')) throw new HttpError(400)
    const rawLength = Number(request.headers.get('content-length') || 0)
    if (rawLength > 8192) throw new HttpError(413)
    const body = await readBody(request)
    const parsed = validateFeedbackPayload(body)
    if (!parsed) throw new HttpError(400)
    if (parsed.honeypot) return reply({ ok: true, id: null }, 202)

    let pilot = parsed.pilotName.replace(/\(\s*verified\s*\)/gi, '').trim().slice(0, 24)
    try {
      const tok = readToken(request, { cookie: site.local ? 'Pilot-local' : '__Host-Pilot' })
      if (tok) {
        const session = await accountsObject(env, site.url.origin).session(await hash(tok))
        if (session?.pilot?.name) pilot = `${session.pilot.name} (verified)`
      }
    } catch {}

    const record = {
      category: parsed.category,
      message: parsed.message,
      contact: parsed.contact,
      pilot,
      surface: parsed.surface,
      locale: parsed.locale,
      revision: parsed.revision,
      viewport: parsed.viewport,
      country: site.local ? '' : (normalizeCountry(request.cf?.country) || ''),
      colo: ingressColo(site.local ? null : request.cf?.colo) || 'LOC',
      userAgent: stripControl(request.headers.get('User-Agent') || '').slice(0, 160)
    }

    const addr = request.headers.get('CF-Connecting-IP') ?? 'local'
    const clientHash = await hash('feedback:' + site.url.origin + ':' + addr)

    let result
    try {
      result = await feedbackObject(env, site.url.origin).submitFeedback(record, clientHash)
    } catch (err) {
      if (!isTransientDoError(err)) throw err
      result = await feedbackObject(env, site.url.origin).submitFeedback(record, clientHash)
    }

    if (!result?.accepted) return reply({ ok: false, error: result?.error || 'rate' }, 429)

    const saved = { ...record, id: result.id, ts: result.ts || Date.now() }
    const deliver = async () => {
      try {
        if (saved.id) {
          const allowed = await feedbackObject(env, site.url.origin).reserveFeedbackNotification(saved.id)
          if (!allowed) {
            console.warn({ event: 'feedback_notify_capped', id: saved.id })
            return
          }
        }
        const summary = await notifyFeedback(env, saved)
        if (saved.id) {
          await feedbackObject(env, site.url.origin).recordFeedbackDelivery(saved.id, summary)
        }
      } catch {
        console.warn({ event: 'feedback_notify_failed', id: saved.id })
      }
    }
    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(deliver())
    else await deliver()

    return reply({ ok: true, id: result.id }, 202)
  } catch (error) {
    if (error instanceof HttpError) return reply({ error: 'invalid' }, error.status)
    return reply({ error: 'unavailable' }, 503)
  }
}

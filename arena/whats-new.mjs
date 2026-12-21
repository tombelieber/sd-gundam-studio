import {
  RELEASE_CATEGORIES,
  RELEASE_NOTES_PATH,
  RELEASE_NOTES_STORAGE_KEY,
  formatReleaseShareUrl,
  getLatestReleaseId,
  hasUnreadRelease,
  resolveReleaseButtonCopy
} from './release-notes-meta.mjs'
import { resolveFeedbackCopy } from './feedback-ui.mjs'

export function readSeenReleaseId() {
  try {
    return localStorage.getItem(RELEASE_NOTES_STORAGE_KEY)
  } catch {
    return null
  }
}

export function markLatestReleaseSeen() {
  try {
    localStorage.setItem(RELEASE_NOTES_STORAGE_KEY, getLatestReleaseId())
  } catch {}
}

export function hasUnreadWhatsNew() {
  return hasUnreadRelease(readSeenReleaseId(), getLatestReleaseId())
}

export function syncWhatsNewButton(button, locale) {
  if (!button) return
  const { ui } = resolveReleaseButtonCopy(locale)
  const label = button.querySelector('.wn-label')
  if (label) label.textContent = ui.navLabel
  button.title = ui.buttonTitle
  const unread = hasUnreadWhatsNew()
  button.classList.toggle('has-unread', unread)
  const dot = button.querySelector('.wn-dot')
  if (dot) dot.hidden = !unread
  button.setAttribute('aria-label', unread ? `${ui.buttonTitle} (${ui.latestChip})` : ui.buttonTitle)
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export async function copyReleaseUrl(url, toast, copiedText, selectNode) {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url)
      ok = true
    }
  } catch {}
  if (!ok) {
    try {
      const ta = document.createElement('textarea')
      ta.value = url
      ta.setAttribute('readonly', '')
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.append(ta)
      ta.select()
      ta.setSelectionRange(0, url.length)
      ok = document.execCommand('copy')
      ta.remove()
    } catch {}
  }
  if (!ok && selectNode && typeof getSelection === 'function') {
    try {
      const range = document.createRange()
      range.selectNodeContents(selectNode)
      const sel = getSelection()
      sel?.removeAllRanges()
      sel?.addRange(range)
    } catch {}
  }
  if (ok) toast?.(copiedText)
  return ok
}

function renderReleaseCard(entry, ui, origin, locale, index, renderVisualGallery) {
  const keys = entry.tip.keys.map(k => `<kbd>${esc(k)}</kbd>`).join('')
  const items = entry.highlights.map(line => `<li>${esc(line)}</li>`).join('')
  const visualsHtml = renderVisualGallery(entry.visuals, ui, { compact: true, eagerFirst: index === 0 })
  const shareUrl = formatReleaseShareUrl(origin, entry.id, locale)
  return (
    `<article class="wn-card" data-category="${esc(entry.category)}" data-featured="${entry.featured ? 'true' : 'false'}">` +
      `<div class="wn-card-head">` +
        `<div class="wn-meta">` +
          `<span class="wn-badge" data-tone="${esc(entry.category)}">${esc(entry.badge)}</span>` +
          `<span class="wn-version">${esc(entry.version)}</span>` +
          `<time datetime="${esc(entry.date)}">${esc(entry.date)}</time>` +
          (index === 0 ? `<span class="wn-new-pill">${esc(ui.latestChip)}</span>` : '') +
        `</div>` +
        `<button type="button" class="wn-anchor-copy" data-copy-url="${esc(shareUrl)}" aria-label="${esc(ui.copyRelease)}" title="${esc(ui.copyRelease)}">` +
          `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>` +
        `</button>` +
      `</div>` +
      `<h3 class="wn-card-title">${esc(entry.title)}</h3>` +
      `<p class="wn-card-summary">${esc(entry.summary)}</p>` +
      visualsHtml +
      `<ul class="wn-highlights">${items}</ul>` +
      `<div class="wn-tip">` +
        `<div class="wn-tip-head"><span class="wn-tip-label">${esc(ui.playTip)}</span><span class="wn-tip-keys">${keys}</span></div>` +
        `<p>${esc(entry.tip.text)}</p>` +
      `</div>` +
    `</article>`
  )
}

export async function mountWhatsNewPanel({ body, locale, toast, origin = location.origin, onOpenFeedback, signal }) {
  const { ui: btnUi } = resolveReleaseButtonCopy(locale)
  body.setAttribute('aria-busy', 'true')
  if (!body.innerHTML) {
    body.innerHTML = `<div class="wn-wrap"><p class="wn-lead">${esc(btnUi.buttonTitle)}…</p></div>`
  }
  let data, visualsMod
  try {
    const [notesMod, visMod] = await Promise.all([
      import('./release-notes.mjs'),
      import('./release-notes-visuals.mjs')
    ])
    data = notesMod.resolveReleaseNotes(locale)
    visualsMod = visMod
  } catch (err) {
    if (!signal?.aborted) body.removeAttribute('aria-busy')
    throw err
  }
  if (signal?.aborted) return btnUi.buttonTitle
  body.removeAttribute('aria-busy')
  const { ui, releases } = data
  const { bindVisualGallery, renderVisualGallery } = visualsMod
  const fbCopy = resolveFeedbackCopy(data.locale)
  const fullUrl = formatReleaseShareUrl(origin, '', data.locale)
  const fullHref = data.locale === 'en' ? RELEASE_NOTES_PATH : `${RELEASE_NOTES_PATH}?lang=${encodeURIComponent(data.locale)}`
  let activeCategory = 'all'

  const render = () => {
    const filtered = activeCategory === 'all' ? releases : releases.filter(r => r.category === activeCategory)
    const chips = RELEASE_CATEGORIES.map(cat =>
      `<button type="button" class="wn-filter-btn" data-cat="${cat}" aria-pressed="${String(activeCategory === cat)}">${esc(ui.filters[cat])}</button>`
    ).join('')
    const fbLink = typeof onOpenFeedback === 'function'
      ? `<button type="button" class="wn-feedback-link" data-open-feedback="1">${esc(fbCopy.openFeedbackCta)}</button>`
      : ''

    body.innerHTML =
      `<div class="wn-wrap">` +
        `<p class="wn-lead">${esc(ui.heroLead)}</p>` +
        `<div class="wn-top-actions">` +
          `<div class="wn-top-row">` +
            `<a class="wn-full-link" href="${esc(fullHref)}" target="_blank" rel="noopener">${esc(ui.fullPage)}</a>` +
            fbLink +
          `</div>` +
          `<button type="button" class="copy-line wn-share-row" data-copy-url="${esc(fullUrl)}"><span>${esc(fullUrl)}</span><svg aria-hidden="true" viewBox="0 0 24 24"><use href="#copy"/></svg></button>` +
        `</div>` +
        `<div class="wn-filters" role="group" aria-label="${esc(ui.buttonTitle)}">${chips}</div>` +
        `<div class="wn-list">${filtered.map(r => renderReleaseCard(r, ui, origin, data.locale, releases.indexOf(r), renderVisualGallery)).join('')}</div>` +
      `</div>`

    for (const btn of body.querySelectorAll('.wn-filter-btn')) {
      btn.onclick = () => {
        activeCategory = btn.dataset.cat || 'all'
        render()
      }
    }
    for (const btn of body.querySelectorAll('[data-copy-url]')) {
      btn.onclick = async () => {
        if (btn.getAttribute('aria-busy') === 'true') return
        btn.setAttribute('aria-busy', 'true')
        try {
          const span = btn.querySelector('span')
          await copyReleaseUrl(btn.dataset.copyUrl, toast, ui.copied, span)
        } finally {
          btn.removeAttribute('aria-busy')
        }
      }
    }
    const openFb = body.querySelector('[data-open-feedback]')
    if (openFb && typeof onOpenFeedback === 'function') openFb.onclick = () => onOpenFeedback()
    bindVisualGallery(body, ui)
  }

  render()
  return ui.buttonTitle
}

import { SUPPORTED_LOCALES, LOCALE_META, detectLocaleWithSource } from '../arena/locale.mjs'
import {
  RELEASE_CATEGORIES,
  formatReleaseShareUrl,
  resolveReleaseNotes
} from '../arena/release-notes.mjs'
import { copyReleaseUrl, markLatestReleaseSeen } from '../arena/whats-new.mjs'
import { bindVisualGallery, renderVisualGallery } from '../arena/release-notes-visuals.mjs'
import { mountFeedbackForm, resolveFeedbackCopy } from '../arena/feedback-ui.mjs'

for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, e => e.preventDefault(), { passive: false })
}

const $ = id => document.getElementById(id)
const app = $('app')
const toastEl = $('toast')
const localeBtn = $('localeBtn')
const themeBtn = $('themeBtn')

let toastTimer
function toast(msg) {
  clearTimeout(toastTimer)
  toastEl.textContent = msg
  toastEl.className = 'visible'
  toastTimer = setTimeout(() => { toastEl.className = '' }, 2400)
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

let currentLocale = (() => {
  try {
    return detectLocaleWithSource({
      search: location.search,
      stored: localStorage.getItem('language'),
      languages: navigator.languages,
      language: navigator.language
    }).locale
  } catch {
    return 'en'
  }
})()

let activeCategory = 'all'

function applyTheme(mode) {
  const light = mode === 'light' || (mode === 'auto' && matchMedia('(prefers-color-scheme: light)').matches)
  document.documentElement.dataset.theme = mode
  document.documentElement.dataset.mode = light ? 'light' : 'dark'
  document.documentElement.style.colorScheme = light ? 'light' : 'dark'
  const meta = document.querySelector('meta[name=theme-color]')
  if (meta) meta.content = light ? '#eef5fc' : '#061522'
}

function currentThemeMode() {
  try { return localStorage.studioTheme || 'auto' } catch { return 'auto' }
}

themeBtn.onclick = () => {
  const cur = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light'
  try { localStorage.studioTheme = cur } catch {}
  applyTheme(cur)
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme(currentThemeMode()))

// Locale menu dropdown
const langMenu = document.createElement('div')
langMenu.className = 'lang-menu'
langMenu.setAttribute('role', 'menu')
langMenu.hidden = true
const menuItems = new Map()
for (const code of SUPPORTED_LOCALES) {
  const meta = LOCALE_META[code]
  const item = document.createElement('button')
  item.type = 'button'
  item.className = 'lang-menu-item'
  item.setAttribute('role', 'menuitemradio')
  item.innerHTML = `<span>${esc(meta.native)}</span><span class="lang-code">${esc(meta.short)}</span>`
  item.onclick = e => {
    e.stopPropagation()
    closeMenu()
    currentLocale = code
    try { localStorage.setItem('language', code) } catch {}
    const url = new URL(location.href)
    if (code === 'en') url.searchParams.delete('lang')
    else url.searchParams.set('lang', code)
    history.replaceState(history.state, '', url)
    render()
    localeBtn.focus({ preventScroll: true })
  }
  langMenu.append(item)
  menuItems.set(code, item)
}
document.body.append(langMenu)

function positionMenu() {
  const rect = localeBtn.getBoundingClientRect()
  const vw = window.innerWidth || 390
  const w = Math.min(220, vw - 16)
  langMenu.style.width = w + 'px'
  langMenu.style.left = Math.max(8, Math.min(rect.right - w, vw - w - 8)) + 'px'
  langMenu.style.top = Math.max(8, Math.min((window.innerHeight || 700) - 290, rect.bottom + 8)) + 'px'
}
function closeMenu() {
  if (langMenu.hidden) return
  langMenu.hidden = true
  localeBtn.setAttribute('aria-expanded', 'false')
}
localeBtn.onclick = e => {
  e.stopPropagation()
  if (langMenu.hidden) {
    langMenu.hidden = false
    positionMenu()
    localeBtn.setAttribute('aria-expanded', 'true')
    menuItems.get(currentLocale)?.focus({ preventScroll: true })
  } else closeMenu()
}
document.addEventListener('pointerdown', e => {
  if (!langMenu.hidden && !langMenu.contains(e.target) && !localeBtn.contains(e.target)) closeMenu()
})
document.addEventListener('keydown', e => {
  if (!langMenu.hidden && e.key === 'Escape') {
    e.preventDefault()
    closeMenu()
    localeBtn.focus({ preventScroll: true })
  }
})
window.addEventListener('resize', () => { if (!langMenu.hidden) positionMenu() })

const LINK_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const COPY_SVG = '<svg aria-hidden="true" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/></g></svg>'

function render() {
  const data = resolveReleaseNotes(currentLocale)
  const { ui, releases, locale } = data
  const meta = LOCALE_META[locale] || LOCALE_META.en
  document.documentElement.lang = meta.htmlLang
  document.title = ui.pageTitle
  $('localeShort').textContent = meta.short
  $('studioLabel').textContent = ui.studioHome
  $('studioLink').ariaLabel = ui.studioHome
  $('navPlay').textContent = ui.playNow
  for (const [code, item] of menuItems) {
    const active = code === locale
    item.dataset.active = String(active)
    item.setAttribute('aria-checked', String(active))
  }

  const pageUrl = formatReleaseShareUrl(location.origin, '', locale)
  const fbCopy = resolveFeedbackCopy(locale)
  const filtered = activeCategory === 'all' ? releases : releases.filter(r => r.category === activeCategory)
  const playHref = locale === 'en' ? '/play' : `/play?lang=${encodeURIComponent(locale)}`
  $('navPlay').href = playHref

  const quickTips = releases.slice(0, 4).map(r =>
    `<div class="tip-tile">` +
      `<div class="tip-keys">${r.tip.keys.map(k => `<kbd>${esc(k)}</kbd>`).join('')}</div>` +
      `<p>${esc(r.tip.text)}</p>` +
    `</div>`
  ).join('')

  const filterHtml = RELEASE_CATEGORIES.map(cat =>
    `<button type="button" class="filter-btn" data-cat="${cat}" aria-pressed="${String(activeCategory === cat)}">${esc(ui.filters[cat])}</button>`
  ).join('')

  const cardsHtml = filtered.map(r => {
    const idx = releases.indexOf(r)
    const shareUrl = formatReleaseShareUrl(location.origin, r.id, locale)
    return (
      `<article class="release-card" id="${esc(r.id)}" data-category="${esc(r.category)}" data-featured="${r.featured ? 'true' : 'false'}">` +
        `<div class="card-head">` +
          `<div class="meta">` +
            `<span class="badge" data-tone="${esc(r.category)}">${esc(r.badge)}</span>` +
            `<span class="version">${esc(r.version)}</span>` +
            `<time datetime="${esc(r.date)}">${esc(r.date)}</time>` +
            (idx === 0 ? `<span class="new-pill">${esc(ui.latestChip)}</span>` : '') +
          `</div>` +
          `<button type="button" class="anchor-copy" data-copy-url="${esc(shareUrl)}" aria-label="${esc(ui.copyRelease)}" title="${esc(ui.copyRelease)}">${LINK_SVG}</button>` +
        `</div>` +
        `<h3>${esc(r.title)}</h3>` +
        `<p class="card-summary">${esc(r.summary)}</p>` +
        renderVisualGallery(r.visuals, ui, { compact: false, eagerFirst: idx === 0 }) +
        `<ul class="highlights">${r.highlights.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` +
        `<div class="tip-box">` +
          `<div class="tip-box-head"><span class="tip-box-label">${esc(ui.playTip)}</span><span class="tip-keys">${r.tip.keys.map(k => `<kbd>${esc(k)}</kbd>`).join('')}</span></div>` +
          `<p>${esc(r.tip.text)}</p>` +
        `</div>` +
      `</article>`
    )
  }).join('')

  app.innerHTML =
    `<section class="hero">` +
      `<span class="eyebrow">${esc(ui.heroEyebrow)}</span>` +
      `<h1>${esc(ui.heroTitle)}</h1>` +
      `<p class="hero-lead">${esc(ui.heroLead)}</p>` +
      `<div class="hero-meta">` +
        `<a class="hero-cta" href="${esc(playHref)}">${esc(ui.playNow)} →</a>` +
        `<button type="button" class="share-row" data-copy-url="${esc(pageUrl)}" aria-label="${esc(ui.shareLabel)}"><span>${esc(pageUrl)}</span>${COPY_SVG}</button>` +
      `</div>` +
    `</section>` +
    `<div class="section-head"><h2>${esc(ui.quickTipsHeading)}</h2></div>` +
    `<section class="tips-grid" aria-label="${esc(ui.quickTipsHeading)}">${quickTips}</section>` +
    `<div class="filters" role="group" aria-label="${esc(ui.buttonTitle)}">${filterHtml}</div>` +
    `<section class="timeline" aria-label="${esc(ui.buttonTitle)}">${cardsHtml}</section>` +
    `<section class="fb-section" id="feedback" aria-labelledby="fbHeading">` +
      `<div class="fb-section-head">` +
        `<h2 id="fbHeading">${esc(fbCopy.updatesHeading)}</h2>` +
        `<p>${esc(fbCopy.updatesLead)}</p>` +
      `</div>` +
      `<div id="fbMount"></div>` +
    `</section>` +
    `<footer>` +
      `<div class="footer-disclaimer">${esc(ui.footerNote)} <a href="${locale === 'en' ? '/privacy#disclaimer' : `/privacy?lang=${encodeURIComponent(locale)}#disclaimer`}">${esc(ui.disclaimer || 'Disclaimer')} ↗</a></div>` +
      `<nav aria-label="Footer"><a href="/">${esc(ui.studioHome)}</a><a href="${esc(playHref)}">${esc(ui.playNow)}</a><a href="#feedback">${esc(fbCopy.navLabel)}</a><a href="${locale === 'en' ? '/privacy#disclaimer' : `/privacy?lang=${encodeURIComponent(locale)}#disclaimer`}">${esc(ui.disclaimer || 'Disclaimer')}</a><a href="${locale === 'en' ? '/privacy' : `/privacy?lang=${encodeURIComponent(locale)}`}">${esc(ui.privacy)}</a></nav>` +
    `</footer>`

  for (const btn of app.querySelectorAll('.filter-btn')) {
    btn.onclick = () => {
      activeCategory = btn.dataset.cat || 'all'
      render()
    }
  }
  for (const btn of app.querySelectorAll('[data-copy-url]')) {
    btn.onclick = () => {
      copyReleaseUrl(btn.dataset.copyUrl, toast, ui.copied, btn.querySelector('span'))
    }
  }
  bindVisualGallery(app, ui)
  const fbMount = $('fbMount')
  if (fbMount) {
    mountFeedbackForm({
      container: fbMount,
      locale,
      surface: 'updates',
      toast,
      getContext: () => ({ viewport: `${window.innerWidth}x${window.innerHeight}` })
    })
  }
}

markLatestReleaseSeen()
render()

if (location.hash) {
  const target = document.getElementById(location.hash.slice(1))
  target?.scrollIntoView({ behavior: 'auto', block: 'start' })
}

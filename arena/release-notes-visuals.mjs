function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

const SLIDER_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

function renderZoomFrame(src, alt, pillText, pillTone, { loading, portrait = false, caption = '', zoomHint = '' }) {
  const cls = portrait ? 'wn-frame wn-frame-portrait' : 'wn-frame'
  const pillCls = pillTone ? `wn-img-pill wn-pill-${esc(pillTone)}` : 'wn-img-pill'
  return (
    `<button type="button" class="${cls}" data-zoom-src="${esc(src)}" data-zoom-alt="${esc(alt)}" data-zoom-cap="${esc(caption)}" aria-label="${esc(alt)}${zoomHint ? ' · ' + esc(zoomHint) : ''}">` +
      `<img src="${esc(src)}" alt="${esc(alt)}" loading="${loading}" decoding="async">` +
      (pillText ? `<span class="${pillCls}">${esc(pillText)}</span>` : '') +
      `<span class="wn-zoom-cue" aria-hidden="true">⤢</span>` +
    `</button>`
  )
}

function renderVisualItem(item, ui, eager) {
  const loading = eager ? 'eager' : 'lazy'
  if (item.kind === 'compare') {
    const beforeAlt = `${item.title} — ${ui.before}`
    const afterAlt = `${item.title} — ${ui.after}`
    const toggleHtml = item.slider
      ? `<div class="wn-view-toggle" role="group" aria-label="${esc(item.title)}">` +
          `<button type="button" data-view-mode="grid" aria-pressed="true">${esc(ui.sideBySide)}</button>` +
          `<button type="button" data-view-mode="slider" aria-pressed="false">${esc(ui.sliderMode)}</button>` +
        `</div>`
      : ''
    const gridHtml =
      `<div class="wn-compare-grid">` +
        renderZoomFrame(item.before, beforeAlt, ui.before, 'before', { loading, caption: `${item.title} · ${ui.before} — ${item.caption}`, zoomHint: ui.zoomHint }) +
        renderZoomFrame(item.after, afterAlt, ui.after, 'after', { loading, caption: `${item.title} · ${ui.after} — ${item.caption}`, zoomHint: ui.zoomHint }) +
      `</div>`
    const sliderHtml = item.slider
      ? `<div class="wn-slider-stage" style="--pos:50%" hidden>` +
          `<img class="wn-slider-img wn-slider-after" src="${esc(item.after)}" alt="${esc(afterAlt)}" loading="lazy" decoding="async">` +
          `<div class="wn-slider-before-clip">` +
            `<img class="wn-slider-img wn-slider-before" src="${esc(item.before)}" alt="${esc(beforeAlt)}" loading="lazy" decoding="async">` +
          `</div>` +
          `<span class="wn-img-pill wn-pill-before">${esc(ui.before)}</span>` +
          `<span class="wn-img-pill wn-pill-after wn-pill-right">${esc(ui.after)}</span>` +
          `<div class="wn-slider-divider" aria-hidden="true"><span class="wn-slider-knob">${SLIDER_ICON}</span></div>` +
          `<input type="range" class="wn-slider-input" min="0" max="100" value="50" aria-label="${esc(item.title)} · ${esc(ui.sliderMode)}">` +
        `</div>`
      : ''
    return (
      `<figure class="wn-visual" data-visual-id="${esc(item.id)}" data-mode="grid">` +
        `<div class="wn-visual-head">` +
          `<span class="wn-visual-title">${esc(item.title)}</span>` +
          toggleHtml +
        `</div>` +
        gridHtml +
        sliderHtml +
        `<figcaption class="wn-visual-cap">${esc(item.caption)}</figcaption>` +
      `</figure>`
    )
  }

  if (item.kind === 'pair') {
    const portrait = Boolean(item.portrait)
    return (
      `<figure class="wn-visual" data-visual-id="${esc(item.id)}">` +
        `<div class="wn-visual-head"><span class="wn-visual-title">${esc(item.title)}</span></div>` +
        `<div class="wn-compare-grid${portrait ? ' wn-pair-portrait' : ''}">` +
          renderZoomFrame(item.left, `${item.title} — ${item.leftLabel}`, item.leftLabel, 'neutral', { loading, portrait, caption: `${item.title} · ${item.leftLabel}`, zoomHint: ui.zoomHint }) +
          renderZoomFrame(item.right, `${item.title} — ${item.rightLabel}`, item.rightLabel, 'after', { loading, portrait, caption: `${item.title} · ${item.rightLabel}`, zoomHint: ui.zoomHint }) +
        `</div>` +
        `<figcaption class="wn-visual-cap">${esc(item.caption)}</figcaption>` +
      `</figure>`
    )
  }

  return (
    `<figure class="wn-visual" data-visual-id="${esc(item.id)}">` +
      `<div class="wn-visual-head"><span class="wn-visual-title">${esc(item.title)}</span></div>` +
      renderZoomFrame(item.src, item.title, item.tag, 'after', { loading, caption: `${item.title} — ${item.caption}`, zoomHint: ui.zoomHint }) +
      `<figcaption class="wn-visual-cap">${esc(item.caption)}</figcaption>` +
    `</figure>`
  )
}

export function renderVisualGallery(visuals, ui, { compact = false, eagerFirst = false } = {}) {
  if (!Array.isArray(visuals) || !visuals.length) return ''
  if (compact && visuals.length > 1) {
    const lead = renderVisualItem(visuals[0], ui, eagerFirst)
    const rest = visuals.slice(1).map(item => renderVisualItem(item, ui, false)).join('')
    const extraCount = visuals.length - 1
    return (
      `<div class="wn-visuals wn-visuals-compact">` +
        lead +
        `<details class="wn-more-visuals">` +
          `<summary>` +
            `<span class="wn-more-open">${esc(ui.moreVisuals)} (+${extraCount})</span>` +
            `<span class="wn-more-close">${esc(ui.hideVisuals)}</span>` +
            `<span class="wn-more-caret" aria-hidden="true">▾</span>` +
          `</summary>` +
          `<div class="wn-more-body">${rest}</div>` +
        `</details>` +
      `</div>`
    )
  }
  return (
    `<div class="wn-visuals">` +
      visuals.map((item, i) => renderVisualItem(item, ui, eagerFirst && i === 0)).join('') +
    `</div>`
  )
}

let activeLightbox = null
let lastFocus = null

function ensureLightbox(ui) {
  if (activeLightbox?.isConnected) {
    const closeBtn = activeLightbox.querySelector('.wn-lightbox-close')
    if (closeBtn) closeBtn.ariaLabel = ui.closeLightbox
    return activeLightbox
  }
  const dlg = document.createElement('dialog')
  dlg.className = 'wn-lightbox'
  dlg.setAttribute('aria-label', ui.closeLightbox)
  dlg.innerHTML =
    `<button type="button" class="wn-lightbox-close" aria-label="${esc(ui.closeLightbox)}">×</button>` +
    `<img class="wn-lightbox-img" alt="">` +
    `<p class="wn-lightbox-cap"></p>`
  dlg.addEventListener('click', e => {
    if (e.target === dlg) dlg.close()
  })
  dlg.querySelector('.wn-lightbox-close').onclick = () => dlg.close()
  dlg.addEventListener('close', () => {
    lastFocus?.focus?.({ preventScroll: true })
    lastFocus = null
  })
  document.body.append(dlg)
  activeLightbox = dlg
  return dlg
}

function openLightbox(src, alt, caption, ui, trigger) {
  const dlg = ensureLightbox(ui)
  const img = dlg.querySelector('.wn-lightbox-img')
  const cap = dlg.querySelector('.wn-lightbox-cap')
  img.src = src
  img.alt = alt || ''
  cap.textContent = caption || alt || ''
  cap.hidden = !cap.textContent
  lastFocus = trigger || document.activeElement
  if (!dlg.open) dlg.showModal()
  dlg.querySelector('.wn-lightbox-close').focus({ preventScroll: true })
}

export function bindVisualGallery(root, ui) {
  if (!root) return

  for (const figure of root.querySelectorAll('.wn-visual[data-mode]')) {
    const grid = figure.querySelector('.wn-compare-grid')
    const slider = figure.querySelector('.wn-slider-stage')
    const buttons = figure.querySelectorAll('.wn-view-toggle button[data-view-mode]')
    if (!grid || !slider || !buttons.length) continue
    for (const btn of buttons) {
      btn.onclick = () => {
        const mode = btn.dataset.viewMode === 'slider' ? 'slider' : 'grid'
        figure.dataset.mode = mode
        grid.hidden = mode === 'slider'
        slider.hidden = mode !== 'slider'
        for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.viewMode === mode))
      }
    }
    const range = slider.querySelector('.wn-slider-input')
    if (range) {
      const update = () => {
        const val = Math.max(0, Math.min(100, Number(range.value) || 0))
        slider.style.setProperty('--pos', `${val}%`)
      }
      range.addEventListener('input', update)
      update()
    }
  }

  for (const btn of root.querySelectorAll('[data-zoom-src]')) {
    btn.onclick = () => {
      openLightbox(btn.dataset.zoomSrc, btn.dataset.zoomAlt, btn.dataset.zoomCap, ui, btn)
    }
  }
}

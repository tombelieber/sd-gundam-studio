/* Public SD Gundam Studio UX layer:
 * 1. 4-layer iOS anti-zoom guard (gesture events, multi-touch pinch, double-tap, touch-action)
 * 2. Unified studioTheme sync across /, /spectrum, and /updates
 * 3. Bilingual Cmd+K / Ctrl+K Quick Jump palette (4 units + Reels + Arena + Updates)
 * 4. Safe same-origin prefetch for public routes only (/spectrum, /updates, /play)
 */
(() => {
  'use strict'
  const root = document.documentElement

  /* ── 0. Sync analytics_qa flag across /, /updates, and /play ──── */
  try {
    const qaParam = new URLSearchParams(location.search).get('analytics_qa')
    if (qaParam === 'device') {
      sessionStorage.setItem('pilotAnalyticsQa', '1')
      localStorage.setItem('pilotAnalyticsQaDevice', '1')
    } else if (qaParam === '1') {
      sessionStorage.setItem('pilotAnalyticsQa', '1')
    } else if (qaParam === '0') {
      sessionStorage.removeItem('pilotAnalyticsQa')
      localStorage.removeItem('pilotAnalyticsQaDevice')
    }
  } catch {}

  /* ── 1. 4-layer iOS anti-zoom guard ───────────────────────────── */
  const skipDoubleTap = el =>
    !!el?.closest?.('input,select,textarea,button,a,video,canvas,[contenteditable],#scrub')

  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(type, e => {
      if (e.cancelable) e.preventDefault()
    }, { passive: false })
  }
  document.addEventListener('touchmove', e => {
    if (e.touches && e.touches.length > 1 && e.cancelable && !e.target?.closest?.('canvas')) {
      e.preventDefault()
    }
  }, { passive: false })
  let lastTouchEnd = 0
  document.addEventListener('touchend', e => {
    const now = Date.now()
    if (now - lastTouchEnd <= 280 && e.cancelable && !skipDoubleTap(e.target)) {
      e.preventDefault()
    }
    lastTouchEnd = now
  }, { passive: false })

  /* ── 2. Unified studioTheme sync ──────────────────────────────── */
  const scheme = matchMedia('(prefers-color-scheme: light)')
  const getThemeMode = () => {
    try { return localStorage.getItem('studioTheme') || 'auto' } catch { return 'auto' }
  }
  const applyTheme = () => {
    const mode = getThemeMode()
    const light = mode === 'light' || (mode !== 'dark' && scheme.matches)
    const path = location.pathname
    root.dataset.theme = mode
    root.dataset.mode = light ? 'light' : 'dark'
    root.style.colorScheme = light ? 'light' : 'dark'
    if (path === '/spectrum' || path === '/spectrum.html') {
      root.dataset.paper = light ? 'yes' : 'no'
    }
    const meta = document.querySelector('meta[name=theme-color]')
    if (meta) {
      meta.content = path.startsWith('/spectrum')
        ? (light ? '#f1f5fb' : '#050913')
        : path.startsWith('/updates')
          ? (light ? '#eef5fc' : '#061522')
          : (light ? '#edf3fa' : '#07101d')
    }
  }
  scheme.addEventListener?.('change', applyTheme)
  window.addEventListener('storage', e => {
    if (!e.key || e.key === 'studioTheme') applyTheme()
  })

  /* ── 3. Safe public prefetch ──────────────────────────────────── */
  const ALLOWED_PREFETCH = new Set(['/spectrum', '/updates', '/play'])
  const prefetched = new Set()
  const prefetch = href => {
    if (navigator.connection?.saveData) return
    let url
    try { url = new URL(href, location.origin) } catch { return }
    if (url.origin !== location.origin || !ALLOWED_PREFETCH.has(url.pathname)) return
    if (url.pathname === location.pathname || prefetched.has(url.pathname)) return
    prefetched.add(url.pathname)
    const link = document.createElement('link')
    link.rel = 'prefetch'
    link.href = url.pathname
    link.as = 'document'
    document.head.append(link)
  }
  for (const ev of ['pointerenter', 'focusin']) {
    document.addEventListener(ev, e => {
      const a = e.target?.closest?.('a[href]')
      if (a) prefetch(a.getAttribute('href'))
    }, true)
  }

  /* ── 4. Locale helper ─────────────────────────────────────────── */
  const isZh = () => {
    const qp = new URLSearchParams(location.search).get('lang')
    let saved = ''
    try { saved = localStorage.getItem('language') || '' } catch {}
    const pick = (qp || saved || root.lang || navigator.language || 'en').toLowerCase()
    return pick.startsWith('zh')
  }
  const activeLangParam = () => {
    const qp = new URLSearchParams(location.search).get('lang')
    return qp ? '&lang=' + encodeURIComponent(qp) : ''
  }

  /* ── 5. Cmd+K Quick Jump Palette ──────────────────────────────── */
  const buildItems = () => {
    const zh = isZh()
    const t = (en, hk) => zh ? hk : en
    const langQ = activeLangParam()
    const langOnly = langQ ? '?' + langQ.slice(1) : ''
    const units = [
      { id: 'freedom', en: 'Strike Freedom', zh: '突擊自由', code: 'X20A', kw: 'sf freedom strike 突擊自由 強襲自由 自由 x20a', reel: '/spectrum' },
      { id: 'destiny', en: 'Destiny', zh: '命運', code: 'X42S', kw: 'destiny 命運 運命 x42s wings', reel: '/spectrum?unit=destiny' },
      { id: 'infinite-justice', en: 'Infinite Justice', zh: '無限正義', code: 'X19A', kw: 'ij justice infinite 無限正義 隱者 x19a fatum', reel: '/spectrum?unit=infinite-justice' },
      { id: 'legend', en: 'Legend', zh: '傳說', code: 'X666S', kw: 'legend 傳說 传说 x666s dragoon', reel: '/spectrum?unit=legend' }
    ]
    const items = []
    for (const u of units) {
      const name = zh ? u.zh : u.en
      items.push({
        group: t('3D Models', '3D 機體'),
        title: name,
        sub: t(`${u.code} · Interactive 3D Viewer`, `${u.code} · 互動 3D 檢視`),
        badge: '3D',
        href: `/?unit=${u.id}${langQ}`,
        kw: `${u.kw} viewer model 3d 檢視 模型`
      })
    }
    for (const u of units) {
      const name = zh ? u.zh : u.en
      items.push({
        group: t('4K 60fps Reels', '4K 60fps 影片'),
        title: `${name} · 4K Reel`,
        sub: t(`${u.code} · 16s 4K 60fps Showcase`, `${u.code} · 16 秒 4K 60fps 展示片`),
        badge: '4K',
        href: u.reel.includes('?') ? `${u.reel}${langQ}` : `${u.reel}${langOnly}`,
        kw: `${u.kw} reel video film 4k 影片 電影`
      })
    }
    for (const u of units) {
      const name = zh ? u.zh : u.en
      items.push(
        {
          group: t('Parts & Modes', '拆件與型態'),
          title: `${name} · ${t('Parts', '拆件')}`,
          sub: t(`${u.code} · A–O Plate Breakdown`, `${u.code} · A–O 拆件圖鑑`),
          badge: 'A–O',
          href: `/?unit=${u.id}&view=Kit${langQ}`,
          kw: `${u.kw} parts kit plate 拆件 零件 圖鑑`
        },
        {
          group: t('Parts & Modes', '拆件與型態'),
          title: `${name} · ${t('Wings / Action', '光翼 / 動作')}`,
          sub: t(`${u.code} · Modes & Rig Showcase`, `${u.code} · 型態與動作展示`),
          badge: 'RIG',
          href: `/?unit=${u.id}&view=Wings${langQ}`,
          kw: `${u.kw} wings action mode rig 光翼 動作 型態`
        }
      )
    }
    items.push(
      {
        group: t('Explore', '其他頁面'),
        title: t('Play Arena', '進入對戰 Arena'),
        sub: t('Real-time 3D Harbour Battle', '即時 3D 維港對戰'),
        badge: 'PLAY',
        href: `/play${langOnly}`,
        kw: 'play arena battle game 對戰 遊戲 維港'
      },
      {
        group: t('Explore', '其他頁面'),
        title: t("What's New", '更新日誌'),
        sub: t('Release notes & visual diffs', '最新更新同對比截圖'),
        badge: 'LOG',
        href: `/updates${langOnly}`,
        kw: 'updates news changelog 更新 日誌'
      }
    )
    for (const [mode, en, hk] of [
      ['auto', 'Theme: Auto', '主題：跟隨系統'],
      ['light', 'Theme: Light', '主題：淺色'],
      ['dark', 'Theme: Dark', '主題：深色']
    ]) {
      items.push({
        group: t('Appearance', '外觀設定'),
        title: t(en, hk),
        sub: t('Syncs across Studio, Reels & Updates', '同步 Studio、4K 影片與更新頁'),
        badge: mode.toUpperCase(),
        action: () => {
          const btn = document.querySelector(`[data-theme-mode="${mode}"]`)
          if (btn) {
            btn.click()
          } else {
            try { localStorage.setItem('studioTheme', mode) } catch {}
            applyTheme()
          }
        },
        kw: `theme appearance ${mode} 主題 淺色 深色 自動 light dark auto`
      })
    }
    return items
  }

  let dialog, input, list, filtered = [], activeIndex = 0

  const ensureDialog = () => {
    if (dialog) return dialog
    dialog = document.createElement('dialog')
    dialog.className = 'su-palette'
    dialog.setAttribute('aria-label', isZh() ? '快速跳轉' : 'Quick Jump')
    dialog.innerHTML =
      '<div class="su-head">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>' +
        '<input class="su-input" type="search" autocomplete="off" spellcheck="false" enterkeyhint="go">' +
        '<button type="button" class="su-esc">ESC</button>' +
      '</div>' +
      '<div class="su-list" role="listbox"></div>' +
      '<div class="su-foot"><span>↑↓</span><span>↵</span></div>'
    input = dialog.querySelector('.su-input')
    list = dialog.querySelector('.su-list')
    dialog.querySelector('.su-esc').addEventListener('click', () => dialog.close())
    dialog.addEventListener('click', e => {
      if (e.target === dialog) dialog.close()
    })
    input.addEventListener('input', () => render(input.value))
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        if (filtered.length) setActive((activeIndex + 1) % filtered.length)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        if (filtered.length) setActive((activeIndex - 1 + filtered.length) % filtered.length)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        choose(filtered[activeIndex])
      }
    })
    document.body.append(dialog)
    return dialog
  }

  const setActive = idx => {
    activeIndex = idx
    const nodes = list.querySelectorAll('.su-item')
    nodes.forEach((n, i) => {
      const on = i === idx
      n.dataset.active = String(on)
      if (on) n.scrollIntoView({ block: 'nearest' })
    })
  }

  const choose = item => {
    if (!item) return
    dialog.close()
    if (item.action) return item.action()
    if (item.href) location.href = item.href
  }

  const render = query => {
    const zh = isZh()
    const q = String(query || '').trim().toLowerCase()
    const tokens = q ? q.split(/\s+/) : []
    filtered = buildItems().filter(item => {
      if (!tokens.length) return true
      const hay = `${item.group} ${item.title} ${item.sub} ${item.badge} ${item.kw}`.toLowerCase()
      return tokens.every(tok => hay.includes(tok))
    })
    list.textContent = ''
    if (!filtered.length) {
      const empty = document.createElement('div')
      empty.className = 'su-empty'
      empty.textContent = zh ? '搵唔到符合項目' : 'No matching destination'
      list.append(empty)
      activeIndex = 0
      return
    }
    let lastGroup = ''
    filtered.forEach((item, idx) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group
        const g = document.createElement('div')
        g.className = 'su-group'
        g.textContent = item.group
        list.append(g)
      }
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'su-item'
      btn.setAttribute('role', 'option')
      btn.dataset.active = String(idx === 0)
      btn.innerHTML = '<span class="su-item-main"><span class="su-item-title"></span><span class="su-item-sub"></span></span><span class="su-item-badge"></span>'
      btn.querySelector('.su-item-title').textContent = item.title
      btn.querySelector('.su-item-sub').textContent = item.sub
      btn.querySelector('.su-item-badge').textContent = item.badge
      btn.addEventListener('pointerenter', () => setActive(idx))
      btn.addEventListener('click', () => choose(item))
      list.append(btn)
    })
    activeIndex = 0
  }

  const openPalette = () => {
    const dlg = ensureDialog()
    const zh = isZh()
    dlg.setAttribute('aria-label', zh ? '快速跳轉' : 'Quick Jump')
    input.placeholder = zh ? '跳轉機體、拆件、4K 影片或主題…' : 'Jump to unit, parts, 4K reel, or theme…'
    const foot = dlg.querySelector('.su-foot')
    if (foot) {
      foot.innerHTML = zh
        ? '<span>↑↓ 選擇</span><span>↵ 開啟 · ESC 關閉</span>'
        : '<span>↑↓ Navigate</span><span>↵ Open · ESC Close</span>'
    }
    input.value = ''
    render('')
    if (!dlg.open) dlg.showModal()
    requestAnimationFrame(() => input.focus())
  }

  document.addEventListener('click', e => {
    if (e.target?.closest?.('#quick-jump-btn')) {
      e.preventDefault()
      openPalette()
    }
  })
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      if (dialog?.open) dialog.close()
      else openPalette()
      return
    }
    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !dialog?.open) {
      const t = e.target
      if (t?.matches?.('input,textarea,select,[contenteditable]')) return
      if (location.pathname.startsWith('/spectrum')) return
      e.preventDefault()
      openPalette()
    }
  })
})()

import { SUPPORTED_LOCALES, LOCALE_META, normalizeLocale } from './locale.mjs'

export function mountLocalePicker({ button, getLocale, onSelect }) {
  if (!button) return { sync() {} }
  const menu = document.createElement('div')
  menu.className = 'lang-menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Language')
  menu.hidden = true

  const items = new Map()
  for (const code of SUPPORTED_LOCALES) {
    const meta = LOCALE_META[code]
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'lang-menu-item'
    item.setAttribute('role', 'menuitemradio')
    item.dataset.lang = code
    item.innerHTML = `<span class="lang-native">${meta.native}</span><span class="lang-code">${meta.short}</span>`
    item.onclick = (e) => {
      e.stopPropagation()
      close()
      onSelect(code)
      button.focus({ preventScroll: true })
    }
    menu.append(item)
    items.set(code, item)
  }

  document.body.append(menu)
  button.setAttribute('aria-haspopup', 'menu')
  button.setAttribute('aria-expanded', 'false')

  function position() {
    const rect = button.getBoundingClientRect()
    const vw = window.innerWidth || 390
    const menuW = Math.min(220, vw - 16)
    const left = Math.max(8, Math.min(rect.right - menuW, vw - menuW - 8))
    const top = Math.min((window.innerHeight || 700) - 280, rect.bottom + 6)
    menu.style.width = menuW + 'px'
    menu.style.left = left + 'px'
    menu.style.top = Math.max(8, top) + 'px'
  }

  function open() {
    sync()
    menu.hidden = false
    position()
    button.setAttribute('aria-expanded', 'true')
    const active = items.get(normalizeLocale(getLocale()) || 'en')
    active?.focus({ preventScroll: true })
  }

  function close() {
    if (menu.hidden) return
    menu.hidden = true
    button.setAttribute('aria-expanded', 'false')
  }

  function sync() {
    const active = normalizeLocale(getLocale()) || 'en'
    const meta = LOCALE_META[active] || LOCALE_META.en
    button.dataset.active = active
    button.ariaLabel = `Language: ${meta.native}`
    const label = button.querySelector('.lang-current')
    if (label) label.textContent = meta.short
    else button.textContent = meta.short
    for (const [code, item] of items) {
      const selected = code === active
      item.setAttribute('aria-checked', String(selected))
      item.dataset.active = String(selected)
    }
  }

  button.onclick = (e) => {
    e.stopPropagation()
    if (menu.hidden) open()
    else close()
  }

  document.addEventListener('pointerdown', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) close()
  })
  document.addEventListener('keydown', (e) => {
    if (!menu.hidden && e.key === 'Escape') {
      e.preventDefault()
      close()
      button.focus({ preventScroll: true })
    }
  })
  window.addEventListener('resize', () => {
    if (!menu.hidden) position()
  })

  sync()
  return { sync, close, menu }
}

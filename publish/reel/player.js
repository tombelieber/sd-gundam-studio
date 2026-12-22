import {stream} from './stream.mjs'

const $ = id => document.getElementById(id)
const video = $('video')
const screen = $('screen')
const seek = $('seek')
const menu = $('resolution')
const root = document.documentElement
const unit = new URLSearchParams(location.search).get('unit')
let stored
try { stored = localStorage.getItem('language') } catch {}
const availableReels = root.dataset.reels?.split(' ').filter(Boolean) ?? []
const film = unit && availableReels.includes(unit)
  ? (await import('./trio.mjs')).mountReel(unit, stored)
  : null
const control = stream(video, fallback, film)
const english = !(stored || navigator.language || 'en').startsWith('zh')
const text = film?.text ?? ((en, zh) => english ? en : zh)
if (!film) {
  if (video.dataset.poster) video.poster = video.dataset.poster
  if (document.referrer) {
    const source = new URL(document.referrer)
    if (source.origin === location.origin && source.pathname === '/') $('back').href = source.href
  }
  root.lang = text('en-US', 'zh-HK')
}
delete root.dataset.reels
const unitBar = $('su-reel-units')
if (unitBar && availableReels.length) {
  const activeUnit = film ? unit : 'freedom'
  const langParam = new URLSearchParams(location.search).get('lang')
  const names = {
    freedom: text('Strike Freedom', '突擊自由'),
    destiny: text('Destiny', '命運'),
    'infinite-justice': text('Infinite Justice', '無限正義'),
    legend: text('Legend', '傳說')
  }
  unitBar.hidden = false
  for (const link of document.querySelectorAll?.('#su-reel-units a[data-unit]') ?? []) {
    const slug = link.dataset.unit
    if (slug && slug !== 'freedom' && !availableReels.includes(slug)) {
      link.hidden = true
      continue
    }
    if (slug) {
      link.textContent = names[slug] ?? link.textContent
      const target = new URL(link.getAttribute('href'), location.origin)
      if (langParam) target.searchParams.set('lang', langParam)
      link.href = target.pathname + target.search
      if (slug === activeUnit) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
  }
}
const chapters = film?.chapters ?? [
  [0, text('Twin rifles', '雙槍')],
  [1.6, text('Linked rifle', '合體長槍')],
  [5.3, text('DRAGOONs', '龍騎兵')],
  [8.75, text('Chest beam', '胸砲')],
  [11.2, text('Crossfire', '交替射擊')],
  [13.1, text('Full burst', '全機齊射')]
]
let active = -1
let noticeTimer, hideTimer
let restart = false
let played = false
let starting = true
let failed = false
let retryAt = 0
let resume = !matchMedia('(prefers-reduced-motion: reduce)').matches
const clock = t => '0:' + String(Math.floor(t)).padStart(2, '0')
const label = (id, title) => $(id).setAttribute('aria-label', title)
function button(id, title, icon) {
  label(id, title)
  $(id).querySelector('use').setAttribute('href', '#' + icon)
}
function message(value, duration = 0) {
  clearTimeout(noticeTimer)
  $('notice').textContent = value
  if (duration) noticeTimer = setTimeout(() => message(''), duration)
}
function busy(value) {
  screen.setAttribute('aria-busy', String(value))
  center()
}

function center() {
  $('center').hidden = screen.getAttribute('aria-busy') === 'true' || !video.paused ||
    (played && !video.ended && !failed)
}
function progress() {
  const s = video.ended ? 16 : Math.min(video.currentTime,16)
  seek.value = s
  $('scrub').style.setProperty('--position', (s / 16 * 100) + '%')
  $('clock').firstElementChild.textContent = clock(s)
  const index = chapters.findLastIndex(([at]) => s + .001 >= at)
  if (index === active) return
  active = index
  for (const [i, item] of Array.from($('chapters').children).entries()) {
    item.setAttribute('aria-current', String(i === index))
  }
}
function reveal() {
  document.body.classList.remove('quiet')
  clearTimeout(hideTimer)
  if (!video.paused) hideTimer = setTimeout(() => {
    if (!video.paused && !document.activeElement?.matches(':focus-visible')) {
      document.body.classList.add('quiet')
    }
  }, 2400)
}
function transport() {
  const action = failed ? text('Try again','重試') : video.ended ? text('Replay','重播') :
    video.paused ? text('Play','播放') : text('Pause','暫停')
  const icon = failed || video.ended ? 'again' : video.paused ? 'play' : 'pause'
  button('toggle',action,icon)
  button('center',action,icon)
  center()
  reveal()
}
function volume() {
  button('audio',video.muted ? text('Unmute','開聲') : text('Mute','靜音'),video.muted ? 'muted' : 'sound')
  $('audio').querySelector('span').textContent = video.muted ? text('Sound on','開聲') : text('Mute','靜音')
}
function quality(mode, at, play) {
  failed = false
  starting = true
  resume = play
  busy(true)
  message('')
  menu.value = mode
  $('quality').firstElementChild.textContent = mode === 'hd' ? 'HD' : '4K'
  transport()
  control.load(mode, at, play)
}
function fallback(mode, at) {
  if (mode === '4k') {
    quality('hd', at, resume)
    message(text('Switched to 1080p','已切換至 1080p'),3500)
  } else {
    if (film) retryAt = at
    control.stop()
    failed = true
    starting = false
    busy(false)
    transport()
    message(text('Check your connection and tap to retry','請檢查網絡，再按重試'))
  }
}
function playFrom(t) {
  if (failed) return quality(menu.value,t ?? retryAt,true)
  if (t != null) control.seek(t)
  resume = true
  control.play().catch(transport)
}
function toggle() {
  if (failed || video.paused) playFrom(video.ended ? 0 : null)
  else { resume = false; video.pause() }
}
async function full() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (screen.requestFullscreen && document.fullscreenEnabled) await screen.requestFullscreen()
    else video.webkitEnterFullscreen()
  } catch {
    message(text('Rotate your phone for a wider view','橫放手機可放大畫面'),2600)
  }
}

label('resolution',text('Picture quality','畫質'))
label('chapters',text('Chapters','片段'))
label('seek',text('Seek','播放進度'))
button('full',text('Fullscreen','全螢幕'),'expand')
$('back').querySelector('span').textContent = text('Studio','工作室')
for (const [i,[at,title]] of chapters.entries()) {
  const item = document.createElement('button')
  const image = document.createElement('span')
  const time = document.createElement('b')
  time.textContent = clock(at)
  image.style.setProperty('--tile', i * 20 + '%')
  image.append(time)
  item.append(image,title)
  item.onclick = () => playFrom(at)
  $('chapters').append(item)
  if (at) {
    const tick = document.createElement('i')
    tick.style.left = (at / 16 * 100) + '%'
    $('marks').append(tick)
  }
}
video.controls = false
video.muted = true
video.onvolumechange = volume
video.ontimeupdate = progress
video.onended = () => { resume = false; progress(); transport() }
video.onplay = transport
video.onpause = () => { if (!starting) busy(false); transport() }
video.onwaiting = () => { if (!video.paused && !failed) busy(true) }
video.onplaying = video.oncanplay = () => {
  if (!video.paused) played = true
  starting = false
  busy(false)
  transport()
}
video.onclick = () => {
  if (document.body.classList.contains('quiet') &&
      (document.fullscreenElement || matchMedia('(orientation: landscape) and (max-height:580px)').matches)) reveal()
  else toggle()
}
$('toggle').onclick = $('center').onclick = toggle
$('audio').onclick = () => {
  video.muted = !video.muted
  if (!video.muted && video.paused) playFrom(video.ended ? 0 : null)
}
$('full').onclick = full
document.onfullscreenchange = () => {
  const expanded = !!document.fullscreenElement
  button('full',expanded ? text('Exit fullscreen','退出全螢幕') : text('Fullscreen','全螢幕'), expanded ? 'collapse' : 'expand')
  reveal()
}
menu.onchange = () => quality(menu.value, failed ? retryAt : video.ended ? 0 : video.currentTime, !video.paused || failed)
seek.onpointerdown = event => { seek.setPointerCapture(event.pointerId); restart = !video.paused; video.pause() }
seek.oninput = () => {
  control.seek(+seek.value)
  progress()
}
seek.onpointerup = seek.onpointercancel = () => { if (restart) playFrom(); restart = false }
document.addEventListener('keydown', event => {
  if (film && event.key === 'Escape' && !document.fullscreenElement && !event.target.matches('select')) {
    $('back').click()
    return
  }
  if (event.target.matches('input,select,a,button') || event.altKey || event.metaKey || event.ctrlKey) return
  if (event.key === ' ') {event.preventDefault(); toggle()}
  if (event.key === 'Escape' && !document.fullscreenElement) $('back').click()
  if (event.key === 'm') $('audio').click()
  if (event.key === 'f') full()
  if (event.key === 'ArrowLeft') { event.preventDefault(); control.seek(Math.max(0, video.currentTime - 2)) }
  if (event.key === 'ArrowRight') { event.preventDefault(); control.seek(Math.min(16, video.currentTime + 2)) }
  if (/^[1-6]$/.test(event.key)) {
    const idx = Number(event.key) - 1
    if (chapters[idx]) { event.preventDefault(); playFrom(chapters[idx][0]) }
  }
})
for (const type of ['pointermove','focusin','keydown']) document.addEventListener(type,reveal)
volume()
progress()
quality('4k',0,resume)
window.addEventListener('pagehide', event => {
  if (!event.persisted) {
    control.stop()
    film?.dispose()
  }
})

// A saved Studio tab may still be served by a pre-reel worker. This separate
// path is reachable even there. Switch over during the film, never reload it.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistration().then(reg => {
    if (reg?.scope !== location.origin + '/') return
    const activate = () => reg.waiting?.postMessage('activate')
    const observe = () => reg.installing?.addEventListener('statechange', activate)
    // A second update check can be throttled when a worker is already
    // waiting. Apply that worker before checking for anything newer.
    reg.addEventListener('updatefound', observe)
    observe()
    activate()
    return reg.update()
  }).catch(() => {})
}

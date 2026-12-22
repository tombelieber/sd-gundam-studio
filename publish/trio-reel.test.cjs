const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { createHash } = require('node:crypto')
const { packTrio } = require('./trio-pack.cjs')
const { packPlayer } = require('./reel/pack.cjs')
const { SUPPORTED_LOCALES } = require('../arena/locale.mjs')

const cuts = {
  destiny: [0, 1.6, 4, 6.6, 9.4, 12.7],
  'infinite-justice': [0, 1.6, 5.2, 7.5, 10.4, 12.7],
  legend: [0, 1.6, 4, 7.2, 10.1, 12.15]
}
const units = Object.keys(cuts)
const files = ['poster.webp', 'chapters.webp', 'reel.mp4', 'fallback.mp4']

// The viewer reads an already packed site. Only the presence and exact names
// of output media matter here. The Studio exporter verifies the bytes.
function fixture(t, films = units) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-reels-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const site = path.join(tmp, 'site')
  if (films.length) {
    const data = Buffer.from(JSON.stringify({ nodes: [{name: 'Unit'}], meshes: [{}] }))
    const model = Buffer.alloc(20 + data.length)
    model.write('glTF')
    model.writeUInt32LE(2, 4)
    model.writeUInt32LE(model.length, 8)
    model.writeUInt32LE(data.length, 12)
    model.write('JSON', 16)
    data.copy(model, 20)
    for (const slug of units) {
      const dir = path.join(tmp, 'trio', slug)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, 'model.glb'), model)
    }
    fs.writeFileSync(tmp + '/index.html', '<script type="module" src="trio.js"></script>')
    fs.writeFileSync(tmp + '/main.js', '')
  }
  packTrio(tmp, site, { source: tmp })
  for (const unit of films) for (const name of files) {
    fs.writeFileSync(path.join(site, 'trio', unit, name), unit + name)
  }
  return site
}

test('the reel pack enables only complete films after Studio export', async t => {
  const site = fixture(t)
  fs.cpSync(site + '/trio/legend', site + '/trio/other', { recursive: true })
  const read = name => fs.readFileSync(path.join(site, name), 'utf8')
  const hash = createHash('sha256')
  assert.deepEqual(packPlayer(site, hash), units)
  assert.match(read('spectrum.html'), /data-reels="destiny infinite-justice legend"/)
  assert.doesNotMatch(read('spectrum.html'), /Watch Strike Freedom|Strike Freedom · 4K Reel/)
  assert.doesNotMatch(read('spectrum.html'), /\sposter=|<[^>]+\sdownload\b/)
  assert.doesNotMatch(read('reel/trio.mjs'), /file:\/\/|\.blend\b|\/Users\/|\/tmp\/|\.glb\b/)
  const { reelFor, studioTarget } = await import(pathToFileURL(site + '/reel/trio.mjs'))
  for (const unit of units) for (const lang of SUPPORTED_LOCALES) {
    const film = reelFor(unit, { search: '?lang=' + lang, stored: 'ko', languages: ['ja'] })
    assert.equal(film.locale, lang)
    assert.ok(film.name)
    assert.equal(film.chapters[0][1].includes('Studio'), unit !== 'infinite-justice')
    assert.deepEqual(film.chapters.map(([at]) => at), cuts[unit])
    assert.ok(film.chapters.every(([, name]) => name?.length > 0))
    assert.deepEqual([film.poster, film.sheet, film.uhd, film.hd], files.map(name => '/trio/' + unit + '/' + name))
  }
  assert.equal(reelFor('legend', { languages: ['zh-SG'] }).name, '传说')
  for (const unit of ['../destiny', '__proto__', 'freedom', '//example.org', 'constructor']) {
    assert.equal(reelFor(unit), null)
  }
  const current = new URL('https://example.org/spectrum?unit=legend&lang=ja&room=ignored')
  for (const from of ['', 'https://other.example/', 'https://example.org/play']) {
    assert.deepEqual(studioTarget(current, from, 'legend'), { href: 'https://example.org/?unit=legend&lang=ja', fromStudio: false })
  }
  fs.writeFileSync(site + '/trio/legend/chapters.webp', '')
  fs.unlinkSync(site + '/trio/destiny/fallback.mp4')
  fs.symlinkSync('../legend/fallback.mp4', site + '/trio/destiny/fallback.mp4')
  assert.deepEqual(packPlayer(site), ['infinite-justice'])
})

// Exercise the exact packed entry, including its lazy module and event wiring.
class Element extends EventTarget {
  children = []
  dataset = {}
  style = { setProperty(key, value) { this[key] = value } }
  classList = { remove() {}, add() {}, contains() { return false } }
  firstElementChild = {}
  append(...items) { this.children.push(...items) }
  setAttribute(key, value) { this[key] = value }
  getAttribute(key) { return this[key] }
  removeAttribute(key) { delete this[key] }
  querySelector(selector) { return this[selector] ??= new Element() }
  click() { this.onclick({ preventDefault() {} }) }
}

async function openPlayer(t, site, url, referrer = '') {
  const html = fs.readFileSync(site + '/spectrum.html', 'utf8')
  const elements = Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => [id, new Element()]))
  const doc = Object.assign(new Element(), {
    body: new Element(), documentElement: new Element(), referrer,
    getElementById: id => elements[id], createElement: () => new Element()
  })
  doc.documentElement.dataset.reels = html.match(/data-reels="([^"]+)"/)?.[1]
  const { video } = elements
  video.dataset.poster = html.match(/data-poster="([^"]+)"/)?.[1]
  Object.assign(video, {
    readyState: 0, paused: true, currentTime: 0, canPlayType: () => 'maybe',
    play() { this.paused = false; this.onplay(); return Promise.resolve() },
    pause() { this.paused = true; this.onpause() },
    load() { this.readyState = this.currentTime = 0; this.paused = true },
    ready() { this.readyState = 4; this.dispatchEvent(new Event('loadedmetadata')); this.oncanplay() }
  })
  const env = {
    document: doc, window: new Element(), location: new URL(url),
    history: { length: 2, back: t.mock.fn() },
    localStorage: { getItem: key => key === 'language' ? 'en' : 'light' },
    matchMedia: () => Object.assign(new Element(), { matches: true })
  }
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const [key, value] of Object.entries(env)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key])
  }
  await import(pathToFileURL(site + '/reel/player.js'))
  return elements
}

test('the selected film owns the poster, chapters, seek, 4K to HD retry and Studio Back', async t => {
  const site = fixture(t)
  packPlayer(site)
  const from = 'https://example.org/?unit=legend&view=Kit&plate=K&lang=zh-HK'
  const { video, back, screen, chapters, audio, toggle, resolution } = await openPlayer(
    t, site, 'https://example.org/spectrum?unit=legend&lang=zh-HK', from)
  assert.equal(document.documentElement.lang, 'zh-HK')
  assert.equal(document.documentElement.dataset.paper, 'yes')
  assert.equal(screen['aria-label'], '傳說')
  assert.equal(video.poster, '/trio/legend/poster.webp')
  assert.equal(video.src, '/trio/legend/reel.mp4')
  assert.equal(video.paused, true, 'reduced motion suppresses autoplay')
  assert.equal(video.muted, true)
  assert.equal(chapters.style['--sheet'], 'url(/trio/legend/chapters.webp)')
  assert.equal(chapters.children.length, 6)
  assert.equal(chapters.children[5].children[1], '全方位射擊')
  chapters.children[5].click()
  video.ready()
  video.ontimeupdate()
  assert.equal(video.currentTime, 12.15)
  assert.equal(chapters.children[5]['aria-current'], 'true')
  assert.equal(screen['aria-busy'], 'false')
  audio.click()
  assert.equal(video.muted, false)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('HD'))
  video.dispatchEvent(new Event('error'))
  await new Promise(setImmediate)
  assert.equal(fetch.mock.calls[0].arguments[0], '/trio/legend/fallback.mp4')
  assert.match(video.src, /^blob:/)
  assert.equal(resolution.value, 'hd')
  video.ready()
  assert.equal(video.currentTime, 12.15)
  assert.equal(video.paused, false)
  toggle.click()
  assert.equal(video.paused, true)
  resolution.value = '4k'
  resolution.onchange()
  video.ready()
  assert.equal(video.currentTime, 12.15)
  assert.equal(video.paused, true)
  assert.equal(video.src, '/trio/legend/reel.mp4')
  video.dispatchEvent(new Event('error'))
  video.ready()
  video.dispatchEvent(new Event('error'))
  assert.equal(toggle['aria-label'], '重試')
  toggle.click()
  await new Promise(setImmediate)
  video.ready()
  assert.equal(video.currentTime, 12.15, 'manual retry also returns to the selected chapter')
  assert.equal(video.paused, false)
  assert.equal(back.href, from)
  back.click()
  assert.equal(history.back.mock.callCount(), 1)
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(video.src, undefined)
})

test('an unavailable selection cannot redirect playback away from Strike Freedom', async t => {
  const site = fixture(t, ['legend'])
  assert.deepEqual(packPlayer(site), ['legend'])
  const { video } = await openPlayer(t, site, 'https://example.org/spectrum?unit=destiny')
  assert.equal(video.poster, '/reel/poster.jpg')
  assert.equal(video.src, '/reel/film.m3u8')
  window.dispatchEvent(new Event('pagehide'))
})

test('a unit link without packed media keeps the original Strike Freedom HLS reel', async t => {
  const site = fixture(t, [])
  assert.deepEqual(packPlayer(site), [])
  assert.equal(fs.existsSync(site + '/reel/trio.mjs'), false)
  const { video, chapters } = await openPlayer(t, site, 'https://example.org/spectrum?unit=destiny')
  assert.equal(video.src, '/reel/film.m3u8')
  assert.equal(chapters.children[0].children[1], 'Twin rifles')
  chapters.children[5].click()
  video.ready()
  assert.equal(video.currentTime, 13.1)
  window.dispatchEvent(new Event('pagehide'))
})

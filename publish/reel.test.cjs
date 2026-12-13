const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { verify } = require('./reel/pack.cjs')

test('only approved streaming media can enter the public reel', () => {
  const assets = require('./reel/assets.json')
  const segments = Array.from({length: 11}, (_, i) => 'clip-' + String(i).padStart(2, '0') + '.m4s')
  assert.deepEqual(Object.keys(assets).sort(), [
    'chapters.jpg', 'film.m3u8', 'init.mp4', 'poster.jpg', 'fallback.mp4', ...segments
  ].sort())
  for (const name of [...Object.keys(assets), 'private.glb', '../movie.mp4', 'toString']) {
    assert.throws(() => verify(name, Buffer.from('bad input')), /Unapproved/)
  }
})

test('the reel has a separate entry path and stays out of the model preload', () => {
  const read = file => fs.readFileSync('publish/' + file, 'utf8')
  assert.match(read('index.html'), /id="reel" href="\/spectrum"/)
  assert.doesNotMatch(read('sw.js'), /\/reel\/|\/spectrum/)
  assert.match(read('reel/spectrum.html'), /<video [^>]*playsinline[^>]*muted/)
  assert.match(read('reel/_headers'), /application\/vnd\.apple\.mpegurl/)
})

class Player extends EventTarget {
  currentTime = 0
  readyState = 0
  plays = 0
  canPlayType() { return 'maybe' }
  play() { this.plays++; return Promise.resolve() }
  removeAttribute() { delete this.src }
  load() { this.currentTime = 0; this.readyState = 0 }
  metadata() { this.readyState = 1; this.dispatchEvent(new Event('loadedmetadata')) }
}

test('a chapter selected before metadata takes precedence over the initial seek', async () => {
  const {stream} = await import('./reel/stream.mjs')
  const video = new Player()
  const playback = stream(video, assert.fail)
  await playback.load('4k', 1.6, false)
  assert.equal(video.src, '/reel/film.m3u8')
  playback.seek(8.75)
  video.metadata()
  assert.equal(video.currentTime, 8.75)
  assert.equal(video.plays, 0)
  playback.stop()
})

test('a slow HD response cannot replace a newer UHD selection', async t => {
  const {stream} = await import('./reel/stream.mjs')
  const video = new Player()
  const playback = stream(video, assert.fail)
  let finish
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { finish = resolve }))
  const hd = playback.load('hd', 0, true)
  await playback.load('4k', 13.1, false)
  finish(new Response('HD'))
  await hd
  video.metadata()
  assert.equal(video.src, '/reel/film.m3u8')
  assert.equal(video.currentTime, 13.1)
  assert.equal(video.plays, 0)
  playback.stop()
})

test('the HD fallback supports seeking without byte ranges and releases its blob', async t => {
  const {stream} = await import('./reel/stream.mjs')
  const video = new Player()
  const playback = stream(video, assert.fail)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('HD'))
  await playback.load('hd', 14.1, true)
  assert.equal(fetch.mock.calls[0].arguments[0], '/reel/fallback.mp4')
  assert.match(video.src, /^blob:/)
  const url = video.src
  video.metadata()
  assert.equal(video.currentTime, 14.1)
  assert.equal(video.plays, 1)
  await playback.load('4k', 14.1, true)
  // WebKit can finish reading the HD source after a new quality was chosen.
  assert.ok(require('node:buffer').resolveObjectURL(url))
  await playback.load('hd', 7.5, false)
  video.metadata()
  assert.equal(video.src, url)
  assert.equal(video.currentTime, 7.5)
  assert.equal(fetch.mock.calls.length, 1)
  playback.stop()
  assert.equal(video.src, undefined)
  assert.equal(require('node:buffer').resolveObjectURL(url), undefined)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { isRangeMediaPath, parseSingleRange, handleMediaRange } from './media-range.mjs'

function makeEnv(payload, overrides = {}) {
  const bytes = new TextEncoder().encode(payload)
  return {
    MEDIA_SIZES: { '/reel/clip-00.m4s': bytes.byteLength, '/trio/destiny/reel.mp4': bytes.byteLength, ...overrides },
    ASSETS: {
      async fetch(req) {
        assert.equal(req.headers.get('Range'), null, 'upstream fetch must strip Range')
        assert.equal(req.headers.get('If-Range'), null, 'upstream fetch must strip If-Range')
        return new Response(req.method === 'HEAD' ? null : bytes, {
          status: 200,
          headers: { 'Cache-Control': 'public, max-age=3600', ETag: '"abc"' }
        })
      }
    }
  }
}

test('isRangeMediaPath strictly matches public video assets only', () => {
  assert.equal(isRangeMediaPath('/reel/clip-00.m4s'), true)
  assert.equal(isRangeMediaPath('/reel/init.mp4'), true)
  assert.equal(isRangeMediaPath('/reel/fallback.mp4'), true)
  assert.equal(isRangeMediaPath('/trio/destiny/reel.mp4'), true)
  assert.equal(isRangeMediaPath('/trio/infinite-justice/fallback.mp4'), true)
  assert.equal(isRangeMediaPath('/trio/legend/reel.mp4'), true)
  assert.equal(isRangeMediaPath('/trio/destiny/model.glb'), false)
  assert.equal(isRangeMediaPath('/trio/other/reel.mp4'), false)
  assert.equal(isRangeMediaPath('/reel/film.m3u8'), false)
  assert.equal(isRangeMediaPath('/workshop/video.mp4'), false)
})

test('parseSingleRange handles bounded, open, suffix, malformed and unsatisfiable ranges', () => {
  assert.deepEqual(parseSingleRange('bytes=0-1', 100), { kind: 'ok', start: 0, end: 1 })
  assert.deepEqual(parseSingleRange('bytes=10-', 100), { kind: 'ok', start: 10, end: 99 })
  assert.deepEqual(parseSingleRange('bytes=90-999', 100), { kind: 'ok', start: 90, end: 99 })
  assert.deepEqual(parseSingleRange('bytes=-10', 100), { kind: 'ok', start: 90, end: 99 })
  assert.deepEqual(parseSingleRange('bytes=-500', 100), { kind: 'ok', start: 0, end: 99 })
  assert.deepEqual(parseSingleRange('bytes=100-101', 100), { kind: 'unsatisfiable' })
  assert.deepEqual(parseSingleRange('bytes=20-10', 100), { kind: 'unsatisfiable' })
  assert.deepEqual(parseSingleRange('bytes=-0', 100), { kind: 'unsatisfiable' })
  assert.deepEqual(parseSingleRange('bytes=0-1, 4-5', 100), { kind: 'none' })
  assert.deepEqual(parseSingleRange('items=0-1', 100), { kind: 'none' })
  assert.deepEqual(parseSingleRange(null, 100), { kind: 'none' })
})

test('handleMediaRange serves exact 206 slices, 200 full lengths, HEAD, 416 and omits Accept-Ranges when unknown', async () => {
  const data = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const env = makeEnv(data)
  const url = new URL('https://sd-gundam-studio.tomtang3.ai/trio/destiny/reel.mp4')

  // 2-byte Safari probe fast path
  const probe = await handleMediaRange(new Request(url, { headers: { Range: 'bytes=0-1' } }), env, url)
  assert.equal(probe.status, 206)
  assert.equal(probe.headers.get('Content-Range'), `bytes 0-1/${data.length}`)
  assert.equal(probe.headers.get('Content-Length'), '2')
  assert.equal(probe.headers.get('Accept-Ranges'), 'bytes')
  assert.equal(probe.headers.get('Content-Type'), 'video/mp4')
  assert.equal(probe.headers.get('Cache-Control'), 'public, max-age=3600')
  assert.equal(await probe.text(), '01')

  // Suffix range
  const tail = await handleMediaRange(new Request(url, { headers: { Range: 'bytes=-4' } }), env, url)
  assert.equal(tail.status, 206)
  assert.equal(tail.headers.get('Content-Range'), `bytes ${data.length - 4}-${data.length - 1}/${data.length}`)
  assert.equal(await tail.text(), 'WXYZ')

  // Full 200
  const full = await handleMediaRange(new Request(url), env, url)
  assert.equal(full.status, 200)
  assert.equal(full.headers.get('Content-Length'), String(data.length))
  assert.equal(full.headers.get('Accept-Ranges'), 'bytes')
  assert.equal(await full.text(), data)

  // HEAD with Range
  const head = await handleMediaRange(new Request(url, { method: 'HEAD', headers: { Range: 'bytes=2-5' } }), env, url)
  assert.equal(head.status, 206)
  assert.equal(head.headers.get('Content-Length'), '4')
  assert.equal(await head.text(), '')

  // Unsatisfiable 416
  const oob = await handleMediaRange(new Request(url, { headers: { Range: 'bytes=999-1000' } }), env, url)
  assert.equal(oob.status, 416)
  assert.equal(oob.headers.get('Content-Range'), `bytes */${data.length}`)

  // Large streaming slice (> 65536 bytes)
  const big = 'a'.repeat(40000) + 'BCDE' + 'z'.repeat(70000)
  const bigUrl = new URL('https://sd-gundam-studio.tomtang3.ai/reel/clip-00.m4s')
  const bigEnv = makeEnv(big)
  const bigRes = await handleMediaRange(new Request(bigUrl, { headers: { Range: 'bytes=10-100009' } }), bigEnv, bigUrl)
  assert.equal(bigRes.status, 206)
  assert.equal(bigRes.headers.get('Content-Type'), 'video/iso.segment')
  assert.equal(bigRes.headers.get('Content-Length'), '100000')
  const bigText = await bigRes.text()
  assert.equal(bigText.length, 100000)
  assert.equal(bigText.slice(39990, 39994), 'BCDE')

  // Unknown size omits Accept-Ranges lie
  const unknownUrl = new URL('https://sd-gundam-studio.tomtang3.ai/reel/unknown.mp4')
  const unknown = await handleMediaRange(new Request(unknownUrl, { headers: { Range: 'bytes=0-1' } }), env, unknownUrl)
  assert.equal(unknown.status, 200)
  assert.equal(unknown.headers.get('Accept-Ranges'), null)
})

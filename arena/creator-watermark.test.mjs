import test from 'node:test'
import assert from 'node:assert/strict'
import {
  creatorAttributionText,
  creatorWatermarkLayout,
  drawCreatorWatermark
} from './creator-watermark.mjs'

function makeMockCtx(calls = []) {
  const noop = () => {}
  return new Proxy({
    fillText(text, x, y, maxWidth) {
      calls.push({text: String(text), x, y, maxWidth, fillStyle: this.fillStyle})
    }
  }, {get: (obj, key) => obj[key] ?? noop})
}

test('creatorAttributionText uses public @tomtang3.ai brand across all 7 locales with zero personal/forbidden strings', () => {
  const samples = [
    ['zh-HK', '個人非商業作品 · @tomtang3.ai'],
    ['zh-TW', '個人非商業作品 · @tomtang3.ai'],
    ['zh-CN', '个人非商业作品 · @tomtang3.ai'],
    ['en', 'Fan Demo · @tomtang3.ai'],
    ['ja', '非商用ファンデモ · @tomtang3.ai'],
    ['ko', '비영리 팬 데모 · @tomtang3.ai'],
    ['th', 'เดโมแฟนเมดไม่แสวงหากำไร · @tomtang3.ai']
  ]
  for (const [locale, expected] of samples) {
    const line = creatorAttributionText(locale)
    assert.equal(line, expected)
    assert.equal(creatorAttributionText(locale, {compact: true}), '@tomtang3.ai')
    assert.doesNotMatch(line, /tombelieber|vickyai|donate|donation|tip|payme|ko-fi|sponsor/i)
  }
})

test('creatorWatermarkLayout keeps watermark inside viewport and below touch weapon bar', () => {
  const desktop = creatorWatermarkLayout(1280, 720, {touch: false, safeBottom: 0})
  assert.equal(desktop.x, 640)
  assert.equal(desktop.compact, false)
  assert.ok(desktop.y >= 705 && desktop.y <= 716)

  const mobileLandscape = creatorWatermarkLayout(844, 390, {touch: true, safeBottom: 21, keysBottom: 369})
  assert.equal(mobileLandscape.compact, false)
  assert.ok(mobileLandscape.y >= 377 && mobileLandscape.y <= 386)

  const mobilePortrait = creatorWatermarkLayout(390, 844, {touch: true, safeBottom: 34, keysBottom: 810})
  assert.equal(mobilePortrait.compact, true)
  assert.equal(mobilePortrait.fontSize, 9.5)
  assert.ok(mobilePortrait.y >= 818 && mobilePortrait.y <= 840)
})

test('drawCreatorWatermark draws softly in normal and clean flight modes', () => {
  const calls = []
  const ctx = makeMockCtx(calls)

  const normal = drawCreatorWatermark(ctx, 1280, 720, 'zh-HK', {clean: false})
  assert.equal(normal.text, '個人非商業作品 · @tomtang3.ai')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].fillStyle, 'rgba(226, 244, 255, 0.58)')

  const clean = drawCreatorWatermark(ctx, 390, 844, 'en', {touch: true, clean: true, safeBottom: 34, keysBottom: 810})
  assert.equal(clean.text, '@tomtang3.ai')
  assert.equal(calls.length, 2)
  assert.equal(calls[1].fillStyle, 'rgba(226, 244, 255, 0.42)')
})

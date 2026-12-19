import test from 'node:test'
import assert from 'node:assert/strict'
import {detectLocale} from './locale.mjs'

test('detectLocale picks zh-HK for HK/TW/CN browser preferences and preserves overrides', () => {
  assert.equal(detectLocale({languages: ['zh-HK', 'en-US']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-TW', 'en']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-Hant-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['en-US', 'zh-HK']}), 'en')
  assert.equal(detectLocale({language: 'ja-JP'}), 'en')
  assert.equal(detectLocale({stored: 'en', languages: ['zh-HK']}), 'en')
  assert.equal(detectLocale({stored: 'zh-HK', languages: ['en-US']}), 'zh-HK')
  assert.equal(detectLocale({search: '?lang=zh-HK', stored: 'en', languages: ['en-US']}), 'zh-HK')
  assert.equal(detectLocale({search: '?lang=en', stored: 'zh-HK', languages: ['zh-HK']}), 'en')
})

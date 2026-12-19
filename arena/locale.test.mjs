import test from 'node:test'
import assert from 'node:assert/strict'
import {detectLocale} from './locale.mjs'

test('detectLocale strictly follows browser primary UI locale and explicit overrides', () => {
  // HK English and non-Chinese primaries with HK secondary region tags MUST stay English
  assert.equal(detectLocale({languages: ['en-HK', 'zh-Hant-HK']}), 'en')
  assert.equal(detectLocale({languages: ['en-GB', 'en-US']}), 'en')
  assert.equal(detectLocale({languages: ['en-US', 'zh-HK']}), 'en')
  assert.equal(detectLocale({languages: ['ja-JP', 'zh-Hant-HK']}), 'en')
  assert.equal(detectLocale({languages: ['fil-PH', 'zh-HK']}), 'en')
  assert.equal(detectLocale({language: 'ja-JP'}), 'en')

  // Chinese primary UI locale selects zh-HK
  assert.equal(detectLocale({languages: ['zh-HK', 'en-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-TW', 'en']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-Hant-HK']}), 'zh-HK')
  assert.equal(detectLocale({language: 'zh-CN'}), 'zh-HK')

  // Explicit saved preference and query param always win
  assert.equal(detectLocale({stored: 'en', languages: ['zh-HK']}), 'en')
  assert.equal(detectLocale({stored: 'zh-HK', languages: ['en-HK']}), 'zh-HK')
  assert.equal(detectLocale({search: '?lang=zh-HK', stored: 'en', languages: ['en-US']}), 'zh-HK')
  assert.equal(detectLocale({search: '?lang=en', stored: 'zh-HK', languages: ['zh-HK']}), 'en')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {detectLocale, detectLocaleWithSource, normalizeLocale, SUPPORTED_LOCALES} from './locale.mjs'
import {translate} from './locale-translate.mjs'

test('detectLocale strictly follows browser primary UI locale and explicit overrides across all 7 locales', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['en', 'zh-HK', 'zh-TW', 'zh-CN', 'ja', 'ko', 'th'])

  // HK English and unsupported primaries with HK secondary region tags MUST stay English
  assert.equal(detectLocale({languages: ['en-HK', 'zh-Hant-HK']}), 'en')
  assert.equal(detectLocale({languages: ['en-GB', 'en-US']}), 'en')
  assert.equal(detectLocale({languages: ['en-US', 'zh-HK']}), 'en')
  assert.equal(detectLocale({languages: ['fil-PH', 'zh-HK']}), 'en')
  assert.equal(detectLocale({languages: ['fr-FR', 'zh-HK']}), 'en')

  // East & Southeast Asian primary UI locales auto-resolve natively
  assert.equal(detectLocale({languages: ['ja-JP', 'en-US']}), 'ja')
  assert.equal(detectLocale({language: 'ja'}), 'ja')
  assert.equal(detectLocale({languages: ['ko-KR', 'en']}), 'ko')
  assert.equal(detectLocale({language: 'th-TH'}), 'th')

  // Chinese regional script mapping
  assert.equal(detectLocale({languages: ['zh-HK', 'en-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-Hant-HK']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-MO']}), 'zh-HK')
  assert.equal(detectLocale({languages: ['zh-TW', 'en']}), 'zh-TW')
  assert.equal(detectLocale({languages: ['zh-Hant-TW']}), 'zh-TW')
  assert.equal(detectLocale({language: 'zh-CN'}), 'zh-CN')
  assert.equal(detectLocale({languages: ['zh-Hans-SG', 'en-SG']}), 'zh-CN')
  assert.equal(detectLocale({languages: ['zh-SG']}), 'zh-CN')

  // Explicit saved preference and query param always win and report source accurately
  assert.deepEqual(detectLocaleWithSource({stored: 'en', languages: ['zh-HK']}), {locale: 'en', source: 'saved'})
  assert.deepEqual(detectLocaleWithSource({stored: 'ja', languages: ['en-HK']}), {locale: 'ja', source: 'saved'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=zh-TW', stored: 'en', languages: ['en-US']}), {locale: 'zh-TW', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=zh-CN', stored: 'zh-HK', languages: ['zh-HK']}), {locale: 'zh-CN', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=ko', stored: 'ja', languages: ['ja-JP']}), {locale: 'ko', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({search: '?lang=th'}), {locale: 'th', source: 'query'})
  assert.deepEqual(detectLocaleWithSource({languages: ['ja-JP']}), {locale: 'ja', source: 'browser'})
  assert.deepEqual(detectLocaleWithSource({languages: ['es-ES']}), {locale: 'en', source: 'default'})
  assert.equal(normalizeLocale('zh_Hant_TW'), 'zh-TW')
  assert.equal(normalizeLocale('zh_Hans_CN'), 'zh-CN')
})

test('translate resolves authentic copy across all 7 locales including arrays and dynamic templates', () => {
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'en'), 'Strike Freedom')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-HK'), '突擊自由高達')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-TW'), '攻擊自由鋼彈')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'zh-CN'), '强袭自由高达')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'ja'), 'ストライクフリーダム')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'ko'), '스트라이크 프리덤')
  assert.equal(translate('Strike Freedom', '突擊自由高達', 'th'), 'สไตรค์ฟรีดอม')

  // Array form
  assert.deepEqual(translate(['Auto', 'Light', 'Dark'], ['自動', '淺色', '深色'], 'ja'), ['自動', 'ライト', 'ダーク'])
  assert.deepEqual(translate(['Auto', 'Light', 'Dark'], ['自動', '淺色', '深色'], 'zh-CN'), ['自动', '浅色', '深色'])

  // Dynamic templates
  assert.equal(translate('Victoria Harbour PvP #2', '維港百人混戰房 #2', 'ja'), 'ビクトリア・ハーバー PvP #2')
  assert.equal(translate('Damage 42%', '破壞度 42%', 'ko'), '파괴율 42%')
  assert.equal(translate('Public Room #1 · ', '公開房 #1 · ', 'th'), 'ห้องสาธารณะ #1 · ')
  assert.equal(translate('Signed in as Kira', '已登入：Kira', 'ja'), 'ログイン完了：Kira')
  assert.equal(translate('RECONNECTING', '重新連線中', 'en'), 'RECONNECTING')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-HK'), '重新連線中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-TW'), '重新連線中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'zh-CN'), '重新联机中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'ja'), '再接続中')
  assert.equal(translate('RECONNECTING', '重新連線中', 'ko'), '재연결 중')
  assert.equal(translate('RECONNECTING', '重新連線中', 'th'), 'กำลังเชื่อมต่อ')

  // zh-TW removes HK Cantonese slang while keeping Traditional Chinese
  const twSentence = translate('Unlisted key', '呢個內置瀏覽器唔支援，請撳下面分享畀朋友。', 'zh-TW')
  assert.equal(twSentence.includes('呢個'), false)
  assert.equal(twSentence.includes('唔'), false)
  assert.equal(twSentence.includes('撳'), false)
  assert.equal(twSentence.includes('畀'), false)
})

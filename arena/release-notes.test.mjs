import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { SUPPORTED_LOCALES } from './locale.mjs'
import {
  LATEST_RELEASE_ID,
  RELEASE_CATEGORIES,
  RELEASE_NOTES,
  RELEASE_NOTES_PATH,
  RELEASE_UI_COPY,
  formatReleaseShareUrl,
  getLatestReleaseId,
  hasUnreadRelease,
  resolveReleaseNotes
} from './release-notes.mjs'

function collectStrings(obj, out = []) {
  if (typeof obj === 'string') {
    out.push(obj)
  } else if (Array.isArray(obj)) {
    for (const item of obj) collectStrings(item, out)
  } else if (obj && typeof obj === 'object') {
    for (const value of Object.values(obj)) collectStrings(value, out)
  }
  return out
}

test('release notes stay strictly player-facing with zero internal jargon, SHAs, or private paths', () => {
  assert.ok(RELEASE_NOTES.length >= 5)
  assert.equal(getLatestReleaseId(), RELEASE_NOTES[0].id)
  assert.equal(LATEST_RELEASE_ID, RELEASE_NOTES[0].id)

  const forbidden = [
    /\/Users\//i,
    /\.blend\b/i,
    /\.glb\b/i,
    /\.mjs\b/i,
    /\.cjs\b/i,
    /\.jsonc\b/i,
    /\bdurable\s*objects?\b/i,
    /\bsqlite\b/i,
    /\bposthog\b/i,
    /\bcloudflare\b/i,
    /\bwrangler\b/i,
    /\btelemetry\b/i,
    /\bgm_config\b/i,
    /sd-gundam-gm/i,
    /\bpilotaccounts\b/i,
    /\bbattleroom\b/i,
    /\bworkers\.dev\b/i,
    /\bpreview_urls\b/i,
    /\blocalstorage\b/i,
    /\bsessionstorage\b/i,
    /\bhmac\b/i,
    /\bpii\b/i,
    /\b(?:62a9426|f1e0f31|128a087|0dcde5b|a2358a7|42b9c91|6a1b30d|d99488e|ea84917|671dfe7|4cce1ea|e987930|d234631|a1597ad|c1388e9|fe68622|7f26744|9fffe70|4ed5c54|faf74b3|0df192f|c87b574|afed477|349796e|288c481|ea185ab|cc92c48)\b/i
  ]

  const allText = [...collectStrings(RELEASE_NOTES), ...collectStrings(RELEASE_UI_COPY)]
  for (const text of allText) {
    for (const rule of forbidden) {
      assert.equal(rule.test(text), false, `Forbidden internal term (${rule}) leaked in: ${text}`)
    }
  }
})

test('every release and UI copy block supports all 7 locales cleanly with zero HK slang in zh-TW', () => {
  const hkSlang = /[呢唔嘅睇撳畀喺咗啲佢咁]/
  for (const locale of SUPPORTED_LOCALES) {
    const resolved = resolveReleaseNotes(locale)
    assert.equal(resolved.locale, locale)
    assert.ok(resolved.ui.pageTitle.length > 0)
    assert.ok(resolved.ui.playNow.length > 0)
    assert.ok(resolved.ui.fullPage.length > 0)
    assert.ok(resolved.ui.copyLink.length > 0)
    assert.ok(resolved.ui.copied.length > 0)
    for (const cat of RELEASE_CATEGORIES) {
      assert.ok(resolved.ui.filters[cat]?.length > 0, `Missing filter label for ${locale}:${cat}`)
    }
    for (const entry of resolved.releases) {
      assert.match(entry.id, /^[a-z0-9-]+$/)
      assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/)
      assert.ok(RELEASE_CATEGORIES.includes(entry.category) && entry.category !== 'all')
      assert.ok(entry.badge.length > 0)
      assert.ok(entry.title.length > 0)
      assert.ok(entry.summary.length > 0)
      assert.ok(entry.highlights.length >= 3)
      assert.ok(entry.tip.keys.length >= 1)
      assert.ok(entry.tip.text.length > 10)
      if (locale !== 'en') {
        assert.notEqual(entry.title, resolveReleaseNotes('en').releases.find(r => r.id === entry.id).title,
          `Untranslated title for ${locale}:${entry.id}`)
      }
      if (locale === 'zh-TW') {
        const twBlob = [entry.badge, entry.title, entry.summary, ...entry.highlights, entry.tip.text].join(' ')
        assert.equal(hkSlang.test(twBlob), false, `HK slang leaked in zh-TW release ${entry.id}: ${twBlob}`)
      }
    }
  }
  const twUiBlob = collectStrings(RELEASE_UI_COPY['zh-TW']).join(' ')
  assert.equal(hkSlang.test(twUiBlob), false, `HK slang leaked in zh-TW UI copy: ${twUiBlob}`)
})

test('unread indicator, fallback locale, and share URLs behave deterministically', () => {
  assert.equal(hasUnreadRelease(null), true)
  assert.equal(hasUnreadRelease(''), true)
  assert.equal(hasUnreadRelease('2026-12-19-arsenal-hud'), true)
  assert.equal(hasUnreadRelease(LATEST_RELEASE_ID), false)
  assert.equal(resolveReleaseNotes('fr-FR').locale, 'en')
  assert.equal(formatReleaseShareUrl('https://sd-gundam-studio.tomtang3.ai', '', 'en'),
    'https://sd-gundam-studio.tomtang3.ai/updates')
  assert.equal(formatReleaseShareUrl('https://sd-gundam-studio.tomtang3.ai/', '2026-12-20-sniper-i18n', 'zh-HK'),
    'https://sd-gundam-studio.tomtang3.ai/updates?lang=zh-HK#2026-12-20-sniper-i18n')
  assert.equal(RELEASE_NOTES_PATH, '/updates')
})

test('v1.7 is the sole featured LATEST release and covers all 6 tactical, social, and shield upgrades', () => {
  assert.equal(RELEASE_NOTES[0].id, '2026-12-21-tactical-social-shields')
  assert.equal(RELEASE_NOTES[0].version, 'v1.7')
  assert.equal(RELEASE_NOTES[0].featured, true)
  assert.equal(RELEASE_NOTES[0].badge.en, 'LATEST')
  assert.equal(RELEASE_NOTES.filter(r => r.featured).length, 1)
  const v16 = RELEASE_NOTES.find(r => r.id === '2026-12-20-sniper-i18n')
  assert.ok(v16)
  assert.equal(v16.featured, false)
  assert.notEqual(v16.badge.en, 'LATEST')

  const enLatest = collectStrings(resolveReleaseNotes('en').releases[0]).join(' ')
  assert.match(enLatest, /1\.0×.*6\.0×/i)
  assert.match(enLatest, /red enemy blips/i)
  assert.match(enLatest, /flag/i)
  assert.match(enLatest, /ping/i)
  assert.match(enLatest, /Liquid Glass chat|text chat/i)
  assert.match(enLatest, /8-slice/i)
  assert.match(enLatest, /AUTO-HEAL/)
  assert.match(enLatest, /MX2200/i)
})

test('key play tips cover sniper 16x/420 crit, 4-phase collapse, 100-pilot PvP, and 7 locales', () => {
  const enAll = collectStrings(resolveReleaseNotes('en').releases).join(' ')
  assert.match(enAll, /16×/)
  assert.match(enAll, /420/)
  assert.match(enAll, /Weapon 5/)
  assert.match(enAll, /Hold RMB/i)
  assert.match(enAll, /4-phase|Phase 0/i)
  assert.match(enAll, /gravity torque/i)
  assert.match(enAll, /100-pilot/i)
  assert.match(enAll, /7 languages/i)
})

test('public release notes are wired into hangar, Studio shell, and publish build', () => {
  const playHtml = fs.readFileSync('arena/play.html', 'utf8')
  const indexHtml = fs.readFileSync('publish/index.html', 'utf8')
  const buildCjs = fs.readFileSync('publish/build.cjs', 'utf8')
  assert.match(playHtml, /id="whatsNew"/)
  assert.match(indexHtml, /href="\/updates"/)
  assert.match(buildCjs, /updates\.html/)
  assert.match(buildCjs, /publish\/updates\.mjs/)
})

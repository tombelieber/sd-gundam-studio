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
import { RELEASE_MEDIA, allMediaAssetPaths } from './release-notes-media.mjs'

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
    /\b(?:8a42ca3|721319e|62a9426|f1e0f31|128a087|0dcde5b|a2358a7|42b9c91|6a1b30d|d99488e|ea84917|671dfe7|4cce1ea|e987930|d234631|a1597ad|c1388e9|fe68622|7f26744|9fffe70|4ed5c54|faf74b3|0df192f|c87b574|afed477|349796e|288c481|ea185ab|cc92c48|83a3aa6|59bbb1a|bcd08dd|6493a58|f63c605|0425f10|0120592|bb7804c)\b/i
  ]

  const allText = [...collectStrings(RELEASE_NOTES), ...collectStrings(RELEASE_UI_COPY), ...collectStrings(RELEASE_MEDIA)]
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
    assert.ok(resolved.ui.before.length > 0)
    assert.ok(resolved.ui.after.length > 0)
    assert.ok(resolved.ui.sideBySide.length > 0)
    assert.ok(resolved.ui.sliderMode.length > 0)
    assert.ok(resolved.ui.moreVisuals.length > 0)
    assert.ok(resolved.ui.hideVisuals.length > 0)
    assert.ok(resolved.ui.zoomHint.length > 0)
    assert.ok(resolved.ui.closeLightbox.length > 0)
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
      assert.ok(Array.isArray(entry.visuals) && entry.visuals.length >= 1, `Missing visuals for ${entry.id}`)
      if (locale !== 'en') {
        assert.notEqual(entry.title, resolveReleaseNotes('en').releases.find(r => r.id === entry.id).title,
          `Untranslated title for ${locale}:${entry.id}`)
      }
      if (locale === 'zh-TW') {
        const twVisualBlob = entry.visuals.flatMap(v => [v.title, v.caption, v.leftLabel, v.rightLabel, v.tag].filter(Boolean)).join(' ')
        const twBlob = [entry.badge, entry.title, entry.summary, ...entry.highlights, entry.tip.text, twVisualBlob].join(' ')
        assert.equal(hkSlang.test(twBlob), false, `HK slang leaked in zh-TW release ${entry.id}: ${twBlob}`)
      }
    }
  }
  const twUiBlob = collectStrings(RELEASE_UI_COPY['zh-TW']).join(' ')
  assert.equal(hkSlang.test(twUiBlob), false, `HK slang leaked in zh-TW UI copy: ${twUiBlob}`)
})

test('anti-race invariants: monotonic descending versions, sole top featured/LATEST card, and verified media under 250 KB', () => {
  const parseVersion = v => {
    const match = /^v(\d+)\.(\d+)$/.exec(String(v))
    assert.ok(match, `Invalid release version format: ${v}`)
    return [Number(match[1]), Number(match[2])]
  }

  // Strictly monotonic descending version order (no duplicates or out-of-order entries)
  for (let i = 0; i < RELEASE_NOTES.length - 1; i++) {
    const [curMaj, curMin] = parseVersion(RELEASE_NOTES[i].version)
    const [nextMaj, nextMin] = parseVersion(RELEASE_NOTES[i + 1].version)
    const strictlyGreater = curMaj > nextMaj || (curMaj === nextMaj && curMin > nextMin)
    assert.equal(
      strictlyGreater,
      true,
      `Release versions must be strictly descending: index ${i} (${RELEASE_NOTES[i].version}) vs index ${i + 1} (${RELEASE_NOTES[i + 1].version})`
    )
  }

  // Exactly one featured card, and it MUST be index 0
  const featuredEntries = RELEASE_NOTES.filter(r => r.featured === true)
  assert.equal(featuredEntries.length, 1, 'Exactly one release may have featured: true')
  assert.equal(RELEASE_NOTES[0].featured, true, 'RELEASE_NOTES[0] must be featured: true')

  // Exactly one LATEST (en) badge (and localized latest badge), and it MUST be index 0
  const latestBadgeEntries = RELEASE_NOTES.filter(r => r.badge?.en === 'LATEST')
  assert.equal(latestBadgeEntries.length, 1, 'Exactly one release may carry badge.en === "LATEST"')
  assert.equal(RELEASE_NOTES[0].badge.en, 'LATEST', 'RELEASE_NOTES[0] must carry badge.en === "LATEST"')
  for (const locale of SUPPORTED_LOCALES) {
    const topLabel = RELEASE_NOTES[0].badge[locale]
    const dupes = RELEASE_NOTES.slice(1).filter(r => r.badge?.[locale] === topLabel)
    assert.equal(dupes.length, 0, `Only RELEASE_NOTES[0] may carry latest badge (${locale}: ${topLabel})`)
  }

  // Top release MUST have non-empty visual media
  const topMedia = RELEASE_MEDIA[RELEASE_NOTES[0].id]
  assert.ok(
    Array.isArray(topMedia) && topMedia.length >= 1,
    `Top release ${RELEASE_NOTES[0].id} (${RELEASE_NOTES[0].version}) must have non-empty media in RELEASE_MEDIA`
  )

  // Every media file referenced across RELEASE_MEDIA must exist on disk and stay strictly < 250 KB (256000 bytes)
  const paths = allMediaAssetPaths()
  assert.ok(paths.length >= 43, `Expected at least 43 media assets, got ${paths.length}`)
  for (const p of paths) {
    assert.match(p, /^\/updates-media\/[a-z0-9-]+\.webp$/)
    const diskPath = 'publish' + p
    assert.equal(fs.existsSync(diskPath), true, `Missing media file: ${diskPath}`)
    const size = fs.statSync(diskPath).size
    assert.ok(size > 5000 && size < 250 * 1024, `Unexpected asset size for ${diskPath}: ${size} bytes`)
  }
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

test('v1.47 is the sole featured LATEST release and v1.46/v1.45/v1.44/v1.43/v1.42/v1.41/v1.40/v1.39/v1.38/v1.37/v1.36/v1.35/v1.34/v1.33/v1.32/v1.31/v1.30/v1.29/v1.28/v1.27/v1.26/v1.25/v1.24/v1.23/v1.22/v1.21/v1.20/v1.19/v1.18/v1.17/v1.16/v1.15/v1.14/v1.13/v1.12/v1.11/v1.10/v1.9/v1.8/v1.7 preserve all highlights', () => {
  assert.equal(RELEASE_NOTES[0].id, '2026-12-26-spatial-dock-hangar-8modes-v147')
  assert.equal(RELEASE_NOTES[0].version, 'v1.47')
  assert.equal(RELEASE_NOTES[0].category, 'multiplayer')
  assert.equal(RELEASE_NOTES[0].featured, true)
  assert.equal(RELEASE_NOTES[0].badge.en, 'LATEST')
  assert.equal(RELEASE_NOTES.filter(r => r.featured).length, 1)
  const enV147 = collectStrings(resolveReleaseNotes('en').releases[0]).join(' ')
  assert.match(enV147, /8-Mode/i)
  assert.match(enV147, /3D Studio/i)
  assert.match(enV147, /Game Lobby/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-spatial-dock-hangar-8modes-v147'].length, 2)

  const v146 = RELEASE_NOTES.find(r => r.id === '2026-12-26-sniper-optic-cone-safari-netcode-v146')
  assert.ok(v146)
  assert.equal(v146.version, 'v1.46')
  assert.equal(v146.category, 'multiplayer')
  assert.equal(v146.featured, false)
  assert.notEqual(v146.badge.en, 'LATEST')
  const enV146 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-sniper-optic-cone-safari-netcode-v146')).join(' ')
  assert.match(enV146, /16×/)
  assert.match(enV146, /60\s*Hz/i)
  assert.match(enV146, /WebTransport/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-sniper-optic-cone-safari-netcode-v146'].length, 2)

  const v145 = RELEASE_NOTES.find(r => r.id === '2026-12-26-classic-hk-skyline-restored-v145')
  assert.ok(v145)
  assert.equal(v145.version, 'v1.45')
  assert.equal(v145.category, 'performance')
  assert.equal(v145.featured, false)
  assert.notEqual(v145.badge.en, 'LATEST')
  const enV145 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-classic-hk-skyline-restored-v145')).join(' ')
  assert.match(enV145, /Hong Kong/i)
  assert.match(enV145, /120 FPS/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-classic-hk-skyline-restored-v145'].length, 1)

  const v144 = RELEASE_NOTES.find(r => r.id === '2026-12-26-pwa-webgpu-120hz-guide-v144')
  assert.ok(v144)
  assert.equal(v144.version, 'v1.44')
  assert.equal(v144.category, 'performance')
  assert.equal(v144.featured, false)
  assert.notEqual(v144.badge.en, 'LATEST')
  const enV144 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-pwa-webgpu-120hz-guide-v144')).join(' ')
  assert.match(enV144, /WebGPU/i)
  assert.match(enV144, /120Hz/i)
  assert.match(enV144, /Home Screen/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-pwa-webgpu-120hz-guide-v144'].length, 1)

  const v143 = RELEASE_NOTES.find(r => r.id === '2026-12-26-instant-hk-3dphoto-streaming-v143')
  assert.ok(v143)
  assert.equal(v143.version, 'v1.43')
  assert.equal(v143.category, 'performance')
  assert.equal(v143.featured, false)
  assert.notEqual(v143.badge.en, 'LATEST')
  const enV143 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-instant-hk-3dphoto-streaming-v143')).join(' ')
  assert.match(enV143, /3D-PHOTO/i)
  assert.match(enV143, /Kai Tak/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-instant-hk-3dphoto-streaming-v143'].length, 2)

  const v142 = RELEASE_NOTES.find(r => r.id === '2026-12-26-real-hk-3dphoto-2026-v142')
  assert.ok(v142)
  assert.equal(v142.version, 'v1.42')
  assert.equal(v142.category, 'combat')
  assert.equal(v142.featured, false)
  assert.notEqual(v142.badge.en, 'LATEST')
  const enV142 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-real-hk-3dphoto-2026-v142')).join(' ')
  assert.match(enV142, /3D-PHOTO/i)
  assert.match(enV142, /Kai Tak/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-real-hk-3dphoto-2026-v142'].length, 2)

  const v141 = RELEASE_NOTES.find(r => r.id === '2026-12-26-mobile-webgl2-stability-v141')
  assert.ok(v141)
  assert.equal(v141.version, 'v1.41')
  assert.equal(v141.category, 'performance')
  assert.equal(v141.featured, false)
  assert.notEqual(v141.badge.en, 'LATEST')
  const enV141 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-mobile-webgl2-stability-v141')).join(' ')
  assert.match(enV141, /WebGL2/i)
  assert.match(enV141, /iOS 18/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-mobile-webgl2-stability-v141'].length, 1)

  const v140 = RELEASE_NOTES.find(r => r.id === '2026-12-26-hong-kong-kaitak-15x12km-v140')
  assert.ok(v140)
  assert.equal(v140.version, 'v1.40')
  assert.equal(v140.category, 'combat')
  assert.equal(v140.featured, false)
  assert.notEqual(v140.badge.en, 'LATEST')
  const enV140 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-hong-kong-kaitak-15x12km-v140')).join(' ')
  assert.match(enV140, /Kai Tak/i)
  assert.match(enV140, /15×12/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-hong-kong-kaitak-15x12km-v140'].length, 1)

  const v139 = RELEASE_NOTES.find(r => r.id === '2026-12-26-real-collapse-zero-rubberband-v139')
  assert.ok(v139)
  assert.equal(v139.version, 'v1.39')
  assert.equal(v139.category, 'physics')
  assert.equal(v139.featured, false)
  assert.notEqual(v139.badge.en, 'LATEST')
  const enV139 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-real-collapse-zero-rubberband-v139')).join(' ')
  assert.match(enV139, /multi-bay/i)
  assert.match(enV139, /12/)
  assert.equal(RELEASE_MEDIA['2026-12-26-real-collapse-zero-rubberband-v139'].length, 1)

  const v138 = RELEASE_NOTES.find(r => r.id === '2026-12-26-extreme-engine-killcam-pro-ai-v138')
  assert.ok(v138)
  assert.equal(v138.version, 'v1.38')
  assert.equal(v138.category, 'combat')
  assert.equal(v138.featured, false)
  assert.notEqual(v138.badge.en, 'LATEST')
  const enV138 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-extreme-engine-killcam-pro-ai-v138')).join(' ')
  assert.match(enV138, /Kill-Cam/i)
  assert.match(enV138, /MP4/i)
  assert.match(enV138, /AI Pilots/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-extreme-engine-killcam-pro-ai-v138'].length, 1)

  const v137 = RELEASE_NOTES.find(r => r.id === '2026-12-26-four-suits-combat-motion-v137')
  assert.ok(v137)
  assert.equal(v137.version, 'v1.37')
  assert.equal(v137.category, 'combat')
  assert.equal(v137.featured, false)
  assert.notEqual(v137.badge.en, 'LATEST')
  const enV137 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-26-four-suits-combat-motion-v137')).join(' ')
  assert.match(enV137, /Four-Suit Combat/i)
  assert.match(enV137, /Proportions/i)
  assert.match(enV137, /melee/i)
  assert.equal(RELEASE_MEDIA['2026-12-26-four-suits-combat-motion-v137'].length, 1)

  const v136 = RELEASE_NOTES.find(r => r.id === '2026-12-25-multi-suit-crowd-webgpu-v136')
  assert.ok(v136)
  assert.equal(v136.version, 'v1.36')
  assert.equal(v136.category, 'performance')
  assert.equal(v136.featured, false)
  assert.notEqual(v136.badge.en, 'LATEST')
  const enV136 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-25-multi-suit-crowd-webgpu-v136')).join(' ')
  assert.match(enV136, /Multi-Suit Crowd/i)
  assert.match(enV136, /Battle Wear|scorch marks/i)
  assert.match(enV136, /iPhone/i)
  assert.equal(RELEASE_MEDIA['2026-12-25-multi-suit-crowd-webgpu-v136'].length, 1)

  const v135 = RELEASE_NOTES.find(r => r.id === '2026-12-25-webgpu-self-healing-smooth-peak')
  assert.ok(v135)
  assert.equal(v135.version, 'v1.35')
  assert.equal(v135.featured, false)
  assert.notEqual(v135.badge.en, 'LATEST')
  const enV135 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-25-webgpu-self-healing-smooth-peak')).join(' ')
  assert.match(enV135, /Self-Healing/i)
  assert.match(enV135, /Victoria Peak/i)
  assert.equal(RELEASE_MEDIA['2026-12-25-webgpu-self-healing-smooth-peak'].length, 1)

  const v134 = RELEASE_NOTES.find(r => r.id === '2026-12-25-room-stability-reconnect')
  assert.ok(v134)
  assert.equal(v134.version, 'v1.34')
  assert.equal(v134.featured, false)
  assert.notEqual(v134.badge.en, 'LATEST')
  const enV134 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-25-room-stability-reconnect')).join(' ')
  assert.match(enV134, /25 seconds/i)
  assert.match(enV134, /reconnect/i)
  assert.equal(RELEASE_MEDIA['2026-12-25-room-stability-reconnect'].length, 1)

  const v133 = RELEASE_NOTES.find(r => r.id === '2026-12-25-peak-freeze-landmarks')
  assert.ok(v133)
  assert.equal(v133.version, 'v1.33')
  assert.equal(v133.featured, false)
  assert.notEqual(v133.badge.en, 'LATEST')
  const enV133 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-25-peak-freeze-landmarks')).join(' ')
  assert.match(enV133, /Victoria Peak/i)
  assert.match(enV133, /landmark/i)
  assert.equal(RELEASE_MEDIA['2026-12-25-peak-freeze-landmarks'].length, 1)

  const v132 = RELEASE_NOTES.find(r => r.id === '2026-12-24-webgpu-120hz-50p-hk-pvp')
  assert.equal(v132.version, 'v1.32')
  assert.equal(v132.featured, false)
  assert.notEqual(v132.badge.en, 'LATEST')
  const enV132 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-24-webgpu-120hz-50p-hk-pvp')).join(' ')
  assert.match(enV132, /WebGPU/i)
  assert.match(enV132, /120Hz/i)
  assert.match(enV132, /50\+/)
  assert.match(enV132, /bicubic/i)
  assert.equal(RELEASE_MEDIA['2026-12-24-webgpu-120hz-50p-hk-pvp'].length, 2)

  const v131 = RELEASE_NOTES.find(r => r.id === '2026-12-22-four-gundams-studio-4k-reels')
  assert.ok(v131)
  assert.equal(v131.version, 'v1.31')
  assert.equal(v131.featured, false)
  assert.notEqual(v131.badge.en, 'LATEST')

  const enV131 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-four-gundams-studio-4k-reels')).join(' ')
  assert.match(enV131, /Destiny/i)
  assert.match(enV131, /Infinite Justice/i)
  assert.match(enV131, /Legend/i)
  assert.match(enV131, /4K/i)
  assert.match(enV131, /Cmd\+K|Quick Jump/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-four-gundams-studio-4k-reels'].length, 2)

  const v130 = RELEASE_NOTES.find(r => r.id === '2026-12-22-rmb-soft-auto-aim-controls')
  assert.ok(v130)
  assert.equal(v130.version, 'v1.30')
  assert.equal(v130.featured, false)
  assert.notEqual(v130.badge.en, 'LATEST')

  const enV130 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-rmb-soft-auto-aim-controls')).join(' ')
  assert.match(enV130, /Hold[- ]RMB|Right Click/i)
  assert.match(enV130, /Soft Auto-Aim|soft tracking/i)
  assert.match(enV130, /Tap E|toggle.*guard/i)
  assert.match(enV130, /Role Skill.*F|on F/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-rmb-soft-auto-aim-controls'].length, 2)

  const v129 = RELEASE_NOTES.find(r => r.id === '2026-12-22-mobile-retina-sharpness-grounded-skyline')
  assert.ok(v129)
  assert.equal(v129.version, 'v1.29')
  assert.equal(v129.featured, false)
  assert.notEqual(v129.badge.en, 'LATEST')

  const enV129 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-mobile-retina-sharpness-grounded-skyline')).join(' ')
  assert.match(enV129, /1\.65×/i)
  assert.match(enV129, /30 FPS|Low Power Mode/i)
  assert.match(enV129, /Kowloon/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-mobile-retina-sharpness-grounded-skyline'].length, 1)

  const v128 = RELEASE_NOTES.find(r => r.id === '2026-12-22-destruction-fix-autolock-shield')
  assert.ok(v128)
  assert.equal(v128.version, 'v1.28')
  assert.equal(v128.featured, false)
  assert.notEqual(v128.badge.en, 'LATEST')

  const enV128 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-destruction-fix-autolock-shield')).join(' ')
  assert.match(enV128, /concrete|destruction/i)
  assert.match(enV128, /auto-lock/i)
  assert.match(enV128, /20[- ]?second|20s/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-destruction-fix-autolock-shield'].length, 2)

  const v127 = RELEASE_NOTES.find(r => r.id === '2026-12-22-zero-diamond-aaa-gundam-silhouettes')
  assert.ok(v127)
  assert.equal(v127.version, 'v1.27')
  assert.equal(v127.featured, false)
  assert.notEqual(v127.badge.en, 'LATEST')

  const enV127 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-zero-diamond-aaa-gundam-silhouettes')).join(' ')
  assert.match(enV127, /3D/i)
  assert.match(enV127, /diamond/i)
  assert.match(enV127, /100-pilot|silhouette/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-zero-diamond-aaa-gundam-silhouettes'].length, 1)

  const v126 = RELEASE_NOTES.find(r => r.id === '2026-12-22-mobile-sniper-3d-scope-hud')
  assert.ok(v126)
  assert.equal(v126.version, 'v1.26')
  assert.equal(v126.featured, false)
  assert.notEqual(v126.badge.en, 'LATEST')

  const enV126 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-mobile-sniper-3d-scope-hud')).join(' ')
  assert.match(enV126, /3D/i)
  assert.match(enV126, /16×/)
  assert.match(enV126, /mobile/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-mobile-sniper-3d-scope-hud'].length, 1)

  const v125 = RELEASE_NOTES.find(r => r.id === '2026-12-22-dragoon-beams-mobile-ergonomics')
  assert.ok(v125)
  assert.equal(v125.version, 'v1.25')
  assert.equal(v125.featured, false)
  assert.notEqual(v125.badge.en, 'LATEST')

  const enV125 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-dragoon-beams-mobile-ergonomics')).join(' ')
  assert.match(enV125, /remote pod|beam/i)
  assert.match(enV125, /free-aim/i)
  assert.match(enV125, /mobile|thumb/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-dragoon-beams-mobile-ergonomics'].length, 2)

  const v124 = RELEASE_NOTES.find(r => r.id === '2026-12-22-instant-boot-mobile-high-refresh')
  assert.ok(v124)
  assert.equal(v124.version, 'v1.24')
  assert.equal(v124.featured, false)
  assert.notEqual(v124.badge.en, 'LATEST')

  const enV124 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-22-instant-boot-mobile-high-refresh')).join(' ')
  assert.match(enV124, /240 Hz/i)
  assert.match(enV124, /60 Hz/i)
  assert.match(enV124, /mobile/i)
  assert.equal(RELEASE_MEDIA['2026-12-22-instant-boot-mobile-high-refresh'].length, 2)

  const v123 = RELEASE_NOTES.find(r => r.id === '2026-12-21-instant-first-shot-combat-smoothness')
  assert.ok(v123)
  assert.equal(v123.version, 'v1.23')
  assert.equal(v123.featured, false)
  assert.notEqual(v123.badge.en, 'LATEST')

  const enV123 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-instant-first-shot-combat-smoothness')).join(' ')
  assert.match(enV123, /first-shot|first shot/i)
  assert.match(enV123, /60 FPS/i)
  assert.match(enV123, /mobile/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-instant-first-shot-combat-smoothness'].length, 1)

  const v122 = RELEASE_NOTES.find(r => r.id === '2026-12-21-perf-overhaul-zero-freeze-batching')
  assert.ok(v122)
  assert.equal(v122.version, 'v1.22')
  assert.equal(v122.featured, false)
  assert.notEqual(v122.badge.en, 'LATEST')

  const enV122 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-perf-overhaul-zero-freeze-batching')).join(' ')
  assert.match(enV122, /zero-freeze|60–120 FPS/i)
  assert.match(enV122, /Wings of Light/i)
  assert.match(enV122, /mobile/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-perf-overhaul-zero-freeze-batching'].length, 2)

  const v121 = RELEASE_NOTES.find(r => r.id === '2026-12-21-staged-mode-shift-thrusters-wol')
  assert.ok(v121)
  assert.equal(v121.version, 'v1.21')
  assert.equal(v121.featured, false)
  assert.notEqual(v121.badge.en, 'LATEST')

  const enV121 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-staged-mode-shift-thrusters-wol')).join(' ')
  assert.match(enV121, /rail/i)
  assert.match(enV121, /thruster/i)
  assert.match(enV121, /Wings of Light/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-staged-mode-shift-thrusters-wol'].length, 2)

  const v120 = RELEASE_NOTES.find(r => r.id === '2026-12-21-dual-mode-wings-of-light-ult')
  assert.ok(v120)
  assert.equal(v120.version, 'v1.20')
  assert.equal(v120.featured, false)
  assert.notEqual(v120.badge.en, 'LATEST')

  const enV120 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-dual-mode-wings-of-light-ult')).join(' ')
  assert.match(enV120, /Wings of Light/i)
  assert.match(enV120, /360/i)
  assert.match(enV120, /SEED Overdrive/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-dual-mode-wings-of-light-ult'].length, 2)

  const v119 = RELEASE_NOTES.find(r => r.id === '2026-12-21-combat-2-dragoon-swarm-shields-smooth')
  assert.ok(v119)
  assert.equal(v119.version, 'v1.19')
  assert.equal(v119.featured, false)
  assert.notEqual(v119.badge.en, 'LATEST')

  const enV119 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-combat-2-dragoon-swarm-shields-smooth')).join(' ')
  assert.match(enV119, /8-pod|remote pods/i)
  assert.match(enV119, /Just Guard/i)
  assert.match(enV119, /clip a building|exploding on buildings/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-combat-2-dragoon-swarm-shields-smooth'].length, 2)

  const v118 = RELEASE_NOTES.find(r => r.id === '2026-12-21-canon-shield-mobile-zoom-cockpit')
  assert.ok(v118)
  assert.equal(v118.version, 'v1.18')
  assert.equal(v118.featured, false)
  assert.notEqual(v118.badge.en, 'LATEST')

  const enV118 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-canon-shield-mobile-zoom-cockpit')).join(' ')
  assert.match(enV118, /beam shield/i)
  assert.match(enV118, /zoom bar/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-canon-shield-mobile-zoom-cockpit'].length, 3)

  const v117 = RELEASE_NOTES.find(r => r.id === '2026-12-21-post-match-invite-stability')
  assert.ok(v117)
  assert.equal(v117.version, 'v1.17')
  assert.equal(v117.featured, false)
  assert.notEqual(v117.badge.en, 'LATEST')

  const enV117 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-post-match-invite-stability')).join(' ')
  assert.match(enV117, /Challenge Friend/i)
  assert.match(enV117, /home-screen icon/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-post-match-invite-stability'].length, 1)

  const v116 = RELEASE_NOTES.find(r => r.id === '2026-12-21-collapse-complete-topple')
  assert.ok(v116)
  assert.equal(v116.version, 'v1.16')
  assert.equal(v116.featured, false)
  assert.notEqual(v116.badge.en, 'LATEST')

  const enV116 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-collapse-complete-topple')).join(' ')
  assert.match(enV116, /2–5 storey/i)
  assert.match(enV116, /waterfront/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-collapse-complete-topple'].length, 2)

  const v115 = RELEASE_NOTES.find(r => r.id === '2026-12-21-sniper-single-beam-audio')
  assert.ok(v115)
  assert.equal(v115.version, 'v1.15')
  assert.equal(v115.featured, false)
  assert.notEqual(v115.badge.en, 'LATEST')

  const enV115 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-sniper-single-beam-audio')).join(' ')
  assert.match(enV115, /Single Clean Sniper Beam/i)
  assert.match(enV115, /Overcharged Linked Rifle/i)
  assert.match(enV115, /0ms/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-sniper-single-beam-audio'].length, 1)

  const v114 = RELEASE_NOTES.find(r => r.id === '2026-12-21-sota-building-collapse-physics')
  assert.ok(v114)
  assert.equal(v114.version, 'v1.14')
  assert.equal(v114.featured, false)
  assert.notEqual(v114.badge.en, 'LATEST')

  const enV114 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-sota-building-collapse-physics')).join(' ')
  assert.match(enV114, /4-phase/i)
  assert.match(enV114, /gravity-torque/i)
  assert.match(enV114, /Real Hong Kong.*Facade/i)
  assert.match(enV114, /rubble/i)
  assert.match(enV114, /domino/i)
  assert.match(enV114, /Reduce Motion/i)
  assert.match(enV114, /seismic camera shake/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-sota-building-collapse-physics'].length, 4)

  const v113 = RELEASE_NOTES.find(r => r.id === '2026-12-21-aaa-polish-overhaul')
  assert.ok(v113)
  assert.equal(v113.version, 'v1.13')
  assert.equal(v113.featured, false)
  assert.notEqual(v113.badge.en, 'LATEST')

  const v112 = RELEASE_NOTES.find(r => r.id === '2026-12-21-collapse-rubble-feedback')
  assert.ok(v112)
  assert.equal(v112.version, 'v1.12')
  assert.equal(v112.featured, false)

  const enV112 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.version === 'v1.12')).join(' ')
  assert.match(enV112, /Zero-vanishing/i)
  assert.match(enV112, /rubble mounds/i)
  assert.match(enV112, /Feedback Box/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-collapse-rubble-feedback'].length, 2)

  const v111 = RELEASE_NOTES.find(r => r.id === '2026-12-21-emotes-studio-tab-interact')
  assert.ok(v111)
  assert.equal(v111.version, 'v1.11')
  assert.equal(v111.featured, false)
  assert.notEqual(v111.badge.en, 'LATEST')

  const enLatest = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-emotes-studio-tab-interact')).join(' ')
  assert.match(enLatest, /Full-Body 8-Emote/i)
  assert.match(enLatest, /Showcase Orbit Camera/i)
  assert.match(enLatest, /3D Studio Action Deck/i)
  assert.match(enLatest, /Hold Tab \+ Right-Click/i)
  assert.match(enLatest, /@Mention/i)
  assert.match(enLatest, /Locate on Map/i)
  assert.match(enLatest, /Say Hi/i)
  assert.equal(RELEASE_MEDIA['2026-12-21-emotes-studio-tab-interact'].length, 3)

  const v110 = RELEASE_NOTES.find(r => r.id === '2026-12-21-replay-studio')
  assert.ok(v110)
  assert.equal(v110.version, 'v1.10')
  assert.equal(v110.featured, false)
  assert.notEqual(v110.badge.en, 'LATEST')

  const enV110 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-replay-studio')).join(' ')
  assert.match(enV110, /6-character share codes/i)
  assert.match(enV110, /Free-Cam/i)
  assert.match(enV110, /Clean Feed/i)

  const v19 = RELEASE_NOTES.find(r => r.id === '2026-12-21-low-latency-reconnect')
  assert.ok(v19)
  assert.equal(v19.version, 'v1.9')
  assert.equal(v19.featured, false)
  assert.notEqual(v19.badge.en, 'LATEST')

  const enV19 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-low-latency-reconnect')).join(' ')
  assert.match(enV19, /2× faster/i)
  assert.match(enV19, /60%/i)
  assert.match(enV19, /lag-compensated/i)
  assert.match(enV19, /auto-reconnect/i)
  assert.match(enV19, /RECONNECTING/i)
  assert.match(enV19, /14px/i)

  const v18 = RELEASE_NOTES.find(r => r.id === '2026-12-21-sniper-3d-instant-hit')
  assert.ok(v18)
  assert.equal(v18.version, 'v1.8')
  assert.equal(v18.featured, false)
  assert.notEqual(v18.badge.en, 'LATEST')

  const enV18 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-sniper-3d-instant-hit')).join(' ')
  assert.match(enV18, /0ms/i)
  assert.match(enV18, /3D volumetric plasma beam/i)
  assert.match(enV18, /quick-scope/i)
  assert.match(enV18, /world-locked/i)

  const v17 = RELEASE_NOTES.find(r => r.id === '2026-12-21-tactical-social-shields')
  assert.ok(v17)
  assert.equal(v17.version, 'v1.7')
  assert.equal(v17.featured, false)
  assert.notEqual(v17.badge.en, 'LATEST')

  const v16 = RELEASE_NOTES.find(r => r.id === '2026-12-20-sniper-i18n')
  assert.ok(v16)
  assert.equal(v16.featured, false)
  assert.notEqual(v16.badge.en, 'LATEST')

  const enV17 = collectStrings(resolveReleaseNotes('en').releases.find(r => r.id === '2026-12-21-tactical-social-shields')).join(' ')
  assert.match(enV17, /1\.0×.*6\.0×/i)
  assert.match(enV17, /red enemy blips/i)
  assert.match(enV17, /flag/i)
  assert.match(enV17, /ping/i)
  assert.match(enV17, /text chat/i)
  assert.match(enV17, /8-slice/i)
  assert.match(enV17, /AUTO-HEAL/)
  assert.match(enV17, /MX2200/i)
})

test('key play tips cover sniper 16x/340 crit, 4-phase collapse, 100-pilot PvP, and 7 locales', () => {
  const enAll = collectStrings(resolveReleaseNotes('en').releases).join(' ')
  assert.match(enAll, /16×/)
  assert.match(enAll, /340/)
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
  assert.match(buildCjs, /updates-media/)
  assert.match(buildCjs, /file==='updates-media'/)
})

test('public release notes and /updates page avoid third-party game or brand IP wording', () => {
  const forbiddenIp = [
    /\bGTA\b/i,
    /Grand\s+Theft/i,
    /\bOverwatch\b/i,
    /オーバーウォッチ/,
    /오버워치/,
    /โอเวอร์วอตช์/,
    /\bOW2?\b/,
    /\bWidowmaker\b/i,
    /ウィドウメーカー/,
    /위도우메이커/,
    /奪命女/,
    /夺命女/,
    /黑百合/,
    /\bMarvel\s+Rivals\b/i,
    /\bPUBG\b/i,
    /\bFortnite\b/i,
    /\bValorant\b/i,
    /\bApex\s+Legends\b/i,
    /\bCall\s+of\s+Duty\b/i,
    /\bWarzone\b/i,
    /\bCS2\b/i,
    /Liquid\s+Glass/i,
    /液態玻璃/,
    /液态玻璃/,
    /リキッドグラス/,
    /리퀴드\s*글라스/
  ]
  const rawUpdatesHtml = fs.readFileSync('publish/updates.html', 'utf8')
    .replaceAll('-apple-system', '')
    .replaceAll('Apple SD Gothic Neo', '')
    .replace(/apple-mobile-web-app-[a-z-]+/g, '')
    .replaceAll('apple-touch-icon', '')
    .replace(/twitter:[a-z:]+/g, '')
  const allPublicText = [
    ...collectStrings(RELEASE_NOTES),
    ...collectStrings(RELEASE_UI_COPY),
    ...collectStrings(RELEASE_MEDIA),
    rawUpdatesHtml
  ]
  for (const text of allPublicText) {
    for (const rule of forbiddenIp) {
      assert.equal(rule.test(text), false, `Third-party IP/brand term (${rule}) leaked in: ${text}`)
    }
  }
})

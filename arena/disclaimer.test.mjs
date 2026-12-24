import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { credits } from './credits.mjs'
import { SUPPORTED_LOCALES } from './locale.mjs'
import { resolveReleaseNotes } from './release-notes.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

test('public HTML pages carry explicit non-commercial & non-profit technical/AI demo disclaimer', () => {
  const indexHtml = fs.readFileSync(path.join(root, 'publish/index.html'), 'utf8')
  assert.match(indexHtml, /id="demo-disclaimer"/)
  assert.match(indexHtml, /Non-Commercial/i)
  assert.match(indexHtml, /Non-Profit/i)
  assert.match(indexHtml, /AI Model Capability Demo/i)

  const playHtml = fs.readFileSync(path.join(root, 'arena/play.html'), 'utf8')
  assert.match(playHtml, /id="demoDisclaimer"/)
  assert.match(playHtml, /\/privacy#disclaimer/)
  assert.match(playHtml, /Non-Commercial/i)
  assert.match(playHtml, /Non-Profit/i)

  const privacyHtml = fs.readFileSync(path.join(root, 'publish/privacy.html'), 'utf8')
  assert.match(privacyHtml, /id="disclaimer"/)
  assert.match(privacyHtml, /non-commercial and non-profit/i)
  assert.match(privacyHtml, /AI model capability demonstration/i)
  assert.match(privacyHtml, /非商業及非牟利/)
  assert.match(privacyHtml, /非商用・非営利/)
})

test('credits modal and release-notes footer include non-commercial technical demo disclaimer across all 7 locales', () => {
  for (const locale of SUPPORTED_LOCALES) {
    const html = credits(locale)
    assert.match(html, /\/privacy#disclaimer/, `credits(${locale}) should link to /privacy#disclaimer`)
    const { ui } = resolveReleaseNotes(locale)
    assert.ok(ui.footerNote && ui.footerNote.length > 20, `footerNote(${locale}) should be populated`)
    assert.ok(ui.disclaimer, `disclaimer label(${locale}) should be populated`)
    assert.doesNotMatch(ui.footerNote, /donate|donation|patreon|stripe|buy me a coffee/i)
  }
})

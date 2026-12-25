import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  extractReleaseHeaders,
  isPlayerFacingPath,
  isReleaseBranch,
  runCli,
  validateAgainstBase,
  validateMonotonicReleases,
  validatePlayerChangeBump
} from './check-release-notes-sync.mjs'

const sampleSource = (items) => `
export const RELEASE_NOTES = Object.freeze([
${items.map(i => `  {
    id: '${i.id}',
    version: '${i.version}',
    date: '2026-12-21',
    category: 'multiplayer',
    featured: ${i.featured},
    badge: { en: 'TEST' }
  }`).join(',\n')}
])
export const RELEASE_UI_COPY = Object.freeze({})
`

const base = [
  { id: '2026-12-21-replay-studio', version: 'v1.10', major: 1, minor: 10, featured: true },
  { id: '2026-12-21-low-latency-reconnect', version: 'v1.9', major: 1, minor: 9, featured: false },
  { id: '2026-12-19-arsenal-hud', version: 'v1.2', major: 1, minor: 2, featured: false }
]

test('extractReleaseHeaders parses ordered release entries without executing module', () => {
  const parsed = extractReleaseHeaders(sampleSource(base))
  assert.deepEqual(parsed, base)
})

test('validateMonotonicReleases accepts consecutive v1.N down to v1.2 with sole featured top card', () => {
  const valid = [
    { id: 'a', version: 'v1.4', major: 1, minor: 4, featured: true },
    { id: 'b', version: 'v1.3', major: 1, minor: 3, featured: false },
    { id: 'c', version: 'v1.2', major: 1, minor: 2, featured: false }
  ]
  assert.deepEqual(validateMonotonicReleases(valid), [])
})

test('validateMonotonicReleases rejects duplicate, skipped, unfeatured top, or multiple featured entries', () => {
  const dup = [
    { id: 'a', version: 'v1.3', major: 1, minor: 3, featured: true },
    { id: 'b', version: 'v1.3', major: 1, minor: 3, featured: false },
    { id: 'c', version: 'v1.2', major: 1, minor: 2, featured: false }
  ]
  assert.match(validateMonotonicReleases(dup).join(' '), /Duplicate release version/)

  const skipped = [
    { id: 'a', version: 'v1.5', major: 1, minor: 5, featured: true },
    { id: 'b', version: 'v1.3', major: 1, minor: 3, featured: false },
    { id: 'c', version: 'v1.2', major: 1, minor: 2, featured: false }
  ]
  assert.match(validateMonotonicReleases(skipped).join(' '), /Non-consecutive versions/)

  const unfeaturedTop = [
    { id: 'a', version: 'v1.3', major: 1, minor: 3, featured: false },
    { id: 'b', version: 'v1.2', major: 1, minor: 2, featured: true }
  ]
  const ufErr = validateMonotonicReleases(unfeaturedTop).join(' ')
  assert.match(ufErr, /must have featured: true/)

  const multiFeatured = [
    { id: 'a', version: 'v1.3', major: 1, minor: 3, featured: true },
    { id: 'b', version: 'v1.2', major: 1, minor: 2, featured: true }
  ]
  assert.match(validateMonotonicReleases(multiFeatured).join(' '), /Expected exactly 1 featured/)
})

test('validateAgainstBase blocks lost or renumbered shipped announcements and allows prepending v1.<max+1>', () => {
  const missing = base.slice(1)
  assert.match(validateAgainstBase(missing, base).join(' '), /Lost announcement: v1\.10/)

  const renumbered = [
    { ...base[0], version: 'v1.11', minor: 11 },
    ...base.slice(1)
  ]
  assert.match(validateAgainstBase(renumbered, base).join(' '), /Renumbered announcement/)

  const prepended = [
    { id: '2026-12-21-new', version: 'v1.11', major: 1, minor: 11, featured: true },
    { ...base[0], featured: false },
    ...base.slice(1)
  ]
  assert.deepEqual(validateAgainstBase(prepended, base), [])
})

test('isPlayerFacingPath classifies game/UI files accurately and ignores tests, notes, and scripts', () => {
  assert.equal(isPlayerFacingPath('arena/hud.mjs'), true)
  assert.equal(isPlayerFacingPath('arena/play.html'), true)
  assert.equal(isPlayerFacingPath('pilot/deck.js'), true)
  assert.equal(isPlayerFacingPath('publish/updates.html'), true)
  assert.equal(isPlayerFacingPath('render.js'), true)

  assert.equal(isPlayerFacingPath('arena/hud.test.mjs'), false)
  assert.equal(isPlayerFacingPath('arena/release-notes.mjs'), false)
  assert.equal(isPlayerFacingPath('arena/release-notes-media.mjs'), false)
  assert.equal(isPlayerFacingPath('publish/updates-media/v111.webp'), false)
  assert.equal(isPlayerFacingPath('publish/build.cjs'), false)
  assert.equal(isPlayerFacingPath('arena/pack.mjs'), false)
  assert.equal(isPlayerFacingPath('scripts/check-release-notes-sync.mjs'), false)
})

test('validatePlayerChangeBump enforces top-card bump on player changes unless skipped', () => {
  const bumped = [
    { id: '2026-12-21-next', version: 'v1.11', major: 1, minor: 11, featured: true },
    { ...base[0], featured: false },
    ...base.slice(1)
  ]

  assert.match(
    validatePlayerChangeBump({ localEntries: base, baseEntries: base, changedFiles: ['arena/hud.mjs'] }).join(' '),
    /without adding a new top-level announcement card/
  )
  assert.deepEqual(
    validatePlayerChangeBump({ localEntries: bumped, baseEntries: base, changedFiles: ['arena/hud.mjs'] }),
    []
  )
  assert.deepEqual(
    validatePlayerChangeBump({ localEntries: base, baseEntries: base, changedFiles: ['scripts/foo.mjs', 'arena/hud.test.mjs'] }),
    []
  )
  assert.deepEqual(
    validatePlayerChangeBump({ localEntries: base, baseEntries: base, changedFiles: ['arena/hud.mjs'], skipBump: true }),
    []
  )
})

test('isReleaseBranch matches only main and master', () => {
  assert.equal(isReleaseBranch('main'), true)
  assert.equal(isReleaseBranch('master'), true)
  assert.equal(isReleaseBranch('feat/zero-code-unit-cartridge'), false)
  assert.equal(isReleaseBranch('HEAD'), false)
  assert.equal(isReleaseBranch(''), false)
})

test('runCli auto-defers player-change bump on non-main branches while enforcing structure and strict mode', () => {
  const cliBase = [
    { id: '2026-12-21-replay-studio', version: 'v1.4', major: 1, minor: 4, featured: true },
    { id: '2026-12-21-low-latency-reconnect', version: 'v1.3', major: 1, minor: 3, featured: false },
    { id: '2026-12-19-arsenal-hud', version: 'v1.2', major: 1, minor: 2, featured: false }
  ]
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rn-sync-test-'))
  try {
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
    const git = (...args) => execFileSync('git', args, { cwd: dir, env: cleanEnv, stdio: ['ignore', 'pipe', 'pipe'] })
    git('init', '-b', 'main')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'Test')
    fs.mkdirSync(path.join(dir, 'arena'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'arena/release-notes.mjs'), sampleSource(cliBase))
    fs.writeFileSync(path.join(dir, 'arena/hud.mjs'), 'export const v = 1\n')
    git('add', '.')
    git('commit', '-m', 'base release')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')

    // Feature branch modifies player-facing file without bumping release notes
    git('checkout', '-b', 'feat/zero-code-unit-cartridge')
    fs.writeFileSync(path.join(dir, 'arena/hud.mjs'), 'export const v = 2\n')
    git('add', 'arena/hud.mjs')
    git('commit', '-m', 'wip hud change')

    const flags = ['--require-synced', '--require-bump-on-player-change']
    // Auto-deferred on non-main worktree branch
    assert.equal(runCli(flags, dir), 0)
    // Enforced with --strict-branch
    assert.equal(runCli([...flags, '--strict-branch'], dir), 1)
    // Enforced when targeting main
    assert.equal(runCli(flags, dir, { branch: 'main' }), 1)

    // Structural corruption still fails closed on non-main branches
    const dup = [
      { id: 'dup', version: 'v1.4', major: 1, minor: 4, featured: true },
      ...cliBase.map(item => ({ ...item, featured: false }))
    ]
    fs.writeFileSync(path.join(dir, 'arena/release-notes.mjs'), sampleSource(dup))
    assert.equal(runCli(flags, dir), 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

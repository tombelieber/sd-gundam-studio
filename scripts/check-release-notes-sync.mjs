import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ENTRY_BLOCK_RE = /\{\s*id:\s*['"]([^'"]+)['"]\s*,\s*version:\s*['"](v(\d+)\.(\d+))['"][\s\S]*?featured:\s*(true|false)/g

/**
 * Parse `{ id, version, major, minor, featured }` headers in declaration order
 * from `arena/release-notes.mjs` source text without executing the module.
 */
export function extractReleaseHeaders(sourceText) {
  const start = sourceText.indexOf('export const RELEASE_NOTES')
  if (start < 0) return []
  const tail = sourceText.slice(start)
  const end = tail.indexOf('export const RELEASE_UI_COPY')
  const section = end > 0 ? tail.slice(0, end) : tail
  const entries = []
  ENTRY_BLOCK_RE.lastIndex = 0
  let match
  while ((match = ENTRY_BLOCK_RE.exec(section)) !== null) {
    entries.push({
      id: match[1],
      version: match[2],
      major: Number(match[3]),
      minor: Number(match[4]),
      featured: match[5] === 'true'
    })
  }
  return entries
}

/**
 * Validate release-notes structural invariants:
 * - non-empty list
 * - index 0 is the sole `featured: true` entry
 * - unique `id`s and unique `version`s
 * - strictly consecutive descending `v1.<N>` down to `v1.2`
 */
export function validateMonotonicReleases(entries) {
  const errors = []
  if (!Array.isArray(entries) || entries.length === 0) {
    return ['RELEASE_NOTES is empty or could not be parsed.']
  }
  const seenIds = new Set()
  const seenVersions = new Set()
  const featured = []
  for (const e of entries) {
    if (seenIds.has(e.id)) errors.push(`Duplicate release id: ${e.id}`)
    seenIds.add(e.id)
    if (seenVersions.has(e.version)) errors.push(`Duplicate release version: ${e.version}`)
    seenVersions.add(e.version)
    if (e.featured) featured.push(e.version)
  }
  if (!entries[0].featured) {
    errors.push(`Top release ${entries[0].version} (${entries[0].id}) must have featured: true.`)
  }
  if (featured.length !== 1) {
    errors.push(`Expected exactly 1 featured release, found ${featured.length}: [${featured.join(', ')}].`)
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]
    if (e.major !== 1) {
      errors.push(`Unexpected major version ${e.version} (${e.id}); expected v1.<N>.`)
      continue
    }
    if (i > 0) {
      const prev = entries[i - 1]
      if (e.minor !== prev.minor - 1) {
        errors.push(`Non-consecutive versions: ${prev.version} -> ${e.version} (expected v1.${prev.minor - 1}).`)
      }
    }
  }
  const last = entries[entries.length - 1]
  if (last.major === 1 && last.minor !== 2) {
    errors.push(`Release history must terminate at v1.2, found ${last.version}.`)
  }
  return errors
}

/**
 * Rule A (No Lost Announcements):
 * Every `(id, version)` shipped in `baseEntries` (e.g. `origin/main`) must still
 * exist in `localEntries` with the exact same `id` and `version`.
 */
export function validateAgainstBase(localEntries, baseEntries) {
  const errors = []
  const byId = new Map(localEntries.map(e => [e.id, e]))
  for (const base of baseEntries) {
    const local = byId.get(base.id)
    if (!local) {
      errors.push(`Lost announcement: ${base.version} (${base.id}) exists on origin/main but is missing locally. Rebase onto origin/main first.`)
    } else if (local.version !== base.version) {
      errors.push(`Renumbered announcement: ${base.id} is ${base.version} on origin/main but ${local.version} locally. Keep shipped versions immutable and add a new v1.<max+1> card at index 0.`)
    }
  }
  return errors
}

/**
 * Determine whether a changed repository path is player-facing and therefore
 * requires a new top-level announcement card when shipping to main/prod.
 */
export function isPlayerFacingPath(filePath) {
  const norm = String(filePath || '').replaceAll('\\', '/').replace(/^\.\//, '')
  if (!norm) return false
  if (norm.endsWith('.test.mjs') || norm.endsWith('.test.js')) return false
  if (/^arena\/release-notes(?:-[a-z]+)?\.mjs$/.test(norm)) return false
  if (norm.startsWith('publish/updates-media/')) return false
  if (norm === 'publish/build.cjs' || norm === 'arena/pack.mjs' || norm.startsWith('scripts/') || norm.startsWith('tools/')) return false
  if (/^arena\/.+\.(?:mjs|html|css)$/.test(norm)) return true
  if (/^pilot\/.+\.(?:js|mjs|html|css)$/.test(norm)) return true
  if (/^publish\/.+\.(?:html|js|mjs)$/.test(norm)) return true
  if (norm === 'render.js') return true
  return false
}

/**
 * Rule C (Bump Required on Player-Facing Changes):
 * When player-facing files changed relative to `origin/main` (unless skipped),
 * `localEntries[0]` must introduce a strictly newer `v1.<M>` with a fresh `id`.
 */
export function validatePlayerChangeBump({ localEntries, baseEntries, changedFiles, skipBump = false }) {
  if (skipBump) return []
  if (!Array.isArray(baseEntries) || baseEntries.length === 0) return []
  const playerChanges = (changedFiles || []).filter(isPlayerFacingPath)
  if (playerChanges.length === 0) return []
  const baseTop = baseEntries[0]
  const localTop = localEntries[0]
  const baseIds = new Set(baseEntries.map(e => e.id))
  const errors = []
  if (!localTop || localTop.minor <= baseTop.minor || baseIds.has(localTop.id)) {
    const sample = playerChanges.slice(0, 5).join(', ')
    const extra = playerChanges.length > 5 ? ` (+${playerChanges.length - 5} more)` : ''
    errors.push(
      `Player-facing files changed (${sample}${extra}) without adding a new top-level announcement card above ${baseTop.version} (${baseTop.id}). ` +
      `Add v1.${baseTop.minor + 1} at RELEASE_NOTES[0] (featured: true) or pass [skip-release-notes] in the HEAD commit message.`
    )
  }
  return errors
}

function cleanGitEnv() {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'GIT_DIR' || k === 'GIT_WORK_TREE' || k === 'GIT_INDEX_FILE' || k === 'GIT_COMMON_DIR') continue
    env[k] = v
  }
  return env
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    env: cleanGitEnv(),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

function hasRef(ref, cwd) {
  try {
    runGit(['rev-parse', '--verify', ref], cwd)
    return true
  } catch {
    return false
  }
}

export function isReleaseBranch(branch) {
  return branch === 'main' || branch === 'master'
}

function resolveCurrentBranch(cwd) {
  try {
    return runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) || 'HEAD'
  } catch {
    return 'HEAD'
  }
}

export function runCli(argv = process.argv.slice(2), cwd = process.cwd(), options = {}) {
  const requireSynced = argv.includes('--require-synced')
  const requireBump = argv.includes('--require-bump-on-player-change')
  const checkWorkingTree = argv.includes('--check-working-tree')
  const strictBranch = argv.includes('--strict-branch') || process.env.SHIP_COORDINATOR === '1'
  const allowStale = process.env.ALLOW_STALE_BUILD === '1'
  const skipEnv = process.env.SKIP_RELEASE_NOTES_CHECK === '1'
  const currentBranch = options.branch ?? resolveCurrentBranch(cwd)
  const deferBranchChecks = !strictBranch && !isReleaseBranch(currentBranch)

  const localPath = path.join(cwd, 'arena/release-notes.mjs')
  if (!fs.existsSync(localPath)) {
    console.error(`[release-notes-sync] Missing ${localPath}`)
    return 1
  }
  const localEntries = extractReleaseHeaders(fs.readFileSync(localPath, 'utf8'))
  const errors = [...validateMonotonicReleases(localEntries)]

  let baseTopVersion = 'n/a'
  if (hasRef('origin/main', cwd)) {
    let baseEntries = []
    try {
      const baseText = runGit(['show', 'origin/main:arena/release-notes.mjs'], cwd)
      baseEntries = extractReleaseHeaders(baseText)
    } catch {
      baseEntries = []
    }
    if (baseEntries.length) {
      baseTopVersion = baseEntries[0].version
      if (!allowStale) {
        errors.push(...validateAgainstBase(localEntries, baseEntries))
      }
    }

    if (requireSynced && !allowStale && !deferBranchChecks) {
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], {
          cwd,
          env: cleanGitEnv(),
          stdio: 'ignore'
        })
      } catch {
        errors.push('HEAD is behind or diverged from origin/main. Run `git fetch origin && git rebase origin/main` before pushing or building (override: ALLOW_STALE_BUILD=1).')
      }
    }

    if (requireBump && !skipEnv && !deferBranchChecks && baseEntries.length) {
      let headMsg = ''
      try {
        headMsg = runGit(['log', '-1', '--format=%B', 'HEAD'], cwd)
      } catch {
        headMsg = ''
      }
      const skipBump = /\[skip-release-notes\]/i.test(headMsg)
      const changed = new Set()
      try {
        const committed = runGit(['diff', '--name-only', 'origin/main...HEAD'], cwd)
        for (const f of committed.split('\n')) if (f.trim()) changed.add(f.trim())
      } catch {}
      if (checkWorkingTree) {
        try {
          const wt = runGit(['diff', '--name-only', 'HEAD'], cwd)
          for (const f of wt.split('\n')) if (f.trim()) changed.add(f.trim())
        } catch {}
      }
      errors.push(...validatePlayerChangeBump({
        localEntries,
        baseEntries,
        changedFiles: [...changed],
        skipBump
      }))
    }
  }

  if (errors.length > 0) {
    console.error('[release-notes-sync] FAILED:')
    for (const err of errors) console.error(`  - ${err}`)
    return 1
  }
  const top = localEntries[0]
  if (deferBranchChecks && (requireSynced || requireBump)) {
    console.log(`[release-notes-sync] OK (non-main branch "${currentBranch}" — structural check passed; top-card bump deferred to main/prod ship)`)
  } else {
    console.log(`[release-notes-sync] OK (${localEntries.length} releases, top=${top.version} ${top.id}, origin/main=${baseTopVersion})`)
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli()
}

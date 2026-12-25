import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  checkPowerPreflight,
  claimGpuBenchLock,
  parsePmsetBattery,
  releaseGpuBenchLock,
  waitForQuietSystemLoad,
  warmStaticSiteCache,
  withGpuBenchLock,
} from './gpu-bench-guard.mjs'

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-bench-guard-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('claimGpuBenchLock serializes concurrent callers, recovers stale dead-PID locks, and enforces token match', async t => {
  const lockDir = makeTempDir(t)

  const a = await claimGpuBenchLock({ lockDir, target: 'gpu-bench', head: 'aaa1111', pid: process.pid })
  assert.equal(a.acquired, true)

  // Live holder blocks second caller until timeout
  const bTimeout = await claimGpuBenchLock({ lockDir, target: 'gpu-bench', head: 'bbb2222', timeoutSec: 0.15, pollMs: 40, pid: process.pid })
  assert.equal(bTimeout.acquired, false)
  assert.equal(bTimeout.reason, 'timeout')

  // Wrong token cannot unlink active lock
  const badRel = releaseGpuBenchLock({ lockDir, target: 'gpu-bench', token: 'wrong-token' })
  assert.equal(badRel.released, false)
  assert.equal(badRel.reason, 'token-mismatch')

  // Correct token releases cleanly
  const okRel = releaseGpuBenchLock({ lockDir, target: 'gpu-bench', token: a.token })
  assert.equal(okRel.released, true)

  // Stale lock from dead PID is recovered automatically
  const stalePath = path.join(lockDir, 'gpu-bench.lock')
  fs.writeFileSync(stalePath, JSON.stringify({
    token: 'dead',
    target: 'gpu-bench',
    owner: 'ghost',
    pid: 99999999,
    expiresAt: Date.now() + 60_000,
  }))
  const recovered = await claimGpuBenchLock({ lockDir, target: 'gpu-bench', head: 'ccc3333', pid: process.pid })
  assert.equal(recovered.acquired, true)
  assert.notEqual(recovered.token, 'dead')
  releaseGpuBenchLock({ lockDir, target: 'gpu-bench', token: recovered.token })
})

test('withGpuBenchLock releases lock even when callback throws', async t => {
  const lockDir = makeTempDir(t)
  await assert.rejects(
    () => withGpuBenchLock({ lockDir, target: 'gpu-bench' }, async () => {
      throw new Error('boom')
    }),
    /boom/,
  )
  assert.equal(fs.existsSync(path.join(lockDir, 'gpu-bench.lock')), false)
})

test('parsePmsetBattery and checkPowerPreflight enforce AC / >=20% battery / Low Power Mode guard', () => {
  const ac = parsePmsetBattery("Now drawing from 'AC Power'\n -InternalBattery-0\t100%; charged;", ' lowpowermode 0')
  assert.equal(ac.onAc, true)
  assert.equal(ac.batteryPct, 100)
  assert.equal(ac.lowPowerMode, false)

  const lowBattOut = "Now drawing from 'Battery Power'\n -InternalBattery-0\t8%; discharging; 0:14 remaining"
  const lowCheck = checkPowerPreflight({
    platform: 'darwin',
    execFn: (_cmd, args) => (args.includes('batt') ? lowBattOut : ' lowpowermode 0'),
  })
  assert.equal(lowCheck.ok, false)
  assert.match(lowCheck.reason, /8%/)

  const overrideCheck = checkPowerPreflight({
    platform: 'darwin',
    allowBattery: true,
    execFn: (_cmd, args) => (args.includes('batt') ? lowBattOut : ' lowpowermode 0'),
  })
  assert.equal(overrideCheck.ok, true)

  const lpmCheck = checkPowerPreflight({
    platform: 'darwin',
    execFn: (_cmd, args) => (args.includes('batt') ? "Now drawing from 'AC Power'\n -InternalBattery-0\t80%; charging;" : ' lowpowermode 1'),
  })
  assert.equal(lpmCheck.ok, false)
  assert.match(lpmCheck.reason, /Low Power Mode/)

  const healthyBatt = checkPowerPreflight({
    platform: 'darwin',
    execFn: (_cmd, args) => (args.includes('batt') ? "Now drawing from 'Battery Power'\n -InternalBattery-0\t55%; discharging;" : ' lowpowermode 0'),
  })
  assert.equal(healthyBatt.ok, true)
  assert.ok(healthyBatt.warning)

  const linux = checkPowerPreflight({ platform: 'linux' })
  assert.equal(linux.ok, true)
  assert.equal(linux.skipped, true)
})

test('warmStaticSiteCache warms play.html, startup scripts, and paths json assets safely', t => {
  const siteDir = makeTempDir(t)
  fs.mkdirSync(path.join(siteDir, 'sortie'), { recursive: true })
  fs.writeFileSync(path.join(siteDir, 'sortie', 'entry.js'), 'console.log(1)')
  fs.writeFileSync(path.join(siteDir, 'sortie', 'chunk.js'), 'export const x = 42')
  fs.writeFileSync(path.join(siteDir, 'sortie', 'city.bin'), Buffer.alloc(64, 7))
  fs.writeFileSync(
    path.join(siteDir, 'play.html'),
    `<script type="module" src="/sortie/entry.js"></script>` +
      `<link rel="modulepreload" href="/sortie/chunk.js">` +
      `<script type="application/json" id="paths">{"city":"/sortie/city.bin","bad":"/../etc/passwd"}</script>`,
  )

  const res = warmStaticSiteCache(siteDir)
  assert.equal(res.skipped, false)
  assert.equal(res.filesWarmed, 4)
  assert.ok(res.bytesWarmed > 100)
})

test('waitForQuietSystemLoad returns immediately when uncontended, waits until quiet, and bounds timeout', async () => {
  const quiet = await waitForQuietSystemLoad({
    inspectFn: () => ({ cores: 18, load1: 2.1, contended: false }),
    maxWaitSec: 5,
    pollMs: 10,
  })
  assert.equal(quiet.settled, true)
  assert.equal(quiet.waitedSec, 0)

  let calls = 0
  let waitEvents = 0
  const recovered = await waitForQuietSystemLoad({
    inspectFn: () => {
      calls += 1
      return { cores: 18, load1: calls < 3 ? 11.4 : 3.2, contended: calls < 3 }
    },
    maxWaitSec: 5,
    pollMs: 10,
    onWait: () => { waitEvents += 1 },
  })
  assert.equal(recovered.settled, true)
  assert.equal(recovered.load1, 3.2)
  assert.equal(calls, 3)
  assert.equal(waitEvents, 2)

  const timedOut = await waitForQuietSystemLoad({
    inspectFn: () => ({ cores: 18, load1: 14.0, contended: true }),
    maxWaitSec: 0.05,
    pollMs: 15,
    onWait: () => {},
  })
  assert.equal(timedOut.settled, false)
  assert.equal(timedOut.contended, true)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  FALLBACK_STORAGE_KEY,
  canFallbackReload,
  createFreezeWatchdog,
  detectClientEnvironment,
  measureDisplayHz,
  readSavedFallback,
  sanitizeErrToken,
  selectClientProfile,
  shouldApplyTier1Downgrade,
  snapRefreshHz,
  writeSavedFallback
} from './client-autofit.mjs'
import { createGpuHud } from './gpu-hud.mjs'
import { createIosProMotionController, detectIosProMotionSupport } from './ios-promotion.mjs'
import { clearTslRuntime } from './renderer-backend.mjs'
import { MSG } from './render-worker-protocol.mjs'
import { canUseRenderWorker, createRenderWorkerGame } from './render-worker-client.mjs'

function createMemStorage() {
  const map = new Map()
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null },
    setItem(k, v) { map.set(k, String(v)) },
    removeItem(k) { map.delete(k) },
    dump() { return Object.fromEntries(map.entries()) }
  }
}

function createMockElement(tag = 'div') {
  const attrs = new Map()
  const listeners = new Map()
  const children = []
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    hidden: false,
    textContent: '',
    dataset: {},
    style: {},
    scrollLeft: 0,
    scrollTop: 0,
    parent: null,
    children,
    setAttribute(k, v) { attrs.set(k, String(v)) },
    getAttribute(k) { return attrs.get(k) ?? null },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') n.parent = el
        children.push(n)
      }
    },
    remove() {
      if (el.parent) {
        const idx = el.parent.children.indexOf(el)
        if (idx >= 0) el.parent.children.splice(idx, 1)
        el.parent = null
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0
    },
    scrollTo(opts) {
      if (opts?.left !== undefined) el.scrollLeft = opts.left
      if (opts?.top !== undefined) el.scrollTop = opts.top
    }
  }
  return el
}

test('detectClientEnvironment + selectClientProfile classify real-world device matrix', () => {
  // 1. iPhone Pro Safari WITH WebGPU + OffscreenCanvas -> ios-safari-webgpu-adaptive
  const iphoneEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    devicePixelRatio: 3,
    hardwareConcurrency: 6,
    innerWidth: 852,
    innerHeight: 393,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true,
    adapterInfo: { vendor: 'apple', architecture: 'apple-g16' }
  })
  assert.equal(iphoneEnv.os, 'ios')
  assert.equal(iphoneEnv.browser, 'safari')
  assert.equal(iphoneEnv.inApp, false)
  assert.equal(iphoneEnv.lowGpu, false)

  const iphoneProf = selectClientProfile(iphoneEnv)
  assert.equal(iphoneProf.profile, 'ios-safari-webgpu-adaptive')
  assert.equal(iphoneProf.engine, 'webgpu')
  assert.equal(iphoneProf.useWorker, false)
  assert.equal(iphoneProf.useGpuHud, false)
  assert.equal(iphoneProf.ios120, 'adaptive')
  assert.equal(iphoneProf.maxDpr, 1.5)
  assert.equal(iphoneProf.targetHz, 120)
  assert.equal(iphoneProf.qualityCap, 1)
  // Explicit ?worker=1 debug override still works on iOS
  assert.equal(selectClientProfile(iphoneEnv, { search: '?worker=1' }).useWorker, true)

  // 2. iOS In-App WebView (Instagram / Threads / FB) -> ios-webgl2-safe
  const inAppEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0.0.0',
    platform: 'iPhone',
    maxTouchPoints: 5,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })
  assert.equal(inAppEnv.os, 'ios')
  assert.equal(inAppEnv.browser, 'inapp')
  assert.equal(inAppEnv.inApp, true)

  const inAppProf = selectClientProfile(inAppEnv)
  assert.equal(inAppProf.profile, 'ios-webgl2-safe')
  assert.equal(inAppProf.engine, 'webgl2')
  assert.equal(inAppProf.useWorker, false)
  assert.equal(inAppProf.useGpuHud, false)
  assert.equal(inAppProf.ios120, false)
  assert.equal(inAppProf.targetHz, 60)
  assert.equal(inAppProf.qualityCap, 1)

  // 3. iPadOS Safari (MacIntel + maxTouchPoints > 1) -> ios-safari-webgpu-adaptive / ios-webgl2-safe
  const ipadEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })
  assert.equal(ipadEnv.os, 'ipados')
  assert.equal(ipadEnv.browser, 'safari')
  const ipadProf = selectClientProfile(ipadEnv)
  assert.equal(ipadProf.profile, 'ios-safari-webgpu-adaptive')
  assert.equal(ipadProf.useWorker, false)
  assert.equal(selectClientProfile({ ...ipadEnv, hasWebGPU: false }).profile, 'ios-webgl2-safe')

  // 3b. Real iPadOS Chrome (CriOS, not desktop Chrome/) stays ipados with useWorker: false
  const ipadCriosEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 CriOS/135.0.0.0 Safari/604.1',
    platform: 'MacIntel',
    maxTouchPoints: 5,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })
  assert.equal(ipadCriosEnv.os, 'ipados')
  assert.equal(selectClientProfile(ipadCriosEnv).useWorker, false)

  // 3c. macOS Desktop Chrome & HeadlessChrome with CDP touch emulation (MacIntel + maxTouchPoints>1)
  // stay macos desktop-webgpu-worker (useWorker: true) with mobile-safe useGpuHud: false & qualityCap: 1
  for (const ua of [
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 HeadlessChrome/135.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chromium/135.0.0.0 Safari/537.36',
  ]) {
    const macTouchEmuEnv = detectClientEnvironment({
      userAgent: ua,
      platform: 'MacIntel',
      maxTouchPoints: 5,
      coarseMobile: true,
      hasWebGPU: true,
      hasOffscreenCanvas: true
    })
    assert.equal(macTouchEmuEnv.os, 'macos', `expected macos for ${ua}`)
    assert.equal(macTouchEmuEnv.browser, 'chrome', `expected chrome for ${ua}`)
    const macTouchEmuProf = selectClientProfile(macTouchEmuEnv)
    assert.equal(macTouchEmuProf.profile, 'desktop-webgpu-worker')
    assert.equal(macTouchEmuProf.useWorker, true)
    assert.equal(macTouchEmuProf.useGpuHud, false)
    assert.equal(macTouchEmuProf.qualityCap, 1)
  }

  // 4. Android Flagship 120Hz Chrome -> android-webgpu-120
  const androidEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 Chrome/135.0.0.0 Mobile Safari/537.36',
    platform: 'Linux armv8l',
    maxTouchPoints: 5,
    hardwareConcurrency: 8,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })
  assert.equal(androidEnv.os, 'android')
  assert.equal(androidEnv.browser, 'chrome')
  const androidProf = selectClientProfile(androidEnv, { measuredHz: 120 })
  assert.equal(androidProf.profile, 'android-webgpu-120')
  assert.equal(androidProf.engine, 'webgpu')
  assert.equal(androidProf.useWorker, true)
  assert.equal(androidProf.useGpuHud, false)
  assert.equal(androidProf.ios120, false)
  assert.equal(androidProf.targetHz, 120)
  assert.equal(androidProf.qualityCap, 2)

  // Low-core Android & Android in-app WebView fall back to compat-webgl2 with mobile-safe caps
  const weakAndroid = selectClientProfile({ ...androidEnv, cores: 4 })
  assert.equal(weakAndroid.profile, 'compat-webgl2')
  assert.equal(weakAndroid.engine, 'webgl2')
  assert.equal(weakAndroid.qualityCap, 1)
  assert.equal(weakAndroid.maxResidentRigs, 3)
  assert.equal(weakAndroid.rigSoftGpuMb, 320)
  assert.equal(weakAndroid.rigHardGpuMb, 350)

  const androidInAppEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Instagram 360.0.0',
    platform: 'Linux armv8l',
    maxTouchPoints: 5,
    hardwareConcurrency: 8,
    coarseMobile: true,
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })
  assert.equal(androidInAppEnv.inApp, true)
  const androidInAppProf = selectClientProfile(androidInAppEnv)
  assert.equal(androidInAppProf.profile, 'compat-webgl2')
  assert.equal(androidInAppProf.engine, 'webgl2')
  assert.equal(androidInAppProf.qualityCap, 1)
  assert.equal(androidInAppProf.maxResidentRigs, 3)
  assert.equal(androidInAppProf.rigSoftGpuMb, 320)
  assert.equal(androidInAppProf.rigHardGpuMb, 350)
  assert.equal(androidInAppProf.fallbackReason, 'inapp-safe')

  // 5. macOS Metal Chrome -> desktop-webgpu-main (Main-Thread WebGPU, true 0-copy + lockstep 120Hz mouse)
  const macEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/135.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    maxTouchPoints: 0,
    hardwareConcurrency: 12,
    coarseMobile: false,
    hasWebGPU: true,
    hasOffscreenCanvas: true,
    adapterInfo: { vendor: 'apple', architecture: 'metal-3' }
  })
  assert.equal(macEnv.os, 'macos')
  assert.equal(macEnv.browser, 'chrome')
  assert.equal(macEnv.lowGpu, false)

  const macProf = selectClientProfile(macEnv, { measuredHz: 120 })
  assert.equal(macProf.profile, 'desktop-webgpu-main')
  assert.equal(macProf.engine, 'webgpu')
  assert.equal(macProf.useWorker, false)
  assert.equal(macProf.useGpuHud, false)
  assert.equal(macProf.gpuHudMaxHz, 30)
  assert.equal(macProf.ios120, false)
  assert.equal(macProf.targetHz, 120)
  assert.equal(macProf.qualityCap, 2)
  // Explicit ?worker=1 debug override still activates Offscreen Worker + GPU HUD on Desktop
  const macWorkerProf = selectClientProfile(macEnv, { search: '?worker=1' })
  assert.equal(macWorkerProf.useWorker, true)
  assert.equal(macWorkerProf.useGpuHud, true)
  // Explicit ?worker=1&hud=2d still lets user force 2D HUD
  assert.equal(selectClientProfile(macEnv, { search: '?worker=1&hud=2d' }).useGpuHud, false)
  // Desktop WebGPU without OffscreenCanvas still gets desktop-webgpu-main
  assert.equal(selectClientProfile({ ...macEnv, hasOffscreenCanvas: false }).profile, 'desktop-webgpu-main')

  // 6. Software GPU strings & Firefox fallback -> compat-webgl2
  for (const label of [
    'Google Inc. SwiftShader',
    'Mesa llvmpipe (LLVM 17.0)',
    'lavapipe Vulkan',
    'ANGLE (Microsoft, D3D11 WARP)',
    'Apple Software Renderer'
  ]) {
    const sw = detectClientEnvironment({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/135.0.0.0 Safari/537.36',
      platform: 'Win32',
      hasWebGPU: true,
      hasOffscreenCanvas: true,
      adapterInfo: label
    })
    assert.equal(sw.lowGpu, true, `expected lowGpu=true for "${label}"`)
    const p = selectClientProfile(sw)
    assert.equal(p.profile, 'compat-webgl2')
    assert.equal(p.engine, 'webgl2')
    assert.equal(p.qualityCap, 1)
  }

  const ffEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:136.0) Gecko/20100101 Firefox/136.0',
    platform: 'Linux x86_64',
    hasWebGPU: false,
    hasOffscreenCanvas: true
  })
  assert.equal(ffEnv.os, 'linux')
  assert.equal(ffEnv.browser, 'firefox')
  assert.equal(selectClientProfile(ffEnv).profile, 'compat-webgl2')
})

test('selectClientProfile respects URL overrides and savedFallback precedence', () => {
  const macEnv = detectClientEnvironment({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/135.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    hasWebGPU: true,
    hasOffscreenCanvas: true
  })

  // Saved fallback forces safe WebGL2 without reload loop
  const saved = { engine: 'webgl2', reason: 'webgpu-freeze-watchdog' }
  const fb = selectClientProfile(macEnv, { savedFallback: saved })
  assert.equal(fb.profile, 'saved-webgl2-fallback')
  assert.equal(fb.engine, 'webgl2')
  assert.equal(fb.useWorker, false)
  assert.equal(fb.useGpuHud, false)
  assert.equal(fb.fallbackReason, 'webgpu-freeze-watchdog')

  // Explicit URL overrides beat defaults and savedFallback
  const override = selectClientProfile(macEnv, {
    savedFallback: saved,
    search: '?engine=webgpu&worker=0&hud=2d&ios120=1&fps=60'
  })
  assert.equal(override.engine, 'webgpu')
  assert.equal(override.useWorker, false)
  assert.equal(override.useGpuHud, false)
  assert.equal(override.ios120, true)
  assert.equal(override.targetHz, 60)

  const glOverride = selectClientProfile(macEnv, { search: '?engine=webgl2' })
  assert.equal(glOverride.engine, 'webgl2')
  assert.equal(glOverride.useWorker, false)
  assert.equal(glOverride.useGpuHud, false)
})

test('measureDisplayHz snaps median rAF interval to standard refresh rates', async () => {
  const makeFakeRaf = stepMs => {
    let t = 0
    return fn => {
      t += stepMs
      queueMicrotask(() => fn(t))
      return 1
    }
  }
  assert.equal(await measureDisplayHz({ raf: makeFakeRaf(16.67), sampleFrames: 10, maxWaitMs: 300 }), 60)
  assert.equal(await measureDisplayHz({ raf: makeFakeRaf(11.11), sampleFrames: 10, maxWaitMs: 300 }), 90)
  assert.equal(await measureDisplayHz({ raf: makeFakeRaf(8.33), sampleFrames: 10, maxWaitMs: 300 }), 120)
  assert.equal(await measureDisplayHz({ raf: makeFakeRaf(6.94), sampleFrames: 10, maxWaitMs: 300 }), 144)
  assert.equal(await measureDisplayHz({ raf: makeFakeRaf(4.17), sampleFrames: 10, maxWaitMs: 300 }), 240)
  assert.equal(await measureDisplayHz({ raf: null }), 60)
  assert.equal(snapRefreshHz(6.06), 165)
})

test('readSavedFallback / writeSavedFallback key by revision + UA with anti-loop guard', () => {
  const storage = createMemStorage()
  const uaA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0) Safari/604.1'
  const uaB = 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/135.0.0.0'

  assert.equal(readSavedFallback(storage, 'v125', uaA, 1000), null)
  assert.equal(canFallbackReload(storage, 'v125', uaA, 1, 1000), true)

  assert.equal(writeSavedFallback(storage, {
    engine: 'webgl2',
    reason: 'webgpu-freeze-watchdog',
    rev: 'v125',
    ua: uaA,
    reloads: 1
  }, 1000), true)

  assert.ok(storage.getItem(FALLBACK_STORAGE_KEY))
  const hit = readSavedFallback(storage, 'v125', uaA, 2000)
  assert.equal(hit.engine, 'webgl2')
  assert.equal(hit.reason, 'webgpu-freeze-watchdog')
  assert.equal(hit.reloads, 1)

  // Different rev or UA ignores old fallback
  assert.equal(readSavedFallback(storage, 'v126', uaA, 2000), null)
  assert.equal(readSavedFallback(storage, 'v125', uaB, 2000), null)

  // Anti-loop guard blocks second reload for same rev + UA
  assert.equal(canFallbackReload(storage, 'v125', uaA, 1, 2000), false)
  // Expired TTL clears fallback
  assert.equal(readSavedFallback(storage, 'v125', uaA, 1000 + 61 * 60_000), null)
})

test('gpu-hud throttles surface uploads by minUploadIntervalMs/gpuHudMaxHz and caps backing DPR at 1.5x', () => {
  clearTslRuntime()
  let nowMs = 1000
  const hud = createGpuHud(null, {
    width: 1280,
    height: 720,
    dpr: 3,
    gpuHudMaxHz: 30,
    now: () => nowMs
  })
  assert.equal(hud.dpr, 1.5)
  assert.equal(hud.getStats().pixelWidth, 1920)
  assert.equal(hud.getStats().pixelHeight, 1080)
  assert.equal(hud.getStats().minUploadIntervalMs, 33)

  // First dirty sync uploads immediately
  hud.syncTextures()
  assert.equal(hud.getStats().uploads, 1)

  // Dirty again within 33ms is throttled (stays dirty!)
  nowMs = 1016
  hud.markDirty()
  hud.syncTextures()
  assert.equal(hud.getStats().uploads, 1)
  assert.equal(hud.getStats().skippedUploads, 1)
  assert.equal(hud.isDirty, true)

  // Once 33ms elapses, upload succeeds
  nowMs = 1034
  hud.syncTextures()
  assert.equal(hud.getStats().uploads, 2)
  assert.equal(hud.isDirty, false)

  // resize clamps DPR at 1.5 and resets upload throttle
  hud.resize(1920, 1080, 2)
  assert.equal(hud.dpr, 1.5)
  assert.equal(hud.getStats().pixelWidth, 2880)
  assert.equal(hud.getStats().pixelHeight, 1620)
  hud.syncTextures()
  assert.equal(hud.getStats().uploads, 3)

  hud.dispose()
})

test('ios-promotion requires allowAdaptiveIos120 for setting=auto and suspend() halts cleanly', t => {
  const prevDoc = globalThis.document
  const body = createMockElement('body')
  const head = createMockElement('head')
  globalThis.document = { body, head, hidden: false, createElement: tag => createMockElement(tag) }
  t.after(() => {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
  })

  const iphoneUa = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'
  assert.equal(detectIosProMotionSupport({ userAgent: iphoneUa, platform: 'iPhone', maxTouchPoints: 5, setting: 'auto' }), false)
  assert.equal(detectIosProMotionSupport({ userAgent: iphoneUa, platform: 'iPhone', maxTouchPoints: 5, setting: 'auto', allowAdaptiveIos120: true }), true)
  assert.equal(detectIosProMotionSupport({ userAgent: iphoneUa, platform: 'iPhone', maxTouchPoints: 5, setting: 'on' }), true)
  assert.equal(detectIosProMotionSupport({ userAgent: iphoneUa, platform: 'iPhone', maxTouchPoints: 5, setting: 'auto', search: '?ios120=1' }), true)

  const queued = new Map()
  let nextId = 1
  const ctrl = createIosProMotionController({
    container: body,
    userAgent: iphoneUa,
    platform: 'iPhone',
    maxTouchPoints: 5,
    setting: 'auto',
    allowAdaptiveIos120: true,
    scheduleFrame: fn => { const id = nextId++; queued.set(id, fn); return id },
    cancelFrame: id => { queued.delete(id) }
  })
  ctrl.setActive({ combat: true, paused: false, hidden: false })
  assert.equal(ctrl.getState().wakeActive, true)
  assert.equal(queued.size, 1)

  const lookEl = body.children.find(el => el.dataset.iosPromotionLook === '1')
  assert.ok(lookEl && lookEl.listenerCount('scroll') === 1)

  // suspend() halts wake loop and removes scroll/touch listeners safely without throwing
  ctrl.suspend('freeze-tier1-mitigate')
  assert.equal(ctrl.isSuspended(), true)
  assert.equal(ctrl.getSuspendReason(), 'freeze-tier1-mitigate')
  assert.equal(ctrl.getState().wakeActive, false)
  assert.equal(ctrl.getState().lookActive, false)
  assert.equal(queued.size, 0)
  assert.equal(lookEl.hidden, true)
  assert.equal(lookEl.listenerCount('scroll'), 0)

  // Subsequent setActive calls without changing setting stay suspended
  ctrl.setActive({ combat: true, paused: false, hidden: false })
  assert.equal(ctrl.getState().wakeActive, false)
  ctrl.dispose()
})

test('createFreezeWatchdog escalates Tier-1 then Tier-2 with grace window and hidden/paused guards', () => {
  const events = []
  let now = 0
  const wd = createFreezeWatchdog({
    graceMs: 2000,
    now: () => now,
    onFirstFreeze: info => events.push(['first', info.frameMs]),
    onTier1Mitigate: info => events.push(['tier1', info.reason]),
    onTier2Fallback: info => events.push(['tier2', info.reason]),
    onTelemetryEvent: (kind, info) => events.push(['tel', kind, info.tier])
  })

  wd.enterCombat(0)
  // Frames inside 2000ms grace window or hidden/paused are ignored
  now = 500
  assert.equal(wd.recordFrame(400, { isWebGPU: true }), 'grace')
  now = 2500
  assert.equal(wd.recordFrame(400, { hidden: true, isWebGPU: true }), 'ignored')
  assert.equal(wd.recordFrame(400, { paused: true, isWebGPU: true }), 'ignored')
  assert.equal(events.length, 0)

  // Two 120ms+ freezes within 6s trigger Tier-1 mitigation
  now = 3000
  assert.equal(wd.recordFrame(135, { isWebGPU: true }), 'ok')
  now = 4500
  assert.equal(wd.recordFrame(140, { isWebGPU: true }), 'tier1')
  assert.equal(wd.getState().tier1Applied, true)
  assert.equal(wd.getState().tier2Applied, false)
  assert.equal(wd.getState().fallbackReason, 'freeze-tier1-mitigate')
  assert.deepEqual(events.map(e => e[0]), ['first', 'tier1', 'tel'])

  // After Tier-1, 3 more 120ms+ freezes within 8s on WebGPU trigger Tier-2
  now = 6000
  assert.equal(wd.recordFrame(130, { isWebGPU: true }), 'ok')
  now = 7000
  assert.equal(wd.recordFrame(130, { isWebGPU: true }), 'ok')
  now = 8000
  assert.equal(wd.recordFrame(130, { isWebGPU: true }), 'tier2')
  assert.equal(wd.getState().tier2Applied, true)
  assert.equal(wd.getState().fallbackReason, 'webgpu-freeze-watchdog')
  assert.ok(events.some(e => e[0] === 'tier2' && e[1] === 'webgpu-freeze-watchdog'))

  // Severe single freeze >= 300ms immediately trips Tier-1 on a fresh watchdog
  const wd2 = createFreezeWatchdog({ graceMs: 0, now: () => 5000 })
  wd2.enterCombat(0)
  assert.equal(wd2.recordFrame(310, { isWebGPU: true }), 'tier1')
  assert.equal(wd2.recordFrame(360, { isWebGPU: true }), 'ok')
  assert.equal(wd2.recordFrame(360, { isWebGPU: true }), 'tier2')

  // Single transient streaming spike on an otherwise smooth 120Hz machine (p95 <= 14ms, freezes120 < 2)
  // must NOT trigger destructive Tier-1 quality='1' / disableGpuHudRuntime() lockout.
  assert.equal(shouldApplyTier1Downgrade({ freezes120: 1, p95Ms: 8.8 }), false)
  assert.equal(shouldApplyTier1Downgrade({ freezes120: 1, p95Ms: 14.0 }), false)
  assert.equal(shouldApplyTier1Downgrade({ freezes120: 1, p95Ms: 0 }), false)
  assert.equal(shouldApplyTier1Downgrade({ freezes120: 2, p95Ms: 8.8 }), true)
  assert.equal(shouldApplyTier1Downgrade({ freezes120: 1, p95Ms: 18.5 }), true)

  // Tier-1 resets after 30s of continuous smooth frames (frameMs < 80, p95Ms <= 18),
  // and any hitch resets the 30s cooldown timer.
  let tNow = 0
  const wd3 = createFreezeWatchdog({ graceMs: 0, now: () => tNow })
  wd3.enterCombat(0)
  tNow = 100
  assert.equal(wd3.recordFrame(320, { isWebGPU: true, p95Ms: 25 }), 'tier1')
  assert.equal(wd3.getState().tier1Applied, true)
  tNow = 1000
  assert.equal(wd3.recordFrame(16, { isWebGPU: true, p95Ms: 12 }), 'ok')
  tNow = 25000
  assert.equal(wd3.recordFrame(16, { isWebGPU: true, p95Ms: 12 }), 'ok')
  assert.equal(wd3.getState().tier1Applied, true)
  // Hitch resets cooldown
  tNow = 26000
  assert.equal(wd3.recordFrame(95, { isWebGPU: true, p95Ms: 12 }), 'ok')
  tNow = 55000
  assert.equal(wd3.recordFrame(16, { isWebGPU: true, p95Ms: 12 }), 'ok')
  assert.equal(wd3.getState().tier1Applied, true)
  // 30s of smooth frames from 55000 -> 85000 resets tier1Applied
  tNow = 85000
  assert.equal(wd3.recordFrame(16, { isWebGPU: true, p95Ms: 12 }), 'ok')
  assert.equal(wd3.getState().tier1Applied, false)
})

test('render-worker-client forwards auto-fit flags and exposes setGpuHudEnabled + autoFit', async () => {
  const sent = []
  class MockWorker {
    postMessage(msg) {
      sent.push(msg)
      if (msg.type === MSG.INIT) {
        queueMicrotask(() => this.onmessage?.({
          data: { type: MSG.READY, meta: { backend: 'webgpu', isWebGPU: true, gpuHud: true }, q: 2 }
        }))
      }
    }
    terminate() {}
  }
  const canvas = { transferControlToOffscreen: () => ({}), cloneNode: () => ({}) }
  assert.equal(await canUseRenderWorker(canvas, {
    useWorker: false,
    paths: { renderWorker: '/w.js' },
    Worker: MockWorker,
    gpu: { requestAdapter: async () => ({}) }
  }), false)

  const autoFit = { profile: 'desktop-webgpu-worker', engine: 'webgpu', useGpuHud: true, gpuHudMaxHz: 30, maxDpr: 1.5, qualityCap: 2 }
  const game = await createRenderWorkerGame(canvas, { renderWorker: '/w.js' }, null, null, null, {
    Worker: MockWorker,
    useGpuHud: true,
    gpuHudMaxHz: 30,
    maxDpr: 1.5,
    qualityCap: 2,
    autoFit
  })
  assert.equal(sent[0].useGpuHud, true)
  assert.equal(sent[0].gpuHudMaxHz, 30)
  assert.equal(sent[0].maxDpr, 1.5)
  assert.equal(sent[0].qualityCap, 2)
  assert.deepEqual(game.engineInfo.autoFit, autoFit)
  assert.equal(game.engineInfo.gpuHud, true)
  game.setGpuHudEnabled(false)
  assert.equal(game.engineInfo.gpuHud, false)
  assert.ok(sent.some(m => m.type === MSG.ACTION && m.action === 'setGpuHudEnabled' && m.enabled === false))
  game.dispose()
})

test('sanitizeErrToken strips URLs, emails, paths, control chars and enforces 120-char ASCII cap', () => {
  const dirty = 'WebGPU fail at https://evil.test/x user@example.com /var/app/a/b \u0007\n' + 'x'.repeat(200)
  const clean = sanitizeErrToken(dirty, 120)
  assert.ok(clean.length <= 120)
  assert.equal(clean.includes('https://'), false)
  assert.equal(clean.includes('@'), false)
  assert.equal(clean.includes('/var/app/'), false)
  assert.equal(/[^\x20-\x7E]/.test(clean), false)
})

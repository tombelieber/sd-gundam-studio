import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  detectInstallPlatform,
  detectInAppOs,
  resolveInstallState,
  bindGuide,
  openInstallSheet
} from './install-sheet.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

test('detectInstallPlatform & detectInAppOs classify Threads/IG iOS, Android WebView, iOS Safari, macOS, Desktop', () => {
  const threadsIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona/350.0 (Threads)'
  const igIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0'
  const androidWv = 'Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  const iosSafari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1'
  const macSafari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'
  const desktopChrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

  assert.equal(detectInstallPlatform(threadsIos, 'iPhone', 5), 4)
  assert.equal(detectInAppOs(threadsIos, 'iPhone', 5), 'ios')
  assert.equal(detectInstallPlatform(igIos, 'iPhone', 5), 4)
  assert.equal(detectInstallPlatform(androidWv, 'Linux armv8l', 5), 4)
  assert.equal(detectInAppOs(androidWv, 'Linux armv8l', 5), 'android')
  assert.equal(detectInstallPlatform(iosSafari, 'iPhone', 5), 0)
  assert.equal(detectInstallPlatform(macSafari, 'MacIntel', 0), 1)
  assert.equal(detectInstallPlatform(desktopChrome, 'Win32', 0), 2)
})

test('resolveInstallState selects accurate pillMode & capability flags across all 5 runtime states', () => {
  // 1. iOS Threads In-App browser (WebGL2 fallback)
  const inAppIos = resolveInstallState({
    inApp: true, platformIndex: 4, inAppOs: 'ios', isInstalled: false, isWebGPU: false, isIos: true, screenHz: 60
  })
  assert.equal(inAppIos.pillMode, 'inapp')
  assert.equal(inAppIos.webgpuStatus, 'unlock_in_browser')
  assert.equal(inAppIos.showIos120Guide, true)

  // 2. iPhone Safari not yet installed (WebGPU active, 60Hz capped)
  const iosSafari = resolveInstallState({
    inApp: false, platformIndex: 0, isInstalled: false, isWebGPU: true, isIos: true, screenHz: 60
  })
  assert.equal(iosSafari.pillMode, 'ios_install')
  assert.equal(iosSafari.webgpuStatus, 'active')
  assert.equal(iosSafari.iosCapped60, true)
  assert.equal(iosSafari.needsPrompt, true)

  // 3. iPhone Standalone PWA already installed, STILL capped at 60Hz -> prompts 120Hz unlock
  const iosInstalled60 = resolveInstallState({
    inApp: false, platformIndex: 0, isInstalled: true, isWebGPU: true, isIos: true, screenHz: 60
  })
  assert.equal(iosInstalled60.pillMode, 'ios_120hz')
  assert.equal(iosInstalled60.needsPrompt, true)

  // 4. iPhone Standalone PWA + WebGPU + 120Hz active -> zero clutter ('ready')
  const iosInstalled120 = resolveInstallState({
    inApp: false, platformIndex: 0, isInstalled: true, isWebGPU: true, isIos: true, screenHz: 120
  })
  assert.equal(iosInstalled120.pillMode, 'ready')
  assert.equal(iosInstalled120.hzStatus, 'high')
  assert.equal(iosInstalled120.needsPrompt, false)

  // 5. Chrome / Android with native beforeinstallprompt available
  const nativeChrome = resolveInstallState({
    inApp: false, platformIndex: 3, isInstalled: false, isWebGPU: true, isIos: false, screenHz: 120, canNativePrompt: true
  })
  assert.equal(nativeChrome.pillMode, 'native')
  assert.equal(nativeChrome.showIos120Guide, false)
})

function makeMockRoot(includeSotaNodes = true) {
  const nodes = {}
  const makeEl = (id) => ({
    id,
    hidden: false,
    disabled: false,
    href: '',
    textContent: '',
    innerHTML: '',
    ariaLabel: '',
    selectedIndex: 0,
    options: [],
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v) },
    removeAttribute(k) { delete this.attrs[k] },
    replaceChildren(...opts) { this.options = opts },
    querySelector(sel) {
      if (sel === 'span') return this._span || (this._span = { textContent: '' })
      return nodes[sel.replace(/^#/, '')] || null
    },
    scrollIntoViewCalled: false,
    scrollIntoView() { this.scrollIntoViewCalled = true }
  })
  for (const id of ['subtitle', 'installed', 'native', 'platform', 'steps', 'pointer', 'share', 'installCopy']) {
    nodes[id] = makeEl(id)
  }
  if (includeSotaNodes) {
    for (const id of ['installBadges', 'ios120Card', 'openExternal']) {
      nodes[id] = makeEl(id)
    }
  }
  return {
    nodes,
    querySelector(sel) {
      if (sel === '.copy-line') return nodes.installCopy
      return nodes[sel.replace(/^#/, '')] || null
    }
  }
}

test('bindGuide renders iPhone 120Hz card, WebGPU badges, and stays backwards-compatible with minimal publish/index.html DOM', () => {
  const prevOption = globalThis.Option
  globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value } }
  try {
    const t = (en) => en
    // Full /play DOM with iOS Safari selected
    const full = makeMockRoot(true)
    const rerender = bindGuide(full, t, 'https://sd-gundam-studio.tomtang3.ai/play?room=ABC', () => {}, null, {
      isWebGPU: true, isIos: true, screenHz: 60
    })
    full.nodes.platform.selectedIndex = 0
    rerender()
    assert.match(full.nodes.installBadges.innerHTML, /✓ WebGPU/)
    assert.match(full.nodes.installBadges.innerHTML, /Unlock 120Hz/)
    assert.match(full.nodes.steps.innerHTML, /Add to Home Screen/)
    assert.match(full.nodes.steps.innerHTML, /Fullscreen WebGPU/)
    assert.equal(full.nodes.ios120Card.hidden, false)
    assert.match(full.nodes.ios120Card.innerHTML, /Prefer Page Rendering Updates near 60fps/)
    assert.match(full.nodes.ios120Card.innerHTML, /Feature Flags/)
    assert.equal(full.nodes.installCopy._span.textContent, 'https://sd-gundam-studio.tomtang3.ai/play?room=ABC')

    // Minimal publish/index.html DOM (no #installBadges / #ios120Card / #openExternal) must not throw
    const minimal = makeMockRoot(false)
    assert.doesNotThrow(() => {
      bindGuide(minimal, t, 'https://sd-gundam-studio.tomtang3.ai/', () => {})
    })
    assert.match(minimal.nodes.steps.innerHTML, /<li>/)

    // openInstallSheet wires scrollIntoView when focus120Hz is true on iOS
    const body = makeMockRoot(true)
    openInstallSheet({
      show: () => new AbortController().signal,
      el: () => body,
      t,
      toast: () => {},
      back: () => {},
      statusInfo: { isWebGPU: true, isIos: true, screenHz: 60 },
      shareUrl: 'https://sd-gundam-studio.tomtang3.ai/play?room=XYZ',
      focus120Hz: true
    })
    assert.equal(body.nodes.ios120Card.scrollIntoViewCalled, true)
  } finally {
    if (prevOption === undefined) delete globalThis.Option
    else globalThis.Option = prevOption
  }
})

test('play.html, play.css, responsive.css wire #installPill safely with reduced-transparency & in-combat blur disable', () => {
  const playHtml = fs.readFileSync(path.join(ROOT, 'arena/play.html'), 'utf8')
  const playCss = fs.readFileSync(path.join(ROOT, 'arena/play.css'), 'utf8')
  const respCss = fs.readFileSync(path.join(ROOT, 'arena/responsive.css'), 'utf8')
  assert.match(playHtml, /id="installPill"/)
  assert.match(playHtml, /id="installPillOpen"/)
  assert.match(playHtml, /id="installPillDismiss"/)
  assert.match(playCss, /#installPill\{/)
  assert.match(playCss, /prefers-reduced-transparency:reduce\)[\s\S]*#installPill/)
  assert.match(playCss, /body\.playing[\s\S]*#installPill/)
  assert.match(respCss, /max-height:494px[\s\S]*#installPill\{display:none!important\}/)
})

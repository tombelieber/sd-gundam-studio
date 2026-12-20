import test from 'node:test'
import assert from 'node:assert/strict'
import {mountLogin, playShareUrl} from './auth-ui-form.mjs'
import {isInAppBrowser, isGoogleWebViewBlocked} from './analytics-client.mjs'

test('isInAppBrowser detects l.threads.com, l.instagram.com, iOS WKWebView, and social WebViews without false-flagging desktop browsers', () => {
  const safariIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  const wkWebViewIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
  const desktopChrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
  const androidChrome = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'

  assert.equal(isInAppBrowser(safariIos, 'https://l.threads.com/'), true)
  assert.equal(isInAppBrowser(safariIos, 'https://l.threads.net/'), true)
  assert.equal(isInAppBrowser(safariIos, 'https://l.instagram.com/'), true)
  assert.equal(isInAppBrowser(androidChrome, 'https://l.threads.com/'), true)
  assert.equal(isInAppBrowser(androidChrome, 'https://lm.facebook.com/'), true)
  assert.equal(isInAppBrowser(wkWebViewIos, ''), true)
  assert.equal(isGoogleWebViewBlocked(wkWebViewIos), true)

  // Standard browsers without in-app referrers stay normal
  assert.equal(isInAppBrowser(safariIos, ''), false)
  assert.equal(isInAppBrowser(safariIos, 'https://google.com/'), false)
  assert.equal(isInAppBrowser(desktopChrome, 'https://l.threads.com/'), false)
  assert.equal(isGoogleWebViewBlocked(safariIos), false)
  assert.equal(isGoogleWebViewBlocked(desktopChrome), false)
})

test('mountLogin prioritizes 1-tap Guest in IAB, Google-first with collapsed Passkey when WebAuthn is unsupported, and preserves utm_source=room_invite', () => {
  function makeNode(tag) {
    return {
      tagName: tag.toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      hidden: false,
      disabled: false,
      attributes: {},
      children: [],
      style: {},
      append(...kids) { this.children.push(...kids) },
      prepend(...kids) { this.children.unshift(...kids) },
      replaceChildren(...kids) { this.children = [...kids] },
      setAttribute(k, v) { this.attributes[k] = String(v) },
      removeAttribute(k) { delete this.attributes[k] },
      focus() {},
      querySelector() { return null },
      querySelectorAll() { return [] }
    }
  }
  const collectIds = node => {
    const out = []
    if (node?.id) out.push(node.id)
    for (const c of node?.children || []) out.push(...collectIds(c))
    return out
  }
  const findById = (node, id) => {
    if (node?.id === id) return node
    for (const c of node?.children || []) {
      const hit = findById(c, id)
      if (hit) return hit
    }
    return null
  }
  const prevDoc = globalThis.document
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const prevLoc = globalThis.location
  globalThis.document = {createElement: makeNode, createElementNS: (_ns, tag) => makeNode(tag), referrer: ''}
  globalThis.location = {
    protocol: 'https:',
    origin: 'https://sd-gundam-studio.tomtang3.ai',
    search: '?utm_source=room_invite',
    hash: '#room=fw-f-0123456789abcdef0123456789abcdef'
  }
  const en = a => a

  try {
    assert.equal(
      playShareUrl(globalThis.location),
      'https://sd-gundam-studio.tomtang3.ai/play?utm_source=room_invite#room=fw-f-0123456789abcdef0123456789abcdef'
    )

    // 1. Threads/Instagram IAB -> 1-tap Guest hero CTA first, above Google and banner
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Barcelona 330.0.0.0'}
    })
    const iabBody = makeNode('div')
    iabBody.parentElement = makeNode('div')
    mountLogin(iabBody, en, {
      heading() {}, reason: 'Host friend room', name: 'Pilot 1001', passkeysSupported: false,
      googleEnabled: true, onGuest: async () => {}, onGoogle() {}, onSolo() {}, onToast() {}, run: async () => ''
    })
    const iabIds = collectIds(iabBody)
    assert.ok(iabIds.indexOf('guestPlay') < iabIds.indexOf('googleSignIn'), 'Guest CTA must be #1 in IAB')
    assert.ok(iabIds.indexOf('googleSignIn') < iabIds.indexOf('inAppAuthBanner'), 'Google stays above banner')
    assert.equal(findById(iabBody, 'guestPlay').className, 'primary')
    assert.ok(iabIds.includes('inAppPasskeyFallback'))

    // 2. Standard browser with unsupported WebAuthn -> Google 1-tap first, Guest second, Passkey collapsed
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}
    })
    const noPkBody = makeNode('div')
    noPkBody.parentElement = makeNode('div')
    mountLogin(noPkBody, en, {
      heading() {}, reason: 'Join online', name: 'Pilot 1001', passkeysSupported: false,
      googleEnabled: true, guestName: 'Guest 4821',
      onGuest: async () => {}, onGoogle() {}, onSolo() {}, onToast() {}, run: async () => ''
    })
    const noPkIds = collectIds(noPkBody)
    assert.equal(noPkIds.indexOf('inAppAuthBanner'), -1)
    assert.ok(noPkIds.includes('guestClaimBanner'), 'Guest pilot sees permanent account claim notice')
    assert.ok(noPkIds.indexOf('googleSignIn') < noPkIds.indexOf('guestPlay'), 'Google must be #1 when WebAuthn unsupported')
    assert.ok(noPkIds.indexOf('guestPlay') < noPkIds.indexOf('unsupportedPasskeyDetails'), 'Unsupported Passkey must collapse cleanly')
    assert.match(findById(noPkBody, 'googleSignIn').className, /auth-google-primary/)
  } finally {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
    if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav)
    else delete globalThis.navigator
    if (prevLoc === undefined) delete globalThis.location
    else globalThis.location = prevLoc
  }
})

import {isFollow, isPublicRoom, validRoom} from './network-admission.mjs'
import {roomMode} from './battle-modes.mjs'
import {getInvitation} from './options.mjs'

export const INVITE_UTM_SOURCE = 'room_invite'
const INVITE_LANDED_KEY = 'pilotInviteLanded'
const PUBLIC_MODES = new Set(['flight', 'pvp', 'deck', 'relay', 'clash', 'quick'])

export function normalizeInviteMode(mode) {
  if (mode === true || mode === 'relay') return 'relay'
  if (mode === false || mode === 'deck' || mode === 'quick') return 'deck'
  if (mode === 'pvp' || mode === 'flight' || mode === 'clash') return mode
  return 'flight'
}

export function resolveShareTarget({room = '', followCode = null, mode = null} = {}) {
  if (room && !isPublicRoom(room) && validRoom(room)) {
    const kind = isFollow(room) ? 'follow' : 'friend'
    return {
      target: room,
      kind,
      mode: normalizeInviteMode(roomMode(room)),
      privateRoom: kind === 'friend'
    }
  }
  if (isFollow(followCode)) {
    return {
      target: followCode,
      kind: 'follow',
      mode: normalizeInviteMode(roomMode(followCode)),
      privateRoom: false
    }
  }
  if (room && isPublicRoom(room)) {
    return {
      target: null,
      kind: 'public_mode',
      mode: normalizeInviteMode(roomMode(room)),
      privateRoom: false
    }
  }
  if (mode !== null && mode !== undefined) {
    return {
      target: null,
      kind: 'public_mode',
      mode: normalizeInviteMode(mode),
      privateRoom: false
    }
  }
  return null
}

// Always carry utm_source=room_invite for K-factor attribution while keeping
// private room codes in the fragment so room IDs stay out of HTTP logs & caches.
export function buildInviteUrl({room = '', followCode = null, mode = null, origin} = {}) {
  const base = origin || (typeof location !== 'undefined' ? location.origin : 'https://sd-gundam-studio.tomtang3.ai')
  const info = resolveShareTarget({room, followCode, mode})
  const url = new URL('/play', base)
  url.searchParams.set('utm_source', INVITE_UTM_SOURCE)
  if (info?.target) {
    url.hash = new URLSearchParams({room: info.target}).toString()
  } else if (info?.mode) {
    url.searchParams.set('mode', info.mode)
  }
  return url.href
}

export function parseInviteLanding(href) {
  try {
    const link = new URL(href)
    const room = getInvitation(href)
    const hashParams = new URLSearchParams(link.hash.slice(1))
    const rawUtm = link.searchParams.get('utm_source') || hashParams.get('utm_source') || ''
    const utmSource = rawUtm.trim().toLowerCase()
    const hasUtm = utmSource === INVITE_UTM_SOURCE
    const rawMode = (link.searchParams.get('mode') || '').trim().toLowerCase()
    const modeParam = PUBLIC_MODES.has(rawMode) ? (rawMode === 'quick' ? 'deck' : rawMode) : null
    const isInvite = Boolean(room) || hasUtm
    const kind = room
      ? (isFollow(room) ? 'follow' : 'friend')
      : (hasUtm ? 'public_mode' : null)
    const mode = room
      ? normalizeInviteMode(roomMode(room))
      : (modeParam ? normalizeInviteMode(modeParam) : null)
    return {
      room,
      modeParam,
      mode,
      utmSource,
      hasUtm,
      isInvite,
      kind,
      privateRoom: kind === 'friend'
    }
  } catch {
    return {
      room: null,
      modeParam: null,
      mode: null,
      utmSource: '',
      hasUtm: false,
      isInvite: false,
      kind: null,
      privateRoom: false
    }
  }
}

export function trackInviteLandedOnce(landing, analytics, fallbackMode = 'flight', storage) {
  if (!landing?.isInvite || !analytics?.track) return false
  const mode = normalizeInviteMode(landing.mode || fallbackMode)
  const kind = landing.kind || 'public_mode'
  const source = landing.hasUtm ? INVITE_UTM_SOURCE : 'direct_room'
  // Deduplicate per tab session without storing or emitting raw room codes.
  const marker = `${kind}:${mode}:${source}:${landing.room ? 'r' : 'm'}`
  const store = storage ?? (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
  try {
    if (store?.getItem?.(INVITE_LANDED_KEY) === marker) return false
    store?.setItem?.(INVITE_LANDED_KEY, marker)
  } catch {}
  analytics.track('invite_landed', {
    mode,
    invite_kind: kind,
    source,
    private_room: !!landing.privateRoom,
    ...(landing.hasUtm && {utm_source: INVITE_UTM_SOURCE})
  })
  analytics.flush?.()
  return true
}

export function canNativeShare(nav = globalThis.navigator, mm = globalThis.matchMedia) {
  if (!nav || typeof nav.share !== 'function') return false
  try {
    return !!mm?.('(pointer: coarse)')?.matches || (nav.maxTouchPoints || 0) > 0
  } catch {
    return false
  }
}

async function writeClipboard(text, selectNode) {
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return {ok: true, selected: false}
    }
  } catch {}
  let ok = false
  let selected = false
  if (selectNode && typeof document !== 'undefined' && typeof getSelection === 'function') {
    try {
      const range = document.createRange()
      const sel = getSelection()
      range.selectNodeContents(selectNode)
      sel.removeAllRanges()
      sel.addRange(range)
      selected = true
      ok = document.execCommand?.('copy') || false
    } catch {}
  }
  if (!ok && typeof document !== 'undefined' && document.body) {
    const prevFocus = document.activeElement
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'
    document.body.append(ta)
    try {
      ta.select()
      ta.setSelectionRange?.(0, text.length)
      ok = document.execCommand?.('copy') || false
    } catch {} finally {
      ta.remove()
      prevFocus?.focus?.({preventScroll: true})
    }
  }
  return {ok, selected}
}

export async function shareOrCopyInvite({
  room = '',
  followCode = null,
  mode = null,
  source = 'hud',
  useNativeShare = false,
  button = null,
  selectNode = null,
  onToast,
  t = en => en,
  analytics = null,
  origin
} = {}) {
  const info = resolveShareTarget({room, followCode, mode})
  if (!info) return {ok: false, url: ''}
  const url = buildInviteUrl({room, followCode, mode: info.mode, origin})
  const props = {
    mode: info.mode,
    invite_kind: info.kind,
    source,
    private_room: info.privateRoom,
    utm_source: INVITE_UTM_SOURCE
  }
  button?.setAttribute?.('aria-busy', 'true')
  try {
    if (useNativeShare && typeof navigator?.share === 'function') {
      try {
        await navigator.share({
          title: t('SD Gundam Browser · Victoria Harbour', 'SD 高達維港空戰'),
          text: t('Join my live multiplayer room over Hong Kong!', '入房一齊喺維港上空連線開飛！'),
          url
        })
        analytics?.track?.('invite_copied', {...props, action: 'share'})
        analytics?.flush?.()
        onToast?.(t('Invite shared!', '已分享邀請連結！'), 3200)
        return {ok: true, method: 'share', url}
      } catch (err) {
        if (err?.name === 'AbortError') return {ok: false, aborted: true, method: 'share', url}
        // Fall back cleanly to direct clipboard copy if Web Share fails.
      }
    }
    const {ok, selected} = await writeClipboard(url, selectNode)
    if (ok) {
      analytics?.track?.('invite_copied', {...props, action: 'copy'})
      analytics?.flush?.()
      onToast?.(t('Invite link copied — challenge a friend!', '已複製邀請連結 — 立即約朋友入房！'), 3200)
      return {ok: true, method: 'copy', url}
    }
    onToast?.(selected
      ? t('Link selected — copy to share with a friend.', '已選取連結，請手動複製分享畀朋友。')
      : t('Could not copy — copy from the menu invite link.', '未能自動複製，請喺選單內手動複製邀請連結。'))
    return {ok: false, method: 'copy', url}
  } finally {
    button?.removeAttribute?.('aria-busy')
  }
}

import {canNativeShare, resolveShareTarget, shareOrCopyInvite} from './invite.mjs'
import {radarLayout} from './hud.mjs'

// Live 2026 iOS Liquid Glass 1-click "Copy Invite Link / Challenge Friend" HUD capsule.
export function createRoomInviteHud({root, getRoomMeta, getSafeInsets, onToast, t, analytics}) {
  if (!root) {
    return {sync() {}, copy: async () => ({ok: false}), hide() {}}
  }
  const copyBtn = root.querySelector('#hudInviteCopy')
  const copyLabel = root.querySelector('#hudInviteLabel')
  const shareBtn = root.querySelector('#hudInviteShare')
  const keyBadge = root.querySelector('#hudInviteKey')
  let resetTimer = null
  let copiedFlash = false

  function position() {
    const w = Math.max(1, window.innerWidth || 1280)
    const h = Math.max(1, window.innerHeight || 800)
    const touch = document.documentElement.classList.contains('pilot-touch')
    const pad = Math.round(Math.min(52, Math.max(12, Math.min(h, w) * 0.037)))
    const insets = typeof getSafeInsets === 'function' ? getSafeInsets() : null
    const safeTop = Number.isFinite(insets?.top) ? insets.top : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0)
    const safeRight = Number.isFinite(insets?.right) ? insets.right : 0
    const safeLeft = Number.isFinite(insets?.left) ? insets.left : 0
    if (touch || w < 860) {
      if (h > w && w < 640) {
        root.dataset.placement = 'portrait'
        root.style.top = (Math.max(12, pad) + safeTop + 26) + 'px'
        root.style.left = (Math.max(66, pad + 48) + safeLeft) + 'px'
        root.style.right = ''
        return
      }
      root.dataset.placement = 'compact'
      root.style.top = (Math.max(44, pad + 28) + safeTop) + 'px'
      root.style.left = ''
      root.style.right = ''
      return
    }
    const {rX, radius} = radarLayout(w, h, pad, safeTop, false, true, null, safeRight)
    const radarLeft = rX - radius
    const rightOffset = Math.max(pad + safeRight, Math.round(w - radarLeft + 12))
    root.dataset.placement = 'desktop'
    root.style.top = (pad + safeTop) + 'px'
    root.style.left = ''
    root.style.right = rightOffset + 'px'
  }

  function renderLabels() {
    const touch = document.documentElement.classList.contains('pilot-touch') || window.innerWidth < 860
    const showNativeShare = canNativeShare()
    if (copyLabel) {
      copyLabel.textContent = copiedFlash
        ? t('Copied!', '已複製！')
        : touch
          ? t('Invite', '邀請朋友')
          : t('Challenge Friend', '邀請朋友')
    }
    if (copyBtn) {
      copyBtn.classList.toggle('is-copied', copiedFlash)
      copyBtn.setAttribute('aria-label', t('Copy invite link to challenge a friend', '複製房間邀請連結約朋友入房'))
    }
    if (keyBadge) keyBadge.hidden = touch
    if (shareBtn) {
      shareBtn.hidden = !showNativeShare
      shareBtn.setAttribute('aria-label', t('Share invite link', '分享房間邀請連結'))
    }
  }

  async function trigger(source = 'hud', useNativeShare = false) {
    const meta = getRoomMeta?.()
    if (!meta?.online) return {ok: false}
    const target = resolveShareTarget({room: meta.room, followCode: meta.followCode})
    if (!target) return {ok: false}
    const res = await shareOrCopyInvite({
      room: meta.room,
      followCode: meta.followCode,
      source,
      useNativeShare,
      button: useNativeShare ? shareBtn : copyBtn,
      onToast,
      t,
      analytics
    })
    if (res.ok) {
      copiedFlash = true
      renderLabels()
      clearTimeout(resetTimer)
      resetTimer = setTimeout(() => {
        copiedFlash = false
        renderLabels()
      }, 3200)
    }
    return res
  }

  if (copyBtn) copyBtn.onclick = e => {
    e.stopPropagation()
    trigger('hud', false)
  }
  if (shareBtn) shareBtn.onclick = e => {
    e.stopPropagation()
    trigger('hud', true)
  }
  root.addEventListener('pointerdown', e => e.stopPropagation())
  root.addEventListener('mousedown', e => e.stopPropagation())

  function sync({visible = false} = {}) {
    const meta = visible ? getRoomMeta?.() : null
    const canShow = Boolean(visible && meta?.online && resolveShareTarget({room: meta.room, followCode: meta.followCode}))
    root.hidden = !canShow
    if (!canShow) return
    position()
    renderLabels()
  }

  function hide() {
    clearTimeout(resetTimer)
    copiedFlash = false
    root.hidden = true
  }

  return {sync, copy: (source = 'hud') => trigger(source, false), share: (source = 'hud') => trigger(source, true), hide}
}

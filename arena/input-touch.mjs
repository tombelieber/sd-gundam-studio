import styles from './input-touch.css'
import {banks, stick} from './input-state.mjs'
import {normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'
import {createIosProMotionController, EXCLUDED_TOUCH_SELECTORS} from './ios-promotion.mjs'

const icons = {
  menu: ['Menu', 'M8 5v14M16 5v14'],
  score: ['Scoreboard', 'M4 18V9h4v9zm6 0V4h4v14zm6 0v-6h4v6z'],
  cycle: ['Cockpit view', 'M3 15v-3a9 9 0 0 1 18 0v3M7 13l5-3 5 3M5 16l7 4 7-4M12 10V3'],
  lens: ['External camera', 'M3 8h4l2-3h6l2 3h4v11H3zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'],
  ping: ['Ping', 'M12 21S5 13 5 9a7 7 0 0 1 14 0c0 4-7 12-7 12ZM14 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0'],
  lock: ['Alt fire / Scope', 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0'],
  fire: ['Attack', 'M8 4A9 9 0 0 0 4 8m0 8a9 9 0 0 0 4 4m8 0a9 9 0 0 0 4-4m0-8a9 9 0 0 0-4-4M12 2v6m0 8v6M2 12h6m8 0h6M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0'],
  boost: ['Boost', 'm4 18 6-6-6-6m8 12 6-6-6-6'],
  jump: ['Jump or climb', 'm4 14 8-8 8 8M12 7v13'],
  dive: ['Dive', 'm4 10 8 8 8-8M12 17V4'],
  guard: ['Guard', 'm12 3 8 3v6q0 5-8 10-8-5-8-10V6Zm-4 9 3 3 5-6'],
  shield: ['Passive shield', 'M12 2.5 19 6v5.5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6ZM8.5 12h7'],
  cover: ['Guard side', 'M4 8V4h16v4M5 18l7 4 7-4'],
  stow: ['Holster or draw', 'm4 3 6 6-3 3-6-6m19-3-6 6 3 3 6-6M5 15v5h14v-5M12 5v10m-3-3 3 3 3-3'],
  bank: ['Toggle Wings of Light mode', 'M2 14 9 7l3 5 3-5 7 7-7 2-3 4-3-4Z'],
  skill: ['Role skill', 'M13 2 4 14h6l-1 8 9-12h-6Z'],
  ult: ['HiMAT Full Burst', 'm12 2 2 7 7-4-4 7 5 4-8-1-2 7-2-7-8 1 5-4-4-7 7 4Z'],
  1: ['Dual blades', 'm7 14 10-10 4-1-1 4-10 10m-5-5 7 7m-4-3-5 5M9 12 4 7 3 3l4 1 5 5m3 3 3 3m-6 4 7-7m-3 4 5 5'],
  2: ['Twin rifles', 'M3 6h12v3H8l-1 3H4l1-3H3ZM8 4h4m3 4h7M3 15h12v3H8l-1 3H4l1-3H3ZM8 13h4m3 4h7'],
  3: ['DRAGOONs', 'm3 4 6 5 2 10-6-6Zm18 0-6 5-2 10 6-6ZM12 3v5'],
  5: ['Linked rifle', 'M2 10h13v4H7l-2 5H2l2-5H2zM7 7h5m-2 0v3m5 2h7m-2-2v4'],
  6: ['DRAGOONs', 'm3 4 6 5 2 10-6-6Zm18 0-6 5-2 10 6-6ZM12 3v5'],
  7: ['Railguns', 'M3 6h8v4H3Zm0 8h8v4H3Zm8-6h10m-10 8h10'],
  8: ['Core cannon', 'm3 7 4 5-4 5m18-10-4 5 4 5m-9-13 5 8-5 8-5-8zm-1 8h2']
}

const chinese = {
  menu: '選單', score: '戰績', cycle: '駕駛艙', lens: '外部視角', ping: '標記',
  guard: '防禦', shield: '被動光束盾', cover: '切換盾牌方向', stow: '收槍或拔槍',
  bank: '切換光之翼型態', skill: '角色技能', ult: '全彈齊射',
  lock: '副武器 / 開鏡', fire: '攻擊', boost: '推進', jump: '跳躍或上升', dive: '下降',
  1: '雙刀', 2: '雙槍', 3: '龍騎兵', 5: '合體長槍', 6: '龍騎兵', 7: '腰部雙炮', 8: '胸炮'
}

function button(id) {
  const [name, d] = icons[id]
  const tag = id === 'cycle' ? '3P'
    : id === 'shield' ? 'ON'
    : id === 'lock' ? 'ALT'
    : id === 'skill' ? 'F'
    : id === 'ult' ? 'Q'
    : id === 'bank' ? 'R'
    : (+id || (id === 'cover' ? ' ' : ''))
  return `<button type="button" tabindex="-1" data-action="${id}" aria-label="${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${tag ? '<span>' + tag + '</span>' : ''}</button>`
}

export function touchControls(initialCanvas, state, signal, {onScoreToggle, onScopeZoom, onScopeZoomSet, getTouchSlowdown, onIosLookDelta, ios120Setting, iosPromotionOptions} = {}) {
  let canvas = initialCanvas
  const hud = document.createElement('div')
  hud.className = 'pilot-controls'
  hud.hidden = true
  hud.innerHTML = `<style>${styles}</style>
    <div class="pilot-tools">${['menu', 'score', 'cycle', 'lens', 'ping'].map(button).join('')}</div>
    <div class="pilot-weapons">${['bank', 1, 2, 3].map(button).join('')}</div>
    <div class="pilot-defense">${['guard', 'shield', 'cover', 'stow'].map(button).join('')}</div>
    <div class="pilot-scope-zoom" hidden aria-label="Scope zoom">${[3, 2, 1, 0].map(i => `<button type="button" tabindex="-1" data-zoom="${i}" aria-pressed="${i === 0}">${[2, 4, 8, 16][i]}×</button>`).join('')}</div>
    <div class="pilot-stick" aria-label="Move"><i></i></div>
    <div class="pilot-actions">${['ult', 'skill', 'lock', 'boost', 'jump', 'dive', 'fire'].map(button).join('')}</div>`
  document.body.append(hud)
  const stickZone = hud.querySelector('.pilot-stick')
  const thumb = stickZone.firstElementChild
  const rawZoomRail = hud.querySelector('.pilot-scope-zoom')
  const zoomRail = rawZoomRail && rawZoomRail !== hud ? rawZoomRail : null
  const zoomBtns = zoomRail?.querySelectorAll ? [...zoomRail.querySelectorAll('button[data-zoom]')] : []
  const keys = Object.fromEntries([...hud.querySelectorAll('button')].filter(el => el?.dataset?.action).map(el => [el.dataset.action, el]))
  let waiting = false
  const iosPromotion = createIosProMotionController({
    ...iosPromotionOptions,
    useLookOverlay: false,
    setting: ios120Setting ?? 'auto',
    getExcludedRects: () => {
      if (hud.hidden || typeof hud.querySelectorAll !== 'function') return []
      const rects = []
      for (const sel of EXCLUDED_TOUCH_SELECTORS) {
        for (const el of hud.querySelectorAll(sel)) {
          const r = el?.getBoundingClientRect?.()
          if (r && r.width > 0 && r.height > 0) rects.push(r)
        }
      }
      return rects
    },
    onLookDelta: (dx, dy, dt) => {
      if (hud.hidden || waiting) return
      onIosLookDelta?.(dx, dy, dt)
    }
  })
  const pointers = new Map()
  let stickId, selected, bank, cover, stow, shieldOn, dragoonMode, twinSalvoMode, curLang = 'en'
  let viewCockpit = false, viewScoped = false, viewZoomIndex = 0, pinchDist = 0
  let appliedCockpit = null, appliedScoped = null, appliedZoomIndex = -1, appliedZoomHidden = null
  let ultPct = -1, skillCd = -1, overdriveOn = null
  let pendingUlt = 0, pendingSkill = 0, pendingOd = false
  function zoomAtClient(clientX, clientY) {
    const rect = zoomRail.getBoundingClientRect()
    if (!rect.width || !rect.height) return -1
    const ratio = rect.width > rect.height
      ? (clientX - rect.left) / rect.width
      : 1 - (clientY - rect.top) / rect.height
    return Math.max(0, Math.min(3, Math.floor(ratio * 4)))
  }
  function canvasPointers() {
    const list = []
    for (const p of pointers.values()) if (p.el === canvas) list.push(p)
    return list
  }
  function applyZoomIndex(idx) {
    if (idx < 0 || idx > 3) return
    onScopeZoomSet?.(idx)
    if (idx !== viewZoomIndex) setViewState({cockpit: viewCockpit, scoped: viewScoped, zoomIndex: idx})
  }
  function setViewState({cockpit = false, scoped = false, zoomIndex = 0} = {}) {
    viewCockpit = !!cockpit
    viewScoped = !!scoped
    viewZoomIndex = Math.max(0, Math.min(3, Math.round(zoomIndex || 0)))
    const wantZoomHidden = !viewScoped || waiting || hud.hidden
    if (
      appliedCockpit === viewCockpit &&
      appliedScoped === viewScoped &&
      appliedZoomIndex === viewZoomIndex &&
      appliedZoomHidden === wantZoomHidden
    ) return
    const cycleBtn = keys.cycle
    if (cycleBtn && appliedCockpit !== viewCockpit) {
      cycleBtn.setAttribute('aria-pressed', String(viewCockpit))
      const badge = cycleBtn.querySelector('span')
      if (badge) badge.textContent = viewCockpit ? '1P' : '3P'
    }
    if (zoomRail) {
      if (appliedZoomHidden !== wantZoomHidden) zoomRail.hidden = wantZoomHidden
      if (appliedZoomIndex !== viewZoomIndex) {
        for (const btn of zoomBtns) {
          btn.setAttribute('aria-pressed', String(Number(btn.dataset.zoom) === viewZoomIndex))
        }
      }
    }
    appliedCockpit = viewCockpit
    appliedScoped = viewScoped
    appliedZoomIndex = viewZoomIndex
    appliedZoomHidden = wantZoomHidden
  }
  function setCombatState({ult = 0, skill = 0, overdrive = false} = {}) {
    pendingUlt = ult
    pendingSkill = skill
    pendingOd = overdrive
    if (hud.hidden) return
    const nextUlt = Math.max(0, Math.min(100, Math.floor(ult || 0)))
    const nextSkill = Math.max(0, Math.ceil(skill || 0))
    const nextOd = Boolean(overdrive)
    if (nextUlt !== ultPct && keys.ult) {
      ultPct = nextUlt
      const ready = ultPct >= 100
      keys.ult.classList.toggle('is-ready', ready)
      keys.ult.setAttribute('aria-pressed', String(ready))
      const span = keys.ult.querySelector('span')
      if (span) span.textContent = ready ? 'ULT' : ultPct + '%'
    }
    if ((nextSkill !== skillCd || nextOd !== overdriveOn) && keys.skill) {
      skillCd = nextSkill
      overdriveOn = nextOd
      keys.skill.classList.toggle('is-cooling', skillCd > 0)
      keys.skill.classList.toggle('is-active', overdriveOn)
      const span = keys.skill.querySelector('span')
      if (span) span.textContent = overdriveOn ? 'ON' : skillCd > 0 ? skillCd + 's' : 'F'
    }
  }
  function toggle(name, active) {
    state.action(name + '-switch', name, active)
    keys[name]?.setAttribute('aria-pressed', String(active))
  }
  function joystick(p, x, y) {
    const dx = (x - p.x) / p.radius, dz = (p.y - y) / p.radius
    const [mx, mz] = stick(dx, dz, .09)
    const boost = Math.hypot(dx, dz) > 1.5
    state.move(mx, mz, boost)
    stickZone.classList.toggle('lit', boost)
    thumb.style.transform = `translate(${mx * p.radius}px, ${-mz * p.radius}px)`
  }
  function press(p) {
    const {el, name, id} = p
    if (name === 'guard') {
      toggle(name, el.getAttribute('aria-pressed') !== 'true')
    } else if (name === 'lock') {
      if (state.weapon === 6) {
        el.classList.add('lit')
        state.action(id, 'dragoon', true)
        state.action(id, 'dragoon', false)
      } else if (state.weapon === 2) {
        el.classList.add('lit')
        state.action(id, 'twinMode', true)
        state.action(id, 'twinMode', false)
      } else if (state.weapon === 1) {
        p.dashSlash = true
        el.classList.add('lit')
        state.action(id + '-b', 'boost', true)
        state.action(id, 'fire', true)
      } else {
        toggle(name, el.getAttribute('aria-pressed') !== 'true')
      }
    } else if (name === 'score') {
      if (onScoreToggle) {
        onScoreToggle()
      } else {
        toggle(name, el.getAttribute('aria-pressed') !== 'true')
      }
    } else if (Number.isInteger(name) && name >= 1 && name <= 3) {
      // CoD Mobile / PUBG Mobile ergonomics: tap unselected slot to switch;
      // tap an ALREADY-selected slot to quick-fire immediately!
      const slotWeapon = banks[state.bank]?.[name - 1]
      el.classList.add('lit')
      if (slotWeapon != null && slotWeapon === state.weapon) {
        p.quickFire = true
        state.action(id, 'fire', true)
      } else {
        state.action(id, name, true)
      }
    } else {
      if (name === 'stow') toggle('guard', false)
      el.classList.add('lit')
      state.action(id, name, true)
    }
  }
  function release(p) {
    const {el, name, id} = p
    if (!name || name === 'guard' || name === 'score') return
    if (p.dashSlash) {
      state.action(id, 'fire', false)
      state.action(id + '-b', 'boost', false)
      p.dashSlash = false
      el.classList.remove('lit')
      return
    }
    if (name === 'lock') {
      el.classList.remove('lit')
      return
    }
    if (p.quickFire) {
      state.action(id, 'fire', false)
      p.quickFire = false
    } else {
      state.action(id, name, false)
    }
    el.classList.remove('lit')
  }
  function isWaitAllowed(name) {
    return name === 'menu' || name === 'score'
  }

  function redeploy(value) {
    const next = Boolean(value) && !hud.hidden
    if (next === waiting) return
    waiting = next
    hud.classList.toggle('pilot-wait', waiting)
    iosPromotion.setActive({ paused: waiting })
    if (!waiting) {
      if (zoomRail) zoomRail.hidden = !viewScoped || hud.hidden
      return
    }
    if (zoomRail) zoomRail.hidden = true

    for (const [pointerId, entry] of pointers) {
      if (!isWaitAllowed(entry.name)) {
        up({ pointerId })
      }
    }
    toggle('guard', false)
    toggle('lock', false)
  }
  function down(e) {
    if (hud.hidden || (e.currentTarget === canvas && e.pointerType === 'mouse') || pointers.has(e.pointerId)) return
    const zoomHit = zoomRail && e.target?.closest?.('.pilot-scope-zoom') === zoomRail
    if (zoomHit) {
      if (waiting) return
      e.preventDefault()
      const p = {el: zoomRail, x: e.clientX, y: e.clientY, name: 'zoom', id: 'touch' + e.pointerId}
      pointers.set(e.pointerId, p)
      zoomRail.setPointerCapture?.(e.pointerId)
      const directBtn = e.target.closest('button[data-zoom]')
      applyZoomIndex(directBtn ? Number(directBtn.dataset.zoom) : zoomAtClient(e.clientX, e.clientY))
      return
    }
    const el = e.target.closest('button,.pilot-stick') || canvas
    const name = el.dataset.action
    if (waiting && !isWaitAllowed(name)) return
    const p = {el, x: e.clientX, y: e.clientY, name: Number(name) || name, id: 'touch' + e.pointerId}
    if (el === stickZone) {
      if (stickId !== undefined) return
      stickId = e.pointerId
      const rect = el.getBoundingClientRect()
      p.x = rect.left + rect.width / 2
      p.y = rect.top + rect.height / 2
      p.radius = rect.width * .34
      joystick(p, e.clientX, e.clientY)
    }
    e.preventDefault()
    pointers.set(e.pointerId, p)
    el.setPointerCapture?.(e.pointerId)
    if (el === canvas) {
      const cp = canvasPointers()
      if (cp.length === 2) pinchDist = Math.hypot(cp[0].x - cp[1].x, cp[0].y - cp[1].y)
    }
    if (name) press(p)
  }
  function move(e) {
    const p = pointers.get(e.pointerId)
    if (!p) return
    if (p.el === zoomRail) {
      applyZoomIndex(zoomAtClient(e.clientX, e.clientY))
      return
    }
    if (p.el === stickZone) joystick(p, e.clientX, e.clientY)
    else if (p.el === canvas || p.name === 'fire' || p.quickFire) {
      if (p.el === canvas && viewScoped) {
        const cp = canvasPointers()
        if (cp.length >= 2) {
          p.x = e.clientX
          p.y = e.clientY
          const d = Math.hypot(cp[0].x - cp[1].x, cp[0].y - cp[1].y)
          if (pinchDist > 12 && d > 12) {
            if (d / pinchDist >= 1.24) {
              onScopeZoom?.(1)
              pinchDist = d
            } else if (d / pinchDist <= 0.80) {
              onScopeZoom?.(-1)
              pinchDist = d
            }
          } else if (d > 12) {
            pinchDist = d
          }
          return
        }
      }
      // Subtle close-proximity mobile aim assist slowdown (never touches PC mouse!).
      const rawSlow = getTouchSlowdown?.()
      const slowdown = Number.isFinite(rawSlow) ? Math.max(.45, Math.min(1, rawSlow)) : 1
      state.aimAssist = slowdown < 0.99
      const speed = (3.4 / Math.min(920, Math.max(340, innerWidth * .82))) * slowdown
      state.turn((e.clientX - p.x) * speed, (p.y - e.clientY) * speed)
      p.x = e.clientX
      p.y = e.clientY
    }
  }
  function up(e) {
    const p = pointers.get(e.pointerId)
    if (!p) return
    pointers.delete(e.pointerId)
    if (p.el === zoomRail) return
    if (p.el === canvas) {
      const cp = canvasPointers()
      if (cp.length < 2) pinchDist = 0
      else pinchDist = Math.hypot(cp[0].x - cp[1].x, cp[0].y - cp[1].y)
    }
    if (p.el === stickZone) {
      stickId = undefined
      joystick(p, p.x, p.y)
    } else {
      release(p)
      let draggingLook = false
      for (const other of pointers.values()) {
        if (other.el === canvas || other.name === 'fire' || other.quickFire) { draggingLook = true; break }
      }
      if (!draggingLook) state.aimAssist = false
    }
  }
  function bindCanvasListeners(target) {
    if (!target) return
    target.addEventListener('pointerdown', down, {signal, passive: false})
    target.addEventListener('pointermove', move, {signal})
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      target.addEventListener(type, up, {signal})
    }
  }
  function unbindCanvasListeners(target) {
    if (!target) return
    try {
      target.removeEventListener('pointerdown', down)
      target.removeEventListener('pointermove', move)
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        target.removeEventListener(type, up)
      }
    } catch {}
  }
  function rebindCanvas(nextCanvas) {
    if (!nextCanvas || nextCanvas === canvas) return
    for (const [pointerId, p] of pointers) {
      if (p.el === canvas) up({pointerId})
    }
    unbindCanvasListeners(canvas)
    canvas = nextCanvas
    bindCanvasListeners(canvas)
  }
  bindCanvasListeners(canvas)
  bindCanvasListeners(hud)
  // Voice and switch controls can activate a button without pointer events.
  hud.addEventListener('click', e => {
    if (hud.hidden || e.detail || e.pointerType) return
    const el = e.target.closest('button')
    if (!el) return
    if (el.dataset.zoom !== undefined) {
      if (waiting) return
      applyZoomIndex(Number(el.dataset.zoom))
      return
    }
    const key = el.dataset.action
    if (waiting && !isWaitAllowed(key)) return
    if (key === 'score') {
      if (onScoreToggle) return onScoreToggle()
      return toggle(key, el.getAttribute('aria-pressed') !== 'true')
    }
    const p = {el, name: Number(key) || key, id: 'activate'}
    press(p)
    release(p)
  }, {signal})
  hud.addEventListener('touchstart', e => {
    if (!hud.hidden) e.preventDefault()
  }, {signal, passive: false})
  for (const type of ['contextmenu', 'selectstart', 'dragstart']) {
    hud.addEventListener(type, e => e.preventDefault(), {signal})
  }
  const coarse = matchMedia('(any-pointer: coarse), (pointer: coarse)')
  function tr(en, zhText) {
    return translate(en, zhText, curLang)
  }
  function altLabelFor(weapon) {
    if (weapon === 5) return tr('SCOPE', '開鏡')
    if (weapon === 1) return tr('DASH', '突斬')
    if (weapon === 2) return state.twinSalvoMode ? tr('SALVO', '齊射') : tr('RAPID', '連射')
    if (weapon === 6) return state.dragoonMode ? tr('SWARM', '包圍') : tr('ABOVE', '空中')
    return tr('LOCK', '自瞄')
  }
  function sync() {
    if (hud.hidden) return
    if (cover !== state.cover) {
      cover = state.cover
      const side = tr(['', 'L', 'R', 'LR'], ['', '左', '右', '雙'])[cover]
      const coverSpan = keys.cover?.querySelector?.('span')
      if (coverSpan) coverSpan.textContent = side
      keys.cover?.setAttribute('aria-label', tr(icons.cover[0], chinese.cover) + ' · ' + side)
    }
    const nextShield = Boolean(state.passiveShield)
    if (shieldOn !== nextShield) {
      shieldOn = nextShield
      if (keys.shield) {
        keys.shield.setAttribute('aria-pressed', String(shieldOn))
        const badge = keys.shield.querySelector?.('span')
        if (badge) badge.textContent = shieldOn ? tr('ON', '開') : tr('OFF', '關')
        keys.shield.setAttribute('aria-label', tr(icons.shield[0], chinese.shield) + ' · ' + (shieldOn ? tr('ON', '開') : tr('OFF', '關')))
      }
    }
    if (stow !== state.stow) {
      stow = state.stow
      keys.stow?.setAttribute('aria-pressed', String(stow))
    }
    const modeChanged = dragoonMode !== state.dragoonMode || twinSalvoMode !== state.twinSalvoMode
    if (modeChanged) {
      dragoonMode = state.dragoonMode
      twinSalvoMode = state.twinSalvoMode
    }
    if (selected === state.weapon && bank === state.bank && !modeChanged) return
    selected = state.weapon
    bank = state.bank
    if (keys.bank) {
      const wol = bank === 1
      keys.bank.setAttribute('aria-pressed', String(wol))
      keys.bank.classList.toggle('is-wol', wol)
      const span = keys.bank.querySelector('span')
      if (span) span.textContent = wol ? tr('WOL', '翼') : 'R'
      keys.bank.setAttribute('aria-label', tr(icons.bank[0], chinese.bank) + ' · ' + (wol ? tr('Wings of Light', '光之翼') : tr('Heavy', '遠程')))
    }
    if (keys.lock) {
      const span = keys.lock.querySelector('span')
      if (span) span.textContent = altLabelFor(selected)
      if (selected === 6) keys.lock.setAttribute('aria-pressed', String(Boolean(state.dragoonMode)))
      else if (selected === 2) keys.lock.setAttribute('aria-pressed', String(Boolean(state.twinSalvoMode)))
      else if (selected === 1) keys.lock.setAttribute('aria-pressed', 'false')
    }
    banks[bank].forEach((id, index) => {
      const btn = keys[index + 1]
      if (!btn) return
      btn.dataset.weapon = id
      btn.querySelector('path')?.setAttribute('d', icons[id][1])
      btn.setAttribute('aria-label', (index + 1) + ' · ' + tr(icons[id][0], chinese[id]))
      btn.setAttribute('aria-pressed', String(id === selected))
    })
  }
  function clear(keepScore = false) {
    for (const pointerId of pointers.keys()) up({pointerId})
    toggle('lock', false)
    toggle('guard', false)
    if (!keepScore) toggle('score', false)
  }
  function setScoreActive(open) {
    keys.score?.setAttribute('aria-pressed', String(!!open))
  }
  return {
    sync, clear, redeploy, rebindCanvas, setScoreActive, setViewState, setCombatState,
    iosPromotion,
    getIos120State: () => iosPromotion.getState(),
    attachIosLookPort: port => iosPromotion.attachLookPort(port),
    getIosLookPort: () => iosPromotion.getLookPort(),
    setIosActive: opts => iosPromotion.setActive(
      opts && 'paused' in opts ? { ...opts, paused: Boolean(opts.paused) || waiting } : opts
    ),
    show(flight, pvp, online = false) {
      hud.classList.toggle('pilot-pvp', !!pvp)
      hud.classList.toggle('pilot-free', flight)
      hud.classList.toggle('pilot-online', !!online)
      curLang = normalizeLocale(document.documentElement.lang) || 'en'
      bank = cover = shieldOn = selected = dragoonMode = twinSalvoMode = undefined
      for (const btn of hud.querySelectorAll('button[data-action]')) {
        const {action} = btn.dataset
        if (!icons[action]) continue
        const label = action === 'score' && flight && online ? tr('Room', '房間') : tr(icons[action][0], chinese[action])
        btn.setAttribute('aria-label', label)
      }
      zoomRail?.setAttribute('aria-label', tr('Scope zoom', '狙擊鏡倍率'))
      stickZone.setAttribute('aria-label', tr('Move', '移動'))
      hud.hidden = !coarse.matches && !(innerWidth < 768 && navigator.maxTouchPoints)
      appliedCockpit = appliedScoped = appliedZoomHidden = null
      appliedZoomIndex = -1
      setViewState({cockpit: viewCockpit, scoped: viewScoped, zoomIndex: viewZoomIndex})
      setCombatState({ult: pendingUlt, skill: pendingSkill, overdrive: pendingOd})
      sync()
      document.documentElement.classList.toggle('pilot-touch', !hud.hidden)
      iosPromotion.setActive({
        combat: !hud.hidden,
        paused: waiting,
        hidden: typeof document !== 'undefined' && Boolean(document.hidden)
      })
    },
    hide() {
      redeploy(false)
      clear()
      setViewState({cockpit: false, scoped: false, zoomIndex: 0})
      hud.hidden = true
      document.documentElement.classList.remove('pilot-touch')
      iosPromotion.setActive({ combat: false })
    },
    dispose() {
      iosPromotion.dispose()
      hud.remove()
    }
  }
}

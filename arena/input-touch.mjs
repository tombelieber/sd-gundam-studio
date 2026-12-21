import styles from './input-touch.css'
import {banks, stick} from './input-state.mjs'
import {normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'

const icons = {
  menu: ['Menu', 'M8 5v14M16 5v14'],
  score: ['Scoreboard', 'M4 18V9h4v9zm6 0V4h4v14zm6 0v-6h4v6z'],
  cycle: ['Cockpit view', 'M3 15v-3a9 9 0 0 1 18 0v3M7 13l5-3 5 3M5 16l7 4 7-4M12 10V3'],
  lens: ['External camera', 'M3 8h4l2-3h6l2 3h4v11H3zM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0'],
  ping: ['Ping', 'M12 21S5 13 5 9a7 7 0 0 1 14 0c0 4-7 12-7 12ZM14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0'],
  lock: ['Toggle target lock', 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0'],
  fire: ['Attack', 'M8 4A9 9 0 0 0 4 8m0 8a9 9 0 0 0 4 4m8 0a9 9 0 0 0 4-4m0-8a9 9 0 0 0-4-4M12 2v6m0 8v6M2 12h6m8 0h6M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0'],
  boost: ['Boost', 'm4 18 6-6-6-6m8 12 6-6-6-6'],
  jump: ['Jump or climb', 'm4 14 8-8 8 8M12 7v13'],
  dive: ['Dive', 'm4 10 8 8 8-8M12 17V4'],
  guard: ['Guard', 'm12 3 8 3v6q0 5-8 10-8-5-8-10V6Zm-4 9 3 3 5-6'],
  shield: ['Passive shield', 'M12 2.5 19 6v5.5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6ZM8.5 12h7'],
  dragoon: ['DRAGOON mode', 'm3 6 5 4 2 8-5-5Zm18 0-5 4-2 8 5-5ZM12 3v6m-2.5 5 2.5-3 2.5 3'],
  cover: ['Guard side', 'M4 8V4h16v4M5 18l7 4 7-4'],
  stow: ['Holster or draw', 'm4 3 6 6-3 3-6-6m19-3-6 6 3 3 6-6M5 15v5h14v-5M12 5v10m-3-3 3 3 3-3'],
  bank: ['Next bank', 'M3 6l9-4 9 4-9 4Zm0 5 9 4 9-4m-18 5 9 4 9-4'],
  swap: ['Previous weapon', 'M4 8h16l-4-4m4 12H4l4 4'],
  1: ['Dual blades', 'm7 14 10-10 4-1-1 4-10 10m-5-5 7 7m-4-3-5 5M9 12 4 7 3 3l4 1 5 5m3 3 3 3m-6 4 7-7m-3 4 5 5'],
  2: ['Twin rifles', 'M3 6h12v3H8l-1 3H4l1-3H3ZM8 4h4m3 4h7M3 15h12v3H8l-1 3H4l1-3H3ZM8 13h4m3 4h7'],
  3: ['Role skill', 'm12 3 8 4v7l-8 7-8-7V7Zm0 5v7m-3.5-3.5h7'],
  4: ['Full burst', 'm12 2 2 7 7-4-4 7 5 4-8-1-2 7-2-7-8 1 5-4-4-7 7 4Z'],
  5: ['Linked rifle', 'M2 10h13v4H7l-2 5H2l2-5H2zM7 7h5m-2 0v3m5 2h7m-2-2v4'],
  6: ['DRAGOONs', 'm3 4 6 5 2 10-6-6Zm18 0-6 5-2 10 6-6ZM12 3v5'],
  7: ['Railguns', 'M3 6h8v4H3Zm0 8h8v4H3Zm8-6h10m-10 8h10'],
  8: ['Core cannon', 'm3 7 4 5-4 5m18-10-4 5 4 5m-9-13 5 8-5 8-5-8zm-1 8h2'],
  9: ['Right rifle', 'M3 10h13l2 2h4m-18-2L8 6h6v4M7 10l-3 7h4l2-5h5v-2'],
  10: ['Left rifle', 'M21 10H8l-2 2H2m18-2-4-4h-6v4m7 0 3 7h-4l-2-5H9v-2']
}

const chinese = {
  menu: '選單', score: '戰績', cycle: '駕駛艙', lens: '外部視角', ping: '標記',
  guard: '防禦', shield: '被動光束盾', dragoon: '龍騎兵模式', cover: '切換盾牌方向', stow: '收槍或拔槍', bank: '下一組武裝', swap: '上一件武裝',
  lock: '切換鎖定', fire: '攻擊', boost: '推進', jump: '跳躍或上升', dive: '下降',
  1: '雙刀', 2: '雙槍', 3: '機體技能', 4: '全彈發射',
  5: '合體長槍', 6: '龍騎兵', 7: '腰部雙炮', 8: '胸炮', 9: '右手步槍', 10: '左手步槍'
}

function button(id) {
  const [name, d] = icons[id]
  const tag = id === 'cycle' ? '3P' : id === 'shield' ? 'ON' : id === 'dragoon' ? 'FL' : (+id || (id === 'bank' || id === 'cover' ? ' ' : ''))
  return `<button type="button" tabindex="-1" data-action="${id}" aria-label="${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>${tag ? '<span>' + tag + '</span>' : ''}</button>`
}

export function touchControls(canvas, state, signal, {onScoreToggle, onScopeZoom, onScopeZoomSet} = {}) {
  const hud = document.createElement('div')
  hud.className = 'pilot-controls'
  hud.hidden = true
  hud.innerHTML = `<style>${styles}</style>
    <div class="pilot-tools">${['menu', 'score', 'cycle', 'lens', 'ping'].map(button).join('')}</div>
    <div class="pilot-weapons">${['bank', 1, 2, 3, 4, 'swap'].map(button).join('')}</div>
    <div class="pilot-defense">${['guard', 'shield', 'dragoon', 'cover', 'stow'].map(button).join('')}</div>
    <div class="pilot-scope-zoom" hidden aria-label="Scope zoom">${[3, 2, 1, 0].map(i => `<button type="button" tabindex="-1" data-zoom="${i}" aria-pressed="${i === 0}">${[2, 4, 8, 16][i]}×</button>`).join('')}</div>
    <div class="pilot-stick" aria-label="Move"><i></i></div>
    <div class="pilot-actions">${['lock', 'boost', 'jump', 'dive', 'fire'].map(button).join('')}</div>`
  document.body.append(hud)
  const stickZone = hud.querySelector('.pilot-stick')
  const thumb = stickZone.firstElementChild
  const rawZoomRail = hud.querySelector('.pilot-scope-zoom')
  const zoomRail = rawZoomRail && rawZoomRail !== hud ? rawZoomRail : null
  const zoomBtns = zoomRail?.querySelectorAll ? [...zoomRail.querySelectorAll('button[data-zoom]')] : []
  const keys = Object.fromEntries([...hud.querySelectorAll('button')].filter(el => el?.dataset?.action).map(el => [el.dataset.action, el]))
  const pointers = new Map()
  let stickId, selected, bank, cover, stow, shieldOn, dragoonMode, curLang = 'en'
  let viewCockpit = false, viewScoped = false, viewZoomIndex = 0, pinchDist = 0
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
    const cycleBtn = keys.cycle
    if (cycleBtn) {
      cycleBtn.setAttribute('aria-pressed', String(viewCockpit))
      const badge = cycleBtn.querySelector('span')
      if (badge) badge.textContent = viewCockpit ? '1P' : '3P'
    }
    if (zoomRail) {
      zoomRail.hidden = !viewScoped || waiting || hud.hidden
      for (const btn of zoomBtns) {
        btn.setAttribute('aria-pressed', String(Number(btn.dataset.zoom) === viewZoomIndex))
      }
    }
  }
  function toggle(name, active) {
    state.action(name + '-switch', name, active)
    keys[name].setAttribute('aria-pressed', String(active))
  }
  function joystick(p, x, y) {
    const dx = (x - p.x) / p.radius, dz = (p.y - y) / p.radius
    const [mx, mz] = stick(dx, dz, .09)
    const boost = Math.hypot(dx, dz) > 1.5
    state.move(mx, mz, boost)
    stickZone.classList.toggle('lit', boost)
    thumb.style.transform = `translate(${mx * p.radius}px, ${-mz * p.radius}px)`
  }
  function press({el, name, id}) {
    if (name === 'lock' || name === 'guard') {
      toggle(name, el.getAttribute('aria-pressed') !== 'true')
    } else if (name === 'score') {
      if (onScoreToggle) {
        onScoreToggle()
      } else {
        toggle(name, el.getAttribute('aria-pressed') !== 'true')
      }
    } else {
      if (name === 'stow') toggle('guard', false)
      el.classList.add('lit')
      state.action(id, name, true)
    }
  }
  function release({el, name, id}) {
    if (!name || name === 'lock' || name === 'guard' || name === 'score') return
    state.action(id, name, false)
    el.classList.remove('lit')
  }
  let waiting = false

  function isWaitAllowed(name) {
    return name === 'menu' || name === 'score'
  }

  function redeploy(value) {
    const next = Boolean(value) && !hud.hidden
    if (next === waiting) return
    waiting = next
    hud.classList.toggle('pilot-wait', waiting)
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
    else if (p.el === canvas || p.name === 'fire') {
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
      const speed = 3.4 / Math.min(920, Math.max(340, innerWidth * .82))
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
    } else release(p)
  }
  for (const el of [canvas, hud]) {
    el.addEventListener('pointerdown', down, {signal, passive: false})
    el.addEventListener('pointermove', move, {signal})
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      el.addEventListener(type, up, {signal})
    }
  }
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
    const nextDragoon = state.dragoonMode ? 1 : 0
    if (dragoonMode !== nextDragoon) {
      dragoonMode = nextDragoon
      if (keys.dragoon) {
        keys.dragoon.setAttribute('aria-pressed', String(dragoonMode === 1))
        const badge = keys.dragoon.querySelector?.('span')
        if (badge) badge.textContent = dragoonMode ? tr('8×', '群') : tr('FL', '衛')
        keys.dragoon.setAttribute('aria-label', tr(icons.dragoon[0], chinese.dragoon) + ' · ' + (dragoonMode ? tr('Swarm 8×', '纏身 8×') : tr('Follow Fire', '護衛齊射')))
      }
    }
    if (stow !== state.stow) {
      stow = state.stow
      keys.stow?.setAttribute('aria-pressed', String(stow))
    }
    if (keys.dragoon) keys.dragoon.classList.toggle('is-w6', state.weapon === 6)
    if (selected === state.weapon && bank === state.bank) return
    selected = state.weapon
    bank = state.bank
    keys.bank.querySelector('span').textContent = 'ABC'[bank]
    keys.bank.setAttribute('aria-label', tr(icons.bank[0], chinese.bank) + ' · ' + 'ABC'[bank])
    banks[bank].forEach((id, index) => {
      const button = keys[index + 1]
      button.dataset.weapon = id
      button.querySelector('path').setAttribute('d', icons[id][1])
      button.setAttribute('aria-label', (index + 1) + ' · ' + tr(icons[id][0], chinese[id]))
      button.setAttribute('aria-pressed', String(id === selected))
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
    sync, clear, redeploy, setScoreActive, setViewState,
    show(flight, pvp, online = false) {
      hud.classList.toggle('pilot-pvp', !!pvp)
      hud.classList.toggle('pilot-free', flight)
      hud.classList.toggle('pilot-online', !!online)
      curLang = normalizeLocale(document.documentElement.lang) || 'en'
      bank = cover = shieldOn = dragoonMode = undefined
      for (const button of hud.querySelectorAll('button[data-action]')) {
        const {action} = button.dataset
        const label = action === 'score' && flight && online ? tr('Room', '房間') : tr(icons[action][0], chinese[action])
        button.setAttribute('aria-label', label)
      }
      zoomRail?.setAttribute('aria-label', tr('Scope zoom', '狙擊鏡倍率'))
      stickZone.setAttribute('aria-label', tr('Move', '移動'))
      hud.hidden = !coarse.matches && !(innerWidth < 768 && navigator.maxTouchPoints)
      setViewState({cockpit: viewCockpit, scoped: viewScoped, zoomIndex: viewZoomIndex})
      sync()
      document.documentElement.classList.toggle('pilot-touch', !hud.hidden)
    },
    hide() {
      redeploy(false)
      clear()
      setViewState({cockpit: false, scoped: false, zoomIndex: 0})
      hud.hidden = true
      document.documentElement.classList.remove('pilot-touch')
    },
    dispose() { hud.remove() }
  }
}

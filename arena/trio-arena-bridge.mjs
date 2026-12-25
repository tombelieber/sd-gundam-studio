// Arena adapter reusing Trio Studio animation scores directly at matched 3.22
// harbour height with staged deploy/retract transitions and null-safe missing
// helper nodes (fingers/markers pruned by the 254-link baker cap).
import * as T from 'three'
import { animate as animateJustice } from '../trio/infinite-justice.js'
import { animate as animateLegend } from '../trio/legend.js'
import { restMotion } from '../trio/common.js'
import { pilotMotion } from '../trio/pilot-motion.js'
import { resolveActiveUltSpec, resolveActiveWeaponSpec } from './unit-kit-resolver.mjs'

export const TRIO_UNIT_SLUGS = Object.freeze({
  1: 'destiny',
  2: 'infinite-justice',
  3: 'legend'
})

// Lazy-load destiny.js so esbuild bundles it into the browser build while
// plain Node.js ESM tests without a JSON import hook never fail on fans.json.
let animateDestinyFn = null
let destinyLoadPromise = null
export function ensureDestinyAnimator() {
  if (animateDestinyFn) return Promise.resolve(animateDestinyFn)
  if (!destinyLoadPromise) {
    destinyLoadPromise = import('../trio/destiny.js')
      .then(mod => {
        animateDestinyFn = typeof mod?.animate === 'function' ? mod.animate : null
        return animateDestinyFn
      })
      .catch(() => null)
  }
  return destinyLoadPromise
}

export function registerTrioAnimator(slug, fn) {
  if (slug === 'destiny' && typeof fn === 'function') animateDestinyFn = fn
}

function fallbackDestinyAnimate(r, id, t, duration) {
  const k = duration > 0 ? Math.min(1, Math.max(0, t / duration)) : 0
  if (id === 'light' || id === 'spread' || id === 'blast') {
    for (let i = 0; i < 4; i++) {
      r.rot('Vane' + i + 'L', 0, 0, (0.28 + i * 0.14) * k)
      r.rot('Vane' + i + 'R', 0, 0, -(0.28 + i * 0.14) * k)
    }
  } else if (id === 'cannon' || id === 'cannonReady') {
    r.rot('Cannon', -0.9 * k, 0, 0)
  } else if (id === 'arondight' || id === 'arondightEX' || id === 'sword') {
    r.rot('ArmR', -0.8 * k, 0, -0.35 * k)
    r.rot('Sword', -0.6 * k, 0, 0)
  } else if (id === 'palma') {
    r.rot('ArmR', -1.1 * k, 0, 0)
    r.rot('ArmL', -0.4 * k, 0, 0)
  }
}

const ANIMATE_BY_SLUG = {
  destiny: (r, id, t, duration) => {
    if (animateDestinyFn) return animateDestinyFn(r, id, t, duration)
    return fallbackDestinyAnimate(r, id, t, duration)
  },
  'infinite-justice': animateJustice,
  legend: animateLegend
}

const SLUG_TO_UNIT_ID = Object.freeze({
  destiny: 1,
  'infinite-justice': 2,
  legend: 3
})

const TARGET_HEIGHT = 3.22
const { clamp, smoothstep } = T.MathUtils

const moveTo = (val, goal, step) => val + clamp(goal - val, -step, step)

export function isTrioRig(byName) {
  if (!byName || typeof byName !== 'object' || byName['ZGMF-X20A']) return false
  return Boolean(byName.Unit && byName.Torso && (byName.Vane0L || byName.CarrierL || byName.DiscL || byName.PalmaR || byName.Grapple || byName.MantleOutletL))
}

export function resolveTrioSlug(unitOrByName) {
  if (typeof unitOrByName === 'string' && ANIMATE_BY_SLUG[unitOrByName]) return unitOrByName
  if (Number.isInteger(unitOrByName) && TRIO_UNIT_SLUGS[unitOrByName]) return TRIO_UNIT_SLUGS[unitOrByName]
  if (unitOrByName && typeof unitOrByName === 'object') {
    if (unitOrByName.PalmaR || unitOrByName.Vane0L || unitOrByName.CalfHoodL) return 'destiny'
    if (unitOrByName.CarrierL || unitOrByName.Grapple || unitOrByName.Boomerang) return 'infinite-justice'
    if (unitOrByName.DiscL || unitOrByName.MantleOutletL || unitOrByName.Pod8) return 'legend'
  }
  return null
}

function makeNozzles(n, side) {
  const toes = n.Sole0L ? ['0', '1', '2', '3', '4']
    : n.SoleRearInnerL ? ['', 'Inner', 'Outer', 'Rear', 'RearInner']
      : n.SoleInnerL ? ['Inner', 'Outer', 'Rear'] : ['']
  return toes.map(id => 'Sole' + id + side).filter(key => n[key])
}

function createSafeNodeMap(rawByName, dummyPool) {
  const getDummy = name => {
    let node = dummyPool.get(name)
    if (!node) {
      node = new T.Object3D()
      node.name = String(name)
      dummyPool.set(name, node)
    }
    return node
  }
  return new Proxy(rawByName, {
    get(target, prop) {
      if (typeof prop !== 'string') return Reflect.get(target, prop)
      return target[prop] || getDummy(prop)
    },
    has(target, prop) {
      return Reflect.has(target, prop)
    }
  })
}

function createRigAdapter(byName, asset, effects) {
  const dummyPool = new Map()
  const safeNodes = createSafeNodeMap(byName, dummyPool)
  const bind = []
  const seen = new Set()
  const links = Array.isArray(asset?.links) ? asset.links : []
  const restPose = asset?.poses?.bind || asset?.poses?.rest || []
  for (let i = 0; i < links.length; i++) {
    const name = links[i][0]
    const node = byName[name]
    if (!node || seen.has(node)) continue
    seen.add(node)
    const bp = restPose[i]
    bind.push([
      node,
      bp?.p ? bp.p.clone() : node.position.clone(),
      bp?.q ? bp.q.clone() : node.quaternion.clone(),
      bp?.s ? bp.s.clone() : node.scale.clone()
    ])
  }
  if (!bind.length) {
    for (const node of Object.values(byName)) {
      if (!node || seen.has(node)) continue
      seen.add(node)
      bind.push([node, node.position.clone(), node.quaternion.clone(), node.scale.clone()])
    }
  }
  const euler = new T.Euler()
  const q = new T.Quaternion()
  const p = new T.Vector3()
  const inverse = new T.Quaternion()
  const axis = new T.Vector3(0, 0, 1)
  const tmpRoot = new T.Object3D()
  const clearDummies = () => {
    for (const node of dummyPool.values()) {
      node.position.set(0, 0, 0)
      node.quaternion.identity()
      node.scale.set(1, 1, 1)
    }
  }
  function parentFrame(o) {
    if (!o?.parent) return inverse.identity()
    o.parent.updateWorldMatrix(true, false)
    return inverse.setFromRotationMatrix(o.parent.matrixWorld).invert()
  }
  const emit = (bucket, entry) => {
    const list = effects[bucket]
    if (list && list.length < 32) list.push(entry)
  }
  const real = key => byName[key] || null
  return {
    n: safeNodes,
    fire: 0,
    soles: { L: makeNozzles(byName, 'L'), R: makeNozzles(byName, 'R') },
    drives: byName.JetUpperL
      ? { L: ['JetUpperL', 'JetLowerL'], R: ['JetUpperR', 'JetLowerR'] }
      : { L: ['JetL'].filter(k => byName[k]), R: ['JetR'].filter(k => byName[k]) },
    destinyLight: { clear() {}, draw() {}, set() {} },
    justiceTrail: { clear() {}, draw() {}, push() {} },
    travelRoot: tmpRoot,
    reset() {
      for (let i = 0; i < bind.length; i++) {
        const [o, bp, bq, bs] = bind[i]
        o.position.copy(bp)
        o.quaternion.copy(bq)
        o.scale.copy(bs)
      }
      clearDummies()
      this.fire = 0
      for (const k of Object.keys(effects)) effects[k].length = 0
    },
    rot(key, x = 0, y = 0, z = 0) {
      const o = real(key)
      if (!o) return
      o.quaternion.multiply(q.setFromEuler(euler.set(x || 0, y || 0, z || 0)))
    },
    move(key, x = 0, y = 0, z = 0) {
      const o = real(key)
      if (!o) return
      o.position.add(p.set(x || 0, y || 0, z || 0))
    },
    world(key, x = 0, y = 0, z = 0) {
      const o = real(key)
      if (!o) return new T.Vector3(x || 0, y || 0, z || 0)
      return o.localToWorld(new T.Vector3(x || 0, y || 0, z || 0))
    },
    place(key, target, x, y, z, rx, ry, rz, k = 1) {
      if (k <= 0) return
      const o = real(key)
      const anchor = real(target)
      if (!o || !anchor || !o.parent) return
      anchor.localToWorld(p.set(x || 0, y || 0, z || 0))
      o.position.lerp(o.parent.worldToLocal(p), k)
      q.setFromEuler(euler.set(rx || 0, ry || 0, rz || 0))
      anchor.getWorldQuaternion(inverse)
      q.premultiply(inverse).premultiply(parentFrame(o))
      o.quaternion.slerp(q, k)
    },
    aim(key, target, k = 1) {
      const o = real(key)
      if (!o || !target) return
      o.getWorldPosition(p)
      p.subVectors(target, p)
      if (p.lengthSq() < 1e-10) return
      p.normalize().applyQuaternion(parentFrame(o))
      q.setFromUnitVectors(axis, p)
      o.quaternion.slerp(q, k)
    },
    jet(key, gain = 0, color = 'cyan', len = 1, layer = 1) {
      if (gain > 0.002 && real(key)) emit('jets', { key, gain, color, len, layer })
    },
    trimJet(key, gain = 0, color = 'cyan', len = 1) {
      if (gain > 0.002 && real(key)) emit('jets', { key, gain, color, len, trim: true })
    },
    glow(pos, gain = 0, color = 'gold', size = 0.5) {
      if (gain > 0.002 && pos) emit('glows', { pos, gain, color, size })
    },
    line(start, end, gain = 0, color = 'pink', width = 0.04) {
      if (gain > 0.002 && start && end) emit('lines', { start, end, gain, color, width })
    },
    beam(key, gain = 0, color = 'pink', width = 0.2, len = 8, flash = 0) {
      if (gain > 0.002 && real(key)) emit('beams', { key, gain, color, width, len, flash })
    },
    cable(from, to, gain = 0, color = 'cyan') {
      if (gain > 0.002 && from && to) emit('cables', { from, to, gain, color })
    },
    shield(key, power = 0) {
      if (power > 0.002 && real(key)) emit('shields', { key, power })
    },
    spark(key, gain = 0, color = 'amber', size = 0.5) {
      if (gain > 0.002 && real(key)) emit('glows', { key, gain, color, size })
    },
    sound(kind, at = 0, node = '', style = '', dur = 0) {
      emit('sounds', { kind, at, node, style, dur })
    }
  }
}

function defaultWeaponClip(slug, weaponSlot) {
  if (slug === 'destiny') {
    if (weaponSlot === 1) return 'rifle'
    if (weaponSlot === 2) return 'cannon'
    if (weaponSlot === 3) return 'arondight'
    if (weaponSlot === 4) return 'palma'
    if (weaponSlot === 5) return 'flash'
    return 'blast'
  }
  if (slug === 'infinite-justice') {
    if (weaponSlot === 1) return 'rifle'
    if (weaponSlot === 2) return 'hyper'
    if (weaponSlot === 3) return 'lacerta'
    if (weaponSlot === 4) return 'edge'
    if (weaponSlot === 5) return 'grapple'
    return 'griffon'
  }
  if (weaponSlot === 1) return 'rifle'
  if (weaponSlot === 2) return 'mounted'
  if (weaponSlot === 3) return 'staff'
  if (weaponSlot === 4) return 'dragoon'
  if (weaponSlot === 5) return 'crossFire'
  return 'spikes'
}

export function createTrioArenaBridge(rig, asset, unitOrSlug = null) {
  const slug = resolveTrioSlug(unitOrSlug ?? asset?.slug ?? rig?.byName) || 'destiny'
  const unitId = SLUG_TO_UNIT_ID[slug] ?? 1
  if (slug === 'destiny' && !animateDestinyFn) ensureDestinyAnimator()
  const animateUnit = ANIMATE_BY_SLUG[slug] || ANIMATE_BY_SLUG.destiny
  const span = (asset?.top ?? 6.345) - (asset?.bottom ?? 0)
  const scale = span > 1e-4 ? TARGET_HEIGHT / span : 1
  const effects = { jets: [], glows: [], lines: [], beams: [], cables: [], shields: [], sounds: [] }
  const adapter = createRigAdapter(rig.byName || {}, asset, effects)
  let motion = null
  try {
    motion = pilotMotion(slug)
    motion.bind(adapter)
  } catch {
    motion = null
  }
  const panels = { L: 0, R: 0 }
  const passivePanels = { L: 0, R: 0 }
  let deployStage = 0
  let activeClip = 'idle'
  let clipClock = 0
  let clipDuration = 4
  let actPulse = 0
  let actHit = 0
  let lastForm = 0
  let activeCue = null

  function resolveClip(p, act) {
    const formIdx = Number(p?.mobilityMode) ? 1 : 0
    if (act?.isUlt || act?.weapon === 4 || p?.ultActive) {
      const ultSpec = resolveActiveUltSpec(unitId, formIdx, Boolean(p?.fullEx))
      if (ultSpec?.studioClip) return { clip: ultSpec.studioClip, dur: ultSpec.duration || 3.5 }
    }
    const weaponSlot = act?.weapon || p?.weapon || 1
    if (weaponSlot >= 1 && weaponSlot <= 6) {
      const wSpec = resolveActiveWeaponSpec(unitId, formIdx, weaponSlot, p?.altMask || 0)
      if (wSpec?.studioClip) return { clip: wSpec.studioClip, dur: Math.max(1.2, (wSpec.windup || 0) + (wSpec.recovery || 0.8) + 1.0) }
    }
    const clip = defaultWeaponClip(slug, weaponSlot)
    return { clip, dur: 4.0 }
  }

  function stepStagedDeploy(goalForm, dt) {
    // Physical multi-stage deploy/retract (never 1-frame 0 -> 1 pops):
    // Deploy takes ~0.55s; retract takes ~0.42s.
    const rate = goalForm > deployStage ? (dt / 0.55) : (dt / 0.42)
    deployStage = moveTo(deployStage, goalForm, Math.max(0.0001, rate))
    return deployStage
  }

  function animate(p, dt, t, menu, run, tilt, _walk, _spin, air, reduced) {
    const safeDt = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 1 / 60))
    const guarding = p?.guard || (!p?.stow && p?.shield ? 3 : 0)
    const passiveMask = menu ? 0 : (p?.passiveShield || 0)
    panels.L = moveTo(panels.L, guarding & 1 ? 1 : 0, safeDt / 0.134)
    panels.R = moveTo(panels.R, guarding & 2 ? 1 : 0, safeDt / 0.134)
    passivePanels.L = moveTo(passivePanels.L, passiveMask & 1 ? 1 : 0, safeDt / 0.14)
    passivePanels.R = moveTo(passivePanels.R, passiveMask & 2 ? 1 : 0, safeDt / 0.14)

    const goalForm = menu ? 0 : (p?.mobilityMode ? 1 : 0)
    if (goalForm !== lastForm) lastForm = goalForm
    const stage = stepStagedDeploy(goalForm, safeDt)
    const transitioning = stage > 0.001 && stage < 0.999

    const isUltState = Boolean(
      p?.ultActive ||
      (p?.ultWavesLeft ?? 0) > 0 ||
      (p?.ultWindup ?? 0) > 0 ||
      (p?.exLockedTarget ?? -1) >= 0
    )
    if (activeCue) {
      activeCue.elapsed += safeDt
      if (activeCue.elapsed >= activeCue.dur && !isUltState) activeCue = null
    }
    if (!activeCue && isUltState) {
      const ultClip = resolveClip(p, { weapon: 4, isUlt: true })
      activeCue = {
        type: 'ultCharge',
        weapon: 4,
        isUlt: true,
        clip: ultClip.clip,
        dur: ultClip.dur,
        elapsed: 0,
        time: 0
      }
    }
    const cue = activeCue || rig?.mesh?.userData?.cue || null
    const next = menu
      ? { clip: 'flight', dur: 5.0 }
      : guarding
        ? { clip: 'guard', dur: 4.0 }
        : cue
          ? (cue.clip && Number.isFinite(cue.dur) ? { clip: cue.clip, dur: cue.dur } : resolveClip(p, cue))
          : transitioning
            ? { clip: slug === 'destiny' ? (goalForm ? 'light' : 'folded') : slug === 'infinite-justice' ? (goalForm ? 'wingedge' : 'stowed') : (goalForm ? 'disc' : 'raised'), dur: 2.4 }
            : (run > 0.15 || air > 0.1 || tilt > 0.1)
              ? { clip: 'flight', dur: 5.0 }
              : { clip: 'idle', dur: 4.0 }

    if (next.clip !== activeClip) {
      activeClip = next.clip
      clipDuration = next.dur
      clipClock = 0
    } else {
      clipClock = transitioning ? (stage * next.dur) : ((clipClock + safeDt) % Math.max(0.5, next.dur))
    }
    if (activeCue) activeCue.time = clipClock
    if (rig?.mesh?.userData) rig.mesh.userData.cue = activeCue

    adapter.reset()
    try {
      const commonClip = activeClip === 'idle' || activeClip === 'flight' || activeClip === 'dash' ||
        activeClip === 'arrival' || activeClip === 'flip' || activeClip === 'guard' ||
        activeClip === 'rifle' || activeClip === 'vulcan'
      if (commonClip) {
        restMotion(adapter, slug, activeClip, clipClock, clipDuration)
      }
      animateUnit(adapter, activeClip, clipClock, clipDuration)
    } catch {
      // Null-safe guard for minimal synthetic rigs in unit tests.
    }

    if (motion && !menu) {
      try {
        const vx = p?.vx || 0, vz = p?.vz || 0
        const speed = Math.hypot(vx, vz)
        const mx = speed > 0.2 ? vx / speed : 0
        const my = speed > 0.2 ? -vz / speed : 0
        motion.update(safeDt, adapter.travelRoot, mx, my, Boolean(air > 0.2 || p?.dashing), Boolean(reduced), Boolean(p?.dashing), {
          guarding: Boolean(guarding),
          stowed: Boolean(p?.stow),
          active: Boolean(cue),
          t: clipClock
        })
        motion.apply(adapter, activeClip, clipClock)
      } catch {}
    }

    actPulse = Math.max(0, actPulse - safeDt * 3.0)
    actHit = Math.max(0, actHit - safeDt * 4.5)
    const shieldLevel = Math.max(panels.L, panels.R, passivePanels.L, passivePanels.R)
    const formEase = smoothstep(stage, 0, 1)
    if (rig?.mesh?.userData) {
      rig.mesh.userData.gear = {
        id: activeClip,
        slug,
        unitId,
        guarding: Boolean(guarding),
        cover: ['', 'L', 'R', 'both'][guarding] || '',
        panels,
        passive: passivePanels,
        passiveMask,
        shield: Math.max(panels.L, panels.R),
        draw: 1,
        deployStage: formEase,
        mobilityMode: Boolean(p?.mobilityMode),
        phase: guarding ? 'guard' : cue ? 'attack' : transitioning ? (goalForm ? 'draw' : 'stow') : 'ready',
        clip: activeClip,
        t: clipClock,
        pilotId: p?.id,
        emote: null,
        emoteElapsed: 0,
        emoting: 0
      }
    }
    return { hit: actHit, pulse: Math.max(actPulse, shieldLevel * 0.26), glow: cue ? 0.8 : formEase * 0.25 }
  }

  function event(e, p) {
    if (!e) return
    if (e.type === 'hit' && e.target === p?.id) {
      if (e.blocked) actPulse = 1
      else actHit = 1
    } else if (e.type === 'clash' && (e.id === p?.id || e.target === p?.id)) {
      actPulse = 1
      actHit = 0.5
    } else if (e.id === p?.id && (
      e.type === 'shot' || e.type === 'slash' || e.type === 'burst' || e.type === 'missile' ||
      e.type === 'prime' || e.type === 'ultCharge' || e.type === 'mapWarn' || e.type === 'mapFire' || e.type === 'podFire'
    )) {
      const isUlt = e.weapon === 4 || e.type === 'ultCharge' || e.type === 'mapWarn' || e.type === 'mapFire'
      const wSlot = isUlt ? 4 : (e.weapon || p?.weapon || 1)
      const resolved = resolveClip(p, { weapon: wSlot, isUlt })
      if (!(isUlt && activeCue?.isUlt && activeCue.clip === resolved.clip)) {
        activeCue = {
          type: e.type,
          weapon: wSlot,
          isUlt,
          clip: resolved.clip,
          dur: isUlt ? resolved.dur : Math.min(resolved.dur, 1.05),
          elapsed: 0,
          time: 0
        }
        clipClock = 0
      }
      if (rig?.mesh?.userData) rig.mesh.userData.cue = activeCue
    }
  }

  function tick(_p, dt) {
    const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0)
    actPulse = Math.max(0, actPulse - safeDt * 2.5)
    actHit = Math.max(0, actHit - safeDt * 4.0)
  }

  function reset() {
    adapter.reset()
    motion?.reset?.()
    panels.L = panels.R = passivePanels.L = passivePanels.R = 0
    deployStage = lastForm = clipClock = actPulse = actHit = 0
    activeClip = 'idle'
    activeCue = null
    if (rig?.mesh?.userData) rig.mesh.userData.cue = null
  }

  return { slug, unitId, scale, animate, event, tick, reset, effects, rig: adapter }
}

import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { desktopHudScale, desktopInsetX, drawReticleArcs, hud, radarLayout, resolveBearingLabelY, resolveBearingLabelPos } from './hud.mjs'
import { landmarks } from './landmarks.mjs'
import {
  DAMAGE_FLASH_DURATION,
  damageFlashAlpha,
  drawCompass,
  drawDamageFlash,
  drawDragoonModeBadge,
  drawKillFeed,
  drawMiniRoster,
  drawShieldStatusPill,
  drawTopControls
} from './hud-tactical.mjs'
import { armor } from './instruments.mjs'
import { compact, readWeaponState, weapons } from './weapon-readout.mjs'
import { debrief, relativeBearing } from './debrief.mjs'
import { debriefRect, drawDebrief, formatBearingDistance } from './debrief-card.mjs'
import { lastLook } from './last-look.mjs'
import { targeting } from './targeting.mjs'
import {
  drawKillEdgeGlow,
  feedback,
  impactMark,
  killConfirm,
  multiKillLabel,
  punchScale
} from './impact-feedback.mjs'
import { drawSniperScope } from './sniper-scope.mjs'
import { createGpuHud } from './gpu-hud.mjs'

function makeRecorderCtx(width = 1920, height = 1080) {
  const texts = []
  const arcs = []
  const rects = []
  const roundRects = []
  const scales = []
  const radialGrads = []
  const grad = { addColorStop() {} }
  const canvas = { width, height, clientWidth: width, clientHeight: height }
  const ctx = {
    canvas,
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'middle',
    globalAlpha: 1,
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale(sx, sy) { scales.push([sx, sy]) },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    bezierCurveTo() {},
    roundRect(x, y, w, h, r) { roundRects.push({ x, y, w, h, r }) },
    arc(x, y, r, a0, a1) { arcs.push({ x, y, r, a0, a1, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth }) },
    ellipse() {},
    rect() {},
    clip() {},
    fill() {},
    stroke() {},
    fillRect(x, y, w, h) { rects.push({ x, y, w, h, fillStyle: ctx.fillStyle }) },
    strokeRect() {},
    clearRect() {},
    drawImage() {},
    setLineDash() {},
    setTransform() {},
    createLinearGradient() { return grad },
    createRadialGradient(x0, y0, r0, x1, y1, r1) {
      radialGrads.push({ x0, y0, r0, x1, y1, r1 })
      return grad
    },
    measureText(s) { return { width: String(s).length * 7 } },
    fillText(s, x, y) { texts.push({ text: String(s), x, y, fillStyle: ctx.fillStyle, font: ctx.font }) },
    strokeText() {}
  }
  canvas.getContext = () => ctx
  return { ctx, canvas, texts, arcs, rects, roundRects, scales, radialGrads }
}

function makeCam(x = 0, y = 12, z = 20, lx = 0, ly = 12, lz = 0) {
  const cam = new PerspectiveCamera(54, 16 / 9, 0.14, 3500)
  cam.position.set(x, y, z)
  cam.lookAt(lx, ly, lz)
  cam.updateMatrixWorld(true)
  return cam
}

test('#12 large-screen proportional desktop HUD scale, ultrawide inset, 8 scaled modules, DPR 2.0, and room-chat CSS', () => {
  // Proportional scaling up to 1.85x on 1440p / 4K
  assert.ok(Math.abs(desktopHudScale(1280, 740) - 1.0) < 0.01)
  assert.ok(desktopHudScale(1920, 1080) > 1.4 && desktopHudScale(1920, 1080) < 1.55)
  assert.equal(desktopHudScale(2560, 1440), 1.85)
  assert.equal(desktopHudScale(3840, 2160), 1.85)

  // Ultrawide focal safe-zone inset pulls side edges inward without hurting 1080p or mobile
  assert.equal(desktopInsetX(1280, 720, false), 0)
  assert.equal(desktopInsetX(3440, 1440, true), 0)
  const uwInset = desktopInsetX(3440, 1440, false)
  assert.ok(uwInset > 200 && uwInset < 400, `expected ultrawide focal inset, got ${uwInset}`)

  // Desktop radar scales cleanly up to 128px while mobile portrait keeps 35px
  const r4k = radarLayout(3840, 2160, 48, 0, false, false, null)
  assert.equal(r4k.radius, 128)
  const r1440 = radarLayout(2560, 1440, 48, 0, false, false, null)
  assert.ok(r1440.radius >= 120 && r1440.radius <= 128)
  const rMob = radarLayout(390, 844, 12, 0, true, false, null)
  assert.equal(rMob.radius, 35)

  // Scaled HUD modules scale their footprints proportionally with uiScale
  const rec = makeRecorderCtx(2560, 1440)
  const state = { flight: true, pvp: true, activeCount: 2, players: [{ id: 0, name: 'Kira', team: 0, hp: 420 }, { id: 1, name: 'Athrun', team: 1, hp: 420 }], airspace: {} }
  const c1 = drawTopControls(rec.ctx, 20, 20, { online: true, worldCap: 100 }, state, 'en', false, 1)
  const c2 = drawTopControls(rec.ctx, 20, 20, { online: true, worldCap: 100 }, state, 'en', false, 1.6)
  assert.ok(Math.abs(c2.width / c1.width - 1.6) < 0.02)
  assert.ok(Math.abs(c2.height / c1.height - 1.6) < 0.02)

  const cmp1 = drawCompass(rec.ctx, 1280, 20, 340, 0, 'en', null, null, 1)
  const cmp2 = drawCompass(rec.ctx, 1280, 20, 340 * 1.6, 0, 'en', null, null, 1.6)
  assert.ok((cmp2.bottom - cmp2.top) > (cmp1.bottom - cmp1.top) * 1.5)

  const me = { id: 0, team: 0, role: 0, name: 'Kira', hp: 420, maxHp: 450, shieldHp: 180, maxShieldHp: 180, boost: 90, x: 0, y: 10, z: 0 }
  const mr1 = drawMiniRoster(rec.ctx, 1240, 180, 1200, 2560, state, me, { online: true }, 'en', false, 0, 1)
  const mr2 = drawMiniRoster(rec.ctx, 1240, 180, 1200, 2560, state, me, { online: true }, 'en', false, 0, 1.6)
  assert.ok(Math.abs((mr2.right - mr2.left) / (mr1.right - mr1.left) - 1.6) < 0.02)

  const sp1 = drawShieldStatusPill(rec.ctx, 40, 900, 248, me, { passiveShield: 1 }, 'en', 1, false, 1)
  const sp2 = drawShieldStatusPill(rec.ctx, 40, 900, 248, me, { passiveShield: 1 }, 'en', 1, false, 1.6)
  assert.ok(Math.abs((sp2.right - sp2.left) / (sp1.right - sp1.left) - 1.6) < 0.02)

  const db1 = drawDragoonModeBadge(rec.ctx, 2500, 900, 0, 'en', true, false, { scale: 1, alignRight: true })
  const db2 = drawDragoonModeBadge(rec.ctx, 2500, 900, 0, 'en', true, false, { scale: 1.6, alignRight: true })
  assert.equal(db2.right, 2500)
  assert.ok(Math.abs((db2.right - db2.left) / (db1.right - db1.left) - 1.6) < 0.02)

  rec.scales.length = 0
  drawKillFeed(rec.ctx, [{ name: 'Kira', target: 'Rival', killerId: 0, victimId: 1, weapon: 5, t: 1 }], 40, 100, me, state, 1.2, 'en', { scale: 1.6 })
  assert.ok(rec.scales.some(([sx, sy]) => Math.abs(sx - 1.6) < 1e-6 && Math.abs(sy - 1.6) < 1e-6))

  // Desktop WebGPU HUD allows 2.0 DPR; mobile/touch stays <= 1.5
  const mockWebGPU = { isWebGPURenderer: true, backend: { isWebGPUBackend: true } }
  const origOffscreen = globalThis.OffscreenCanvas
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this._ctx = makeRecorderCtx(w, h).ctx }
    getContext() { return this._ctx }
  }
  try {
    const deskHud = createGpuHud(mockWebGPU, { width: 2560, height: 1440, dpr: 2 })
    assert.equal(deskHud.dpr, 2)
    deskHud.dispose()
    const mobHud = createGpuHud(mockWebGPU, { width: 844, height: 390, dpr: 3, touch: true })
    assert.equal(mobHud.dpr, 1.5)
    mobHud.dispose()
  } finally {
    if (origOffscreen === undefined) delete globalThis.OffscreenCanvas
    else globalThis.OffscreenCanvas = origOffscreen
  }

  // room-chat.css desktop proportional clamp + intact mobile landscape rule
  const chatCss = fs.readFileSync(new URL('./room-chat.css', import.meta.url), 'utf8')
  assert.match(chatCss, /clamp\(13px,\s*0\.95vw,\s*17px\)/)
  assert.match(chatCss, /@media\s*\(max-height:\s*499px\)\s*and\s*\(orientation:\s*landscape\)[\s\S]*?\.rchat-root:not\(\.is-open\)\s*\.rchat-log/)
})

test('#11 & #7 peripheral reticle arcs in 3P+1P, per-weapon independent ammo/CD cards, DRAGOON 4+4 & sniper 6 pips', () => {
  // Per-weapon independent ammo & CD reading (Stream C contract)
  const p = {
    id: 0, team: 0, role: 0, name: 'Kira', hp: 420, maxHp: 450,
    shieldHp: 140, maxShieldHp: 180, shieldBroken: false, passiveShield: true,
    boost: 75, ammo: 12, sp: 55, skill: 0, weapon: 8, guard: 0, stow: false,
    weaponAmmo: [0, 0, 10, 0, 0, 4, 8, 5, 2, 12, 12],
    weaponCd: [0, 0.8, 0, 0, 0, 0, 3.4, 0, 0, 0, 0],
    weaponReloadFrac: [0, 0, 0.4, 0, 0, 0.5, 0, 0.25, 0.6, 0, 0],
    dragoonSwarmLeft: 0, dragoonSwarmCd: 3.4, dragoonSwarmCdMax: 10.0,
    x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0
  }
  const ws8 = readWeaponState(p, 8)
  assert.equal(ws8.ammo, 2)
  assert.equal(ws8.maxAmmo, 3)
  assert.equal(ws8.reloadFrac, 0.6)
  assert.equal(ws8.available, true)

  const ws6 = readWeaponState(p, 6)
  assert.equal(ws6.cd, 3.4)
  assert.equal(ws6.available, false)

  const ws1 = readWeaponState(p, 1)
  assert.equal(ws1.cd, 0.8)

  // Fallback when weaponAmmo is absent reads direct per-weapon p.ammo (0..6) cleanly
  const legacyP = { weapon: 5, ammo: 3, role: 0, sp: 0, skill: 0 }
  const ws5Legacy = readWeaponState(legacyP, 5)
  assert.equal(ws5Legacy.ammo, 3)
  assert.equal(ws5Legacy.maxAmmo, 6)
  assert.equal(ws5Legacy.available, true)

  // Normal inter-shot fire recovery (<= spec.recovery) must NOT trigger a dark CD lockout overlay
  const firingP = { ...p, weapon: 2, weaponCd: [0, 0, 0.24, 0, 0, 0, 0, 0, 0, 0, 0] }
  assert.equal(readWeaponState(firingP, 2).cd, 0)
  assert.equal(readWeaponState(firingP, 2).available, true)

  // Peripheral reticle arcs render in BOTH 3P (cockpit: false) AND 1P (cockpit: true)!
  const origOffscreen = globalThis.OffscreenCanvas
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this._ctx = makeRecorderCtx(w, h).ctx }
    getContext() { return this._ctx }
  }
  try {
    const rec3p = makeRecorderCtx(1920, 1080)
    const api = hud(rec3p.canvas, undefined, { touch: false, dpr: 1 })
    const state = { flight: false, pvp: false, clash: false, remaining: 150, time: 10, score: [10, 5], owner: 0, players: [p] }
    const cam = makeCam()
    const track = { active: false, draw() {} }
    api.draw(state, p, cam, [], 0.016, 10, 'en', {}, track, { cockpit: false, weapon: 8, bank: 0, passiveShield: 1 })
    const labels3p = rec3p.texts.map(t => t.text)
    assert.ok(labels3p.includes('2/3'), `3P reticle right arc must show real 2/3 ammo, got ${labels3p.join(', ')}`)
    assert.ok(labels3p.some(s => s.includes('SHIELD 140')), `3P reticle left arc must show real shieldHp 140, got ${labels3p.join(', ')}`)

    // Trigger ammo reload ready halo sweep when ammo refills 2 -> 3
    rec3p.arcs.length = 0
    p.weaponAmmo[8] = 3
    api.draw(state, p, cam, [], 0.016, 10.1, 'en', {}, track, { cockpit: false, weapon: 8, bank: 0, passiveShield: 1 })
    assert.ok(rec3p.arcs.some(a => a.strokeStyle === '#e8fdff' || a.strokeStyle === '#ffffff'), 'reload ready halo sweep must flash on right reticle arc')

    // Swarm active timer on right reticle arc
    const recSw = makeRecorderCtx(1920, 1080)
    drawReticleArcs(recSw.ctx, 1920, 1080, { ...p, weapon: 6, dragoonSwarmLeft: 4.2, dragoonSwarmCd: 10 }, { weapon: 6 }, 'en', 12, 1.4, null)
    assert.ok(recSw.texts.some(t => t.text === 'SWARM 4.2s'), `expected SWARM 4.2s on right reticle arc, got ${recSw.texts.map(t => t.text).join(', ')}`)
  } finally {
    if (origOffscreen === undefined) delete globalThis.OffscreenCanvas
    else globalThis.OffscreenCanvas = origOffscreen
  }

  // Per-weapon cards show independent numeric counts & CDs
  const wRec = makeRecorderCtx(1920, 1080)
  weapons(wRec.ctx, p, 'en', { weapon: 8, bank: 0, passiveShield: 1 }, 10)
  const wTexts = wRec.texts.map(t => t.text)
  assert.ok(wTexts.includes('3/3') || wTexts.includes('2/3'), `expected w8 count, got ${wTexts.join(', ')}`)
  assert.ok(wTexts.includes('4/6'), `expected w5 independent 4/6 count, got ${wTexts.join(', ')}`)
  assert.ok(wTexts.includes('CD 3.4s'), `expected w6 independent CD 3.4s, got ${wTexts.join(', ')}`)

  // Sniper scope draws 6 capacitor pips (matching w5 maxAmmo = 6)
  const sRec = makeRecorderCtx(1920, 1080)
  drawSniperScope(sRec.ctx, 1920, 1080, {
    open: 1, active: true, zoomIndex: 2, zoomDisplay: 2, zoom: 8,
    charge: 0.8, phase: 1, readyPulse: 0, shotFlash: 0, hitFlash: 0,
    blockedPulse: 0, critPulse: 0, killPulse: 0, stealth: false, revealLeft: 0,
    rangeInfo: { distance: 120, target: null, crit: false }
  }, p, 10, 'en', false, false, null)
  const pipRects = sRec.roundRects.filter(r => r.h === 4 && r.w === 18)
  assert.equal(pipRects.length, 6 + 4, 'expected 6 pip tracks + 4 filled w5 pips (total 10 full-width 18x4 rects)')
})

test('#5 death clarity: rolling 7s log, interleaved events, fallback recap, 360deg death cam, killer marker & recap card', () => {
  const me = { id: 0, team: 0, role: 0, name: 'Kira', hp: 450, maxHp: 450, deaths: 0, x: 0, y: 10, z: 0, yaw: 0, pitch: 0, respawn: 0 }
  const killer = { id: 1, team: 1, role: 0, bot: false, name: 'Athrun', x: 0, y: 10, z: 28, hp: 450 } // directly BEHIND me (yaw=0 looks -Z)
  const assist = { id: 2, team: 1, role: 1, bot: true, name: 'Shinn', x: 18, y: 10, z: 0, hp: 450 }

  // Bearing helper covers all 6 relative directions
  assert.equal(relativeBearing(me, 0, 10, -20), 'FRONT')
  assert.equal(relativeBearing(me, 0, 10, 20), 'BEHIND')
  assert.equal(relativeBearing(me, 20, 10, 0), 'RIGHT')
  assert.equal(relativeBearing(me, -20, 10, 0), 'LEFT')
  assert.equal(relativeBearing(me, 0, 45, -2), 'ABOVE')
  assert.equal(relativeBearing(me, 0, -25, -2), 'BELOW')

  // Multi-hit exchange over 4s + interleaved event right before fatal kill
  const d = debrief()
  d.observe({ time: 10, players: [me, killer, assist], events: [
    { type: 'hit', id: 2, target: 0, weapon: 7, amount: 65 },
    { type: 'hit', id: 1, target: 0, weapon: 5, amount: 110 }
  ] }, 0)
  d.observe({ time: 12, players: [me, killer, assist], events: [
    { type: 'hit', id: 1, target: 0, weapon: 5, amount: 110, crit: true, backCrit: true }
  ] }, 0)
  me.hp = 0; me.deaths = 1; me.respawn = 3.5
  d.observe({ time: 13.5, players: [me, killer, assist], events: [
    { type: 'hit', id: 1, target: 0, weapon: 5, amount: 165, crit: true },
    { type: 'burst', id: 2, target: 0, weapon: 4 }, // interleaved non-hit event!
    { type: 'kill', id: 1, target: 0, weapon: 5 }
  ] }, 0)

  const rec = d.read()
  assert.ok(rec, 'interleaved event must never drop attribution')
  assert.equal(rec.name, 'Athrun')
  assert.equal(rec.killerId, 1)
  assert.equal(rec.final, 165)
  assert.equal(rec.totalFromKiller, 385)
  assert.equal(rec.hitsFromKiller, 3)
  assert.equal(rec.crit, true)
  assert.equal(rec.backCrit, true)
  assert.equal(rec.dist, 140)
  assert.equal(rec.relBearing, 'BEHIND')
  assert.equal(rec.contributors.length, 2)
  assert.equal(rec.contributors[0].name, 'Athrun')
  assert.equal(rec.contributors[1].name, 'Shinn')

  // Fallback damage recap when killer disconnects / env kill after taking enemy hits
  const dFallback = debrief()
  const v = { ...me, hp: 200, deaths: 0 }
  dFallback.observe({ time: 20, players: [v, killer], events: [
    { type: 'hit', id: 1, target: 0, weapon: 8, amount: 165 }
  ] }, 0)
  v.hp = 0; v.deaths = 1; v.respawn = 3.5
  dFallback.observe({ time: 21, players: [v], events: [] }, 0) // killer gone & no kill event!
  const fb = dFallback.read()
  assert.ok(fb && fb.fallback === true, 'disconnected/env death after enemy damage must populate fallback recap')
  assert.equal(fb.name, 'Athrun')
  assert.equal(fb.totalFromKiller, 165)

  // Death recap overlay renders WHO, WHAT WEAPON, FROM WHERE, DAMAGE BREAKDOWN, ASSISTS
  const dRec = makeRecorderCtx(1920, 1080)
  drawDebrief(dRec.ctx, 1920, 1080, 2.8, rec, 'en', false, 0.1, false)
  const dTexts = dRec.texts.map(t => t.text)
  assert.ok(dTexts.includes('ELIMINATED'))
  assert.ok(dTexts.includes('Athrun'))
  assert.ok(dTexts.includes('BACK CRIT'))
  assert.ok(dTexts.includes('140m · BEHIND'))
  assert.ok(dTexts.includes('385 DMG (3 HITS)'))
  assert.ok(dTexts.some(s => s.includes('Shinn')))
  assert.equal(formatBearingDistance(rec, 'zh-HK'), '背後 140m')

  // 360deg death cam turns around for killer directly behind
  const lookEnd = lastLook({ ...me, yaw: 0, pitch: 0, hp: 0, deaths: 1, respawn: 2.0 }, rec, false, 2.0)
  assert.ok(Math.abs(lookEnd.yaw) > 2.5, `death cam must pan around >140deg toward killer behind, got ${lookEnd.yaw}`)

  // Targeting preserves fatal incoming chevron (1.6s) + draws KILLER diamond marker on death
  const sights = targeting()
  const tRec = makeRecorderCtx(1920, 1080)
  const cam = makeCam(0, 12, 0, 0, 12, -20)
  const liveMe = { ...me, hp: 100 }
  sights.draw(tRec.ctx, { players: [liveMe, killer], damageChunks: [] }, liveMe, cam, [
    { type: 'hit', id: 1, target: 0, weapon: 5, amount: 110, x: 0, y: 10, z: 28 }
  ], 0.016, 10, 'en', {})
  tRec.texts.length = 0
  tRec.arcs.length = 0
  sights.draw(tRec.ctx, { players: [me, killer], damageChunks: [] }, me, cam, [], 0.016, 10.5, 'en', { loss: rec })
  assert.ok(tRec.arcs.length > 0, 'fatal incoming chevron must linger for 1.6s after death instead of wiping on frame 0')
  assert.ok(tRec.texts.some(t => t.text === 'KILLER'), 'death screen must project KILLER marker')
  assert.ok(tRec.texts.some(t => t.text === 'Athrun'), 'death screen KILLER marker must display killer name')
})

test('#10 & #4 visceral damage vignette at any HP, HP white-hold/shake/-dmg, bold kill hitmarker & multi-kill banner', () => {
  // Damage hit-flash fires at ANY HP (e.g. 100% HP) and decays over 0.38s
  const hullFlash = { at: 5.0, strength: 0.7, kind: 'hull' }
  assert.ok(damageFlashAlpha(hullFlash, 5.02, false) > 0.15)
  assert.equal(damageFlashAlpha(hullFlash, 5.0 + DAMAGE_FLASH_DURATION + 0.01, false), 0)
  assert.ok(damageFlashAlpha({ at: 5.0, strength: 0.9, kind: 'shieldBreak' }, 5.02, false) > damageFlashAlpha({ at: 5.0, strength: 0.9, kind: 'blocked' }, 5.02, false))

  const fRec = makeRecorderCtx(1920, 1080)
  assert.equal(drawDamageFlash(fRec.ctx, 1920, 1080, { at: 5.0, strength: 0.85, kind: 'shieldBreak' }, 5.05, false), true)
  assert.equal(fRec.radialGrads.length, 1)

  // Directional incoming hit falls back to (e.x, e.y, e.z) when source player is missing & tracks elevation >18deg
  const fb = feedback()
  const me = { id: 0, x: 0, y: 10, z: 0, hp: 420, maxHp: 450, weapon: 2, role: 0 }
  fb.update([me], me, [{ type: 'hit', id: 99, target: 0, amount: 95, crit: true, x: 0, y: 35, z: -20 }], 1.0)
  const inc = fb.incoming.get(99)
  assert.ok(inc, 'must fall back to event (x,y,z) when players[e.id] is missing')
  assert.ok(inc.elev > 0.5, `expected high elevation angle (>18deg), got ${inc.elev}`)
  assert.equal(inc.crit, true)
  assert.equal(inc.heavy, true)

  // Desktop armor() and mobile compact() render floating -dmg & white hold trail on hit
  const aRec = makeRecorderCtx(1920, 1080)
  armor(aRec.ctx, me, 'en', 2.0, 0.95, {}, { hitAge: 0.1, shakeX: 4, holding: true, lastDmg: 95, hitFlash: 0.8 })
  assert.ok(aRec.texts.some(t => t.text === '-95'), 'desktop armor HP bar must show -95 floating dmg callout')
  const mRec = makeRecorderCtx(844, 390)
  compact(mRec.ctx, me, 'en', false, { weapon: 2, bank: 1 }, false, { hitAge: 0.1, shakeX: 3, holding: true, trailFrac: 0.95, lastDmg: 95, hitFlash: 0.8 })
  assert.ok(mRec.texts.some(t => t.text === '-95'), 'mobile compact HP bar must show -95 floating dmg callout')

  // Bold Kill Hitmarker: 1.28x punch scale lasting 0.14s, visible even when scoped, multi-kill callout + kill edge glow
  assert.ok(Math.abs(punchScale(-Infinity, 2.0, false, 2.0) - 1.28) < 1e-6, 'kill punch must peak at 1.28x')
  assert.ok(punchScale(-Infinity, 2.10, false, 2.0) > 1.05, 'kill punch must last through 0.14s')
  assert.equal(punchScale(-Infinity, 2.15, false, 2.0), 1)
  assert.equal(multiKillLabel(2, 'en'), 'DOUBLE KILL')
  assert.equal(multiKillLabel(3, 'zh-HK'), '三殺')
  assert.equal(multiKillLabel(5, 'en'), 'MULTI-KILL ×5')

  const rival = { id: 1, team: 1, name: 'Rival', x: 0, y: 10, z: -30, hp: 10, maxHp: 420 }
  const rival2 = { id: 2, team: 1, name: 'Rival2', x: 5, y: 10, z: -30, hp: 10, maxHp: 420 }
  fb.update([me, rival, rival2], me, [{ type: 'kill', id: 0, target: 1, weapon: 5 }], 2.0)
  fb.update([me, rival, rival2], me, [{ type: 'kill', id: 0, target: 2, weapon: 5 }], 3.8)
  assert.equal(fb.kills[0].chain, 2, 'consecutive kills within 4.5s must chain into DOUBLE KILL')

  const kRec = makeRecorderCtx(1920, 1080)
  killConfirm(kRec.ctx, fb.kills, 104, 3.85, 'en', false)
  const kTexts = kRec.texts.map(t => t.text)
  assert.ok(kTexts.includes('ELIMINATED'))
  assert.ok(kTexts.includes('DOUBLE KILL'))
  assert.ok(kTexts.includes('Rival2'))
  assert.equal(drawKillEdgeGlow(kRec.ctx, 1920, 1080, fb.killGlowAt, 3.85, false), true)

  // Scoped kill STILL renders bold kill hitmarker double-X + expanding rings
  const scSights = targeting()
  const scRec = makeRecorderCtx(1920, 1080)
  const cam = makeCam(0, 12, 0, 0, 12, -30)
  scSights.draw(scRec.ctx, { players: [me, rival], damageChunks: [] }, me, cam, [
    { type: 'kill', id: 0, target: 1, weapon: 5 }
  ], 0.016, 4.0, 'en', { scope: { open: 1 } })
  assert.ok(scRec.arcs.length >= 2, 'kill hitmarker expanding double rings must draw even while scoped')
})

test('Item 13: #notice portrait rules, flightWarning vs bearing 0px overlap across all 7 viewports, and live __arenaHudRects', () => {
  const panelCss = fs.readFileSync(new URL('./panel.css', import.meta.url), 'utf8')
  // 1. Portrait #notice sits strictly below stacked HP/Ammo, shieldPill & mini-roster cards (never 104/114/118px)
  assert.match(panelCss, /@media\(orientation:portrait\) and \(width < 620px\)\{[\s\S]*?top:calc\(max\(262px,\s*env\(safe-area-inset-top\) \+ 262px\)\);left:calc\(50% \+ 22px\);max-width:calc\(100vw - 178px\)/)
  assert.match(panelCss, /\.pilot-touch \.pilot-free~#notice\{top:calc\(max\(244px,\s*env\(safe-area-inset-top\) \+ 244px\)\)\}/)
  assert.equal(/\(orientation:portrait\) and \(width < 620px\)[\s\S]{0,120}top:calc\(1(?:04|14|18)px/.test(panelCss), false,
    'Portrait #notice must never sit at 104/114/118px overlapping top stacked cards')
  assert.match(panelCss, /\.pilot-touch body>#hudInvite\[data-placement="compact"\]:not\(\[hidden\]\)~#notice\{top:calc\(max\(13dvh,80px\) \+ env\(safe-area-inset-top\)\)\}/)

  // 2. Pure resolveBearingLabelY guarantees 0px overlap against flightWarning + #notice across all 7 viewports
  const viewports = [
    [402, 874], [402, 682], [874, 402], [874, 348], [874, 292], [1440, 900], [2560, 1440]
  ]
  for (const [w, h] of viewports) {
    const fwTop = Math.round(h * 0.29) - 15
    const fw = { left: w / 2 - 91, top: fwTop, right: w / 2 + 92, bottom: fwTop + 31 }
    const notice = { left: w / 2 - 110, top: Math.max(78, fwTop - 36), right: w / 2 + 110, bottom: Math.max(105, fwTop - 9) }
    // Project ICC directly onto the flightWarning band (worst-case direct collision)
    const cy = fwTop + 15 + 53
    const y = resolveBearingLabelY(w / 2, cy, 138, h, 50, h - 72, [fw, notice], 8)
    if (y !== null) {
      const bTop = y - 14, bBot = y + 13
      for (const box of [fw, notice]) {
        const overlaps = bBot > box.top - 8 && bTop < box.bottom + 8
        assert.equal(overlaps, false, `${w}x${h}: bearing [${bTop}, ${bBot}] overlapped obstacle [${box.top}, ${box.bottom}]`)
      }
    }
  }

  // 3. End-to-end hud.draw() on 402x874 & 402x682 with simultaneous DESCEND flightWarning + ICC bearing + visible #notice
  const icc = landmarks.find(l => l.key === 'icc')
  assert.ok(icc, 'expected ICC landmark')
  const prevDoc = globalThis.document
  const prevW = globalThis.innerWidth, prevH = globalThis.innerHeight
  const boxesOverlap = (a, b) => a && b && (Math.min(a.right, b.right) - Math.max(a.left, b.left)) > 0 && (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0
  try {
    for (const [w, h] of [[402, 874], [402, 682]]) {
      for (const flightMode of [false, true]) {
        globalThis.innerWidth = w
        globalThis.innerHeight = h
        const noticeTop = flightMode ? 244 : 262
        const noticeBox = { left: 111, top: noticeTop, right: 335, bottom: noticeTop + 27, width: 224, height: 27 }
        const inviteBox = { left: 66, top: 41, right: 196, bottom: 71, width: 130, height: 30 }
        const toolsBox = { left: 18, top: 52, right: 58, bottom: 204, width: 40, height: 152 }
        const emoteBox = { left: 18, top: 282, right: 108, bottom: 326, width: 90, height: 44 }
        const chatBtnBox = { left: 18, top: 334, right: 100, bottom: 378, width: 82, height: 44 }
        const rchatLogBox = { left: 18, top: 384, right: 154, bottom: 458, width: 136, height: 74 }
        const defenseBox = { left: 348, top: h - 286 - 153, right: 384, bottom: h - 286, width: 36, height: 153 }
        const weaponsBox = { left: 162, top: h - 92, right: 384, bottom: h - 42, width: 222, height: 50 }
        const actionsBox = { left: 268, top: h - 246, right: 384, bottom: h - 102, width: 116, height: 144 }
        const stickBox = { left: 22, top: h - 210, right: 150, bottom: h - 82, width: 128, height: 128 }
        globalThis.document = {
          documentElement: { classList: { contains: c => c === 'pilot-touch' } },
          createElement: () => makeRecorderCtx(128, 128).canvas,
          getElementById: id => {
            if (id === 'notice') return { classList: { contains: c => c === 'visible' }, getBoundingClientRect: () => noticeBox }
            if (id === 'hudInvite') return { hidden: false, getBoundingClientRect: () => inviteBox }
            return null
          },
          querySelector: sel => {
            if (sel === '.pilot-controls .pilot-tools') return { getBoundingClientRect: () => toolsBox }
            if (sel === '.pilot-controls .pilot-defense') return { getBoundingClientRect: () => defenseBox }
            if (sel === '.pilot-controls .pilot-weapons') return { getBoundingClientRect: () => weaponsBox }
            if (sel === '.pilot-controls .pilot-actions') return { getBoundingClientRect: () => actionsBox }
            if (sel === '.pilot-controls .pilot-stick') return { getBoundingClientRect: () => stickBox }
            if (sel === '.cwheel-mobile-btn') return { hidden: false, getBoundingClientRect: () => emoteBox }
            if (sel === '.rchat-mobile-btn') return { hidden: false, getBoundingClientRect: () => chatBtnBox }
            if (sel === '.rchat-root') return { hidden: false, classList: { contains: () => false }, querySelector: s => s === '.rchat-log' ? { hidden: false, getBoundingClientRect: () => rchatLogBox } : null }
            if (sel === '.rchat-log') return { hidden: false, getBoundingClientRect: () => rchatLogBox }
            return null
          }
        }
        const rec = makeRecorderCtx(w, h)
        const api = hud(rec.canvas, undefined, { touch: true, dpr: 1 })
        const airspace = { x: 420, y: 120, z: 420, west: -420, north: -420 }
        // Place pilot near ceiling (2.2u below = 11 m -> triggers `DESCEND 11 m`) looking directly at ICC
        const px = icc.x, py = airspace.y - 2.2, pz = icc.z + 205
        const me = {
          id: 0, team: 0, role: 0, name: 'Pilot 6705', hp: 450, maxHp: 450,
          shieldHp: 180, maxShieldHp: 180, boost: 100, ammo: 6, sp: 85, weapon: 5,
          x: px, y: py, z: pz, vx: 0, vy: 2, vz: 0, yaw: 0, pitch: 0
        }
        const cam = new PerspectiveCamera(65, w / h, 0.14, 3500)
        cam.position.set(px, py + 1.6, pz)
        cam.lookAt(icc.x, icc.h + 1, icc.z)
        cam.updateMatrixWorld(true)
        const state = { flight: flightMode, pvp: !flightMode, activeCount: 1, score: [0, 0], remaining: 180, airspace, players: [me], time: 5 }
        const track = { active: false, draw() {} }
        api.draw(state, me, cam, [], 0.016, 5, 'en', {}, track, { touch: true, online: true, markers: true, weapon: 5, bank: 0 })

        const rects = api.getLastHudRects()
        assert.equal(globalThis.__arenaHudRects, rects)
        assert.ok(rects.flightWarning, `${w}x${h} (flight=${flightMode}): expected active DESCEND flightWarning rect`)
        assert.equal(rects.flightWarning.caption, 'DESCEND')
        assert.ok(rects.stackedHpAmmo, `${w}x${h} (flight=${flightMode}): expected stackedHpAmmo rect`)
        assert.ok(rects.miniRoster, `${w}x${h} (flight=${flightMode}): expected miniRoster rect`)
        if (flightMode) {
          assert.ok(rects.bearing, `${w}x${h}: expected visible ICC bearing rect in Free Flight`)
          assert.ok(rects.bearing.label.includes('ICC'), `expected ICC bearing label, got ${rects.bearing.label}`)
        } else {
          assert.ok(rects.shieldPill, `${w}x${h}: expected shieldPill rect in Combat`)
        }

        // Verify 0px pairwise overlap across all active Portrait banners/cards!
        const named = [
          ['notice', noticeBox],
          ['flightWarning', rects.flightWarning],
          ['stackedHpAmmo', rects.stackedHpAmmo],
          ['miniRoster', rects.miniRoster],
          ['invite', inviteBox],
          ['emote', emoteBox],
          ['chatBtn', chatBtnBox],
          ['rchatLog', rchatLogBox]
        ]
        if (rects.bearing) named.push(['bearing', rects.bearing])
        if (rects.shieldPill) named.push(['shieldPill', rects.shieldPill])
        for (let i = 0; i < named.length; i++) {
          for (let j = i + 1; j < named.length; j++) {
            const [na, a] = named[i], [nb, b] = named[j]
            assert.equal(boxesOverlap(a, b), false,
              `${w}x${h} (flight=${flightMode}): ${na} ${JSON.stringify(a)} overlapped ${nb} ${JSON.stringify(b)}`)
          }
        }
      }
    }

    // 4. End-to-end Landscape (874x402, 874x348, 874x292): simultaneous #notice + DESCEND flightWarning + ICC bearing + rchatLog + sniper prompt yield
    for (const [w, h] of [[874, 402], [874, 348], [874, 292]]) {
      globalThis.innerWidth = w
      globalThis.innerHeight = h
      const short350 = h <= 350
      const noticeBox = { left: 292, top: 80, right: 582, bottom: 107, width: 290, height: 27 }
      const inviteBox = { left: 372, top: 40, right: 502, bottom: 70, width: 130, height: 30 }
      const toolsBox = { left: 18, top: short350 ? 10 : 16, right: 194, bottom: short350 ? 48 : 58, width: 176, height: short350 ? 38 : 42 }
      const emoteBox = short350
        ? { left: 38.5, top: 54, right: 126, bottom: 92, width: 87.5, height: 38 }
        : { left: 38.5, top: 104, right: 122, bottom: 148, width: 83.5, height: 44 }
      const chatBtnBox = short350
        ? { left: 136.5, top: 54, right: 218, bottom: 92, width: 81.5, height: 38 }
        : { left: 38.5, top: 156, right: 122, bottom: 200, width: 83.5, height: 44 }
      const rchatLogBox = h <= 320
        ? { left: 38.5, top: 95, right: 264.5, bottom: 131, width: 226, height: 36 }
        : short350
          ? { left: 38.5, top: 96, right: 264.5, bottom: 144, width: 226, height: 48 }
          : { left: 144.5, top: 120, right: 274.5, bottom: 194, width: 130, height: 74 }
      const defenseBox = short350
        ? { left: 18, top: h - 158, right: 146, bottom: h - 118, width: 128, height: 40 }
        : { left: 38.5, top: 210, right: 186, bottom: 256, width: 147.5, height: 46 }
      const actionsBox = short350
        ? { left: 671, top: h - 161, right: 856, bottom: h - 12, width: 185, height: 149 }
        : { left: 649, top: h - 184, right: 852, bottom: h - 16, width: 203, height: 168 }
      const weaponsBox = { left: 260, top: h - 54, right: 614, bottom: h - 12, width: 354, height: 42 }
      const stickBox = { left: 18, top: h - 116, right: 122, bottom: h - 12, width: 104, height: 104 }
      globalThis.document = {
        documentElement: { classList: { contains: c => c === 'pilot-touch' } },
        createElement: () => makeRecorderCtx(128, 128).canvas,
        getElementById: id => {
          if (id === 'notice') return { classList: { contains: c => c === 'visible' }, getBoundingClientRect: () => noticeBox }
          if (id === 'hudInvite') return { hidden: false, getBoundingClientRect: () => inviteBox }
          return null
        },
        querySelector: sel => {
          if (sel === '.pilot-controls .pilot-tools') return { getBoundingClientRect: () => toolsBox }
          if (sel === '.pilot-controls .pilot-defense') return { getBoundingClientRect: () => defenseBox }
          if (sel === '.pilot-controls .pilot-weapons') return { getBoundingClientRect: () => weaponsBox }
          if (sel === '.pilot-controls .pilot-actions') return { getBoundingClientRect: () => actionsBox }
          if (sel === '.pilot-controls .pilot-stick') return { getBoundingClientRect: () => stickBox }
          if (sel === '.cwheel-mobile-btn') return { hidden: false, getBoundingClientRect: () => emoteBox }
          if (sel === '.rchat-mobile-btn') return { hidden: false, getBoundingClientRect: () => chatBtnBox }
          if (sel === '.rchat-root') return { hidden: false, classList: { contains: () => false }, querySelector: s => s === '.rchat-log' ? { hidden: false, getBoundingClientRect: () => rchatLogBox } : null }
          if (sel === '.rchat-log') return { hidden: false, getBoundingClientRect: () => rchatLogBox }
          return null
        }
      }
      const rec = makeRecorderCtx(w, h)
      const api = hud(rec.canvas, undefined, { touch: true, dpr: 1 })
      const airspace = { x: 420, y: 120, z: 420, west: -420, north: -420 }
      const px = icc.x, py = airspace.y - 2.2, pz = icc.z + 205
      const me = {
        id: 0, team: 0, role: 0, name: 'Pilot 6705', hp: 450, maxHp: 450,
        shieldHp: 180, maxShieldHp: 180, boost: 100, ammo: 6, sp: 85, weapon: 5,
        x: px, y: py, z: pz, vx: 0, vy: 2, vz: 0, yaw: 0, pitch: 0
      }
      const cam = new PerspectiveCamera(65, w / h, 0.14, 3500)
      cam.position.set(px, py + 1.6, pz)
      cam.lookAt(icc.x, icc.h + 1, icc.z)
      cam.updateMatrixWorld(true)
      const state = { flight: true, pvp: false, activeCount: 1, score: [0, 0], remaining: 180, airspace, players: [me], time: 5 }
      const track = { active: false, draw() {} }
      api.draw(state, me, cam, [], 0.016, 5, 'en', {}, track, { touch: true, online: true, markers: true, weapon: 5, bank: 0 })

      const rects = api.getLastHudRects()
      assert.ok(rects.flightWarning, `${w}x${h}: expected active DESCEND flightWarning rect`)
      assert.ok(rects.bearing, `${w}x${h}: expected active ICC bearing rect even on ultra-short 874x292 landscape`)
      assert.ok(rects.bearing.label.includes('ICC'), `${w}x${h}: expected ICC bearing label`)
      if (h === 348) {
        const drewSniperHint = rec.texts.some(t => String(t.text).includes('SCOPE'))
        assert.equal(drewSniperHint, false, '874x348: sniper LOCK|SCOPE hint must yield while flightWarning occupies the upper sky lane')
      }
      const named = [
        ['notice', noticeBox],
        ['invite', inviteBox],
        ['flightWarning', rects.flightWarning],
        ['bearing', rects.bearing],
        ['rchatLog', rchatLogBox],
        ['emote', emoteBox],
        ['chatBtn', chatBtnBox],
        ['tools', toolsBox],
        ['defense', defenseBox],
        ['actions', actionsBox],
        ['weapons', weaponsBox]
      ]
      if (rects.miniRoster) named.push(['miniRoster', rects.miniRoster])
      for (let i = 0; i < named.length; i++) {
        for (let j = i + 1; j < named.length; j++) {
          const [na, a] = named[i], [nb, b] = named[j]
          assert.equal(boxesOverlap(a, b), false,
            `${w}x${h} landscape: ${na} ${JSON.stringify(a)} overlapped ${nb} ${JSON.stringify(b)}`)
        }
      }
    }

    // 5. Short landscape <=350px input-touch.css action:fire clears both action:lock and action:boost with >= 1.5px gap
    const touchCss = fs.readFileSync(new URL('./input-touch.css', import.meta.url), 'utf8')
    const shortTouch = touchCss.slice(touchCss.indexOf('@media (max-height: 350px) and (orientation: landscape)'))
    const fireMatch = shortTouch.match(/\[data-action="fire"\]\s*\{[\s\S]*?top:\s*([\d.]+)%;[\s\S]*?height:\s*calc\(var\(--size\)\s*\*\s*([\d.]+)\)/)
    assert.ok(fireMatch, 'short landscape <=350px must size and position [data-action="fire"] cleanly')
    const size = 42, actH = size * 3.55
    const fireTop = (Number(fireMatch[1]) / 100) * actH
    const fireBot = fireTop + size * Number(fireMatch[2])
    assert.ok(fireTop >= size + 1.5, `short landscape fire top (${fireTop.toFixed(2)}) must clear lock bottom (${size})`)
    assert.ok(fireBot <= actH - size - 1.5, `short landscape fire bottom (${fireBot.toFixed(2)}) must clear boost top (${(actH - size).toFixed(2)})`)
    assert.ok(resolveBearingLabelPos(437, 146, 96, 874, 292, 50, 164, [
      { left: 292, top: 80, right: 582, bottom: 107 },
      { left: 465, top: 134, right: 535, bottom: 158 }
    ]), 'resolveBearingLabelPos must find a horizontal sky slot on saturated 874x292')

    // 6. Sibling #hudInvite toggling compact placement inside the 1.5s cache window must re-measure #notice
    globalThis.innerWidth = 874
    globalThis.innerHeight = 402
    let noticeRectNow = { left: 292, top: 70, right: 582, bottom: 96.9, width: 290, height: 26.9 }
    const shiftingNotice = {
      classList: { contains: cls => cls === 'visible' },
      textContent: 'Rooms open · Invite pilots or switch mode',
      get offsetTop() { return noticeRectNow.top },
      get offsetHeight() { return noticeRectNow.height },
      getBoundingClientRect: () => noticeRectNow
    }
    const toggleInvite = {
      hidden: true,
      dataset: {},
      getBoundingClientRect: () => ({ left: 10, top: 10, right: 120, bottom: 40, width: 110, height: 30 })
    }
    globalThis.document = {
      documentElement: { classList: { contains: cls => cls === 'pilot-touch' } },
      createElement: () => makeRecorderCtx(64, 64).canvas,
      getElementById: id => (id === 'notice' ? shiftingNotice : id === 'hudInvite' ? toggleInvite : null),
      querySelector: () => null
    }
    const midRec = makeRecorderCtx(874, 402)
    const midApi = hud(midRec.canvas, undefined, { touch: true, dpr: 1 })
    const midAir = { x: 420, y: 120, z: 420, west: -420, north: -420 }
    const midMe = { id: 0, team: 0, role: 0, name: 'Pilot 6705', hp: 450, maxHp: 450, boost: 100, ammo: 6, sp: 0, weapon: 2, x: icc.x, y: midAir.y - 2.2, z: icc.z + 205, vx: 0, vy: 2, vz: 0, yaw: 0, pitch: 0 }
    const midCam = new PerspectiveCamera(65, 874 / 402, 0.14, 3500)
    midCam.position.set(midMe.x, midMe.y + 1.6, midMe.z)
    midCam.lookAt(icc.x, icc.h + 1, icc.z)
    midCam.updateMatrixWorld(true)
    const midState = { flight: true, pvp: false, activeCount: 1, score: [0, 0], remaining: 180, airspace: midAir, players: [midMe], time: 5 }
    const midTrack = { active: false, draw() {} }
    midApi.draw(midState, midMe, midCam, [], 0.016, 5.0, 'en', {}, midTrack, { touch: true, online: true, markers: true, weapon: 2, bank: 0 })
    const fwBefore = midApi.getLastHudRects().flightWarning
    assert.equal(fwBefore?.top, 105)
    toggleInvite.hidden = false
    toggleInvite.dataset = { placement: 'compact' }
    noticeRectNow = { left: 292, top: 80, right: 582, bottom: 106.9, width: 290, height: 26.9 }
    midApi.draw(midState, midMe, midCam, [], 0.016, 5.1, 'en', {}, midTrack, { touch: true, online: true, markers: true, weapon: 2, bank: 0 })
    const midFw = midApi.getLastHudRects().flightWarning
    assert.equal(midFw?.top, 115, `#hudInvite compact shift must re-measure #notice so flightWarning.top (${midFw?.top}) === 115 (0px overlap)`)
  } finally {
    if (prevDoc === undefined) delete globalThis.document
    else globalThis.document = prevDoc
    globalThis.innerWidth = prevW
    globalThis.innerHeight = prevH
  }
})

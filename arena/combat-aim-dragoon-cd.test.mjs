import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { Bone, PerspectiveCamera, Vector3 } from 'three'
import { arsenal, AMMO_SLOTS, ammoSlotOf } from './arsenal.mjs'
import { aimRangeForWeapon, chase, resolveCrosshairAim, solveAimForInput } from './chase.mjs'
import { PARTICLE_KIND } from './compute-fx.mjs'

const airspaceEntry = import.meta.resolve('./airspace.mjs')
const airspaceHook = registerHooks({
  load(url, context, next) {
    if (url !== airspaceEntry) return next(url, context)
    const result = buildSync({
      entryPoints: [fileURLToPath(airspaceEntry)], bundle: true, format: 'esm',
      write: false, external: ['three', 'three/*'], target: 'es2022'
    })
    return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
  }
})
const { emitKillComputeBurst } = await import(airspaceEntry)
airspaceHook.deregister()
import {
  BINARY_CMD_BYTES,
  BINARY_CMD_EX_BYTES,
  buttons,
  decodeBinaryCommand,
  decodeBinaryFrame,
  decodeFrame,
  decodeOpenWorldFrame,
  encodeBinaryCommand,
  encodeBinaryCommandEx,
  encodeBinaryFrame,
  encodeFrame,
  encodeOpenWorldFrame,
  parseCommand
} from './network-wire.mjs'
import { encodePilotName, encodePilotSlice } from './network-binary-ow.mjs'
import { createRenderWorkerGame } from './render-worker-client.mjs'
import { MSG, packFrameSnapshot, unpackFrameSnapshot } from './render-worker-protocol.mjs'
import { createMatch, join, step } from './sim.mjs'
import { computeSoftAutoAimStep, pickAutoLockTarget } from './sim-aim.mjs'
import {
  DRAGOON_PHASE_LAUNCH,
  DRAGOON_PHASE_ORBIT,
  DRAGOON_PHASE_RECALL,
  DRAGOON_SWARM_ACTIVE_SEC,
  DRAGOON_SWARM_CD_SEC,
  DRAGOON_SWARM_DURATION,
  DRAGOON_SWARM_LAUNCH_SEC,
  DRAGOON_SWARM_RADIUS,
  DRAGOON_SWARM_RECALL_SEC,
  getDragoonPods,
  getProjectiles
} from './sim-projectiles.mjs'
import { DRAGOON_FORMATIONS, setRigCombatState, weaponBlend } from './weapon-blend.mjs'

function openAirDuel(roleA = 0, roleB = 0) {
  const s = createMatch('pvp', 0.25)
  const p = join(s, 0, roleA, 'Alpha')
  const q = join(s, 1, roleB, 'Bravo')
  Object.assign(p, { x: 180, y: 80, z: 40, yaw: 0, pitch: 0, invuln: 0, boost: 100, passiveShield: false })
  Object.assign(q, { x: 180, y: 80, z: 10, yaw: Math.PI, pitch: 0, invuln: 0, boost: 100, passiveShield: false })
  const inputs = s.players.map(() => ({}))
  return {
    s, p, q, inputs,
    events: type => s.events.filter(e => e.type === type),
    tick: (n = 1, dt = 1 / 60) => step(s, inputs, n * dt)
  }
}

function makeRig() {
  const bones = [], byName = {}
  const add = (name, parent) => {
    const b = new Bone()
    b.name = name
    parent?.add(b)
    bones.push(b)
    byName[name] = b
    return b
  }
  const body = add('ZGMF-X20A', null)
  add('Helmet', body)
  add('Pelvis', body)
  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1
    const upper = add('Upper arm.' + side, body)
    const elbow = add('Elbow.' + side, upper)
    add('Guard.' + side, elbow)
    const wrist = add('Wrist.' + side, elbow)
    add('Set.' + side, wrist)
    add('Bloom.' + side, wrist)
    for (let i = 0; i < 4; i++) {
      const fan = add('Fan' + i + '.' + side, body)
      const plume = add('Plume' + i + '.' + side, fan)
      plume.position.set(s * 2, -i, -2)
      const veil = add('Veil' + i + '.' + side, fan)
      veil.scale.set(0.0001, 0.0001, 0.0001)
    }
  }
  const studio = {
    paint(f) {
      for (const side of ['L', 'R']) {
        for (let i = 0; i < 4; i++) {
          const s = side === 'L' ? 1 : -1
          byName['Plume' + i + '.' + side].position.set(s * 2, -i, -2)
          byName['Plume' + i + '.' + side].rotation.set(0, 0, 0)
          byName['Plume' + i + '.' + side].scale.set(1, 1, 1)
          byName['Veil' + i + '.' + side].scale.setScalar(f.id === 'wings' ? 1 : 0.0001)
        }
      }
    },
    reset() {}
  }
  return { bones, byName, body, studio }
}

test('#1 True Crosshair Aiming: zero 3P parallax misses across 1P, 3P Standard & 3P Distant, clamp behind pilot, twinSalvo convergence', () => {
  // Exact weapon ranges
  assert.equal(aimRangeForWeapon(5, false), 120)
  assert.equal(aimRangeForWeapon(5, true), 850)
  assert.equal(aimRangeForWeapon(2, false), 76)
  assert.equal(aimRangeForWeapon(6, false), 64)
  assert.equal(aimRangeForWeapon(7, false), 54)
  assert.equal(aimRangeForWeapon(8, false), 42)
  assert.equal(aimRangeForWeapon(1, false), 24)

  // Across 1P (cockpit), 3P Standard (view=0), and 3P Distant (view=1) at multiple distances,
  // steering the camera crosshair onto an enemy pilot makes solveAimForInput & chase.aim hit dead-center.
  for (const mode of ['cockpit', 'standard', 'distant']) {
    for (const dist of [8, 20, 45, 70]) {
      const { s, p, q, inputs, tick } = openAirDuel()
      q.x = p.x + 2.2
      q.y = p.y + 1.5
      q.z = p.z - dist
      const camera = new PerspectiveCamera(54, 16 / 9, 0.14, 3500)
      const follow = chase(camera)
      const view = mode === 'distant' ? 1 : 0
      if (mode === 'cockpit') follow.toggle()
      else if (mode === 'distant') follow.cycle()

      const inp = { yaw: 0, pitch: 0, weapon: 2, lock: false }
      const qCenter = new Vector3(q.x, q.y + 1.6, q.z)
      // Steer camera until crosshair NDC (0,0) rests squarely on enemy pilot q.
      for (let k = 0; k < 24; k++) {
        p.yaw = inp.yaw
        p.pitch = inp.pitch
        follow.update(p, inp, 1 / 60, [], k / 60, s, true)
        const ndc = qCenter.clone().project(camera)
        if (Math.hypot(ndc.x, ndc.y) < 1e-5) break
        const slope = Math.tan((camera.fov * Math.PI) / 360)
        inp.yaw += Math.atan(ndc.x * slope * camera.aspect)
        inp.pitch += Math.atan(ndc.y * slope)
      }
      const ndcFinal = qCenter.clone().project(camera)
      assert.ok(Math.hypot(ndcFinal.x, ndcFinal.y) < 1e-3, `${mode} @${dist}u crosshair must be centered on q`)
      assert.equal(follow.aim.hitKind, 'pilot', `${mode} @${dist}u chase.aim must detect enemy pilot`)
      assert.equal(follow.aim.targetId, q.id)

      // Analytical 0ms solver (shared with OffscreenCanvas Worker mode) must agree closely.
      const solved = solveAimForInput(p, inp, s, { cockpit: mode === 'cockpit', view, aspect: 16 / 9, scoped: false, side: follow.side })
      assert.equal(solved.hitKind, 'pilot', `${mode} @${dist}u solveAimForInput must detect enemy pilot`)
      assert.equal(solved.targetId, q.id)

      // Firing w2 with converged aimYaw/aimPitch/aimPoint hits q cleanly at every distance!
      inputs[0] = { ...inp, fire: true, aimYaw: solved.yaw, aimPitch: solved.pitch, aimX: solved.x, aimY: solved.y, aimZ: solved.z }
      tick(1)
      inputs[0] = { ...inp, fire: false }
      tick(Math.ceil((dist / 160) * 60) + 6)
      assert.ok(q.hp < q.maxHp, `${mode} @${dist}u converged w2 shot must hit enemy pilot under crosshair`)
    }
  }

  // Min-distance 3P clamp: enemy behind pilot (dot(hit - pivot, camDir) < 4.5) must NEVER invert launch direction!
  const behind = openAirDuel()
  const pivot = { x: behind.p.x, y: behind.p.y + 1.6, z: behind.p.z }
  const camPos = { x: behind.p.x + 2.4, y: behind.p.y + 3.9, z: behind.p.z + 9.2 }
  const camDir = new Vector3(0, 0, -1)
  // Place enemy directly on the camera ray BEHIND the pilot (between camera and pilot).
  behind.q.x = camPos.x
  behind.q.y = camPos.y - 1.6
  behind.q.z = behind.p.z + 3.0
  const clamped = resolveCrosshairAim(camPos, camDir, pivot, behind.s, behind.p, 2, false)
  const aheadDot = (clamped.x - pivot.x) * camDir.x + (clamped.y - pivot.y) * camDir.y + (clamped.z - pivot.z) * camDir.z
  assert.ok(aheadDot >= 4.5 - 1e-4, `3P aimPoint must stay >=4.5u ahead of pilot (got ${aheadDot})`)
  assert.notEqual(clamped.targetId, behind.q.id, 'enemy behind pilot must not hijack 3P crosshair ray')

  // World wall hit (obstruction) resolves hitKind === 'world' before far sky.
  const wallDuel = openAirDuel()
  Object.assign(wallDuel.p, { x: 12, y: 0, z: 30, yaw: Math.PI })
  Object.assign(wallDuel.q, { x: 12, y: 0, z: 90, yaw: 0 })
  const wallAim = resolveCrosshairAim(
    { x: 12, y: 1.6, z: 30 },
    { x: 0, y: 0, z: 1 },
    { x: 12, y: 1.6, z: 30 },
    wallDuel.s,
    wallDuel.p,
    2,
    false
  )
  assert.equal(wallAim.hitKind, 'world')
  assert.ok(wallAim.distance < 10, `expected wall obstruction within 10u, got ${wallAim.distance}`)

  // twinSalvo() converges BOTH ±0.55u muzzles directly onto aimPoint instead of flying permanently parallel!
  const tv = openAirDuel()
  tv.q.z = tv.p.z - 25
  const targetPt = { x: tv.q.x, y: tv.q.y + 1.6, z: tv.q.z }
  tv.inputs[0] = {
    weapon: 2, fire: true, twinSalvoMode: true,
    aimYaw: 0, aimPitch: 0, aimX: targetPt.x, aimY: targetPt.y, aimZ: targetPt.z
  }
  tv.tick(1)
  const bolts = getProjectiles(tv.s).filter(b => b.weapon === 2)
  assert.equal(bolts.length, 2, 'twinSalvo spawns 2 bolts')
  assert.ok(bolts[0].vx * bolts[1].vx < 0, 'left and right ±0.55u bolts must converge inward toward aimPoint')
  // Project both bolts forward to targetPt.z: both should meet right at targetPt.x!
  for (const b of bolts) {
    const tToZ = (targetPt.z - b.z) / b.vz
    const xAtTarget = b.x + b.vx * tToZ
    assert.ok(Math.abs(xAtTarget - targetPt.x) < 0.08, `twinSalvo bolt must converge to aimPoint.x (err=${Math.abs(xAtTarget - targetPt.x)})`)
  }
})

test('#2 & #9 WYSIWYG SDGO Hold-RMB Auto-Aim: zero silent bullet-bending, PC aimAssist=false, w5 Scope never leaks auto-lock even while dashing', () => {
  // WYSIWYG: off-crosshair shot misses honestly on PC (no silent bullet bending, aimAssist === false).
  const miss = openAirDuel()
  miss.q.x = miss.p.x + 2.4 // outside PILOT_HIT_RADIUS (1.55u)
  miss.q.z = miss.p.z - 30
  miss.inputs[0] = { weapon: 2, lock: true, autoLock: true, fire: true }
  miss.tick(1)
  assert.equal(miss.p.target, miss.q.id, 'target acquired in forward cone')
  const proj = getProjectiles(miss.s)[0]
  assert.ok(proj)
  assert.equal(proj.aimAssist, false, 'PC must never get silent aimAssist=true')
  assert.ok(Math.abs(proj.vx) < 1e-4, 'WYSIWYG: zero silent bullet-bending toward off-crosshair target')
  miss.inputs[0] = { weapon: 2, lock: true, autoLock: true, fire: false }
  miss.tick(20)
  assert.equal(miss.q.hp, miss.q.maxHp, 'off-crosshair shot must honestly miss')

  // Mobile touch aimAssist=true is explicitly preserved only when requested by touch input.
  const mobile = openAirDuel()
  mobile.inputs[0] = { weapon: 2, fire: true, aimAssist: true }
  mobile.tick(1)
  assert.equal(getProjectiles(mobile.s)[0].aimAssist, true, 'explicit mobile touch aimAssist stays enabled')

  // w5 Linked Heavy Rifle: Hold-RMB is strictly 2x-16x Sniper Scope — NEVER acquires auto-lock even when dashing!
  for (const dashing of [false, true]) {
    const sn = openAirDuel()
    sn.p.dashing = dashing
    sn.inputs[0] = { weapon: 5, lock: true, autoLock: true, boost: dashing }
    sn.tick(1)
    assert.equal(sn.p.target, -1, `w5 (dashing=${dashing}) must NEVER leak auto-lock`)
    assert.equal(pickAutoLockTarget(sn.s, sn.p, sn.inputs[0]), -1)
  }

  // All other 5 weapons (w1, w2, w6, w7, w8) support Hold-RMB SDGO auto-lock and immediately drop on RMB release.
  for (const w of [1, 2, 6, 7, 8]) {
    const d = openAirDuel()
    d.q.z = d.p.z - 20
    d.inputs[0] = { weapon: w, lock: true, autoLock: true }
    d.tick(1)
    assert.equal(d.p.target, d.q.id, `w${w} Hold-RMB must acquire target`)
    d.inputs[0] = { weapon: w, lock: false, autoLock: true }
    d.tick(1)
    assert.equal(d.p.target, -1, `w${w} releasing RMB must immediately drop lock`)
  }

  // SDGO tracking feel: crisp convergence on strafing target, gentle blend on mouse tremor, out-turned by extreme point-blank dash.
  const me = { x: 0, y: 10, z: 0 }
  const strafer = { x: Math.sin(0.28) * 30, y: 10, z: -Math.cos(0.28) * 30, vx: 10, vy: 0, vz: 0 }
  const strafeStep = computeSoftAutoAimStep({ me, target: strafer, yaw: 0, pitch: 0, dt: 1 / 60 })
  assert.ok(strafeStep && strafeStep.dyaw / (1 / 60) > 2.2, `SDGO tracking must track normal strafer crisply (got ${strafeStep?.dyaw * 60} rad/s)`)

  const tremorStep = computeSoftAutoAimStep({
    me, target: strafer, yaw: 0, pitch: 0, dt: 1 / 60,
    lastUserLook: { at: 960, dx: -5, dy: 2 }, nowMs: 1000
  })
  assert.ok(tremorStep && tremorStep.dyaw > 0, 'slight hand tremor blends instead of suppressing RMB lock')

  const hardFlick = computeSoftAutoAimStep({
    me, target: strafer, yaw: 0, pitch: 0, dt: 1 / 60,
    lastUserLook: { at: 960, dx: -30, dy: 0 }, nowMs: 1000
  })
  assert.equal(hardFlick, null, 'deliberate opposing mouse flick immediately overrides tracking')

  const pointBlankDash = { x: Math.sin(0.25) * 9, y: 10, z: -Math.cos(0.25) * 9, vx: 48, vy: 0, vz: 0 }
  const pbStep = computeSoftAutoAimStep({ me, target: pointBlankDash, yaw: 0, pitch: 0, dt: 1 / 60 })
  assert.ok(pbStep && pbStep.speedFactor < 0.2, `extreme point-blank dash must visibly out-turn tracking (speedFactor=${pbStep?.speedFactor})`)
})

test('#3 & #6 DRAGOON Dual Mode: separate bit 10/16, distinct 4+4 formations, 3-phase Swarm flight, no-target dryFire, Empty+CD lockout, Worker pod forwarding', async () => {
  // 1. Bit-10 (dragoonMode) vs Bit-16 (twinSalvoMode) NEVER collide across JSON & binary codecs!
  const cmd = {
    seq: 55, mx: 0, mz: 0, yaw: 0.2, pitch: -0.1, weapon: 2,
    fire: false, lock: false, jump: false, boost: false, dive: false, ping: false,
    guard: 0, stow: false, passiveShield: true, dragoonMode: 1, twinSalvoMode: true,
    castUlt: false, castSkill: false, mobilityMode: 0, aimAssist: false, autoLock: true
  }
  const bits = buttons(cmd)
  assert.equal(bits & 1024, 1024)
  assert.equal(bits & 65536, 65536)
  for (const decoded of [
    parseCommand([55, 0, 0, 0.2, -0.1, bits, 2]),
    decodeBinaryCommand(encodeBinaryCommand(cmd)),
    decodeBinaryCommand(encodeBinaryCommandEx(cmd, 1.0, 20))
  ]) {
    assert.equal(decoded.weapon, 2)
    assert.equal(decoded.dragoonMode, 1, 'w2 twinSalvoMode must NEVER clobber dragoonMode')
    assert.equal(decoded.twinSalvoMode, true)
  }
  // Verify in sim: switching to w2 with twinSalvoMode preserves p.dragoonMode === 1!
  const modeKeep = openAirDuel()
  modeKeep.inputs[0] = { weapon: 6, dragoonMode: 1 }
  modeKeep.tick(2)
  assert.equal(modeKeep.p.dragoonMode, 1)
  modeKeep.inputs[0] = { weapon: 2, dragoonMode: 1, twinSalvoMode: true }
  modeKeep.tick(2)
  assert.equal(modeKeep.p.dragoonMode, 1)

  // 2. Distinct 3P 4+4 formations in weaponBlend: Mode 0 (Ready Above) vs Mode 1 (Swarm Ready Side-by-Side)
  assert.equal(DRAGOON_FORMATIONS.above.length, 4)
  assert.equal(DRAGOON_FORMATIONS.side.length, 4)
  const rig = makeRig()
  setRigCombatState(null)
  const blend = weaponBlend({ bones: rig.bones, byName: rig.byName }, {}, rig.studio)
  const baseFrame = { x: 0, y: 0, z: 0, dx: 0, dy: 0, air: 0, stride: 0, clock: 0, dt: 1 / 60, panels: { L: 0, R: 0 }, shield: 0, guarding: false, cover: '', draw: 1, pilotId: 0 }

  // Mode 0: Ready Above (compact overhead stacked 4+4: y in [4.2, 6.6], |x| in [1.4, 3.2])
  blend.paint({ ...baseFrame, id: 'wings', dragoonMode: 0, phase: 'ready', clip: 'Aurora', t: 0 }, null, true)
  rig.body.updateMatrixWorld(true)
  const mode0Pos = []
  for (let i = 0; i < 4; i++) {
    for (const side of ['L', 'R']) {
      const p = new Vector3().setFromMatrixPosition(rig.byName['Plume' + i + '.' + side].matrixWorld)
      const fwd = new Vector3(0, 1, 0).transformDirection(rig.byName['Plume' + i + '.' + side].matrixWorld)
      assert.ok(p.y >= 4.2 && p.y <= 6.6, `Mode 0 Plume${i}.${side} y=${p.y} must be overhead [4.2..6.6]`)
      assert.ok(Math.abs(p.x) >= 1.4 && Math.abs(p.x) <= 3.2, `Mode 0 Plume${i}.${side} |x|=${Math.abs(p.x)} must be compact [1.4..3.2]`)
      assert.ok(fwd.z > 0.99, `Mode 0 Plume${i}.${side} must point forward`)
      mode0Pos.push(p)
    }
  }

  // Mode 1: Swarm Ready (wide horizontal side-by-side 4+4: |x| in [4.2, 8.2], y in [1.8, 3.0])
  for (let f = 0; f < 45; f++) {
    blend.paint({ ...baseFrame, clock: f / 60, id: 'wings', dragoonMode: 1, phase: 'ready', clip: 'Aurora', t: 0 }, null, true)
  }
  rig.body.updateMatrixWorld(true)
  for (let i = 0; i < 4; i++) {
    for (const side of ['L', 'R']) {
      const p = new Vector3().setFromMatrixPosition(rig.byName['Plume' + i + '.' + side].matrixWorld)
      const fwd = new Vector3(0, 1, 0).transformDirection(rig.byName['Plume' + i + '.' + side].matrixWorld)
      assert.ok(Math.abs(p.x) >= 4.2 && Math.abs(p.x) <= 8.2, `Mode 1 Plume${i}.${side} |x|=${Math.abs(p.x)} must be wide [4.2..8.2]`)
      assert.ok(p.y >= 1.8 && p.y <= 3.0, `Mode 1 Plume${i}.${side} y=${p.y} must be mid-chest [1.8..3.0]`)
      assert.ok(fwd.z > 0.99, `Mode 1 Plume${i}.${side} must point forward`)
    }
  }

  // 3. Mode 1 Swarm with NO valid target in range/LOS emits dryFire, spawns 0 pods, keeps full w6 ammo (8)!
  const noTgt = openAirDuel()
  noTgt.q.z = noTgt.p.z - 120 // out of 64u range
  noTgt.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true }
  noTgt.tick(10)
  assert.equal(getDragoonPods(noTgt.s).length, 0, 'no target in range must NOT launch Swarm or fall back to Follow Fire')
  assert.ok(noTgt.events('dryFire').some(e => e.weapon === 6), 'must emit dryFire cue')
  assert.equal(noTgt.p.weaponAmmo[6], 8, 'dryFire must preserve w6 ammo')
  assert.equal(noTgt.p.dragoonSwarmCd, 0, 'dryFire must not start Swarm CD')

  // 4. Full 3-phase Swarm flight lifecycle + Empty & 10.0s CD Lockout + non-DRAGOON usability
  const sw = openAirDuel()
  sw.q.z = sw.p.z - 36
  sw.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  sw.tick(8) // prime + launch
  const launchPods = getDragoonPods(sw.s)
  assert.equal(launchPods.length, 8, 'Swarm spawns all 8 pods')
  assert.ok(launchPods.every(pod => pod.phase === DRAGOON_PHASE_LAUNCH), 'pods start in Phase 0 LAUNCH_TRANSIT')
  // Immediately after spawn, pods start near the owner Gundam's wings (NOT teleported onto target 36u away!)
  for (const pod of launchPods) {
    const distFromOwner = Math.hypot(pod.x - sw.p.x, pod.z - sw.p.z)
    assert.ok(distFromOwner < 20, `Phase 0 pod must fly out from owner Gundam wings (dist=${distFromOwner})`)
  }
  // Empty + CD lockout set immediately
  assert.equal(sw.p.weaponAmmo[6], 0, 'launching Swarm empties w6 ammo to 0')
  assert.equal(sw.p.ammo, 0)
  assert.ok(sw.p.dragoonSwarmLeft > 5.5 && sw.p.dragoonSwarmLeft <= DRAGOON_SWARM_ACTIVE_SEC)
  assert.ok(sw.p.dragoonSwarmCd > 9.5 && sw.p.dragoonSwarmCd <= DRAGOON_SWARM_CD_SEC)

  // Non-DRAGOON weapon (w2) remains 100% usable while Swarm is deployed!
  sw.inputs[0] = { weapon: 2, fire: true }
  sw.tick(10)
  assert.ok(sw.events('shot').some(e => e.weapon === 2), 'w2 must remain 100% usable while Swarm attacks')

  // Advance past LAUNCH_TRANSIT (0.50s) -> Phase 1 ORBIT_ATTACK around target at radius ~4.4u!
  sw.inputs[0] = { weapon: 6, dragoonMode: 0, fire: true } // attempt Follow Fire during CD -> MUST BE BLOCKED!
  sw.tick(35)
  const orbitPods = getDragoonPods(sw.s)
  assert.equal(orbitPods.length, 8)
  assert.ok(orbitPods.every(pod => pod.phase === DRAGOON_PHASE_ORBIT), 'pods enter Phase 1 ORBIT_ATTACK after 0.50s')
  for (const pod of orbitPods) {
    const r = Math.hypot(pod.x - sw.q.x, pod.z - sw.q.z)
    assert.ok(Math.abs(r - DRAGOON_SWARM_RADIUS) < 0.8, `orbit radius should be ~${DRAGOON_SWARM_RADIUS}u (got ${r})`)
  }
  assert.equal(sw.events('dragoon').filter(e => e.combo === 0).length, 0, 'Follow Fire MUST be locked out while Swarm CD > 0')
  assert.equal(sw.p.weaponAmmo[6], 0, 'w6 ammo stays 0 during Swarm CD')

  // Advance near end of ORBIT_ATTACK (total ~6.05s) -> Phase 2 RECALL_TRANSIT flying back to owner!
  sw.inputs[0] = {}
  sw.tick(Math.ceil((DRAGOON_SWARM_DURATION + 0.05) * 60))
  const recallPods = getDragoonPods(sw.s)
  assert.ok(recallPods.length > 0 && recallPods.every(pod => pod.phase === DRAGOON_PHASE_RECALL), 'pods enter Phase 2 RECALL_TRANSIT on expiry')

  // Advance past RECALL_TRANSIT (0.55s) -> pods dock & vanish, but post-return recharge CD (~3.4s) STILL locks w6!
  sw.tick(Math.ceil((DRAGOON_SWARM_RECALL_SEC + 0.15) * 60))
  assert.equal(getDragoonPods(sw.s).length, 0, 'recalled pods dock and despawn')
  assert.ok(sw.p.dragoonSwarmCd > 1.5, `post-return cooldown must remain active (got ${sw.p.dragoonSwarmCd})`)
  assert.equal(sw.p.weaponAmmo[6], 0, 'w6 stays empty until full 10.0s CD finishes')
  sw.inputs[0] = { weapon: 6, dragoonMode: 0, fire: true }
  sw.tick(10)
  assert.equal(sw.events('dragoon').filter(e => e.combo === 0).length, 0, 'Follow Fire remains blocked during post-return CD')

  // Advance until full 10.0s CD finishes -> w6 refills to 8 and can fire again!
  sw.inputs[0] = {}
  sw.tick(Math.ceil((sw.p.dragoonSwarmCd + 0.15) * 60))
  assert.equal(sw.p.dragoonSwarmCd, 0)
  assert.equal(sw.p.weaponAmmo[6], 8, 'w6 refills to full 8 when Swarm CD finishes')
  sw.inputs[0] = { weapon: 6, dragoonMode: 0, fire: true }
  sw.tick(8)
  assert.equal(sw.events('dragoon').filter(e => e.combo === 0).length, 1, 'w6 unlocks after Swarm CD ends')

  // Early target death triggers immediate Phase 2 RECALL_TRANSIT!
  const early = openAirDuel()
  early.inputs[0] = { weapon: 6, dragoonMode: 1, fire: true, lock: true }
  early.tick(40) // in Phase 1 ORBIT_ATTACK
  assert.ok(getDragoonPods(early.s).every(pod => pod.phase === DRAGOON_PHASE_ORBIT))
  early.q.hp = 0
  early.q.respawn = 3.5
  early.q.deaths++
  early.inputs[0] = {}
  early.tick(2)
  assert.ok(getDragoonPods(early.s).length > 0 && getDragoonPods(early.s).every(pod => pod.phase === DRAGOON_PHASE_RECALL), 'target death must trigger immediate RECALL_TRANSIT')

  // 5. Render Worker client forwards ALL dragoonPods fields (index, hp, maxHp, phase, id, team, vx/vy/vz, etc.)
  const posted = []
  class MockWorker {
    postMessage(msg) {
      posted.push(msg)
      if (msg.type === MSG.INIT) {
        queueMicrotask(() => this.onmessage?.({ data: { type: MSG.READY, meta: { backend: 'webgpu', isWebGPU: true }, q: 2 } }))
      }
    }
    terminate() {}
  }
  const fakeCanvas = { transferControlToOffscreen: () => ({}) }
  const proxy = await createRenderWorkerGame(fakeCanvas, { renderWorker: '/w.js' }, null, null, null, { Worker: MockWorker })
  const podSample = {
    id: 42, owner: 0, team: 0, index: 3, slot: 3, mode: 1, phase: 2,
    hp: 19, maxHp: 28, x: 10, y: 20, z: -30, vx: 4, vy: 1, vz: -8,
    yaw: 0.5, pitch: -0.2, fireCd: 0.1, target: 1, age: 1.5, life: 6.0
  }
  proxy.draw(
    { time: 1, players: [sw.p], dragoonPods: [podSample], damageChunks: [] },
    sw.p, [], { yaw: 0, pitch: 0, weapon: 6 }, 1 / 60, false, { reduced: false, weather: 'auto' }
  )
  const frameMsg = posted.find(m => m.type === MSG.FRAME_CMD)
  assert.ok(frameMsg?.dragoonPods?.length === 1)
  const fwdPod = frameMsg.dragoonPods[0]
  assert.equal(fwdPod.id, 42)
  assert.equal(fwdPod.index, 3)
  assert.equal(fwdPod.hp, 19)
  assert.equal(fwdPod.maxHp, 28)
  assert.equal(fwdPod.phase, 2)
  assert.equal(fwdPod.team, 0)
  assert.equal(fwdPod.mode, 1)
  assert.equal(fwdPod.vx, 4)
  assert.equal(fwdPod.vy, 1)
  assert.equal(fwdPod.vz, -8)
  proxy.dispose()
})

test('#7 Independent Per-Weapon Ammo & Cooldown Slots + Background Reload + Full Network/Worker Sync', () => {
  // Exact per-weapon arsenal specs
  assert.equal(arsenal[8].maxAmmo, 3); assert.equal(arsenal[8].cost, 1); assert.equal(arsenal[8].reloadSec, 3.0)
  assert.equal(arsenal[5].maxAmmo, 6); assert.equal(arsenal[5].cost, 1); assert.equal(arsenal[5].reloadSec, 1.9)
  assert.equal(arsenal[6].maxAmmo, 8); assert.equal(arsenal[6].cost, 2); assert.equal(arsenal[6].reloadSec, 1.5)
  assert.equal(arsenal[1].maxAmmo, 0); assert.equal(arsenal[1].cost, 0); assert.equal(arsenal[1].heavySlashCd, 1.1)
  assert.equal(arsenal[2].maxAmmo, 12); assert.equal(arsenal[2].cost, 1); assert.equal(arsenal[2].reloadSec, 0.75)
  assert.equal(arsenal[7].maxAmmo, 6); assert.equal(arsenal[7].cost, 1); assert.equal(arsenal[7].reloadSec, 1.6)
  assert.equal(ammoSlotOf(9), 2); assert.equal(ammoSlotOf(10), 2)
  assert.deepEqual(AMMO_SLOTS, [2, 5, 6, 7, 8])

  // Firing w8 NEVER drains w5 or w2, and swapping to w2 fires immediately after 0.12s global cadence!
  const d = openAirDuel()
  d.inputs[0] = { weapon: 8, fire: true }
  d.tick(20) // w8 windup 0.3s (18 ticks) + discharge
  assert.equal(d.p.weaponAmmo[8], 2, 'w8 spends 1 of 3')
  assert.equal(d.p.weaponAmmo[5], 6, 'w5 magazine untouched')
  assert.equal(d.p.weaponAmmo[2], 12, 'w2 magazine untouched')
  assert.ok(d.p.weaponCd[8] > 0.6, 'w8 has independent recovery CD')

  // Immediately swap to w2 and fire within 0.2s (long before w8 0.88s recovery ends!)
  d.inputs[0] = { weapon: 2, fire: true }
  d.tick(10) // 0.167s > 0.12s global cadence
  assert.ok(d.events('shot').some(e => e.weapon === 2), 'w2 fires immediately after 0.12s swap cadence')
  assert.equal(d.p.weaponAmmo[2], 11)
  assert.equal(d.p.ammo, 11)
  assert.equal(d.p.maxAmmo, 12)

  // Stowed/inactive weapon (w8) reloads independently in the background while holding w2!
  d.inputs[0] = { weapon: 2, fire: false }
  d.tick(60 * 4) // 4.0s (> w8 reloadDelay 0.6 + reloadSec 3.0 = 3.6s)
  assert.equal(d.p.weaponAmmo[8], 3, 'w8 reloaded in the background while w2 was equipped')
  assert.equal(d.p.weaponAmmo[2], 12, 'w2 also reloaded to full')

  // Heavy Slash exposes 1.1s cooldown on p.weaponCd[1]
  d.q.z = d.p.z - 8
  d.inputs[0] = { weapon: 1, boost: true, fire: true }
  d.tick(2)
  assert.ok(d.p.weaponCd[1] > 0.9 && d.p.weaponCd[1] <= 1.15, `expected heavySlashCd on weaponCd[1], got ${d.p.weaponCd[1]}`)

  // Full roundtrip across JSON, SGF3 binary, SGF4 open-world binary, and render-worker-protocol!
  d.p.weaponAmmo[2] = 7
  d.p.weaponAmmo[5] = 4
  d.p.weaponAmmo[6] = 0
  d.p.weaponAmmo[7] = 5
  d.p.weaponAmmo[8] = 1
  d.p.weaponCd[1] = 0.85
  d.p.weaponCd[8] = 0.55
  d.p.weaponReloadFrac[5] = 0.62
  d.p.dragoonSwarmLeft = 3.2
  d.p.dragoonSwarmCd = 7.4
  d.p.dragoonSwarmCdMax = 10
  d.p.weapon = 2
  d.p.ammo = 7
  d.p.maxAmmo = 12
  d.s.dragoonPods = [{ id: 1, owner: 0, team: 0, index: 0, mode: 1, phase: 2, hp: 28, maxHp: 28, x: 5, y: 10, z: -15, yaw: 0, pitch: 0, target: 1 }]

  const jsonDec = decodeFrame(JSON.parse(encodeFrame(d.s)))
  const sgf3Dec = decodeBinaryFrame(encodeBinaryFrame(d.s))
  const owSlices = d.s.players.filter(pl => !pl.vacant).map(pl => encodePilotSlice(pl, encodePilotName(pl.name), true))
  const sgf4Bytes = encodeOpenWorldFrame({
    state: d.s, seq: 1, baseSeq: 0, activeCount: 2,
    slices: owSlices, vacated: [], distant: [], events: [], damagePatch: null
  })
  const sgf4Dec = decodeOpenWorldFrame(sgf4Bytes, [], null)
  const workerDec = unpackFrameSnapshot(packFrameSnapshot({ seq: 1, state: d.s, me: d.p, input: { weapon: 2, twinSalvoMode: true } }))

  for (const [label, dec] of [['JSON', jsonDec], ['SGF3', sgf3Dec], ['SGF4', sgf4Dec], ['Worker', workerDec]]) {
    const dp = dec.players ? dec.players[0] : dec.state.players[0]
    assert.equal(dp.weaponAmmo[2], 7, `${label} weaponAmmo[2]`)
    assert.equal(dp.weaponAmmo[5], 4, `${label} weaponAmmo[5]`)
    assert.equal(dp.weaponAmmo[6], 0, `${label} weaponAmmo[6]`)
    assert.equal(dp.weaponAmmo[7], 5, `${label} weaponAmmo[7]`)
    assert.equal(dp.weaponAmmo[8], 1, `${label} weaponAmmo[8]`)
    assert.ok(Math.abs(dp.weaponCd[1] - 0.85) < 0.05, `${label} weaponCd[1]`)
    assert.ok(Math.abs(dp.weaponCd[8] - 0.55) < 0.05, `${label} weaponCd[8]`)
    assert.ok(Math.abs(dp.weaponReloadFrac[5] - 0.62) < 0.05, `${label} weaponReloadFrac[5]`)
    assert.ok(Math.abs(dp.dragoonSwarmLeft - 3.2) < 0.1, `${label} dragoonSwarmLeft`)
    assert.ok(Math.abs(dp.dragoonSwarmCd - 7.4) < 0.1, `${label} dragoonSwarmCd`)
  }
  assert.equal(jsonDec.dragoonPods[0].phase, 2, 'JSON preserves pod phase')
  assert.equal(sgf3Dec.dragoonPods[0].phase, 2, 'SGF3 preserves pod phase')
  assert.equal(sgf4Dec.dragoonPods[0].phase, 2, 'SGF4 preserves pod phase')
  assert.equal(workerDec.input.twinSalvoMode, 1, 'Worker protocol preserves twinSalvoMode')
})

test('#4 & #10 Camera Kill Trauma + Damage-Scaled Hit Punch (1P, 3P & Scoped) + Multi-Layer Radial GPU ComputeFX Kill Burst', () => {
  // #4 Camera Trauma across 1P, 3P, AND Scoped views!
  for (const mode of ['1P', '3P', 'scoped']) {
    const setupCam = () => {
      const camera = new PerspectiveCamera(54, 16 / 9, 0.14, 3500)
      const follow = chase(camera)
      if (mode === '1P') follow.toggle()
      const me = { id: 0, team: 0, hp: 450, maxHp: 450, x: 0, y: 20, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, dashing: false, target: -1, weapon: mode === 'scoped' ? 5 : 2 }
      const foe = { id: 1, team: 1, hp: 450, maxHp: 450, x: 18, y: 20, z: -12, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }
      const state = { time: 1, players: [me, foe], damageChunks: [] }
      const input = { yaw: 0, pitch: 0, weapon: me.weapon, lock: mode === 'scoped' }
      // Warm up scope open if scoped mode
      let t = 1
      for (let i = 0; i < (mode === 'scoped' ? 24 : 4); i++) {
        t += 1 / 60
        state.time = t
        follow.update(me, input, 1 / 60, [], t, state, false)
      }
      return { camera, follow, me, foe, state, input, getT: () => t, step: (evs) => { t += 1 / 60; state.time = t; follow.update(me, input, 1 / 60, evs, t, state, false) } }
    }

    // (a) Kill trauma: produces noticeable FOV snap + angular trauma vs baseline
    const base = setupCam()
    base.step([])
    const baseDir = base.camera.getWorldDirection(new Vector3())
    const baseRight = new Vector3(1, 0, 0).applyQuaternion(base.camera.quaternion)
    const baseFov = base.camera.fov

    const killRun = setupCam()
    killRun.step([{ type: 'kill', id: 0, target: 1, x: 18, y: 21.6, z: -12 }])
    killRun.step([])
    const killDir = killRun.camera.getWorldDirection(new Vector3())
    const killRight = new Vector3(1, 0, 0).applyQuaternion(killRun.camera.quaternion)
    assert.ok(killRun.camera.fov < baseFov - 0.5, `${mode} kill must deliver FOV trauma punch (base=${baseFov}, kill=${killRun.camera.fov})`)
    assert.ok(
      killDir.angleTo(baseDir) > 0.002 || Math.abs(killRight.y - baseRight.y) > 0.002,
      `${mode} kill must trigger angular camera trauma`
    )

    // (b) Incoming hit scaling: heavy unblocked hit > blocked metallic thud, with directional flinch away from right-side attacker!
    const blockedRun = setupCam()
    blockedRun.step([{ type: 'hit', id: 1, target: 0, amount: 180, blocked: true, x: 0, y: 21.6, z: 0 }])
    const heavyRun = setupCam()
    heavyRun.step([{ type: 'hit', id: 1, target: 0, amount: 220, blocked: false, x: 0, y: 21.6, z: 0 }])
    const blockedTilt = Math.abs(new Vector3(1, 0, 0).applyQuaternion(blockedRun.camera.quaternion).y - baseRight.y)
    const heavyTilt = Math.abs(new Vector3(1, 0, 0).applyQuaternion(heavyRun.camera.quaternion).y - baseRight.y)
    const heavyPitchDelta = heavyRun.camera.getWorldDirection(new Vector3()).angleTo(baseDir)
    assert.ok(heavyTilt > blockedTilt * 1.8, `${mode} heavy unblocked hit (${heavyTilt}) must shake/flinch much harder than blocked (${blockedTilt})`)
    assert.ok(heavyPitchDelta > 0.004, `${mode} unblocked hit must apply angular camera punch`)
  }

  // #10 Radial multi-layer GPU ComputeFX kill burst: PLASMA + radial SPARK + EMBER + DEBRIS!
  const calls = []
  const mockComputeFx = {
    active: true,
    spawnBurst(x, y, z, vx, vy, vz, count, kind, color, size) {
      calls.push({ x, y, z, vx, vy, vz, count, kind, color, size })
      return count
    }
  }
  const totalSpawned = emitKillComputeBurst(mockComputeFx, 10, 20, -30)
  assert.ok(totalSpawned >= 200, `expected rich multi-layer kill burst (>=200 particles), got ${totalSpawned}`)
  const kinds = new Set(calls.map(c => c.kind))
  assert.equal(kinds.has(PARTICLE_KIND.PLASMA), true, 'kill burst must include PLASMA core')
  assert.equal(kinds.has(PARTICLE_KIND.SPARK), true, 'kill burst must include SPARK spray')
  assert.equal(kinds.has(PARTICLE_KIND.EMBER), true, 'kill burst must include EMBER plumes')
  assert.equal(kinds.has(PARTICLE_KIND.DEBRIS), true, 'kill burst must include DEBRIS shrapnel')
  // Verify genuinely radial outward horizontal velocities (both +vx/-vx and +vz/-vz, not plain (0, 4, 0)!)
  const sparks = calls.filter(c => c.kind === PARTICLE_KIND.SPARK)
  assert.ok(sparks.some(s => s.vx > 15) && sparks.some(s => s.vx < -15), 'sparks must spray radially in ±X')
  assert.ok(sparks.some(s => s.vz > 15) && sparks.some(s => s.vz < -15), 'sparks must spray radially in ±Z')
})

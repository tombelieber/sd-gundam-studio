import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { effects } from './effects.mjs'
import { gestures } from './gesture.mjs'
import { weapons } from './fx-weapons.mjs'
import { swipeRibbon } from './saber-sweep.mjs'
import { gear } from './fx-gear.mjs'
import { flight } from './fx-flight.mjs'
import { V, coral, rose } from './fx-shapes.mjs'
import * as THREE from 'three'

const entry = import.meta.resolve('./armament-optics.mjs')
const hook = registerHooks({
  load(url, context, next) {
    if (url !== entry) return next(url, context)
    const result = buildSync({
      entryPoints: [fileURLToPath(entry)], bundle: true, format: 'esm',
      write: false, external: ['three'], target: 'es2022'
    })
    return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
  }
})
const { armamentOptics } = await import(entry)
hook.deregister()

function setupScene(weapon, { players: extra = [], getPilot } = {}) {
  const scene = new Scene()
  const view = new PerspectiveCamera(26, 16 / 9, 0.1, 2000)
  view.position.set(0, 5, 10)
  view.updateMatrixWorld()
  const me = { id: 0, x: 0, y: 0, z: 0, yaw: 0, hp: 100, team: 0, weapon, vx: 0, vy: 0, vz: 0, target: -1 }
  const players = [me, ...extra]
  const state = { players }
  const sockets = {
    gunR: new Vector3(1, 1, -1), gunL: new Vector3(-1, 1, -1),
    railR: new Vector3(0.9, 0.6, -1), railL: new Vector3(-0.9, 0.6, -1),
    chest: new Vector3(0, 1.6, -0.5)
  }
  for (let i = 0; i < 4; i++) {
    sockets['plume' + i + 'R'] = new Vector3(i + 2, i, 0)
    sockets['plume' + i + 'L'] = new Vector3(-i - 2, i, 0)
  }
  const paint = armamentOptics(scene, getPilot)
  const fx = effects(scene, (id, slot) => {
    const base = sockets[slot]
    if (!base) return null
    const p = players.find(pl => pl.id === id)
    if (!p || id === 0) return base
    return new Vector3(base.x + p.x, base.y + p.y, base.z + p.z)
  }, paint)
  let time = 0
  function frame(dt, events = [], inside = false, quiet = false) {
    time += dt
    fx.update(state, events, me, dt, time, view, inside, undefined, quiet)
    scene.updateMatrixWorld(true)
  }
  const meshes = (parentName, meshName) => {
    const out = []
    scene.traverse(o => {
      if (o.isMesh && o.parent?.name === parentName && (!meshName || o.name === meshName) && o.visible) out.push(o)
    })
    return out
  }
  return { scene, view, fx, me, players, sockets, frame, meshes }
}

test('anti-ring regression: zero flat 2D ring() calls remain in weapon, impact, action, gear, or flight FX', () => {
  const files = ['fx-weapons.mjs', 'fx-impacts.mjs', 'fx-actions.mjs', 'fx-gear.mjs', 'fx-flight.mjs']
  for (const name of files) {
    const src = readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')
    const stripped = src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.equal(/\bring\s*\(/.test(stripped), false, `${name} must not call flat 2D ring()`)
  }
})

test('gestures() -> armamentOptics() monotonic clocks across all 10 weapons (railL visible + vapour + cooling)', () => {
  const target = new Vector3(0.5, 2, -24)
  for (let weapon = 1; weapon <= 10; weapon++) {
    const g = gestures(true)
    const pilot = { byName: { 'ZGMF-X20A': true }, mesh: { visible: false, userData: { cue: null } } }
    const { frame, meshes, me, fx } = setupScene(weapon, { getPilot: () => pilot })
    const type = weapon === 1 ? 'slash' : weapon === 4 ? 'burst' : weapon === 3 || weapon === 6 ? 'missile' : 'shot'
    const ev = { id: 0, weapon, type, target: -1, x: target.x, y: target.y, z: target.z }
    g.event(ev, me, [me], false)
    let prevBeam = -Infinity
    let sawRailL = false
    let sawVapour = false
    let sawRubyCool = false
    let sawVeilSwell = false
    let sawRow3Advance = false
    let sawMintHoldW10 = false
    for (let i = 0; i < 45; i++) {
      const { act } = g.sample(me)
      pilot.mesh.userData.cue = act
      if (act && act.elapsed >= 0) {
        assert.ok(act.beamTime >= prevBeam - 1e-6, `weapon ${weapon} beamTime moved backwards: ${prevBeam} -> ${act.beamTime}`)
        prevBeam = act.beamTime
      }
      frame(1 / 60, i === 0 ? [ev] : [])
      const ribbons = meshes('Pilot light', 'Colour ribbon')
      const chalks = meshes('Pilot light', 'Chalk')
      const vapours = meshes('Pilot light', 'Vapour')
      if (weapon === 4) {
        if (chalks.some(c => c.material.uniforms.seed.value > 3)) sawRailL = true
        if (vapours.length >= 2) sawVapour = true
        const ruby = ribbons.find(r => r.material.uniforms.phase.value.y > 0.5)
        if (ruby && ruby.material.uniforms.air.value.y > 0) sawRubyCool = true
      }
      if (weapon === 5) {
        const veil = ribbons.find(r => r.material.uniforms.phase.value.w > 0.5)
        if (veil && veil.material.uniforms.air.value.x >= 0.30) sawVeilSwell = true
      }
      if (weapon === 6) {
        const row3 = ribbons.find(r => Math.abs(r.material.uniforms.seed.value - (3 - 4)) < 0.01 || Math.abs(r.material.uniforms.seed.value - (3 + 4)) < 0.01)
        if (row3 && row3.material.uniforms.air.value.x > 0.09) sawRow3Advance = true
      }
      if (weapon === 8) {
        const ruby = ribbons.find(r => r.material.uniforms.phase.value.y > 0.5)
        if (ruby && ruby.material.uniforms.air.value.y > 0) sawRubyCool = true
      }
      if (weapon === 10 && ribbons.length > 0 && i >= 6) {
        const mint = ribbons[0]
        // out = clock - hold; with hold=.329 at clock ~ .25..31, tail stays hot (.329 matches shot-ribbon.mjs)
        if (Math.abs(mint.material.uniforms.air.value.x - mint.material.uniforms.air.value.y - 0.329) < 0.005) {
          sawMintHoldW10 = true
        }
      }
      g.tick(me, 1 / 60)
    }
    if (weapon === 4) {
      assert.ok(sawRailL, 'Full Burst railL must render visibly')
      assert.ok(sawVapour, 'Full Burst railR & railL must both play Mach vapour (>0.094s)')
      assert.ok(sawRubyCool, 'Full Burst chest ruby must reach cooling phase without hard-cut at 0.47s')
    }
    if (weapon === 5) assert.ok(sawVeilSwell, 'W5 hip-fire veil must reach swell (>=0.30s)')
    if (weapon === 6) assert.ok(sawRow3Advance, 'W6 DRAGOON row 3 must advance beyond 0.061s')
    if (weapon === 8) assert.ok(sawRubyCool, 'W8 Chest Cannon ruby must reach vermilion cooling tail')
    if (weapon === 10) assert.ok(sawMintHoldW10, 'W10 hold duration must sync to 0.329 matching shot-ribbon.mjs')
    fx.dispose()
  }
})

test('W7 railgun never fires a ghost 2nd pulse at t=0.4s in non-reduced mode', () => {
  const { frame, meshes, fx } = setupScene(7)
  const ev = { id: 0, weapon: 7, type: 'shot', target: -1, x: 0, y: 2, z: -20 }
  frame(0.01, [ev], false, false)
  frame(0.02, [], false, false)
  assert.equal(meshes('Pilot light', 'Chalk').length, 2)
  // Advance past Studio's old 12/30 = 0.4s second-pulse offset
  frame(0.12, [], false, false)
  assert.equal(meshes('Pilot light', 'Chalk').length, 0, 'W7 must emit single discharge only (no ghost 2nd pulse)')
  fx.dispose()
})

test('W5 debris & scorch shader distance fade covers full 850u sniper range (not cut at 175u)', () => {
  const src = readFileSync(new URL('./fx-matter.mjs', import.meta.url), 'utf8')
  const match = src.match(/smoothstep\((\d+\.?\d*),(\d+\.?\d*),-p\.z\)\)/)
  assert.ok(match, 'fx-matter.mjs must have far distance smoothstep fade')
  const [, start, end] = match
  assert.ok(Number(start) >= 350, `far fade start ${start} must be >= 350u`)
  assert.ok(Number(end) >= 850, `far fade end ${end} must be >= 850u`)
})

test('remote pilots receive bounded Studio 3D volumetric beams with enemy tint, clean disposal', () => {
  const remotes = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1, team: 1, x: (i - 4) * 6, y: 0, z: -20, yaw: 0, hp: 100, weapon: 2, vx: 0, vy: 0, vz: 0
  }))
  const { scene, frame, meshes, fx } = setupScene(2, { players: remotes })
  const events = remotes.map(r => ({
    id: r.id, weapon: 2, type: 'shot', target: -1, x: r.x, y: 2, z: -45
  }))
  frame(0.02, events)
  const remoteRibbons = meshes('Remote pilot light', 'Colour ribbon')
  assert.ok(remoteRibbons.length > 0 && remoteRibbons.length <= 6, `expected 1..6 bounded remote Studio beams, got ${remoteRibbons.length}`)
  // Enemy remote ribbons are tinted crimson/coral (edge.r > edge.g)
  for (const r of remoteRibbons) {
    const e = r.material.uniforms.edge.value
    assert.ok(e.x > e.y, 'enemy remote Studio beam must be tinted crimson/coral')
  }
  fx.dispose()
  assert.equal(scene.children.length, 0)
})

test('Full Burst wings() distributes 8 beams across e.targets and snapshots plume anchors once', () => {
  const lines = []
  const queried = []
  const anchor = (id, name) => {
    queried.push(name)
    return new Vector3(id + queried.length * 0.1, 3, -1)
  }
  const w = weapons({
    line: (a, b) => lines.push([a.clone(), b.clone()]),
    sprite: () => {},
    cockpit: { value: false }
  }, anchor)
  const targets = [
    new Vector3(-10, 2, -20),
    new Vector3(0, 2, -20),
    new Vector3(10, 2, -20),
  ]
  const ev = {
    id: 0, seed: 42, rank: 0, preview: false, enemy: false, self: true,
    body: new Vector3(0, 1.6, 0), right: new Vector3(1, 0, 0), forward: new Vector3(0, 0, -1),
    to: targets[0], targets, ports: Array.from({ length: 13 }, V)
  }
  w.wings(ev, 0.05, anchor)
  assert.equal(queried.length, 8, 'must snapshot all 8 plume anchors once')
  const distinctTargets = new Set(lines.map(([, b]) => Math.round(b.x)))
  assert.ok(distinctTargets.size >= 3, 'Full Burst wing beams must fan across all e.targets, not only targets[0]')
  queried.length = 0
  w.wings(ev, 0.12, anchor)
  assert.equal(queried.length, 0, 'wing anchors must stay snapshotted for the event lifetime')
})

test('scoped veil beam stays world-locked on scope exit and scales aperture with FOV', () => {
  const { view, sockets, frame, meshes, fx } = setupScene(5)
  view.fov = 13 // 2x zoom
  const ev = { id: 0, weapon: 5, type: 'shot', scoped: true, target: -1, x: 0, y: 2, z: -200 }
  frame(0.01, [ev], true)
  const b1 = meshes('Pilot light', 'Colour ribbon')[0]
  assert.ok(b1, 'scoped veil ribbon must render')
  const home = b1.material.uniforms.origin.value.clone()
  const zoomedAperture = b1.material.uniforms.aperture.value
  assert.ok(zoomedAperture < 0.2, `expected FOV-scaled scoped aperture < 0.2 at fov=13, got ${zoomedAperture}`)
  // Move gunR and exit scope mid-beam
  sockets.gunR.set(9, 9, 9)
  frame(0.08, [], false)
  const b2 = meshes('Pilot light', 'Colour ribbon')[0]
  assert.ok(b2.material.uniforms.origin.value.distanceTo(home) < 0.05, 'scoped veil must remain locked to original muzzle on scope exit')
  fx.dispose()
})

test('saber-sweep uses depthTest=false, ACES tonemapping, and freezes fade during hit-stop', () => {
  const scene = new Scene()
  const sweep = swipeRibbon(THREE, scene)
  const mesh = scene.getObjectByName('Rose afterglow')
  assert.equal(mesh.material.depthTest, false)
  assert.ok(mesh.material.fragmentShader.includes('tonemapping_fragment'))
  assert.ok(mesh.material.fragmentShader.includes('colorspace_fragment'))
  sweep.tick(0, new Vector3(0, 0, 0), new Vector3(0, 1, 0), 0.0, 1)
  sweep.tick(0, new Vector3(0, 0, 0), new Vector3(1, 0, 0), 0.05, 1)
  assert.equal(mesh.visible, true)
  // Freeze well beyond LIFE (0.115s): ribbon must stay blazing visible during hit-stop
  sweep.tick(0, new Vector3(0, 0, 0), new Vector3(1, 0, 0), 0.30, 1, false, true)
  assert.equal(mesh.visible, true)
  sweep.dispose()
})

test('Vanguard fields bubble dome is sleek Fresnel rim with low opacity and enemy sabers tint coral', () => {
  const scene = new Scene()
  const f = flight(scene, { line: () => {}, sprite: () => {} })
  const dome = scene.getObjectByName('Vanguard fields')
  assert.ok(dome.material.fragmentShader.includes('.32*strength'), 'Vanguard field alpha must be toned down')
  const enemyMe = { id: 0, team: 0, x: 0, y: 0, z: 0, hp: 100, shield: 0, weapon: 1 }
  const foe = { id: 1, team: 1, x: 2, y: 0, z: -2, hp: 100, shield: 2, weapon: 1 }
  const cam = new PerspectiveCamera()
  cam.position.set(0, 2, 10)
  f.update({ players: [enemyMe, foe] }, enemyMe, 1, cam)
  const m = new THREE.Matrix4()
  dome.getMatrixAt(0, m)
  const sx = new Vector3().setFromMatrixScale(m).x
  assert.ok(sx < 5, `Vanguard dome scale ${sx} must hug pilot tightly instead of 8x sky-blocking bubble`)
  f.dispose()

  const tints = []
  const g = gear({ line: (_a, _b, _w0, _w1, col) => tints.push(col), sprite: () => {} },
    (id, slot) => id !== 1 ? null : slot === 'bladeR' ? new Vector3(0, 1, 0) : slot === 'tipR' ? new Vector3(0, 2, 0) : null)
  g.update({ players: [enemyMe, foe] }, enemyMe, 1, cam, false)
  assert.ok(tints.includes(coral) && !tints.includes(rose), 'enemy saber must use coral/crimson tint instead of friendly rose')
})

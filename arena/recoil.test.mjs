import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { arsenal } from './arsenal.mjs'
import { viewAim } from './aim-view.mjs'
import { recoilChannel, recoilRig, recoilTrace } from './recoil.mjs'

const isFiniteRecoil = (r) =>
  Number.isFinite(r.wrist.x) && Number.isFinite(r.wrist.y) && Number.isFinite(r.wrist.z) &&
  Number.isFinite(r.pitch) && Number.isFinite(r.twist) && Number.isFinite(r.barrelPiston)

const relative = (a, b) => new Matrix4().copy(a.matrixWorld).invert().multiply(b.matrixWorld)

test('recoilTrace responds immediately across profiles without negative pre-dip or rubbery bounce', () => {
  for (const t of [0, -0.05, NaN, Infinity, -Infinity]) {
    assert.deepEqual(recoilTrace('rifle', t), { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })
  }
  assert.deepEqual(recoilTrace('unknown', 0.02), recoilTrace('rifle', 0.02))

  const peaks = {}
  for (const [profile, pMax] of [['rifle', 0.055], ['heavy', 0.105], ['railgun', 0.03]]) {
    for (const t of [1 / 240, 1 / 60]) {
      const early = recoilTrace(profile, t)
      assert.ok(isFiniteRecoil(early))
      assert.ok(early.wrist.z > 0, `${profile} wrist.z should kick immediately at t=${t}`)
      assert.ok(early.pitch > 0, `${profile} pitch should kick immediately at t=${t}`)
      assert.ok(early.twist > 0, `${profile} twist should kick immediately at t=${t}`)
      assert.ok(early.barrelPiston > 0, `${profile} barrelPiston should engage immediately at t=${t}`)
    }

    let maxZ = 0, minZ = Infinity, maxPitch = 0, minPitch = Infinity
    for (let i = 1; i <= 360; i++) {
      const r = recoilTrace(profile, i / 240)
      assert.ok(isFiniteRecoil(r))
      assert.ok(r.barrelPiston >= 0 && r.barrelPiston <= pMax + 1e-12)
      if (r.wrist.z > maxZ) maxZ = r.wrist.z
      if (r.wrist.z < minZ) minZ = r.wrist.z
      if (r.pitch > maxPitch) maxPitch = r.pitch
      if (r.pitch < minPitch) minPitch = r.pitch
    }
    peaks[profile] = { maxZ, maxPitch }
    if (profile !== 'railgun') {
      assert.ok(minZ >= -maxZ * 0.03, `${profile} wrist.z overshot negative: ${minZ} vs ${maxZ}`)
      assert.ok(minPitch >= -maxPitch * 0.03, `${profile} pitch overshot negative: ${minPitch} vs ${maxPitch}`)
    }
    const settled = recoilTrace(profile, 1.5)
    assert.ok(Math.abs(settled.wrist.z) < 1e-5 && Math.abs(settled.pitch) < 1e-5)
  }

  assert.ok(peaks.heavy.maxZ > peaks.rifle.maxZ)
  assert.ok(peaks.heavy.maxPitch > peaks.rifle.maxPitch)
  assert.ok(recoilTrace('rifle', arsenal[2].recovery).wrist.z < peaks.rifle.maxZ * 0.2)
  assert.ok(recoilTrace('rifle', arsenal[2].recovery).pitch < peaks.rifle.maxPitch * 0.1)
  assert.ok(recoilTrace('rifle', arsenal[9].recovery).wrist.z < peaks.rifle.maxZ * 0.03)
  assert.ok(recoilTrace('heavy', arsenal[5].recovery).wrist.z < peaks.heavy.maxZ * 0.06)
  assert.ok(recoilTrace('railgun', arsenal[7].recovery).wrist.z < peaks.railgun.maxZ * 0.03)
})

test('rapid shooting preserves continuity, frame-rate invariance, smooth cadence and safe bounds', () => {
  const checkpoints = new Map()
  for (const hz of [30, 60, 120, 240]) {
    const rig = recoilRig()
    const dt = 1 / hz
    const shotGap = hz / 3
    const markGap = hz / 10
    const samples = []
    for (let i = 0; i < hz; i++) {
      const fire = i % shotGap === 0 ? [{ id: 0, type: 'shot', weapon: 9, hand: 1 }] : []
      const out = rig.update(fire, 0, dt)
      assert.ok(isFiniteRecoil(out.R) && isFiniteRecoil(out.L))
      assert.equal(out.L.wrist.z, 0)
      if ((i + 1) % markGap === 0) samples.push(out.R)
    }
    checkpoints.set(hz, samples)
  }

  const base = checkpoints.get(60)
  for (const hz of [30, 120, 240]) {
    const other = checkpoints.get(hz)
    assert.equal(other.length, base.length)
    for (let i = 0; i < base.length; i++) {
      for (const axis of ['x', 'y', 'z']) {
        assert.ok(Math.abs(base[i].wrist[axis] - other[i].wrist[axis]) < 1e-9, `wrist.${axis} drift at ${hz}Hz`)
      }
      assert.ok(Math.abs(base[i].pitch - other[i].pitch) < 1e-9, `pitch drift at ${hz}Hz`)
      assert.ok(Math.abs(base[i].twist - other[i].twist) < 1e-9, `twist drift at ${hz}Hz`)
      assert.ok(Math.abs(base[i].barrelPiston - other[i].barrelPiston) < 1e-9, `piston drift at ${hz}Hz`)
    }
  }

  // Switching from heavy recoil mid-stroke to a rapid rifle shot must not snap active recoil to zero.
  const cross = recoilRig()
  let prev
  for (let i = 0; i < 20; i++) {
    prev = cross.update(i === 0 ? [{ id: 0, type: 'shot', weapon: 5 }] : [], 0, 1 / 240).R
  }
  assert.ok(prev.wrist.z > 0.02 && prev.pitch > 0.05)
  const refired = cross.update([{ id: 0, type: 'shot', weapon: 2, hand: 1 }], 0, 1 / 240).R
  assert.ok(refired.wrist.z >= prev.wrist.z * 0.9 && Math.abs(refired.wrist.z - prev.wrist.z) < 0.008)
  assert.ok(refired.pitch >= prev.pitch * 0.9)

  // Sustained rapid cadence stays braced and consistent without a periodic shot-5 spike.
  const steady = recoilRig()
  const shotPeaks = []
  for (let shot = 0; shot < 8; shot++) {
    let peak = 0
    for (let f = 0; f < 20; f++) {
      const ev = f === 0 ? [{ id: 0, type: 'shot', weapon: 9, hand: 1 }] : []
      const r = steady.update(ev, 0, 1 / 60).R
      if (r.wrist.z > peak) peak = r.wrist.z
    }
    shotPeaks.push(peak)
  }
  assert.ok(shotPeaks[0] > shotPeaks[1])
  assert.ok(Math.abs(shotPeaks[4] - shotPeaks[3]) / shotPeaks[3] < 0.05)

  // Extreme rapid shooting stays bounded and clear of the camera near plane, then settles to zero.
  const stress = recoilRig()
  for (let i = 0; i < 200; i++) {
    const ev = i % 5 === 0 ? [{ id: 0, type: 'shot', weapon: 5 }] : []
    const r = stress.update(ev, 0, 1 / 60).R
    assert.ok(isFiniteRecoil(r))
    assert.ok(Math.abs(r.wrist.z) <= 0.098 + 1e-9)
    assert.ok(Math.abs(r.pitch) <= 0.28 + 1e-9)
    assert.ok(Math.abs(r.twist) <= 0.17 + 1e-9)
    assert.ok(r.barrelPiston >= 0 && r.barrelPiston <= 0.105 + 1e-9)
    const forward = 1.135 - 1.8 * r.wrist.z - 0.27 * r.barrelPiston
    assert.ok(forward > 0.85, `weapon pulled too close to near plane: ${forward}`)
  }
  let calm
  for (let i = 0; i < 100; i++) calm = stress.update([], 0, 1 / 60).R
  assert.deepEqual(calm, { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })
})

test('multi-target volleys deduplicate per frame, spawn resets, and invalid inputs stay safe', () => {
  for (const [type, weapon, count] of [['burst', 4, 4], ['missile', 6, 8]]) {
    const single = recoilRig(), multi = recoilRig()
    const one = single.update([{ id: 0, type, weapon, target: 1 }], 0, 1 / 60)
    const many = multi.update(
      Array.from({ length: count }, (_, target) => ({ id: 0, type, weapon, target: target + 1 })),
      0,
      1 / 60,
    )
    assert.deepEqual(many, one)
  }

  const rig = recoilRig()
  assert.deepEqual(rig.update([{ id: 1, type: 'shot', weapon: 2, hand: 1 }], 0, 1 / 60).R,
    { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })
  const active = rig.update([{ id: 0, type: 'shot', weapon: 2, hand: 1 }], 0, 1 / 60).R
  assert.ok(active.wrist.z > 0)
  for (const bad of [0, -0.05, NaN]) {
    assert.deepEqual(rig.update([], 0, bad).R, active)
  }
  assert.deepEqual(rig.update([{ id: 0, type: 'spawn' }], 0, 1 / 60).R,
    { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })

  const ch = recoilChannel()
  ch.trigger(0, 'rifle')
  ch.trigger(NaN, 'heavy')
  assert.deepEqual(ch.advance(1 / 60), { wrist: { x: 0, y: 0, z: 0 }, pitch: 0, twist: 0, barrelPiston: 0 })
})

test('first-person muzzle alignment holds through rapid shooting and reduced motion', () => {
  const root = new Object3D(), byName = {}, anchors = {}
  const bone = (name, parent, x = 0, y = 0, z = 0) => {
    const b = byName[name] = new Object3D()
    b.position.set(x, y, z)
    parent.add(b)
    return b
  }
  root.scale.setScalar(0.392)
  const mesh = bone('mesh', root)
  const body = bone('ZGMF-X20A', mesh)
  for (const side of ['R', 'L']) {
    const sign = side === 'R' ? -1 : 1
    const arm = bone('Upper arm.' + side, body, 1.31 * sign)
    const elbow = bone('Elbow.' + side, arm, 0, -0.88)
    const wrist = bone('Wrist.' + side, elbow, 0, -1.05)
    const grip = bone('Set.' + side, wrist, 0, -0.24, 0.195)
    grip.rotation.set(1.48, 0.94 * sign, 0.18)
    const slide = bone('Slide.' + side, grip, 0, 2.58, -0.45)
    anchors['gun' + side] = bone('muzzle.' + side, slide, 0, 0.76, 0.033)
  }
  root.updateMatrixWorld(true)

  const camera = new PerspectiveCamera(68, 1.6, 0.14, 3500)
  camera.position.set(-14, 8, 32)
  camera.rotation.set(0.14, 0.62, -0.05)
  camera.updateMatrixWorld(true)
  const halfY = 1 / camera.projectionMatrix.elements[5]
  const halfX = 1 / camera.projectionMatrix.elements[0]
  const target = new Vector3(0.45, 1.1, -14).applyMatrix4(camera.matrixWorld)
  const ahead = new Vector3(0, 0, -38).applyMatrix4(camera.matrixWorld)
  const up = new Vector3(0, 1, 0)

  const maxPull = {}
  for (const [mode, weapon, linked, reduced] of [
    ['twin-full', 2, false, false],
    ['twin-reduced', 2, false, true],
    ['linked-full', 5, true, false],
  ]) {
    const rig = recoilRig(), aim = viewAim(), view = new Object3D()
    const power = reduced ? 0.21 : 1
    let hand = 1, pull = 0
    mesh.userData.gear = { id: linked ? 'linked' : 'twin', draw: 1, panels: { L: 0, R: 0 }, phase: 'attack' }
    const pilot = { mesh, byName, anchors }

    for (let f = 0; f < 72; f++) {
      const interval = linked ? 40 : 13
      const events = []
      if (f % interval === 0) {
        events.push(linked ? { id: 0, type: 'shot', weapon } : { id: 0, type: 'shot', weapon, hand })
        mesh.userData.cue = { weapon, key: linked ? 'link' : hand === 2 ? 'rifleL' : 'rifleR', elapsed: 0, weight: 1 }
        if (!linked) hand = 3 - hand
      }
      const recoils = rig.update(events, 0, 1 / 60)
      for (const side of ['R', 'L']) {
        const sign = side === 'R' ? 1 : -1
        const trace = recoils[linked ? 'L' : side]
        const kick = trace.wrist.z * power
        const climb = trace.pitch * power
        const hard = trace.barrelPiston * power
        const roll = trace.twist * power
        const forward = 1.135 - 1.8 * kick - 0.27 * hard
        pull = Math.max(pull, 1.135 - forward)
        assert.ok(forward > 0.85)
        const shift = linked ? -0.555 : sign * (side === 'R' ? 0.588 : 0.61)
        const sx = shift + (linked ? 1 : sign) * trace.wrist.x * power
        const sy = (linked ? -0.516 : side === 'R' ? -0.566 : -0.609) + trace.wrist.y * power
        view.position.set(sx * forward * halfX, sy * forward * halfY, -forward)
        view.scale.setScalar(linked ? 0.284 : 0.338)
        const rollSide = linked ? -1 : sign
        view.rotation.set(0.016 + climb, shift * 0.134 + 0.055 * hard * rollSide, rollSide * (0.048 + roll), 'YXZ')
        view.rotateY(Math.PI)
        view.rotateX(Math.PI / 2)
        const seat = -0.7 * hard
        const front = (linked ? 3.406 : 0) + seat
        aim(view, pilot, camera, [target], side, false, front)
        view.updateMatrix()
        const baseName = linked ? 'Set.R' : 'Set.' + side
        const gunName = linked ? 'gunR' : 'gun' + side
        const muzzle = camera.matrixWorld.clone().multiply(view.matrix)
          .multiply(new Matrix4().makeTranslation(0, front, 0))
          .multiply(relative(byName[baseName], anchors[gunName]))
        const axis = up.clone().transformDirection(muzzle)
        const firing = linked || side === (mesh.userData.cue.key === 'rifleL' ? 'L' : 'R')
        const goal = firing ? target : ahead
        assert.ok(axis.angleTo(goal.clone().sub(new Vector3().setFromMatrixPosition(muzzle))) < 1e-6,
          `${mode} ${side} lost alignment at frame ${f}`)
      }
    }
    maxPull[mode] = pull
  }
  assert.ok(maxPull['twin-full'] > 0.02)
  assert.ok(maxPull['twin-reduced'] > 0 && maxPull['twin-reduced'] <= maxPull['twin-full'] * 0.25)
})

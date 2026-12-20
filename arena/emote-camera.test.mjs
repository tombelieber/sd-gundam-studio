import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { chase } from './chase.mjs'
import { obstruction } from './map.mjs'
import { EMOTE_DURATION_MS, EMOTE_SHOWCASE_DURATION_MS, getEmoteDurationMs } from './network-wire.mjs'

function makeContext({ aspect = 16 / 9, cockpit = false, x = 0, y = 24, z = 0, yaw = 0 } = {}) {
  const camera = new PerspectiveCamera(54, aspect, 0.14, 3500)
  const follow = chase(camera)
  if (cockpit) follow.toggle()
  const me = {
    id: 0, team: 0, hp: 420, x, y, z, vx: 0, vy: 0, vz: 0,
    yaw, pitch: 0, weapon: 2, dashing: false, target: -1,
    emote: null, emoteElapsed: 0
  }
  const state = { players: [me], damageChunks: [], flight: true }
  const input = { yaw, pitch: 0, mx: 0, mz: 0, weapon: 2, fire: false, lock: false, guard: 0, jump: false, boost: false, dive: false }
  let t = 0
  const step = (frames = 1, dt = 1 / 60, reduced = false) => {
    let hide = false
    for (let i = 0; i < frames; i++) {
      t += dt
      hide = follow.update(me, input, dt, [], t, state, reduced)
    }
    return hide
  }
  return { camera, follow, me, state, input, step }
}

test('network-wire preserves EMOTE_DURATION_MS backwards compatibility and maps showcase durations', () => {
  assert.equal(EMOTE_DURATION_MS, 2800)
  assert.equal(EMOTE_SHOWCASE_DURATION_MS, 3800)
  assert.equal(getEmoteDurationMs('hello'), 2800)
  assert.equal(getEmoteDurationMs('thanks'), 2800)
  assert.equal(getEmoteDurationMs('understood'), 2800)
  assert.equal(getEmoteDurationMs('group'), 2800)
  assert.equal(getEmoteDurationMs('heal'), 2800)
  assert.equal(getEmoteDurationMs('ult'), 2800)
  assert.equal(getEmoteDurationMs('salute'), 3800)
  assert.equal(getEmoteDurationMs('gg'), 3800)
  assert.equal(getEmoteDurationMs('unknown'), 2800)
})

test('OW2 showcase emotes (salute & gg) smoothly orbit to heroic right-front 3/4 angle while quick comms keep combat chase cam', () => {
  for (const showcaseId of ['salute', 'gg']) {
    const { camera, follow, me, step } = makeContext({ yaw: 0.4 })
    const forward = new Vector3(Math.sin(me.yaw), 0, -Math.cos(me.yaw)).normalize()
    const right = new Vector3(Math.cos(me.yaw), 0, Math.sin(me.yaw)).normalize()
    const pivot = new Vector3(me.x, me.y + 1.6, me.z)

    // Baseline 3P chase cam sits behind pilot
    step(20)
    assert.equal(follow.showcasing, false)
    const behindDir = camera.position.clone().sub(pivot).setY(0).normalize()
    assert.ok(behindDir.dot(forward) < -0.8, 'normal 3P camera must sit behind Strike Freedom')

    // Trigger showcase emote: smoothly sweeps around (never clipping through torso) to heroic right-front 3/4 (~-154 deg)
    me.emote = showcaseId
    let minRadius = Infinity
    for (let i = 0; i < 45; i++) {
      const hide = step(1)
      assert.equal(hide, false, `${showcaseId} showcase cam must never hide Strike Freedom`)
      minRadius = Math.min(minRadius, camera.position.distanceTo(pivot))
    }
    assert.ok(minRadius > 4.5, `${showcaseId} spherical orbit must never cut through torso, minRadius=${minRadius.toFixed(2)}`)
    assert.equal(follow.showcasing, true)
    assert.equal(follow.showcase.side, -1, `${showcaseId} must default to right-front 3/4 so saluting right arm is unobstructed`)
    assert.ok(follow.showcase.blend > 0.95)

    const frontDir = camera.position.clone().sub(pivot).setY(0).normalize()
    const frontDot = frontDir.dot(forward)
    const rightDot = frontDir.dot(right)
    // cos(26.4 deg) = 0.895 (154 deg from behind -> 26 deg right of nose)
    assert.ok(frontDot > 0.78 && frontDot < 0.95, `${showcaseId} must settle at heroic front-3/4 angle, got dot=${frontDot.toFixed(3)}`)
    assert.ok(rightDot > 0.25 && rightDot < 0.65, `${showcaseId} must frame Strike Freedom's right-front side unobstructed, got rightDot=${rightDot.toFixed(3)}`)

    // Pilot center stays framed cleanly near screen center
    const projected = new Vector3(me.x, me.y + 1.88, me.z).project(camera)
    assert.ok(Math.hypot(projected.x, projected.y) < 0.08, `${showcaseId} must frame Strike Freedom cleanly`)
  }

  // Quick comms never hijack the combat chase camera
  for (const commId of ['hello', 'thanks', 'understood', 'group', 'heal', 'ult']) {
    const { camera, follow, me, step } = makeContext({ yaw: 0 })
    me.emote = commId
    step(30)
    assert.equal(follow.showcasing, false, `quick comm ${commId} must not activate showcase front orbit`)
    assert.ok(camera.position.z > me.z + 5, `quick comm ${commId} must keep behind-shoulder chase camera`)
  }
})

test('showcase camera orbits 360 degrees with mouse without rotating pilot and cancels at 0ms on movement/fire/guard', () => {
  const { camera, follow, me, input, step } = makeContext({ yaw: 0 })
  const pivot = new Vector3(me.x, me.y + 1.6, me.z)
  me.emote = 'salute'
  input.showcase = { active: true, orbitYaw: 0, orbitPitch: 0 }
  step(45)
  const pos0 = camera.position.clone()

  // Orbit 90 deg around Strike Freedom via mouse without changing me.yaw
  input.showcase = { active: true, orbitYaw: Math.PI / 2, orbitPitch: 0.25 }
  step(6)
  const v0 = pos0.clone().sub(pivot).setY(0).normalize()
  const v1 = camera.position.clone().sub(pivot).setY(0).normalize()
  assert.ok(Math.abs(v0.angleTo(v1) - Math.PI / 2) < 0.08, 'mouse orbit must rotate showcase camera cleanly around Gundam')
  assert.equal(me.yaw, 0, 'orbiting showcase camera must never turn the Gundam body away')

  // Every combat/movement cancel input immediately exits showcase mode
  const cancelCases = [
    { mx: 1 }, { mz: 1 }, { jump: true }, { boost: true }, { dive: true },
    { fire: true }, { lock: true }, { guard: 3 }
  ]
  for (const patch of cancelCases) {
    const ctx = makeContext({ yaw: 0 })
    ctx.me.emote = 'gg'
    ctx.step(40)
    assert.equal(ctx.follow.showcasing, true)

    Object.assign(ctx.input, patch)
    ctx.step(1)
    assert.equal(ctx.follow.showcase.active, false, `input ${JSON.stringify(patch)} must cancel showcase active immediately at 0ms`)

    ctx.me.emote = null
    ctx.step(30)
    assert.equal(ctx.follow.showcasing, false, `camera must return cleanly after ${JSON.stringify(patch)} cancel`)
    assert.ok(ctx.camera.position.z > ctx.me.z + 5, `camera must return behind pilot after ${JSON.stringify(patch)} cancel`)
  }
})

test('1st-person cockpit smoothly pulls out to 3P showcase orbit on salute/gg and returns cleanly to 1P when done or cancelled', () => {
  const { camera, follow, me, input, step } = makeContext({ cockpit: true, yaw: 0 })
  assert.equal(follow.cockpit, true)

  // Baseline 1P hides local 3D mesh and sits at pivot
  assert.equal(step(5), true)
  assert.equal(follow.showcasing, false)

  // Triggering salute pulls out smoothly to 3P showcase orbit so 3D Gundam is visible
  me.emote = 'salute'
  const hideDuring = step(35)
  assert.equal(follow.cockpit, true, 'pull-out must preserve player cockpit preference')
  assert.equal(follow.showcasing, true)
  assert.equal(hideDuring, false, '3D Gundam must be visible during 1P showcase pull-out')
  assert.ok(camera.position.distanceTo(new Vector3(me.x, me.y + 1.6, me.z)) > 6, '1P pull-out must orbit out to full showcase framing')

  // Natural completion returns cleanly to 1P cockpit
  me.emote = null
  const hideAfter = step(45)
  assert.equal(follow.showcasing, false)
  assert.equal(follow.cockpit, true)
  assert.equal(hideAfter, true, 'must return cleanly to 1P cockpit after showcase finishes')

  // Instant 0ms combat cancel from 1P showcase snaps immediately back to 1P sightline
  me.emote = 'gg'
  step(30)
  assert.equal(follow.showcasing, true)
  input.fire = true
  const hideOnFire = step(1)
  assert.equal(follow.showcasing, false)
  assert.equal(hideOnFire, true, 'firing during 1P showcase must restore 1P combat sightline at 0ms')
})

test('showcase orbit camera never clips underwater or through solid terrain/building walls', () => {
  // 1. Low over harbour water with downward orbit pitch -> never dips underwater (y >= 0.6)
  const lowWater = makeContext({ x: 0, y: 0.2, z: 0, yaw: 0 })
  lowWater.me.emote = 'salute'
  lowWater.input.showcase = { active: true, orbitYaw: 0, orbitPitch: -0.45 }
  lowWater.step(40)
  assert.ok(lowWater.camera.position.y >= 0.59, `showcase cam must never clip underwater, got y=${lowWater.camera.position.y.toFixed(3)}`)

  // 2. Right next to solid cargo/wall in arena map (z=35 cargo wall at x=12, z=33..37)
  const wall = makeContext({ x: 12, y: 1, z: 31, yaw: Math.PI })
  wall.me.emote = 'gg'
  wall.step(45)
  const pivot = new Vector3(wall.me.x, wall.me.y + 1.6, wall.me.z)
  const hit = obstruction(pivot, wall.camera.position, 0.2, wall.state.damageChunks, wall.state.airspace)
  assert.ok(hit >= 0.95, `showcase cam must not clip through solid cover/wall, got obstruction=${hit.toFixed(3)}`)
  assert.ok(Number.isFinite(wall.camera.position.x) && Number.isFinite(wall.camera.position.y) && Number.isFinite(wall.camera.position.z))

  // 3. Mobile portrait viewport expands radius to frame Strike Freedom + wide wings cleanly
  const mobile = makeContext({ aspect: 390 / 844, yaw: 0 })
  mobile.me.emote = 'salute'
  mobile.step(45)
  const mobilePivot = new Vector3(mobile.me.x, mobile.me.y + 1.6, mobile.me.z)
  assert.ok(mobile.camera.position.distanceTo(mobilePivot) > 9.5, 'portrait showcase cam must pull back wider for wing clearance')
})

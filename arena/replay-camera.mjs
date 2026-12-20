const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt))

export const REPLAY_CAMERA_MODES = Object.freeze(['follow', 'first', 'free'])

export function createReplayCamera() {
  let mode = 'follow'
  let smooth = true
  let flySpeed = 42
  let fov = 54
  let targetFov = 54
  let yaw = 0
  let pitch = -0.18
  let targetYaw = 0
  let targetPitch = -0.18
  const pos = {x: 0, y: 20, z: 30}
  const targetPos = {x: 0, y: 20, z: 30}
  const keys = new Set()
  let dragging = false
  let lastX = 0
  let lastY = 0
  let seeded = false

  function snapToPilot(me) {
    if (!me) return
    const py = Number(me.yaw) || 0
    const dist = 16
    const height = 7.5
    pos.x = targetPos.x = (me.x || 0) - Math.sin(py) * dist
    pos.y = targetPos.y = (me.y || 0) + 1.8 + height
    pos.z = targetPos.z = (me.z || 0) + Math.cos(py) * dist
    yaw = targetYaw = py
    pitch = targetPitch = -0.26
    seeded = true
  }

  function setMode(next, me = null) {
    if (!REPLAY_CAMERA_MODES.includes(next)) return mode
    if (next === 'free' && (mode !== 'free' || !seeded) && me) {
      snapToPilot(me)
    }
    mode = next
    return mode
  }

  function setSmooth(val) { smooth = Boolean(val); return smooth }
  function toggleSmooth() { smooth = !smooth; return smooth }
  function setFov(val) {
    const n = Number(val)
    if (Number.isFinite(n)) targetFov = clamp(n, 22, 85)
    return targetFov
  }
  function stepFov(delta) { return setFov(targetFov + delta) }
  function setFlySpeed(val) {
    const n = Number(val)
    if (Number.isFinite(n)) flySpeed = clamp(n, 8, 180)
    return flySpeed
  }
  function stepFlySpeed(delta) { return setFlySpeed(flySpeed + delta) }

  function onKeyDown(code) { keys.add(code) }
  function onKeyUp(code) { keys.delete(code) }
  function clearKeys() { keys.clear(); dragging = false }

  function onPointerDown(x, y) {
    dragging = true
    lastX = x
    lastY = y
  }
  function onPointerMove(x, y, movementX, movementY, pointerLocked = false) {
    if (mode !== 'free') return
    if (!dragging && !pointerLocked) return
    const dx = pointerLocked ? (movementX || 0) : (x - lastX)
    const dy = pointerLocked ? (movementY || 0) : (y - lastY)
    lastX = x
    lastY = y
    const sens = 0.0038
    targetYaw += dx * sens
    targetPitch = clamp(targetPitch - dy * sens, -1.48, 1.48)
  }
  function onPointerUp() { dragging = false }

  function step(dt, me = null) {
    const wallDt = clamp(Number(dt) || 0, 0, 0.1)
    if (mode !== 'free') return null
    if (!seeded && me) snapToPilot(me)

    const cosP = Math.cos(targetPitch)
    const sinP = Math.sin(targetPitch)
    const sinY = Math.sin(targetYaw)
    const cosY = Math.cos(targetYaw)

    let fwd = 0, strafe = 0, vert = 0
    if (keys.has('KeyW') || keys.has('ArrowUp')) fwd += 1
    if (keys.has('KeyS') || keys.has('ArrowDown')) fwd -= 1
    if (keys.has('KeyD') || keys.has('ArrowRight')) strafe += 1
    if (keys.has('KeyA') || keys.has('ArrowLeft')) strafe -= 1
    if (keys.has('KeyE') || keys.has('Space')) vert += 1
    if (keys.has('KeyQ') || keys.has('ControlLeft') || keys.has('ControlRight')) vert -= 1

    const mult = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 3.0
      : (keys.has('AltLeft') || keys.has('AltRight')) ? 0.25 : 1.0
    const spd = flySpeed * mult

    if (fwd || strafe || vert) {
      const len = Math.hypot(fwd, strafe, vert) || 1
      const nf = fwd / len, ns = strafe / len, nv = vert / len
      targetPos.x += (sinY * cosP * nf + cosY * ns) * spd * wallDt
      targetPos.y += (sinP * nf + nv) * spd * wallDt
      targetPos.z += (-cosY * cosP * nf + sinY * ns) * spd * wallDt
    }

    if (keys.has('KeyZ')) targetFov = clamp(targetFov - 28 * wallDt, 22, 85)
    if (keys.has('KeyX')) targetFov = clamp(targetFov + 28 * wallDt, 22, 85)

    const rate = smooth ? 7.5 : 40
    pos.x = damp(pos.x, targetPos.x, rate, wallDt)
    pos.y = damp(pos.y, targetPos.y, rate, wallDt)
    pos.z = damp(pos.z, targetPos.z, rate, wallDt)
    yaw = damp(yaw, targetYaw, smooth ? 10 : 50, wallDt)
    pitch = damp(pitch, targetPitch, smooth ? 10 : 50, wallDt)
    fov = damp(fov, targetFov, smooth ? 9 : 50, wallDt)

    return {
      freeCam: true,
      position: {x: pos.x, y: pos.y, z: pos.z},
      yaw,
      pitch,
      fov
    }
  }

  return {
    setMode, setSmooth, toggleSmooth, setFov, stepFov, setFlySpeed, stepFlySpeed,
    snapToPilot, onKeyDown, onKeyUp, clearKeys, onPointerDown, onPointerMove, onPointerUp, step,
    get mode() { return mode },
    get smooth() { return smooth },
    get fov() { return Math.round(targetFov) },
    get flySpeed() { return Math.round(flySpeed) },
    get dragging() { return dragging }
  }
}

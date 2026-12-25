// Camera-Relative Floating Origin for 15x12 km Hong Kong Metro.
// Authoritative simulation coordinates stay in absolute world space while the
// GPU scene root shifts in discrete 512-unit quanta to eliminate Float32 jitter
// at distant landmarks (Stonecutters Bridge, Kai Tak Runway, Aberdeen).

export const FLOATING_ORIGIN_STEP = 512

export function createFloatingOrigin(step = FLOATING_ORIGIN_STEP) {
  let originX = 0
  let originZ = 0
  const result = { rebased: false, originX: 0, originZ: 0, dx: 0, dz: 0 }

  function update(camX, camZ, worldRoot = null, shadowTarget = null) {
    const dxFromOrigin = camX - originX
    const dzFromOrigin = camZ - originZ
    if (Math.abs(dxFromOrigin) <= step && Math.abs(dzFromOrigin) <= step) {
      result.rebased = false
      result.dx = 0
      result.dz = 0
      result.originX = originX
      result.originZ = originZ
      return result
    }
    const nextX = Math.round(camX / step) * step
    const nextZ = Math.round(camZ / step) * step
    const shiftX = nextX - originX
    const shiftZ = nextZ - originZ
    originX = nextX
    originZ = nextZ
    if (worldRoot?.position) {
      worldRoot.position.x = -originX
      worldRoot.position.z = -originZ
    }
    if (shadowTarget?.position) {
      shadowTarget.position.x -= shiftX
      shadowTarget.position.z -= shiftZ
    }
    result.rebased = true
    result.originX = originX
    result.originZ = originZ
    result.dx = shiftX
    result.dz = shiftZ
    return result
  }

  function toLocal(wx, wy, wz, out) {
    if (out) {
      out.x = wx - originX
      out.y = wy
      out.z = wz - originZ
      return out
    }
    return { x: wx - originX, y: wy, z: wz - originZ }
  }

  function toWorld(lx, ly, lz, out) {
    if (out) {
      out.x = lx + originX
      out.y = ly
      out.z = lz + originZ
      return out
    }
    return { x: lx + originX, y: ly, z: lz + originZ }
  }

  function reset(worldRoot = null) {
    originX = 0
    originZ = 0
    if (worldRoot?.position) {
      worldRoot.position.x = 0
      worldRoot.position.z = 0
    }
    result.rebased = true
    result.originX = 0
    result.originZ = 0
    result.dx = 0
    result.dz = 0
    return result
  }

  return {
    step,
    get originX() { return originX },
    get originZ() { return originZ },
    update,
    toLocal,
    toWorld,
    reset
  }
}

import { Quaternion, Vector3 } from 'three'
export function liftTip() {
  const elbowPos = new Vector3(),
    tipPos = new Vector3(),
    v = new Vector3()
  const axis = new Vector3(),
    tmp = new Vector3(),
    scale = new Vector3()
  const parentQuat = new Quaternion(),
    qDelta = new Quaternion()
  const MARGIN = 0.14,
    KNEE = 0.08
  return function solve(elbow, tipNode, floorY = 0, blend = 1) {
    const w = Math.min(1, blend)
    if (!(w > 0)) return
    tipNode.updateWorldMatrix(true, false)
    elbowPos.setFromMatrixPosition(elbow.matrixWorld)
    tipPos.setFromMatrixPosition(tipNode.matrixWorld)
    const minY = floorY + MARGIN
    if (tipPos.y >= minY + KNEE) return
    v.subVectors(tipPos, elbowPos)
    const len = v.length()
    if (len < 1e-6) return
    const d = minY + KNEE - tipPos.y
    const targetY = tipPos.y <= minY - KNEE ? minY : tipPos.y + (d * d) / (4 * KNEE)
    const horiz = Math.hypot(v.x, v.z)
    const curElev = Math.atan2(v.y, horiz)
    const tgtElev = Math.asin(Math.max(-1, Math.min(1, (targetY - elbowPos.y) / len)))
    const delta = (tgtElev - curElev) * w
    if (!(delta > 1e-6)) return
    if (horiz > 1e-6) axis.set(-v.z / horiz, 0, v.x / horiz)
    else {
      tmp.set(0, 0, -1).transformDirection(elbow.matrixWorld)
      const fh = Math.hypot(tmp.x, tmp.z)
      fh > 1e-6 ? axis.set(-tmp.z / fh, 0, tmp.x / fh) : axis.set(1, 0, 0)
    }
    if (elbow.parent) {
      elbow.parent.matrixWorld.decompose(tmp, parentQuat, scale)
      axis.applyQuaternion(parentQuat.invert())
    }
    elbow.quaternion.premultiply(qDelta.setFromAxisAngle(axis, delta)).normalize()
  }
}

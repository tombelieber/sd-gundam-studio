// Pure Hangar 3D showcase camera math shared by airspace.mjs and unit tests.
// Keeps narrow portrait cameras (19.5:9 / 21:9 phones) inside the unobstructed
// central deck corridor, strictly clear of the starboard cargo stack at x=[11..23], z=[35..41].

export function computeHangarCameraPose({ width = 1440, height = 900, aspect = width / Math.max(1, height), zoom = 1, yawOffset = 0, t = 0 } = {}) {
  const safeW = Math.max(1, Number(width) || 1440)
  const safeH = Math.max(1, Number(height) || 900)
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : safeW / safeH
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const mobile = safeAspect < 0.94 || (safeW < 716 && safeH >= 495)
  const shortLandscape = !mobile && safeH <= 520

  // Keep the Hangar showcase pedestal centered in the open central deck corridor
  // (x=1.2, z=54.8) so every aspect ratio from 21:9 phones to 1:1 iPad Split View
  // and 4:3 tablets stays strictly clear of the starboard cargo stack at x=[11..23], z=[35..41].
  const cx = 1.2
  const cz = 54.8
  const cy = 0.48
  const yaw = 1.004 + (Number(yawOffset) || 0) + 0.122 * Math.sin(t * 0.24)
  const fov = mobile ? 45 : 32
  const d = (mobile ? Math.max(12.8, Math.min(18.5, 6.95 / safeAspect)) : Math.max(9.91, 16.9 / safeAspect)) * safeZoom
  const a = -2.683 + 0.038 * Math.sin(t * 0.09)

  const camX = cx - Math.sin(a) * d
  const camY = cy + 1.04 + 0.21 * Math.sin(t * 0.29)
  const camZ = cz + Math.cos(a) * d

  const viewOffsetX = shortLandscape ? -safeW * 0.22 : 0
  const viewOffsetY = mobile ? safeH * 0.175 : (shortLandscape ? 0 : safeH * 0.095)

  return {
    mobile,
    shortLandscape,
    unit: { x: cx, y: cy, z: cz, yaw },
    camera: { x: camX, y: camY, z: camZ },
    lookAt: { x: cx, y: cy + 1.26, z: cz },
    fov,
    distance: d,
    viewOffset: { x: viewOffsetX, y: viewOffsetY }
  }
}

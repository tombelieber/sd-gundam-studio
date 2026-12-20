import { freeLimits, matchLimits } from './flight-limits.mjs'

export const MAP_ZOOM_MIN = 1.0
export const MAP_ZOOM_MAX = 6.0
export const MAP_ZOOM_STEP = 1.35
export const ELEVATION_THRESHOLD_UNITS = 5 // 25 m at 5 m / world unit
export const ELEVATION_THRESHOLD_METERS = 25
export const METERS_PER_UNIT = 5
export const MINIMAP_COMPACT_MULT = 1.0
export const MINIMAP_WIDE_MULT = 1.85

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

export function clampZoom(zoom) {
  if (!Number.isFinite(zoom)) return MAP_ZOOM_MIN
  return clamp(zoom, MAP_ZOOM_MIN, MAP_ZOOM_MAX)
}

export function worldBounds(limits) {
  const box = limits || matchLimits
  let minX = Number.isFinite(box.west) ? box.west : -(Number.isFinite(box.x) ? box.x : matchLimits.x)
  let maxX = Number.isFinite(box.x) ? box.x : matchLimits.x
  let minZ = Number.isFinite(box.north) ? box.north : -(Number.isFinite(box.z) ? box.z : matchLimits.z)
  let maxZ = Number.isFinite(box.south)
    ? box.south
    : (Number.isFinite(box.z) ? box.z : matchLimits.z)
  if (maxX <= minX) {
    const mid = Number.isFinite(minX) ? minX : 0
    minX = mid - 100
    maxX = mid + 100
  }
  if (maxZ <= minZ) {
    const mid = Number.isFinite(minZ) ? minZ : 0
    minZ = mid - 100
    maxZ = mid + 100
  }
  const width = maxX - minX
  const height = maxZ - minZ
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    width,
    height,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5
  }
}

export function mapLimitsForState(state, me = null) {
  if (state?.airspace) return state.airspace
  if (state?.flight) return freeLimits
  let minX = state?.relay ? -320 : -260
  let maxX = state?.relay ? 320 : 260
  let minZ = state?.relay ? -220 : -200
  let maxZ = state?.relay ? 240 : 200
  const expand = (p) => {
    if (!p || p.vacant || p.distant) return
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return
    if (p.x - 45 < minX) minX = Math.max(-matchLimits.x, p.x - 45)
    if (p.x + 45 > maxX) maxX = Math.min(matchLimits.x, p.x + 45)
    if (p.z - 45 < minZ) minZ = Math.max(-matchLimits.z, p.z - 45)
    if (p.z + 45 > maxZ) maxZ = Math.min(matchLimits.z, p.z + 45)
  }
  expand(me)
  if (Array.isArray(state?.players)) {
    for (const p of state.players) {
      if (p && p.hp > 0) expand(p)
    }
  }
  return { west: minX, x: maxX, north: minZ, z: maxZ, y: matchLimits.y }
}

export function computeBaseScale(bounds, rect) {
  const rw = Math.max(1, rect?.width || 1)
  const rh = Math.max(1, rect?.height || 1)
  const pad = Math.min(18, Math.min(rw, rh) * 0.04)
  const aw = Math.max(1, rw - pad * 2)
  const ah = Math.max(1, rh - pad * 2)
  return Math.min(aw / bounds.width, ah / bounds.height)
}

export function clampPan(cx, cz, zoom, rect, limits) {
  const bounds = worldBounds(limits)
  const z = clampZoom(zoom)
  const safeCx = Number.isFinite(cx) ? cx : bounds.cx
  const safeCz = Number.isFinite(cz) ? cz : bounds.cz
  if (z <= MAP_ZOOM_MIN + 1e-4) {
    return { cx: bounds.cx, cz: bounds.cz }
  }
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
    return {
      cx: clamp(safeCx, bounds.minX, bounds.maxX),
      cz: clamp(safeCz, bounds.minZ, bounds.maxZ)
    }
  }
  const scale = computeBaseScale(bounds, rect) * z
  const halfVisW = rect.width / (2 * scale)
  const halfVisH = rect.height / (2 * scale)
  const excessX = bounds.width * 0.5 - halfVisW
  const excessZ = bounds.height * 0.5 - halfVisH
  const clampedCx = excessX <= 0
    ? bounds.cx
    : clamp(safeCx, Math.max(bounds.minX, bounds.cx - excessX), Math.min(bounds.maxX, bounds.cx + excessX))
  const clampedCz = excessZ <= 0
    ? bounds.cz
    : clamp(safeCz, Math.max(bounds.minZ, bounds.cz - excessZ), Math.min(bounds.maxZ, bounds.cz + excessZ))
  return { cx: clampedCx, cz: clampedCz }
}

export function computeMapViewport(mapState, rect, limits) {
  const bounds = worldBounds(limits)
  const vp = {
    x: Number.isFinite(rect?.x) ? rect.x : 0,
    y: Number.isFinite(rect?.y) ? rect.y : 0,
    width: Math.max(1, Number.isFinite(rect?.width) ? rect.width : 1),
    height: Math.max(1, Number.isFinite(rect?.height) ? rect.height : 1)
  }
  const zoom = clampZoom(mapState?.zoom ?? MAP_ZOOM_MIN)
  const baseScale = computeBaseScale(bounds, vp)
  const scale = baseScale * zoom
  const { cx, cz } = clampPan(mapState?.cx ?? bounds.cx, mapState?.cz ?? bounds.cz, zoom, vp, bounds)
  const centerX = vp.x + vp.width * 0.5
  const centerY = vp.y + vp.height * 0.5
  const ox = centerX - cx * scale
  const oy = centerY - cz * scale
  const worldToScreen = (wx, wz) => ({ x: ox + wx * scale, y: oy + wz * scale })
  const screenToWorld = (sx, sy) => ({ x: (sx - ox) / scale, z: (sy - oy) / scale })
  return { baseScale, scale, zoom, ox, oy, cx, cz, bounds, rect: vp, worldToScreen, screenToWorld }
}

export function suggestedInitialZoom(limits, rect = null, me = null) {
  const bounds = worldBounds(limits)
  // Practice / Match arenas are smaller than the full Victoria Harbour open world.
  // Fit nicely so pilots don't collapse into a blob at 1.0x!
  if (!limits?.south && bounds.width <= 720 && bounds.height <= 560) {
    return clampZoom(3.6)
  }
  if (me && !limits?.south && bounds.width <= 1200) {
    return clampZoom(2.4)
  }
  if (rect?.width && rect.width < 460 && !limits?.south) {
    return clampZoom(2.2)
  }
  return MAP_ZOOM_MIN
}

export function computeFullMapLayout(width, height, opts = {}) {
  const w = Math.max(1, Math.round(width || 0))
  const h = Math.max(1, Math.round(height || 0))
  const safe = Math.max(0, Number(opts?.safe) || 0)
  const safeLeft = Math.max(0, Number(opts?.safeLeft) || 0)
  const safeRight = Math.max(0, Number(opts?.safeRight) || 0)
  const safeBottom = Math.max(0, Number(opts?.safeBottom) || 0)
  const compact = w < 640 || h < 500
  const narrow = w < 420
  const shortLandscape = h < 440 && w > h

  const marginX = compact ? 8 : Math.round(clamp(w * 0.045, 16, 52))
  const topMargin = (compact ? 8 : Math.round(clamp(h * 0.045, 16, 40))) + safe
  const bottomMargin = (compact ? 10 : Math.round(clamp(h * 0.045, 16, 40))) + safeBottom

  const frameW = Math.max(240, Math.min(1320, w - marginX * 2 - safeLeft - safeRight))
  const frameH = Math.max(220, Math.min(840, h - topMargin - bottomMargin))
  const frameX = Math.round(safeLeft + (w - safeLeft - safeRight - frameW) * 0.5)
  const frameY = Math.round(topMargin + Math.max(0, (h - topMargin - bottomMargin - frameH) * 0.5))
  const frame = { x: frameX, y: frameY, width: frameW, height: frameH, radius: compact ? 14 : 18 }

  const inset = compact ? 6 : 8
  const viewport = {
    x: frame.x + inset,
    y: frame.y + inset,
    width: Math.max(1, frame.width - inset * 2),
    height: Math.max(1, frame.height - inset * 2),
    radius: Math.max(8, frame.radius - 4)
  }

  const pad = compact ? 10 : 14
  const btn = opts?.touch ? 44 : compact ? 36 : 40
  const headerH = compact ? 40 : 44
  const closeRect = {
    id: 'close',
    x: frame.x + frame.width - pad - btn,
    y: frame.y + pad,
    width: btn,
    height: btn
  }
  const header = {
    x: frame.x + pad,
    y: frame.y + pad,
    width: Math.max(120, closeRect.x - frame.x - pad * 2),
    height: headerH
  }

  // Right-side GTA V vertical zoom & center stack
  const stackW = btn + 8
  const zoomLabelH = compact ? 20 : 24
  const gap = shortLandscape ? 4 : 6
  const stackX = frame.x + frame.width - pad - stackW
  const stackTotalH = btn + 4 + zoomLabelH + 4 + btn + gap + btn + gap + btn + 12
  const minStackY = closeRect.y + closeRect.height + 8
  const maxStackY = Math.max(minStackY, frame.y + frame.height - (shortLandscape ? 46 : compact ? 58 : 66) - stackTotalH)
  const idealStackY = Math.round(frame.y + (frame.height - stackTotalH) * 0.5)
  const stackY = clamp(idealStackY, minStackY, maxStackY)
  const bx = stackX + 4
  const yZoomIn = stackY + 6
  const yZoomReadout = yZoomIn + btn + 4
  const yZoomOut = yZoomReadout + zoomLabelH + 4
  const yCenter = yZoomOut + btn + gap
  const yReset = yCenter + btn + gap

  const zoomBar = { x: stackX, y: stackY, width: stackW, height: stackTotalH, readoutY: yZoomReadout, readoutH: zoomLabelH }
  const buttons = {
    close: closeRect,
    zoomIn: { id: 'zoomIn', x: bx, y: yZoomIn, width: btn, height: btn },
    zoomOut: { id: 'zoomOut', x: bx, y: yZoomOut, width: btn, height: btn },
    center: { id: 'center', x: bx, y: yCenter, width: btn, height: btn },
    reset: { id: 'reset', x: bx, y: yReset, width: btn, height: btn }
  }

  const legendH = compact ? 30 : 34
  const legendW = narrow
    ? Math.max(150, frame.width - pad * 2)
    : Math.min(compact ? 310 : 420, frame.width - pad * 2 - (compact ? 110 : 210))
  const legend = {
    x: frame.x + pad,
    y: frame.y + frame.height - pad - legendH,
    width: legendW,
    height: legendH
  }

  return { width: w, height: h, compact, narrow, shortLandscape, frame, viewport, header, legend, zoomBar, buttons }
}

export function hitTestRect(sx, sy, rect) {
  if (!rect || !Number.isFinite(sx) || !Number.isFinite(sy)) return false
  return sx >= rect.x && sx <= rect.x + rect.width && sy >= rect.y && sy <= rect.y + rect.height
}

export function hitTestMapControls(sx, sy, layout) {
  if (!layout || !Number.isFinite(sx) || !Number.isFinite(sy)) return null
  const btns = layout.buttons
  if (btns) {
    for (const key of ['close', 'zoomIn', 'zoomOut', 'center', 'reset']) {
      if (hitTestRect(sx, sy, btns[key])) return key
    }
  }
  if (hitTestRect(sx, sy, layout.viewport)) return 'viewport'
  if (hitTestRect(sx, sy, layout.frame)) return 'frame'
  return 'outside'
}

export function hitTestStop(sx, sy, viewport, stops, radiusPx = 18) {
  if (!viewport || !Array.isArray(stops) || !Number.isFinite(sx) || !Number.isFinite(sy)) return null
  let best = null
  let bestD2 = radiusPx * radiusPx
  for (const stop of stops) {
    if (!stop) continue
    const pt = viewport.worldToScreen(stop.x, stop.z)
    const dx = pt.x - sx
    const dy = pt.y - sy
    const d2 = dx * dx + dy * dy
    if (d2 <= bestD2) {
      bestD2 = d2
      best = stop
    }
  }
  return best
}

// Classify a player contact for BOTH minimap & full-screen tactical map radar.
// Open World PvP / FFA marks EVERY non-self living pilot as a red 'enemy' spot
// (even if teams aren't pre-differentiated). Peaceful sightseeing keeps pilots
// calm cyan ('neutral'). Team modes mark opponents 'enemy' and teammates 'ally'.
export function classifyRadarContact(state, me, p) {
  if (!me || !p || p.vacant || p.distant || p.id === me.id || !(p.hp > 0)) return null
  if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return null
  if (state?.pvp) return 'enemy'
  if (state?.flight && !state?.pvp) return 'neutral'
  return p.team === me.team ? 'ally' : 'enemy'
}

// Returns +1 when target is >25m (5 world units) above me, -1 when >25m below, else 0.
export function elevationIndicator(me, p, thresholdUnits = ELEVATION_THRESHOLD_UNITS) {
  if (!me || !p || !Number.isFinite(me.y) || !Number.isFinite(p.y)) return 0
  const dy = p.y - me.y
  if (dy > thresholdUnits) return 1
  if (dy < -thresholdUnits) return -1
  return 0
}

// Gather on-radar contacts and off-radar directional edge threat indicators for the corner minimap.
// Coordinates (x, y) are in world-north-up scaled space centered at `me` (prior to `-yaw` rotation).
export function collectMinimapContacts(state, me, innerRadius, scale, maxOnRadar = 48, maxEdgeThreats = 12) {
  const onRadar = []
  const offRadar = []
  let enemyCount = 0
  let allyCount = 0
  let neutralCount = 0

  if (!state || !me || !Array.isArray(state.players) || !(innerRadius > 0) || !(scale > 0)) {
    return { onRadar, offRadar, enemyCount, allyCount, neutralCount }
  }

  const onLimit = Math.max(4, innerRadius - 3.5)
  const onLimit2 = onLimit * onLimit
  const edgeR = Math.max(4, innerRadius - 3)

  for (const p of state.players) {
    const kind = classifyRadarContact(state, me, p)
    if (!kind) continue
    const hostile = kind === 'enemy'
    if (hostile) enemyCount++
    else if (kind === 'ally') allyCount++
    else neutralCount++

    const dx = p.x - me.x
    const dz = p.z - me.z
    const dist = Math.hypot(dx, dz)
    const x = dx * scale
    const y = dz * scale
    const d2 = x * x + y * y
    const locked = hostile && p.id === me.target && !(p.invuln > 0)
    const elevation = elevationIndicator(me, p)

    if (d2 <= onLimit2) {
      onRadar.push({
        p,
        kind,
        hostile,
        x,
        y,
        dist,
        distMeters: Math.round(dist * METERS_PER_UNIT),
        locked,
        elevation,
        rank: locked ? -2 : hostile ? d2 * 0.25 : d2 + 1e6
      })
    } else if (hostile && dist > 1e-4) {
      const mr = Math.sqrt(d2)
      const ux = x / mr
      const uy = y / mr
      offRadar.push({
        p,
        kind: 'enemy',
        hostile: true,
        x: ux * edgeR,
        y: uy * edgeR,
        ux,
        uy,
        angle: Math.atan2(uy, ux),
        dist,
        distMeters: Math.round(dist * METERS_PER_UNIT),
        locked,
        elevation
      })
    }
  }

  if (onRadar.length > maxOnRadar) {
    onRadar.sort((a, b) => a.rank - b.rank)
    onRadar.length = maxOnRadar
  }
  // Draw allies/neutrals first so vivid red enemy spots always sit cleanly on top.
  onRadar.sort((a, b) => {
    if (a.hostile !== b.hostile) return a.hostile ? 1 : -1
    if (a.locked !== b.locked) return a.locked ? 1 : -1
    return b.dist - a.dist
  })

  if (offRadar.length > 1) {
    offRadar.sort((a, b) => (a.locked === b.locked ? a.dist - b.dist : a.locked ? -1 : 1))
  }
  if (offRadar.length > maxEdgeThreats) offRadar.length = maxEdgeThreats
  for (let i = 0; i < offRadar.length; i++) offRadar[i].priority = i

  return { onRadar, offRadar, enemyCount, allyCount, neutralCount }
}

// Gather all contacts projected onto the full-screen GTA tactical map viewport,
// plus clamped border arrows for hostile enemies outside the zoomed viewport.
export function collectFullMapContacts(state, me, viewport, edgeMargin = 14) {
  const inside = []
  const offscreen = []
  let enemyCount = 0
  let allyCount = 0
  let neutralCount = 0

  if (!state || !me || !viewport || !Array.isArray(state.players)) {
    return { inside, offscreen, enemyCount, allyCount, neutralCount }
  }

  const { rect } = viewport
  const minX = rect.x + edgeMargin
  const maxX = rect.x + rect.width - edgeMargin
  const minY = rect.y + edgeMargin
  const maxY = rect.y + rect.height - edgeMargin
  const midX = rect.x + rect.width * 0.5
  const midY = rect.y + rect.height * 0.5
  const halfW = Math.max(1, (maxX - minX) * 0.5)
  const halfH = Math.max(1, (maxY - minY) * 0.5)

  for (const p of state.players) {
    const kind = classifyRadarContact(state, me, p)
    if (!kind) continue
    const hostile = kind === 'enemy'
    if (hostile) enemyCount++
    else if (kind === 'ally') allyCount++
    else neutralCount++

    const dist = Math.hypot(p.x - me.x, p.z - me.z)
    const distMeters = Math.round(dist * METERS_PER_UNIT)
    const { x: sx, y: sy } = viewport.worldToScreen(p.x, p.z)
    const locked = hostile && p.id === me.target && !(p.invuln > 0)
    const elevation = elevationIndicator(me, p)

    const visible = sx >= rect.x - 4 && sx <= rect.x + rect.width + 4 &&
      sy >= rect.y - 4 && sy <= rect.y + rect.height + 4

    if (visible) {
      inside.push({ p, kind, hostile, sx, sy, dist, distMeters, locked, elevation })
    } else if (hostile) {
      const vx = sx - midX
      const vy = sy - midY
      const tx = Math.abs(vx) > 1e-4 ? halfW / Math.abs(vx) : Infinity
      const ty = Math.abs(vy) > 1e-4 ? halfH / Math.abs(vy) : Infinity
      const t = Math.min(tx, ty)
      const edgeX = clamp(midX + vx * t, minX, maxX)
      const edgeY = clamp(midY + vy * t, minY, maxY)
      offscreen.push({
        p,
        kind: 'enemy',
        hostile: true,
        sx,
        sy,
        edgeX,
        edgeY,
        angle: Math.atan2(vy, vx),
        dist,
        distMeters,
        locked,
        elevation
      })
    }
  }

  // Draw calm allies/neutrals first, then red enemies on top (nearest/locked last -> crispest top z-order).
  inside.sort((a, b) => {
    if (a.hostile !== b.hostile) return a.hostile ? 1 : -1
    if (a.locked !== b.locked) return a.locked ? 1 : -1
    return b.dist - a.dist
  })
  offscreen.sort((a, b) => (a.locked === b.locked ? a.dist - b.dist : a.locked ? -1 : 1))

  return { inside, offscreen, enemyCount, allyCount, neutralCount }
}

// Smooth GTA-style tactical map zoom/pan + minimap zoom controller.
export function createMapZoom(initial = {}) {
  const startZoom = clampZoom(initial.zoom ?? MAP_ZOOM_MIN)
  const state = {
    open: Boolean(initial.open),
    zoom: startZoom,
    targetZoom: startZoom,
    cx: Number.isFinite(initial.cx) ? initial.cx : 0,
    cz: Number.isFinite(initial.cz) ? initial.cz : 0,
    targetCx: Number.isFinite(initial.cx) ? initial.cx : 0,
    targetCz: Number.isFinite(initial.cz) ? initial.cz : 0,
    dragging: false,
    didDrag: false,
    dragStartX: 0,
    dragStartY: 0,
    dragLastX: 0,
    dragLastY: 0,
    pinching: false,
    pinchStartDist: 0,
    pinchStartZoom: startZoom,
    pinchWorldX: 0,
    pinchWorldZ: 0,
    minimapWide: Boolean(initial.minimapWide),
    minimapMult: initial.minimapWide ? MINIMAP_WIDE_MULT : MINIMAP_COMPACT_MULT,
    hoverControl: null,
    downHit: null,
    lastLayout: null,
    focusedPilotId: null
  }

  function applyTargetClamp(rect, limits) {
    const c = clampPan(state.targetCx, state.targetCz, state.targetZoom, rect, limits)
    state.targetCx = c.cx
    state.targetCz = c.cz
    return c
  }

  function openMap(me, limits, opts = {}) {
    const bounds = worldBounds(limits)
    const rect = opts?.rect ?? state.lastLayout?.viewport ?? null
    const z = clampZoom(opts?.zoom ?? suggestedInitialZoom(limits, rect, me))
    const rawCx = Number.isFinite(me?.x) ? me.x : bounds.cx
    const rawCz = Number.isFinite(me?.z) ? me.z : bounds.cz
    const c = clampPan(rawCx, rawCz, z, rect, bounds)
    state.open = true
    state.zoom = state.targetZoom = z
    state.cx = state.targetCx = c.cx
    state.cz = state.targetCz = c.cz
    state.dragging = false
    state.didDrag = false
    state.pinching = false
    state.hoverControl = null
    state.downHit = null
    state.focusedPilotId = Number.isInteger(opts?.focusPilotId) ? opts.focusPilotId : null
    return true
  }

  function closeMap() {
    state.open = false
    state.dragging = false
    state.didDrag = false
    state.pinching = false
    state.hoverControl = null
    state.downHit = null
    state.focusedPilotId = null
    return false
  }

  function toggleMap(me, limits, opts = {}) {
    return state.open ? closeMap() : openMap(me, limits, opts)
  }

  function setZoom(level, anchorX = null, anchorY = null, rect = null, limits = null) {
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const bounds = worldBounds(limits)
    const prevZ = state.targetZoom
    const nextZ = clampZoom(level)
    if (vpRect && vpRect.width > 0 && vpRect.height > 0) {
      const baseScale = computeBaseScale(bounds, vpRect)
      const prevScale = baseScale * prevZ
      const nextScale = baseScale * nextZ
      const midX = vpRect.x + vpRect.width * 0.5
      const midY = vpRect.y + vpRect.height * 0.5
      const ax = Number.isFinite(anchorX) && hitTestRect(anchorX, anchorY, vpRect) ? anchorX : midX
      const ay = Number.isFinite(anchorY) && hitTestRect(anchorX, anchorY, vpRect) ? anchorY : midY
      const prevCenter = clampPan(state.targetCx, state.targetCz, prevZ, vpRect, bounds)
      const wx = prevCenter.cx + (ax - midX) / prevScale
      const wz = prevCenter.cz + (ay - midY) / prevScale
      state.targetZoom = nextZ
      state.targetCx = wx - (ax - midX) / nextScale
      state.targetCz = wz - (ay - midY) / nextScale
      applyTargetClamp(vpRect, bounds)
    } else {
      state.targetZoom = nextZ
      applyTargetClamp(null, bounds)
    }
    return state.targetZoom
  }

  function zoomBy(factor, anchorX = null, anchorY = null, rect = null, limits = null) {
    if (!Number.isFinite(factor) || factor <= 0) return state.targetZoom
    return setZoom(state.targetZoom * factor, anchorX, anchorY, rect, limits)
  }

  function zoomStep(direction, rect = null, limits = null) {
    const factor = direction >= 0 ? MAP_ZOOM_STEP : 1 / MAP_ZOOM_STEP
    return zoomBy(factor, null, null, rect, limits)
  }

  function zoomAt(deltaY, screenX, screenY, rect = null, limits = null) {
    if (!Number.isFinite(deltaY) || deltaY === 0) return state.targetZoom
    const clampedDelta = clamp(deltaY, -240, 240)
    const factor = Math.pow(1.0022, -clampedDelta)
    return zoomBy(factor, screenX, screenY, rect, limits)
  }

  function centerOn(me, limits = null, rect = null, minZoom = null) {
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const bounds = worldBounds(limits)
    if (Number.isFinite(minZoom)) {
      state.targetZoom = clampZoom(Math.max(state.targetZoom, minZoom))
    }
    state.targetCx = Number.isFinite(me?.x) ? me.x : bounds.cx
    state.targetCz = Number.isFinite(me?.z) ? me.z : bounds.cz
    applyTargetClamp(vpRect, bounds)
    return { cx: state.targetCx, cz: state.targetCz, zoom: state.targetZoom }
  }

  function reset(me = null, limits = null, rect = null) {
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const bounds = worldBounds(limits)
    state.targetZoom = MAP_ZOOM_MIN
    state.targetCx = Number.isFinite(me?.x) ? me.x : bounds.cx
    state.targetCz = Number.isFinite(me?.z) ? me.z : bounds.cz
    state.focusedPilotId = null
    applyTargetClamp(vpRect, bounds)
    return { cx: state.targetCx, cz: state.targetCz, zoom: state.targetZoom }
  }

  function setFocusedPilot(pilotId) {
    state.focusedPilotId = Number.isInteger(pilotId) ? pilotId : null
    return state.focusedPilotId
  }

  function beginDrag(sx, sy) {
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return
    state.dragging = true
    state.didDrag = false
    state.dragStartX = state.dragLastX = sx
    state.dragStartY = state.dragLastY = sy
  }

  function moveDrag(sx, sy, rect = null, limits = null) {
    if (!state.dragging || !Number.isFinite(sx) || !Number.isFinite(sy)) return false
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const dx = sx - state.dragLastX
    const dy = sy - state.dragLastY
    state.dragLastX = sx
    state.dragLastY = sy
    if (Math.hypot(sx - state.dragStartX, sy - state.dragStartY) > 4) {
      state.didDrag = true
    }
    if (!vpRect || !(vpRect.width > 0) || !(vpRect.height > 0)) return state.didDrag
    const bounds = worldBounds(limits)
    const scale = computeBaseScale(bounds, vpRect) * state.zoom
    if (scale > 0 && state.zoom > MAP_ZOOM_MIN + 1e-4) {
      const next = clampPan(state.cx - dx / scale, state.cz - dy / scale, state.zoom, vpRect, bounds)
      state.cx = state.targetCx = next.cx
      state.cz = state.targetCz = next.cz
    }
    return state.didDrag
  }

  function endDrag() {
    const didDrag = state.didDrag
    state.dragging = false
    state.didDrag = false
    return { didDrag }
  }

  function beginPinch(p1, p2, rect = null, limits = null) {
    if (!p1 || !p2) return
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const dist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y))
    const midX = (p1.x + p2.x) * 0.5
    const midY = (p1.y + p2.y) * 0.5
    state.pinching = true
    state.dragging = false
    state.pinchStartDist = dist
    state.pinchStartZoom = state.zoom
    if (vpRect && vpRect.width > 0 && vpRect.height > 0) {
      const vp = computeMapViewport(state, vpRect, limits)
      const w = vp.screenToWorld(midX, midY)
      state.pinchWorldX = w.x
      state.pinchWorldZ = w.z
    } else {
      state.pinchWorldX = state.cx
      state.pinchWorldZ = state.cz
    }
  }

  function movePinch(p1, p2, rect = null, limits = null) {
    if (!state.pinching || !p1 || !p2) return state.zoom
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const bounds = worldBounds(limits)
    const dist = Math.max(8, Math.hypot(p2.x - p1.x, p2.y - p1.y))
    const nextZoom = clampZoom(state.pinchStartZoom * (dist / Math.max(8, state.pinchStartDist)))
    state.zoom = state.targetZoom = nextZoom
    if (vpRect && vpRect.width > 0 && vpRect.height > 0) {
      const midX = (p1.x + p2.x) * 0.5
      const midY = (p1.y + p2.y) * 0.5
      const scale = computeBaseScale(bounds, vpRect) * nextZoom
      const rawCx = state.pinchWorldX - (midX - (vpRect.x + vpRect.width * 0.5)) / scale
      const rawCz = state.pinchWorldZ - (midY - (vpRect.y + vpRect.height * 0.5)) / scale
      const c = clampPan(rawCx, rawCz, nextZoom, vpRect, bounds)
      state.cx = state.targetCx = c.cx
      state.cz = state.targetCz = c.cz
    }
    return nextZoom
  }

  function endPinch() {
    state.pinching = false
  }

  function step(dt, reduced = false, rect = null, limits = null) {
    const vpRect = rect ?? state.lastLayout?.viewport ?? null
    const alpha = reduced || !Number.isFinite(dt) || dt <= 0
      ? 1
      : 1 - Math.exp(-14 * Math.min(0.1, dt))

    if (Math.abs(state.targetZoom - state.zoom) < 1e-4) state.zoom = state.targetZoom
    else state.zoom += (state.targetZoom - state.zoom) * alpha

    if (Math.abs(state.targetCx - state.cx) < 1e-3) state.cx = state.targetCx
    else state.cx += (state.targetCx - state.cx) * alpha

    if (Math.abs(state.targetCz - state.cz) < 1e-3) state.cz = state.targetCz
    else state.cz += (state.targetCz - state.cz) * alpha

    if (vpRect && limits) {
      const c = clampPan(state.cx, state.cz, state.zoom, vpRect, limits)
      state.cx = c.cx
      state.cz = c.cz
    }

    const targetMult = state.minimapWide ? MINIMAP_WIDE_MULT : MINIMAP_COMPACT_MULT
    if (Math.abs(targetMult - state.minimapMult) < 1e-3) state.minimapMult = targetMult
    else state.minimapMult += (targetMult - state.minimapMult) * alpha
  }

  function toggleMinimapZoom() {
    state.minimapWide = !state.minimapWide
    return state.minimapWide
  }

  function setMinimapWide(wide) {
    state.minimapWide = Boolean(wide)
    return state.minimapWide
  }

  function handleWheel(deltaY, sx, sy, layout = null, limits = null) {
    if (!state.open) return { handled: false, zoom: state.targetZoom }
    const l = layout ?? state.lastLayout
    const vpRect = l?.viewport ?? null
    if (l && !hitTestRect(sx, sy, l.frame)) return { handled: false, zoom: state.targetZoom }
    const zoom = zoomAt(deltaY, sx, sy, vpRect, limits)
    return { handled: true, zoom }
  }

  function handlePointerDown(sx, sy, layout = null) {
    if (!state.open) return { handled: false, hit: null }
    const l = layout ?? state.lastLayout
    const hit = hitTestMapControls(sx, sy, l)
    state.downHit = hit
    if (hit === 'viewport') {
      beginDrag(sx, sy)
      return { handled: true, hit }
    }
    return { handled: hit !== null, hit }
  }

  function handlePointerMove(sx, sy, layout = null, limits = null) {
    if (!state.open) return { handled: false, dragged: false, hoverControl: null }
    const l = layout ?? state.lastLayout
    const hit = hitTestMapControls(sx, sy, l)
    state.hoverControl = hit && hit !== 'viewport' && hit !== 'frame' && hit !== 'outside' ? hit : null
    if (state.dragging) {
      const dragged = moveDrag(sx, sy, l?.viewport ?? null, limits)
      return { handled: true, dragged, hoverControl: state.hoverControl }
    }
    return { handled: hit !== 'outside', dragged: false, hoverControl: state.hoverControl }
  }

  function handlePointerUp(sx, sy, layout = null, me = null, limits = null) {
    if (!state.open) return { handled: false, action: null }
    const l = layout ?? state.lastLayout
    const startedOn = state.downHit
    state.downHit = null
    const { didDrag } = endDrag()
    if (didDrag) return { handled: true, action: 'pan' }
    const hit = hitTestMapControls(sx, sy, l)
    if (startedOn && startedOn !== hit) {
      return { handled: true, action: null }
    }
    if (hit === 'zoomIn') {
      zoomStep(1, l?.viewport ?? null, limits)
      return { handled: true, action: 'zoomIn' }
    }
    if (hit === 'zoomOut') {
      zoomStep(-1, l?.viewport ?? null, limits)
      return { handled: true, action: 'zoomOut' }
    }
    if (hit === 'center') {
      centerOn(me, limits, l?.viewport ?? null, state.targetZoom < 2.2 ? 2.5 : null)
      return { handled: true, action: 'center' }
    }
    if (hit === 'reset') {
      reset(me, limits, l?.viewport ?? null)
      return { handled: true, action: 'reset' }
    }
    if (hit === 'close' || hit === 'outside') {
      closeMap()
      return { handled: true, action: 'close' }
    }
    return { handled: hit === 'viewport' || hit === 'frame', action: hit === 'viewport' ? 'mapClick' : null }
  }

  function handleKey(code, me = null, limits = null, layout = null) {
    if (!state.open) return { handled: false, action: null }
    const vpRect = (layout ?? state.lastLayout)?.viewport ?? null
    if (code === 'Equal' || code === 'NumpadAdd') {
      zoomStep(1, vpRect, limits)
      return { handled: true, action: 'zoomIn' }
    }
    if (code === 'Minus' || code === 'NumpadSubtract') {
      zoomStep(-1, vpRect, limits)
      return { handled: true, action: 'zoomOut' }
    }
    if (code === 'Digit0' || code === 'Numpad0') {
      reset(me, limits, vpRect)
      return { handled: true, action: 'reset' }
    }
    if (code === 'KeyR' || code === 'Home') {
      centerOn(me, limits, vpRect, state.targetZoom < 2.2 ? 2.5 : null)
      return { handled: true, action: 'center' }
    }
    if (code === 'KeyM' || code === 'Escape') {
      closeMap()
      return { handled: true, action: 'close' }
    }
    return { handled: false, action: null }
  }

  function getSnapshot() {
    return {
      open: state.open,
      zoom: state.zoom,
      targetZoom: state.targetZoom,
      cx: state.cx,
      cz: state.cz,
      targetCx: state.targetCx,
      targetCz: state.targetCz,
      dragging: state.dragging,
      pinching: state.pinching,
      minimapWide: state.minimapWide,
      minimapMult: state.minimapMult,
      hoverControl: state.hoverControl,
      focusedPilotId: state.focusedPilotId
    }
  }

  return {
    get open() { return state.open },
    get zoom() { return state.zoom },
    get targetZoom() { return state.targetZoom },
    get cx() { return state.cx },
    get cz() { return state.cz },
    get targetCx() { return state.targetCx },
    get targetCz() { return state.targetCz },
    get dragging() { return state.dragging },
    get didDrag() { return state.didDrag },
    get pinching() { return state.pinching },
    get minimapWide() { return state.minimapWide },
    get minimapMult() { return state.minimapMult },
    get hoverControl() { return state.hoverControl },
    set hoverControl(v) { state.hoverControl = v },
    get lastLayout() { return state.lastLayout },
    set lastLayout(v) { state.lastLayout = v },
    get focusedPilotId() { return state.focusedPilotId },
    openMap,
    closeMap,
    toggleMap,
    setZoom,
    zoomBy,
    zoomStep,
    zoomAt,
    centerOn,
    reset,
    setFocusedPilot,
    beginDrag,
    moveDrag,
    endDrag,
    beginPinch,
    movePinch,
    endPinch,
    step,
    toggleMinimapZoom,
    setMinimapWide,
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handleKey,
    getSnapshot
  }
}

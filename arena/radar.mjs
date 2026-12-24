import { matchLimits, southLimit } from './flight-limits.mjs'
import { radarCourse } from './waypoint.mjs'
import { relayAt, zones as relayZones } from './relay.mjs'
import { landmarks } from './landmarks.mjs'
import { stops as flightStops } from './flight-stops.mjs'
import { boxes, DECK_X, DECK_Z, blocked } from './map.mjs'
import { columns, gridOf } from './chunk-layout.mjs'
import { chunkDamage, damagedGrid } from './destruction.mjs'
import { roadLines } from './roads-data.mjs'
import { coast } from './shore-data.mjs'
import { center, range } from './sim-aim.mjs'
import { SNIPER_STEALTH_TAG_RANGE, isStealthSniping } from './sniper-scope.mjs'
import { paintHills } from './chart-relief.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { glass, traceRoundRect, type } from './instruments.mjs'
import { isZhLocale, normalizeLocale } from './locale.mjs'
import { translate } from './locale-translate.mjs'

const resolveRadarLang = (lang) => normalizeLocale(lang) || 'en'
import {
  MAP_ZOOM_MIN,
  MAP_ZOOM_MAX,
  METERS_PER_UNIT,
  MINIMAP_WIDE_MULT,
  classifyRadarContact,
  collectFullMapContacts,
  collectMinimapContacts,
  computeFullMapLayout,
  computeMapViewport,
  createMapZoom,
  elevationIndicator,
  hitTestMapControls,
  hitTestRect,
  hitTestStop,
  mapLimitsForState,
  worldBounds
} from './map-zoom.mjs'

export {
  MAP_ZOOM_MIN,
  MAP_ZOOM_MAX,
  classifyRadarContact,
  collectFullMapContacts,
  collectMinimapContacts,
  computeFullMapLayout,
  computeMapViewport,
  createMapZoom,
  elevationIndicator,
  hitTestMapControls,
  hitTestRect,
  hitTestStop,
  mapLimitsForState,
  worldBounds
}

const tau = 2 * Math.PI
const ally = '#54ebff'
const enemyCore = '#ff4545'
const enemyGlow = '#ff5a52'
const enemySoft = '#ff8585'
const threat = '#ff695c'
const gold = '#ffd081'
const ink = '#061528'
const pearl = '#f6fbff'
const SCALE_STEPS = [50, 100, 200, 500, 1000, 2000, 5000]

const LANDMARK_NAMES = {
  ifc: ['Two IFC', '國際金融中心'],
  icc: ['ICC', '環球貿易廣場'],
  bank: ['BOC Tower', '中銀大廈'],
  plaza: ['Central Plaza', '中環廣場'],
  centre: ['The Center', '中環中心'],
  convention: ['HKCEC', '會展中心'],
  clock: ['Clock Tower', '尖沙咀鐘樓'],
  museum: ['Space Museum', '太空館'],
  hsbc: ['HSBC', '滙豐總行'],
  k11: ['Victoria Dockside', '尖沙咀海濱'],
  wheel: ['HK Wheel', '摩天輪'],
  hopewell: ['Hopewell', '合和中心']
}
const PRIMARY_LANDMARKS = new Set(['ifc', 'icc', 'convention', 'clock', 'k11', 'bank'])

let cachedWorldPaths = null
function getWorldPaths() {
  if (cachedWorldPaths) return cachedWorldPaths
  if (typeof Path2D !== 'function') {
    cachedWorldPaths = { hasPath2D: false }
    return cachedWorldPaths
  }
  const land = new Path2D()
  for (const line of coast) {
    if (!line || line.length < 4) continue
    land.moveTo(line[0] * 0.1, line[1] * 0.1)
    for (let i = 2; i < line.length - 1; i += 2) land.lineTo(line[i] * 0.1, line[i + 1] * 0.1)
    land.closePath()
  }
  const roads = new Path2D()
  const elevated = new Path2D()
  for (const road of roadLines) {
    if (road.lanes < 2 && !road.elevated) continue
    const target = road.elevated ? elevated : roads
    for (let i = 0; i < road.points.length; i++) {
      const [rx, rz] = road.points[i]
      if (i) target.lineTo(rx, rz)
      else target.moveTo(rx, rz)
    }
  }
  cachedWorldPaths = { hasPath2D: true, land, roads, elevated }
  return cachedWorldPaths
}

// Static surfaces use one texel per world unit for the corner minimap.
// Deck, landmarks and contact symbols stay vector-sharp at any zoom.
function chart(halfW, halfH) {
  const canvas = typeof OffscreenCanvas === 'function'
    ? new OffscreenCanvas(2 * halfW, 2 * halfH)
    : document.createElement('canvas')
  canvas.width = halfW * 2
  canvas.height = halfH * 2
  const g = canvas.getContext('2d')
  g.translate(halfW, halfH)
  g.beginPath()
  for (const line of coast) {
    g.moveTo(line[0] / 10, line[1] / 10)
    for (let i = 2; i < line.length; i += 2) g.lineTo(line[i] / 10, line[i + 1] / 10)
    g.closePath()
  }
  g.fillStyle = '#3c566a'
  g.fill('evenodd')
  g.lineWidth = 2.3
  g.strokeStyle = '#a2cad5'
  g.stroke()
  g.clip('evenodd')
  for (const road of roadLines) {
    if (road.lanes < 2 && !road.elevated) continue
    g.strokeStyle = road.elevated ? '#769bad' : '#243f51'
    g.lineWidth = Math.max(1.8, road.width)
    g.beginPath()
    for (const [x, z] of road.points) g.lineTo(x, z)
    g.stroke()
  }
  return canvas
}

function circle(g, x, y, r, fill, stroke, w = 1) {
  g.beginPath()
  g.arc(x, y, r, 0, tau)
  if (fill) { g.fillStyle = fill; g.fill() }
  if (stroke) { g.lineWidth = w; g.strokeStyle = stroke; g.stroke() }
}

function drawElevationChevron(g, x, y, dir, size, fill) {
  if (!dir) return
  const hw = size * 0.92
  const hh = size * 0.65
  const s = dir > 0 ? -1 : 1 // +1 above -> apex up (-y); -1 below -> apex down (+y)
  g.save()
  g.beginPath()
  g.moveTo(x, y + hh * s)
  g.lineTo(x + hw, y - hh * s * 0.55)
  g.lineTo(x - hw, y - hh * s * 0.55)
  g.closePath()
  g.strokeStyle = ink
  g.lineWidth = 1.6
  g.lineJoin = 'round'
  g.stroke()
  g.fillStyle = fill
  g.fill()
  g.restore()
}

// Draw an unmistakable glowing red enemy radar spot or calm cyan ally/neutral blip.
function drawContactBlip(g, item, x, y, radius, now, reduced, fullMap = false) {
  const { p, hostile, locked, elevation } = item
  g.save()
  g.translate(x, y)

  if (hostile) {
    const phase = reduced ? 0.35 : (((now * 0.62) + (p.id * 0.19)) % 1 + 1) % 1
    const pulseR = radius + (fullMap ? 2.5 + phase * 12.5 : 1.8 + phase * 6.2)
    const pulseAlpha = reduced ? 0.34 : (1 - phase) * (1 - phase) * (fullMap ? 0.72 : 0.62)

    // Soft crimson glow halo
    const haloR = radius * (fullMap ? 2.9 : 2.5)
    if (typeof g.createRadialGradient === 'function') {
      const grad = g.createRadialGradient(0, 0, radius * 0.4, 0, 0, haloR)
      grad.addColorStop(0, 'rgba(255, 69, 69, 0.52)')
      grad.addColorStop(0.55, 'rgba(255, 58, 58, 0.18)')
      grad.addColorStop(1, 'rgba(255, 45, 45, 0)')
      circle(g, 0, 0, haloR, grad)
    } else {
      circle(g, 0, 0, haloR * 0.72, 'rgba(255, 69, 69, 0.28)')
    }

    // Subtle animated sonar pulse ring
    if (pulseAlpha > 0.03) {
      circle(g, 0, 0, pulseR, null, `rgba(255, 78, 72, ${pulseAlpha.toFixed(3)})`, fullMap ? 1.5 : 1.15)
    }

    // Subtle enemy facing nose tick on full map
    if (fullMap && Number.isFinite(p.yaw)) {
      g.save()
      g.rotate(p.yaw)
      g.beginPath()
      g.moveTo(0, -(radius + 4.8))
      g.lineTo(2.4, -(radius + 0.6))
      g.lineTo(-2.4, -(radius + 0.6))
      g.closePath()
      g.fillStyle = enemySoft
      g.fill()
      g.restore()
    }

    // Dark contrast ring -> crisp white halo -> vivid red radar core (#ff4545)
    circle(g, 0, 0, radius + 1.55, ink)
    circle(g, 0, 0, radius + 0.65, p.invuln > 0 ? 'rgba(255,210,205,0.72)' : 'rgba(255,255,255,0.92)')
    circle(g, 0, 0, radius, p.invuln > 0 ? '#ff7d75' : enemyCore)
    // Specular hot center dot
    circle(g, -radius * 0.22, -radius * 0.22, Math.max(0.85, radius * 0.28), 'rgba(255,240,238,0.72)')

    if (locked) {
      const lr = radius + (fullMap ? 5.2 : 3.4)
      circle(g, 0, 0, lr, null, pearl, fullMap ? 1.6 : 1.25)
      if (fullMap) {
        g.strokeStyle = gold
        g.lineWidth = 1.4
        const tk = lr + 3
        g.beginPath()
        g.moveTo(-tk, 0); g.lineTo(-lr + 1, 0)
        g.moveTo(lr - 1, 0); g.lineTo(tk, 0)
        g.moveTo(0, -tk); g.lineTo(0, -lr + 1)
        g.moveTo(0, lr - 1); g.lineTo(0, tk)
        g.stroke()
      }
    }
  } else {
    // Calm cyan ally / peaceful pilot dot
    if (fullMap && Number.isFinite(p.yaw)) {
      g.save()
      g.rotate(p.yaw)
      g.beginPath()
      g.moveTo(0, -(radius + 3.4))
      g.lineTo(2, -(radius + 0.4))
      g.lineTo(-2, -(radius + 0.4))
      g.closePath()
      g.fillStyle = 'rgba(140, 244, 255, 0.78)'
      g.fill()
      g.restore()
    }
    circle(g, 0, 0, radius + 1.1, ink)
    circle(g, 0, 0, radius, ally)
  }

  if (elevation !== 0) {
    const offset = radius + (fullMap ? 6.2 : 4.6)
    drawElevationChevron(
      g,
      0,
      elevation > 0 ? -offset : offset,
      elevation,
      fullMap ? 3.9 : 2.8,
      hostile ? enemySoft : '#a6f6ff'
    )
  }
  g.restore()
}

// Draw a directional red edge-clamped threat arrow on the minimap or zoomed viewport perimeter.
function drawEdgeThreatArrow(g, x, y, angle, size, emphasized, now, reduced, label = '') {
  g.save()
  g.translate(x, y)
  const pulse = reduced ? 1 : 0.76 + 0.24 * Math.sin(now * 5.2)
  g.save()
  g.rotate(angle)
  if (emphasized) {
    circle(g, -size * 0.15, 0, size * 1.45, `rgba(255, 69, 69, ${(0.28 * pulse).toFixed(3)})`)
  }
  g.beginPath()
  g.moveTo(size * 1.15, 0)
  g.lineTo(-size * 0.85, size * 0.78)
  g.lineTo(-size * 0.42, 0)
  g.lineTo(-size * 0.85, -size * 0.78)
  g.closePath()
  g.strokeStyle = ink
  g.lineWidth = 2.2
  g.lineJoin = 'round'
  g.stroke()
  g.fillStyle = emphasized ? enemyCore : 'rgba(255, 86, 78, 0.88)'
  g.fill()
  if (emphasized) {
    g.strokeStyle = 'rgba(255, 255, 255, 0.88)'
    g.lineWidth = 0.8
    g.stroke()
  }
  g.restore()

  if (label) {
    const lx = -Math.cos(angle) * (size + 14)
    const ly = -Math.sin(angle) * (size + 11)
    type(g, label, lx, ly, 10, '#ffd4d0', 'center', 54)
  }
  g.restore()
}

function drawCoverBoxes(g, me, damageChunks) {
  for (const b of boxes) {
    g.fillStyle = b.h > 5 ? '#7190a6' : '#4e6a80'
    const grid = damageChunks?.length && gridOf(b)
    if (!grid || !damagedGrid(damageChunks, grid)) {
      g.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d)
      continue
    }
    // Preserve standing cover beside a breach. Slice at the sight line,
    // clamped to the uppermost layer when flying above the deck.
    const layer = Math.min(grid.ny - 1, Math.max(0, Math.floor((me.y + 1.6 - grid.ground) / grid.ch)))
    const start = grid.base + layer * grid.stride
    for (const cell of columns(b)) {
      if (chunkDamage(damageChunks, start + cell.offset) >= grid.hp) continue
      g.fillRect(cell.x - cell.w / 2, cell.z - cell.d / 2, cell.w, cell.d)
    }
  }
}

function field(g, map, me, r, scale, damageChunks, limits) {
  const halfW = map.width / 2, halfH = map.height / 2
  // Everything here rotates with the harbour, except upright contact symbols.
  g.save()
  g.scale(scale, scale)
  g.translate(-me.x, -me.z)
  const reach = r / scale
  const sx0 = Math.max(0, me.x + halfW - reach)
  const sy0 = Math.max(0, me.z + halfH - reach)
  const sx1 = Math.min(map.width, me.x + halfW + reach)
  const sy1 = Math.min(map.height, me.z + halfH + reach)
  if (sx1 > sx0 && sy1 > sy0) {
    g.drawImage(map, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 - halfW, sy0 - halfH, sx1 - sx0, sy1 - sy0)
  }
  g.strokeStyle = '#ffc288bb'
  g.lineWidth = 1.5 / scale
  g.setLineDash([4 / scale, 2 / scale])
  if (limits.south && me.z + reach >= limits.z) {
    g.beginPath()
    g.moveTo(-limits.x, -limits.z)
    g.lineTo(-limits.x, limits.z)
    for (let x = -limits.x + 8; x < limits.x; x += 8) g.lineTo(x, southLimit(x, limits))
    g.lineTo(limits.x, limits.z)
    g.lineTo(limits.x, -limits.z)
    g.closePath()
    g.stroke()
  } else {
    const west = limits.west ?? -limits.x, north = limits.north ?? -limits.z
    g.strokeRect(west, north, limits.x - west, limits.z - north)
  }
  g.setLineDash([])
  for (const m of landmarks) {
    if (Math.abs(m.x - me.x) > reach || Math.abs(m.z - me.z) > reach) continue
    const size = Math.max(2.3, Math.min(4.5, m.h * .061)) / scale
    g.fillStyle = '#bfddec'
    g.fillRect(m.x - size / 2, m.z - size / 2, size, size)
    g.lineWidth = .65 / scale
    g.strokeStyle = '#0f2b40'
    g.strokeRect(m.x - size / 2, m.z - size / 2, size, size)
  }
  g.lineWidth = 1 / scale
  g.strokeStyle = '#80aaba'
  g.fillStyle = '#233d52'
  g.fillRect(-DECK_X, -DECK_Z, 2 * DECK_X, 2 * DECK_Z)
  g.strokeRect(-DECK_X, -DECK_Z, 2 * DECK_X, 2 * DECK_Z)
  if (reach < 210) drawCoverBoxes(g, me, damageChunks)
  g.restore()
}

function objective(g, state, me, scale, r) {
  const color = state.contested ? gold : state.owner === -1 ? pearl : state.owner === me.team ? ally : threat
  const point = state.relay ? relayAt(state.time).zone : { x: 0, z: 0, r: 11 }
  const dx = point.x - me.x, dz = point.z - me.z
  const d = Math.hypot(dx, dz) * scale
  const radius = Math.max(4, point.r * scale)
  g.save()
  if (d >= r - 3) {
    // Guide the pilot home if the pad is outside the visible range.
    g.rotate(Math.atan2(dx, -dz))
    g.fillStyle = color
    g.beginPath()
    g.moveTo(0, 7 - r)
    g.lineTo(3.6, 13 - r)
    g.lineTo(-3.6, 13 - r)
    g.fill()
  } else {
    g.translate(dx * scale, dz * scale)
    circle(g, 0, 0, radius, color + '28', color, 1.4)
    if (!state.flight && Math.abs(state.capture) > .01 && Math.abs(state.capture) < 1) {
      g.beginPath()
      g.arc(0, 0, radius + 2, -tau / 4, tau * (Math.abs(state.capture) - .25))
      g.strokeStyle = Number(state.capture > 0) === me.team ? ally : threat
      g.lineWidth = 1.5
      g.stroke()
    }
  }
  g.restore()
}

// The cockpit scope and lock system share visibility. Teammates transmit their
// position. Enemy contacts require a clear sight line at the pilot's height.
// Preserved unchanged for cockpit-optic.mjs and hud-damage.test.mjs.
export function visibleContact(state, me, p, eye = center(me)) {
  if (!p || p.vacant || p.distant || p.id === me.id || p.hp <= 0) return false
  if (p.team === me.team) return true
  const limit = isStealthSniping(p, state.time) ? SNIPER_STEALTH_TAG_RANGE : 120
  return range(me, p) <= limit && !blocked(eye, center(p), 0, state.damageChunks, state.airspace)
}

function drawMinimapContacts(g, state, me, r, scale, yaw, now, reduced) {
  const { onRadar, offRadar } = collectMinimapContacts(state, me, r, scale)
  const enemyR = Math.min(3.4, Math.max(2.6, r * 0.068))
  const allyR = Math.min(2.6, Math.max(2.0, r * 0.052))

  // On-radar pilots (allies/neutrals first, then unmistakable glowing red enemy spots on top).
  for (const item of onRadar) {
    g.save()
    g.translate(item.x, item.y)
    g.rotate(yaw) // Keep elevation chevrons upright regardless of heading rotation
    drawContactBlip(g, item, 0, 0, item.hostile ? enemyR : allyR, now, reduced, false)
    g.restore()
  }

  // Off-radar enemy edge-clamped directional red threat indicators!
  for (let i = offRadar.length - 1; i >= 0; i--) {
    const item = offRadar[i]
    const emphasized = item.locked || item.priority < 3
    drawEdgeThreatArrow(g, item.x, item.y, item.angle, emphasized ? 4.4 : 3.5, emphasized, now, reduced)
  }
}

function bezel(g, r, yaw, lang) {
  circle(g, 0, 0, r, null, '#bce6fa9b')
  circle(g, 0, 0, r - 5, null, '#cbeafa4d', .7)
  g.save()
  g.rotate(-yaw)
  for (let i = 0; i < 36; i++) {
    if (i !== 0) {
      g.fillStyle = i % 9 === 0 ? pearl : '#cae5f28f'
      g.fillRect(-.5, 1 - r, 1, i % 9 === 0 ? 4 : 1.8)
    }
    g.rotate(tau / 36)
  }
  g.restore()
  const nx = -(r - 5) * Math.sin(yaw), ny = -(r - 5) * Math.cos(yaw)
  circle(g, nx, ny, 6.5, ink)
  g.fillStyle = pearl
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = '700 10px system-ui,sans-serif'
  g.fillText(translate('N', '北', resolveRadarLang(lang)), nx, ny)
}

function addLimitsSubpath(g, limits, ox, oy, scale) {
  const sx = x => ox + x * scale
  const sy = z => oy + z * scale
  if (limits?.south) {
    const lx = limits.x, lz = limits.z
    g.moveTo(sx(-lx), sy(-lz))
    g.lineTo(sx(lx), sy(-lz))
    g.lineTo(sx(lx), sy(lz))
    for (let x = lx; x >= -lx; x -= 8) g.lineTo(sx(x), sy(southLimit(x, limits)))
    g.closePath()
  } else {
    const b = worldBounds(limits)
    g.rect(sx(b.minX), sy(b.minZ), b.width * scale, b.height * scale)
  }
}

function drawOrthophoto(g, photo, ox, oy, scale) {
  const image = photo?.chartImage ?? photo?.texture?.image
  if (!image?.width || !Array.isArray(photo?.rect)) return false
  const [west, north, w, h] = photo.rect
  g.save()
  try {
    g.translate(ox + west * scale, oy + north * scale)
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) {
      g.translate(0, h * scale)
      g.scale(1, -1)
    }
    g.drawImage(image, 0, 0, w * scale, h * scale)
    return true
  } catch {
    return false
  } finally {
    g.restore()
  }
}

function drawFullMapWorld(g, state, me, viewport, limits, opts) {
  const { ox, oy, scale, zoom, rect } = viewport
  const { x: vx, y: vy, width: vw, height: vh } = rect
  const paths = getWorldPaths()

  // 1. Deep harbour ocean base + subtle atmospheric glow
  if (typeof g.createLinearGradient === 'function') {
    const sea = g.createLinearGradient(vx, vy, vx, vy + vh)
    sea.addColorStop(0, '#0a202d')
    sea.addColorStop(0.55, '#0c2635')
    sea.addColorStop(1, '#071a24')
    g.fillStyle = sea
  } else {
    g.fillStyle = '#0a2230'
  }
  g.fillRect(vx, vy, vw, vh)

  if (typeof g.createRadialGradient === 'function') {
    const atmo = g.createRadialGradient(vx + vw * 0.5, vy + vh * 0.46, Math.min(vw, vh) * 0.1,
      vx + vw * 0.5, vy + vh * 0.5, Math.hypot(vw, vh) * 0.65)
    atmo.addColorStop(0, 'rgba(38, 122, 138, 0.14)')
    atmo.addColorStop(1, 'rgba(2, 8, 16, 0.36)')
    g.fillStyle = atmo
    g.fillRect(vx, vy, vw, vh)
  }

  // 2. Vector-sharp coastline, bathymetric depth bands, land, hillshade & roads
  if (paths.hasPath2D) {
    g.save()
    g.translate(ox, oy)
    g.scale(scale, scale)
    g.lineJoin = 'round'
    g.lineCap = 'round'

    // Seaward bathymetric contours
    const bathy = [
      [Math.max(10, Math.min(34, scale * 22)) / scale, 'rgba(24, 96, 132, 0.24)'],
      [Math.max(6, Math.min(20, scale * 13)) / scale, 'rgba(42, 148, 182, 0.24)'],
      [Math.max(3, Math.min(10, scale * 6)) / scale, 'rgba(92, 206, 230, 0.28)']
    ]
    for (const [lw, col] of bathy) {
      g.lineWidth = lw
      g.strokeStyle = col
      g.stroke(paths.land)
    }

    // Clipped land mass + optional orthophoto + hillshade + crisp road network
    g.save()
    g.clip(paths.land, 'evenodd')
    g.fillStyle = '#172a3c'
    g.fillRect((vx - ox) / scale, (vy - oy) / scale, vw / scale, vh / scale)

    g.save()
    g.scale(1 / scale, 1 / scale)
    g.translate(-ox, -oy)
    if (opts?.photo && drawOrthophoto(g, opts.photo, ox, oy, scale)) {
      g.globalCompositeOperation = 'saturation'
      g.fillStyle = '#000'
      g.fillRect(vx, vy, vw, vh)
      g.globalCompositeOperation = 'source-over'
      g.fillStyle = 'rgba(8, 32, 44, 0.60)'
      g.fillRect(vx, vy, vw, vh)
    }
    paintHills(g, { ox, oy, scale }, terrainHeight)
    g.restore()

    // Surface & elevated arterial roads
    const casingW = Math.max(1.3, Math.min(3.4, scale * 1.45)) / scale
    const roadW = Math.max(0.65, Math.min(1.6, scale * 0.65)) / scale
    g.lineWidth = casingW
    g.strokeStyle = 'rgba(3, 20, 30, 0.62)'
    g.stroke(paths.roads)
    g.lineWidth = roadW
    g.strokeStyle = 'rgba(176, 212, 224, 0.44)'
    g.stroke(paths.roads)

    g.lineWidth = casingW * 1.2
    g.strokeStyle = 'rgba(4, 24, 34, 0.68)'
    g.stroke(paths.elevated)
    g.lineWidth = roadW * 1.35
    g.strokeStyle = 'rgba(208, 236, 246, 0.62)'
    g.stroke(paths.elevated)
    g.restore()

    // Crisp luminous coastline (sharp at 1x..6x!)
    g.lineWidth = 2.2 / scale
    g.strokeStyle = 'rgba(104, 222, 244, 0.45)'
    g.stroke(paths.land)
    g.lineWidth = 1.0 / scale
    g.strokeStyle = 'rgba(232, 250, 255, 0.92)'
    g.stroke(paths.land)
    g.restore()
  } else {
    g.save()
    g.translate(ox, oy)
    g.scale(scale, scale)
    g.beginPath()
    for (const line of coast) {
      if (!line || line.length < 4) continue
      g.moveTo(line[0] * 0.1, line[1] * 0.1)
      for (let i = 2; i < line.length - 1; i += 2) g.lineTo(line[i] * 0.1, line[i + 1] * 0.1)
      g.closePath()
    }
    g.fillStyle = '#172a3c'
    g.fill('evenodd')
    g.lineWidth = 1.2 / scale
    g.strokeStyle = 'rgba(220, 248, 255, 0.88)'
    g.stroke()
    g.restore()
  }

  // 3. Adaptive tactical engineering grid (1 km -> 500 m -> 250 m as you zoom in)
  const gridStep = scale >= 2.1 ? 50 : scale >= 1.05 ? 100 : 200
  const gx0 = Math.floor((vx - ox) / scale / gridStep) * gridStep
  const gx1 = Math.ceil((vx + vw - ox) / scale / gridStep) * gridStep
  const gz0 = Math.floor((vy - oy) / scale / gridStep) * gridStep
  const gz1 = Math.ceil((vy + vh - oy) / scale / gridStep) * gridStep

  g.save()
  g.strokeStyle = 'rgba(136, 204, 238, 0.11)'
  g.lineWidth = 0.75
  g.beginPath()
  for (let x = gx0; x <= gx1; x += gridStep) {
    const px = Math.round(ox + x * scale) + 0.5
    g.moveTo(px, vy)
    g.lineTo(px, vy + vh)
  }
  for (let z = gz0; z <= gz1; z += gridStep) {
    const py = Math.round(oy + z * scale) + 0.5
    g.moveTo(vx, py)
    g.lineTo(vx + vw, py)
  }
  g.stroke()

  g.strokeStyle = 'rgba(176, 232, 252, 0.30)'
  g.lineWidth = 0.9
  g.beginPath()
  for (let x = gx0; x <= gx1; x += gridStep) {
    const px = Math.round(ox + x * scale) + 0.5
    for (let z = gz0; z <= gz1; z += gridStep) {
      const py = Math.round(oy + z * scale) + 0.5
      g.moveTo(px - 3, py); g.lineTo(px + 3, py)
      g.moveTo(px, py - 3); g.lineTo(px, py + 3)
    }
  }
  g.stroke()
  g.restore()

  // 4. Dim outside playfield / airspace limit + crisp boundary outline
  g.save()
  g.beginPath()
  g.rect(vx, vy, vw, vh)
  addLimitsSubpath(g, limits, ox, oy, scale)
  g.fillStyle = 'rgba(3, 14, 22, 0.34)'
  g.fill('evenodd')
  g.beginPath()
  addLimitsSubpath(g, limits, ox, oy, scale)
  g.strokeStyle = 'rgba(255, 200, 138, 0.62)'
  g.lineWidth = 1.25
  g.setLineDash([6, 4])
  g.stroke()
  g.setLineDash([])
  g.restore()

  // 5. Carrier Deck + standing/breached cover cells
  g.save()
  g.translate(ox, oy)
  g.scale(scale, scale)
  g.fillStyle = '#213c52'
  g.strokeStyle = '#84b8cc'
  g.lineWidth = 1.1 / scale
  g.fillRect(-DECK_X, -DECK_Z, 2 * DECK_X, 2 * DECK_Z)
  g.strokeRect(-DECK_X, -DECK_Z, 2 * DECK_X, 2 * DECK_Z)
  if (scale >= 0.42 || !state?.flight) {
    drawCoverBoxes(g, me, state?.damageChunks)
  }
  g.restore()

  // 6. Objective / Relay Zones (in battle modes)
  if (state && !state.flight && !state.clash) {
    const activeRelay = state.relay ? relayAt(state.time) : null
    if (activeRelay) {
      for (let i = 0; i < relayZones.length; i++) {
        const z = relayZones[i]
        const pt = viewport.worldToScreen(z.x, z.z)
        const isCurrent = i === activeRelay.index
        const col = !isCurrent
          ? 'rgba(180, 220, 240, 0.42)'
          : state.contested ? gold : state.owner === -1 ? pearl : state.owner === me.team ? ally : enemyCore
        const rad = Math.max(8, z.r * scale)
        circle(g, pt.x, pt.y, rad, isCurrent ? col + '2a' : 'rgba(140,200,230,0.08)', col, isCurrent ? 1.8 : 1)
        type(g, 'ABC'[i], pt.x, pt.y + 0.5, 11, col, 'center', 24)
      }
    } else {
      const pt = viewport.worldToScreen(0, 0)
      const col = state.contested ? gold : state.owner === -1 ? pearl : state.owner === me.team ? ally : enemyCore
      const rad = Math.max(9, 11 * scale)
      circle(g, pt.x, pt.y, rad, col + '28', col, 1.8)
      type(g, 'A', pt.x, pt.y + 0.5, 11, col, 'center', 24)
    }
  }

  // 7. Active waypoint course line (gold dashed line from player to waypoint)
  const stop = opts?.stop
  if (stop && Number.isFinite(stop.x) && Number.isFinite(stop.z)) {
    const a = viewport.worldToScreen(me.x, me.z)
    const b = viewport.worldToScreen(stop.x, stop.z)
    g.save()
    g.strokeStyle = gold
    g.lineWidth = 1.8
    g.setLineDash([7, 5])
    g.beginPath()
    g.moveTo(a.x, a.y)
    g.lineTo(b.x, b.y)
    g.stroke()
    g.setLineDash([])
    g.translate(b.x, b.y)
    g.rotate(Math.PI / 4)
    g.fillStyle = gold
    g.strokeStyle = ink
    g.lineWidth = 1.6
    g.fillRect(-4.5, -4.5, 9, 9)
    g.strokeRect(-4.5, -4.5, 9, 9)
    g.restore()
  }

  // 8. Landmarks & Hong Kong district pins (more detail reveals smoothly as you zoom!)
  const zh = opts?.zh
  for (const m of landmarks) {
    const pt = viewport.worldToScreen(m.x, m.z)
    if (pt.x < vx - 10 || pt.x > vx + vw + 10 || pt.y < vy - 10 || pt.y > vy + vh + 10) continue
    const size = Math.max(3.2, Math.min(6.2, 2.8 + m.h * 0.032))
    g.fillStyle = 'rgba(186, 224, 242, 0.85)'
    g.strokeStyle = '#0b2234'
    g.lineWidth = 1
    g.fillRect(pt.x - size / 2, pt.y - size / 2, size, size)
    g.strokeRect(pt.x - size / 2, pt.y - size / 2, size, size)

    const showLabel = (PRIMARY_LANDMARKS.has(m.key) && vw >= 420) || zoom >= 1.85
    if (showLabel && LANDMARK_NAMES[m.key]) {
      const name = LANDMARK_NAMES[m.key][zh ? 1 : 0]
      type(g, name, pt.x, pt.y - size * 0.5 - 8, zoom >= 2.2 ? 11 : 10, 'rgba(210, 236, 248, 0.78)', 'center', 110)
    }
  }
  if (state?.flight && zoom >= 1.5) {
    for (const s of flightStops) {
      if (s.id === 'ifc' || s.id === 'icc' || s.id === 'hkcec' || s.id === 'clock-tower') continue
      const pt = viewport.worldToScreen(s.x, s.z)
      if (pt.x < vx + 20 || pt.x > vx + vw - 20 || pt.y < vy + 20 || pt.y > vy + vh - 20) continue
      circle(g, pt.x, pt.y, 2.6, 'rgba(148, 226, 246, 0.72)', ink, 1)
      if (zoom >= 2.2) {
        type(g, s.name[zh ? 1 : 0], pt.x, pt.y - 9, 10, 'rgba(182, 222, 238, 0.72)', 'center', 120)
      }
    }
  }
}

function drawPlayerArrow(g, x, y, yaw, size = 10.5) {
  g.save()
  g.translate(x, y)
  // Soft forward facing vision cone
  g.save()
  g.rotate(yaw)
  g.beginPath()
  g.moveTo(0, 0)
  g.arc(0, 0, size * 3.5, -tau / 3, -tau / 6)
  g.closePath()
  g.fillStyle = 'rgba(116, 234, 255, 0.16)'
  g.fill()
  g.strokeStyle = 'rgba(146, 240, 255, 0.36)'
  g.lineWidth = 0.8
  g.stroke()

  // Subtle positioning ring around self
  circle(g, 0, 0, size * 1.18, null, 'rgba(120, 236, 255, 0.35)', 1)

  // Crisp GTA player directional chevron
  g.beginPath()
  g.moveTo(0, -size)
  g.lineTo(size * 0.74, size * 0.78)
  g.lineTo(0, size * 0.38)
  g.lineTo(-size * 0.74, size * 0.78)
  g.closePath()
  g.strokeStyle = ink
  g.lineWidth = 3.2
  g.lineJoin = 'round'
  g.stroke()
  g.fillStyle = pearl
  g.fill()
  g.restore()
  g.restore()
}

function drawGlassButton(g, rect, label, opts = {}) {
  const { hovered = false, disabled = false, accent = false, icon = null } = opts
  const fill = disabled
    ? 'rgba(10, 24, 38, 0.36)'
    : hovered
      ? 'rgba(38, 92, 128, 0.68)'
      : accent
        ? 'rgba(20, 62, 88, 0.62)'
        : 'rgba(12, 32, 50, 0.54)'
  const rim = disabled
    ? 'rgba(160, 200, 224, 0.14)'
    : hovered
      ? 'rgba(146, 242, 255, 0.85)'
      : 'rgba(168, 228, 252, 0.32)'
  glass(g, rect.x, rect.y, rect.width, rect.height, 10, fill, rim, true)

  const cx = rect.x + rect.width * 0.5
  const cy = rect.y + rect.height * 0.5
  const fg = disabled ? 'rgba(180, 210, 228, 0.36)' : hovered ? '#ffffff' : '#eaf8ff'

  if (icon === 'center') {
    g.save()
    g.strokeStyle = fg
    g.lineWidth = 1.6
    circle(g, cx, cy, 5.5, null, fg, 1.6)
    circle(g, cx, cy, 1.7, ally)
    g.beginPath()
    g.moveTo(cx - 9.5, cy); g.lineTo(cx - 5.5, cy)
    g.moveTo(cx + 5.5, cy); g.lineTo(cx + 9.5, cy)
    g.moveTo(cx, cy - 9.5); g.lineTo(cx, cy - 5.5)
    g.moveTo(cx, cy + 5.5); g.lineTo(cx, cy + 9.5)
    g.stroke()
    g.restore()
  } else if (icon === 'close') {
    g.save()
    g.strokeStyle = fg
    g.lineWidth = 2
    g.lineCap = 'round'
    const d = 5.5
    g.beginPath()
    g.moveTo(cx - d, cy - d); g.lineTo(cx + d, cy + d)
    g.moveTo(cx + d, cy - d); g.lineTo(cx - d, cy + d)
    g.stroke()
    g.restore()
  } else {
    type(g, label, cx, cy + 0.5, label.length > 2 ? 11 : 17, fg, 'center', rect.width - 6)
  }
}

function drawFullMapScaleBar(g, layout, scale) {
  const pxPerM = scale / METERS_PER_UNIT
  if (!(pxPerM > 0)) return
  let distM = SCALE_STEPS[0]
  const minPx = layout.compact ? 44 : 68
  for (const d of SCALE_STEPS) {
    distM = d
    if (d * pxPerM >= minPx) break
  }
  const barW = Math.max(32, Math.min(132, Math.round(distM * pxPerM)))
  const pad = layout.compact ? 10 : 14
  const rightX = layout.frame.x + layout.frame.width - pad
  const bottomY = layout.shortLandscape
    ? layout.frame.y + layout.frame.height - pad - 10
    : layout.compact
      ? layout.legend.y - 10
      : layout.frame.y + layout.frame.height - pad - 34

  const bx = rightX - barW
  const by = bottomY
  const segs = 4
  const segW = barW / segs
  g.save()
  for (let i = 0; i < segs; i++) {
    g.fillStyle = i % 2 === 0 ? 'rgba(232, 250, 255, 0.9)' : 'rgba(14, 38, 58, 0.85)'
    g.fillRect(bx + i * segW, by - 4, segW, 4)
  }
  g.strokeStyle = 'rgba(186, 232, 252, 0.78)'
  g.lineWidth = 0.85
  g.strokeRect(bx + 0.5, by - 4.5, barW, 5)
  const label = distM >= 1000 ? `${distM / 1000} km` : `${distM} m`
  type(g, label, rightX, by - 12, 11, 'rgba(232, 250, 255, 0.9)', 'right', 72)
  g.restore()
}

export function radar() {
  let map
  let lastMinimapRect = null
  let lastFullMapLayout = null
  let miniCacheCanvas = null
  let miniCacheCtx = null
  let miniCacheAt = -Infinity
  let miniCacheKey = ''
  let miniCacheDmgLen = -1

  function drawMinimapCore(ctx, state, me, x, y, r, yaw, lang, stop, opts, mapImg, limits, scale, zoomMult, now, reduced) {
    ctx.save()
    ctx.translate(x, y)
    ctx.lineJoin = 'round'
    ctx.setLineDash([])
    ctx.shadowColor = 'transparent'
    circle(ctx, 0, 0, r + 1, '#041528dc', '#07122172', 2)
    ctx.save()
    circle(ctx, 0, 0, r - 4)
    ctx.clip()
    ctx.save()
    ctx.rotate(-yaw)
    field(ctx, mapImg, me, r, scale, state.damageChunks, limits)
    if (stop) radarCourse(ctx, stop, me, scale, r - 5)
    else if (!state.clash) objective(ctx, state, me, scale, r - 5)
    ctx.restore()
    circle(ctx, 0, 0, (r - 5) / 2, null, '#cfecff44', .7)
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, r - 5, -tau / 3, -tau / 6)
    ctx.closePath()
    ctx.fillStyle = '#96e9ff20'
    ctx.fill()
    ctx.strokeStyle = '#aee4fa66'
    ctx.lineWidth = .7
    ctx.stroke()
    ctx.save()
    ctx.rotate(-yaw)
    drawMinimapContacts(ctx, state, me, r - 4, scale, yaw, now, reduced)
    ctx.restore()
    if (zoomMult > 1.15 && r >= 36) {
      const tag = translate('WIDE', '廣域', resolveRadarLang(lang))
      glass(ctx, -18, r - 17, 36, 12, 6, 'rgba(6, 24, 40, 0.72)', 'rgba(130, 232, 255, 0.42)', false)
      type(ctx, tag, 0, r - 11, 8.5, ally, 'center', 32)
    }
    ctx.restore()
    bezel(ctx, r, yaw, lang)
    const arrow = Math.min(1, r / 52)
    ctx.scale(arrow, arrow)
    ctx.beginPath()
    ctx.moveTo(0, -7)
    ctx.lineTo(5, 5)
    ctx.lineTo(0, 3)
    ctx.lineTo(-5, 5)
    ctx.closePath()
    ctx.strokeStyle = ink
    ctx.lineWidth = 2.8
    ctx.stroke()
    ctx.fillStyle = pearl
    ctx.fill()
    ctx.restore()
  }

  function draw(ctx, state, me, x, y, r, yaw = me.yaw, lang = 'en', stop = null, opts = null) {
    if (r < 20) return
    lastMinimapRect = { x: x - r, y: y - r, width: r * 2, height: r * 2, cx: x, cy: y, r }
    const limits = state.airspace ?? matchLimits
    const bounds = worldBounds(limits)
    const halfW = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX)) + 360
    const halfH = Math.max(Math.abs(bounds.minZ), Math.abs(bounds.maxZ)) + 360
    if (!map || map.width < 2 * halfW || map.height < 2 * halfH) {
      dispose()
      map = chart(halfW, halfH)
    }
    const edge = Math.max(0, Math.abs(me.x) - DECK_X, Math.abs(me.z) - DECK_Z)
    // Keep contacts separated near the point. The objective stays in range
    // on the spawn lanes while high flight reveals both shores.
    const base = state.flight ? 198 : state.clash ? 85 : 42 + Math.min(38, Math.hypot(me.x, me.z) * .78)
    const zone = state.relay ? relayAt(state.time).zone : null
    const baseReach = zone
      ? Math.min(345, Math.max(66, Math.hypot(me.x - zone.x, me.z - zone.z) + 23))
      : Math.min(345, base + Math.max(0, me.y - 9) * 1.35 + edge * .92)
    const zoomMult = Number.isFinite(opts?.mapZoom?.minimapMult)
      ? opts.mapZoom.minimapMult
      : (opts?.minimapWide ? MINIMAP_WIDE_MULT : 1.0)
    const reach = Math.min(560, baseReach * zoomMult)
    const scale = (r - 5) / reach
    const now = Number.isFinite(opts?.now) ? opts.now : (state.time || 0)
    const reduced = Boolean(opts?.reduced)

    const canCache = typeof document !== 'undefined' && ctx?.canvas?.nodeType === 1 && typeof ctx.drawImage === 'function'
    if (!canCache) {
      drawMinimapCore(ctx, state, me, x, y, r, yaw, lang, stop, opts, map, limits, scale, zoomMult, now, reduced)
      return
    }
    const m = ctx.getTransform?.()
    const dpr = m ? Math.max(1, Math.min(3, Math.round(Math.hypot(m.a, m.b) * 100) / 100)) : 1
    const padR = Math.ceil(r + 14)
    const pxSide = Math.ceil(padR * 2 * dpr)
    const dmgLen = state.damageChunks?.length || 0
    const cacheKey = `${pxSide}:${lang}:${zoomMult.toFixed(2)}:${Boolean(stop)}`
    const stale = !miniCacheCanvas || miniCacheKey !== cacheKey || dmgLen !== miniCacheDmgLen || Math.abs(now - miniCacheAt) >= 0.048
    if (stale) {
      if (!miniCacheCanvas) {
        miniCacheCanvas = document.createElement('canvas')
        miniCacheCtx = miniCacheCanvas.getContext('2d')
      }
      if (miniCacheCanvas.width !== pxSide || miniCacheCanvas.height !== pxSide) {
        miniCacheCanvas.width = pxSide
        miniCacheCanvas.height = pxSide
      }
      if (miniCacheCtx) {
        miniCacheCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
        miniCacheCtx.clearRect(0, 0, padR * 2, padR * 2)
        drawMinimapCore(miniCacheCtx, state, me, padR, padR, r, yaw, lang, stop, opts, map, limits, scale, zoomMult, now, reduced)
        miniCacheKey = cacheKey
        miniCacheDmgLen = dmgLen
        miniCacheAt = now
      } else {
        drawMinimapCore(ctx, state, me, x, y, r, yaw, lang, stop, opts, map, limits, scale, zoomMult, now, reduced)
        return
      }
    }
    ctx.drawImage(miniCacheCanvas, x - padR, y - padR, padR * 2, padR * 2)
  }

  function drawFullMap(ctx, state, me, width, height, mapZoom, lang = 'en', opts = null) {
    if (!ctx || !state || !me || !(width > 0) || !(height > 0)) return null
    const code = resolveRadarLang(lang)
    const tr = (en, zhText) => translate(en, zhText, code)
    const zh = isZhLocale(code)
    const now = Number.isFinite(opts?.now) ? opts.now : (state.time || 0)
    const reduced = Boolean(opts?.reduced)
    const layout = computeFullMapLayout(width, height, {
      safe: opts?.safe || 0,
      safeLeft: opts?.safeLeft || 0,
      safeRight: opts?.safeRight || 0,
      safeBottom: opts?.safeBottom || 0,
      touch: !!opts?.touch
    })
    lastFullMapLayout = layout
    if (mapZoom && typeof mapZoom === 'object') {
      try { mapZoom.lastLayout = layout } catch { /* read-only snapshot */ }
    }

    const limits = mapLimitsForState(state, me)
    const viewport = computeMapViewport(mapZoom, layout.viewport, limits)
    const contacts = collectFullMapContacts(state, me, viewport, layout.compact ? 14 : 18)
    const hover = opts?.hoverControl ?? mapZoom?.hoverControl ?? null
    const peaceful = Boolean(state.flight && !state.pvp)

    ctx.save()
    ctx.textBaseline = 'middle'
    ctx.setLineDash([])
    ctx.shadowColor = 'transparent'

    // 1. Frosted dark scrim + floating 2026 iOS Liquid Glass outer frame
    ctx.fillStyle = 'rgba(2, 10, 18, 0.56)'
    ctx.fillRect(0, 0, width, height)

    glass(
      ctx,
      layout.frame.x,
      layout.frame.y,
      layout.frame.width,
      layout.frame.height,
      layout.frame.radius,
      'rgba(7, 22, 34, 0.86)',
      'rgba(148, 232, 255, 0.34)',
      true
    )

    // 2. Clipped map viewport (vector harbour, roads, hillshade, landmarks, contacts, player)
    ctx.save()
    traceRoundRect(ctx, layout.viewport.x, layout.viewport.y, layout.viewport.width, layout.viewport.height, layout.viewport.radius)
    ctx.clip()

    drawFullMapWorld(ctx, state, me, viewport, limits, { stop: opts?.stop, photo: opts?.photo, zh })

    // Draw contacts (allies/neutrals first, then glowing red enemy spots on top!)
    const enemyR = layout.compact ? 4.4 : 5.0
    const allyR = layout.compact ? 3.5 : 4.0
    const focusId = Number.isInteger(mapZoom?.focusedPilotId) ? mapZoom.focusedPilotId : null
    let labeledEnemies = 0
    for (let i = 0; i < contacts.inside.length; i++) {
      const item = contacts.inside[i]
      const isFocused = focusId !== null && item.p.id === focusId
      drawContactBlip(ctx, item, item.sx, item.sy, item.hostile ? enemyR : allyR, now, reduced, true)

      if (isFocused) {
        const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(now * 5.2)
        const ringR = (item.hostile ? enemyR : allyR) + 7 + pulse * 4
        ctx.save()
        ctx.beginPath()
        ctx.arc(item.sx, item.sy, ringR, 0, Math.PI * 2)
        ctx.strokeStyle = item.hostile ? 'rgba(255, 214, 102, 0.92)' : 'rgba(110, 242, 255, 0.95)'
        ctx.lineWidth = 2
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(item.sx, item.sy, ringR + 5, 0, Math.PI * 2)
        ctx.strokeStyle = item.hostile ? 'rgba(255, 110, 96, 0.42)' : 'rgba(110, 242, 255, 0.34)'
        ctx.lineWidth = 1.2
        ctx.stroke()
        ctx.restore()
      }

      // Show crisp callsign + distance tags for focused pilot, closest enemies, or zoomed in >= 2.1x
      const isTopEnemy = item.hostile && (contacts.inside.length - i <= 5 || viewport.zoom >= 2.1 || item.locked)
      if (isFocused) {
        const call = item.p.name ? String(item.p.name).slice(0, 14) : (zh ? '機師' : 'PILOT')
        const tag = `${call} · ${item.distMeters}m`
        const ty = item.sy + (item.elevation < 0 ? 22 : 16)
        type(ctx, tag, item.sx, ty, 10.5, gold, 'center', 148)
      } else if (isTopEnemy && labeledEnemies < 10) {
        labeledEnemies++
        const call = item.p.name ? String(item.p.name).slice(0, 12) : (zh ? '敵機' : 'HOSTILE')
        const tag = `${call} · ${item.distMeters}m`
        const ty = item.sy + (item.elevation < 0 ? 20 : 14)
        type(ctx, tag, item.sx, ty, 10, item.locked ? gold : '#ffd6d2', 'center', 130)
      } else if (!item.hostile && viewport.zoom >= 2.6 && item.p.name) {
        type(ctx, String(item.p.name).slice(0, 12), item.sx, item.sy + 13, 9.5, '#b6f6ff', 'center', 96)
      }
    }

    // Off-viewport enemy directional edge arrows when zoomed in
    for (let i = Math.min(contacts.offscreen.length, 10) - 1; i >= 0; i--) {
      const item = contacts.offscreen[i]
      const emphasized = item.locked || i < 3
      const distLabel = i < 4 ? `${item.distMeters}m` : ''
      drawEdgeThreatArrow(ctx, item.edgeX, item.edgeY, item.angle, emphasized ? 6.5 : 5.2, emphasized, now, reduced, distLabel)
    }

    // Draw player (You) chevron on top
    const mePt = viewport.worldToScreen(me.x, me.z)
    drawPlayerArrow(ctx, mePt.x, mePt.y, me.yaw || 0, layout.compact ? 9.5 : 11)
    if (viewport.zoom >= 1.8) {
      type(ctx, zh ? '你' : 'YOU', mePt.x, mePt.y + 17, 10, pearl, 'center', 44)
    }
    ctx.restore() // end viewport clip

    // Inner specular rim around viewport
    traceRoundRect(ctx, layout.viewport.x + 0.5, layout.viewport.y + 0.5, layout.viewport.width - 1, layout.viewport.height - 1, layout.viewport.radius)
    ctx.strokeStyle = 'rgba(156, 232, 255, 0.22)'
    ctx.lineWidth = 1
    ctx.stroke()

    // 3. Top-Left Floating Header Capsule (Title + Live Enemy Radar Counter)
    const title = state.clash
      ? tr('TSIM SHA TSUI · TACTICAL MAP', '尖沙咀 · 戰術地圖')
      : state.pvp
        ? tr('VICTORIA HARBOUR · PVP RADAR', '維多利亞港 · PVP 雷達地圖')
        : peaceful
          ? tr('VICTORIA HARBOUR · FLIGHT MAP', '維多利亞港 · 飛行地圖')
          : tr('VICTORIA HARBOUR · TACTICAL MAP', '維多利亞港 · 戰術雷達')
    const countText = peaceful
      ? `${contacts.neutralCount + 1} ${tr('PILOTS', '名機師')}`
      : `${contacts.enemyCount} ${tr(contacts.enemyCount === 1 ? 'ENEMY' : 'ENEMIES', '名敵機')}`

    const headerPillW = Math.min(layout.header.width, layout.narrow ? layout.header.width : layout.compact ? 290 : 420)
    glass(ctx, layout.header.x, layout.header.y, headerPillW, layout.header.height, 14, 'rgba(8, 26, 42, 0.72)', 'rgba(160, 232, 255, 0.28)', true)
    const badgeW = layout.narrow ? 72 : layout.compact ? 84 : 106
    const titleMaxW = Math.max(64, headerPillW - badgeW - 24)
    type(ctx, layout.narrow ? tr('TACTICAL MAP', '戰術地圖') : title, layout.header.x + 12, layout.header.y + layout.header.height * 0.5, layout.narrow ? 11.5 : layout.compact ? 12 : 14, pearl, 'left', titleMaxW, true)

    // Live threat / pilot pill on right side of header
    const badgeX = layout.header.x + headerPillW - badgeW - 8
    const badgeY = layout.header.y + (layout.header.height - 24) * 0.5
    const hasEnemies = !peaceful && contacts.enemyCount > 0
    glass(
      ctx,
      badgeX,
      badgeY,
      badgeW,
      24,
      12,
      hasEnemies ? 'rgba(255, 69, 69, 0.24)' : 'rgba(84, 235, 255, 0.16)',
      hasEnemies ? 'rgba(255, 112, 102, 0.62)' : 'rgba(120, 236, 255, 0.42)',
      false
    )
    circle(ctx, badgeX + 12, badgeY + 12, 4, hasEnemies ? enemyCore : ally, pearl, 0.9)
    type(ctx, countText, badgeX + 21, badgeY + 12.5, 11, hasEnemies ? '#ffd6d2' : '#c8f8ff', 'left', badgeW - 26)

    // 4. Close Button (top-right)
    drawGlassButton(ctx, layout.buttons.close, '×', { hovered: hover === 'close', icon: 'close' })

    // 5. Right-Side GTA V Zoom & Center Controls Stack
    glass(
      ctx,
      layout.zoomBar.x,
      layout.zoomBar.y,
      layout.zoomBar.width,
      layout.zoomBar.height,
      14,
      'rgba(8, 24, 38, 0.68)',
      'rgba(160, 232, 255, 0.26)',
      true
    )
    const atMax = viewport.zoom >= MAP_ZOOM_MAX - 0.02
    const atMin = viewport.zoom <= MAP_ZOOM_MIN + 0.02
    drawGlassButton(ctx, layout.buttons.zoomIn, '+', { hovered: hover === 'zoomIn', disabled: atMax })
    const zoomStr = `${viewport.zoom.toFixed(1)}×`
    type(
      ctx,
      zoomStr,
      layout.zoomBar.x + layout.zoomBar.width * 0.5,
      layout.zoomBar.readoutY + layout.zoomBar.readoutH * 0.5,
      11.5,
      viewport.zoom > 1.05 ? ally : pearl,
      'center',
      layout.zoomBar.width - 4
    )
    drawGlassButton(ctx, layout.buttons.zoomOut, '−', { hovered: hover === 'zoomOut', disabled: atMin })
    drawGlassButton(ctx, layout.buttons.center, '⌖', { hovered: hover === 'center', accent: true, icon: 'center' })
    drawGlassButton(ctx, layout.buttons.reset, '1×', { hovered: hover === 'reset', disabled: atMin })

    // 6. Bottom-Left Minimal Liquid Glass Map Legend (GTA V style)
    const leg = layout.legend
    glass(ctx, leg.x, leg.y, leg.width, leg.height, 12, 'rgba(8, 24, 38, 0.72)', 'rgba(160, 232, 255, 0.24)', true)
    let lx = leg.x + 14
    const ly = leg.y + leg.height * 0.5

    // Legend: You
    ctx.save()
    ctx.translate(lx, ly)
    ctx.beginPath()
    ctx.moveTo(0, -5.5); ctx.lineTo(4.2, 4.2); ctx.lineTo(0, 2); ctx.lineTo(-4.2, 4.2); ctx.closePath()
    ctx.fillStyle = pearl; ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.stroke(); ctx.fill()
    ctx.restore()
    type(ctx, zh ? '自己' : 'You', lx + 10, ly + 0.5, 11, pearl, 'left', 44)
    lx += layout.compact ? 48 : 56

    // Legend: Enemy red spot (all combat & PvP modes)
    if (!peaceful) {
      circle(ctx, lx, ly, 6.2, 'rgba(255, 69, 69, 0.30)')
      circle(ctx, lx, ly, 4.1, enemyCore, pearl, 1.0)
      type(ctx, zh ? '敵機' : 'Enemy', lx + 10, ly + 0.5, 11, '#ffd4d0', 'left', 56)
      lx += layout.compact ? 64 : 74
    }

    // Legend: Ally / Peaceful pilot cyan dot
    if (peaceful || !state.pvp) {
      circle(ctx, lx, ly, 3.8, ally, ink, 1.1)
      const allyLabel = peaceful ? (zh ? '機師' : 'Pilot') : (zh ? '友軍' : 'Ally')
      type(ctx, allyLabel, lx + 10, ly + 0.5, 11, '#c8f8ff', 'left', 54)
      lx += layout.compact ? 56 : 64
    }

    // Legend: Zoom level + Elevation hint
    if (lx + 60 < leg.x + leg.width) {
      type(ctx, `${zh ? '縮放' : 'Zoom'} ${zoomStr}`, lx, ly + 0.5, 11, ally, 'left', 76)
      lx += 78
    }
    if (!layout.compact && lx + 74 < leg.x + leg.width) {
      type(ctx, zh ? '▲▼ 高度 ±25m' : '▲▼ Alt ±25m', lx, ly + 0.5, 10.5, 'rgba(204, 232, 246, 0.82)', 'left', 94)
    }

    // 7. Bottom-Right Live Metric Scale Bar + Controls Hint Pill
    drawFullMapScaleBar(ctx, layout, viewport.scale)
    if (!layout.compact) {
      const hint = opts?.touch
        ? tr('Pinch Zoom · Drag Pan · Tap ✕', '雙指縮放 · 拖曳平移 · 輕觸 ✕')
        : tr('Scroll Zoom · Drag Pan · +/- · M Close', '滾輪縮放 · 拖曳平移 · +/- · M 關閉')
      const hintW = Math.min(280, Math.max(180, layout.frame.width - leg.width - 48))
      const hx = layout.frame.x + layout.frame.width - 14 - hintW
      const hy = leg.y + 3
      glass(ctx, hx, hy, hintW, 28, 12, 'rgba(8, 24, 38, 0.62)', 'rgba(160, 232, 255, 0.20)', false)
      type(ctx, hint, hx + hintW * 0.5, hy + 14.5, 10.5, 'rgba(210, 236, 250, 0.84)', 'center', hintW - 14)
    }

    ctx.restore()
    return {
      layout,
      viewport,
      enemyCount: contacts.enemyCount,
      allyCount: contacts.allyCount,
      neutralCount: contacts.neutralCount
    }
  }

  function dispose() {
    if (map) map.width = map.height = 0
    map = null
    if (miniCacheCanvas) miniCacheCanvas.width = miniCacheCanvas.height = 0
    miniCacheCanvas = null
    miniCacheCtx = null
    miniCacheAt = -Infinity
    miniCacheKey = ''
    miniCacheDmgLen = -1
  }

  return {
    draw,
    drawFullMap,
    dispose,
    getMinimapRect: () => lastMinimapRect,
    getFullMapLayout: () => lastFullMapLayout
  }
}

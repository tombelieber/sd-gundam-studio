import {Vector3} from 'three'
import {type, gold, ink, plate} from './instruments.mjs'

const v = new Vector3()
const EMPTY = []
const PAPER = '#fbf7ee'
const R = 12
const K = 4
const GAP = 17
const PH = 11

const clamp = (n, lo, hi) => (n < lo ? lo : n > hi ? hi : n)
const formatDist = m => m < 1000 ? m + ' m' : (m / 1000).toFixed(2) + ' km'
const plateWidth = (text, lift) => Math.ceil(text.length * 6.2 + (lift ? 28 : 16))
const overlapsRect = (l, t, r, b, o, pad) => r > o.left - pad && l < o.right + pad && b > o.top - pad && t < o.bottom + pad

function overlapsCircle(l, t, r, b, cx, cy, rad) {
  const dx = clamp(cx, l, r) - cx
  const dy = clamp(cy, t, b) - cy
  return dx * dx + dy * dy < rad * rad
}

function fits(x, y, side, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, pad) {
  if (x < bx.l || x > bx.r || y < bx.t || y > bx.b) return false
  const dl = x - R - (turn === 'left' ? 9 : 0)
  const dr = x + R + (turn === 'right' ? 9 : 0)
  const dt = y - R - (turn === 'up' ? 9 : 0)
  const db = y + R + (turn === 'down' ? 9 : 0)
  if (dl < 4 || dr > w - 4 || dt < safe + 4 || db > h - 4) return false
  const pl = side > 0 ? x + GAP : x - GAP - pw - K
  const pr = side > 0 ? x + GAP + pw + K : x - GAP
  const pt = y - PH
  const pb = y + PH
  if (pl < bx.pl || pr > bx.pr || pt < bx.pt || pb > bx.pb) return false
  const cr = 36 + pad
  if (overlapsCircle(dl, dt, dr, db, cx, cy, cr) || overlapsCircle(pl, pt, pr, pb, cx, cy, cr)) return false
  if (overlapsRect(dl, dt, dr, db, warn, pad) || overlapsRect(pl, pt, pr, pb, warn, pad)) return false
  for (let i = 0; i < blocked.length; i++) {
    const o = blocked[i]
    if (o && o.right > o.left && o.bottom > o.top && (overlapsRect(dl, dt, dr, db, o, pad) || overlapsRect(pl, pt, pr, pb, o, pad))) return false
  }
  return true
}

function search(ax, ay, prefSide, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, pad) {
  const s0 = turn === 'left' ? 1 : turn === 'right' ? -1 : prefSide < 0 ? -1 : 1
  const okHalf = turn === 'left' ? ax <= cx : turn === 'right' ? ax >= cx
    : turn === 'up' ? ay <= cy - 5 : turn === 'down' ? ay >= cy + 5 : true
  if (okHalf && fits(ax, ay, s0, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, pad)) return { x: ax, y: ay, side: s0 }
  const pe = GAP + pw + K, p = pad + 0.05
  const ml = R + (turn === 'left' ? 9 : 0), mr = R + (turn === 'right' ? 9 : 0)
  const et = Math.max(PH, R + (turn === 'up' ? 9 : 0)), eb = Math.max(PH, R + (turn === 'down' ? 9 : 0))
  // Include r=36 center reticle via its bounding square alongside blocker rects
  const rects = [...(blocked || []), ...(warn ? [warn] : []), { left: cx - 36, right: cx + 36, top: cy - 36, bottom: cy + 36 }]
  const sides = turn === 'left' ? [1] : turn === 'right' ? [-1] : [s0, -s0]
  const prep = (arr, lo, hi, cost) => [...new Set(arr.filter(v => v >= lo && v <= hi))]
    .sort((a, b) => cost(a) - cost(b) || a - b).slice(0, 26)
  let best = null, bestD = Infinity
  for (const side of sides) {
    const el = side < 0 ? Math.max(ml, pe) : ml, er = side > 0 ? Math.max(mr, pe) : mr
    let x0 = Math.max(bx.l, side < 0 ? bx.pl + pe : bx.pl - GAP)
    let x1 = Math.min(bx.r, side > 0 ? bx.pr - pe : bx.pr + GAP)
    let y0 = Math.max(bx.t, bx.pt + PH), y1 = Math.min(bx.b, bx.pb - PH)
    if (turn === 'left') x1 = Math.min(x1, cx)
    else if (turn === 'right') x0 = Math.max(x0, cx)
    else if (turn === 'up') y1 = Math.min(y1, cy)
    else if (turn === 'down') y0 = Math.max(y0, cy)
    if (x0 > x1 || y0 > y1) continue
    const xs = [clamp(ax, x0, x1), x0, x1], ys = [clamp(ay, y0, y1), y0, y1]
    if (turn === 'up') ys.push(cy - 5)
    else if (turn === 'down') ys.push(cy + 5)
    // Expand blocker edges by asymmetric marker+label extents + pad + epsilon
    for (const r of rects) {
      xs.push(r.left - er - p, r.right + el + p)
      ys.push(r.top - eb - p, r.bottom + et + p)
    }
    const edgeX = turn === 'left' ? x0 : turn === 'right' ? x1 : ax
    const xCost = x => (x - ax) ** 2 + (turn === 'left' || turn === 'right' ? (x - edgeX) ** 2 * 15 : 0)
    const yCost = y => (y - ay) ** 2 + ((turn === 'up' ? y > cy - 5 : turn === 'down' ? y < cy + 5 : false) ? 1e9 : 0)
    const cxList = prep(xs, x0, x1, xCost), cyList = prep(ys, y0, y1, yCost)
    const sidePen = side === s0 ? 0 : 256
    for (const x of cxList) {
      const xc = xCost(x) + sidePen
      if (xc >= bestD) break
      for (const y of cyList) {
        const d = xc + yCost(y)
        if (d >= bestD) break
        if (fits(x, y, side, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, pad)) {
          bestD = d
          best = { x, y, side }
          break
        }
      }
    }
  }
  return best
}

export function course(state, active = false) {
  if (!state || !state.flight || active) return null
  const stop = state.airspace?.waypoint
  if (!stop || !Number.isFinite(stop.x) || !Number.isFinite(stop.y) || !Number.isFinite(stop.z)) return null
  return stop
}

export function guidance(stop, me, camera, w, h, layout = {}) {
  const cfg = layout || {}
  const safe = Number.isFinite(cfg.safe) ? Math.max(0, cfg.safe) : 0
  const edge = cfg.touch ? 32 : 30
  const cockpit = Boolean(cfg.cockpit)
  const blocked = Array.isArray(cfg.blocked) ? cfg.blocked : EMPTY
  const cx = w * 0.5
  const cy = h * 0.5
  let l = cockpit ? Math.max(edge, w * 0.17) : edge
  let r = cockpit ? Math.min(w - edge, w * 0.83) : w - edge
  let t = cockpit ? Math.max(safe + edge, h * 0.19 + 8) : safe + edge
  let b = cockpit ? Math.min(h - edge, h * 0.69 - 10) : h - edge
  if (l > r) l = r = cx
  if (t > b) t = b = (safe + h) * 0.5
  const bx = {l, r, t, b, pl: cockpit ? Math.max(8, l - R) : 16, pr: cockpit ? Math.min(w - 8, r + R) : w - 16, pt: cockpit ? Math.max(safe + 8, t - R) : safe + 8, pb: cockpit ? Math.min(h - 8, b + R) : h - 8}
  const warn = {left: cx - 94, right: cx + 94, top: h * 0.29 - 19, bottom: h * 0.29 + 19}
  const dx = stop.x - me.x
  const dy = stop.y - me.y
  const dz = stop.z - me.z
  const meters = Math.round(Math.hypot(dx, dy, dz) * 5)
  const lift = Math.abs(dy) > 4 ? Math.sign(dy) : 0
  const pw = plateWidth(formatDist(meters), lift)
  v.set(stop.x, stop.y, stop.z).applyMatrix4(camera.matrixWorldInverse)
  const vx = v.x
  const vy = v.y
  const vz = v.z
  const depth = -vz
  const fcx = (l + r) * 0.5
  const fcy = (t + b) * 0.5
  const hw = (r - l) * 0.5
  const hh = (b - t) * 0.5
  let ax = cx
  let ay = cy
  let turn = ''
  if (vx * vx + vy * vy + vz * vz >= 1e-8) {
    if (depth > 1e-3) {
      v.applyMatrix4(camera.projectionMatrix)
      const px = (v.x * 0.5 + 0.5) * w
      const py = (0.5 - v.y * 0.5) * h
      if (Number.isFinite(px) && Number.isFinite(py) && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1) {
        ax = clamp(px, l, r)
        ay = clamp(py, t, b)
      } else {
        const sx = Number.isFinite(px) ? px - cx : vx
        const sy = Number.isFinite(py) ? py - cy : -vy
        const tx = Math.abs(sx) > 1e-6 ? hw / Math.abs(sx) : Infinity
        const ty = Math.abs(sy) > 1e-6 ? hh / Math.abs(sy) : Infinity
        if (tx <= ty) {
          ax = sx >= 0 ? r : l
          ay = clamp(fcy + sy * tx, t, b)
          turn = sx >= 0 ? 'right' : 'left'
        } else {
          ax = clamp(fcx + sx * ty, l, r)
          ay = sy >= 0 ? b : t
          turn = sy >= 0 ? 'down' : 'up'
        }
      }
    } else {
      const hv = Math.hypot(vx, vz)
      const hwld = Math.hypot(dx, dz)
      if (Math.abs(vy) > hv * 2 || (hwld < Math.abs(dy) * 0.15 && Math.abs(vy) > hv)) {
        turn = vy >= 0 ? 'up' : 'down'
        ax = clamp(fcx + clamp(vx / Math.max(1e-4, Math.abs(vy)), -0.35, 0.35) * hw, l, r)
        ay = vy >= 0 ? t : b
      } else {
        const yaw = Number.isFinite(me.yaw) ? me.yaw : 0
        const right = dx * Math.cos(yaw) + dz * Math.sin(yaw)
        const dir = right < -1e-6 * Math.max(1, hwld) ? -1 : 1
        const elev = clamp(Math.atan2(vy, Math.max(1e-4, hv)) / (Math.PI * 0.5), -0.2, 0.2)
        turn = dir > 0 ? 'right' : 'left'
        ax = dir > 0 ? r : l
        ay = clamp(fcy - elev * hh, t, b)
      }
    }
  }
  const ext = GAP + pw + K
  let prefSide = 1
  if (turn === 'left') prefSide = 1
  else if (turn === 'right') prefSide = -1
  else if (ax - ext < bx.pl) prefSide = 1
  else if (ax + ext > bx.pr) prefSide = -1
  else if (Math.abs(ax - cx) <= 14) prefSide = 1
  else if (ax < cx) prefSide = ax + ext > cx - 24 && ax - ext >= bx.pl ? -1 : 1
  else prefSide = ax - ext < cx + 24 && ax + ext <= bx.pr ? 1 : -1
  // Hold side and recoil pose across brief reticle flips
  const tracking = cfg.tracking
  const sameView = tracking?.hit && tracking.stop === stop && tracking.w === w
    && tracking.h === h && tracking.cockpit === cockpit && !turn
  const drift = sameView ? Math.hypot(ax - tracking.ax, ay - tracking.ay) : Infinity
  const prev = drift < 40 ? tracking.hit : null
  const side = prev ? prev.side : prefSide
  let hit = search(ax, ay, side, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, 3)
    ?? search(ax, ay, side, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, 0)
  if (prev && (!hit || hit.side !== prev.side || Math.hypot(hit.x - prev.x, hit.y - prev.y) > 64)) {
    const hx = Math.abs(prev.x - tracking.ax) <= 0.5 ? ax : prev.x
    const hy = Math.abs(prev.y - tracking.ay) <= 0.5 ? ay : prev.y
    for (const [x, y] of [[hx, hy], [prev.x, prev.y]]) {
      if (Math.hypot(x - ax, y - ay) <= 58 && fits(x, y, prev.side, pw, turn, bx, w, h, safe, blocked, warn, cx, cy, 3)) {
        hit = { x, y, side: prev.side }
        break
      }
    }
  }
  if (tracking) Object.assign(tracking, { stop, w, h, cockpit, ax, ay, hit: turn ? null : hit })
  return {x: hit ? hit.x : ax, y: hit ? hit.y : ay, turn, lift, meters, side: hit ? hit.side : prefSide}
}

const TURN = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }
const chevron = (g, tip, arm) => {
  g.moveTo(tip - arm, -arm)
  g.lineTo(tip, 0)
  g.lineTo(tip - arm, arm)
}
const diamond = (g, cx, d) => {
  g.moveTo(cx + d, 0)
  g.lineTo(cx, d)
  g.lineTo(cx - d, 0)
  g.lineTo(cx, -d)
  g.closePath()
}
const underStroke = (g, under, over, color, draw, fill) => {
  g.beginPath()
  draw()
  g.lineJoin = 'miter'
  g.lineCap = 'butt'
  if (under) {
    g.strokeStyle = ink
    g.lineWidth = under
    g.stroke()
  }
  if (fill) {
    g.fillStyle = fill
    g.fill()
  }
  g.strokeStyle = color
  g.lineWidth = over
  g.stroke()
}

export function drawCourse(g, stop, me, camera, w, h, layout) {
  const c = w > 0 && h > 0 ? guidance(stop, me, camera, w, h, layout) : null
  if (!c) return
  const { x, y, turn, lift, meters, side } = c
  g.save()
  g.translate(x, y)
  for (let i = 0; i < 4; i++) {
    underStroke(g, 3.6, 1.85, gold, () => chevron(g, R, 4.5))
    g.rotate(Math.PI / 2)
  }
  if (turn && turn in TURN) {
    g.rotate(TURN[turn])
    underStroke(g, 3.6, 1.85, gold, () => chevron(g, 20, 4.5))
  }
  g.restore()
  const text = formatDist(meters)
  const pw = plateWidth(text, lift)
  const left = side > 0 ? x + GAP : x - GAP - pw - K
  g.save()
  plate(g, left, y - PH, pw, PH * 2, ink, K)
  if (lift) {
    const cx = left + 12
    const s = lift > 0 ? 1 : -1
    g.beginPath()
    g.moveTo(cx - 3.5, y + 2.2 * s); g.lineTo(cx, y - 2.3 * s); g.lineTo(cx + 3.5, y + 2.2 * s)
    g.lineWidth = 1.8
    g.strokeStyle = gold
    g.stroke()
  }
  const pad = lift ? 12 : 0
  type(g, text, left + (pw + pad) / 2, y, 15, PAPER, 'center', pw - pad - 8)
  g.restore()
}

export function radarCourse(g, stop, me, scale, r) {
  if (!stop || !me || !(scale > 0) || !(r > 0)) return
  const dx = (stop.x - me.x) * scale
  const dz = (stop.z - me.z) * scale
  const dist = Math.hypot(dx, dz)
  if (dist < 12) return
  const cap = r - 9
  const beyond = dist > cap
  const end = beyond ? cap - 2 : dist
  g.save()
  g.rotate(Math.atan2(dz, dx))
  if (end > 8) {
    g.save()
    g.globalAlpha = 0.78
    g.setLineDash([3.5, 3])
    underStroke(g, 2.6, 1.3, gold, () => {
      g.moveTo(8, 0)
      g.lineTo(end, 0)
    })
    g.setLineDash([])
    g.restore()
  }
  if (beyond) underStroke(g, 3.2, 1.7, gold, () => chevron(g, cap, 3.5))
  else underStroke(g, 3.2, 1.7, gold, () => diamond(g, dist, 3.8), PAPER)
  g.restore()
}

import { elevatedStation, spanPier } from './tram-spans.mjs'
import { kennedyTruss } from './tram-kennedy.mjs'
import { railwayStone } from './tram-stone.mjs'
import { tramHardware } from './tram-iron.mjs'
import * as T from 'three'
import { tramLengths, railPose } from './tram-motion.mjs'
import { passingEnds } from './tram-tracks.mjs'
import { peakGrade as originalGrade } from './peak-grade.mjs'
import { trackSurface } from './tram-recess.mjs'
const peakGrade = (x,z) => trackSurface(x,z,originalGrade(x,z))

// Approximations: 1u=5m; rails <=0.39u step, bed/trough/cheeks stride-2 (~0.78u) reusing poses;
// sleepers are top quads only; sRGB->linear via c^2.2; cheeks blend rubble (<0.28u) into granite walls.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const mottle = (x, z) => Math.sin(x * 1.3 + z * 1.1) * .5 + Math.cos(x * 3.1 - z * 2.7) * .3 + Math.sin(x * .42 - z * .51) * .2
const ochre = (x, z) => Math.max(0, Math.sin(x * .58 - z * .74) * Math.cos(x * .31 + z * .47))
const lin = c => clamp(c, 0, 1) ** 2.2

export function tramLine() {
  const L0 = tramLengths[0]
  const [a1, b1] = passingEnds[1]
  const hasLoop = b1 > a1 + 1
  const p = {}
  const readPose = (lane, s) => {
    railPose(lane, s, p)
    const f = p.rz * p.tx - p.rx * p.tz < 0 ? -1 : 1
    p.rx *= f
    p.rz *= f
    return p
  }
  const mid = (a1 + b1) * .5
  readPose(0, mid)
  const mx0 = p.x, mz0 = p.z, mrx0 = p.rx, mrz0 = p.rz
  readPose(1, mid)
  const splitSign = (p.x - mx0) * mrx0 + (p.z - mz0) * mrz0 >= 0 ? 1 : -1

  const totLen = L0 + (hasLoop ? b1 - a1 : 0)
  const capV = Math.ceil(totLen * 115) + 4096
  const capI = (Math.ceil(totLen * 105) + 4096) * 3
  const pos = new Float32Array(capV * 3)
  const masonry = new Float32Array(capV * 3)
  const mark = (index, s, t, kind) => {
    const offset = index * 3
    masonry[offset] = s
    masonry[offset + 1] = t
    masonry[offset + 2] = kind
  }
  const col = new Float32Array(capV * 3)
  const idx = capV < 65535 ? new Uint16Array(capI) : new Uint32Array(capI)
  let vi = 0, ii = 0

  const addV = (x, y, z, r, g, b) => {
    const k = vi * 3
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z
    col[k] = lin(r); col[k + 1] = lin(g); col[k + 2] = lin(b)
    return vi++
  }
  const quad = (a, b, c, d) => {
    idx[ii++] = a; idx[ii++] = b; idx[ii++] = c
    idx[ii++] = a; idx[ii++] = c; idx[ii++] = d
  }
  const strip = (a, b) => {
    for (let k = 0; k < a.length - 1; k++) quad(a[k], a[k + 1], b[k + 1], b[k])
  }
  const box4 = (cx, yT, yB, cz, rx, rz, fx, fz, sl, wT, wB, dT, dB, cT, cB) => {
    const mk = (u,y,v,c) => {
      const i = addV(cx + u * rx + v * fx, y, cz + u * rz + v * fz, c[0], c[1], c[2])
      if (wT > .1) mark(i, u+v, yT-y, 1)
      return i
    }
    const face = (u0, v0, u1, v1, u2, v2, u3, v3) =>
      quad(mk(u0, yB, v0, cB), mk(u1, yB, v1, cB), mk(u2, yT + v2 * sl, v2, cT), mk(u3, yT + v3 * sl, v3, cT))
    face(-wB, -dB, wB, -dB, wT, -dT, -wT, -dT)
    face(wB, dB, -wB, dB, -wT, dT, wT, dT)
    face(wB, -dB, wB, dB, wT, dT, wT, -dT)
    face(-wB, dB, -wB, -dB, -wT, -dT, -wT, dT)
  }
  const sampleTrack = (lane, s0, s1, maxStep) => {
    const n = Math.max(2, Math.ceil((s1 - s0) / maxStep) + 1)
    const buf = new Float32Array(n * 9)
    const step = (s1 - s0) / (n - 1)
    for (let i = 0; i < n; i++) {
      const s = i === n - 1 ? s1 : s0 + i * step
      readPose(lane, s)
      const o = i * 9
      buf[o] = p.x; buf[o + 1] = p.y; buf[o + 2] = p.z
      buf[o + 3] = p.tx; buf[o + 4] = p.ty; buf[o + 5] = p.tz
      buf[o + 6] = p.rx; buf[o + 7] = p.rz; buf[o + 8] = s
    }
    return { buf, n, s0, s1 }
  }
  const buildRails = ({ buf, n, s0, s1 }, taperEnds) => {
    for (const rc of [-0.1594, 0.1594]) {
      let pL = null, pT = null, pR = null
      for (let i = 0; i < n; i++) {
        const o = i * 9, x = buf[o], y = buf[o + 1], z = buf[o + 2], rx = buf[o + 6], rz = buf[o + 7], s = buf[o + 8]
        const dEnd = Math.min(s - s0, s1 - s)
        const dy = taperEnds && dEnd < .8 ? -.0045 * (1 - dEnd / .8) : 0
        const yT = y + dy, yB = yT - .031, u0 = rc - .007, u1 = rc + .007
        const sh = .86 + mottle(x * 2, z * 2) * .03
        const cL = [addV(x + u0 * rx, yB, z + u0 * rz, .25, .22, .2), addV(x + u0 * rx, yT, z + u0 * rz, .35, .3, .27)]
        const cT = [addV(x + u0 * rx, yT, z + u0 * rz, sh, sh + .02, sh + .04), addV(x + u1 * rx, yT, z + u1 * rz, sh, sh + .02, sh + .04)]
        const cR = [addV(x + u1 * rx, yT, z + u1 * rz, .35, .3, .27), addV(x + u1 * rx, yB, z + u1 * rz, .25, .22, .2)]
        mark(cT[0], s, u0, 4)
        mark(cT[1], s, u1, 4)
        if (pT) { strip(pL, cL); strip(pT, cT); strip(pR, cR) }
        pL = cL; pT = cT; pR = cR
      }
    }
  }
  const buildSleepers = (lane, s0, s1, isLane1) => {
    const hl = .235, hw = .0215
    for (let s = s0 + .085; s <= s1 - .085; s += .171) {
      readPose(lane, s)
      const dT = Math.min(s - s0, s1 - s)
      const yc = p.y - .031 + (isLane1 && dT < 4 ? -.004 * (1 - dT / 4) : 0)
      const v = Math.sin(s * 37.3 + lane * 9) * .055
      const r = .44 + v, g = .37 + v * .88, b = .3 + v * .75
      const vx = hl * p.rx, vz = hl * p.rz, wx = hw * p.tx, wy = hw * p.ty, wz = hw * p.tz
      const a = addV(p.x - vx - wx, yc - wy, p.z - vz - wz, r, g, b)
      const b0 = addV(p.x + vx - wx, yc - wy, p.z + vz - wz, r, g, b)
      const c = addV(p.x + vx + wx, yc + wy, p.z + vz + wz, r, g, b)
      const d = addV(p.x - vx + wx, yc + wy, p.z - vz + wz, r, g, b)
      quad(a, b0, c, d)
    }
  }
  const buildBed = ({ buf, n, s0, s1 }, stride, os, isLane1) => {
    const ks = []
    for (let i = 0; i < n; i += stride) ks.push(i)
    if (ks[ks.length - 1] !== n - 1) ks.push(n - 1)
    const m = ks.length, gL = new Float32Array(m), gR = new Float32Array(m), gC = new Float32Array(m), elev = new Uint8Array(m)
    const dyArr = new Float32Array(m)
    for (let j = 0; j < m; j++) {
      const o = ks[j] * 9, x = buf[o], y = buf[o + 1], z = buf[o + 2], rx = buf[o + 6], rz = buf[o + 7], s = buf[o + 8]
      const dT = Math.min(s - s0, s1 - s)
      const dy = isLane1 && dT < 4 ? -.004 * (1 - dT / 4) : 0
      dyArr[j] = dy
      const by = y - .042 + dy
      gL[j] = peakGrade(x - .33 * rx, z - .33 * rz)
      gR[j] = peakGrade(x + .33 * rx, z + .33 * rz)
      gC[j] = peakGrade(x, z)
      // Kennedy Road crosses beneath the span in the measured infrastructure.
      elev[j] = elevatedStation(s,by,gL[j],gC[j],gR[j]) ? 1 : 0
    }
    const mkCheek = (j, side) => {
      const o = ks[j] * 9, x = buf[o], y = buf[o + 1], z = buf[o + 2], rx = buf[o + 6], rz = buf[o + 7]
      const by = y - .042 + dyArr[j], gS = side < 0 ? gL[j] : gR[j], h = Math.max(0, by - gS)
      const tw = clamp((h - .22) / .12, 0, 1)
      const uToe = .33 + (1 - tw) * (.13 + h * 1.1) + tw * (.04 + h * .22)
      const gT = peakGrade(x + side * uToe * rx, z + side * uToe * rz)
      const fy = Math.min(by - .22, gS - .18, gT - .22)
      const uMid = .33 + (uToe - .33) * (.45 - .15 * tw), yMid = by + (fy - by) * (.44 + .06 * tw)
      const mv = mottle(x + side * .4 * rx, z + side * .4 * rz) * .05, oc = ochre(x, z) * .06 * (1 - tw * .6)
      const c0 = [.44 - tw * .08 + mv + oc, .41 - tw * .05 + mv + oc * .45, .36 + tw * .01 + mv - oc * .4]
      const c1 = [.38 - tw * .08 + mv + oc * .7, .35 - tw * .05 + mv + oc * .3, .31 + tw * .01 + mv - oc * .3]
      const c2 = [.3 - tw * .08 + mv * .6, .28 - tw * .05 + mv * .6, .25 - tw * .01 + mv * .6]
      const vTop = addV(x + side * .33 * rx, by, z + side * .33 * rz, c0[0], c0[1], c0[2])
      const vMid = addV(x + side * uMid * rx, yMid, z + side * uMid * rz, c1[0], c1[1], c1[2])
      const vToe = addV(x + side * uToe * rx, fy, z + side * uToe * rz, c2[0], c2[1], c2[2])
      mark(vTop, buf[o + 8], 0, 1)
      mark(vMid, buf[o + 8], by - yMid, 1)
      mark(vToe, buf[o + 8], by - fy, 1)
      return side < 0 ? [vToe, vMid, vTop] : [vTop, vMid, vToe]
    }
    const mkBridge = j => {
      const o = ks[j] * 9, x = buf[o], y = buf[o + 1], z = buf[o + 2], rx = buf[o + 6], rz = buf[o + 7]
      const by = y - .042 + dyArr[j], sy = by - .24, mv = mottle(x, z) * .035
      const row = [
        addV(x + .33 * rx, by, z + .33 * rz, .52 + mv, .51 + mv, .48 + mv),
        addV(x + .27 * rx, sy, z + .27 * rz, .34 + mv, .34 + mv, .32 + mv),
        addV(x - .27 * rx, sy, z - .27 * rz, .34 + mv, .34 + mv, .32 + mv),
        addV(x - .33 * rx, by, z - .33 * rz, .52 + mv, .51 + mv, .48 + mv)
      ]
      for (let k=0; k<4; k++) mark(row[k], buf[o + 8], k===0 || k===3 ? 0 : by - sy, 3)
      return row
    }
    const ku = os > 0 ? [.285, .295, .33, .335] : [-.335, -.33, -.295, -.285]
    const ky = [-.042, -.003, -.003, -.042]
    const tu = [-.034, -.018, 0, .018, .034], tyOff = [-.019, -.026, -.021, -.026, -.019]
    const tc = [[.56, .59, .62], [.13, .13, .14], [.68, .71, .74], [.13, .13, .14], [.56, .59, .62]]
    let pBench = null, pTrough = null, pKerb = null, pCL = null, pCR = null, pBr = null, lastPierS = -99

    for (let j = 0; j < m; j++) {
      const o = ks[j] * 9, x = buf[o], y = buf[o + 1], z = buf[o + 2]
      const tx = buf[o + 3], ty = buf[o + 4], tz = buf[o + 5], rx = buf[o + 6], rz = buf[o + 7], s = buf[o + 8]
      const dy = dyArr[j], mv = mottle(x, z) * .06, oc = ochre(x, z) * .08
      const cBench = [-.33, 0, .33].map((u, idxU) => {
        const dk = idxU === 1 ? -.06 : 0
        return addV(x + u * rx, y - .039 + dy, z + u * rz, .42 + dk + mv + oc, .41 + dk + mv + oc * .45, .39 + dk + mv - oc * .4)
      })
      for (let k=0; k<3; k++) mark(cBench[k], s, (k-1)*.33, 2)
      const cTrough = tu.map((u, k) => addV(x + u * rx, y + tyOff[k] + dy, z + u * rz, tc[k][0], tc[k][1], tc[k][2]))
      const cKerb = ku.map((u, k) => {
        const shade = (k === 1 || k === 2 ? .54 : .37) + mv * .5
        return addV(x + u * rx, y + ky[k] + dy, z + u * rz, shade, shade - .01, shade - .03)
      })
      if (pBench) { strip(pBench, cBench); strip(pTrough, cTrough); strip(pKerb, cKerb) }
      pBench = cBench; pTrough = cTrough; pKerb = cKerb

      if (j > 0 && !elev[j - 1] && !elev[j]) {
        if (!pCL) { pCL = mkCheek(j - 1, -1); pCR = mkCheek(j - 1, 1) }
        const cCL = mkCheek(j, -1), cCR = mkCheek(j, 1)
        strip(pCL, cCL); strip(pCR, cCR); pCL = cCL; pCR = cCR
      } else pCL = pCR = null

      if (j > 0 && (elev[j - 1] || elev[j])) {
        if (!pBr) pBr = mkBridge(j - 1)
        const cBr = mkBridge(j)
        strip(pBr, cBr); pBr = cBr
      } else pBr = null

      const hl = Math.hypot(tx, tz) || 1, fx = tx / hl, fz = tz / hl, sl = ty / hl
      const pier = spanPier(s,elev[j-1],elev[j],elev[j+1],lastPierS)
      if (pier) {
        const isAbut = pier === 2
        const minG = Math.min(gL[j], gR[j], gC[j])
        const wT = isAbut ? .34 : .24, dT = isAbut ? .2 : .13, yTop = y - (isAbut ? .046 : .16) + dy
        box4(x, yTop, minG - .8, z, rx, rz, fx, fz, sl, wT, wT + .04, dT, dT + .03, [.38, .375, .35], [.24,.236,.22])
        lastPierS = s
      }
      if (elev[j] && j % 2 === 0 && (s < 239.3 || s > 243.1)) {
        for (const sd of [-1, 1]) {
          box4(x + sd * .334 * rx, y - .055 + dy, y - .255 + dy, z + sd * .334 * rz, rx, rz, fx, fz, sl, .022, .016, .042, .036, [.57, .56, .53], [.43, .42, .4])
        }
      }
    }
  }

  const s0 = sampleTrack(0, 0, L0, .39)
  buildRails(s0, false)
  buildSleepers(0, 0, L0, false)
  buildBed(s0, 2, -splitSign, false)

  if (hasLoop) {
    buildRails(sampleTrack(1, a1, b1, .39), true)
    const t0 = Math.min(a1 + 2.3, mid), t1 = Math.max(b1 - 2.3, t0)
    if (t1 > t0 + .5) {
      buildSleepers(1, t0, t1, true)
      buildBed(sampleTrack(1, t0, t1, .78), 1, splitSign, true)
    }
  }

  kennedyTruss(railPose,addV,quad)
  if (vi > capV || ii > capI) throw new RangeError('Track mesh exceeded its reserved vertex or triangle capacity')
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(pos.subarray(0, vi * 3), 3))
  geo.setAttribute('masonry', new T.BufferAttribute(masonry.subarray(0, vi * 3), 3))
  geo.setAttribute('color', new T.BufferAttribute(col.subarray(0, vi * 3), 3))
  geo.setIndex(new T.BufferAttribute(idx.subarray(0, ii), 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()

  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  const mat = rt?.WebGPU?.MeshLambertNodeMaterial
    ? new rt.WebGPU.MeshLambertNodeMaterial({ vertexColors: false, fog: true, side: T.DoubleSide })
    : new T.MeshLambertMaterial({ vertexColors: true, fog: true, side: T.DoubleSide })
  const mesh = new T.Mesh(geo, mat)
  mesh.name = 'Peak Tram • track and haulage bed'
  mesh.receiveShadow = true
  mesh.castShadow = false
  mesh.userData.noReflection = true
  const finish = railwayStone(mat)
  let detail
  mesh.userData.setQuality = q => {
    finish.value = q > 1 ? 1 : q > 0 ? .25 : 0
    if (q > 1 && !detail) {
      detail = tramHardware()
      mesh.add(detail)
    }
    if (detail) detail.visible = q > 1
  }
  return mesh
}

import { releaseImageOnUpload } from './texture-memory.mjs'
import * as T from 'three'

const GATE_RANGE_SQ = 58 * 58
const SHEET_W = 768
const SHEET_H = 160
const ROW_H = 80
const SEAM_PAD = 2

function makeCanvas(w, h) {
  const doc = globalThis.document
  if (doc && typeof doc.createElement === 'function') {
    const canvas = doc.createElement('canvas')
    if (canvas && typeof canvas.getContext === 'function') {
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (ctx) return { canvas, ctx }
    }
  }
  if (typeof globalThis.OffscreenCanvas === 'function') {
    const canvas = new globalThis.OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d')
    if (ctx) return { canvas, ctx }
  }
  return null
}

function paintGrime(ctx, y0, row) {
  const grad = ctx.createLinearGradient(0, y0, 0, y0 + 16)
  grad.addColorStop(0, 'rgba(28, 25, 20, 0.14)')
  grad.addColorStop(1, 'rgba(28, 25, 20, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, y0, SHEET_W, 16)
  for (let i = 0; i < 22; i++) {
    const x = 14 + ((i * 37 + row * 19) % (SHEET_W - 28))
    const len = 18 + ((i * 23 + row * 11) % 44)
    ctx.fillStyle = i % 3 ? 'rgba(72, 65, 52, 0.045)' : 'rgba(54, 49, 40, 0.065)'
    ctx.fillRect(x, y0 + 2, 1 + (i % 2), len)
  }
  ctx.fillStyle = 'rgba(60, 54, 44, 0.08)'
  ctx.fillRect(0, y0 + ROW_H - 5, SHEET_W, 3)
}

function buildSignTexture() {
  const surf = makeCanvas(SHEET_W, SHEET_H)
  if (!surf) return null
  const { canvas, ctx } = surf
  ctx.fillStyle = '#e4ded0'
  ctx.fillRect(0, 0, SHEET_W, SHEET_H)
  paintGrime(ctx, 0, 0)
  paintGrime(ctx, ROW_H, 1)

  ctx.save()
  ctx.shadowColor = 'rgba(37, 32, 23, 0.45)'
  ctx.shadowBlur = 1.4
  ctx.shadowOffsetX = 0.4
  ctx.shadowOffsetY = 1.8
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#181a1d'
  ctx.textAlign = 'left'
  ctx.font = '700 34px "Times New Roman", Georgia, serif'
  ctx.fillText('FERRY TO', 45, 41, 166)
  ctx.font = '700 33px "Times New Roman", Georgia, serif'
  ctx.fillText('HUNG HOM', 238, 24, 278)
  ctx.font = '700 29px "Times New Roman", Georgia, serif'
  ctx.fillText('KOWLOON CITY', 238, 57, 278)
  ctx.fillStyle = 'rgba(24, 26, 29, 0.24)'
  ctx.fillRect(526, 12, 1.5, 56)
  ctx.fillStyle = '#181a1d'
  ctx.textAlign = 'right'
  ctx.font = '700 32px "Songti TC", "PingFang HK", serif'
  ctx.fillText('往 紅 磡', 723, 24, 212)
  ctx.fillText('九 龍 城', 723, 57, 212)

  ctx.fillStyle = 'rgba(24, 26, 29, 0.2)'
  ctx.fillRect(14, ROW_H + 6, SHEET_W - 28, 1.5)
  ctx.fillRect(14, SHEET_H - 8, SHEET_W - 28, 1.5)
  ctx.fillStyle = '#181a1d'
  ctx.textAlign = 'center'
  ctx.font = 'bold 46px "Songti TC", "PingFang HK", serif'
  ctx.fillText('往 觀 塘 渡 輪', 154, ROW_H + 41, 266)
  ctx.font = 'bold 39px "Times New Roman", Georgia, serif'
  ctx.fillText('FERRY TO KWUN TONG', 530, ROW_H + 41, 414)
  ctx.restore()

  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  tex.flipY = true
  tex.needsUpdate = true
  return releaseImageOnUpload(tex)
}

function buildSignMesh(signs) {
  const tex = buildSignTexture()
  if (!tex) return null
  const pos = []
  const norm = []
  const uv = []
  const idx = []
  const u0 = SEAM_PAD / SHEET_W
  const u1 = (SHEET_W - SEAM_PAD) / SHEET_W
  for (let i = 0; i < signs.length; i++) {
    const s = signs[i]
    const f = s.front
    const vTop = 1 - (s.row * ROW_H + SEAM_PAD) / SHEET_H
    const vBot = 1 - ((s.row + 1) * ROW_H - SEAM_PAD) / SHEET_H
    const p0 = f.pt(s.r0, s.y0, s.meshOut)
    const p1 = f.pt(s.r1, s.y0, s.meshOut)
    const p2 = f.pt(s.r1, s.y1, s.meshOut)
    const p3 = f.pt(s.r0, s.y1, s.meshOut)
    pos.push(...p0, ...p1, ...p2, ...p3)
    norm.push(f.nx, 0, f.nz, f.nx, 0, f.nz, f.nx, 0, f.nz, f.nx, 0, f.nz)
    uv.push(u0, vBot, u1, vBot, u1, vTop, u0, vTop)
    const o = i * 4
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(norm, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeBoundingSphere()
  const mat = new T.MeshBasicMaterial({ map: tex, toneMapped: true })
  const child = new T.Mesh(geo, mat)
  child.name = 'North Point • ferry gates'
  child.userData.noReflection = true
  return child
}

function signScalar(weather) {
  const n = Math.max(0, Math.min(1, weather?.night ?? 0))
  return 0.83 - n * 0.35
}

export function gateSigns(mesh, layout) {
  const { signs, midX, midZ, southZ } = layout
  if (!signs.length) return () => {}
  let child = null
  let tried = false
  return function update(camera, weather) {
    const p = camera && camera.position
    let show = false
    if (mesh.visible && p && p.z > southZ) {
      const dx = p.x - midX
      const dy = p.y
      const dz = p.z - midZ
      show = dx * dx + dy * dy + dz * dz < GATE_RANGE_SQ
    }
    if (!show) {
      if (child) child.visible = false
      return
    }
    if (!child && !tried) {
      tried = true
      child = buildSignMesh(signs)
      if (child) mesh.add(child)
    }
    if (!child) return
    child.visible = true
    child.material.color.setScalar(signScalar(weather))
  }
}

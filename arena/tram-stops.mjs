import * as T from 'three'
import { railPose } from './tram-motion.mjs'
import { peakGrade } from './peak-grade.mjs'

// Intermediate Peak Tram halts grounded in CSDI/OSM/AAB survey bounds (STATIONS.md,
// canopy-registration.json, barker.json). Every member stays strictly clear of the
// conservative +-0.40u x [0.01, 0.80]u x +-1.65u swept funicular envelope.
const srgb = (hex) => {
  const c = new T.Color(hex)
  return [c.r ** 2.2, c.g ** 2.2, c.b ** 2.2]
}
const gradeAt = (p) => peakGrade(p[0], p[2])

const C = {
  concrete: srgb(0xc0bdb3),
  concreteDark: srgb(0x8f8c83),
  retaining: srgb(0x7d7a71),
  yellow: srgb(0xd9af30),
  ironDark: srgb(0x334d40),
  ironMid: srgb(0x426353),
  canopyTop: srgb(0x8ca297),
  canopyUnder: srgb(0xadbdb4),
  plaster: srgb(0xe2dfd4),
  plasterShade: srgb(0xc4c0b5),
  slateRoof: srgb(0xa4a8a3),
  terracotta: srgb(0xa56243),
  warmLamp: srgb(0xffe1a0),
}

function createBuilder() {
  const pos = []
  const col = []
  const lamp = []
  const idx = []

  const addV = (p, c, l = 0) => {
    const k = pos.length / 3
    pos.push(p[0], p[1], p[2])
    col.push(c[0], c[1], c[2])
    lamp.push(l)
    return k
  }
  const quad = (a, b, c, d, cTop, cBot = cTop, l = 0) => {
    const i0 = addV(a, cBot, l)
    const i1 = addV(b, cBot, l)
    const i2 = addV(c, cTop, l)
    const i3 = addV(d, cTop, l)
    idx.push(i0, i1, i2, i0, i2, i3)
  }
  // 8-corner hexahedron: b0..b3 bottom CCW, t0..t3 top CCW above them
  const hex = (b0, b1, b2, b3, t0, t1, t2, t3, cTop, cSide, cDark = cSide, l = 0) => {
    quad(t0, t1, t2, t3, cTop, cTop, l)
    quad(b3, b2, b1, b0, cDark, cDark, l)
    quad(b0, b1, t1, t0, cSide, cDark, l)
    quad(b1, b2, t2, t1, cSide, cDark, l)
    quad(b2, b3, t3, t2, cSide, cDark, l)
    quad(b3, b0, t0, t3, cSide, cDark, l)
  }
  return { pos, col, lamp, idx, quad, hex }
}

// Track-following frame helper where +w mirrors railPose rx/rz across platform left side
function railPoint(pose, w, y) {
  return [pose.x + pose.rx * w, y, pose.z + pose.rz * w]
}

// Local architectural frame helper (Barker Road Grade 1 building)
function framePoint(frame, h, w, y) {
  return [
    frame.x + frame.along[0] * h + frame.across[0] * w,
    y,
    frame.z + frame.along[1] * h + frame.across[1] * w,
  ]
}

function addColumn(B, ptFn, hCenter, wCenter, rH, rW, yBot, yTop, cTop, cSide) {
  const b0 = ptFn(hCenter - rH, wCenter - rW, yBot)
  const b1 = ptFn(hCenter + rH, wCenter - rW, yBot)
  const b2 = ptFn(hCenter + rH, wCenter + rW, yBot)
  const b3 = ptFn(hCenter - rH, wCenter + rW, yBot)
  const t0 = ptFn(hCenter - rH, wCenter - rW, yTop)
  const t1 = ptFn(hCenter + rH, wCenter - rW, yTop)
  const t2 = ptFn(hCenter + rH, wCenter + rW, yTop)
  const t3 = ptFn(hCenter - rH, wCenter + rW, yTop)
  B.hex(b0, b1, b2, b3, t0, t1, t2, t3, cTop, cSide, cSide)
}

function addStopShelter(B, { s0, s1, wOuter, wInner }) {
  // Extend stepped platform neatly beyond covered core while keeping all hardware at w <= wInner
  const ext = 0.65
  const sa = s0 - ext
  const sb = s1 + ext
  const platSteps = 6
  const p = {}
  const pNext = {}

  for (let i = 0; i < platSteps; i++) {
    const a = sa + ((sb - sa) * i) / platSteps
    const b = sa + ((sb - sa) * (i + 1)) / platSteps
    railPose(0, a, p)
    railPose(0, b, pNext)
    const sillA = p.y + 0.145
    const sillB = Math.min(sillA - 0.025, pNext.y + 0.145)
    const stepTop = sillA
    const pt = (u, y, pose = p) => railPoint(pose, u, y)
    const gMin = Math.min(
      gradeAt(pt(wOuter, 0)),
      gradeAt(pt(wInner, 0)),
      gradeAt(pt(wOuter, 0, pNext)),
      gradeAt(pt(wInner, 0, pNext))
    )
    const baseY = Math.min(stepTop - 0.18, gMin - 0.28)
    const aOut = pt(wOuter, baseY, p)
    const bOut = pt(wOuter, baseY, pNext)
    const bIn = pt(wInner, baseY, pNext)
    const aIn = pt(wInner, baseY, p)
    const tOut0 = pt(wOuter, stepTop, p)
    const tOut1 = pt(wOuter, stepTop, pNext)
    const tIn1 = pt(wInner, stepTop, pNext)
    const tIn0 = pt(wInner, stepTop, p)
    B.hex(aOut, bOut, bIn, aIn, tOut0, tOut1, tIn1, tIn0, C.concrete, C.retaining, C.concreteDark)

    // Safety-yellow tactile strip on trackside tread lip (inset 0.015u from platform edge)
    const y0 = pt(wInner - 0.038, stepTop + 0.004, p)
    const y1 = pt(wInner - 0.038, stepTop + 0.004, pNext)
    const y2 = pt(wInner - 0.008, stepTop + 0.004, pNext)
    const y3 = pt(wInner - 0.008, stepTop + 0.004, p)
    const yt0 = pt(wInner - 0.038, stepTop + 0.011, p)
    const yt1 = pt(wInner - 0.038, stepTop + 0.011, pNext)
    const yt2 = pt(wInner - 0.008, stepTop + 0.011, pNext)
    const yt3 = pt(wInner - 0.008, stepTop + 0.011, p)
    B.hex(y0, y1, y2, y3, yt0, yt1, yt2, yt3, C.yellow, C.yellow)

    // Outer steel tubular handrail anchored along steps
    const railH = 0.20
    const rW = wOuter + 0.025
    B.hex(
      pt(rW - 0.012, stepTop + railH - 0.016, p),
      pt(rW - 0.012, sillB + railH - 0.016, pNext),
      pt(rW + 0.012, sillB + railH - 0.016, pNext),
      pt(rW + 0.012, stepTop + railH - 0.016, p),
      pt(rW - 0.012, stepTop + railH, p),
      pt(rW - 0.012, sillB + railH, pNext),
      pt(rW + 0.012, sillB + railH, pNext),
      pt(rW + 0.012, stepTop + railH, p),
      C.ironMid,
      C.ironDark
    )
    const postS = (a + b) * 0.5
    const pp = railPose(0, postS, {})
    addColumn(B, (hs, ws, yy) => railPoint(railPose(0, hs, {}), ws, yy), postS, rW, 0.012, 0.012, stepTop - 0.02, stepTop + railH, C.ironMid, C.ironDark)
    void pp
  }

  // Ornate cast-iron heritage columns along outer back line and curved cantilevered ribs
  const wCol = wOuter + 0.045
  const wRibEnd = wInner - 0.008
  const colPositions = [s0 - 0.15, (s0 + s1) * 0.5, s1 + 0.15]
  for (const cs of colPositions) {
    const cp = railPose(0, cs, {})
    const sill = cp.y + 0.145
    const eaveY = cp.y + 0.72
    const tipY = cp.y + 0.84
    addColumn(
      B,
      (hs, ws, yy) => railPoint(railPose(0, hs, {}), ws, yy),
      cs,
      wCol,
      0.022,
      0.022,
      sill,
      eaveY - 0.015,
      C.ironMid,
      C.ironDark
    )
    // Sloped cantilevered gusset arm strictly beneath canopy underside (no poke-through)
    const pA = {}
    const pB = {}
    railPose(0, cs - 0.014, pA)
    railPose(0, cs + 0.014, pB)
    const thick = 0.024
    B.hex(
      railPoint(pA, wCol, eaveY - thick - 0.038),
      railPoint(pB, wCol, eaveY - thick - 0.038),
      railPoint(pB, wRibEnd, tipY - thick - 0.026),
      railPoint(pA, wRibEnd, tipY - thick - 0.026),
      railPoint(pA, wCol, eaveY - thick - 0.004),
      railPoint(pB, wCol, eaveY - thick - 0.004),
      railPoint(pB, wRibEnd, tipY - thick - 0.004),
      railPoint(pA, wRibEnd, tipY - thick - 0.004),
      C.ironMid,
      C.ironDark
    )
  }

  // Gently arched continuous heritage shelter canopy + under-canopy night light strip
  const c0 = railPose(0, sa + 0.12, {})
  const c1 = railPose(0, sb - 0.12, {})
  const wMid = (wOuter + wRibEnd) * 0.5
  const e0 = c0.y + 0.72, m0 = c0.y + 0.82, t0 = c0.y + 0.845
  const e1 = c1.y + 0.72, m1 = c1.y + 0.82, t1 = c1.y + 0.845
  const thick = 0.024
  // Outer half slope
  B.hex(
    railPoint(c0, wOuter - 0.02, e0 - thick),
    railPoint(c1, wOuter - 0.02, e1 - thick),
    railPoint(c1, wMid, m1 - thick),
    railPoint(c0, wMid, m0 - thick),
    railPoint(c0, wOuter - 0.02, e0),
    railPoint(c1, wOuter - 0.02, e1),
    railPoint(c1, wMid, m1),
    railPoint(c0, wMid, m0),
    C.canopyTop,
    C.ironDark,
    C.canopyUnder
  )
  // Inner cantilever half over platform
  B.hex(
    railPoint(c0, wMid, m0 - thick),
    railPoint(c1, wMid, m1 - thick),
    railPoint(c1, wRibEnd, t1 - thick),
    railPoint(c0, wRibEnd, t0 - thick),
    railPoint(c0, wMid, m0),
    railPoint(c1, wMid, m1),
    railPoint(c1, wRibEnd, t1),
    railPoint(c0, wRibEnd, t0),
    C.canopyTop,
    C.ironDark,
    C.canopyUnder
  )
  // Warm under-canopy ceiling light luminaire tucked cleanly beneath canopy soffit
  const l0 = railPose(0, s0 - 0.15, {})
  const l1 = railPose(0, s1 + 0.15, {})
  B.hex(
    railPoint(l0, wMid - 0.024, l0.y + 0.768),
    railPoint(l1, wMid - 0.024, l1.y + 0.768),
    railPoint(l1, wMid + 0.024, l1.y + 0.768),
    railPoint(l0, wMid + 0.024, l0.y + 0.768),
    railPoint(l0, wMid - 0.024, l0.y + 0.784),
    railPoint(l1, wMid - 0.024, l1.y + 0.784),
    railPoint(l1, wMid + 0.024, l1.y + 0.784),
    railPoint(l0, wMid + 0.024, l0.y + 0.784),
    C.warmLamp,
    C.warmLamp,
    C.warmLamp,
    1
  )
}

function addBarkerStation(B) {
  // Grounded in R/surveytextures/phase3/tram18/work/barker.json & STATIONS.md:
  // Apply +0.32w lateral adjustment so central track clearance [-0.43, +0.43] stays untouched.
  const f = {
    x: -303.9106,
    z: 443.94404,
    along: [0.9927943618516107, 0.11983052647657463],
    across: [-0.11983052647657463, 0.9927943618516107],
  }
  const pt = (h, w, y) => framePoint(f, h, w, y)
  const addBox = (h0, h1, w0, w1, y0, y1, cTop, cSide, cBot = cSide, l = 0) => {
    B.hex(
      pt(h0, w0, y0), pt(h1, w0, y0), pt(h1, w1, y0), pt(h0, w1, y0),
      pt(h0, w0, y1), pt(h1, w0, y1), pt(h1, w1, y1), pt(h0, w1, y1),
      cTop, cSide, cBot, l
    )
  }

  // Main historic pavilion roof slab (soffit Y=72.18, cap Y=72.26 — >0.13u clear above keepout 72.049)
  addBox(-1.87, 0.49, -1.085, 0.73, 72.18, 72.26, C.slateRoof, C.plaster, C.plasterShade)
  // Upper parapet trim around main roof
  addBox(-1.89, 0.51, -1.10, -1.04, 72.22, 72.32, C.plaster, C.plasterShade)
  addBox(-1.89, 0.51, 0.68, 0.74, 72.22, 72.32, C.plaster, C.plasterShade)

  // Waiting platform slab strictly outside track envelope (w <= -0.45) supported by clean concrete piers
  const pPlat = railPose(0, 36.6, {})
  const platTop = pPlat.y + 0.145
  const platBot = platTop - 0.24
  addBox(-1.87, 0.49, -1.085, -0.45, platBot, platTop, C.concrete, C.plasterShade, C.concreteDark)
  addBox(-1.87, 0.49, -0.485, -0.455, platTop, platTop + 0.012, C.yellow, C.yellow)
  for (const hc of [-1.72, -0.69, 0.34]) {
    const gPier = Math.min(gradeAt(pt(hc, -0.92, 0)) - 0.25, platBot - 0.2)
    addColumn(B, pt, hc, -0.92, 0.095, 0.11, gPier, platBot + 0.02, C.concrete, C.concreteDark)
    addColumn(B, pt, hc, -0.56, 0.085, 0.08, Math.min(pPlat.y - 0.50, platBot - 0.2), platBot + 0.02, C.concrete, C.concreteDark)
  }

  // North (harbour/platform side) modernist piers & low dwarf wall resting on platform slab (w <= -0.46)
  for (const hc of [-1.76, -0.69, 0.38]) {
    addBox(hc - 0.09, hc + 0.09, -1.06, -0.46, platTop - 0.02, 72.18, C.plaster, C.plasterShade)
  }
  addBox(-1.85, 0.47, -1.06, -0.94, platTop - 0.02, platTop + 0.24, C.plaster, C.plasterShade)

  // South (road side) clean structural sill + modernist arcade piers grounded solidly at w >= +0.46
  const sillRoadBot = platTop - 0.24
  addBox(-1.87, 0.49, 0.46, 0.72, sillRoadBot, 71.22, C.concrete, C.plasterShade, C.concreteDark)
  for (const hc of [-1.76, -0.69, 0.38]) {
    const gRoadPier = Math.min(gradeAt(pt(hc, 0.60, 0)) - 0.25, sillRoadBot - 0.15)
    addColumn(B, pt, hc, 0.59, 0.09, 0.12, gRoadPier, sillRoadBot + 0.02, C.concrete, C.concreteDark)
    addBox(hc - 0.09, hc + 0.09, 0.46, 0.72, 71.18, 72.18, C.plaster, C.plasterShade)
  }

  // Clearance-adjusted Eastern Annex (soffit Y=71.76, cap Y=71.88 clearing keepout 71.671;
  // full coherent pavilion endcap sitting cleanly on platform slab without hanging fins)
  addBox(-0.19, 0.49, -1.00, 0.58, 71.76, 71.88, C.terracotta, C.plaster, C.plasterShade)
  addBox(-0.19, 0.47, -1.00, -0.46, platTop - 0.02, 71.76, C.plaster, C.plasterShade)

  // Covered Western Approach Walkway with continuous sloped concrete deck beam, piers & gallery roof
  const walkSegs = 4
  const hStart = -5.215
  const hEnd = -1.87
  for (let i = 0; i < walkSegs; i++) {
    const ha = hStart + ((hEnd - hStart) * i) / walkSegs
    const hb = hStart + ((hEnd - hStart) * (i + 1)) / walkSegs
    const sa = 37.18 + ha
    const sb = 37.18 + hb
    const ra = railPose(0, sa, {})
    const rb = railPose(0, sb, {})
    const yFloorA = ra.y + 0.14
    const yFloorB = rb.y + 0.14
    const yBotA = yFloorA - 0.20
    const yBotB = yFloorB - 0.20
    // Continuous sloped concrete deck girder (no jagged hanging fins)
    B.hex(
      pt(ha, -1.11, yBotA), pt(hb, -1.11, yBotB), pt(hb, -0.45, yBotB), pt(ha, -0.45, yBotA),
      pt(ha, -1.11, yFloorA), pt(hb, -1.11, yFloorB), pt(hb, -0.45, yFloorB), pt(ha, -0.45, yFloorA),
      C.concrete, C.plasterShade, C.concreteDark
    )
    // Low safety curb along outer walkway edge
    B.hex(
      pt(ha, -1.11, yFloorA), pt(hb, -1.11, yFloorB), pt(hb, -1.02, yFloorB), pt(ha, -1.02, yFloorA),
      pt(ha, -1.11, yFloorA + 0.20), pt(hb, -1.11, yFloorB + 0.20), pt(hb, -1.02, yFloorB + 0.20), pt(ha, -1.02, yFloorA + 0.20),
      C.plaster, C.plasterShade
    )
    // Safety-yellow platform edge stripe along walkway
    B.hex(
      pt(ha, -0.485, yFloorA), pt(hb, -0.485, yFloorB), pt(hb, -0.455, yFloorB), pt(ha, -0.455, yFloorA),
      pt(ha, -0.485, yFloorA + 0.012), pt(hb, -0.485, yFloorB + 0.012), pt(hb, -0.455, yFloorB + 0.012), pt(ha, -0.455, yFloorA + 0.012),
      C.yellow, C.yellow
    )
    // Sloped covered roof clearing >0.94u above track
    const roofBotA = ra.y + 0.94
    const roofBotB = rb.y + 0.94
    B.hex(
      pt(ha, -1.13, roofBotA), pt(hb, -1.13, roofBotB), pt(hb, -0.45, roofBotB), pt(ha, -0.45, roofBotA),
      pt(ha, -1.13, roofBotA + 0.08), pt(hb, -1.13, roofBotB + 0.08), pt(hb, -0.45, roofBotB + 0.08), pt(ha, -0.45, roofBotA + 0.08),
      C.slateRoof, C.plaster, C.plasterShade
    )
    // Upper canopy column + lower under-deck support pier grounded into hillside
    const hMid = (ha + hb) * 0.5
    const yDeck = (yFloorA + yFloorB) * 0.5
    const yDeckBot = (yBotA + yBotB) * 0.5
    const yRoof = (roofBotA + roofBotB) * 0.5 + 0.01
    addColumn(B, pt, hMid, -1.06, 0.052, 0.052, yDeck - 0.02, yRoof, C.plaster, C.plasterShade)
    const gWalkPier = Math.min(gradeAt(pt(hMid, -0.96, 0)) - 0.25, yDeckBot - 0.15)
    addColumn(B, pt, hMid, -0.96, 0.075, 0.075, gWalkPier, yDeckBot + 0.02, C.concrete, C.concreteDark)
  }

  // Warm interior ceiling strip inside Barker main hall & walkway
  addBox(-1.60, 0.25, -0.82, -0.58, 72.14, 72.18, C.warmLamp, C.warmLamp, C.warmLamp, 1)
}

export function tramStops() {
  const B = createBuilder()

  // Intermediate replacement stops (May Road, MacDonnell Road, Kennedy Road) strictly on -rx platform side
  addStopShelter(B, { s0: 156.55, s1: 158.25, wOuter: -0.821, wInner: -0.445 })
  addStopShelter(B, { s0: 207.10, s1: 208.70, wOuter: -0.767, wInner: -0.445 })
  addStopShelter(B, { s0: 244.60, s1: 246.15, wOuter: -0.700, wInner: -0.442 })

  // Grade 1 Historic Barker Road station & covered western walkway
  addBarkerStation(B)

  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(B.col, 3))
  geo.setAttribute('lamp', new T.Float32BufferAttribute(B.lamp, 1))
  geo.setIndex(B.idx)
  geo.computeVertexNormals()
  geo.computeBoundingBox()
  geo.computeBoundingSphere()

  const uNight = { value: 0 }
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let mat
  if (rt) {
    const { TSL, WebGPU } = rt
    const nightNode = TSL.uniform(uNight.value)
    nightNode.onUpdate(() => { nightNode.value = uNight.value; return nightNode.value }, TSL.NodeUpdateType.OBJECT)
    const vLamp = TSL.attribute('lamp', 'float').toVarying('vStopLamp')
    mat = new WebGPU.MeshLambertNodeMaterial({ vertexColors: true })
    mat.customProgramCacheKey = () => 'tramStops_v1'
    mat.emissiveNode = TSL.select(
      vLamp.greaterThan(0.1),
      TSL.vec3(1.0, 0.78, 0.42).mul(vLamp).mul(TSL.float(0.08).add(nightNode.mul(0.92))),
      TSL.vec3(0.0)
    )
    mat.userData.uniforms = { uNight }
  } else {
    mat = new T.MeshLambertMaterial({ vertexColors: true })
    mat.customProgramCacheKey = () => 'tramStops_v1'
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = uNight
      shader.vertexShader =
        `attribute float lamp;\nvarying float vStopLamp;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvStopLamp = lamp;`
        )
      shader.fragmentShader =
        `uniform float uNight;\nvarying float vStopLamp;\n` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>\nif (vStopLamp > 0.1) totalEmissiveRadiance += vec3(1.0, 0.78, 0.42) * vStopLamp * (0.08 + 0.92 * uNight);`
        )
    }
  }

  const mesh = new T.Mesh(geo, mat)
  mesh.name = 'Peak Tram • Barker Road and intermediate stops'
  mesh.castShadow = false
  mesh.receiveShadow = true
  mesh.userData.noReflection = true
  mesh.userData.setQuality = (q) => {
    mesh.visible = q >= 1
  }
  mesh.userData.setNight = (n) => {
    uNight.value = Math.max(0, Math.min(1, n || 0))
  }
  return mesh
}

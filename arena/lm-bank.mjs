export function build(b) {
  const W = b.w * 0.963
  const D = b.d * 0.963
  const H = b.h
  const hw = W * 0.5
  const hd = D * 0.5
  const S = Math.min(W, D)

  const gIn = S * 0.014
  const frameW = S * 0.028
  const thinW = S * 0.011
  const mullionW = S * 0.008

  const ghw = hw - gIn
  const ghd = hd - gIn

  const Y0 = H * 0.084
  const Y1 = H * 0.215
  const Y2 = H * 0.37
  const Y3 = H * 0.525
  const Y4 = H * 0.68
  const Y5 = H * 0.835
  const M = Y2 - Y1

  const ALU_SUN = 0xeaeff5
  const ALU_MID = 0xd4dfe9
  const ALU_SHD = 0xb8c8d8
  const ALU_EDGE = 0xdfe8f0
  const MULL_SUN = 0x3a4e62
  const MULL_SHD = 0x2a3b4d
  const LOUVER_DK = 0x1e2d3c
  const LOUVER_MD = 0x293a4c
  const STONE_LT = 0xd0ccc4
  const STONE_MD = 0xb9b5ac
  const STONE_DK = 0x99958d
  const PLINTH_DK = 0x454a52
  const REVEAL_DK = 0x343940
  const LOBBY_GL = 0x1a2a3a
  const LOBBY_GLOW = 0xffe5bd
  const CROWN_GLOW = 0xe2f3ff
  const BEACON_RED = 0xff382e

  const PAL_S = [0x6d95b5, 0x7ba4c4, 0x628aa9, 0x86aecb]
  const PAL_E = [0x78a1bf, 0x86afcd, 0x6b93b2, 0x91b9d6]
  const PAL_N = [0x587c9c, 0x658aa9, 0x4e7190, 0x7297b6]
  const PAL_W = [0x476887, 0x537696, 0x3f5e7c, 0x5e82a1]
  const PAL_DIAG_SW = [0x4b6e8e, 0x587c9c, 0x426280, 0x658aa9]
  const PAL_DIAG_NW = [0x4f7394, 0x5c81a2, 0x456786]
  const PAL_DIAG_NE = [0x668ead, 0x749cbb, 0x5b81a0]
  const PAL_DIAG_SE = [0x769fbd, 0x85adcc, 0x6992b0]
  const PAL_ROOF = [0x8eb8d6, 0x9ec6e1, 0xaed4ed, 0xbce0f5]

  const lerp = (a, c, t) => a + (c - a) * t
  const lerp2 = (p0, p1, t) => [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t)]
  const lerp3 = (p0, p1, t) => [lerp(p0[0], p1[0], t), lerp(p0[1], p1[1], t), lerp(p0[2], p1[2], t)]

  const safeBeam = (p0, p1, w, col) => {
    const dx = p1[0] - p0[0]
    const dy = p1[1] - p0[1]
    const dz = p1[2] - p0[2]
    if (dx * dx + dy * dy + dz * dz > 1e-8) {
      b.beam(p0, p1, w, col)
    }
  }

  const pt = (xz, y, nx = 0, nz = 0, off = 0) => [xz[0] + nx * off, y, xz[1] + nz * off]

  // Monumental Granite Podium & Plinth (y = 0 to Y0)
  const hPlinth = Y0 * 0.16
  const hPodium = Y0 * 0.72
  const hBelt = Y0 - hPlinth - hPodium

  b.box(0, hPlinth * 0.5, 0, W, hPlinth, D, PLINTH_DK)
  b.box(0, hPlinth + hPodium * 0.5, 0, W * 0.972, hPodium, D * 0.972, STONE_LT)

  // Horizontal banded granite stone courses and dark shadow reveals
  const courseCount = 4
  for (let i = 0; i < courseCount; i++) {
    const cy = hPlinth + (i + 0.5) * (hPodium / courseCount)
    const bandH = (hPodium / courseCount) * 0.18
    const revY = hPlinth + (i + 1) * (hPodium / courseCount) - bandH * 0.5
    b.box(0, cy, 0, W * 0.986, (hPodium / courseCount) * 0.62, D * 0.986, i % 2 === 0 ? STONE_LT : STONE_MD)
    if (i < courseCount - 1) {
      b.box(0, revY, 0, W * 0.978, bandH, D * 0.978, REVEAL_DK)
    }
  }

  // Stepped podium cornice & recessed mechanical transfer belt into glass tower
  b.box(0, hPlinth + hPodium - hBelt * 0.18, 0, W * 0.994, hBelt * 0.36, D * 0.994, STONE_DK)
  b.box(0, hPlinth + hPodium + hBelt * 0.5, 0, W * 0.946, hBelt, D * 0.946, LOUVER_DK)

  // Monumental banking hall entrance portals (North, West, East, South)
  const portalH = hPodium * 0.62
  const portalY = hPlinth + portalH * 0.5
  const portalW_NS = W * 0.56
  const portalW_EW = D * 0.56

  // North & South recessed glazed portals + granite colonnade piers
  for (const sgn of [-1, 1]) {
    const zFace = sgn * (hd * 0.985)
    const zGlow = sgn * (hd * 0.962)
    b.box(0, portalY, zFace, portalW_NS, portalH, S * 0.032, LOBBY_GL)
    b.glow(0, portalY - portalH * 0.08, zGlow, portalW_NS * 0.86, portalH * 0.66, S * 0.012, LOBBY_GLOW)
    b.box(
      0,
      hPlinth + portalH + hPodium * 0.055,
      sgn * (hd * 0.992),
      portalW_NS + S * 0.08,
      hPodium * 0.11,
      S * 0.045,
      STONE_LT
    )
    for (let k = -2; k <= 2; k++) {
      const px = k * (portalW_NS * 0.24)
      b.box(px, portalY, sgn * (hd * 0.992), S * 0.044, portalH, S * 0.044, STONE_MD)
    }
  }

  // West & East recessed glazed portals + granite colonnade piers
  for (const sgn of [-1, 1]) {
    const xFace = sgn * (hw * 0.985)
    const xGlow = sgn * (hw * 0.962)
    b.box(xFace, portalY, 0, S * 0.032, portalH, portalW_EW, LOBBY_GL)
    b.glow(xGlow, portalY - portalH * 0.08, 0, S * 0.012, portalH * 0.66, portalW_EW * 0.86, LOBBY_GLOW)
    b.box(
      sgn * (hw * 0.992),
      hPlinth + portalH + hPodium * 0.055,
      0,
      S * 0.045,
      hPodium * 0.11,
      portalW_EW + S * 0.08,
      STONE_LT
    )
    for (let k = -2; k <= 2; k++) {
      const pz = k * (portalW_EW * 0.24)
      b.box(sgn * (hw * 0.992), portalY, pz, S * 0.044, portalH, S * 0.044, STONE_MD)
    }
  }

  // Four heavy composite corner megacolumn pedestals emerging from podium
  const pierW = S * 0.085
  const cornerSigns = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ]
  for (const [sx, sz] of cornerSigns) {
    b.box(
      sx * (hw - pierW * 0.5),
      Y0 * 0.5,
      sz * (hd - pierW * 0.5),
      pierW,
      Y0,
      pierW,
      sx > 0 || sz > 0 ? STONE_LT : STONE_MD
    )
  }

  // Plan Vertices for the Four Stepped Right-Isosceles Glass Prisms
  const O = [0, 0]
  const NW = [-ghw, -ghd]
  const NE = [ghw, -ghd]
  const SE = [ghw, ghd]
  const SW = [-ghw, ghd]

  // Helper: Horizontal-band subdivided rectangular glass zone (yBot to yTop)
  const addRectGlassZone = (pA, pB, yBot, yTop, cols, bands, palette, seed) => {
    const dy = (yTop - yBot) / bands
    for (let r = 0; r < bands; r++) {
      const ya = yBot + r * dy
      const yb = ya + dy
      for (let c = 0; c < cols; c++) {
        const u0 = c / cols
        const u1 = (c + 1) / cols
        const q0 = lerp2(pA, pB, u0)
        const q1 = lerp2(pA, pB, u1)
        const isSpandrel = r === 0 && seed >= 0
        const idx = (r * 3 + c * 5 + seed) % palette.length
        const col = isSpandrel && r === 0 ? palette[idx] : palette[(idx + (r % 2)) % palette.length]
        b.quad([q0[0], ya, q0[1]], [q1[0], ya, q1[1]], [q1[0], yb, q1[1]], [q0[0], yb, q0[1]], col)
      }
    }
  }

  // Helper: Upright right-triangle glass zone with true horizontal floor bands
  // Low corner pLow at yBot, high corner pHigh rising from yBot to yTop
  const addUprightTriGlass = (pLow, pHigh, yBot, yTop, strips, palette, seed) => {
    const dy = (yTop - yBot) / strips
    for (let r = 0; r < strips; r++) {
      const t0 = r / strips
      const t1 = (r + 1) / strips
      const ya = yBot + r * dy
      const yb = ya + dy
      const slope0 = lerp2(pLow, pHigh, t0)
      const slope1 = lerp2(pLow, pHigh, t1)
      const colMain = palette[(r * 2 + seed) % palette.length]
      const colAlt = palette[(r * 2 + seed + 1) % palette.length]

      if (r === strips - 1) {
        b.tri([slope0[0], ya, slope0[1]], [pHigh[0], ya, pHigh[1]], [pHigh[0], yb, pHigh[1]], colMain)
      } else {
        // Split trapezoid into a crisp triangle at sloped edge + rectangular pane(s) toward high edge
        b.tri([slope0[0], ya, slope0[1]], [slope1[0], ya, slope1[1]], [slope1[0], yb, slope1[1]], colAlt)
        const remCols = Math.max(1, strips - 1 - r)
        for (let c = 0; c < remCols; c++) {
          const a0 = lerp2(slope1, pHigh, c / remCols)
          const a1 = lerp2(slope1, pHigh, (c + 1) / remCols)
          const cc = palette[(r * 3 + c + seed) % palette.length]
          b.quad([a0[0], ya, a0[1]], [a1[0], ya, a1[1]], [a1[0], yb, a1[1]], [a0[0], yb, a0[1]], cc)
        }
      }
    }
  }

  // Helper: Inverted right-triangle glass zone with true horizontal floor bands
  // High horizontal edge pHighA--pHighB at yTop, hanging down to pLow at yBot
  const addInvertedTriGlass = (pLow, pOther, yBot, yTop, strips, palette, seed) => {
    const dy = (yTop - yBot) / strips
    for (let r = 0; r < strips; r++) {
      const t0 = r / strips
      const t1 = (r + 1) / strips
      const ya = yBot + r * dy
      const yb = ya + dy
      const edge0 = lerp2(pLow, pOther, t0)
      const edge1 = lerp2(pLow, pOther, t1)
      const colMain = palette[(r * 2 + seed) % palette.length]
      const colAlt = palette[(r * 2 + seed + 1) % palette.length]

      if (r === 0) {
        b.tri([pLow[0], ya, pLow[1]], [edge1[0], yb, edge1[1]], [pLow[0], yb, pLow[1]], colMain)
      } else {
        b.tri([edge0[0], ya, edge0[1]], [edge1[0], yb, edge1[1]], [edge0[0], yb, edge0[1]], colAlt)
        b.quad([pLow[0], ya, pLow[1]], [edge0[0], ya, edge0[1]], [edge0[0], yb, edge0[1]], [pLow[0], yb, pLow[1]], colMain)
      }
    }
  }

  // Helper: Full rectangular module X-bracing + horizontal girders + dark spandrel fins
  const addModuleTruss = (pA, pB, yBot, yTop, nx, nz, frameCol, mullCol, includeSpandrel) => {
    const fOff = gIn * 0.96
    const mOff = gIn * 0.52
    const a0 = pt(pA, yBot, nx, nz, fOff)
    const b0 = pt(pB, yBot, nx, nz, fOff)
    const a1 = pt(pA, yTop, nx, nz, fOff)
    const b1 = pt(pB, yTop, nx, nz, fOff)
    const yMid = (yBot + yTop) * 0.5

    // Iconic giant diamond/X diagonals
    safeBeam(a0, b1, frameW, frameCol)
    safeBeam(b0, a1, frameW, frameCol)

    // Primary horizontal structural transfer beam at module base & top
    safeBeam(a0, b0, frameW * 0.95, frameCol)
    safeBeam(a1, b1, frameW * 0.95, frameCol)

    // Subtle mid-module horizontal tie across the X-intersection
    safeBeam(pt(pA, yMid, nx, nz, mOff), pt(pB, yMid, nx, nz, mOff), thinW * 1.15, frameCol)

    // Dark recessed mechanical/spandrel reveal strips
    if (includeSpandrel) {
      const yS1 = lerp(yBot, yTop, 0.25)
      const yS3 = lerp(yBot, yTop, 0.75)
      safeBeam(pt(pA, yS1, nx, nz, mOff * 0.85), pt(pB, yS1, nx, nz, mOff * 0.85), mullionW, mullCol)
      safeBeam(pt(pA, yS3, nx, nz, mOff * 0.85), pt(pB, yS3, nx, nz, mOff * 0.85), mullionW, mullCol)
    }
  }

  // Helper: Top sloped triangular bay bracing & mullions
  const addSlopedBayTruss = (pLow, pHigh, yBot, yTop, nx, nz, frameCol, mullCol, cols) => {
    const fOff = gIn * 0.98
    const mOff = gIn * 0.52
    const lowB = pt(pLow, yBot, nx, nz, fOff)
    const highB = pt(pHigh, yBot, nx, nz, fOff)
    const highT = pt(pHigh, yTop, nx, nz, fOff)

    // Perimeter structural frame of the top triangular bay
    safeBeam(lowB, highT, frameW * 1.12, frameCol)
    safeBeam(lowB, highB, frameW * 0.95, frameCol)
    safeBeam(highB, highT, frameW * 1.05, frameCol)

    // Internal triangulated truss brace inside the sloped crown triangle
    const midXZ = lerp2(pLow, pHigh, 0.5)
    const midY = (yBot + yTop) * 0.5
    safeBeam(pt(midXZ, yBot, nx, nz, fOff * 0.9), pt(midXZ, midY, nx, nz, fOff * 0.9), frameW * 0.72, frameCol)
    safeBeam(pt(midXZ, midY, nx, nz, fOff * 0.9), pt(pHigh, yBot, nx, nz, fOff * 0.9), frameW * 0.78, frameCol)
    safeBeam(pt(midXZ, midY, nx, nz, mOff), pt(pHigh, midY, nx, nz, mOff), thinW, frameCol)

    // Secondary vertical curtain-wall mullions clipped to sloped roofline
    for (let c = 1; c < cols; c++) {
      const u = c / cols
      const mxz = lerp2(pLow, pHigh, u)
      const myTop = lerp(yBot, yTop, u)
      safeBeam(pt(mxz, yBot, nx, nz, mOff), pt(mxz, myTop, nx, nz, mOff), mullionW, mullCol)
    }
  }

  // Build the Four Outer Vertical Facades (Glass + Mega-Truss + Mullions)
  const buildOuterFacade = (pLow, pHigh, levels, nx, nz, palette, frameCol, mullCol, seed) => {
    const yMinTop = levels[levels.length - 2]
    const yMaxTop = levels[levels.length - 1]

    // Full rectangular lower modules
    for (let i = 0; i < levels.length - 2; i++) {
      const ya = levels[i]
      const yb = levels[i + 1]
      addRectGlassZone(pLow, pHigh, ya, yb, 4, 3, palette, seed + i * 7)
      addModuleTruss(pLow, pHigh, ya, yb, nx, nz, frameCol, mullCol, true)
    }

    // Continuous vertical curtain-wall mullions up to yMinTop (3 interior bays)
    const mOff = gIn * 0.52
    for (let c = 1; c <= 3; c++) {
      const u = c / 4
      const mxz = lerp2(pLow, pHigh, u)
      const wMul = c === 2 ? thinW * 1.25 : mullionW
      const cMul = c === 2 ? frameCol : mullCol
      safeBeam(pt(mxz, Y0, nx, nz, mOff), pt(mxz, yMinTop, nx, nz, mOff), wMul, cMul)
    }

    // Sloped triangular top bay (yMinTop to yMaxTop)
    addUprightTriGlass(pLow, pHigh, yMinTop, yMaxTop, 3, palette, seed + 19)
    addSlopedBayTruss(pLow, pHigh, yMinTop, yMaxTop, nx, nz, frameCol, mullCol, 4)
  }

  // West Facade (Q1): NW stops at Y1, SW rises to Y2
  buildOuterFacade(NW, SW, [Y0, Y1, Y2], -1, 0, PAL_W, ALU_SHD, MULL_SHD, 1)

  // North Facade (Q2): NW stops at Y2, NE rises to Y3
  buildOuterFacade(NW, NE, [Y0, Y1, Y2, Y3], 0, -1, PAL_N, ALU_MID, MULL_SHD, 3)

  // East Facade (Q3): NE stops at Y3, SE rises to Y4
  buildOuterFacade(NE, SE, [Y0, Y1, Y2, Y3, Y4], 1, 0, PAL_E, ALU_SUN, MULL_SUN, 5)

  // South Facade (Q4 - Tallest): SE stops at Y4, SW rises to Y5
  buildOuterFacade(SE, SW, [Y0, Y1, Y2, Y3, Y4, Y5], 0, 1, PAL_S, ALU_SUN, MULL_SUN, 7)

  // Four Main Outer Corner Megacolumns (crisp architectural edges running full corner heights)
  const cornerSpecs = [
    [NW, Y0, Y2, -1, -1, ALU_MID],
    [NE, Y0, Y3, 1, -1, ALU_MID],
    [SE, Y0, Y4, 1, 1, ALU_SUN],
    [SW, Y0, Y5, -1, 1, ALU_EDGE]
  ]
  for (const [cXZ, yStart, yEnd, sx, sz, col] of cornerSpecs) {
    const cx = cXZ[0] + sx * (gIn * 0.65)
    const cz = cXZ[1] + sz * (gIn * 0.65)
    safeBeam([cx, yStart, cz], [cx, yEnd, cz], frameW * 1.28, col)
  }

  // Central Structural Spine Column at O (exposed above Y2 up to Y5)
  safeBeam([0, Y2, 0], [0, Y5, 0], frameW * 1.32, ALU_EDGE)

  // Four Exposed Interior Diagonal Shear Walls (Crystalline Step-Back Faces)
  const diagLen = Math.hypot(ghw, ghd)
  const invDiag = 1 / diagLen

  // 4a. Wall O--SW (Q4 Tallest Grand Diagonal Facade: Y2 to Y5, 3 full stacked X-modules)
  {
    const nx = -ghd * invDiag
    const nz = -ghw * invDiag
    const diagLevels = [Y2, Y3, Y4, Y5]
    for (let i = 0; i < diagLevels.length - 1; i++) {
      const ya = diagLevels[i]
      const yb = diagLevels[i + 1]
      addRectGlassZone(O, SW, ya, yb, 3, 3, PAL_DIAG_SW, 11 + i * 5)
      addModuleTruss(O, SW, ya, yb, nx, nz, ALU_MID, MULL_SHD, true)
    }
    const mOff = gIn * 0.52
    for (let c = 1; c <= 2; c++) {
      const mxz = lerp2(O, SW, c / 3)
      safeBeam(pt(mxz, Y2, nx, nz, mOff), pt(mxz, Y5, nx, nz, mOff), mullionW, MULL_SHD)
    }
  }

  // 4b. Wall O--NW (Q2 Parallelogram exposed above Q1: bottom O(Y2)--NW(Y1), top O(Y3)--NW(Y2))
  {
    const nx = -ghd * invDiag
    const nz = ghw * invDiag
    addInvertedTriGlass(NW, O, Y1, Y2, 3, PAL_DIAG_NW, 21)
    addUprightTriGlass(NW, O, Y2, Y3, 3, PAL_DIAG_NW, 25)

    const fOff = gIn * 0.96
    const mOff = gIn * 0.52
    const pO2 = pt(O, Y2, nx, nz, fOff)
    const pO3 = pt(O, Y3, nx, nz, fOff)
    const pNW1 = pt(NW, Y1, nx, nz, fOff)
    const pNW2 = pt(NW, Y2, nx, nz, fOff)

    // Parallelogram mega-frame & internal X-triangulation
    safeBeam(pO2, pNW1, frameW, ALU_SHD)
    safeBeam(pO3, pNW2, frameW, ALU_MID)
    safeBeam(pO2, pNW2, frameW * 0.9, ALU_MID)
    safeBeam(pNW1, pNW2, frameW, ALU_SHD)
    safeBeam(pO2, pO3, frameW, ALU_MID)
    safeBeam(pNW1, pO3, frameW * 0.85, ALU_MID)

    // Clipped vertical mullions inside the parallelogram
    for (let c = 1; c <= 2; c++) {
      const u = c / 3
      const mxz = lerp2(NW, O, u)
      const yB = lerp(Y1, Y2, u)
      const yT = lerp(Y2, Y3, u)
      safeBeam(pt(mxz, yB, nx, nz, mOff), pt(mxz, yT, nx, nz, mOff), mullionW, MULL_SHD)
    }
  }

  // 4c. Wall O--NE (Q3 Right-Triangle exposed above Q2: NE(Y3), O(Y3), O(Y4))
  {
    const nx = -ghd * invDiag
    const nz = -ghw * invDiag
    addUprightTriGlass(NE, O, Y3, Y4, 3, PAL_DIAG_NE, 31)
    addSlopedBayTruss(NE, O, Y3, Y4, nx, nz, ALU_MID, MULL_SHD, 3)
  }

  // 4d. Wall O--SE (Q4 Right-Triangle exposed above Q3: SE(Y4), O(Y4), O(Y5))
  {
    const nx = ghd * invDiag
    const nz = -ghw * invDiag
    addUprightTriGlass(SE, O, Y4, Y5, 3, PAL_DIAG_SE, 37)
    addSlopedBayTruss(SE, O, Y4, Y5, nx, nz, ALU_SUN, MULL_SUN, 3)
  }

  // Four Sloped Triangular Glass Skylight Roofs (Faceted Sky Mirror + Aluminum Skylight Grid)
  const buildSkylightRoof = (pO, pHigh, pLow, yHigh, yLow, frameCol, mullCol, seed) => {
    const V0 = [pO[0], yHigh, pO[1]]
    const V1 = [pHigh[0], yHigh, pHigh[1]]
    const V2 = [pLow[0], yLow, pLow[1]]

    const tiers = 4
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers
      const t1 = (i + 1) / tiers
      const a0 = lerp3(V2, V0, t0)
      const b0 = lerp3(V2, V1, t0)
      const a1 = lerp3(V2, V0, t1)
      const b1 = lerp3(V2, V1, t1)

      if (i === 0) {
        b.tri(V2, a1, b1, PAL_ROOF[0])
      } else {
        const segs = i + 1
        for (let s = 0; s < segs; s++) {
          const u0 = s / segs
          const u1 = (s + 1) / segs
          const q00 = lerp3(a0, b0, u0)
          const q10 = lerp3(a0, b0, u1)
          const q11 = lerp3(a1, b1, u1)
          const q01 = lerp3(a1, b1, u0)
          const col = PAL_ROOF[Math.min(PAL_ROOF.length - 1, Math.floor(i + ((s + seed) % 2) * 0.45))]
          b.quad(q00, q10, q11, q01, col)
        }
      }

      // Proud horizontal skylight purlin mullions across each sloped roof tier
      if (i > 0) {
        const lift = gIn * 0.58
        safeBeam([a0[0], a0[1] + lift, a0[2]], [b0[0], b0[1] + lift, b0[2]], thinW * 1.1, mullCol)
      }
    }

    // Radiating skylight glazing bars from low apex to high horizontal ridge
    const liftM = gIn * 0.56
    for (let s = 1; s <= 3; s++) {
      const rPt = lerp3(V0, V1, s / 4)
      const barW = s === 2 ? thinW * 1.45 : mullionW * 1.05
      const barC = s === 2 ? frameCol : mullCol
      safeBeam([V2[0], V2[1] + liftM, V2[2]], [rPt[0], rPt[1] + liftM, rPt[2]], barW, barC)
    }

    // Heavy perimeter skylight aluminum curb / coping frame
    const liftC = gIn * 0.92
    const C0 = [V0[0], V0[1] + liftC, V0[2]]
    const C1 = [V1[0], V1[1] + liftC, V1[2]]
    const C2 = [V2[0], V2[1] + liftC, V2[2]]
    safeBeam(C0, C1, frameW * 1.18, frameCol)
    safeBeam(C1, C2, frameW * 1.12, frameCol)
    safeBeam(C2, C0, frameW * 1.12, frameCol)
  }

  // Q1 (West), Q2 (North), Q3 (East), Q4 (South Crown)
  buildSkylightRoof(O, SW, NW, Y2, Y1, ALU_MID, MULL_SHD, 0)
  buildSkylightRoof(O, NE, NW, Y3, Y2, ALU_EDGE, MULL_SHD, 1)
  buildSkylightRoof(O, SE, NE, Y4, Y3, ALU_SUN, MULL_SUN, 2)
  buildSkylightRoof(O, SW, SE, Y5, Y4, ALU_SUN, MULL_SUN, 3)

  // Crown Ridge Coping, Penthouse Fin & Subtle Architectural Edge Lighting
  // Crown parapet cap along the highest horizontal ridge O--SW at Y5
  const ridgeLift = gIn * 1.45
  const ridgeA = [O[0], Y5 + ridgeLift, O[1]]
  const ridgeB = [SW[0], Y5 + ridgeLift, SW[1]]
  safeBeam(ridgeA, ridgeB, frameW * 1.35, ALU_SUN)

  // Recessed dark crown louver trim right underneath the ridge coping on O--SW
  {
    const nx = -ghd * invDiag
    const nz = -ghw * invDiag
    const crownMid = lerp2(O, SW, 0.5)
    const ridgeYaw = Math.atan2(SW[0] - O[0], SW[1] - O[1])
    const ridgeLen = Math.hypot(SW[0] - O[0], SW[1] - O[1])
    const capH = M * 0.065
    b.box(
      crownMid[0] - nx * (frameW * 0.45),
      Y5 - capH * 0.35,
      crownMid[1] - nz * (frameW * 0.45),
      frameW * 1.4,
      capH,
      ridgeLen * 0.94,
      LOUVER_MD,
      ridgeYaw
    )

    // Subtle crisp ice-white architectural crown & setback edge glow accents
    const glowThick = thinW * 0.72
    b.glow(
      crownMid[0] + nx * (gIn * 1.18),
      Y5 + gIn * 0.95,
      crownMid[1] + nz * (gIn * 1.18),
      glowThick,
      glowThick,
      ridgeLen * 0.96,
      CROWN_GLOW,
      ridgeYaw
    )
  }

  // Crisp subtle luminous linear accents along the three iconic stepped diagonal roof edges
  const addDiagonalGlowAccent = (p0, y0, p1, y1, nx, nz) => {
    const dx = p1[0] - p0[0]
    const dy = y1 - y0
    const dz = p1[1] - p0[1]
    const len = Math.hypot(dx, dy, dz)
    const midX = (p0[0] + p1[0]) * 0.5 + nx * (gIn * 1.15)
    const midY = (y0 + y1) * 0.5 + gIn * 0.95
    const midZ = (p0[1] + p1[1]) * 0.5 + nz * (gIn * 1.15)
    // XYZ rotation: point the local Z axis along the actual sloping roof edge.
    const yaw = Math.atan2(dx, Math.hypot(dy, dz))
    const pitch = Math.atan2(-dy, dz)
    b.glow(midX, midY, midZ, thinW * 0.62, thinW * 0.62, len * 0.94, CROWN_GLOW, yaw, pitch, 0)
  }

  // Crown & upper prism sky-facing diagonal highlights
  addDiagonalGlowAccent(SE, Y4, SW, Y5, 0, 1)
  addDiagonalGlowAccent(NE, Y3, SE, Y4, 1, 0)
  addDiagonalGlowAccent(NW, Y2, NE, Y3, 0, -1)
  addDiagonalGlowAccent(NW, Y1, SW, Y2, -1, 0)

  // Horizontal setback cornice & Sky-Lobby observation accent bands at Y2, Y3, Y4
  const addSetbackGlow = (pA, pB, yLvl, nx, nz) => {
    const mx = (pA[0] + pB[0]) * 0.5 + nx * (gIn * 1.12)
    const mz = (pA[1] + pB[1]) * 0.5 + nz * (gIn * 1.12)
    const len = Math.hypot(pB[0] - pA[0], pB[1] - pA[1])
    const yaw = Math.atan2(pB[0] - pA[0], pB[1] - pA[1])
    b.glow(mx, yLvl, mz, thinW * 0.55, thinW * 0.55, len * 0.92, CROWN_GLOW, yaw)
  }
  addSetbackGlow(O, SW, Y2, -ghd * invDiag, -ghw * invDiag)
  addSetbackGlow(O, NE, Y3, -ghd * invDiag, -ghw * invDiag)
  addSetbackGlow(O, SE, Y4, ghd * invDiag, -ghw * invDiag)

  // Twin Iconic Tapered Tubular Masts (Y5 to exact H = b.h)
  const mastBaseY = Y5 + gIn * 0.85
  const mastTotalH = H - mastBaseY
  const mastPositions = [lerp2(O, SW, 0.14), lerp2(O, SW, 0.86)]
  const mastYaw = Math.atan2(SW[0] - O[0], SW[1] - O[1])

  for (const [mx, mz] of mastPositions) {
    // Structural steel base pedestal & diagonal collar gussets
    const pedH = mastTotalH * 0.085
    const pedW = S * 0.068
    b.box(mx, mastBaseY + pedH * 0.35, mz, pedW, pedH, pedW, ALU_MID, mastYaw)
    b.box(mx, mastBaseY + pedH * 0.82, mz, pedW * 0.78, pedH * 0.28, pedW * 0.78, LOUVER_MD, mastYaw)

    // 4-stage telescopic silver-white tubular spire
    const h1 = mastTotalH * 0.28
    const h2 = mastTotalH * 0.26
    const h3 = mastTotalH * 0.24
    const h4 = mastTotalH * 0.185
    const hTip = mastTotalH - (h1 + h2 + h3 + h4)

    const r0 = S * 0.025
    const r1 = S * 0.019
    const r2 = S * 0.0135
    const r3 = S * 0.0088
    const r4 = S * 0.0048

    let cy = mastBaseY
    b.cylinder(mx, cy + h1 * 0.5, mz, r1, r0, h1, ALU_MID, 8)
    cy += h1

    // Structural flange ring 1 + twin antenna cross-bar
    b.cylinder(mx, cy, mz, r1 * 1.42, r1 * 1.42, mastTotalH * 0.016, ALU_SHD, 8)
    b.box(mx, cy + h2 * 0.16, mz, r1 * 4.4, thinW * 0.7, thinW * 0.7, ALU_SUN, mastYaw)

    b.cylinder(mx, cy + h2 * 0.5, mz, r2, r1, h2, ALU_SUN, 8)
    cy += h2

    // Structural flange ring 2 + upper cross-bar
    b.cylinder(mx, cy, mz, r2 * 1.45, r2 * 1.45, mastTotalH * 0.014, ALU_SHD, 8)
    b.box(mx, cy + h3 * 0.18, mz, r2 * 4.2, thinW * 0.55, thinW * 0.55, ALU_SUN, mastYaw + Math.PI * 0.5)

    b.cylinder(mx, cy + h3 * 0.5, mz, r3, r2, h3, ALU_SUN, 8)
    cy += h3

    // Upper slender needle stage
    b.cylinder(mx, cy, mz, r3 * 1.48, r3 * 1.48, mastTotalH * 0.012, ALU_MID, 8)
    b.cylinder(mx, cy + h4 * 0.5, mz, r4, r3, h4, 0xf2f6fa, 8)
    cy += h4

    // Crimson aviation obstruction beacon flush at top y = H
    const bSize = Math.max(hTip, S * 0.014)
    const beaconH = Math.min(hTip, bSize)
    b.glow(mx, H - beaconH * 0.5, mz, bSize * 0.95, beaconH, bSize * 0.95, BEACON_RED)
  }
}

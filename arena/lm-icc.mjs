export function build(b) {
  const W = b.w * 0.966
  const D = b.d * 0.966
  const H = b.h
  const U = Math.min(W, D)

  const NOTCH_A = 0.76
  const NOTCH_R = 0.85

  const FACES = [
    { nx: 0, nz: 1, tx: 1, tz: 0, span: (sx, sz) => sx, depth: (sx, sz) => sz },
    { nx: 1, nz: 0, tx: 0, tz: -1, span: (sx, sz) => sz, depth: (sx, sz) => sx },
    { nx: 0, nz: -1, tx: -1, tz: 0, span: (sx, sz) => sx, depth: (sx, sz) => sz },
    { nx: -1, nz: 0, tx: 0, tz: 1, span: (sx, sz) => sz, depth: (sx, sz) => sx }
  ]

  const CORNERS = [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1]
  ]

  function shaftScale(t) {
    if (t <= 0.082) return 0.465
    if (t <= 0.93) {
      const k = (t - 0.082) / (0.93 - 0.082)
      return 0.465 - 0.075 * k
    }
    const k = Math.min(1, (t - 0.93) / 0.07)
    return 0.39 - 0.009 * k
  }

  function halfDims(t, mult = 1) {
    const s = shaftScale(t) * mult
    return [W * s, D * s]
  }

  function ringPts(sx, sz, a = NOTCH_A, r = NOTCH_R) {
    const fx = a * sx
    const fz = a * sz
    const rx = r * sx
    const rz = r * sz
    return [
      [-fx, sz],
      [fx, sz],
      [fx, rz],
      [rx, fz],
      [sx, fz],
      [sx, -fz],
      [rx, -fz],
      [fx, -rz],
      [fx, -sz],
      [-fx, -sz],
      [-fx, -rz],
      [-rx, -fz],
      [-sx, -fz],
      [-sx, fz],
      [-rx, fz],
      [-fx, rz]
    ]
  }

  function facePt(f, u, t, outOff = 0, mult = 1) {
    const [sx, sz] = halfDims(t, mult)
    const sp = f.span(sx, sz)
    const dp = f.depth(sx, sz) + outOff
    return [f.nx * dp + f.tx * (u * sp), t * H, f.nz * dp + f.tz * (u * sp)]
  }

  function addFaceQuad(f, u0, u1, t0, t1, outOff, color, mult = 1) {
    const p0 = facePt(f, u0, t0, outOff, mult)
    const p1 = facePt(f, u1, t0, outOff, mult)
    const p2 = facePt(f, u1, t1, outOff, mult)
    const p3 = facePt(f, u0, t1, outOff, mult)
    b.quad(p0, p1, p2, p3, color)
  }

  function addRingTier(t0, t1, mult0, mult1, mainCol, cheekCol, fissureCol, a = NOTCH_A, r = NOTCH_R) {
    const [sx0, sz0] = halfDims(t0, mult0)
    const [sx1, sz1] = halfDims(t1, mult1)
    const r0 = ringPts(sx0, sz0, a, r)
    const r1 = ringPts(sx1, sz1, a, r)
    const y0 = t0 * H
    const y1 = t1 * H
    for (let i = 0; i < 16; i++) {
      const j = (i + 1) & 15
      const m = i & 3
      const col = m === 0 ? mainCol : m === 2 ? fissureCol : cheekCol
      b.quad([r0[i][0], y0, r0[i][1]], [r0[j][0], y0, r0[j][1]], [r1[j][0], y1, r1[j][1]], [r1[i][0], y1, r1[i][1]], col)
    }
  }

  function addRingLedge(t, multOuter, multInner, color, flipUp = true) {
    const [sxO, szO] = halfDims(t, multOuter)
    const [sxI, szI] = halfDims(t, multInner)
    const rO = ringPts(sxO, szO)
    const rI = ringPts(sxI, szI)
    const y = t * H
    for (let i = 0; i < 16; i++) {
      const j = (i + 1) & 15
      if (flipUp) {
        b.quad([rO[i][0], y, rO[i][1]], [rO[j][0], y, rO[j][1]], [rI[j][0], y, rI[j][1]], [rI[i][0], y, rI[i][1]], color)
      } else {
        b.quad([rI[i][0], y, rI[i][1]], [rI[j][0], y, rI[j][1]], [rO[j][0], y, rO[j][1]], [rO[i][0], y, rO[i][1]], color)
      }
    }
  }

  // Podium plinth and recessed dark lobby core (y = 0 to 0.082 * H)
  addRingTier(0.0, 0.018, 0.91, 0.91, 0x2c3742, 0x232d37, 0x1a222b)
  addRingTier(0.018, 0.082, 0.89, 0.9, 0x1e3040, 0x1a2937, 0x14202b)
  addRingLedge(0.082, 1.0, 0.9, 0x455a6d, false)

  // Lobby glazing mullions, warm interior glow bands, and entrance portals
  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    for (let k = -2; k <= 2; k++) {
      const u = k * 0.27
      b.beam(facePt(f, u, 0.014, 0.012 * U, 0.9), facePt(f, u, 0.082, 0.012 * U, 0.9), 0.016 * U, 0x9eb2c2)
    }
    const gPt = facePt(f, 0, 0.044, 0.006 * U, 0.9)
    const [sxG, szG] = halfDims(0.044, 0.9)
    const spanG = f.span(sxG, szG) * 1.24
    const isZ = f.nz !== 0
    b.glow(gPt[0], gPt[1], gPt[2], isZ ? spanG : 0.022 * U, 0.036 * H, isZ ? 0.022 * U : spanG, 0xffdfa8)

    // Sleek dark-steel entrance canopy portal framing
    const pPt = facePt(f, 0, 0.028, 0.048 * U, 0.9)
    const pSpan = f.span(sxG, szG) * 0.72
    const pDepth = 0.095 * U
    b.box(pPt[0], 0.032 * H, pPt[2], isZ ? pSpan : pDepth, 0.007 * H, isZ ? pDepth : pSpan, 0x4e6274)
    for (const side of [-1, 1]) {
      const colPt = facePt(f, side * 0.34, 0.016, 0.072 * U, 0.9)
      b.box(colPt[0], 0.016 * H, colPt[2], 0.028 * U, 0.032 * H, 0.028 * U, 0x3b4c5c)
    }
  }

  // Corner base structural piers anchoring the four corner fissures to y = 0
  for (let ci = 0; ci < 4; ci++) {
    const [cx, cz] = CORNERS[ci]
    const [sx0, sz0] = halfDims(0.04, 0.94)
    b.box(cx * 0.84 * sx0, 0.041 * H, cz * 0.84 * sz0, 0.14 * U, 0.082 * H, 0.14 * U, 0x2c3b4a)
    b.box(cx * 0.88 * sx0, 0.011 * H, cz * 0.88 * sz0, 0.17 * U, 0.022 * H, 0.17 * U, 0x3a4a5a)
  }

  // Main tapered notched-corner shaft with sfumato sky-blue gradient and 4 recessed MEP bands
  const MECH_MULT = 0.952
  const tiers = [
    { t0: 0.082, t1: 0.165, m: 1.0, main: 0x5d7e98, cheek: 0x34495c, fis: 0x1f2d3b },
    { t0: 0.165, t1: 0.25, m: 1.0, main: 0x698ca8, cheek: 0x384e62, fis: 0x21303f },
    { t0: 0.25, t1: 0.275, m: MECH_MULT, main: 0x243444, cheek: 0x1c2936, fis: 0x15202b, mech: true },
    { t0: 0.275, t1: 0.372, m: 1.0, main: 0x7497b4, cheek: 0x3d5469, fis: 0x223242 },
    { t0: 0.372, t1: 0.47, m: 1.0, main: 0x7fa3c0, cheek: 0x41596f, fis: 0x243546 },
    { t0: 0.47, t1: 0.495, m: MECH_MULT, main: 0x243444, cheek: 0x1c2936, fis: 0x15202b, mech: true },
    { t0: 0.495, t1: 0.592, m: 1.0, main: 0x89aecc, cheek: 0x465f76, fis: 0x26384a },
    { t0: 0.592, t1: 0.69, m: 1.0, main: 0x93b8d6, cheek: 0x4b657d, fis: 0x283b4e },
    { t0: 0.69, t1: 0.715, m: MECH_MULT, main: 0x243444, cheek: 0x1c2936, fis: 0x15202b, mech: true },
    { t0: 0.715, t1: 0.796, m: 1.0, main: 0x9ec2df, cheek: 0x506c85, fis: 0x2a3e52 },
    { t0: 0.796, t1: 0.836, m: 1.0, main: 0xa7cbe6, cheek: 0x54718b, fis: 0x2c4156 },
    { t0: 0.836, t1: 0.86, m: MECH_MULT, main: 0x263747, cheek: 0x1e2c3a, fis: 0x16222e, mech: true },
    { t0: 0.86, t1: 0.896, m: 1.0, main: 0xb2d2ea, cheek: 0x5c7a94, fis: 0x2f455a },
    { t0: 0.896, t1: 0.93, m: 1.0, main: 0xbedbf0, cheek: 0x64839e, fis: 0x334a60 }
  ]

  const mechBands = []
  for (let i = 0; i < tiers.length; i++) {
    const tr = tiers[i]
    addRingTier(tr.t0, tr.t1, tr.m, tr.m, tr.main, tr.cheek, tr.fis)
    if (tr.mech) {
      mechBands.push([tr.t0, tr.t1])
      addRingLedge(tr.t0, 1.0, MECH_MULT, 0x6b8398, true)
      addRingLedge(tr.t1, 1.0, MECH_MULT, 0x415669, false)
    }
  }

  // Mechanical band recessed horizontal louver ribs
  for (let mi = 0; mi < mechBands.length; mi++) {
    const [mt0, mt1] = mechBands[mi]
    for (const frac of [0.34, 0.66]) {
      const tm = mt0 + (mt1 - mt0) * frac
      for (let fi = 0; fi < 4; fi++) {
        const f = FACES[fi]
        b.beam(
          facePt(f, -NOTCH_A * 0.98, tm, 0.012 * U, MECH_MULT),
          facePt(f, NOTCH_A * 0.98, tm, 0.012 * U, MECH_MULT),
          0.014 * U,
          0x587187
        )
      }
    }
  }

  // Flared "Dragon's Tail" sweeping glass aprons on all 4 facades (0.020 * H to 0.145 * H)
  const flareTop = 0.146
  const flareMid = 0.074
  const flareBot = 0.02

  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    const [sxB, szB] = halfDims(flareBot, 1.0)
    const baseDepth = f.depth(sxB, szB)
    const maxReach = (f.nz !== 0 ? D : W) * 0.5
    const flareOutBot = Math.max(0.022 * U, maxReach - baseDepth)
    const flareOutMid = flareOutBot * 0.42
    const flareOutTop = 0.008 * U
    const thick = 0.016 * U

    const uTop = 0.76
    const uMid = 0.795
    const uBot = 0.84

    const oTL = facePt(f, -uTop, flareTop, flareOutTop)
    const oTR = facePt(f, uTop, flareTop, flareOutTop)
    const oML = facePt(f, -uMid, flareMid, flareOutMid)
    const oMR = facePt(f, uMid, flareMid, flareOutMid)
    const oBL = facePt(f, -uBot, flareBot, flareOutBot)
    const oBR = facePt(f, uBot, flareBot, flareOutBot)

    const iTL = facePt(f, -uTop, flareTop, flareOutTop - thick)
    const iTR = facePt(f, uTop, flareTop, flareOutTop - thick)
    const iML = facePt(f, -uMid, flareMid, flareOutMid - thick)
    const iMR = facePt(f, uMid, flareMid, flareOutMid - thick)
    const iBL = facePt(f, -uBot, flareBot, flareOutBot - thick)
    const iBR = facePt(f, uBot, flareBot, flareOutBot - thick)

    // Outer reflective angled glass skin
    b.quad(oML, oMR, oTR, oTL, 0x86acc9)
    b.quad(oBL, oBR, oMR, oML, 0x99bdd8)

    // Shaded underside soffit
    b.quad(iTL, iTR, iMR, iML, 0x455f75)
    b.quad(iML, iMR, iBR, iBL, 0x4e6a82)

    // Solid side edge thicknesses
    b.quad(iML, oML, oTL, iTL, 0x738da3)
    b.quad(iBL, oBL, oML, iML, 0x738da3)
    b.quad(oMR, iMR, iTR, oTR, 0x738da3)
    b.quad(oBR, iBR, iMR, oMR, 0x738da3)

    // Bottom horizontal silver fascia lip
    b.beam(oBL, oBR, 0.022 * U, 0xc9d8e4)

    // Structural steel diagonal ribs bracing each flared apron
    for (const frac of [-0.72, -0.24, 0.24, 0.72]) {
      const topRib = facePt(f, frac * uTop, flareTop, flareOutTop + 0.004 * U)
      const midRib = facePt(f, frac * uMid, flareMid, flareOutMid + 0.004 * U)
      const botRib = facePt(f, frac * uBot, flareBot, flareOutBot + 0.004 * U)
      b.beam(topRib, midRib, 0.017 * U, 0xb9cad8)
      b.beam(midRib, botRib, 0.019 * U, 0xc3d3e0)
    }
  }

  // Facade architectural details: central seam, glass bay variation, spandrels, Sky100, vertical fins
  const glassZones = [
    [0.148, 0.248],
    [0.277, 0.468],
    [0.497, 0.688],
    [0.717, 0.8],
    [0.862, 0.928]
  ]

  // Subtle central vertical articulation seam on each facade (offset +0.007 * U)
  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    for (let zi = 0; zi < glassZones.length; zi++) {
      const [z0, z1] = glassZones[zi]
      addFaceQuad(f, -0.048, 0.048, z0, z1, 0.007 * U, 0x3b5368)
    }
  }

  // At the edge of each curtain-wall floor the glazing tilts outward
  // to form a thin reflecting ledge. Align its lip with the window shader.
  for (const f of FACES) {
    for (const [a,c] of glassZones) {
      for (let i=Math.ceil(a*H/.815);i*.815<c*H;++i) {
        const t=i*.815/H
        b.quad(facePt(f,-.755,t-.00055,.002*U),facePt(f,.755,t-.00055,.002*U),
          facePt(f,.755,t+.00023,.009*U),facePt(f,-.755,t+.00023,.009*U),0xa6b7c6)
      }
    }
  }

  // Sky100 Observation Deck crisp panoramic dark-sapphire band (0.802 * H to 0.831 * H)
  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    addFaceQuad(f, -0.755, 0.755, 0.803, 0.83, 0.011 * U, 0x263f54)
    b.beam(facePt(f, -0.76, 0.802, 0.017 * U), facePt(f, 0.76, 0.802, 0.017 * U), 0.018 * U, 0xc6d7e4)
    b.beam(facePt(f, -0.76, 0.831, 0.017 * U), facePt(f, 0.76, 0.831, 0.017 * U), 0.018 * U, 0xc6d7e4)
    for (const su of [-0.52, -0.18, 0.18, 0.52]) {
      addFaceQuad(f, su - 0.016, su + 0.016, 0.803, 0.83, 0.015 * U, 0x90a8bc)
    }
  }

  // Gleaming vertical aluminum curtain-wall fins and corner blade trims (offset +0.020 * U)
  const finPositions = [
    { u: -0.755, w: 0.022 * U, c: 0xd0dee8 },
    { u: -0.38, w: 0.015 * U, c: 0xb4c7d6 },
    { u: -0.062, w: 0.014 * U, c: 0xbccdd9 },
    { u: 0.062, w: 0.014 * U, c: 0xbccdd9 },
    { u: 0.38, w: 0.015 * U, c: 0xb4c7d6 },
    { u: 0.755, w: 0.022 * U, c: 0xd0dee8 }
  ]

  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    for (let k = 0; k < finPositions.length; k++) {
      const fp = finPositions[k]
      b.beam(facePt(f, fp.u, 0.146, 0.004 * U), facePt(f, fp.u, 0.93, 0.004 * U), fp.w*.41, fp.c)
    }
  }

  // Deep vertical corner fissures: structural spine, tie-rungs, and MEP X-bracing
  const tieHeights = [0.13, 0.21, 0.33, 0.42, 0.55, 0.64, 0.76, 0.89]

  for (let ci = 0; ci < 4; ci++) {
    const [cx, cz] = CORNERS[ci]

    // Full-height dark metallic corner spine column inside fissure channel
    const [sxLo, szLo] = halfDims(0.082)
    const [sxHi, szHi] = halfDims(0.935)
    b.beam(
      [cx * 0.825 * sxLo, 0.082 * H, cz * 0.825 * szLo],
      [cx * 0.825 * sxHi, 0.935 * H, cz * 0.825 * szHi],
      0.022 * U,
      0x405568
    )

    // Horizontal structural cross-ties catching sunlight across each deep corner fissure
    for (let ti = 0; ti < tieHeights.length; ti++) {
      const th = tieHeights[ti]
      const [sx, sz] = halfDims(th)
      b.beam([cx * 0.77 * sx, th * H, cz * 0.955 * sz], [cx * 0.955 * sx, th * H, cz * 0.77 * sz], 0.016 * U, 0x7f97ac)
    }

    // Structural X-bracing inside each recessed mechanical band corner slot
    for (let mi = 0; mi < mechBands.length; mi++) {
      const [mt0, mt1] = mechBands[mi]
      const [sx0, sz0] = halfDims(mt0)
      const [sx1, sz1] = halfDims(mt1)
      b.beam([cx * 0.77 * sx0, mt0 * H, cz * 0.94 * sz0], [cx * 0.94 * sx1, mt1 * H, cz * 0.77 * sz1], 0.015 * U, 0x526a80)
      b.beam([cx * 0.94 * sx0, mt0 * H, cz * 0.77 * sz0], [cx * 0.77 * sx1, mt1 * H, cz * 0.94 * sz1], 0.015 * U, 0x526a80)
    }
  }

  // Broad layered top / crown and rooftop architecture (0.928 * H to 1.000 * H)
  // Roof deck slab sealing the shaft at 0.930 * H
  const [sxDeck, szDeck] = halfDims(0.93)
  b.box(0, 0.929 * H, 0, sxDeck * 1.88, 0.006 * H, szDeck * 1.88, 0x354452)

  // Ritz-Carlton crown transition cornice beams & subtle champagne-white accent glows
  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    b.beam(facePt(f, -0.77, 0.93, 0.024 * U), facePt(f, 0.77, 0.93, 0.024 * U), 0.024 * U, 0xd8e4ee)
    const gp = facePt(f, 0, 0.934, 0.021 * U)
    const [sxC, szC] = halfDims(0.934)
    const spanC = f.span(sxC, szC) * 1.46
    const isZ = f.nz !== 0
    b.glow(gp[0], gp[1], gp[2], isZ ? spanC : 0.014 * U, 0.0045 * H, isZ ? 0.014 * U : spanC, 0xffe9c7)
  }

  // Layer 1 of broad crown: 4 monumental shingled outer parapet glass-and-louver screens (0.930 to 0.978)
  const veilThick = 0.048 * U
  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    const uEdge = 0.76
    const oBL = facePt(f, -uEdge, 0.93, 0.0)
    const oBR = facePt(f, uEdge, 0.93, 0.0)
    const oTR = facePt(f, uEdge, 0.978, 0.0)
    const oTL = facePt(f, -uEdge, 0.978, 0.0)

    const iBL = facePt(f, -uEdge, 0.93, -veilThick)
    const iBR = facePt(f, uEdge, 0.93, -veilThick)
    const iTR = facePt(f, uEdge, 0.978, -veilThick)
    const iTL = facePt(f, -uEdge, 0.978, -veilThick)

    // Outer face, inner face, top coping, left/right returns
    b.quad(oBL, oBR, oTR, oTL, 0xb4d1e7)
    b.quad(iBR, iBL, iTL, iTR, 0x5c768d)
    b.quad(oTL, oTR, iTR, iTL, 0xd4e2ec)
    b.quad(iBL, oBL, oTL, iTL, 0x8da6ba)
    b.quad(oBR, iBR, iTR, oTR, 0x8da6ba)

    // Crisp horizontal crown louver rails and sunlit top coping beam
    for (const tc of [0.944, 0.958, 0.971]) {
      b.beam(facePt(f, -uEdge, tc, 0.016 * U), facePt(f, uEdge, tc, 0.016 * U), 0.015 * U, 0xcbe0ee)
    }
    b.beam(facePt(f, -uEdge, 0.978, 0.008 * U), facePt(f, uEdge, 0.978, 0.008 * U), 0.024 * U, 0xe0ebf3)

    // Vertical crown louver fins framing the broad layered top
    for (const vu of [-0.75, -0.25, 0.25, 0.75]) {
      b.beam(facePt(f, vu, 0.93, 0.018 * U), facePt(f, vu, 0.978, 0.018 * U), 0.018 * U, 0xd6e3ed)
    }
  }

  // Corner fissure upper luminous ice-cyan uplight strips inside the open crown notches
  for (let ci = 0; ci < 4; ci++) {
    const [cx, cz] = CORNERS[ci]
    const [sxU, szU] = halfDims(0.958)
    b.glow(cx * 0.82 * sxU, 0.958 * H, cz * 0.82 * szU, 0.022 * U, 0.042 * H, 0.022 * U, 0x9ce2ff)
  }

  // Layer 2 of broad crown: stepped inset upper crown veil (0.972 * H to 0.994 * H)
  addRingTier(0.972, 0.994, 0.905, 0.895, 0xc3dcef, 0x6f8ba3, 0x3b5368, 0.78, 0.87)

  for (let fi = 0; fi < 4; fi++) {
    const f = FACES[fi]
    b.beam(facePt(f, -0.77, 0.994, 0.006 * U, 0.895), facePt(f, 0.77, 0.994, 0.006 * U, 0.895), 0.02 * U, 0xe4eef5)
    const gp2 = facePt(f, 0, 0.986, 0.012 * U, 0.898)
    const [sxL2, szL2] = halfDims(0.986, 0.898)
    const spanL2 = f.span(sxL2, szL2) * 1.48
    const isZ = f.nz !== 0
    b.glow(gp2[0], gp2[1], gp2[2], isZ ? spanL2 : 0.014 * U, 0.004 * H, isZ ? 0.014 * U : spanL2, 0xe2f5ff)
  }

  // Layer 3: recessed inner mechanical crown core, sky-frame rim reaching exact b.h, and rooftop equipment
  const [sxIn, szIn] = halfDims(0.98, 0.72)
  b.box(0, 0.96 * H, 0, sxIn * 2.0, 0.058 * H, szIn * 2.0, 0x2a3c4c)
  b.box(0, 0.99 * H, 0, sxIn * 1.88, 0.005 * H, szIn * 1.88, 0x3f5060)
  // Twin inset air wells and the surrounding green maintenance apron,
  // arranged to match the surveyed roof plan.
  const fxR = sxIn * 1.02
  const fzR = szIn * 1.02
  const deck = H-.74
  b.box(0,deck,0,5.98,.202,4.29,0x456e70)
  for (const s of [-1,1]) {
    const x = 1.48*s
    b.box(x,deck+.146,0,1.94,.09,2.27,0xc8c8b9)
    b.box(x,deck+.201,0,1.61,.026,1.95,0x27353c)
    for (let i=-5;i<=5;++i) {
      b.box(x,deck+.243,i*.166,1.61,.025,.026,0x53646b)
    }
    // Pairs of service rails and vent housings surround the wells.
    b.box(0,deck+.21,s*2.06,5.89,.19,.105,0x95aeab)
    b.box(0,deck+.251,s*3.32,6.9,.14,.13,0x9fabb1)
    b.box(s*3.45,deck+.251,0,.13,.14,6.67,0x9fabb1)
    for (let n=-2;n<=2;++n) {
      b.box(n*.995,deck+.136,s*1.58,.942,.068,.544,0x293f4c)
    }
    for (const t of [-1,1]) {
      const z=t*2.71
      b.box(x,deck+.119,z,1.19,.214,.922,0x929d9f)
      b.cylinder(x,deck+.255,z,.39,.403,.065,0x374552,12)
      b.box(s*3.118,deck+.096,t*1.05,.42,.168,1.93,0x606d78)
    }
  }
  b.box(0,deck+.222,0,.73,.264,.913,0x788b91)
  b.box(0,deck+.388,0,.58,.078,.74,0xc5cac8)
  b.box(0,deck+.595,0,.069,.272,.069,0xa8a99e)

  // Subtle corner aviation marker beacons crowning at exact y = b.h
  for (let ci = 0; ci < 4; ci++) {
    const [cx, cz] = CORNERS[ci]
    b.glow(cx * fxR, 0.998 * H, cz * fzR, 0.016 * U, 0.004 * H, 0.016 * U, 0xff6c54)
  }
}

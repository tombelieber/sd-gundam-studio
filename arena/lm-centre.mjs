export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const S = Math.min(W, D)
  const Q45 = Math.PI / 4
  const SQ12 = Math.SQRT1_2
  const EPS = H * 0.00055

  const C = {
    stoneMid: 0x8e9aa6,
    stoneLit: 0xc2ccd6,
    lobbyGlass: 0x162e47,
    glassDeep: 0x224b74,
    glassLowA: 0x316694,
    glassLowB: 0x3b74a4,
    glassMidA: 0x4581b3,
    glassMidB: 0x518fc2,
    glassHighA: 0x5d9ccf,
    glassHighB: 0x6baddc,
    glintBright: 0x7dbbe6,
    glintMid: 0x5696c9,
    glintCool: 0x295682,
    spandrel: 0x17304a,
    louver: 0x152536,
    roofDark: 0x2b3a4a,
    silverBright: 0xe2eaf2,
    silverLit: 0xd1dce7,
    silverMid: 0xb1c0cf,
    silverShade: 0x8497ab,
    steelDark: 0x4b5f73,
    glowCyan: 0x8ce2ff,
    glowIce: 0xb8f0ff,
    glowWhite: 0xdff6ff,
    glowLobby: 0xd6e8f5
  }

  function starBox(yBot, yTop, sz, colA, colB = colA) {
    const h = yTop - yBot
    const yc = (yBot + yTop) * 0.5
    b.box(0, yc, 0, sz, h, sz, colA, 0)
    const hB = Math.max(EPS * 0.5, h - EPS * 2)
    b.box(0, yc, 0, sz, hB, sz, colB, Q45)
  }

  function starGlow(yBot, yTop, sz, col) {
    const h = yTop - yBot
    const yc = (yBot + yTop) * 0.5
    b.glow(0, yc, 0, sz, h, sz, col, 0)
    const hB = Math.max(EPS * 0.4, h - EPS * 1.4)
    b.glow(0, yc, 0, sz, hB, sz, col, Q45)
  }

  function shoulderQuads(yBot, yTop, rBot, twBot, rTop, twTop, col) {
    for (let k = 0; k < 8; k++) {
      const a = k * Q45
      const nx = Math.sin(a)
      const nz = Math.cos(a)
      const tx = Math.cos(a)
      const tz = -Math.sin(a)
      b.quad(
        [nx * rBot - tx * twBot, yBot, nz * rBot - tz * twBot],
        [nx * rBot + tx * twBot, yBot, nz * rBot + tz * twBot],
        [nx * rTop + tx * twTop, yTop, nz * rTop + tz * twTop],
        [nx * rTop - tx * twTop, yTop, nz * rTop - tz * twTop],
        col
      )
    }
  }

  function addChamferFins(yBot, yTop, sz, finW, finD, col) {
    const h = yTop - yBot
    const yc = (yBot + yTop) * 0.5
    const r = sz * SQ12 - finD * 0.22
    for (let k = 0; k < 8; k++) {
      const a = k * Q45
      b.box(Math.sin(a) * r, yc, Math.cos(a) * r, finW, h, finD, col, a)
    }
  }

  function addWingMullions(yBot, yTop, sz, mulW, mulD, col, bothSides) {
    const h = yTop - yBot
    const yc = (yBot + yTop) * 0.5
    const rad = sz * 0.5 + mulD * 0.34
    const u = sz * 0.352
    for (let k = 0; k < 8; k++) {
      const a = k * Q45
      const nx = Math.sin(a)
      const nz = Math.cos(a)
      const tx = Math.cos(a)
      const tz = -Math.sin(a)
      b.box(nx * rad + tx * u, yc, nz * rad + tz * u, mulW, h, mulD, col, a)
      if (bothSides) {
        b.box(nx * rad - tx * u, yc, nz * rad - tz * u, mulW, h, mulD, col, a)
      }
    }
  }

  function addShimmerPanels(yBot, yTop, sz, seed, cols) {
    const span = yTop - yBot
    const panelW = sz * 0.205
    const panelD = S * 0.008
    const rad = sz * 0.5 + panelD * 0.26
    const u = sz * 0.352
    for (let k = 0; k < 8; k++) {
      const a = k * Q45
      const nx = Math.sin(a)
      const nz = Math.cos(a)
      const tx = Math.cos(a)
      const tz = -Math.sin(a)
      const side = ((k + seed) & 1) === 0 ? 1 : -1
      const f0 = 0.08 + ((k * 3 + seed) % 4) * 0.14
      const f1 = Math.min(0.93, f0 + 0.34 + ((k + seed) % 3) * 0.08)
      const py0 = yBot + span * f0
      const py1 = yBot + span * f1
      const col = cols[(k + seed) % cols.length]
      b.box(nx * rad + tx * u * side, (py0 + py1) * 0.5, nz * rad + tz * u * side, panelW, py1 - py0, panelD, col, a)
    }
  }

  function addSpandrels(yBot, yTop, sz, count) {
    const spH = H * 0.0044
    const spSz = sz + S * 0.022
    for (let i = 1; i <= count; i++) {
      const yc = yBot + ((yTop - yBot) * i) / (count + 1)
      starBox(yc - spH * 0.5, yc + spH * 0.5, spSz, C.spandrel, C.spandrel)
    }
  }

  function addRefugeBand(yBot, yTop, sz) {
    const sillH = (yTop - yBot) * 0.16
    const coreBot = yBot + sillH
    const coreTop = yTop - sillH
    starBox(yBot, coreBot, sz + S * 0.034, C.silverLit, C.silverMid)
    starBox(coreBot, coreTop, sz * 0.968, C.louver, C.louver)
    starBox(coreTop, yTop, sz + S * 0.034, C.silverBright, C.silverLit)
    const ribW = S * 0.032
    const ribD = S * 0.028
    const r = sz * SQ12 - S * 0.012
    const yc = (coreBot + coreTop) * 0.5
    const rh = coreTop - coreBot
    for (let k = 0; k < 8; k++) {
      const a = k * Q45
      b.box(Math.sin(a) * r, yc, Math.cos(a) * r, ribW, rh, ribD, C.steelDark, a)
    }
  }

  // Podium
  const podH = H * 0.088
  const podW = W * 0.94
  const podD = D * 0.94
  const podDiag = S * 0.684

  b.box(0, podH * 0.48, 0, podW * 0.88, podH * 0.96, podD * 0.88, C.lobbyGlass, 0)
  b.box(0, podH * 0.47, 0, podDiag * 0.9, podH * 0.92, podDiag * 0.9, C.glassDeep, Q45)

  const midBandY = podH * 0.52
  const midBandH = podH * 0.085
  b.box(0, midBandY, 0, podW * 0.97, midBandH, podD * 0.97, C.silverMid, 0)
  b.box(0, midBandY, 0, podDiag * 1.01, midBandH - EPS * 2, podDiag * 1.01, C.silverShade, Q45)

  const cornBot = podH * 0.86
  const cornTop = podH
  b.box(0, (cornBot + cornTop) * 0.5, 0, podW, cornTop - cornBot, podD, C.stoneLit, 0)
  b.box(0, (cornBot + cornTop) * 0.5, 0, podDiag * 1.03, cornTop - cornBot - EPS * 2, podDiag * 1.03, C.silverLit, Q45)

  // Podium colonnade piers along 4 sides (16 piers)
  const pierH = cornBot
  const pierW = S * 0.044
  const pierD = S * 0.052
  const offsets = [-0.36, -0.14, 0.14, 0.36]
  for (let i = 0; i < 4; i++) {
    const f = offsets[i]
    b.box(podW * f, pierH * 0.5, podD * 0.47, pierW, pierH, pierD, C.stoneLit, 0)
    b.box(podW * f, pierH * 0.5, -podD * 0.47, pierW, pierH, pierD, C.stoneLit, 0)
    b.box(podW * 0.47, pierH * 0.5, podD * f, pierD, pierH, pierW, C.stoneMid, 0)
    b.box(-podW * 0.47, pierH * 0.5, podD * f, pierD, pierH, pierW, C.stoneMid, 0)
  }

  // Podium chamfered corner structural piers + steel lobby diagonal bracing
  const cpx = podW * 0.455
  const cpz = podD * 0.455
  const signs = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1]
  ]
  for (let i = 0; i < 4; i++) {
    const [sx, sz] = signs[i]
    const ang = Math.atan2(sx, sz)
    b.box(sx * cpx, pierH * 0.5, sz * cpz, S * 0.085, pierH, S * 0.055, C.silverLit, ang)
    b.beam(
      [sx * podW * 0.36, pierH * 0.04, sz * podD * 0.455],
      [sx * podW * 0.455, pierH * 0.84, sz * podD * 0.36],
      S * 0.016,
      C.silverBright
    )
    b.beam(
      [sx * podW * 0.455, pierH * 0.04, sz * podD * 0.36],
      [sx * podW * 0.36, pierH * 0.84, sz * podD * 0.455],
      S * 0.016,
      C.silverMid
    )
  }

  // North & South grand entrance canopies + subtle lobby glow
  const canY = podH * 0.42
  const canW = podW * 0.3
  const canD = S * 0.07
  const canH = podH * 0.065
  for (let s = -1; s <= 1; s += 2) {
    const zBase = s * podD * 0.46
    const zTip = s * (podD * 0.46 + canD * 0.92)
    b.box(0, canY, zBase + s * canD * 0.44, canW, canH, canD, C.silverBright, 0)
    b.box(0, canY - canH * 0.65, zBase + s * canD * 0.46, canW * 0.96, canH * 0.5, canD * 0.92, C.glassMidA, 0)
    b.glow(0, canY - canH * 1.6, s * podD * 0.445, canW * 0.72, canH * 0.9, S * 0.016, C.glowLobby, 0)
    b.beam([-canW * 0.38, podH * 0.78, zBase], [-canW * 0.38, canY + canH * 0.4, zTip], S * 0.013, C.silverLit)
    b.beam([canW * 0.38, podH * 0.78, zBase], [canW * 0.38, canY + canH * 0.4, zTip], S * 0.013, C.silverLit)
  }

  // Podium roof terrace parapets and skylights
  const terY = podH
  const parH = H * 0.008
  b.box(0, terY + parH * 0.5, podD * 0.48, podW * 0.92, parH, S * 0.022, C.silverMid, 0)
  b.box(0, terY + parH * 0.5, -podD * 0.48, podW * 0.92, parH, S * 0.022, C.silverMid, 0)
  b.box(podW * 0.48, terY + parH * 0.5, 0, S * 0.022, parH, podD * 0.92, C.silverShade, 0)
  b.box(-podW * 0.48, terY + parH * 0.5, 0, S * 0.022, parH, podD * 0.92, C.silverShade, 0)
  for (let i = 0; i < 4; i++) {
    const [sx, sz] = signs[i]
    b.box(sx * podW * 0.34, terY + H * 0.006, sz * podD * 0.34, S * 0.12, H * 0.012, S * 0.09, C.glassMidB, 0)
  }

  // Lower Tower Shaft — Tier 1 (0.088H to 0.486H)
  const sz1 = S * 0.672
  const t1Bot = podH
  const r1Bot = H * 0.274
  const r1Top = H * 0.298
  const t1Top = H * 0.486

  starBox(t1Bot, r1Bot, sz1, C.glassLowA, C.glassLowB)
  addSpandrels(t1Bot, r1Bot, sz1, 5)
  addShimmerPanels(t1Bot, r1Bot, sz1, 0, [C.glintMid, C.glintCool, C.glassMidB])

  addRefugeBand(r1Bot, r1Top, sz1)

  starBox(r1Top, t1Top, sz1, C.glassMidA, C.glassMidB)
  addSpandrels(r1Top, t1Top, sz1, 6)
  addShimmerPanels(r1Top, t1Top, sz1, 3, [C.glintBright, C.glintMid, C.glintCool])

  addChamferFins(t1Bot, t1Top, sz1, S * 0.054, S * 0.036, C.silverLit)
  addWingMullions(t1Bot, t1Top, sz1, S * 0.018, S * 0.022, C.silverMid, true)

  // Tier 1 setback parapet, roof deck, luminous band & sloped chamfer shoulders
  const sz2 = S * 0.562
  const cap1H = H * 0.009
  starBox(t1Top - cap1H * 1.9, t1Top - cap1H, sz1 + S * 0.038, C.silverBright, C.silverLit)
  starGlow(t1Top - cap1H, t1Top - cap1H * 0.45, sz1 + S * 0.035, C.glowCyan)
  starBox(t1Top - cap1H * 0.45, t1Top + H * 0.002, sz1 + S * 0.014, C.roofDark, C.roofDark)
  shoulderQuads(
    t1Top,
    t1Top + H * 0.014,
    sz1 * SQ12 + S * 0.006,
    S * 0.028,
    sz2 * SQ12 + S * 0.008,
    S * 0.025,
    C.silverBright
  )

  // Mid-Upper Tower Shaft — Tier 2 (0.486H to 0.656H)
  const t2Bot = t1Top
  const r2Bot = H * 0.556
  const r2Top = H * 0.578
  const t2Top = H * 0.656

  starBox(t2Bot, r2Bot, sz2, C.glassMidB, C.glassMidA)
  addSpandrels(t2Bot, r2Bot, sz2, 2)
  addShimmerPanels(t2Bot, r2Bot, sz2, 5, [C.glintBright, C.glintCool, C.glintMid])

  addRefugeBand(r2Bot, r2Top, sz2)

  starBox(r2Top, t2Top, sz2, C.glassHighA, C.glassMidB)
  addSpandrels(r2Top, t2Top, sz2, 3)
  addShimmerPanels(r2Top, t2Top, sz2, 2, [C.glintBright, C.glassHighB, C.glintCool])

  addChamferFins(t2Bot, t2Top, sz2, S * 0.048, S * 0.034, C.silverBright)
  addWingMullions(t2Bot, t2Top, sz2, S * 0.017, S * 0.02, C.silverLit, true)

  // Tier 2 setback parapet, luminous accent & sloped shoulders
  const sz3 = S * 0.456
  const cap2H = H * 0.0085
  starBox(t2Top - cap2H * 1.85, t2Top - cap2H, sz2 + S * 0.036, C.silverBright, C.silverLit)
  starGlow(t2Top - cap2H, t2Top - cap2H * 0.42, sz2 + S * 0.034, C.glowIce)
  starBox(t2Top - cap2H * 0.42, t2Top + H * 0.002, sz2 + S * 0.012, C.roofDark, C.roofDark)
  shoulderQuads(
    t2Top,
    t2Top + H * 0.013,
    sz2 * SQ12 + S * 0.006,
    S * 0.026,
    sz3 * SQ12 + S * 0.007,
    S * 0.022,
    C.silverBright
  )

  // Upper Tower Shaft — Tier 3 (0.656H to 0.768H)
  const t3Bot = t2Top
  const m3Bot = H * 0.742
  const t3Top = H * 0.768

  starBox(t3Bot, m3Bot, sz3, C.glassHighA, C.glassHighB)
  addSpandrels(t3Bot, m3Bot, sz3, 3)
  addShimmerPanels(t3Bot, m3Bot, sz3, 1, [C.glintBright, C.glintMid, C.glassDeep])
  addChamferFins(t3Bot, m3Bot, sz3, S * 0.044, S * 0.032, C.silverBright)
  addWingMullions(t3Bot, m3Bot, sz3, S * 0.015, S * 0.019, C.silverLit, false)

  // Upper Mechanical / Crown Transfer Band with Diagonal Steel Bracing (0.742H to 0.768H)
  const trBelt = H * 0.0045
  starBox(m3Bot, m3Bot + trBelt, sz3 + S * 0.034, C.silverLit, C.silverMid)
  starBox(m3Bot + trBelt, t3Top - trBelt * 1.8, sz3 * 0.94, C.louver, C.louver)
  starGlow(t3Top - trBelt * 1.8, t3Top - trBelt * 1.0, sz3 + S * 0.038, C.glowCyan)
  starBox(t3Top - trBelt * 1.0, t3Top, sz3 + S * 0.044, C.silverBright, C.silverLit)

  const rBr3 = sz3 * SQ12 - S * 0.006
  for (let k = 0; k < 8; k++) {
    const a0 = k * Q45
    const a1 = (k + 1) * Q45
    const midA = a0 + Q45 * 0.5
    const rMid = sz3 * 0.52
    b.beam(
      [Math.sin(a0) * rBr3, m3Bot + trBelt, Math.cos(a0) * rBr3],
      [Math.sin(midA) * rMid, t3Top - trBelt * 1.8, Math.cos(midA) * rMid],
      S * 0.013,
      C.silverLit
    )
    b.beam(
      [Math.sin(a1) * rBr3, m3Bot + trBelt, Math.cos(a1) * rBr3],
      [Math.sin(midA) * rMid, t3Top - trBelt * 1.8, Math.cos(midA) * rMid],
      S * 0.013,
      C.silverMid
    )
  }

  // Stepped Pyramidal Glass & Silver Crown (0.768H to 0.868H)
  const szC1 = S * 0.352
  const c1Bot = t3Top
  const c1Top = H * 0.806

  shoulderQuads(
    t3Top,
    t3Top + H * 0.011,
    sz3 * SQ12 + S * 0.01,
    S * 0.024,
    szC1 * SQ12 + S * 0.008,
    S * 0.021,
    C.silverBright
  )
  starBox(c1Bot, c1Top - H * 0.006, szC1, C.glassDeep, C.glassMidB)
  addChamferFins(c1Bot, c1Top - H * 0.004, szC1, S * 0.038, S * 0.028, C.silverBright)
  starGlow(c1Top - H * 0.006, c1Top - H * 0.0025, szC1 + S * 0.032, C.glowCyan)
  starBox(c1Top - H * 0.0025, c1Top, szC1 + S * 0.036, C.silverBright, C.silverLit)

  // Inlaid vertical luminous corner strips & diagonal bracing on Crown Step 1
  const rC1Glow = szC1 * SQ12 + S * 0.014
  const rC1Br = szC1 * SQ12 + S * 0.004
  const szC2 = S * 0.244
  const rC2Br = szC2 * SQ12 + S * 0.004
  for (let k = 0; k < 8; k++) {
    const a = k * Q45
    const nx = Math.sin(a)
    const nz = Math.cos(a)
    b.glow(
      nx * rC1Glow,
      (c1Bot + c1Top - H * 0.006) * 0.5,
      nz * rC1Glow,
      S * 0.012,
      c1Top - c1Bot - H * 0.008,
      S * 0.008,
      C.glowIce,
      a
    )
    const aNext = (k + 1) * Q45
    b.beam(
      [nx * rC1Br, c1Bot + H * 0.002, nz * rC1Br],
      [Math.sin(aNext) * rC2Br, c1Top - H * 0.002, Math.cos(aNext) * rC2Br],
      S * 0.012,
      C.silverLit
    )
  }

  // Crown Step 2 (0.806H to 0.839H)
  const c2Bot = c1Top
  const c2Top = H * 0.839

  shoulderQuads(
    c1Top,
    c1Top + H * 0.009,
    szC1 * SQ12 + S * 0.008,
    S * 0.02,
    szC2 * SQ12 + S * 0.006,
    S * 0.017,
    C.silverBright
  )
  starBox(c2Bot, c2Top - H * 0.0055, szC2, C.glassMidB, C.glassHighB)
  addChamferFins(c2Bot, c2Top - H * 0.003, szC2, S * 0.032, S * 0.024, C.silverBright)
  starGlow(c2Top - H * 0.0055, c2Top - H * 0.0022, szC2 + S * 0.026, C.glowIce)
  starBox(c2Top - H * 0.0022, c2Top, szC2 + S * 0.03, C.silverBright, C.silverLit)

  const szC3 = S * 0.146
  const rC2Glow = szC2 * SQ12 + S * 0.012
  const rC3Br = szC3 * SQ12 + S * 0.002
  for (let k = 0; k < 8; k++) {
    const a = k * Q45
    const nx = Math.sin(a)
    const nz = Math.cos(a)
    b.glow(
      nx * rC2Glow,
      (c2Bot + c2Top - H * 0.0055) * 0.5,
      nz * rC2Glow,
      S * 0.01,
      c2Top - c2Bot - H * 0.007,
      S * 0.007,
      C.glowWhite,
      a
    )
    b.beam(
      [nx * rC2Br, c2Bot + H * 0.002, nz * rC2Br],
      [nx * rC3Br, c2Top + H * 0.002, nz * rC3Br],
      S * 0.012,
      C.silverBright
    )
  }

  // Crown Step 3 / Spire Pedestal Lantern (0.839H to 0.868H)
  const c3Bot = c2Top
  const c3Top = H * 0.868

  shoulderQuads(
    c2Top,
    c2Top + H * 0.008,
    szC2 * SQ12 + S * 0.006,
    S * 0.017,
    szC3 * SQ12 + S * 0.005,
    S * 0.014,
    C.silverBright
  )
  b.cylinder(0, (c3Bot + c3Top) * 0.5, 0, szC3 * 0.54, szC3 * 0.62, c3Top - c3Bot, C.glassDeep, 8, Q45 * 0.5)
  addChamferFins(c3Bot, c3Top - H * 0.002, szC3, S * 0.024, S * 0.02, C.silverBright)
  starGlow(c3Top - H * 0.0045, c3Top - H * 0.0018, szC3 + S * 0.018, C.glowWhite)
  starBox(c3Top - H * 0.0018, c3Top, szC3 + S * 0.022, C.silverBright, C.silverLit)

  // Sloped metallic octagonal pyramid cap into spire base
  const capApexY = H * 0.878
  const capBaseR = szC3 * SQ12 + S * 0.004
  for (let k = 0; k < 8; k++) {
    const a0 = k * Q45
    const a1 = (k + 1) * Q45
    b.tri(
      [Math.sin(a0) * capBaseR, c3Top, Math.cos(a0) * capBaseR],
      [Math.sin(a1) * capBaseR, c3Top, Math.cos(a1) * capBaseR],
      [0, capApexY, 0],
      k % 2 === 0 ? C.silverBright : C.silverLit
    )
  }

  // Iconic Tapering Silver Spire (0.868H to 1.000H)
  const spBot = c3Top
  const spMid = H * 0.938
  const spMastTop = H * 0.988

  // Lower tapering core
  b.cylinder(0, (spBot + spMid) * 0.5, 0, S * 0.024, S * 0.052, spMid - spBot, C.silverMid, 8, 0)

  // 8 sculptural tapering silver lattice ribs + diagonal truss bracing
  const rRibBot = szC3 * SQ12 - S * 0.004
  const rRibTop = S * 0.028
  const spTrussY = H * 0.904
  const rRibMid = (rRibBot + rRibTop) * 0.5
  for (let k = 0; k < 8; k++) {
    const a0 = k * Q45
    const a1 = (k + 1) * Q45
    b.beam(
      [Math.sin(a0) * rRibBot, spBot - H * 0.002, Math.cos(a0) * rRibBot],
      [Math.sin(a0) * rRibTop, spMid, Math.cos(a0) * rRibTop],
      S * 0.011,
      C.silverBright
    )
    b.beam(
      [Math.sin(a0) * rRibBot * 0.86, spBot + H * 0.012, Math.cos(a0) * rRibBot * 0.86],
      [Math.sin(a1) * rRibMid, spTrussY, Math.cos(a1) * rRibMid],
      S * 0.0075,
      C.silverLit
    )
  }

  // Structural silver collar rings along lower spire
  b.cylinder(0, H * 0.888, 0, S * 0.072, S * 0.076, H * 0.0045, C.silverBright, 8, 0)
  b.cylinder(0, H * 0.914, 0, S * 0.052, S * 0.056, H * 0.0042, C.silverBright, 8, 0)
  b.cylinder(0, spMid, 0, S * 0.036, S * 0.04, H * 0.0055, C.silverBright, 8, 0)

  // Subtle luminous spire collar accents
  b.glow(0, H * 0.892, 0, S * 0.125, H * 0.0028, S * 0.014, C.glowIce, 0)
  b.glow(0, H * 0.892, 0, S * 0.014, H * 0.0028, S * 0.125, C.glowIce, 0)
  b.glow(0, H * 0.918, 0, S * 0.092, H * 0.0026, S * 0.012, C.glowWhite, 0)
  b.glow(0, H * 0.918, 0, S * 0.012, H * 0.0026, S * 0.092, C.glowWhite, 0)

  // Upper tapering silver mast + cruciform architectural fin blades
  b.cylinder(0, (spMid + spMastTop) * 0.5, 0, S * 0.009, S * 0.023, spMastTop - spMid, C.silverBright, 8, 0)
  b.box(0, (spMid + spMastTop) * 0.5, 0, S * 0.038, (spMastTop - spMid) * 0.72, S * 0.007, C.silverLit, 0)
  b.box(0, (spMid + spMastTop) * 0.5, 0, S * 0.007, (spMastTop - spMid) * 0.72, S * 0.038, C.silverLit, 0)
  b.cylinder(0, H * 0.964, 0, S * 0.024, S * 0.026, H * 0.0038, C.silverBright, 8, 0)

  // Pinnacle needle reaching exact b.h + crisp luminous beacon
  b.glow(0, spMastTop - H * 0.002, 0, S * 0.018, H * 0.004, S * 0.018, C.glowWhite, 0)
  b.cylinder(0, (spMastTop + H) * 0.5, 0, S * 0.0022, S * 0.0085, H - spMastTop, C.silverBright, 6, 0)
}

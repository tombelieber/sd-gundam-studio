export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const hw = W * 0.5
  const hd = D * 0.5
  const eps = Math.max(0.022, Math.min(W, D, H) * 0.0025)

  const C_ROOF_PEAK = 0xf0f5fa
  const C_ROOF_SUN = 0xe2eaf2
  const C_ROOF_MID = 0xd0dce8
  const C_ROOF_SLOPE = 0xbdcbd9
  const C_ROOF_SHADE = 0xa7b7c7
  const C_ROOF_FASCIA = 0xf5f8fc
  const C_ROOF_SIDE = 0xc9d5e2
  const C_ROOF_RIB = 0xf8fbfe
  const C_SOFFIT = 0x5f7285
  const C_SOFFIT_DEEP = 0x4b5c6e

  const C_GLASS_DARK = 0x163248
  const C_GLASS_MID = 0x1e4461
  const C_GLASS_SUN = 0x2a5c80
  const C_GLASS_GLINT = 0x3a7299
  const C_SPANDREL = 0x102232
  const C_BACKING = 0x0d1b28

  const C_STEEL_LT = 0xdbe3ec
  const C_STEEL_MD = 0x9aa8b8
  const C_STEEL_DK = 0x3b4958
  const C_LOUVER = 0x2b3642

  const C_GRANITE_LT = 0xc9c3b8
  const C_GRANITE_MD = 0xb1aba0
  const C_GRANITE_DK = 0x858588
  const C_SEAWALL_LO = 0x676b72
  const C_PROMENADE = 0xc2bcb1

  const C_GOLD_HI = 0xf7d26a
  const C_GOLD_MD = 0xe3b13c
  const C_GOLD_DK = 0xbf8c24
  const C_PLINTH_RED = 0x4e252a
  const C_FLAG_RED = 0xc92a35

  const C_GLOW_WARM = 0xffdda3
  const C_GLOW_AMBER = 0xffcb7d
  const C_GLOW_COOL = 0xcde8ff

  const lerp = (a, c, t) => a + (c - a) * t
  const waveV = v => (Math.sin(Math.pow(v, 0.72) * Math.PI * 0.82) + 0.075 * Math.pow(1 - v, 3)) / 1.005
  const archCos = u => Math.cos(u * Math.PI * 0.48)

  const podiumH = H * 0.115
  const zOuterNorth = u => -hd * (0.98 - 0.34 * u * u)
  const zFoyerGlass = u => -hd * (0.74 - 0.22 * u * u)

  function pickRoofTone(vNorm, uAbs) {
    const shade = vNorm * 0.65 + uAbs * 0.35
    if (shade < 0.24) return C_ROOF_PEAK
    if (shade < 0.44) return C_ROOF_SUN
    if (shade < 0.66) return C_ROOF_MID
    if (shade < 0.84) return C_ROOF_SLOPE
    return C_ROOF_SHADE
  }

  function addCurvedShell(nu, nv, thick, ribStep, evalSurface, soffitCol) {
    const top = []
    const bot = []
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1
      const tRow = []
      const bRow = []
      for (let j = 0; j <= nv; j++) {
        const v = j / nv
        const p = evalSurface(u, v)
        const edgeFade = (0.48 + 0.52 * Math.sin(v * Math.PI * 0.85 + 0.15)) * (0.55 + 0.45 * (1 - 0.7 * u * u))
        const th = thick * edgeFade
        tRow.push([p[0], p[1], p[2]])
        bRow.push([p[0], p[1] - th, p[2]])
      }
      top.push(tRow)
      bot.push(bRow)
    }

    for (let i = 0; i < nu; i++) {
      const uMid = Math.abs(((i + 0.5) / nu) * 2 - 1)
      for (let j = 0; j < nv; j++) {
        const vMid = (j + 0.5) / nv
        const col = pickRoofTone(vMid, uMid)
        b.quad(top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1], col)
        b.quad(bot[i][j], bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j], soffitCol)
      }
    }

    for (let i = 0; i < nu; i++) {
      b.quad(top[i][0], top[i + 1][0], bot[i + 1][0], bot[i][0], C_ROOF_FASCIA)
      b.quad(top[i][nv], bot[i][nv], bot[i + 1][nv], top[i + 1][nv], C_ROOF_SIDE)
    }
    for (let j = 0; j < nv; j++) {
      b.quad(top[0][j], bot[0][j], bot[0][j + 1], top[0][j + 1], C_ROOF_SIDE)
      b.quad(top[nu][j], top[nu][j + 1], bot[nu][j + 1], bot[nu][j], C_ROOF_SIDE)
    }

    const ribH = Math.max(0.032, H * 0.011)
    for (let i = 1; i < nu; i += ribStep) {
      for (let j = 0; j < nv; j++) {
        const a = top[i][j]
        const c = top[i][j + 1]
        const aUp = [a[0], a[1] + ribH, a[2]]
        const cUp = [c[0], c[1] + ribH, c[2]]
        b.quad(a, c, cUp, aUp, C_ROOF_RIB)
      }
    }
  }

  // LAYERED CURVED SEAGULL ROOF SHELLS (8 INTERLOCKING WAVES)

  // Shell 1: Grand Central Crown Gull Shell (Peaks at b.h)
  const evalCrown = (u, v) => {
    const a = archCos(u)
    const wv = waveV(v)
    const x = u * W * 0.3
    const zF = -hd * (0.487 - 0.18 * u * u)
    const zB = hd * (0.6 - 0.047 * u * u)
    const z = lerp(zF, zB, v)
    const y = H * (0.643 + 0.105 * a + 0.174 * wv * (0.52 + 0.48 * a))
    return [x, y, z]
  }
  addCurvedShell(14, 8, H * 0.044, 4, evalCrown, C_SOFFIT)

  // Shells 2 & 3: Upper-Mid Flanking Wing Shells (East & West)
  for (const side of [-1, 1]) {
    const evalMidWing = (u, v) => {
      const t = (u + 1) * 0.5
      const x = side * lerp(W * 0.11, W * 0.475, t)
      const zF = -hd * (0.48 - 0.19 * t * t)
      const zB = hd * (0.48 - 0.15 * t * t)
      const z = lerp(zF, zB, v)
      const wv = waveV(v)
      const y = H * (0.495 + 0.145 * Math.cos(t * Math.PI * 0.52) + 0.17 * wv * (1 - 0.44 * t * t))
      return [x, y, z]
    }
    addCurvedShell(10, 5, H * 0.038, 2, evalMidWing, C_SOFFIT)
  }

  // Shell 4: Grand Foyer Central Harbourfront Swooping Wave Shell
  const evalFoyerShell = (u, v) => {
    const a = archCos(u)
    const wv = waveV(v)
    const x = u * W * 0.37
    const zF = -hd * (0.84 - 0.24 * u * u)
    const zB = -hd * (0.04 + 0.08 * u * u)
    const z = lerp(zF, zB, v)
    const y = H * (0.435 + 0.12 * a + 0.165 * wv * (0.55 + 0.45 * a))
    return [x, y, z]
  }
  addCurvedShell(14, 5, H * 0.038, 2, evalFoyerShell, C_SOFFIT_DEEP)

  // Shells 5 & 6: Outer East & West Lower Harbour Wing Canopies
  for (const side of [-1, 1]) {
    const evalOuterWing = (u, v) => {
      const t = (u + 1) * 0.5
      const x = side * lerp(W * 0.22, W * 0.495, t)
      const zF = -hd * (0.68 - 0.2 * t * t)
      const zB = hd * (0.3 - 0.14 * t * t)
      const z = lerp(zF, zB, v)
      const wv = waveV(v)
      const y = H * (0.31 + 0.125 * Math.cos(t * Math.PI * 0.52) + 0.13 * wv * (1 - 0.4 * t * t))
      return [x, y, z]
    }
    addCurvedShell(8, 4, H * 0.032, 2, evalOuterWing, C_SOFFIT_DEEP)
  }

  // Shell 7: Forward Harbourfront Low Promenade Wave Canopy
  const evalFrontWave = (u, v) => {
    const a = archCos(u)
    const wv = waveV(v)
    const x = u * W * 0.285
    const zF = -hd * (0.94 - 0.18 * u * u)
    const zB = -hd * (0.56 - 0.15 * u * u)
    const z = lerp(zF, zB, v)
    const y = H * (0.245 + 0.065 * a + 0.085 * wv * (0.6 + 0.4 * a))
    return [x, y, z]
  }
  addCurvedShell(12, 3, H * 0.026, 2, evalFrontWave, C_SOFFIT_DEEP)

  // Shell 8: South Exhibition Hall Spine Vault
  const evalSouthVault = (u, v) => {
    const a = archCos(u)
    const x = u * W * 0.43
    const zF = hd * (0.24 - 0.08 * u * u)
    const zB = hd * (0.82 - 0.1 * u * u)
    const z = lerp(zF, zB, v)
    const y = H * (0.47 + 0.135 * a + 0.115 * Math.sin(v * Math.PI * 0.78) * (0.55 + 0.45 * a))
    return [x, y, z]
  }
  addCurvedShell(10, 4, H * 0.035, 2, evalSouthVault, C_SOFFIT)

  // GRAND FOYER CURVED PANORAMIC HARBOUR GLASS CURTAIN WALL
  const glassSegs = 16
  const foyerSpanX = W * 0.345
  const gPts = []
  for (let i = 0; i <= glassSegs; i++) {
    const u = (i / glassSegs) * 2 - 1
    const x = u * foyerSpanX
    const z = zFoyerGlass(u)
    const shellU = x / (W * 0.37)
    const topP = evalFoyerShell(shellU, 0.14)
    const yTop = topP[1] - H * 0.026
    gPts.push({ u, x, z, yTop })
  }

  const glassPalette = [
    C_GLASS_DARK,
    C_GLASS_MID,
    C_GLASS_SUN,
    C_GLASS_MID,
    C_GLASS_GLINT,
    C_GLASS_SUN,
    C_GLASS_DARK,
    C_GLASS_MID
  ]
  const tierFracs = [0.0, 0.31, 0.37, 0.67, 0.73, 1.0]
  const tierIsSpandrel = [false, true, false, true, false]

  for (let i = 0; i < glassSegs; i++) {
    const p0 = gPts[i]
    const p1 = gPts[i + 1]
    const h0 = p0.yTop - podiumH
    const h1 = p1.yTop - podiumH

    // Recessed interior shadow backing wall
    b.quad(
      [p0.x, podiumH, p0.z + eps * 6],
      [p1.x, podiumH, p1.z + eps * 6],
      [p1.x, p1.yTop - eps, p1.z + eps * 6],
      [p0.x, p0.yTop - eps, p0.z + eps * 6],
      C_BACKING
    )

    for (let t = 0; t < tierIsSpandrel.length; t++) {
      const f0 = tierFracs[t]
      const f1 = tierFracs[t + 1]
      const col = tierIsSpandrel[t] ? C_SPANDREL : glassPalette[(i + t * 2) % glassPalette.length]
      const zOff = tierIsSpandrel[t] ? -eps * 0.6 : 0
      b.quad(
        [p0.x, podiumH + h0 * f0, p0.z + zOff],
        [p1.x, podiumH + h1 * f0, p1.z + zOff],
        [p1.x, podiumH + h1 * f1, p1.z + zOff],
        [p0.x, podiumH + h0 * f1, p0.z + zOff],
        col
      )
    }

    // Horizontal exterior steel wind-truss transoms
    for (const tf of [0.34, 0.7]) {
      const yA = podiumH + h0 * tf
      const yB = podiumH + h1 * tf
      const th = H * 0.011
      b.quad(
        [p0.x, yA - th, p0.z - eps * 2.2],
        [p1.x, yB - th, p1.z - eps * 2.2],
        [p1.x, yB + th, p1.z - eps * 2.2],
        [p0.x, yA + th, p0.z - eps * 2.2],
        C_STEEL_MD
      )
    }
  }

  // Vertical exterior structural mullions along the Grand Foyer glass arc
  const mullW = Math.max(0.055, W * 0.0042)
  for (let i = 0; i <= glassSegs; i++) {
    const p = gPts[i]
    const isMajor = i % 2 === 0
    const mw = isMajor ? mullW * 1.35 : mullW * 0.85
    b.beam([p.x, podiumH, p.z - eps * 2.6], [p.x, p.yTop, p.z - eps * 2.6], mw, isMajor ? C_STEEL_LT : C_STEEL_MD)
  }

  // Tapered harbourfront V-columns supporting the cantilevered Grand Foyer & Promenade wave roofs
  const colW = Math.max(0.085, W * 0.0068)
  for (let i = 0; i <= 8; i++) {
    const u = (i / 8) * 2 - 1
    const xBase = u * W * 0.31
    const zBase = -hd * (0.815 - 0.21 * u * u)
    const shellU = xBase / (W * 0.37)
    const eavePt = evalFoyerShell(shellU, 0.05)
    const spreadX = W * 0.014
    b.beam([xBase, podiumH, zBase], [xBase - spreadX, eavePt[1] - H * 0.024, eavePt[2] + hd * 0.02], colW, C_STEEL_LT)
    b.beam([xBase, podiumH, zBase], [xBase + spreadX, eavePt[1] - H * 0.024, eavePt[2] + hd * 0.02], colW, C_STEEL_LT)
  }

  // Outer East & West Curved Lower Harbour Curtain Walls under Shells 5 & 6
  for (const side of [-1, 1]) {
    const segs = 6
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs
      const t1 = (i + 1) / segs
      const x0 = side * lerp(W * 0.31, W * 0.455, t0)
      const x1 = side * lerp(W * 0.31, W * 0.455, t1)
      const z0 = -hd * (0.58 - 0.22 * t0 * t0)
      const z1 = -hd * (0.58 - 0.22 * t1 * t1)
      const yTop0 = H * (0.43 - 0.1 * t0)
      const yTop1 = H * (0.43 - 0.1 * t1)
      const yMid0 = lerp(podiumH, yTop0, 0.52)
      const yMid1 = lerp(podiumH, yTop1, 0.52)
      const gCol = i % 2 === 0 ? C_GLASS_MID : C_GLASS_SUN

      b.quad([x0, podiumH, z0], [x1, podiumH, z1], [x1, yMid1, z1], [x0, yMid0, z0], gCol)
      b.quad([x0, yMid0, z0], [x1, yMid1, z1], [x1, yTop1, z1], [x0, yTop0, z0], C_GLASS_DARK)
      b.quad(
        [x0, yMid0 - H * 0.015, z0 - eps * 1.4],
        [x1, yMid1 - H * 0.015, z1 - eps * 1.4],
        [x1, yMid1 + H * 0.015, z1 - eps * 1.4],
        [x0, yMid0 + H * 0.015, z0 - eps * 1.4],
        C_SPANDREL
      )
      b.beam([x0, podiumH, z0 - eps * 1.8], [x0, yTop0, z0 - eps * 1.8], mullW, C_STEEL_MD)
    }
  }

  // CLERESTORY GLAZED RIBBONS BETWEEN OVERLAPPING ROOF WAVES
  const addClerestoryArc = (segs, evalTop, evalBot, mullEvery) => {
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs
      const t1 = (i + 1) / segs
      const aTop = evalTop(t0)
      const bTop = evalTop(t1)
      const aBot = evalBot(t0)
      const bBot = evalBot(t1)
      b.quad(aBot, bBot, bTop, aTop, i % 2 === 0 ? C_GLASS_DARK : C_GLASS_MID)
      if (i % mullEvery === 0) {
        b.beam([aBot[0], aBot[1], aBot[2] - eps * 1.6], [aTop[0], aTop[1], aTop[2] - eps * 1.6], mullW * 0.9, C_STEEL_MD)
      }
    }
  }

  // Clerestory A: Under Grand Central Crown northern prow (connecting down to Shell 4)
  addClerestoryArc(
    12,
    t => {
      const u = t * 2 - 1
      const p = evalCrown(u * 0.9, 0.1)
      return [p[0], p[1] - H * 0.032, p[2] + hd * 0.03]
    },
    t => {
      const u = t * 2 - 1
      const p = evalCrown(u * 0.9, 0.1)
      return [p[0], H * (0.56 + 0.08 * archCos(u)), p[2] + hd * 0.03]
    },
    2
  )

  // Clerestories B & C: Under East & West Upper-Mid Wings northern prows
  for (const side of [-1, 1]) {
    addClerestoryArc(
      6,
      t => {
        const x = side * lerp(W * 0.14, W * 0.43, t)
        const z = -hd * (0.41 - 0.16 * t * t)
        const y = H * (0.635 - 0.115 * t)
        return [x, y, z]
      },
      t => {
        const x = side * lerp(W * 0.14, W * 0.43, t)
        const z = -hd * (0.41 - 0.16 * t * t)
        const y = H * (0.44 - 0.09 * t)
        return [x, y, z]
      },
      2
    )
  }

  // Clerestory D: Under Grand Central Crown rear south edge
  addClerestoryArc(
    10,
    t => {
      const u = t * 2 - 1
      const p = evalCrown(u * 0.88, 0.92)
      return [p[0], p[1] - H * 0.03, p[2] - hd * 0.02]
    },
    t => {
      const u = t * 2 - 1
      const p = evalCrown(u * 0.88, 0.92)
      return [p[0], H * (0.58 + 0.09 * archCos(u)), p[2] - hd * 0.02]
    },
    2
  )

  // WATERFRONT GRANITE PROMENADE PODIUM, SEAWALL & HARBOUR STEPS
  const seaSegs = 18
  const zPodiumSouth = hd * 0.84
  const wallSplitY = podiumH * 0.42
  const railH = Math.max(0.08, H * 0.026)

  for (let i = 0; i < seaSegs; i++) {
    const u0 = (i / seaSegs) * 2 - 1
    const u1 = ((i + 1) / seaSegs) * 2 - 1
    const x0 = u0 * hw
    const x1 = u1 * hw
    const z0 = zOuterNorth(u0)
    const z1 = zOuterNorth(u1)

    // Lower dark tidal granite seawall band
    b.quad([x0, 0, z0], [x1, 0, z1], [x1, wallSplitY, z1], [x0, wallSplitY, z0], C_SEAWALL_LO)
    // Upper light granite promenade coping wall
    b.quad([x0, wallSplitY, z0], [x1, wallSplitY, z1], [x1, podiumH, z1], [x0, podiumH, z0], C_GRANITE_LT)
    // Promenade top terrace deck strip
    b.quad([x0, podiumH, z0], [x1, podiumH, z1], [x1, podiumH, zPodiumSouth], [x0, podiumH, zPodiumSouth], C_PROMENADE)
    // Sleek harbourfront metallic balustrade parapet rail
    b.quad(
      [x0, podiumH + railH * 0.55, z0 + eps * 1.8],
      [x1, podiumH + railH * 0.55, z1 + eps * 1.8],
      [x1, podiumH + railH, z1 + eps * 1.8],
      [x0, podiumH + railH, z0 + eps * 1.8],
      C_STEEL_LT
    )
  }

  // East, West & South granite podium perimeter walls
  const zFlankN = zOuterNorth(1)
  b.quad([-hw, 0, zFlankN], [-hw, 0, zPodiumSouth], [-hw, podiumH, zPodiumSouth], [-hw, podiumH, zFlankN], C_GRANITE_MD)
  b.quad([hw, 0, zPodiumSouth], [hw, 0, zFlankN], [hw, podiumH, zFlankN], [hw, podiumH, zPodiumSouth], C_GRANITE_MD)
  b.quad(
    [-hw, 0, zPodiumSouth],
    [hw, 0, zPodiumSouth],
    [hw, podiumH, zPodiumSouth],
    [-hw, podiumH, zPodiumSouth],
    C_GRANITE_DK
  )

  // Grand central waterfront granite entrance steps beneath Shell 7
  for (let s = 0; s < 3; s++) {
    const sw = W * (0.28 - s * 0.025)
    const sh = podiumH * 0.22
    const sd = D * (0.045 - s * 0.008)
    b.box(0, podiumH + sh * (s + 0.5), -hd * (0.855 - s * 0.028), sw, sh, sd, s % 2 === 0 ? C_GRANITE_LT : C_GRANITE_MD)
  }

  // MAIN EXHIBITION HALL CORE, EAST/WEST GRANITE ANCHOR TOWERS & SIDE FINS
  // Stepped solid interior architectural volumes safely enveloped below the curved shells
  const coreH1 = H * 0.44
  b.box(0, podiumH + coreH1 * 0.5, hd * 0.14, W * 0.64, coreH1, D * 0.56, C_GRANITE_DK)
  const coreH2 = H * 0.492
  b.box(0, podiumH + coreH2 * 0.5, hd * 0.14, W * 0.44, coreH2, D * 0.42, C_BACKING)
  const coreH3 = H * 0.31
  b.box(0, podiumH + coreH3 * 0.5, -hd * 0.18, W * 0.54, coreH3, D * 0.24, C_BACKING)

  // Symmetrical East & West Sculpted Granite Service Core Towers + Exhibition Wing Flanks
  for (const side of [-1, 1]) {
    const tx = side * W * 0.415
    const towerW = W * 0.115
    const towerD = D * 0.36
    const towerH = H * 0.36
    const towerZ = hd * 0.16

    // Main granite anchor block
    b.box(tx, podiumH + towerH * 0.5, towerZ, towerW, towerH, towerD, C_GRANITE_MD)
    // Outer granite stepped fin pilaster
    b.box(
      side * W * 0.474,
      podiumH + towerH * 0.44,
      towerZ + hd * 0.04,
      W * 0.028,
      towerH * 0.88,
      towerD * 0.72,
      C_GRANITE_LT
    )
    // Dark recessed glazed vertical stairwell slit
    b.box(
      side * (W * 0.472 + eps),
      podiumH + towerH * 0.48,
      towerZ - towerD * 0.24,
      W * 0.012,
      towerH * 0.76,
      towerD * 0.18,
      C_GLASS_DARK
    )

    // Horizontal dark mechanical louver bands wrapping the east/west anchor towers
    for (let k = 0; k < 3; k++) {
      const ly = podiumH + towerH * (0.28 + k * 0.26)
      b.box(side * (W * 0.474 + eps * 1.4), ly, towerZ + hd * 0.04, W * 0.03, H * 0.028, towerD * 0.76, C_LOUVER)
    }

    // Side exhibition hall curtain-wall fins along outer east/west south-half facade
    const sideZStart = hd * 0.36
    const sideZEnd = hd * 0.78
    const sideH = H * 0.38
    b.box(
      side * W * 0.425,
      podiumH + sideH * 0.5,
      (sideZStart + sideZEnd) * 0.5,
      W * 0.08,
      sideH,
      sideZEnd - sideZStart,
      C_GLASS_DARK
    )
    for (let f = 0; f < 4; f++) {
      const fz = lerp(sideZStart + D * 0.025, sideZEnd - D * 0.025, f / 3)
      b.box(side * W * 0.466, podiumH + sideH * 0.52, fz, W * 0.014, sideH * 0.96, D * 0.016, C_STEEL_LT)
    }
  }

  // SOUTH EXHIBITION HALL FACADE (+z) & ICONIC ATRIUM LINK SKYBRIDGE
  const southWallZ = hd * 0.79
  const southH = H * 0.46
  // Main south granite & dark-glass elevation
  b.box(0, podiumH + southH * 0.5, southWallZ - D * 0.03, W * 0.8, southH, D * 0.06, C_GRANITE_MD)
  // Horizontal dark glazed concourse ribbon bands on south face
  for (const frac of [0.34, 0.68]) {
    b.box(0, podiumH + southH * frac, southWallZ + eps * 1.2, W * 0.74, southH * 0.21, D * 0.014, C_GLASS_DARK)
    // Horizontal aluminum sun-breaker cornice ledge
    b.box(0, podiumH + southH * (frac + 0.12), southWallZ + D * 0.012, W * 0.76, H * 0.016, D * 0.026, C_STEEL_LT)
  }
  // Rhythmic granite structural piers framing the south elevation
  for (let p = -2; p <= 2; p++) {
    b.box(p * W * 0.18, podiumH + southH * 0.5, southWallZ + D * 0.008, W * 0.032, southH * 1.02, D * 0.028, C_GRANITE_LT)
  }

  // Elevated Atrium Link Glazed Skybridge jutting south (+z) to +hd
  const bridgeZ0 = southWallZ
  const bridgeZ1 = hd * 0.99
  const bridgeZC = (bridgeZ0 + bridgeZ1) * 0.5
  const bridgeLen = bridgeZ1 - bridgeZ0
  const bridgeW = W * 0.2
  const bridgeYBot = podiumH + H * 0.14
  const bridgeH = H * 0.18
  const bridgeYC = bridgeYBot + bridgeH * 0.5

  // Glazed skybridge core + metallic roof & soffit chords
  b.box(0, bridgeYC, bridgeZC, bridgeW, bridgeH, bridgeLen, C_GLASS_MID)
  b.box(0, bridgeYBot + bridgeH + H * 0.014, bridgeZC, bridgeW * 1.06, H * 0.028, bridgeLen * 1.02, C_ROOF_SUN)
  b.box(0, bridgeYBot - H * 0.012, bridgeZC, bridgeW * 1.04, H * 0.024, bridgeLen * 1.02, C_STEEL_DK)

  // Exposed diagonal steel Warren truss bracing along both sides of Atrium Link
  const trussW = Math.max(0.055, W * 0.0045)
  for (const side of [-1, 1]) {
    const bx = side * (bridgeW * 0.5 + eps * 1.8)
    const zMid = bridgeZC
    b.beam([bx, bridgeYBot, bridgeZ0], [bx, bridgeYBot + bridgeH, zMid], trussW, C_STEEL_LT)
    b.beam([bx, bridgeYBot + bridgeH, zMid], [bx, bridgeYBot, bridgeZ1], trussW, C_STEEL_LT)
    b.beam([bx, bridgeYBot + bridgeH, bridgeZ0], [bx, bridgeYBot, zMid], trussW, C_STEEL_LT)
    b.beam([bx, bridgeYBot, zMid], [bx, bridgeYBot + bridgeH, bridgeZ1], trussW, C_STEEL_LT)
    // Sculpted concrete support piers under the skybridge
    b.box(
      side * bridgeW * 0.36,
      bridgeYBot * 0.5,
      bridgeZ1 - bridgeLen * 0.25,
      W * 0.026,
      bridgeYBot,
      D * 0.036,
      C_GRANITE_LT
    )
  }

  // ROOFTOP ARCHITECTURAL CROWN DETAILS & LUMINOUS ACCENTS (b.glow)
  // The narrow almond-shaped shell points out over the harbour. Both
  // slopes fall away from the central ridge to meet the broader wings.
  const dorsal = (u,v) => {
    const swell = Math.pow(Math.sin(Math.PI*Math.pow(v,.86)),.635)
    const r = W*(.012+.212*swell)
    const y = .56+.436*Math.sin(v*Math.PI*.564)-(.091*swell+.014)*u*u
    return [u*r,H*y,hd*(-.908+v*.993)]
  }
  addCurvedShell(8,10,H*.026,9,dorsal,C_SOFFIT)
  // Raised inspection strip and paired rooflights following the ridge.
  const lift = (p,dy) => [p[0],p[1]+dy,p[2]]
  const cap = (u,v,dy) => {
    const p=dorsal(0,v)
    p[0]=u
    return lift(p,dy)
  }
  for (let i=0;i<10;++i) {
    const a=i*.1, z=(i+1)*.1
    b.quad(cap(-.59,a,.063),cap(.59,a,.063),cap(.59,z,.063),cap(-.59,z,.063),0x99a8ad)
    if (i===0 || i===9) continue
    for (const side of [-1,1]) {
      b.quad(cap(side*.06,a+.016,.11),cap(side*.195,a+.016,.11),
        cap(side*.195,z-.022,.11),cap(side*.06,z-.022,.11),C_STEEL_DK)
    }
    for (let k=-4;k<4;++k) {
      const u=k/4
      const rib = (x,v) => lift(dorsal(x,v),.031)
      b.quad(rib(u,z),rib(u+.25,z),rib(u+.25,z-.0026),rib(u,z-.0026),C_STEEL_MD)
    }
  }
  // Paired rows of angled smoke vents are legible even from flight height.
  for (const side of [-1,1]) {
    for (let i=0;i<6;++i) {
      const front=.50+i*.078
      const vent=(u,v,dy) => lift(evalCrown(side*u,front+.039*(1-u)/.18+v),dy)
      b.quad(vent(.711,-.002,.09),vent(.881,-.002,.09),
        vent(.881,.015,.09),vent(.711,.015,.09),C_STEEL_MD)
      for (let k=0;k<3;++k) {
        const v=k*.0048
        b.quad(vent(.723,v,.123),vent(.867,v,.123),
          vent(.867,v+.0033,.123),vent(.723,v+.0033,.123),C_SPANDREL)
      }
    }
  }

  // Warm interior Grand Foyer lobby glow bands behind the northern curved curtain wall
  for (let i = 0; i < 6; i++) {
    const u = ((i + 0.5) / 6) * 2 - 1
    const gx = u * W * 0.29
    const gz = zFoyerGlass(u * 0.84) + eps * 4
    const gYaw = -u * 0.28
    b.glow(gx, podiumH + H * 0.12, gz, W * 0.076, H * 0.006, D * 0.004, C_GLOW_WARM, gYaw)
  }

  // Warm clerestory architectural light ribbons tucked beneath the layered seagull roofs
  for (let i = -2; i <= 2; i++) {
    const u = i * 0.36
    const pC = evalCrown(u, 0.12)
    b.glow(pC[0], pC[1] - H * 0.068, pC[2] + hd * 0.015, W * 0.085, H * 0.02, D * 0.014, C_GLOW_AMBER, -u * 0.16)
  }

  // Crisp cool-white architectural uplight accents grazing the cantilevered harbour wave soffits
  for (let i = -2; i <= 2; i++) {
    const u = i * 0.36
    const pF = evalFoyerShell(u, 0.04)
    b.glow(pF[0], pF[1] - H * 0.036, pF[2] + hd * 0.012, W * 0.09, H * 0.012, D * 0.012, C_GLOW_COOL, -u * 0.24)
  }

  // Subtle warm waterfront promenade terrace light strips
  for (let i = 0; i < 4; i++) {
    const u = ((i + 0.5) / 4) * 2 - 1
    const lx = u * W * 0.34
    const lz = zOuterNorth(u * 0.68) + D * 0.016
    b.glow(lx, podiumH + H * 0.014, lz, W * 0.042, H * 0.004, D * 0.003, C_GLOW_WARM, -u * 0.32)
  }

  // GOLDEN BAUHINIA SQUARE MONUMENT & TWIN FLAGPOLES (NORTHWEST WATERFRONT PLAZA)
  const bx = -W * 0.36
  const bz = -hd * 0.715
  const bScale = Math.min(W, D, H * 2.2)
  const plR1 = Math.max(0.28, bScale * 0.052)
  const plR2 = plR1 * 0.72
  const plH1 = H * 0.028
  const plH2 = H * 0.024

  // Stepped dark crimson-granite octagonal pedestal
  b.cylinder(bx, podiumH + plH1 * 0.5, bz, plR1 * 0.94, plR1, plH1, C_PLINTH_RED, 8)
  b.cylinder(bx, podiumH + plH1 + plH2 * 0.5, bz, plR2 * 0.92, plR2, plH2, C_PLINTH_RED, 8)

  // Sculpted Golden Bauhinia bloom (central gold stem + 5 radiating golden petals + crown bud)
  const stemBaseY = podiumH + plH1 + plH2
  const stemH = H * 0.068
  const petalW = plR2 * 0.44
  const petalH = H * 0.058
  const petalD = plR2 * 0.14
  b.cylinder(bx, stemBaseY + stemH * 0.5, bz, plR2 * 0.2, plR2 * 0.34, stemH, C_GOLD_DK, 6)
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2
    const pr = plR2 * 0.34
    b.box(
      bx + Math.sin(ang) * pr,
      stemBaseY + stemH * 0.78,
      bz + Math.cos(ang) * pr,
      petalW,
      petalH,
      petalD,
      k % 2 === 0 ? C_GOLD_HI : C_GOLD_MD,
      ang,
      0.42,
      0
    )
  }
  b.box(bx, stemBaseY + stemH * 1.05, bz, petalW * 0.72, petalW * 0.72, petalW * 0.72, C_GOLD_HI, 0.78, 0.35, 0.35)

  // Twin waterfront ceremonial flagpoles beside Golden Bauhinia Square
  const poleH = H * 0.21
  const poleR = Math.max(0.025, W * 0.0022)
  const poles = [
    [-W * 0.415, -hd * 0.685],
    [-W * 0.44, -hd * 0.645]
  ]
  for (let p = 0; p < poles.length; p++) {
    const [px, pz] = poles[p]
    b.cylinder(px, podiumH + poleH * 0.5, pz, poleR * 0.6, poleR, poleH, C_STEEL_LT, 6)
    const fTop = podiumH + poleH * 0.96
    const fBot = podiumH + poleH * 0.8
    const fLen = W * 0.026
    b.quad(
      [px + poleR, fBot, pz],
      [px + poleR + fLen, fBot + H * 0.004, pz - fLen * 0.25],
      [px + poleR + fLen, fTop + H * 0.004, pz - fLen * 0.25],
      [px + poleR, fTop, pz],
      C_FLAG_RED
    )
  }
}

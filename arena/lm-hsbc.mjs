export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const minPlan = Math.min(W, D)

  // Photoreal sunlit Hong Kong material palette (silver steel exoskeleton + sfumato blue-slate glass)
  const STEEL_BRIGHT = 0xd2d9df
  const STEEL_MID = 0xb0bac4
  const STEEL_DARK = 0x7c8794
  const STEEL_DEEP = 0x47515d

  const MOD_SHELL = 0xdce1e6
  const MOD_LOUVER = 0x313b46

  const GLASS_BASE = 0x253746
  const GLASS_LOW = 0x344d60
  const GLASS_MID = 0x446279
  const GLASS_HIGH = 0x567790
  const GLASS_SKY = 0x7397b0
  const GLASS_ALT = 0x5e7585

  const VOID_DARK = 0x1c252e
  const ROOF_SLATE = 0x38414a
  const GRANITE_BASE = 0x4b5057

  const GLOW_ATRIUM = 0xfff0d2
  const GLOW_OFFICE = 0xe9dec8
  const GLOW_CROWN = 0xdcf1ff
  const GLOW_BEACON = 0xff3b30

  const HSBC_RED = 0xd4222a
  const HSBC_WHITE = 0xf3f5f7

  // Vertical helpers (b.box / b.glow take y as center)
  const boxSpan = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    if (ry === 0 && rx === 0 && rz === 0) {
      b.box(x, (y0 + y1) * 0.5, z, w, h, d, col)
    } else {
      b.box(x, (y0 + y1) * 0.5, z, w, h, d, col, ry, rx, rz)
    }
  }

  const glowSpan = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    if (ry === 0 && rx === 0 && rz === 0) {
      b.glow(x, (y0 + y1) * 0.5, z, w, h, d, col)
    } else {
      b.glow(x, (y0 + y1) * 0.5, z, w, h, d, col, ry, rx, rz)
    }
  }

  // Structural plan grid (X = East-West coat-hanger span, Z = North-South 3 stepped towers)
  const xMast = W * 0.305
  const xHangerOut = W * 0.486
  const xHangerIn = W * 0.152
  const xGlassHalf = W * 0.428
  const xVoidHalf = W * 0.408

  // 4 pairs of giant masts along North (-z) to South (+z)
  const zM0 = -D * 0.446
  const zM1 = -D * 0.15
  const zM2 = D * 0.15
  const zM3 = D * 0.446

  // Exposed North/South truss planes & recessed curtain wall planes
  const zTrussN = -D * 0.456
  const zTrussS = D * 0.456
  const zTrussMN = -D * 0.156
  const zTrussMS = D * 0.156

  const zGlassN = -D * 0.422
  const zGlassS = D * 0.422
  const zGlassMN = -D * 0.126
  const zGlassMS = D * 0.126

  // 5 Structural suspension truss tiers (y0..y1)
  const ySoffit = H * 0.088
  const tiers = [
    { y0: H * 0.224, y1: H * 0.268 }, // Tier 1 (L11-12, above double-height Banking Hall)
    { y0: H * 0.412, y1: H * 0.456 }, // Tier 2 (L20-21)
    { y0: H * 0.598, y1: H * 0.642 }, // Tier 3 (L28-29, North stepped tower crown)
    { y0: H * 0.752, y1: H * 0.796 }, // Tier 4 (L35-36, South stepped tower crown)
    { y0: H * 0.882, y1: H * 0.926 } // Tier 5 (L41-42, Central tower crown)
  ]

  const yNorthRoof = H * 0.648
  const ySouthRoof = H * 0.802
  const yCenterRoof = H * 0.933

  // EIGHT CLUSTERED TUBULAR STEEL MASTS (4 pairs: North, Mid-N, Mid-S, South)
  const mastSpecs = [
    { z: zM0, top: yNorthRoof + H * 0.006, collars: [ySoffit, tiers[0].y0, tiers[1].y0, tiers[2].y1] },
    {
      z: zM1,
      top: yCenterRoof + H * 0.012,
      collars: [ySoffit, tiers[0].y0, tiers[1].y0, tiers[2].y1, tiers[3].y1, tiers[4].y1]
    },
    {
      z: zM2,
      top: yCenterRoof + H * 0.012,
      collars: [ySoffit, tiers[0].y0, tiers[1].y0, tiers[2].y1, tiers[3].y1, tiers[4].y1]
    },
    { z: zM3, top: ySouthRoof + H * 0.006, collars: [ySoffit, tiers[0].y0, tiers[1].y0, tiers[2].y1, tiers[3].y1] }
  ]

  const plinthH = H * 0.018
  const tubeOffX = W * 0.02
  const tubeOffZ = D * 0.017
  const tubeW = W * 0.022
  const tubeD = D * 0.019
  const collarW = W * 0.072
  const collarD = D * 0.06
  const collarH = H * 0.01

  for (const ms of mastSpecs) {
    for (const sx of [-1, 1]) {
      const mx = sx * xMast
      // Dark Central granite base plinth touching y=0
      boxSpan(mx, 0, plinthH, ms.z, collarW * 1.12, collarD * 1.12, GRANITE_BASE)
      // Recessed dark steel inner core creating crisp shadow between the 4 columns
      boxSpan(mx, plinthH, ms.top - H * 0.004, ms.z, tubeOffX * 1.8, tubeOffZ * 1.8, STEEL_DEEP)
      // 4 clustered vertical tubular steel columns (2x2 Vierendeel mast cluster)
      for (const ox of [-1, 1]) {
        for (const oz of [-1, 1]) {
          const isOuter = ox === sx
          const col = isOuter ? STEEL_BRIGHT : STEEL_MID
          boxSpan(mx + ox * tubeOffX, plinthH, ms.top, ms.z + oz * tubeOffZ, tubeW, tubeD, col)
        }
      }
      // Horizontal haunched Vierendeel collar bands tying the 4 tubes together
      for (const cy of ms.collars) {
        boxSpan(mx, cy - collarH * 0.5, cy + collarH * 0.5, ms.z, collarW, collarD, STEEL_BRIGHT)
      }
    }
  }

  // TEN MONUMENTAL "COAT-HANGER" SUSPENSION TRUSSES (NORTH & SOUTH FACADES)
  const trussSpanW = W * 0.986
  const chordH = H * 0.0095
  const chordD = D * 0.02
  const diagGauge = minPlan * 0.021

  const buildCoatHangerTruss = (y0, y1, zPlane) => {
    const ycBot = y0 + chordH * 0.5
    const ycTop = y1 - chordH * 0.5
    // Top & bottom continuous horizontal bridge chords spanning full width
    boxSpan(0, y1 - chordH, y1, zPlane, trussSpanW, chordD, STEEL_BRIGHT)
    boxSpan(0, y0, y0 + chordH, zPlane, trussSpanW, chordD, STEEL_MID)

    // Outer cantilevered coat-hanger diagonals (sloping down-outward from masts)
    b.beam([-xMast, ycTop, zPlane], [-xHangerOut, ycBot, zPlane], diagGauge, STEEL_BRIGHT)
    b.beam([xMast, ycTop, zPlane], [xHangerOut, ycBot, zPlane], diagGauge, STEEL_BRIGHT)

    // Central 33.6m span Warren W-truss suspension diagonals
    b.beam([-xMast, ycTop, zPlane], [-xHangerIn, ycBot, zPlane], diagGauge, STEEL_BRIGHT)
    b.beam([-xHangerIn, ycBot, zPlane], [0, ycTop, zPlane], diagGauge, STEEL_MID)
    b.beam([0, ycTop, zPlane], [xHangerIn, ycBot, zPlane], diagGauge, STEEL_MID)
    b.beam([xHangerIn, ycBot, zPlane], [xMast, ycTop, zPlane], diagGauge, STEEL_BRIGHT)
  }

  // Tiers 1-3 span full North (-z) & South (+z) facades
  for (let i = 0; i < 3; i++) {
    buildCoatHangerTruss(tiers[i].y0, tiers[i].y1, zTrussN)
    buildCoatHangerTruss(tiers[i].y0, tiers[i].y1, zTrussS)
  }
  // Tier 4 spans stepped Mid-North & South facades
  buildCoatHangerTruss(tiers[3].y0, tiers[3].y1, zTrussMN)
  buildCoatHangerTruss(tiers[3].y0, tiers[3].y1, zTrussS)
  // Tier 5 crowns Central tower (Mid-North & Mid-South facades)
  buildCoatHangerTruss(tiers[4].y0, tiers[4].y1, zTrussMN)
  buildCoatHangerTruss(tiers[4].y0, tiers[4].y1, zTrussMS)

  // VERTICAL SUSPENSION HANGER RODS (5 LINES PER EXPOSED FACADE)
  const hangerXs = [-xHangerOut, -xHangerIn, 0, xHangerIn, xHangerOut]
  const hangerW = W * 0.011
  const hangerD = D * 0.014
  for (const hx of hangerXs) {
    boxSpan(hx, ySoffit, tiers[2].y1, zTrussN, hangerW, hangerD, STEEL_MID)
    boxSpan(hx, ySoffit, tiers[3].y1, zTrussS, hangerW, hangerD, STEEL_MID)
    boxSpan(hx, tiers[2].y1, tiers[4].y1, zTrussMN, hangerW, hangerD, STEEL_MID)
    boxSpan(hx, tiers[3].y1, tiers[4].y1, zTrussMS, hangerW, hangerD, STEEL_MID)
  }

  // RECESSED GLASS CURTAIN WALLS, DARK MECHANICAL STRIPES, FINS & MULLIONS
  const glassW = xGlassHalf * 2
  const voidW = xVoidHalf * 2

  const zoneGlassSpecs = [
    { y0: ySoffit + H * 0.008, y1: tiers[0].y0, z0: zGlassN, z1: zGlassS, col: GLASS_BASE, fins: 2 },
    { y0: tiers[0].y1, y1: tiers[1].y0, z0: zGlassN, z1: zGlassS, col: GLASS_LOW, fins: 3 },
    { y0: tiers[1].y1, y1: tiers[2].y0, z0: zGlassN, z1: zGlassS, col: GLASS_MID, fins: 3 },
    { y0: tiers[2].y1, y1: tiers[3].y0, z0: zGlassMN, z1: zGlassS, col: GLASS_MID, fins: 2 },
    { y0: tiers[3].y1, y1: tiers[4].y0, z0: zGlassMN, z1: zGlassMS, col: GLASS_HIGH, fins: 2 }
  ]

  const voidZBounds = [
    [zGlassN + D * 0.008, zGlassS - D * 0.008],
    [zGlassN + D * 0.008, zGlassS - D * 0.008],
    [zGlassN + D * 0.008, zGlassS - D * 0.008],
    [zGlassMN + D * 0.008, zGlassS - D * 0.008],
    [zGlassMN + D * 0.008, zGlassMS - D * 0.008]
  ]

  // Recessed dark charcoal mechanical/refuge voids behind the 5 silver trusses
  for (let i = 0; i < 5; i++) {
    const [vz0, vz1] = voidZBounds[i]
    boxSpan(0, tiers[i].y0, tiers[i].y1, (vz0 + vz1) * 0.5, voidW, vz1 - vz0, VOID_DARK)
  }

  // Glass tower blocks + horizontal sun-shading catwalk fins + subtle tonal glass bands
  const finH = H * 0.0055
  const finD = D * 0.016
  const bandD = D * 0.004

  for (let i = 0; i < zoneGlassSpecs.length; i++) {
    const zs = zoneGlassSpecs[i]
    const zCenter = (zs.z0 + zs.z1) * 0.5
    const zSpan = zs.z1 - zs.z0
    boxSpan(0, zs.y0, zs.y1, zCenter, glassW, zSpan, zs.col)

    // Subtle varied glazing band on North & South faces (clean non-overlapping offset)
    const bandY0 = zs.y0 + (zs.y1 - zs.y0) * 0.42
    const bandY1 = zs.y0 + (zs.y1 - zs.y0) * 0.6
    const bandCol = i === 0 ? GLASS_LOW : i < 3 ? GLASS_ALT : GLASS_SKY
    boxSpan(0, bandY0, bandY1, zs.z0 - D * 0.004, glassW * 0.96, bandD, bandCol)
    boxSpan(0, bandY0, bandY1, zs.z1 + D * 0.004, glassW * 0.96, bandD, bandCol)

    // Projecting silver horizontal sun-shading brise-soleil / walkway fins
    const step = (zs.y1 - zs.y0) / (zs.fins + 1)
    for (let f = 1; f <= zs.fins; f++) {
      const fy = zs.y0 + step * f
      boxSpan(0, fy - finH * 0.5, fy + finH * 0.5, zs.z0 - D * 0.013, glassW * 0.985, finD, STEEL_MID)
      boxSpan(0, fy - finH * 0.5, fy + finH * 0.5, zs.z1 + D * 0.013, glassW * 0.985, finD, STEEL_MID)
    }
  }

  // Recessed transparent inner Banking Hall atrium skylight core (adds depth on Zone 1)
  boxSpan(0, ySoffit + H * 0.015, tiers[0].y0 - H * 0.006, 0, W * 0.54, D * 0.34, GLASS_SKY)

  // Crisp vertical silver aluminum curtain-wall mullions
  const mullionW = W * 0.008
  const mullionD = D * 0.007
  const mullionXsFull = [-W * 0.39, -W * 0.225, -W * 0.076, W * 0.076, W * 0.225, W * 0.39]
  const mullionXsUpper = [-W * 0.39, -W * 0.076, W * 0.076, W * 0.39]

  for (const mx of mullionXsFull) {
    boxSpan(mx, ySoffit + H * 0.008, tiers[2].y0, zGlassN - D * 0.009, mullionW, mullionD, STEEL_MID)
    boxSpan(mx, ySoffit + H * 0.008, tiers[3].y0, zGlassS + D * 0.009, mullionW, mullionD, STEEL_MID)
  }
  for (const mx of mullionXsUpper) {
    boxSpan(mx, tiers[2].y1, tiers[4].y0, zGlassMN - D * 0.009, mullionW, mullionD, STEEL_BRIGHT)
    boxSpan(mx, tiers[3].y1, tiers[4].y0, zGlassMS + D * 0.009, mullionW, mullionD, STEEL_BRIGHT)
  }

  // EAST & WEST FLANKS: LONGITUDINAL X-BRACING, TIE CHORDS & SERVICE PODS
  const xBracePlane = W * 0.484
  const xPodCenter = W * 0.452
  const podW = W * 0.036
  const xLouverCenter = W * 0.472
  const louverW = W * 0.004
  const sideBraceGauge = minPlan * 0.017
  const sideChordW = W * 0.016

  // Longitudinal steel tie chords along East & West truss tiers
  const sideTierZSpans = [
    [zTrussN, zTrussS],
    [zTrussN, zTrussS],
    [zTrussN, zTrussS],
    [zTrussMN, zTrussS],
    [zTrussMN, zTrussMS]
  ]

  for (let i = 0; i < 5; i++) {
    const [sz0, sz1] = sideTierZSpans[i]
    const zMid = (sz0 + sz1) * 0.5
    const zLen = sz1 - sz0
    for (const sx of [-1, 1]) {
      const xp = sx * xBracePlane
      boxSpan(xp, tiers[i].y1 - chordH, tiers[i].y1, zMid, sideChordW, zLen, STEEL_BRIGHT)
      boxSpan(xp, tiers[i].y0, tiers[i].y0 + chordH, zMid, sideChordW, zLen, STEEL_MID)
    }
  }

  // Multi-storey structural X-bracing & stacked prefabricated service pods on East & West flanks
  const baySpecs = [
    { z0: zM0, z1: zM1, maxZone: 3 }, // North stepped bay (Zones 1-3)
    { z0: zM1, z1: zM2, maxZone: 5 }, // Central tallest bay (Zones 1-5)
    { z0: zM2, z1: zM3, maxZone: 4 } // South intermediate bay (Zones 1-4)
  ]

  const zoneYRanges = [
    [ySoffit + H * 0.006, tiers[0].y0],
    [tiers[0].y1, tiers[1].y0],
    [tiers[1].y1, tiers[2].y0],
    [tiers[2].y1, tiers[3].y0],
    [tiers[3].y1, tiers[4].y0]
  ]

  for (const bay of baySpecs) {
    const zPodMid = (bay.z0 + bay.z1) * 0.5
    const zPodLen = (bay.z1 - bay.z0) * 0.72
    for (let zi = 0; zi < bay.maxZone; zi++) {
      const [zy0, zy1] = zoneYRanges[zi]
      for (const sx of [-1, 1]) {
        const xp = sx * xBracePlane
        // Bold silver steel X-bracing across the open structural frame
        b.beam([xp, zy0, bay.z0], [xp, zy1, bay.z1], sideBraceGauge, STEEL_BRIGHT)
        b.beam([xp, zy0, bay.z1], [xp, zy1, bay.z0], sideBraceGauge, STEEL_MID)

        // Prefabricated Foster modular service pods (Zones 2+ above open plaza/banking hall)
        if (zi >= 1) {
          const py0 = zy0 + H * 0.008
          const py1 = zy1 - H * 0.008
          boxSpan(sx * xPodCenter, py0, py1, zPodMid, podW, zPodLen, MOD_SHELL)
          // Crisp dark horizontal louver strip across each modular service pod
          const ly0 = py0 + (py1 - py0) * 0.42
          const ly1 = py0 + (py1 - py0) * 0.62
          boxSpan(sx * xLouverCenter, ly0, ly1, zPodMid, louverW, zPodLen * 0.88, MOD_LOUVER)
        }
      }
    }
  }

  // OPEN PUBLIC GROUND PLAZA, SUSPENDED BANKING HALL BELLY & ESCALATORS
  // Suspended structural soffit & transverse steel transfer girders at ySoffit
  boxSpan(0, ySoffit - H * 0.007, ySoffit + H * 0.008, 0, W * 0.94, D * 0.88, STEEL_DARK)
  for (const tz of [zM1, 0, zM2]) {
    boxSpan(0, ySoffit - H * 0.013, ySoffit - H * 0.004, tz, W * 0.94, D * 0.022, STEEL_MID)
  }
  // Luminous warm banking-hall soffit strips illuminating the open plaza below
  glowSpan(0, ySoffit - H * 0.01, ySoffit - H * 0.006, -D * 0.28, W * 0.5, D * 0.05, GLOW_ATRIUM)
  glowSpan(0, ySoffit - H * 0.01, ySoffit - H * 0.006, D * 0.28, W * 0.5, D * 0.05, GLOW_ATRIUM)

  // Iconic twin crisscrossing diagonal glass-and-steel escalators rising from plaza to Banking Hall
  const escGauge = minPlan * 0.028
  b.beam([-W * 0.06, H * 0.004, -D * 0.16], [W * 0.04, ySoffit + H * 0.002, D * 0.12], escGauge, STEEL_BRIGHT)
  b.beam([W * 0.06, H * 0.004, D * 0.16], [-W * 0.04, ySoffit + H * 0.002, -D * 0.12], escGauge, STEEL_MID)
  // Subtle warm illuminated escalator underside rails
  const escPitch = Math.atan2(ySoffit, D * 0.28)
  const escLen = Math.hypot(D * 0.26, ySoffit * 0.85)
  b.glow(-W * 0.01, ySoffit * 0.46, -D * 0.02, W * 0.018, H * 0.006, escLen, GLOW_ATRIUM, -0.32, escPitch, 0)
  b.glow(W * 0.01, ySoffit * 0.46, D * 0.02, W * 0.018, H * 0.006, escLen, GLOW_ATRIUM, -0.32, -escPitch, 0)

  // Recessed glass elevator-lobby enclosures tucked outboard on East & West flanks (center plaza stays open)
  for (const sx of [-1, 1]) {
    boxSpan(sx * W * 0.39, 0, ySoffit - H * 0.007, -D * 0.29, W * 0.07, D * 0.16, GLASS_BASE)
    boxSpan(sx * W * 0.39, 0, ySoffit - H * 0.007, D * 0.29, W * 0.07, D * 0.16, GLASS_BASE)
  }

  // PROJECTING SOUTH FACADE SUNSCOOP MIRROR ASSEMBLY (+Z, TIER 1)
  const yScoop = tiers[0].y0 + H * 0.01
  const zScoopOut = D * 0.494
  const xScoopHalf = W * 0.145
  const scoopGauge = minPlan * 0.013

  // Outrigger cantilevers & diagonal tension stays
  b.beam([-xScoopHalf, yScoop, zTrussS], [-xScoopHalf, yScoop, zScoopOut], scoopGauge, STEEL_BRIGHT)
  b.beam([xScoopHalf, yScoop, zTrussS], [xScoopHalf, yScoop, zScoopOut], scoopGauge, STEEL_BRIGHT)
  b.beam([-xScoopHalf, tiers[0].y1, zTrussS], [-xScoopHalf, yScoop, zScoopOut], scoopGauge * 0.85, STEEL_MID)
  b.beam([xScoopHalf, tiers[0].y1, zTrussS], [xScoopHalf, yScoop, zScoopOut], scoopGauge * 0.85, STEEL_MID)
  // Angled mirror frame + 3 sky-reflecting mirror slats
  b.box(0, yScoop, (zTrussS + zScoopOut) * 0.5, xScoopHalf * 2.04, H * 0.008, D * 0.042, STEEL_DARK, 0, 0.48, 0)
  for (let s = -1; s <= 1; s++) {
    b.box(
      0,
      yScoop + H * 0.003 + s * H * 0.004,
      (zTrussS + zScoopOut) * 0.5 + s * D * 0.009,
      xScoopHalf * 1.92,
      H * 0.004,
      D * 0.01,
      GLASS_SKY,
      0,
      0.56,
      0
    )
  }

  // STEPPED ROOF TERRACES, CENTRAL CROWN PENTHOUSE & TWIN "CANNON" CRANES
  const parapetH = H * 0.011
  const railT = minPlan * 0.012

  // North Stepped Tower Roof Terrace (y = yNorthRoof)
  const zNR0 = -D * 0.436
  const zNR1 = -D * 0.168
  const zNRMid = (zNR0 + zNR1) * 0.5
  const zNRLen = zNR1 - zNR0
  boxSpan(0, tiers[2].y1, yNorthRoof, zNRMid, W * 0.9, zNRLen, ROOF_SLATE)
  boxSpan(0, yNorthRoof, yNorthRoof + parapetH, zNR0 + railT * 0.5, W * 0.9, railT, STEEL_BRIGHT)
  boxSpan(-W * 0.45 + railT * 0.5, yNorthRoof, yNorthRoof + parapetH, zNRMid, railT, zNRLen, STEEL_MID)
  boxSpan(W * 0.45 - railT * 0.5, yNorthRoof, yNorthRoof + parapetH, zNRMid, railT, zNRLen, STEEL_MID)
  // Pitched linear glass skylight over North atrium + twin plant housings
  b.box(0, yNorthRoof + H * 0.008, zNRMid - D * 0.012, W * 0.42, H * 0.006, D * 0.06, GLASS_SKY, 0, 0.24, 0)
  b.box(0, yNorthRoof + H * 0.008, zNRMid + D * 0.012, W * 0.42, H * 0.006, D * 0.06, GLASS_HIGH, 0, -0.24, 0)
  boxSpan(-W * 0.26, yNorthRoof, yNorthRoof + H * 0.018, zNRMid, W * 0.14, D * 0.09, MOD_SHELL)
  boxSpan(W * 0.26, yNorthRoof, yNorthRoof + H * 0.018, zNRMid, W * 0.14, D * 0.09, MOD_SHELL)

  // South Stepped Tower Roof Terrace (y = ySouthRoof)
  const zSR0 = D * 0.168
  const zSR1 = D * 0.436
  const zSRMid = (zSR0 + zSR1) * 0.5
  const zSRLen = zSR1 - zSR0
  boxSpan(0, tiers[3].y1, ySouthRoof, zSRMid, W * 0.9, zSRLen, ROOF_SLATE)
  boxSpan(0, ySouthRoof, ySouthRoof + parapetH, zSR1 - railT * 0.5, W * 0.9, railT, STEEL_BRIGHT)
  boxSpan(-W * 0.45 + railT * 0.5, ySouthRoof, ySouthRoof + parapetH, zSRMid, railT, zSRLen, STEEL_MID)
  boxSpan(W * 0.45 - railT * 0.5, ySouthRoof, ySouthRoof + parapetH, zSRMid, railT, zSRLen, STEEL_MID)
  boxSpan(-W * 0.2, ySouthRoof, ySouthRoof + H * 0.019, zSRMid, W * 0.2, D * 0.1, MOD_SHELL)
  boxSpan(W * 0.2, ySouthRoof, ySouthRoof + H * 0.019, zSRMid, W * 0.2, D * 0.1, MOD_SHELL)

  // Central Tower Crown Deck & Mechanical Penthouse (y = yCenterRoof..0.962H)
  const zCRLen = D * 0.286
  boxSpan(0, tiers[4].y1, yCenterRoof, 0, W * 0.92, zCRLen, ROOF_SLATE)
  // Recessed dark mechanical louver penthouse + bright silver crown fascia shroud
  boxSpan(0, yCenterRoof, H * 0.956, 0, W * 0.48, D * 0.17, VOID_DARK)
  boxSpan(0, H * 0.95, H * 0.962, 0, W * 0.52, D * 0.19, STEEL_BRIGHT)
  // Central helipad / roof service deck accent
  boxSpan(0, H * 0.962, H * 0.966, 0, W * 0.24, D * 0.12, STEEL_MID)
  // Perimeter steel parapet frame around Central crown roof
  boxSpan(0, yCenterRoof, yCenterRoof + parapetH, -zCRLen * 0.5 + railT * 0.5, W * 0.92, railT, STEEL_BRIGHT)
  boxSpan(0, yCenterRoof, yCenterRoof + parapetH, zCRLen * 0.5 - railT * 0.5, W * 0.92, railT, STEEL_BRIGHT)
  boxSpan(-W * 0.46 + railT * 0.5, yCenterRoof, yCenterRoof + parapetH, 0, railT, zCRLen, STEEL_MID)
  boxSpan(W * 0.46 - railT * 0.5, yCenterRoof, yCenterRoof + parapetH, 0, railT, zCRLen, STEEL_MID)

  // Iconic Pair of Rooftop BMU Maintenance Cranes ("The Twin Cannons") reaching exact top H
  const turretR = minPlan * 0.032
  const turretH = H * 0.024
  const craneBoomGauge = minPlan * 0.015
  const craneStayGauge = minPlan * 0.008

  for (const sx of [-1, 1]) {
    const cx = sx * xMast
    const cz = 0
    // Circular steel rail turret drum
    b.cylinder(cx, yCenterRoof + turretH * 0.5, cz, turretR, turretR * 1.06, turretH, STEEL_MID, 8)
    // Slewing machinery cab
    boxSpan(cx, yCenterRoof + turretH, H * 0.971, cz, W * 0.068, D * 0.056, STEEL_BRIGHT)
    // Long angled diagonal jib boom reaching peak height near H
    const tipX = cx + sx * W * 0.145
    const tipY = H * 0.995
    const tipZ = -D * 0.095
    const mastTopX = cx - sx * W * 0.022
    const mastTopY = H * 0.985
    const mastTopZ = D * 0.024

    b.beam([cx, H * 0.962, cz], [tipX, tipY, tipZ], craneBoomGauge, STEEL_BRIGHT)
    b.beam([cx, H * 0.966, cz], [mastTopX, mastTopY, mastTopZ], craneBoomGauge * 0.78, STEEL_MID)
    b.beam([mastTopX, mastTopY, mastTopZ], [tipX, tipY, tipZ], craneStayGauge, STEEL_DARK)
    // Crisp aviation warning beacon at the exact crane peak (<= H)
    glowSpan(tipX, tipY, H * 0.9995, tipZ, minPlan * 0.016, minPlan * 0.016, GLOW_BEACON)
  }

  // LUMINOUS ARCHITECTURAL ACCENTS & ICONIC HSBC NORTH CROWN HEXAGON EMBLEM
  // Crisp cool-white architectural linear crown uplighting tucked along key top trusses
  const crownGlowH = H * 0.005
  const crownGlowD = D * 0.008
  glowSpan(0, tiers[4].y1 - crownGlowH, tiers[4].y1, zTrussMN - D * 0.012, W * 0.92, crownGlowD, GLOW_CROWN)
  glowSpan(0, tiers[4].y1 - crownGlowH, tiers[4].y1, zTrussMS + D * 0.012, W * 0.92, crownGlowD, GLOW_CROWN)
  glowSpan(0, tiers[2].y1 - crownGlowH, tiers[2].y1, zTrussN - D * 0.012, W * 0.92, crownGlowD, GLOW_CROWN)
  glowSpan(0, tiers[3].y1 - crownGlowH, tiers[3].y1, zTrussS + D * 0.012, W * 0.92, crownGlowD, GLOW_CROWN)

  // Subtle warm interior architectural glow strips (Banking Hall & executive floors, never dotted noise)
  const glowBandD = D * 0.004
  glowSpan(0, ySoffit + H * 0.036, ySoffit + H * 0.048, zGlassN - D * 0.005, W * 0.56, glowBandD, GLOW_ATRIUM)
  glowSpan(0, ySoffit + H * 0.036, ySoffit + H * 0.048, zGlassS + D * 0.005, W * 0.56, glowBandD, GLOW_ATRIUM)
  glowSpan(
    -W * 0.14,
    tiers[1].y1 + H * 0.045,
    tiers[1].y1 + H * 0.055,
    zGlassN - D * 0.005,
    W * 0.34,
    glowBandD,
    GLOW_OFFICE
  )
  glowSpan(
    W * 0.12,
    tiers[1].y1 + H * 0.072,
    tiers[1].y1 + H * 0.082,
    zGlassS + D * 0.005,
    W * 0.32,
    glowBandD,
    GLOW_OFFICE
  )
  glowSpan(
    W * 0.1,
    tiers[2].y1 + H * 0.035,
    tiers[2].y1 + H * 0.044,
    zGlassMN - D * 0.005,
    W * 0.3,
    glowBandD,
    GLOW_OFFICE
  )
  glowSpan(
    -W * 0.08,
    tiers[3].y1 + H * 0.032,
    tiers[3].y1 + H * 0.041,
    zGlassMN - D * 0.005,
    W * 0.34,
    glowBandD,
    GLOW_OFFICE
  )

  // Iconic HSBC red-and-white hexagonal emblem centered high on North Tier 5 crown truss
  const emY = (tiers[4].y0 + tiers[4].y1) * 0.5
  const emW = W * 0.092
  const emH = H * 0.022
  const emZ = zTrussMN - D * 0.014
  const emZF = emZ - D * 0.003
  boxSpan(0, emY - emH * 0.5, emY + emH * 0.5, emZ, emW, D * 0.004, HSBC_WHITE)
  b.tri([-emW * 0.5, emY, emZF], [-emW * 0.25, emY + emH * 0.5, emZF], [-emW * 0.25, emY - emH * 0.5, emZF], HSBC_RED)
  b.tri([emW * 0.5, emY, emZF], [emW * 0.25, emY - emH * 0.5, emZF], [emW * 0.25, emY + emH * 0.5, emZF], HSBC_RED)
  b.tri([0, emY, emZF], [-emW * 0.25, emY + emH * 0.5, emZF], [emW * 0.25, emY + emH * 0.5, emZF], HSBC_RED)
  b.tri([0, emY, emZF], [emW * 0.25, emY - emH * 0.5, emZF], [-emW * 0.25, emY - emH * 0.5, emZF], HSBC_RED)
}

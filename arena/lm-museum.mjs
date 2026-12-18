export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const minHD = Math.min(W, D)
  const eps = Math.max(0.014, minHD * 0.0045)

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
  const rgb = (r, g, bl) =>
    ((clamp(Math.round(r), 0, 255) << 16) | (clamp(Math.round(g), 0, 255) << 8) | clamp(Math.round(bl), 0, 255)) >>> 0

  const mixCol = (c1, c2, t) => {
    const k = clamp(t, 0, 1)
    const r1 = (c1 >> 16) & 255,
      g1 = (c1 >> 8) & 255,
      b1 = c1 & 255
    const r2 = (c2 >> 16) & 255,
      g2 = (c2 >> 8) & 255,
      b2 = c2 & 255
    return rgb(r1 + (r2 - r1) * k, g1 + (g2 - g1) * k, b1 + (b2 - b1) * k)
  }

  const scaleCol = (c, f, coolShift = 0) => {
    const r = ((c >> 16) & 255) * f - coolShift * 6
    const g = ((c >> 8) & 255) * f - coolShift * 2
    const bl = (c & 255) * f + coolShift * 8
    return rgb(r, g, bl)
  }

  const slab = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    b.box(x, (y0 + y1) * 0.5, z, w, h, d, col, ry, rx, rz)
  }

  const glowSlab = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    b.glow(x, (y0 + y1) * 0.5, z, w, h, d, col, ry, rx, rz)
  }

  const cyl = (x, y0, y1, z, rTop, rBot, col, sides = 14, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0) return
    b.cylinder(x, (y0 + y1) * 0.5, z, rTop, rBot, h, col, sides, ry, rx, rz)
  }

  // Palette: sunlit Hong Kong concrete, warm ivory ceramic dome, cool sfumato shadows
  const COL_DOME_SUN = 0xf3eee4
  const COL_DOME_MID = 0xe9e4da
  const COL_DOME_COOL = 0xd2d5da
  const COL_DOME_GROOVE = 0x48515c

  const COL_CONC_BRIGHT = 0xe3ddd3
  const COL_CONC_MAIN = 0xd3ccc1
  const COL_CONC_MID = 0xc2bcb1
  const COL_CONC_SHADE = 0x9da3aa
  const COL_CONC_DARK = 0x525a64
  const COL_PLINTH = 0x9fa4a9
  const COL_PAVER = 0xbcb9b0

  const COL_GLASS = 0x22384c
  const COL_GLASS_ALT = 0x2c475e
  const COL_GLASS_GLINT = 0x567994
  const COL_MULLION = 0x2c323a
  const COL_STEEL = 0x626b76

  const COL_WATER = 0x1e495e
  const COL_WATER_SHEEN = 0x467992

  const COL_GLOW_WARM = 0xffe0ac
  const COL_GLOW_LOBBY = 0xffe6bd
  const COL_GLOW_SIGN = 0xf4f7fb
  const COL_GLOW_ATRIUM = 0xbbe5ff

  // Vertical datum levels (y=0 base to y=H apex)
  const y0 = 0
  const yPlinth = H * 0.045
  const yColTop = H * 0.175
  const ySoffit = H * 0.198
  const yPodium = H * 0.355
  const yParapet = H * 0.388
  const yEastTop = H * 0.402

  // Horizontal layout: west-center dome podium + east exhibition wing
  const aspect = W / Math.max(D, 0.001)
  const splitX = aspect > 1.12 ? W * 0.17 : W * 0.24

  const westMinX = -W * 0.47
  const westMaxX = splitX
  const westW = westMaxX - westMinX
  const westCX = (westMinX + westMaxX) * 0.5
  const westD = D * 0.86
  const westHalfD = westD * 0.5

  const eastMinX = splitX
  const eastMaxX = W * 0.475
  const eastW = eastMaxX - eastMinX
  const eastCX = (eastMinX + eastMaxX) * 0.5
  const eastD = D * 0.72
  const eastZ = -D * 0.04
  const eastMinZ = eastZ - eastD * 0.5
  const eastMaxZ = eastZ + eastD * 0.5

  // GROUND PLINTH & STEPPED PROMENADE BASE (y = 0 .. yPlinth)
  slab(0, y0, yPlinth * 0.55, 0, W * 0.985, D * 0.955, COL_PLINTH)
  slab(0, yPlinth * 0.55, yPlinth, -D * 0.01, W * 0.955, D * 0.905, COL_PAVER)

  // Subtle stepped entry aprons on north (Salisbury Rd) and south (Harbour promenade)
  slab(westCX + W * 0.05, y0, yPlinth * 0.78, -D * 0.472, W * 0.36, D * 0.045, COL_CONC_MID)
  slab(westCX + W * 0.02, y0, yPlinth * 0.78, D * 0.468, W * 0.54, D * 0.042, COL_CONC_MID)

  // RECESSED GROUND COLONNADE, LOBBY GLAZING & STRUCTURAL PIERS
  const coreWestW = westW - minHD * 0.1
  const coreWestD = westD - minHD * 0.14
  slab(westCX, yPlinth, yColTop, 0, coreWestW, coreWestD, COL_GLASS)

  const coreEastW = eastW - minHD * 0.07
  const coreEastD = eastD - minHD * 0.12
  slab(eastCX - minHD * 0.015, yPlinth, yColTop, eastZ, coreEastW, coreEastD, COL_CONC_SHADE)

  // Dark overhanging soffit shadow band directly under cantilevered upper podium
  slab(westCX, yColTop, ySoffit, 0, westW - eps * 3, westD - eps * 3, COL_CONC_DARK)
  slab(eastCX, yColTop, ySoffit, eastZ, eastW - eps * 2, eastD - eps * 3, COL_CONC_DARK)

  // Recessed warm lobby interior glow bays (north & south ground arcades)
  const gGlassH0 = yPlinth + (yColTop - yPlinth) * 0.12
  const gGlassH1 = yColTop - (yColTop - yPlinth) * 0.14
  for (let i = 0; i < 3; i++) {
    const gx = westMinX + westW * (0.24 + i * 0.26)
    glowSlab(gx, gGlassH0, gGlassH1, coreWestD * 0.5 + eps * 0.5, westW * 0.14, eps, COL_GLOW_LOBBY)
    glowSlab(gx, gGlassH0, gGlassH1, -coreWestD * 0.5 - eps * 0.5, westW * 0.14, eps, COL_GLOW_LOBBY)
  }

  // Ground-floor dark anodized mullions along south & north glazed core
  const mullW = Math.max(0.035, minHD * 0.008)
  for (let i = 0; i <= 7; i++) {
    const mx = westCX - coreWestW * 0.44 + (coreWestW * 0.88 * i) / 7
    slab(mx, yPlinth, yColTop, coreWestD * 0.5 + eps * 1.1, mullW, mullW * 1.1, COL_MULLION)
    slab(mx, yPlinth, yColTop, -coreWestD * 0.5 - eps * 1.1, mullW, mullW * 1.1, COL_MULLION)
  }

  // Rhythmic concrete colonnade piers supporting the overhanging podium slab
  const pierW = Math.max(0.09, minHD * 0.032)
  const pierZSouth = westHalfD - pierW * 0.9
  const pierZNorth = -westHalfD + pierW * 0.9
  const nSouthPiers = 6
  for (let i = 0; i < nSouthPiers; i++) {
    const px = westMinX + pierW * 1.2 + ((westW - pierW * 2.4) * i) / (nSouthPiers - 1)
    slab(px, yPlinth, yColTop, pierZSouth, pierW, pierW * 1.15, COL_CONC_MID)
    slab(px, yPlinth, yColTop, pierZNorth, pierW, pierW * 1.15, COL_CONC_MID)
  }
  // West colonnade piers
  for (let i = 1; i <= 3; i++) {
    const pz = -westHalfD + (westD * i) / 4
    slab(westMinX + pierW * 0.9, yPlinth, yColTop, pz, pierW * 1.15, pierW, COL_CONC_MID)
  }
  // East wing perimeter piers
  const ePierCount = 3
  for (let i = 0; i < ePierCount; i++) {
    const px = eastMinX + eastW * (0.22 + (0.64 * i) / (ePierCount - 1))
    slab(px, yPlinth, yColTop, eastMaxZ - pierW * 0.85, pierW, pierW, COL_CONC_MID)
    slab(px, yPlinth, yColTop, eastMinZ + pierW * 0.85, pierW, pierW, COL_CONC_MID)
  }

  // MAIN CANTILEVERED MODERNIST CONCRETE PODIUM (ySoffit .. yPodium)
  // West-center podium block under the egg dome
  slab(westCX, ySoffit, yPodium, 0, westW, westD, COL_CONC_MAIN)
  // East exhibition wing block (slightly taller architectural step)
  slab(eastCX, ySoffit, yEastTop, eastZ, eastW, eastD, COL_CONC_MAIN)

  // Horizontal architectural fascia cornice, shadow reveal & lower sill ledge
  const bandH = (yPodium - ySoffit) * 0.16
  const revealH = (yPodium - ySoffit) * 0.08

  // West-center horizontal perimeter bands
  slab(westCX, yPodium - bandH, yPodium, 0, westW + eps * 2.4, westD + eps * 2.4, COL_CONC_BRIGHT)
  slab(westCX, yPodium - bandH - revealH, yPodium - bandH, 0, westW + eps * 0.8, westD + eps * 0.8, COL_CONC_DARK)
  slab(westCX, ySoffit, ySoffit + bandH * 0.85, 0, westW + eps * 2.0, westD + eps * 2.0, COL_CONC_BRIGHT)

  // East wing horizontal perimeter bands
  slab(eastCX, yEastTop - bandH, yEastTop, eastZ, eastW + eps * 2.4, eastD + eps * 2.4, COL_CONC_BRIGHT)
  slab(eastCX, yEastTop - bandH - revealH, yEastTop - bandH, eastZ, eastW + eps * 0.8, eastD + eps * 0.8, COL_CONC_DARK)
  slab(eastCX, ySoffit, ySoffit + bandH * 0.85, eastZ, eastW + eps * 2.0, eastD + eps * 2.0, COL_CONC_BRIGHT)

  // Mid-podium ribbon windows & architectural sun-control fins on all 4 facades
  const winY0 = ySoffit + (yPodium - ySoffit) * 0.24
  const winY1 = yPodium - (yPodium - ySoffit) * 0.29
  const winMidY = (winY0 + winY1) * 0.5
  const winH = winY1 - winY0

  // 3A. SOUTH HARBOUR FACADE (+Z): Panoramic curtain wall, sun-hood eyebrow, mullions, glints
  const sFaceZ = westHalfD + eps * 1.4
  const sWinW = westW * 0.88
  slab(westCX, winY0, winY1, sFaceZ, sWinW, eps * 1.6, COL_GLASS)
  // Subtle sky reflection bands on harbour glass
  slab(
    westCX - sWinW * 0.28,
    winY0 + winH * 0.14,
    winY1 - winH * 0.18,
    sFaceZ + eps * 0.9,
    sWinW * 0.13,
    eps * 0.6,
    COL_GLASS_GLINT
  )
  slab(
    westCX + sWinW * 0.16,
    winY0 + winH * 0.2,
    winY1 - winH * 0.12,
    sFaceZ + eps * 0.9,
    sWinW * 0.11,
    eps * 0.6,
    COL_GLASS_GLINT
  )
  // Projecting horizontal concrete sun-hood above harbour window
  slab(westCX, winY1, winY1 + bandH * 0.55, sFaceZ + eps * 2.4, sWinW + eps * 4, eps * 6.5, COL_CONC_BRIGHT)
  // Horizontal transom & vertical mullions
  slab(westCX, winMidY - mullW * 0.4, winMidY + mullW * 0.4, sFaceZ + eps * 1.3, sWinW, mullW * 1.2, COL_MULLION)
  for (let i = 0; i <= 10; i++) {
    const mx = westCX - sWinW * 0.5 + (sWinW * i) / 10
    slab(mx, winY0, winY1, sFaceZ + eps * 1.4, mullW, mullW * 1.4, COL_MULLION)
  }

  // East wing south facade ribbon glazing + vertical precast ribs
  const esFaceZ = eastMaxZ + eps * 1.4
  const esWinW = eastW * 0.78
  slab(eastCX, winY0 + winH * 0.08, winY1 + bandH * 0.3, esFaceZ, esWinW, eps * 1.5, COL_GLASS_ALT)
  for (let i = 0; i <= 4; i++) {
    const fx = eastCX - esWinW * 0.5 + (esWinW * i) / 4
    slab(fx, ySoffit + bandH * 0.8, yEastTop - bandH, esFaceZ + eps * 1.8, mullW * 1.9, eps * 4.2, COL_CONC_MID)
  }

  // 3B. NORTH SALISBURY ROAD FACADE (-Z): Brise-soleil concrete fins & flanking gallery glazing
  const nFaceZ = -westHalfD - eps * 1.4
  // Flanking north ribbon windows on west and east sides of main portico
  const nPorticoCX = westCX + westW * 0.12
  const nPorticoW = Math.min(westW * 0.4, W * 0.28)
  const nLeftW = Math.max(0.1, nPorticoCX - nPorticoW * 0.5 - (westMinX + westW * 0.05))
  if (nLeftW > 0.15) {
    const nLeftCX = westMinX + westW * 0.05 + nLeftW * 0.5
    slab(nLeftCX, winY0, winY1, nFaceZ, nLeftW, eps * 1.5, COL_GLASS)
    const nf = Math.max(3, Math.round(nLeftW / Math.max(0.35, minHD * 0.045)))
    const nfCapped = Math.min(nf, 8)
    for (let i = 0; i <= nfCapped; i++) {
      const fx = nLeftCX - nLeftW * 0.5 + (nLeftW * i) / nfCapped
      slab(fx, ySoffit + bandH * 0.85, yPodium - bandH, nFaceZ - eps * 1.5, mullW * 1.8, eps * 4.5, COL_CONC_MID)
    }
  }
  // North face of east wing: bold rhythmic precast vertical fins over dark clerestory strip
  const enFaceZ = eastMinZ - eps * 1.4
  slab(eastCX, winY0 + winH * 0.25, yEastTop - bandH - revealH, enFaceZ, eastW * 0.82, eps * 1.4, COL_GLASS_ALT)
  for (let i = 0; i <= 5; i++) {
    const fx = eastMinX + eastW * 0.1 + (eastW * 0.8 * i) / 5
    slab(fx, ySoffit + bandH * 0.85, yEastTop - bandH, enFaceZ - eps * 1.8, mullW * 2.1, eps * 4.8, COL_CONC_MID)
  }

  // 3C. WEST CULTURAL PLAZA FACADE (-X): Horizontal concrete ribs & recessed gallery window
  const wFaceX = westMinX - eps * 1.4
  const wWinD = westD * 0.72
  slab(wFaceX, winY0, winY1, 0, eps * 1.5, wWinD, COL_GLASS)
  slab(
    wFaceX - eps * 0.8,
    winY0 + winH * 0.15,
    winY1 - winH * 0.2,
    -wWinD * 0.18,
    eps * 0.6,
    wWinD * 0.16,
    COL_GLASS_GLINT
  )
  for (let i = 0; i <= 6; i++) {
    const fz = -wWinD * 0.5 + (wWinD * i) / 6
    slab(wFaceX - eps * 1.6, ySoffit + bandH * 0.85, yPodium - bandH, fz, eps * 4.4, mullW * 1.9, COL_CONC_MID)
  }

  // 3D. EAST EXHIBITION END FACADE (+X): Sculptural precast concrete wall, stair glass slot & louvers
  const eFaceX = eastMaxX + eps * 1.4
  const slotD = eastD * 0.22
  slab(eFaceX, yPlinth + H * 0.02, yEastTop - bandH, eastZ, eps * 1.6, slotD, COL_GLASS)
  glowSlab(
    eFaceX + eps * 0.3,
    ySoffit + H * 0.02,
    yEastTop - bandH - H * 0.02,
    eastZ,
    eps * 0.6,
    slotD * 0.38,
    COL_GLOW_WARM
  )
  for (let i = 0; i < 4; i++) {
    const ly = ySoffit + ((yEastTop - bandH - ySoffit) * (i + 0.5)) / 4
    slab(eFaceX + eps * 1.5, ly - mullW * 0.5, ly + mullW * 0.5, eastZ, eps * 3.0, slotD + eps * 2, COL_MULLION)
  }
  for (let i = 0; i < 4; i++) {
    const fz = eastMinZ + eastD * (0.12 + (i < 2 ? i * 0.14 : 0.48 + (i - 2) * 0.14))
    slab(eFaceX + eps * 1.6, ySoffit + bandH * 0.85, yEastTop - bandH, fz, eps * 4.2, mullW * 2.1, COL_CONC_MID)
  }

  // NORTH MAIN ENTRANCE PORTICO & CANTILEVERED MARQUEE CANOPY (-Z)
  const canopyD = Math.min(D * 0.065, D * 0.496 - westHalfD)
  const canopyZ = -westHalfD - canopyD * 0.42
  const canopyY0 = yColTop + (yPodium - yColTop) * 0.12
  const canopyY1 = canopyY0 + H * 0.052

  // Bold cantilevered concrete marquee canopy + dark soffit reveal
  slab(nPorticoCX, canopyY0 + H * 0.012, canopyY1, canopyZ, nPorticoW, canopyD, COL_CONC_BRIGHT)
  slab(nPorticoCX, canopyY0, canopyY0 + H * 0.012, canopyZ, nPorticoW - eps * 2, canopyD - eps * 2, COL_CONC_DARK)
  // Crisp signage frieze & luminous fascia bar (Hong Kong Space Museum marquee)
  slab(
    nPorticoCX,
    canopyY0 + H * 0.018,
    canopyY1 - H * 0.008,
    canopyZ - canopyD * 0.5 - eps * 0.8,
    nPorticoW * 0.86,
    eps * 1.4,
    COL_MULLION
  )
  glowSlab(
    nPorticoCX,
    canopyY0 + H * 0.025,
    canopyY1 - H * 0.016,
    canopyZ - canopyD * 0.5 - eps * 1.7,
    nPorticoW * 0.72,
    eps * 0.7,
    COL_GLOW_SIGN
  )
  // Under-canopy warm welcoming downlight strip
  glowSlab(
    nPorticoCX,
    canopyY0 - eps * 0.7,
    canopyY0,
    canopyZ + canopyD * 0.05,
    nPorticoW * 0.62,
    canopyD * 0.22,
    COL_GLOW_LOBBY
  )

  // Portico twin entrance columns & recessed glazed lobby doors
  const pColW = pierW * 0.82
  for (let s = -1; s <= 1; s += 2) {
    const cx = nPorticoCX + s * nPorticoW * 0.41
    slab(cx, yPlinth, canopyY0, canopyZ - canopyD * 0.3, pColW, pColW, COL_CONC_BRIGHT)
  }
  const entDoorZ = -westHalfD + minHD * 0.035
  slab(nPorticoCX, yPlinth, yColTop, entDoorZ, nPorticoW * 0.68, eps * 2, COL_GLASS_ALT)
  glowSlab(
    nPorticoCX,
    yPlinth + H * 0.015,
    yColTop - H * 0.02,
    entDoorZ - eps * 0.8,
    nPorticoW * 0.44,
    eps * 0.7,
    COL_GLOW_WARM
  )
  for (let i = -2; i <= 2; i++) {
    slab(nPorticoCX + i * nPorticoW * 0.14, yPlinth, yColTop, entDoorZ - eps * 1.4, mullW * 1.1, mullW * 1.3, COL_MULLION)
  }

  // SOUTH WATERFRONT TERRACE & REFLECTING POOL (+Z)
  const poolMinZ = eastMaxZ + D * 0.018
  const poolMaxZ = Math.min(D * 0.455, westHalfD + D * 0.015)
  const poolD = poolMaxZ - poolMinZ
  if (poolD > 0.12 && eastW > 0.3) {
    const poolCZ = (poolMinZ + poolMaxZ) * 0.5
    const poolW = eastW * 0.9
    const poolTop = yPlinth + H * 0.024
    // Pale travertine coping frame
    slab(eastCX, yPlinth, poolTop, poolCZ, poolW, poolD, COL_CONC_BRIGHT)
    // Deep reflective harbour-style water surface inset
    slab(eastCX, poolTop - H * 0.008, poolTop + eps * 0.5, poolCZ, poolW - minHD * 0.035, poolD - minHD * 0.035, COL_WATER)
    // Subtle sunlit water sheen stripe
    slab(
      eastCX - poolW * 0.12,
      poolTop + eps * 0.6,
      poolTop + eps * 1.0,
      poolCZ + poolD * 0.08,
      poolW * 0.44,
      poolD * 0.24,
      COL_WATER_SHEEN
    )
  }

  // Sleek waterfront balustrade railing along south harbour edge
  const railZ = westHalfD + D * 0.026
  const railY0 = yPlinth
  const railY1 = yPlinth + H * 0.044
  const railX0 = westMinX + westW * 0.04
  const railX1 = westMaxX - westW * 0.04
  const railThick = Math.max(0.022, minHD * 0.0055)
  b.beam([railX0, railY1, railZ], [railX1, railY1, railZ], railThick, COL_STEEL)
  b.beam([railX0, (railY0 + railY1) * 0.54, railZ], [railX1, (railY0 + railY1) * 0.54, railZ], railThick * 0.75, COL_STEEL)
  for (let i = 0; i <= 5; i++) {
    const rx = railX0 + ((railX1 - railX0) * i) / 5
    b.beam([rx, railY0, railZ], [rx, railY1, railZ], railThick * 0.9, COL_MULLION)
  }

  // ROOFTOP PARAPET, ATRIUM SKYLIGHT & SCREENED HVAC ENCLOSURE
  const paraT = Math.max(0.06, minHD * 0.022)
  // West-center podium terrace parapet walls
  slab(westCX, yPodium, yParapet, westHalfD - paraT * 0.5, westW, paraT, COL_CONC_BRIGHT)
  slab(westCX, yPodium, yParapet, -westHalfD + paraT * 0.5, westW, paraT, COL_CONC_BRIGHT)
  slab(westMinX + paraT * 0.5, yPodium, yParapet, 0, paraT, westD - paraT * 2, COL_CONC_BRIGHT)
  // Subtle paved terrace slab inset
  slab(westCX, yPodium, yPodium + eps * 1.2, 0, westW - paraT * 2.2, westD - paraT * 2.2, COL_PAVER)

  // East wing parapet & rooftop terrace
  const eParaTop = yEastTop + H * 0.026
  slab(eastCX, yEastTop, eParaTop, eastMaxZ - paraT * 0.5, eastW, paraT, COL_CONC_BRIGHT)
  slab(eastCX, yEastTop, eParaTop, eastMinZ + paraT * 0.5, eastW, paraT, COL_CONC_BRIGHT)
  slab(eastMaxX - paraT * 0.5, yEastTop, eParaTop, eastZ, paraT, eastD - paraT * 2, COL_CONC_BRIGHT)
  slab(eastMinX + paraT * 0.5, yEastTop, eParaTop, eastZ, paraT, eastD - paraT * 2, COL_CONC_MID)
  slab(eastCX, yEastTop, yEastTop + eps * 1.2, eastZ, eastW - paraT * 2.2, eastD - paraT * 2.2, COL_PAVER)

  // East wing geometric pyramidal glass skylight atrium (echoing dome geometry)
  const skyW = eastW * 0.46
  const skyD = eastD * 0.34
  const skyCX = eastCX - eastW * 0.02
  const skyCZ = eastZ + eastD * 0.16
  const skyBaseY = yEastTop + H * 0.022
  const skyPeakY = yEastTop + H * 0.105
  slab(skyCX, yEastTop, skyBaseY, skyCZ, skyW + paraT, skyD + paraT, COL_CONC_MID)
  glowSlab(skyCX, yEastTop + H * 0.008, skyBaseY + H * 0.028, skyCZ, skyW * 0.62, skyD * 0.62, COL_GLOW_ATRIUM)
  const sC0 = [skyCX - skyW * 0.5, skyBaseY, skyCZ - skyD * 0.5]
  const sC1 = [skyCX + skyW * 0.5, skyBaseY, skyCZ - skyD * 0.5]
  const sC2 = [skyCX + skyW * 0.5, skyBaseY, skyCZ + skyD * 0.5]
  const sC3 = [skyCX - skyW * 0.5, skyBaseY, skyCZ + skyD * 0.5]
  const sPk = [skyCX, skyPeakY, skyCZ]
  b.tri(sC0, sC1, sPk, COL_GLASS)
  b.tri(sC1, sC2, sPk, COL_GLASS_ALT)
  b.tri(sC2, sC3, sPk, COL_GLASS_GLINT)
  b.tri(sC3, sC0, sPk, COL_GLASS_ALT)
  const skyRib = Math.max(0.025, minHD * 0.007)
  b.beam(sC0, sPk, skyRib, COL_MULLION)
  b.beam(sC1, sPk, skyRib, COL_MULLION)
  b.beam(sC2, sPk, skyRib, COL_MULLION)
  b.beam(sC3, sPk, skyRib, COL_MULLION)
  b.beam(sC0, sC1, skyRib, COL_MULLION)
  b.beam(sC1, sC2, skyRib, COL_MULLION)
  b.beam(sC2, sC3, skyRib, COL_MULLION)
  b.beam(sC3, sC0, skyRib, COL_MULLION)

  // Screened HVAC / Mechanical plant room tucked neatly on northeast roof
  const hvacW = eastW * 0.54
  const hvacD = eastD * 0.3
  const hvacCX = eastCX + eastW * 0.06
  const hvacCZ = eastZ - eastD * 0.24
  const hvacY1 = yEastTop + H * 0.088
  slab(hvacCX, yEastTop, hvacY1, hvacCZ, hvacW, hvacD, COL_CONC_MID)
  slab(hvacCX, hvacY1 - H * 0.014, hvacY1, hvacCZ, hvacW + eps * 2, hvacD + eps * 2, COL_CONC_BRIGHT)
  // Horizontal louver bands on mechanical screen
  for (let i = 0; i < 3; i++) {
    const ly = yEastTop + H * (0.022 + i * 0.021)
    slab(hvacCX, ly, ly + H * 0.007, hvacCZ - hvacD * 0.5 - eps, hvacW * 0.84, eps * 1.4, COL_CONC_DARK)
    slab(hvacCX, ly, ly + H * 0.007, hvacCZ + hvacD * 0.5 + eps, hvacW * 0.84, eps * 1.4, COL_CONC_DARK)
  }
  // Twin low cylindrical cooling vents inside mechanical zone
  const ventR = Math.min(hvacW, hvacD) * 0.22
  cyl(hvacCX - hvacW * 0.22, hvacY1, hvacY1 + H * 0.036, hvacCZ, ventR, ventR * 1.06, COL_STEEL, 10)
  cyl(hvacCX + hvacW * 0.22, hvacY1, hvacY1 + H * 0.036, hvacCZ, ventR, ventR * 1.06, COL_STEEL, 10)

  // Subtle architectural corner terrace bollard lights
  const bSize = Math.max(0.05, minHD * 0.014)
  const bY0 = yPodium + eps
  const bY1 = yPodium + H * 0.042
  glowSlab(westMinX + paraT * 2.2, bY0, bY1, westHalfD - paraT * 2.2, bSize, bSize, COL_GLOW_WARM)
  glowSlab(westMinX + paraT * 2.2, bY0, bY1, -westHalfD + paraT * 2.2, bSize, bSize, COL_GLOW_WARM)
  glowSlab(
    eastMaxX - paraT * 2.2,
    yEastTop + eps,
    yEastTop + H * 0.042,
    eastMaxZ - paraT * 2.2,
    bSize,
    bSize,
    COL_GLOW_WARM
  )

  // ICONIC EGG DOME (SPACE THEATRE) WITH 3D BEVELED TRIANGULAR PANELING
  const domeCX = westCX + westW * 0.02
  const domeCZ = D * 0.005

  const availRx = Math.min(domeCX - (westMinX + paraT * 1.8), westMaxX - paraT * 0.6 - domeCX)
  const availRz = westHalfD - paraT * 1.8 - Math.abs(domeCZ)
  const baseDomeR = Math.min(availRx, availRz)
  // Subtle Hong Kong Space Museum ovoid elongation along E-W axis
  const domeRx = Math.min(availRx, baseDomeR * 1.08)
  const domeRz = Math.min(availRz, baseDomeR * 0.99)

  const domeBaseY = yPodium + H * 0.018
  const domeTopY = H * 0.986
  const domeH = domeTopY - domeBaseY

  // Egg profile: phiMin = -0.24 rad gives the iconic lower undercut into the concrete collar
  const phiMin = -0.24
  const sinMin = Math.sin(phiMin)
  const ySpan = domeH / (1 - sinMin)
  const yEq = domeBaseY - ySpan * sinMin

  const evalEgg = (phi, theta, scale = 1.0) => {
    const cp = Math.cos(phi)
    const sp = Math.sin(phi)
    return [
      domeCX + scale * domeRx * cp * Math.cos(theta),
      yEq + scale * ySpan * sp,
      domeCZ + scale * domeRz * cp * Math.sin(theta)
    ]
  }

  // 7A. Elliptical Concrete Dome Collar ("Egg Cup" Drum) + Radial Cradles + Rim Uplights
  const SECTORS = 5
  const M = 5
  const N0 = SECTORS * M // 25 base vertices
  const theta0 = Math.PI / N0

  const collarOutS = 1.045
  const collarMidS = 1.015
  const collarInS = 0.955
  const collarY0 = yPodium
  const collarYTop = domeBaseY + H * 0.042
  const collarYFloor = domeBaseY - H * 0.004

  const cRing = (s, y) => {
    const pts = []
    for (let j = 0; j < N0; j++) {
      const th = theta0 + (2 * Math.PI * j) / N0
      pts.push([domeCX + s * domeRx * Math.cos(th), y, domeCZ + s * domeRz * Math.sin(th)])
    }
    return pts
  }

  const colOutBot = cRing(collarOutS, collarY0)
  const colOutTop = cRing(collarOutS, collarYTop)
  const colMidTop = cRing(collarMidS, collarYTop + H * 0.008)
  const colInFloor = cRing(collarInS, collarYFloor)

  for (let j = 0; j < N0; j++) {
    const jn = (j + 1) % N0
    const th = theta0 + (2 * Math.PI * (j + 0.5)) / N0
    const sunDot = Math.cos(th) * 0.45 + Math.sin(th) * 0.55
    const wallCol = mixCol(COL_CONC_MID, COL_CONC_BRIGHT, 0.5 + sunDot * 0.35)
    // Outer curved concrete collar drum
    b.quad(colOutBot[j], colOutBot[jn], colOutTop[jn], colOutTop[j], wallCol)
    // Sloped concrete coping rim
    b.quad(colOutTop[j], colOutTop[jn], colMidTop[jn], colMidTop[j], COL_CONC_BRIGHT)
    // Dark recessed inner shadow trough cradling the egg undercut
    b.quad(colMidTop[j], colMidTop[jn], colInFloor[jn], colInFloor[j], COL_CONC_DARK)
  }

  // 10 radial concrete cradle buttresses & tucked warm perimeter rim uplights around the collar
  for (let i = 0; i < 10; i++) {
    const th = (2 * Math.PI * i) / 10 + 0.15
    const cosT = Math.cos(th)
    const sinT = Math.sin(th)
    const bx = domeCX + domeRx * 1.055 * cosT
    const bz = domeCZ + domeRz * 1.055 * sinT
    const ry = -th
    slab(bx, yPodium, collarYTop + H * 0.004, bz, minHD * 0.042, minHD * 0.022, COL_CONC_MID, ry)

    const thL = th + Math.PI / 10
    const lx = domeCX + domeRx * 0.992 * Math.cos(thL)
    const lz = domeCZ + domeRz * 0.992 * Math.sin(thL)
    glowSlab(lx, domeBaseY + H * 0.008, domeBaseY + H * 0.026, lz, minHD * 0.02, minHD * 0.068, COL_GLOW_WARM, -thL)
  }

  // 7B. Geodesic 5-Sector Frequency-5 Egg Dome (175 Equilateral 3D Beveled Triangular Panels)
  // Upper rings r = 0..M (phi = 0..PI/2) + undercut ring r = -1 (phi = phiMin)
  const ringPhis = []
  for (let r = 0; r <= M; r++) {
    ringPhis.push(Math.PI * 0.5 * Math.pow(r / M, 1.18))
  }

  const buildRings = scale => {
    const rings = []
    for (let r = 0; r < M; r++) {
      const n = SECTORS * (M - r)
      const phi = ringPhis[r]
      const pts = []
      for (let j = 0; j < n; j++) {
        const th = theta0 + (2 * Math.PI * j) / n
        pts.push(evalEgg(phi, th, scale))
      }
      rings.push(pts)
    }
    rings.push([evalEgg(Math.PI * 0.5, 0, scale)])

    const under = []
    for (let j = 0; j < N0; j++) {
      const th = theta0 + (2 * Math.PI * (j + 0.5)) / N0
      under.push(evalEgg(phiMin, th, scale))
    }
    return { rings, under }
  }

  const outerShell = buildRings(1.0)
  const bevelShell = buildRings(0.974)
  const grooveShell = buildRings(0.978)

  const lerp3 = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]

  // Emit one genuine 3D beveled precast triangular panel + inner dark groove shadow facet
  const emitPanel = (aO, bO, cO, aB, bB, cB, aG, bG, cG, id, isUndercut) => {
    // Inner dark shadow groove backing (completely prevents gaps, zero coplanar overlap)
    b.tri(aG, bG, cG, COL_DOME_GROOVE)

    const cenO = [(aO[0] + bO[0] + cO[0]) / 3, (aO[1] + bO[1] + cO[1]) / 3, (aO[2] + bO[2] + cO[2]) / 3]
    const cenB = [(aB[0] + bB[0] + cB[0]) / 3, (aB[1] + bB[1] + cB[1]) / 3, (aB[2] + bB[2] + cB[2]) / 3]

    // Normalized height & subtle deterministic precast concrete/ceramic panel variation
    const ny = clamp((cenO[1] - domeBaseY) / Math.max(domeH, 0.001), 0, 1)
    const hash = Math.sin(id * 12.9898 + 78.233) * 43758.5453
    const jitter = (hash - Math.floor(hash) - 0.5) * 0.048

    // Gentle sfumato atmospheric gradient: cool shadow-lit lower undercut -> warm sunlit crown
    let baseCol = mixCol(COL_DOME_COOL, COL_DOME_MID, clamp(ny * 1.45, 0, 1))
    baseCol = mixCol(baseCol, COL_DOME_SUN, clamp((ny - 0.25) * 1.15, 0, 1))
    if (isUndercut) {
      baseCol = mixCol(COL_DOME_COOL, COL_CONC_SHADE, 0.22)
    }
    const faceCol = scaleCol(baseCol, 1.0 + jitter, (1 - ny) * 0.35)

    // Inset proud outer face & bevel foot for razor-sharp triangular panel joints
    const tFace = 0.088
    const tFoot = 0.024
    const p0 = lerp3(aO, cenO, tFace)
    const p1 = lerp3(bO, cenO, tFace)
    const p2 = lerp3(cO, cenO, tFace)
    const q0 = lerp3(aB, cenB, tFoot)
    const q1 = lerp3(bB, cenB, tFoot)
    const q2 = lerp3(cB, cenB, tFoot)

    b.tri(p0, p1, p2, faceCol)

    // Shaded 3D bevel walls catching light & defining crisp recessed panel seams
    const bevLight = scaleCol(baseCol, 0.9, 0.35)
    const bevShade = scaleCol(baseCol, 0.76, 0.75)
    const bevMid = scaleCol(baseCol, 0.83, 0.55)

    b.quad(p0, p1, q1, q0, bevShade)
    b.quad(p1, p2, q2, q1, bevMid)
    b.quad(p2, p0, q0, q2, bevLight)
  }

  let panelId = 1

  // Upper 5-sector geodesic hemisphere (125 panels)
  for (let r = 0; r < M; r++) {
    const k = M - r
    const nA = SECTORS * k
    const nB = SECTORS * (k - 1)
    const rOA = outerShell.rings[r]
    const rOB = outerShell.rings[r + 1]
    const rBA = bevelShell.rings[r]
    const rBB = bevelShell.rings[r + 1]
    const rGA = grooveShell.rings[r]
    const rGB = grooveShell.rings[r + 1]

    for (let s = 0; s < SECTORS; s++) {
      for (let i = 0; i < k; i++) {
        const a0 = (s * k + i) % nA
        const a1 = (s * k + i + 1) % nA
        const b0 = k === 1 ? 0 : (s * (k - 1) + i) % nB
        emitPanel(rOA[a0], rOA[a1], rOB[b0], rBA[a0], rBA[a1], rBB[b0], rGA[a0], rGA[a1], rGB[b0], panelId++, false)

        if (i < k - 1) {
          const b1 = (s * (k - 1) + i + 1) % nB
          emitPanel(rOA[a1], rOB[b1], rOB[b0], rBA[a1], rBB[b1], rBB[b0], rGA[a1], rGB[b1], rGB[b0], panelId++, false)
        }
      }
    }
  }

  // Lower egg-shaped undercut band (50 panels tucking cleanly into the collar)
  const rO0 = outerShell.rings[0]
  const rB0 = bevelShell.rings[0]
  const rG0 = grooveShell.rings[0]
  const uO = outerShell.under
  const uB = bevelShell.under
  const uG = grooveShell.under

  for (let j = 0; j < N0; j++) {
    const jn = (j + 1) % N0
    emitPanel(rO0[j], rO0[jn], uO[j], rB0[j], rB0[jn], uB[j], rG0[j], rG0[jn], uG[j], panelId++, true)
    emitPanel(uO[j], rO0[jn], uO[jn], uB[j], rB0[jn], uB[jn], uG[j], rG0[jn], uG[jn], panelId++, true)
  }

  // 7C. Subtle Architectural Crown Cap & Maintenance Ring at Exact Apex (y = H)
  const crownR = Math.min(domeRx, domeRz) * 0.115
  const crownY0 = domeTopY - H * 0.006
  const crownY1 = H * 0.995
  cyl(domeCX, crownY0, crownY1, domeCZ, crownR * 0.92, crownR, COL_CONC_BRIGHT, 15)
  cyl(domeCX, crownY1 - H * 0.003, H, domeCZ, crownR * 0.56, crownR * 0.64, COL_CONC_DARK, 10)
}

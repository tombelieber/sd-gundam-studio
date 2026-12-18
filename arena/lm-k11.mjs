export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const U = Math.min(W, D)
  const eps = H * 0.00045

  // Bronze facade and terraced planting.
  const BRONZE_DEEP = 0x241d19
  const BRONZE_DARK = 0x372c25
  const BRONZE_MID = 0x4e3f34
  const BRONZE_WARM = 0x6b5645
  const CHAMPAGNE = 0x947c62
  const LIMESTONE = 0xa99882
  const STONE_SHADE = 0x827360

  const GLASS_DEEP = 0x253746
  const GLASS_COOL = 0x3a5368
  const GLASS_SKY = 0x517089
  const GLASS_HIGH = 0x6485a0

  const GARDEN_DARK = 0x274430
  const GARDEN_LEAF = 0x3c6344

  const GLOW_WARM = 0xffe0a3
  const GLOW_SOFT = 0xf4c77b
  const GLOW_APEX = 0xfff1cc

  const boxY = (x, y0, y1, z, w, d, c, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    b.box(x, (y0 + y1) * 0.5, z, w, h, d, c, ry, rx, rz)
  }

  const glowY = (x, y0, y1, z, w, d, c, ry = 0, rx = 0, rz = 0) => {
    const h = y1 - y0
    if (h <= 0 || w <= 0 || d <= 0) return
    b.glow(x, (y0 + y1) * 0.5, z, w, h, d, c, ry, rx, rz)
  }

  const addParapet = (cx, cz, y0, y1, pw, pd, t, c) => {
    boxY(cx, y0, y1, cz + (pd - t) * 0.5, pw, t, c)
    boxY(cx, y0, y1, cz - (pd - t) * 0.5, pw, t, c)
    const innerD = pd - 2 * t
    if (innerD > 0) {
      boxY(cx + (pw - t) * 0.5, y0 + eps, y1 - eps, cz, t, innerD, c)
      boxY(cx - (pw - t) * 0.5, y0 + eps, y1 - eps, cz, t, innerD, c)
    }
  }

  const addPlanter = (x, y0, z, w, d, hTrough, hFoliage) => {
    boxY(x, y0, y0 + hTrough, z, w, d, BRONZE_DARK)
    const pad = Math.min(w, d) * 0.12
    boxY(x, y0 + hTrough, y0 + hTrough + hFoliage, z, w - pad * 2, d - pad * 2, GARDEN_DARK)
    boxY(
      x,
      y0 + hTrough + hFoliage * 0.45,
      y0 + hTrough + hFoliage * 1.32,
      z,
      (w - pad * 2) * 0.78,
      (d - pad * 2) * 0.78,
      GARDEN_LEAF
    )
  }

  // Sculpted Rosewood / KPF notched-corner glazing core with zero coplanar overlap
  const addSteppedCore = (cx, cz, y0, y1, tw, td, cCorner, cMain, cAccent) => {
    boxY(cx, y0, y1, cz, tw * 0.93, td * 0.93, cCorner)
    boxY(cx, y0 + eps, y1 - eps, cz, tw * 0.78, td, cMain)
    boxY(cx, y0 + eps * 2, y1 - eps * 2, cz, tw, td * 0.78, cMain)
    if (cAccent !== undefined) {
      const stripOff = U * 0.0045
      boxY(cx, y0 + eps * 3, y1 - eps * 3, cz, tw * 0.34, td + stripOff * 2, cAccent)
      boxY(cx, y0 + eps * 4, y1 - eps * 4, cz, tw + stripOff * 2, td * 0.34, cAccent)
    }
  }

  // Monumental corner pilasters & rhythmic vertical dark bronze facade fins
  const addTowerCladding = (
    cx,
    cz,
    y0,
    y1,
    tw,
    td,
    nX,
    nZ,
    finW,
    finD,
    cornerSize,
    cFin,
    cCorner,
    addCornerRibs = false
  ) => {
    const cornerX = tw * 0.445
    const cornerZ = td * 0.445
    const signs = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ]
    for (let i = 0; i < 4; i++) {
      const sx = signs[i][0]
      const sz = signs[i][1]
      boxY(cx + sx * cornerX, y0, y1, cz + sz * cornerZ, cornerSize, cornerSize, cCorner)
      if (addCornerRibs) {
        boxY(
          cx + sx * (cornerX + cornerSize * 0.36),
          y0 + eps,
          y1 - eps,
          cz + sz * (cornerZ + cornerSize * 0.36),
          cornerSize * 0.36,
          cornerSize * 0.36,
          BRONZE_WARM
        )
      }
    }

    // North & South vertical bronze fins on proud N/S pavilion
    const spanX = tw * 0.7
    const zPos = td * 0.5 + finD * 0.28
    for (let i = 0; i < nX; i++) {
      const t = nX === 1 ? 0 : i / (nX - 1) - 0.5
      const fx = cx + t * spanX
      const isEdge = i === 0 || i === nX - 1
      const fw = isEdge ? finW * 1.25 : finW
      const col = isEdge ? BRONZE_MID : cFin
      boxY(fx, y0 + eps, y1 - eps, cz + zPos, fw, finD, col)
      boxY(fx, y0 + eps, y1 - eps, cz - zPos, fw, finD, col)
    }

    // East & West vertical bronze fins on proud E/W pavilion
    const spanZ = td * 0.7
    const xPos = tw * 0.5 + finD * 0.28
    for (let i = 0; i < nZ; i++) {
      const t = nZ === 1 ? 0 : i / (nZ - 1) - 0.5
      const fz = cz + t * spanZ
      const isEdge = i === 0 || i === nZ - 1
      const fw = isEdge ? finW * 1.25 : finW
      const col = isEdge ? BRONZE_MID : cFin
      boxY(cx + xPos, y0 + eps, y1 - eps, fz, finD, fw, col)
      boxY(cx - xPos, y0 + eps, y1 - eps, fz, finD, fw, col)
    }
  }

  // Horizontal bronze spandrel ledges sitting cleanly behind vertical fins
  const addSpandrels = (cx, cz, y0, y1, count, tw, td, spOut, spH, cSpandrel) => {
    const sw = tw + spOut * 2
    const sd = td + spOut * 2
    for (let i = 1; i <= count; i++) {
      const ym = y0 + ((y1 - y0) * i) / (count + 1)
      boxY(cx, ym - spH * 0.5, ym + spH * 0.5, cz, sw, sd, cSpandrel)
    }
  }

  // TIER 0: WATERFRONT CULTURAL PODIUM — K11 MUSEA & ARRIVAL BASE (0.00 - 0.14H)
  const yP0 = 0
  const yPlinth = H * 0.008
  const yMezz = H * 0.05
  const yPodCornice0 = H * 0.132
  const yPodTop = H * 0.14

  const pW = W * 0.96
  const pD = D * 0.93

  // Ground stone plinth & recessed podium glazing core
  boxY(0, yP0, yPlinth, 0, W * 0.99, D * 0.99, BRONZE_DEEP)
  boxY(0, yPlinth, yMezz, 0, pW * 0.93, pD * 0.92, GLASS_DEEP)
  boxY(0, yMezz, yPodCornice0, 0, pW * 0.955, pD * 0.955, GLASS_COOL)

  // Mezzanine stone-and-bronze horizontal shelf & upper bronze fascia belt
  boxY(0, yMezz - H * 0.004, yMezz + H * 0.005, 0, pW * 1.015, pD * 1.015, BRONZE_MID)
  boxY(0, yMezz + H * 0.005, yMezz + H * 0.008, 0, pW * 1.022, pD * 1.022, CHAMPAGNE)
  boxY(0, yPodCornice0 - H * 0.005, yPodCornice0, 0, pW * 1.01, pD * 1.01, BRONZE_WARM)

  // Ground colonnade piers along Harbour (+z), Salisbury Rd (-z), East (+x), West (-x)
  const pierW = U * 0.036
  const pierD = U * 0.044
  const colXCount = 8
  for (let i = 0; i < colXCount; i++) {
    const t = i / (colXCount - 1) - 0.5
    const px = t * pW * 0.92
    const isPortalGap = i === 3 || i === 4
    // Salisbury Rd (-z) full colonnade
    boxY(px, yPlinth, yMezz, -pD * 0.48, pierW, pierD, BRONZE_DARK)
    // Harbour front (+z) colonnade with central opening for grand cultural atrium portal
    if (!isPortalGap) {
      boxY(px, yPlinth, yMezz, pD * 0.48, pierW, pierD, BRONZE_DARK)
      // Warm travertine/limestone fluted pier inlays (signature K11 MUSEA waterfront warmth)
      boxY(px, yPlinth + eps, yMezz - eps, pD * 0.494, pierW * 0.52, pierD * 0.42, LIMESTONE)
    }
  }

  const colZCount = 5
  for (let i = 1; i < colZCount - 1; i++) {
    const t = i / (colZCount - 1) - 0.5
    const pz = t * pD * 0.88
    boxY(pW * 0.48, yPlinth, yMezz, pz, pierD, pierW, BRONZE_DARK)
    boxY(-pW * 0.48, yPlinth, yMezz, pz, pierD, pierW, BRONZE_DARK)
  }

  // Grand Harbour Cultural Atrium Portal (+z center, 0.008H -> 0.090H)
  const portW = pW * 0.28
  const portY1 = H * 0.088
  const portZ = pD * 0.488
  boxY(0, yPlinth, portY1, pD * 0.465, portW * 0.94, U * 0.045, GLASS_DEEP)
  glowY(0, yPlinth + H * 0.005, H * 0.052, pD * 0.478, portW * 0.68, U * 0.016, GLOW_WARM)
  // Monumental bronze portal jambs & champagne inner bevels
  const jambX = portW * 0.49
  boxY(-jambX, yPlinth, portY1 + H * 0.006, portZ, U * 0.042, U * 0.056, BRONZE_MID)
  boxY(jambX, yPlinth, portY1 + H * 0.006, portZ, U * 0.042, U * 0.056, BRONZE_MID)
  boxY(-jambX + U * 0.024, yPlinth + eps, portY1, portZ + U * 0.006, U * 0.016, U * 0.042, CHAMPAGNE)
  boxY(jambX - U * 0.024, yPlinth + eps, portY1, portZ + U * 0.006, U * 0.016, U * 0.042, CHAMPAGNE)
  // Cantilevered harbour arrival canopy & luminous soffit
  boxY(0, H * 0.054, H * 0.063, pD * 0.502, portW * 1.18, U * 0.072, BRONZE_DARK)
  boxY(0, H * 0.063, H * 0.067, pD * 0.504, portW * 1.2, U * 0.076, CHAMPAGNE)
  glowY(0, H * 0.051, H * 0.054, pD * 0.502, portW * 0.96, U * 0.036, GLOW_SOFT)
  // Sculptural diagonal bronze V-struts framing the cultural atrium portal
  const strutW = U * 0.014
  b.beam(
    [-jambX + U * 0.02, yPlinth + H * 0.004, portZ + U * 0.012],
    [-portW * 0.24, portY1, portZ + U * 0.012],
    strutW,
    BRONZE_WARM
  )
  b.beam(
    [jambX - U * 0.02, yPlinth + H * 0.004, portZ + U * 0.012],
    [portW * 0.24, portY1, portZ + U * 0.012],
    strutW,
    BRONZE_WARM
  )
  b.beam([-portW * 0.24, portY1, portZ + U * 0.012], [0, H * 0.064, portZ + U * 0.016], strutW * 0.9, CHAMPAGNE)
  b.beam([portW * 0.24, portY1, portZ + U * 0.012], [0, H * 0.064, portZ + U * 0.016], strutW * 0.9, CHAMPAGNE)

  // North Salisbury Rd Arrival Canopy (-z)
  boxY(0, yPlinth, H * 0.048, -pD * 0.468, pW * 0.24, U * 0.032, GLASS_DEEP)
  boxY(0, H * 0.046, H * 0.054, -pD * 0.498, pW * 0.3, U * 0.06, BRONZE_MID)
  glowY(0, H * 0.043, H * 0.046, -pD * 0.496, pW * 0.24, U * 0.026, GLOW_SOFT)

  // Upper Podium Sculpted K11 MUSEA Bronze Wave-Fin Screen (0.055H -> 0.132H)
  const podFinY0 = yMezz + H * 0.008
  const podFinY1 = yPodCornice0 - H * 0.005
  const frontFinN = 13
  for (let i = 0; i < frontFinN; i++) {
    const t = i / (frontFinN - 1) - 0.5
    const fx = t * pW * 0.92
    const wave = Math.cos(t * Math.PI * 2.2)
    const fd = U * (0.028 + 0.014 * Math.max(0, wave))
    const isPortalZone = Math.abs(fx) < portW * 0.44
    const fy0 = isPortalZone ? portY1 + H * 0.004 : podFinY0
    const col = Math.abs(t) < 0.2 ? BRONZE_WARM : i % 2 === 0 ? BRONZE_DARK : STONE_SHADE
    boxY(fx, fy0, podFinY1, pD * 0.482 + fd * 0.25, U * 0.019, fd, col)
  }
  const backFinN = 9
  for (let i = 0; i < backFinN; i++) {
    const t = i / (backFinN - 1) - 0.5
    const fx = t * pW * 0.9
    boxY(fx, podFinY0, podFinY1, -pD * 0.486, U * 0.021, U * 0.032, i % 2 === 0 ? BRONZE_DARK : BRONZE_MID)
  }
  const sideFinN = 7
  for (let i = 0; i < sideFinN; i++) {
    const t = i / (sideFinN - 1) - 0.5
    const fz = t * pD * 0.88
    const wave = 0.5 + 0.5 * Math.cos(t * Math.PI * 1.8)
    const fd = U * (0.024 + 0.012 * wave)
    const col = i % 2 === 0 ? BRONZE_DARK : STONE_SHADE
    boxY(pW * 0.484 + fd * 0.22, podFinY0, podFinY1, fz, fd, U * 0.02, col)
    boxY(-pW * 0.484 - fd * 0.22, podFinY0, podFinY1, fz, fd, U * 0.02, col)
  }

  // Grand Podium Roof Cornice Slab, Bronze Parapet & Subtropical Harbour Sky Gardens
  boxY(0, yPodCornice0, yPodTop, 0, W * 0.992, D * 0.992, BRONZE_DARK)
  addParapet(0, 0, yPodTop, yPodTop + H * 0.01, W * 0.985, D * 0.985, U * 0.018, BRONZE_MID)
  // Harbour-front (+z) & West/East podium landscaped terrace planters
  addPlanter(-W * 0.24, yPodTop, D * 0.415, W * 0.36, D * 0.085, H * 0.007, H * 0.009)
  addPlanter(W * 0.22, yPodTop, D * 0.415, W * 0.38, D * 0.085, H * 0.007, H * 0.009)
  addPlanter(-W * 0.425, yPodTop, D * 0.06, W * 0.075, D * 0.52, H * 0.007, H * 0.008)

  // MAIN ROSEWOOD / K11 ATELIER TOWER AXIS (subtle west-north offset for harbour-east cascade)
  const cx = -W * 0.045
  const cz = -D * 0.028

  // TIER 1: LOWER TERRACED SHOULDER & EAST CASCADE WING (0.140H -> 0.255H)
  const y1_0 = yPodTop
  const y1_1 = H * 0.255
  const w1 = W * 0.76
  const d1 = D * 0.76

  addSteppedCore(cx, cz, y1_0, y1_1 - H * 0.007, w1, d1, GLASS_DEEP, GLASS_COOL, GLASS_SKY)
  addTowerCladding(
    cx,
    cz,
    y1_0,
    y1_1 - H * 0.007,
    w1,
    d1,
    7,
    5,
    U * 0.018,
    U * 0.03,
    U * 0.044,
    BRONZE_DARK,
    BRONZE_MID,
    false
  )
  addSpandrels(cx, cz, y1_0, y1_1 - H * 0.007, 2, w1, d1, U * 0.014, H * 0.006, BRONZE_DARK)

  // Asymmetric East Cascade Terrace Wing (K11 ARTUS stepped waterfront volume, 0.140H -> 0.208H)
  const eW = W * 0.16
  const eD = D * 0.62
  const eX = cx + w1 * 0.5 + eW * 0.34
  const eYMid = H * 0.174
  const eYTop = H * 0.206
  boxY(eX, y1_0, eYTop - H * 0.006, cz, eW * 0.92, eD * 0.94, GLASS_DEEP)
  boxY(eX, eYMid - H * 0.003, eYMid + H * 0.003, cz, eW * 1.04, eD * 1.02, BRONZE_MID)
  boxY(eX, eYTop - H * 0.006, eYTop, cz, eW * 1.06, eD * 1.04, BRONZE_DARK)
  glowY(eX + eW * 0.34, eYMid + H * 0.003, eYTop - H * 0.008, cz, U * 0.01, eD * 0.66, GLOW_SOFT)
  for (let i = 0; i < 4; i++) {
    const t = i / 3 - 0.5
    boxY(eX + eW * 0.47, y1_0 + eps, eYTop - H * 0.006, cz + t * eD * 0.88, U * 0.022, U * 0.02, BRONZE_DARK)
  }
  // Sculpted bronze terrace pergola beams & garden bed atop the East Cascade Wing
  for (let i = 0; i < 3; i++) {
    const pz = cz + (i - 1) * eD * 0.28
    b.beam([cx + w1 * 0.46, eYTop + H * 0.012, pz], [eX + eW * 0.46, eYTop + H * 0.012, pz], U * 0.012, BRONZE_WARM)
  }
  addPlanter(eX + eW * 0.06, eYTop, cz, eW * 0.72, eD * 0.78, H * 0.006, H * 0.008)

  // Tier 1 Top Cornice, Parapet, Harbour/East Terrace Planters & Subtle Warm Uplights
  boxY(cx, y1_1 - H * 0.007, y1_1, cz, w1 + U * 0.044, d1 + U * 0.044, BRONZE_DARK)
  boxY(cx, y1_1 - H * 0.009, y1_1 - H * 0.007, cz, w1 + U * 0.05, d1 + U * 0.05, CHAMPAGNE)
  addParapet(cx, cz, y1_1, y1_1 + H * 0.009, w1 + U * 0.032, d1 + U * 0.032, U * 0.015, BRONZE_MID)
  addPlanter(cx, y1_1, cz + d1 * 0.44, w1 * 0.62, d1 * 0.08, H * 0.005, H * 0.007)
  addPlanter(cx + w1 * 0.44, y1_1, cz, w1 * 0.08, d1 * 0.56, H * 0.005, H * 0.007)
  glowY(cx, y1_1 - H * 0.011, y1_1 - H * 0.008, cz + d1 * 0.505, w1 * 0.58, U * 0.01, GLOW_SOFT)
  glowY(cx, y1_1 - H * 0.011, y1_1 - H * 0.008, cz - d1 * 0.505, w1 * 0.58, U * 0.01, GLOW_SOFT)

  // TIER 2: LOWER-MID TOWER SHAFT — K11 ATELIER OFFICES (0.255H -> 0.522H)
  const y2_0 = y1_1
  const y2_ref0 = H * 0.484
  const y2_ref1 = H * 0.514
  const y2_1 = H * 0.522
  const w2 = W * 0.63
  const d2 = D * 0.63

  addSteppedCore(cx, cz, y2_0, y2_ref0, w2, d2, GLASS_DEEP, GLASS_COOL, GLASS_SKY)
  addTowerCladding(cx, cz, y2_0, y2_ref0, w2, d2, 6, 4, U * 0.016, U * 0.028, U * 0.042, BRONZE_DARK, BRONZE_MID, true)
  addSpandrels(cx, cz, y2_0, y2_ref0, 6, w2, d2, U * 0.013, H * 0.005, BRONZE_DARK)

  // Refuge / MEP Louver Band #1 (0.484H -> 0.514H) — iconic Hong Kong high-rise dark recessed break
  boxY(cx, y2_ref0, y2_ref1, cz, w2 * 0.92, d2 * 0.92, BRONZE_DEEP)
  for (let i = 0; i < 3; i++) {
    const ly = y2_ref0 + ((y2_ref1 - y2_ref0) * (i + 0.5)) / 3
    boxY(cx, ly - H * 0.0022, ly + H * 0.0022, cz, w2 * 0.975, d2 * 0.975, BRONZE_MID)
  }
  const ref2Signs = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1]
  ]
  for (let i = 0; i < 4; i++) {
    boxY(
      cx + ref2Signs[i][0] * w2 * 0.445,
      y2_ref0,
      y2_ref1,
      cz + ref2Signs[i][1] * d2 * 0.445,
      U * 0.044,
      U * 0.044,
      BRONZE_DARK
    )
  }

  // Mid-Tower Setback Cornice & Sky Terrace (0.514H -> 0.522H)
  boxY(cx, y2_ref1, y2_1, cz, w2 + U * 0.042, d2 + U * 0.042, BRONZE_DARK)
  boxY(cx, y2_ref1 - H * 0.0025, y2_ref1, cz, w2 + U * 0.048, d2 + U * 0.048, CHAMPAGNE)
  addParapet(cx, cz, y2_1, y2_1 + H * 0.009, w2 + U * 0.03, d2 + U * 0.03, U * 0.014, BRONZE_MID)
  addPlanter(cx, y2_1, cz + d2 * 0.445, w2 * 0.58, d2 * 0.075, H * 0.005, H * 0.007)
  addPlanter(cx + w2 * 0.445, y2_1, cz, w2 * 0.075, d2 * 0.52, H * 0.005, H * 0.007)
  glowY(cx, y2_ref1 - H * 0.004, y2_ref1 - H * 0.001, cz + d2 * 0.495, w2 * 0.54, U * 0.01, GLOW_SOFT)
  glowY(cx, y2_ref1 - H * 0.004, y2_ref1 - H * 0.001, cz - d2 * 0.495, w2 * 0.54, U * 0.01, GLOW_SOFT)

  // TIER 3: MID-UPPER TOWER SETBACK — ROSEWOOD HOTEL (0.522H -> 0.724H)
  const y3_0 = y2_1
  const y3_ref0 = H * 0.692
  const y3_ref1 = H * 0.716
  const y3_1 = H * 0.724
  const w3 = W * 0.51
  const d3 = D * 0.51

  addSteppedCore(cx, cz, y3_0, y3_ref0, w3, d3, GLASS_DEEP, GLASS_SKY, GLASS_HIGH)
  // Subtle recessed central vertical bronze-glass spine slot on Harbour/North elevations
  boxY(cx, y3_0 + eps * 5, y3_ref0 - eps * 5, cz, w3 * 0.09, d3 + U * 0.01, GLASS_DEEP)
  addTowerCladding(cx, cz, y3_0, y3_ref0, w3, d3, 6, 4, U * 0.014, U * 0.025, U * 0.038, BRONZE_DARK, BRONZE_MID, false)
  addSpandrels(cx, cz, y3_0, y3_ref0, 4, w3, d3, U * 0.012, H * 0.0046, BRONZE_DARK)
  // Warm champagne-bronze mid-hotel architectural belt
  const y3Mid = (y3_0 + y3_ref0) * 0.5
  boxY(cx, y3Mid - H * 0.003, y3Mid + H * 0.003, cz, w3 + U * 0.028, d3 + U * 0.028, CHAMPAGNE)

  // Manor Club / Sky-Lobby Transfer Band #2 (0.692H -> 0.716H)
  boxY(cx, y3_ref0, y3_ref1, cz, w3 * 0.9, d3 * 0.9, BRONZE_DEEP)
  glowY(cx, y3_ref0 + H * 0.004, y3_ref1 - H * 0.004, cz, w3 * 0.74, d3 * 0.94, GLOW_SOFT)
  glowY(cx, y3_ref0 + H * 0.004, y3_ref1 - H * 0.004, cz, w3 * 0.94, d3 * 0.74, GLOW_SOFT)
  boxY(cx, y3_ref0 + H * 0.007, y3_ref0 + H * 0.01, cz, w3 * 0.97, d3 * 0.97, BRONZE_MID)
  boxY(cx, y3_ref1 - H * 0.01, y3_ref1 - H * 0.007, cz, w3 * 0.97, d3 * 0.97, BRONZE_MID)
  for (let i = 0; i < 4; i++) {
    boxY(
      cx + ref2Signs[i][0] * w3 * 0.445,
      y3_ref0,
      y3_ref1,
      cz + ref2Signs[i][1] * d3 * 0.445,
      U * 0.04,
      U * 0.04,
      BRONZE_DARK
    )
  }

  // Upper Setback Cornice & Sky Terrace (0.716H -> 0.724H)
  boxY(cx, y3_ref1, y3_1, cz, w3 + U * 0.038, d3 + U * 0.038, BRONZE_DARK)
  boxY(cx, y3_ref1 - H * 0.0022, y3_ref1, cz, w3 + U * 0.044, d3 + U * 0.044, CHAMPAGNE)
  addParapet(cx, cz, y3_1, y3_1 + H * 0.008, w3 + U * 0.026, d3 + U * 0.026, U * 0.013, BRONZE_MID)
  addPlanter(cx, y3_1, cz + d3 * 0.445, w3 * 0.54, d3 * 0.072, H * 0.0045, H * 0.0065)
  addPlanter(cx - w3 * 0.445, y3_1, cz, w3 * 0.072, d3 * 0.48, H * 0.0045, H * 0.0065)

  // TIER 4: UPPER TOWER SETBACK — ROSEWOOD RESIDENCES (0.724H -> 0.875H)
  const y4_0 = y3_1
  const y4_c0 = H * 0.868
  const y4_1 = H * 0.875
  const w4 = W * 0.395
  const d4 = D * 0.395

  addSteppedCore(cx, cz, y4_0, y4_c0, w4, d4, GLASS_COOL, GLASS_SKY, GLASS_HIGH)
  addTowerCladding(cx, cz, y4_0, y4_c0, w4, d4, 4, 4, U * 0.013, U * 0.023, U * 0.034, BRONZE_DARK, BRONZE_MID, false)
  addSpandrels(cx, cz, y4_0, y4_c0, 3, w4, d4, U * 0.011, H * 0.0044, BRONZE_DARK)

  // Asymmetric West Penthouse Terrace Shoulder (0.724H -> 0.806H) — Rosewood's sculpted terraced profile
  const shW = W * 0.068
  const shD = d4 * 0.82
  const shX = cx - w4 * 0.5 - shW * 0.34
  const shY1 = H * 0.806
  boxY(shX, y4_0, shY1 - H * 0.005, cz, shW * 0.92, shD * 0.92, GLASS_SKY)
  boxY(shX, (y4_0 + shY1) * 0.5 - H * 0.0025, (y4_0 + shY1) * 0.5 + H * 0.0025, cz, shW * 1.04, shD * 1.02, BRONZE_DARK)
  boxY(shX, shY1 - H * 0.005, shY1, cz, shW * 1.08, shD * 1.06, BRONZE_MID)
  for (let i = 0; i < 3; i++) {
    const sz = cz + (i - 1) * shD * 0.36
    boxY(shX - shW * 0.47, y4_0 + eps, shY1 - H * 0.005, sz, U * 0.018, U * 0.014, BRONZE_DARK)
  }
  addPlanter(shX - shW * 0.05, shY1, cz, shW * 0.68, shD * 0.72, H * 0.0045, H * 0.006)

  // Crown Base Cornice & Parapet (0.868H -> 0.875H)
  boxY(cx, y4_c0, y4_1, cz, w4 + U * 0.036, d4 + U * 0.036, BRONZE_DARK)
  boxY(cx, y4_c0 - H * 0.0022, y4_c0, cz, w4 + U * 0.042, d4 + U * 0.042, CHAMPAGNE)
  addParapet(cx, cz, y4_1, y4_1 + H * 0.007, w4 + U * 0.024, d4 + U * 0.024, U * 0.012, BRONZE_MID)
  glowY(cx, y4_c0 - H * 0.004, y4_c0 - H * 0.001, cz + d4 * 0.495, w4 * 0.6, U * 0.009, GLOW_WARM)
  glowY(cx, y4_c0 - H * 0.004, y4_c0 - H * 0.001, cz - d4 * 0.495, w4 * 0.6, U * 0.009, GLOW_WARM)

  // TIER 5: MONUMENTAL SCULPTED TERRACED CROWN & SKY LANTERN (0.875H -> 1.000H)

  // 5A: Lower Crown Illuminated Colonnade Lantern (0.875H -> 0.946H)
  const y5a0 = y4_1
  const y5aC = H * 0.94
  const y5a1 = H * 0.946
  const w5a = W * 0.305
  const d5a = D * 0.305

  // Inner dark bronze structural core + warm champagne glowing lantern planes recessed cleanly behind fins
  boxY(cx, y5a0, y5aC, cz, w5a * 0.82, d5a * 0.82, BRONZE_DEEP)
  glowY(cx, y5a0 + H * 0.006, y5aC - H * 0.005, cz, w5a * 0.72, d5a * 0.92, GLOW_WARM)
  glowY(cx, y5a0 + H * 0.007, y5aC - H * 0.006, cz, w5a * 0.92, d5a * 0.72, GLOW_WARM)

  // Mid-crown bronze horizontal ring beam
  const y5aMid = (y5a0 + y5aC) * 0.5
  boxY(cx, y5aMid - H * 0.0028, y5aMid + H * 0.0028, cz, w5a * 1.01, d5a * 1.01, BRONZE_DARK)

  // Monumental dark bronze vertical lantern fins (casting crisp vertical rhythm over the glowing core)
  const crFinW = U * 0.012
  const crFinD = U * 0.024
  for (let i = 0; i < 5; i++) {
    const t = i / 4 - 0.5
    const fx = cx + t * w5a * 0.72
    boxY(fx, y5a0 + eps, y5aC - eps, cz + d5a * 0.5 + crFinD * 0.2, crFinW, crFinD, BRONZE_DARK)
    boxY(fx, y5a0 + eps, y5aC - eps, cz - d5a * 0.5 - crFinD * 0.2, crFinW, crFinD, BRONZE_DARK)
  }
  for (let i = 0; i < 4; i++) {
    const t = i / 3 - 0.5
    const fz = cz + t * d5a * 0.68
    boxY(cx + w5a * 0.5 + crFinD * 0.2, y5a0 + eps, y5aC - eps, fz, crFinD, crFinW, BRONZE_DARK)
    boxY(cx - w5a * 0.5 - crFinD * 0.2, y5a0 + eps, y5aC - eps, fz, crFinD, crFinW, BRONZE_DARK)
  }

  // 4 Monumental Corner Crown Buttress Finials rising proudly past the lower crown cornice
  for (let i = 0; i < 4; i++) {
    boxY(
      cx + ref2Signs[i][0] * w5a * 0.455,
      y5a0,
      y5a1 + H * 0.009,
      cz + ref2Signs[i][1] * d5a * 0.455,
      U * 0.032,
      U * 0.032,
      BRONZE_MID
    )
  }

  // Lower Crown Cornice Cap & Champagne Trim
  boxY(cx, y5aC, y5a1, cz, w5a + U * 0.034, d5a + U * 0.034, BRONZE_DARK)
  boxY(cx, y5aC - H * 0.002, y5aC, cz, w5a + U * 0.04, d5a + U * 0.04, CHAMPAGNE)

  // 5B: Upper Crown Sky-Lantern Pavilion (0.946H -> 0.986H)
  const y5b0 = y5a1
  const y5bC = H * 0.98
  const y5b1 = H * 0.986
  const w5b = W * 0.205
  const d5b = D * 0.205

  boxY(cx, y5b0, y5bC, cz, w5b * 0.8, d5b * 0.8, BRONZE_DEEP)
  glowY(cx, y5b0 + H * 0.004, y5bC - H * 0.003, cz, w5b * 0.88, d5b * 0.88, GLOW_APEX)

  // Crisp bronze vertical fins around upper sky-lantern
  const upFinW = U * 0.011
  const upFinD = U * 0.02
  for (let i = 0; i < 3; i++) {
    const t = i / 2 - 0.5
    const fx = cx + t * w5b * 0.66
    const fz = cz + t * d5b * 0.66
    boxY(fx, y5b0 + eps, y5bC - eps, cz + d5b * 0.5 + upFinD * 0.15, upFinW, upFinD, BRONZE_DARK)
    boxY(fx, y5b0 + eps, y5bC - eps, cz - d5b * 0.5 - upFinD * 0.15, upFinW, upFinD, BRONZE_DARK)
    boxY(cx + w5b * 0.5 + upFinD * 0.15, y5b0 + eps, y5bC - eps, fz, upFinD, upFinW, BRONZE_DARK)
    boxY(cx - w5b * 0.5 - upFinD * 0.15, y5b0 + eps, y5bC - eps, fz, upFinD, upFinW, BRONZE_DARK)
  }

  // Structural diagonal crown corner bracing framing the upper lantern
  const braceT = U * 0.011
  for (let i = 0; i < 4; i++) {
    const sx = ref2Signs[i][0]
    const sz = ref2Signs[i][1]
    b.beam(
      [cx + sx * w5a * 0.43, y5b0, cz + sz * d5a * 0.43],
      [cx + sx * w5b * 0.46, y5bC, cz + sz * d5b * 0.46],
      braceT,
      BRONZE_WARM
    )
  }

  // Upper Crown Projecting Bronze Cornice & Champagne Ring
  boxY(cx, y5bC, y5b1, cz, w5b + U * 0.03, d5b + U * 0.03, BRONZE_DARK)
  boxY(cx, y5bC - H * 0.0018, y5bC, cz, w5b + U * 0.036, d5b + U * 0.036, CHAMPAGNE)

  // 5C: Rooftop Apex Cap, Architectural Crest & Slender Masts (0.986H -> 1.000H)
  const w5c = W * 0.135
  const d5c = D * 0.135
  const yCap = H * 0.994

  boxY(cx, y5b1, yCap, cz, w5c, d5c, BRONZE_DEEP)
  glowY(cx, y5b1 + H * 0.0015, yCap - H * 0.0015, cz, w5c * 1.05, d5c * 0.62, GLOW_APEX)
  addParapet(cx, cz, y5b1, H * 0.992, w5b + U * 0.018, d5b + U * 0.018, U * 0.01, BRONZE_MID)

  // Twin sculpted dark-bronze architectural crown crest blades reaching exact y = H
  boxY(cx, yCap, H, cz + d5c * 0.34, w5c * 0.92, U * 0.014, BRONZE_WARM)
  boxY(cx, yCap, H, cz - d5c * 0.34, w5c * 0.92, U * 0.014, BRONZE_WARM)

  // Twin slender rooftop pinnacle lightning/comms masts reaching exact y = H
  const mastH = H - y5b1
  b.cylinder(cx - w5c * 0.28, y5b1 + mastH * 0.5, cz - d5c * 0.14, U * 0.0022, U * 0.0052, mastH, CHAMPAGNE, 8)
  b.cylinder(cx + w5c * 0.28, y5b1 + mastH * 0.5, cz + d5c * 0.14, U * 0.002, U * 0.0046, mastH * 0.88, BRONZE_WARM, 8)
}

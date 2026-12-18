export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h

  // Color palette: sunlit champagne-gold cladding balanced by cool harbour-sky glass and dark louvers
  const GOLD_BRIGHT = 0xe6cf97
  const GOLD_MAIN = 0xb89967
  const GOLD_WARM = 0x957b54
  const CHAMPAGNE = 0xd9c9a3
  const BRONZE_DARK = 0x594730

  const GRANITE_LT = 0xcabaa4
  const GRANITE_MID = 0xa99883
  const GRANITE_DK = 0x6c6054

  const GLASS_GOLD = 0xb8a679
  const GLASS_SKY = 0x7d9bb0
  const GLASS_MID = 0x597388
  const GLASS_DEEP = 0x3b4f62
  const GLASS_DARK = 0x24303d

  const LOUVER_DARK = 0x202832
  const STEEL_LT = 0xbec7d0
  const STEEL_MID = 0x7f8d9a
  const STEEL_DARK = 0x45515e

  const GLOW_GOLD = 0xffe49e
  const GLOW_WHITE = 0xfff5d8
  const GLOW_COOL = 0xcce8ff
  const GLOW_LOBBY = 0xffd28a

  // Chamfered equilateral triangle plan geometry centered cleanly within [-W/2, W/2] x [-D/2, D/2]
  const S3_2 = 0.8660254037844386
  const CHAMFER = 0.145
  const R = Math.min(W * 0.625, D * 0.715)
  const zOff = -0.14125 * R

  const triV = [
    [0, 1],
    [-S3_2, -0.5],
    [S3_2, -0.5]
  ]

  // 6 vertices in perimeter order: even edges = chamfer corners, odd edges = wide primary faces
  const unitPoly = []
  for (let k = 0; k < 3; k++) {
    const prev = triV[(k + 2) % 3]
    const curr = triV[k]
    const next = triV[(k + 1) % 3]
    unitPoly.push([curr[0] + (prev[0] - curr[0]) * CHAMFER, curr[1] + (prev[1] - curr[1]) * CHAMFER])
    unitPoly.push([curr[0] + (next[0] - curr[0]) * CHAMFER, curr[1] + (next[1] - curr[1]) * CHAMFER])
  }

  function polyAt(scale) {
    const s = R * scale
    const pts = new Array(6)
    for (let i = 0; i < 6; i++) {
      pts[i] = [unitPoly[i][0] * s, zOff + unitPoly[i][1] * s]
    }
    return pts
  }

  // Precompute unit edge frames (tangent, outward normal, yaw angle, unit length)
  const edges = []
  const basePoly = polyAt(1)
  for (let i = 0; i < 6; i++) {
    const a = basePoly[i]
    const c = basePoly[(i + 1) % 6]
    const dx = c[0] - a[0]
    const dz = c[1] - a[1]
    const len = Math.hypot(dx, dz)
    const tx = dx / len
    const tz = dz / len
    let nx = tz
    let nz = -tx
    const mx = (a[0] + c[0]) * 0.5
    const mz = (a[1] + c[1]) * 0.5 - zOff
    if (nx * mx + nz * mz < 0) {
      nx = -nx
      nz = -nz
    }
    const ry = Math.atan2(-tz, tx)
    edges.push({
      i,
      isChamfer: i % 2 === 0,
      tx,
      tz,
      nx,
      nz,
      ry,
      len
    })
  }

  function lerpPt(a, c, t) {
    return [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]
  }

  function addCap(pts, y, color) {
    const p0 = [pts[0][0], y, pts[0][1]]
    for (let i = 1; i < 5; i++) {
      b.tri(p0, [pts[i][0], y, pts[i][1]], [pts[i + 1][0], y, pts[i + 1][1]], color)
    }
  }

  function addPrism(sBot, sTop, y0, y1, colorOrFn, capTop, capBot, capColor) {
    const pb = polyAt(sBot)
    const pt = polyAt(sTop)
    const fn = typeof colorOrFn === 'function' ? colorOrFn : () => colorOrFn
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      const col = fn(i)
      b.quad([pb[i][0], y0, pb[i][1]], [pb[j][0], y0, pb[j][1]], [pt[j][0], y1, pt[j][1]], [pt[i][0], y1, pt[i][1]], col)
    }
    if (capTop) addCap(pt, y1, capColor ?? fn(0))
    if (capBot) addCap(pb, y0, capColor ?? fn(0))
  }

  function addLedgeBand(sInner, sOuter, y0, y1, cFront, cTop, cBot, skipBot) {
    const pi = polyAt(sInner)
    const po = polyAt(sOuter)
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      // Outer fascia
      b.quad(
        [po[i][0], y0, po[i][1]],
        [po[j][0], y0, po[j][1]],
        [po[j][0], y1, po[j][1]],
        [po[i][0], y1, po[i][1]],
        cFront
      )
      // Top bevel/deck lip
      b.quad([pi[i][0], y1, pi[i][1]], [pi[j][0], y1, pi[j][1]], [po[j][0], y1, po[j][1]], [po[i][0], y1, po[i][1]], cTop)
      // Bottom soffit lip
      if (!skipBot) {
        b.quad(
          [pi[i][0], y0, pi[i][1]],
          [pi[j][0], y0, pi[j][1]],
          [po[j][0], y0, po[j][1]],
          [po[i][0], y0, po[i][1]],
          cBot
        )
      }
    }
  }

  // Oriented rectangular vertical fin/pier/column built directly in world coordinates
  function addFin(cx, cz, tx, tz, nx, nz, y0, y1, halfW, dIn, dOut, cFront, cSide, capTop, capBot, cCap, withBack) {
    const ax0 = cx - tx * halfW + nx * dIn
    const az0 = cz - tz * halfW + nz * dIn
    const bx0 = cx + tx * halfW + nx * dIn
    const bz0 = cz + tz * halfW + nz * dIn
    const ax1 = cx - tx * halfW + nx * dOut
    const az1 = cz - tz * halfW + nz * dOut
    const bx1 = cx + tx * halfW + nx * dOut
    const bz1 = cz + tz * halfW + nz * dOut

    // Front face
    b.quad([ax1, y0, az1], [bx1, y0, bz1], [bx1, y1, bz1], [ax1, y1, az1], cFront)
    // Left side
    b.quad([ax0, y0, az0], [ax1, y0, az1], [ax1, y1, az1], [ax0, y1, az0], cSide)
    // Right side
    b.quad([bx1, y0, bz1], [bx0, y0, bz0], [bx0, y1, bz0], [bx1, y1, bz1], cSide)
    if (withBack) {
      b.quad([bx0, y0, bz0], [ax0, y0, az0], [ax0, y1, az0], [bx0, y1, bz0], cSide)
    }
    if (capTop) {
      b.quad([ax0, y1, az0], [bx0, y1, bz0], [bx1, y1, bz1], [ax1, y1, az1], cCap ?? cFront)
    }
    if (capBot) {
      b.quad([ax0, y0, az0], [bx0, y0, bz0], [bx1, y0, bz1], [ax1, y0, az1], cCap ?? cSide)
    }
  }

  function addFaceFin(eIdx, scale, u, y0, y1, halfW, dIn, dOut, cFront, cSide, capTop, capBot, cCap, withBack) {
    const p = polyAt(scale)
    const ed = edges[eIdx]
    const pt = lerpPt(p[eIdx], p[(eIdx + 1) % 6], u)
    addFin(
      pt[0],
      pt[1],
      ed.tx,
      ed.tz,
      ed.nx,
      ed.nz,
      y0,
      y1,
      halfW,
      dIn,
      dOut,
      cFront,
      cSide,
      capTop,
      capBot,
      cCap,
      withBack
    )
  }

  function addFaceGlow(eIdx, scale, u0, u1, yCenter, hGlow, dOut, thick, color) {
    const p = polyAt(scale)
    const ed = edges[eIdx]
    const a = lerpPt(p[eIdx], p[(eIdx + 1) % 6], u0)
    const c = lerpPt(p[eIdx], p[(eIdx + 1) % 6], u1)
    const mx = (a[0] + c[0]) * 0.5 + ed.nx * dOut
    const mz = (a[1] + c[1]) * 0.5 + ed.nz * dOut
    const wGlow = Math.hypot(c[0] - a[0], c[1] - a[1])
    b.glow(mx, yCenter, mz, wGlow, hGlow, thick, color, ed.ry, 0, 0)
  }

  // SECTION 1: GRAND GRANITE COLONNADE, RECESSED LOBBY & PODIUM (0 .. 0.094 H)
  const yColTop = 0.066 * H
  const yEntMid = 0.076 * H
  const yMezzTop = 0.085 * H
  const yPodiumTop = 0.094 * H

  // Recessed dark-glazed lobby core
  addPrism(0.755, 0.755, 0, yEntMid, GLASS_DARK, true, false, GRANITE_DK)

  // Lobby horizontal bronze transom rings
  addLedgeBand(0.755, 0.785, 0.022 * H, 0.026 * H, BRONZE_DARK, GOLD_WARM, BRONZE_DARK, true)
  addLedgeBand(0.755, 0.785, 0.044 * H, 0.048 * H, BRONZE_DARK, GOLD_WARM, BRONZE_DARK, true)

  // Lobby vertical mullions & warm interior lobby glow strips on the 3 wide faces
  for (let i = 0; i < 6; i++) {
    if (edges[i].isChamfer) continue
    for (const u of [0.25, 0.5, 0.75]) {
      addFaceFin(i, 0.755, u, 0, yColTop, 0.014 * R, -0.004 * R, 0.024 * R, BRONZE_DARK, GRANITE_DK, false, false)
    }
    addFaceGlow(i, 0.755, 0.14, 0.44, 0.013 * H, 0.011 * H, 0.016 * R, 0.018 * R, GLOW_LOBBY)
    addFaceGlow(i, 0.755, 0.56, 0.86, 0.013 * H, 0.011 * H, 0.016 * R, 0.018 * R, GLOW_LOBBY)
  }

  // Monumental perimeter granite colonnade columns (6 paired corner piers + 12 face columns)
  for (let i = 0; i < 6; i++) {
    const ed = edges[i]
    const us = ed.isChamfer ? [0.22, 0.78] : [0.14, 0.38, 0.62, 0.86]
    const colHW = (ed.isChamfer ? 0.042 : 0.036) * R
    const colD = (ed.isChamfer ? 0.068 : 0.058) * R
    for (const u of us) {
      // Granite plinth base
      addFaceFin(
        i,
        1.0,
        u,
        0,
        0.008 * H,
        colHW * 1.18,
        -colD * 1.12,
        0.024 * R,
        GRANITE_MID,
        GRANITE_DK,
        true,
        false,
        GRANITE_LT,
        true
      )
      // Tall granite column shaft
      addFaceFin(
        i,
        1.0,
        u,
        0.008 * H,
        yColTop - 0.006 * H,
        colHW,
        -colD,
        0.014 * R,
        GRANITE_LT,
        GRANITE_MID,
        false,
        false,
        GRANITE_LT,
        true
      )
      // Capital collar supporting podium entablature
      addFaceFin(
        i,
        1.0,
        u,
        yColTop - 0.006 * H,
        yColTop,
        colHW * 1.2,
        -colD * 1.12,
        0.026 * R,
        GOLD_MAIN,
        GRANITE_MID,
        false,
        true,
        GRANITE_MID,
        true
      )
    }
  }

  // Sculpted entrance portico canopies on the 3 wide primary faces
  for (let i = 0; i < 6; i++) {
    if (edges[i].isChamfer) continue
    const ed = edges[i]
    const wHalf = ed.len * 0.22
    addFaceFin(
      i,
      1.0,
      0.5,
      0.025 * H,
      0.03 * H,
      wHalf,
      -0.16 * R,
      0.052 * R,
      BRONZE_DARK,
      BRONZE_DARK,
      true,
      true,
      GRANITE_MID,
      false
    )
    addFaceFin(
      i,
      1.0,
      0.5,
      0.029 * H,
      0.0315 * H,
      wHalf * 1.02,
      0.025 * R,
      0.058 * R,
      GOLD_BRIGHT,
      GOLD_WARM,
      true,
      true,
      GOLD_MAIN,
      false
    )
    addFaceGlow(i, 1.0, 0.34, 0.66, 0.0242 * H, 0.0022 * H, 0.015 * R, 0.03 * R, GLOW_GOLD)
  }

  // Podium entablature, recessed dark mezzanine band & stepped transfer cornice
  addLedgeBand(0.755, 1.044, yColTop, yEntMid, GRANITE_LT, CHAMPAGNE, GRANITE_MID, false)
  addPrism(0.96, 0.96, yEntMid, yMezzTop, LOUVER_DARK, false, false)
  for (let i = 0; i < 6; i++) {
    const us = edges[i].isChamfer ? [0.5] : [0.16, 0.33, 0.5, 0.67, 0.84]
    for (const u of us) {
      addFaceFin(i, 0.96, u, yEntMid, yMezzTop, 0.014 * R, -0.004 * R, 0.045 * R, GOLD_MAIN, GOLD_WARM, false, false)
    }
  }
  addLedgeBand(0.96, 1.052, yMezzTop, yPodiumTop, GOLD_MAIN, GOLD_BRIGHT, GOLD_WARM, false)

  // SECTION 2: MAIN TRIANGULAR SHAFT (3 ZONES + 2 MECHANICAL BELTS, 0.094 .. 0.700 H)
  const zones = [
    { y0: yPodiumTop, y1: 0.304 * H },
    { y0: 0.328 * H, y1: 0.514 * H },
    { y0: 0.538 * H, y1: 0.7 * H }
  ]

  const mechBelts = [
    { y0: 0.304 * H, y1: 0.328 * H },
    { y0: 0.514 * H, y1: 0.538 * H }
  ]

  // Broad reflective bronze centre flanked by blue vision glass. The
  // polished horizontal blades stop cleanly at the recessed middle bay.
  const stops = [0,.13,.187,.813,.87,1]
  const color = [GLASS_SKY,GLASS_DEEP,GLASS_GOLD,GLASS_DEEP,GLASS_SKY]
  const shaft = polyAt(1)
  for (const {y0,y1} of zones) {
    for (let i=0; i<6; ++i) {
      const j = (i+1)%6, {nx,nz,isChamfer} = edges[i]
      const point = (u,y,r) => {
        const [x,z] = lerpPt(shaft[i],shaft[j],u)
        return [x+r*nx,y,z+r*nz]
      }
      const panel = (a,c,r,tint) => {
        b.quad(point(a,y0,r),point(c,y0,r),point(c,y1,r),point(a,y1,r),tint)
      }
      if (isChamfer) panel(0,1,0,GLASS_MID)
      else {
        for (let n=0;n<5;++n) panel(stops[n],stops[n+1],n===2 ? -.064 : 0,color[n])
        for (const u of [.187,.813]) {
          addFaceFin(i,1,u,y0,y1,.0038*R,-.067,.032,GOLD_BRIGHT,BRONZE_DARK,false,false)
        }
      }
      const strips = isChamfer ? [[0,1]] : [[0,.187],[.813,1]]
      for (let y=Math.ceil(y0/.825)*.825;y<y1-.08;y+=.825) {
        for (const [a,c] of strips) {
          b.quad(point(a,y-.066,.014),point(c,y-.066,.014),
            point(c,y+.066,.014),point(a,y+.066,.014),0xabc0cb)
        }
      }
    }
  }

  // 2 prominent recessed dark mechanical / refuge floor belts
  for (const mb of mechBelts) {
    const beltH = mb.y1 - mb.y0
    const sillTop = mb.y0 + beltH * 0.22
    const capBot = mb.y1 - beltH * 0.22
    const midY = (sillTop + capBot) * 0.5

    addLedgeBand(0.942, 1.008, mb.y0, sillTop, STEEL_MID, STEEL_LT, STEEL_DARK, false)
    addPrism(0.942, 0.942, sillTop, capBot, LOUVER_DARK, false, false)
    addLedgeBand(0.942, 0.982, midY - beltH * 0.06, midY + beltH * 0.06, BRONZE_DARK, STEEL_DARK, BRONZE_DARK, true)

    for (let i = 0; i < 6; i++) {
      const us = edges[i].isChamfer ? [0.5] : [0.16, 0.34, 0.5, 0.66, 0.84]
      for (const u of us) {
        addFaceFin(i, 0.942, u, sillTop, capBot, 0.015 * R, -0.005 * R, 0.056 * R, GOLD_MAIN, BRONZE_DARK, false, false)
      }
    }
    addLedgeBand(0.942, 1.008, capBot, mb.y1, STEEL_MID, STEEL_LT, STEEL_DARK, false)
  }

  // SECTION 3: UPPER CROWN COLLAR, SKY GALLERY & CORNER SHOULDERS (0.700 .. 0.760 H)
  const yCrownBelt0 = 0.7 * H
  const yCrownBelt1 = 0.722 * H
  const yGalleryTop = 0.753 * H
  const yParapetTop = 0.761 * H

  // Upper mechanical transfer belt & wide projecting crown cornice
  addLedgeBand(0.935, 1.055, yCrownBelt0, yCrownBelt0 + 0.005 * H, GOLD_MAIN, GOLD_BRIGHT, GOLD_WARM, false)
  addPrism(0.935, 0.935, yCrownBelt0 + 0.005 * H, yCrownBelt1 - 0.005 * H, LOUVER_DARK, false, false)
  for (let i = 0; i < 6; i++) {
    const us = edges[i].isChamfer ? [0.5] : [0.16, 0.34, 0.5, 0.66, 0.84]
    for (const u of us) {
      addFaceFin(
        i,
        0.935,
        u,
        yCrownBelt0 + 0.005 * H,
        yCrownBelt1 - 0.005 * H,
        0.016 * R,
        -0.005 * R,
        0.062 * R,
        GOLD_BRIGHT,
        GOLD_WARM,
        false,
        false
      )
    }
  }
  addLedgeBand(0.87, 1.058, yCrownBelt1 - 0.005 * H, yCrownBelt1, GOLD_BRIGHT, CHAMPAGNE, GOLD_WARM, false)
  addCap(polyAt(0.87), yCrownBelt1, GRANITE_DK)

  // Stepped-in triangular upper crown sky gallery drum
  addPrism(0.87, 0.87, yCrownBelt1, yGalleryTop, GLASS_DEEP, true, false, STEEL_DARK)

  // Crown gallery colonettes, corner buttress shoulders & luminous crown bars
  for (let i = 0; i < 6; i++) {
    if (edges[i].isChamfer) {
      // Sculpted corner buttress shoulders cradling the pyramid base
      addFaceFin(
        i,
        0.87,
        0.5,
        yCrownBelt1,
        yParapetTop + 0.005 * H,
        0.105 * R,
        -0.02 * R,
        0.088 * R,
        CHAMPAGNE,
        GOLD_MAIN,
        true,
        false,
        GOLD_BRIGHT,
        false
      )
      addFaceFin(
        i,
        0.87,
        0.5,
        yParapetTop + 0.005 * H,
        yParapetTop + 0.012 * H,
        0.072 * R,
        0.0,
        0.07 * R,
        GOLD_BRIGHT,
        GOLD_WARM,
        true,
        false,
        CHAMPAGNE,
        false
      )
      // Flanking vertical buttress fins
      addFaceFin(i, 0.87, 0.14, yCrownBelt1, yParapetTop, 0.022 * R, 0, 0.102 * R, GOLD_BRIGHT, GOLD_WARM, true, false)
      addFaceFin(i, 0.87, 0.86, yCrownBelt1, yParapetTop, 0.022 * R, 0, 0.102 * R, GOLD_BRIGHT, GOLD_WARM, true, false)
    } else {
      for (const u of [0.16, 0.33, 0.5, 0.67, 0.84]) {
        addFaceFin(
          i,
          0.87,
          u,
          yCrownBelt1,
          yGalleryTop,
          0.016 * R,
          -0.005 * R,
          0.044 * R,
          GOLD_BRIGHT,
          GOLD_WARM,
          false,
          false
        )
      }
      // Signature dual-tone crown luminous bars (cool-ice lower accent + warm-gold parapet bar)
      addFaceGlow(i, 0.87, 0.08, 0.92, yCrownBelt1 + 0.0032 * H, 0.0028 * H, 0.056 * R, 0.022 * R, GLOW_COOL)
      addFaceGlow(i, 0.938, 0.06, 0.94, yGalleryTop + 0.004 * H, 0.0036 * H, 0.016 * R, 0.024 * R, GLOW_GOLD)
    }
  }

  // Crown parapet cornice ring
  addLedgeBand(0.84, 0.938, yGalleryTop, yParapetTop, GOLD_MAIN, CHAMPAGNE, GOLD_WARM, false)
  addCap(polyAt(0.84), yParapetTop, STEEL_DARK)

  // SECTION 4: ICONIC STEPPED TRIANGULAR PYRAMID CROWN (0.761 .. 0.854 H)
  const yPyr0 = yParapetTop
  const yPyr1 = 0.852 * H
  const sPyr0 = 0.865
  const sPyr1 = 0.145
  const pyrTiers = 4

  for (let t = 0; t < pyrTiers; t++) {
    const f0 = t / pyrTiers
    const f1 = (t + 1) / pyrTiers
    const fSlot = f0 + (f1 - f0) * 0.74
    const fRib = f0 + (f1 - f0) * 0.9

    const ty0 = yPyr0 + (yPyr1 - yPyr0) * f0
    const tySlot = yPyr0 + (yPyr1 - yPyr0) * fSlot
    const tyRib = yPyr0 + (yPyr1 - yPyr0) * fRib
    const ty1 = yPyr0 + (yPyr1 - yPyr0) * f1

    const ts0 = sPyr0 + (sPyr1 - sPyr0) * f0
    const tsSlot = sPyr0 + (sPyr1 - sPyr0) * fSlot
    const tsRib = sPyr0 + (sPyr1 - sPyr0) * fRib
    const ts1 = sPyr0 + (sPyr1 - sPyr0) * f1

    // Folded blue-grey glass sits between the three gold spines.
    addPrism(
      ts0,
      tsSlot,
      ty0,
      tySlot,
      i => (edges[i].isChamfer ? GOLD_BRIGHT : 0x587a99),
      false,
      false
    )
    // Recessed dark shadow louver slot separating pyramid tiers
    addPrism(tsSlot * 0.955, tsRib * 0.955, tySlot, tyRib, LOUVER_DARK, false, false)
    // Projecting horizontal champagne-gold structural rib ring
    addLedgeBand(tsRib * 0.955, ts1 + 0.032, tyRib, ty1, GOLD_BRIGHT, CHAMPAGNE, GOLD_WARM, true)

    // Horizontal neon luminous bars across the 3 wide faces of the pyramid (levels 0, 1, 2)
    if (t < 3) {
      const yBar = (tyRib + ty1) * 0.5
      const barScale = ts1 + 0.032
      const barCol = t === 1 ? GLOW_WHITE : GLOW_GOLD
      for (let i = 0; i < 6; i++) {
        if (edges[i].isChamfer) continue
        addFaceGlow(i, barScale, 0.12, 0.88, yBar, 0.0032 * H, 0.015 * R, 0.022 * R, barCol)
      }
    }
  }

  // Pyramid apex cap & mast-transition maintenance collar deck
  addCap(polyAt(sPyr1), yPyr1, STEEL_MID)
  const yCollarTop = 0.86 * H
  addPrism(sPyr1 + 0.022, sPyr1 + 0.012, yPyr1 - 0.002 * H, yCollarTop, GOLD_MAIN, true, false, STEEL_LT)
  addLedgeBand(sPyr1 + 0.012, sPyr1 + 0.044, yCollarTop - 0.0035 * H, yCollarTop, CHAMPAGNE, GOLD_BRIGHT, GOLD_WARM, true)

  // Inclined golden corner spine beams & face ridge ribs running cleanly up the pyramid
  const pyrBot = polyAt(sPyr0 + 0.028)
  const pyrTop = polyAt(sPyr1 + 0.018)
  for (let i = 0; i < 6; i++) {
    b.beam([pyrBot[i][0], yPyr0, pyrBot[i][1]], [pyrTop[i][0], yCollarTop, pyrTop[i][1]], 0.021 * R, GOLD_BRIGHT)
  }
  const pyrMid = polyAt(sPyr0 + (sPyr1 - sPyr0) * 0.68 + 0.022)
  const yPyrMid = yPyr0 + (yPyr1 - yPyr0) * 0.68
  for (let i = 0; i < 6; i++) {
    if (edges[i].isChamfer) continue
    const j = (i + 1) % 6
    const bMid = lerpPt(pyrBot[i], pyrBot[j], 0.5)
    const tMid = lerpPt(pyrTop[i], pyrTop[j], 0.5)
    b.beam([bMid[0], yPyr0, bMid[1]], [tMid[0], yPyr1, tMid[1]], 0.024 * R, CHAMPAGNE)

    for (const u of [0.26, 0.74]) {
      const bSub = lerpPt(pyrBot[i], pyrBot[j], u)
      const mSub = lerpPt(pyrMid[i], pyrMid[j], u)
      b.beam([bSub[0], yPyr0, bSub[1]], [mSub[0], yPyrMid, mSub[1]], 0.018 * R, GOLD_WARM)
    }
  }

  // SECTION 5: MONUMENTAL SPIRE & 4-SEGMENT LIGHT-BAR MAST (0.858 .. 1.000 H)
  const yMast0 = yCollarTop - 0.002 * H
  const yMastTruss1 = 0.894 * H
  const yClock1 = 0.962 * H
  const ySpire1 = 0.994 * H

  // Lower mast structural base core & lower octagonal collar deck
  b.cylinder(0, (yMast0 + yMastTruss1) * 0.5, zOff, 0.052 * R, 0.088 * R, yMastTruss1 - yMast0, STEEL_MID, 6)
  b.cylinder(0, yMastTruss1, zOff, 0.072 * R, 0.076 * R, 0.0045 * H, CHAMPAGNE, 8)

  // 3 flying buttress struts + 3 vertical structural corner ribs at mast base
  for (let k = 0; k < 3; k++) {
    const ang = Math.PI * 0.5 + (k * Math.PI * 2) / 3
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    b.beam(
      [ca * 0.145 * R, yMast0, zOff + sa * 0.145 * R],
      [ca * 0.058 * R, yMastTruss1, zOff + sa * 0.058 * R],
      0.022 * R,
      GOLD_BRIGHT
    )
    b.beam(
      [ca * 0.076 * R, yMast0, zOff + sa * 0.076 * R],
      [ca * 0.054 * R, yMastTruss1, zOff + sa * 0.054 * R],
      0.018 * R,
      STEEL_LT
    )
  }

  // Main segmented light-bar mast ("neon clock" 4-stage mast, 0.894 .. 0.962 H)
  b.cylinder(0, (yMastTruss1 + yClock1) * 0.5, zOff, 0.024 * R, 0.046 * R, yClock1 - yMastTruss1, STEEL_LT, 6)

  // 3 continuous vertical steel fin ribs along the clock mast
  for (let k = 0; k < 3; k++) {
    const ang = Math.PI * 0.5 + (k * Math.PI * 2) / 3
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    b.beam(
      [ca * 0.05 * R, yMastTruss1, zOff + sa * 0.05 * R],
      [ca * 0.028 * R, yClock1, zOff + sa * 0.028 * R],
      0.014 * R,
      STEEL_DARK
    )
  }

  // 4 stacked luminous light-bar clock segments separated by crisp structural collar rings
  const segCount = 4
  const segH = (yClock1 - yMastTruss1) / segCount
  for (let s = 0; s < segCount; s++) {
    const sy0 = yMastTruss1 + s * segH
    const sy1 = sy0 + segH
    const fMid = (s + 0.5) / segCount
    const rSeg = (0.044 - fMid * 0.018) * R
    const glowW = rSeg * 1.48
    const glowCol = s % 2 === 0 ? GLOW_GOLD : GLOW_WHITE

    b.glow(0, (sy0 + sy1) * 0.5, zOff, glowW, segH * 0.72, glowW, glowCol, Math.PI * 0.25 * s, 0, 0)
    b.cylinder(0, sy1, zOff, rSeg * 1.32, rSeg * 1.38, 0.0032 * H, STEEL_DARK, 8)
  }

  // Upper tapering steel needle, stabilizer collar & sharp finial terminating cleanly at y = H
  b.cylinder(0, (yClock1 + ySpire1) * 0.5, zOff, 0.011 * R, 0.024 * R, ySpire1 - yClock1, STEEL_LT, 6)
  b.cylinder(0, 0.978 * H, zOff, 0.028 * R, 0.03 * R, 0.0028 * H, GOLD_BRIGHT, 6)
  b.glow(0, 0.992 * H, zOff, 0.028 * R, 0.0035 * H, 0.028 * R, GLOW_WHITE, 0, 0, 0)
  b.cylinder(0, (ySpire1 + H) * 0.5, zOff, 0.002 * R, 0.011 * R, H - ySpire1, STEEL_LT, 6)
}

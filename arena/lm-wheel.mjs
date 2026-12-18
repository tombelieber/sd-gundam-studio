export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h

  const COL_WHITE_SUN = 0xf2f4f7
  const COL_WHITE_SHADE = 0xdce2ea
  const COL_WHITE_WEB = 0xe6ecf2
  const COL_STEEL_MID = 0xb4bfcc
  const COL_STEEL_TIE = 0xc5ced9
  const COL_STEEL_DARK = 0x38424e
  const COL_STEEL_DEEP = 0x262e38
  const COL_RED_TOP = 0xe32234
  const COL_RED_BOT = 0xb0172b
  const COL_GLASS_A = 0x236680
  const COL_GLASS_B = 0x305c78
  const COL_GLASS_PAV = 0x1a3044
  const COL_MULLION = 0xe8edf3
  const COL_CONCRETE_LT = 0xc8cdd2
  const COL_CONCRETE_DK = 0xa3abb4
  const COL_DECK = 0x89929c
  const COL_CURB = 0xd9a838
  const COL_CANOPY_TOP = 0xe5ebf2
  const COL_CANOPY_RIM = 0x455260
  const COL_RIM_LAMP = 0xd82235
  const COL_GLOW_WARM = 0xffe0a3

  const N = 42
  const TAU = Math.PI * 2
  const HALF_PI = Math.PI * 0.5

  const R = Math.min(H * 0.438, W * 0.455)
  const tOuter = R * 0.019
  const tSpoke = R * 0.011
  const cy = H - R - tOuter * 0.5

  const rimZ = Math.min(D * 0.11, R * 0.105)
  const innerZ = rimZ * 1.18
  const hubFlangeZ = Math.min(D * 0.175, Math.max(innerZ * 1.38, R * 0.16))
  const apexZ = Math.min(D * 0.228, Math.max(hubFlangeZ * 1.28, R * 0.21))
  const footZ = Math.min(D * 0.435, Math.max(apexZ * 1.82, R * 0.34))
  const footX = Math.min(W * 0.32, R * 0.58)

  const gonW = R * 0.079
  const gonH = R * 0.093
  const gonD = rimZ * 1.4
  const hangDrop = R * 0.022
  const flangeR = R * 0.142

  // The two faces of the wheel share a steel axle at each of the 42 cabin positions.
  const at = (i, r, z) => {
    const a = (TAU * i) / N
    return [Math.sin(a) * r, cy + Math.cos(a) * r, z]
  }
  const cable = (a, c, width) => {
    const dx = c[0] - a[0],
      dy = c[1] - a[1]
    const scale = width / (2 * Math.hypot(dx, dy))
    const edge = (p, s) => [p[0] - s * dy * scale, p[1] + s * dx * scale, p[2]]
    b.quad(edge(a, -1), edge(c, -1), edge(c, 1), edge(a, 1), COL_STEEL_TIE)
  }

  for (let i = 0; i < N; ++i) {
    const [ox, oy] = at(i, R, 0)
    b.rotor(cy)
    b.box(ox, oy, 0, tOuter * 0.8, tOuter * 0.8, 2 * rimZ, COL_STEEL_MID, 0, 0, (-TAU * i) / N)

    for (const sz of [-1, 1]) {
      // Omit the internal end faces where the curved rail sections meet.
      const z = rimZ * sz,
        front = z + sz * tOuter * 0.5,
        back = z - sz * tOuter * 0.5
      const ro = R + tOuter * 0.5,
        ri = R - tOuter * 0.5
      b.quad(at(i, ro, front), at(i + 1, ro, front), at(i + 1, ri, front), at(i, ri, front), COL_RIM_LAMP, true)
      b.quad(at(i, ri, back), at(i + 1, ri, back), at(i + 1, ro, back), at(i, ro, back), COL_WHITE_SHADE)
      b.quad(at(i, ro, back), at(i + 1, ro, back), at(i + 1, ro, front), at(i, ro, front), COL_STEEL_DARK)
      b.quad(at(i, ri, front), at(i + 1, ri, front), at(i + 1, ri, back), at(i, ri, back), COL_WHITE_WEB)

      if (i % 2 === 0) {
        const spoke = (j, f) => at(j, R * f, sz * (rimZ + ((hubFlangeZ - rimZ) * (1 - f)) / (1 - flangeR / R)))
        b.beam(spoke(i, flangeR / R), at(i, R, z), tSpoke, COL_WHITE_SUN)
        for (const f of [0.235, 0.37, 0.53, 0.735]) {
          cable(spoke(i, f), spoke(i + 2, f), R * 0.0053)
        }
        if (i % 6 === 0) {
          cable(spoke(i, 0.235), spoke(i + 2, 0.735), R * 0.0038)
          cable(spoke(i + 2, 0.235), spoke(i, 0.735), R * 0.0038)
        }
      }
    }

    // Carry the axle around the rim while the gondola stays upright.
    b.rotor(cy, [ox, oy, 0])
    const top = oy - hangDrop
    const section = (drop, scale) => {
      const w = gonW * scale * 0.5,
        d = gonD * scale * 0.5
      const y = top - gonH * drop
      return [
        [ox - w, y, -d],
        [ox + w, y, -d],
        [ox + w, y, d],
        [ox - w, y, d]
      ]
    }
    const roof = section(0, 0.72),
      sill = section(0.21, 0.95)
    const belt = section(0.7, 1),
      base = section(1, 0.85)
    b.box(ox, oy - hangDrop * 0.5, 0, gonW * 0.18, hangDrop, gonD * 0.44, COL_STEEL_DARK)
    b.quad(...roof, COL_RED_TOP)
    b.quad(...base, COL_RED_BOT)
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4
      b.quad(roof[k], roof[j], sill[j], sill[k], COL_RED_TOP)
      b.quad(sill[k], sill[j], belt[j], belt[k], i % 2 === 0 ? COL_GLASS_A : COL_GLASS_B)
      b.quad(belt[k], belt[j], base[j], base[k], COL_RED_BOT)
    }
    for (const sz of [-1, 1]) {
      const z = sz * gonD * 0.51,
        dx = gonW * 0.052
      const y1 = top - gonH * 0.2,
        y2 = top - gonH * 0.71
      b.quad([ox - dx, y1, z], [ox + dx, y1, z], [ox + dx, y2, z], [ox - dx, y2, z], COL_RED_BOT)
    }
  }

  b.rotor(null)
  const axleR = R * 0.102
  const axleLen = apexZ * 2.1
  const flangeT = Math.max(0.06, R * 0.028)
  const drumR = R * 0.084
  const drumLen = Math.max(0.05, R * 0.024)
  const capR = R * 0.163
  const capLen = Math.max(0.04, R * 0.018)
  const medSize = R * 0.086
  const medD = Math.max(0.025, R * 0.011)

  b.cylinder(0, cy, 0, axleR, axleR, axleLen, COL_WHITE_SUN, 12, 0, HALF_PI, 0)
  for (const sz of [-1, 1]) {
    b.cylinder(0, cy, sz * hubFlangeZ, flangeR, flangeR, flangeT, COL_WHITE_SHADE, 12, 0, HALF_PI, 0)

    const drumZ = sz * (axleLen * 0.5 + drumLen * 0.5)
    b.cylinder(0, cy, drumZ, drumR, drumR, drumLen, COL_STEEL_DARK, 10, 0, HALF_PI, 0)

    const capZ = sz * (axleLen * 0.5 + drumLen + capLen * 0.5)
    b.cylinder(0, cy, capZ, capR, capR, capLen, COL_WHITE_SUN, 28, 0, HALF_PI, 0)

    const medZ = sz * (axleLen * 0.5 + drumLen + capLen + medD * 0.52)
    b.cylinder(0, cy, medZ, capR * 0.926, capR * 0.926, medD, COL_RED_BOT, 28, 0, HALF_PI, 0)
    // A split chevron on the fixed hub cover.
    for (const side of [-1, 1]) {
      b.glow(
        side * medSize * 0.43,
        cy,
        medZ + sz * medD,
        medSize * 0.24,
        medSize * 1.41,
        medD * 1.03,
        COL_GLOW_WARM,
        0,
        0,
        side * 0.6
      )
    }

    const saddleW = R * 0.175
    const saddleH = R * 0.115
    const saddleD = Math.max(0.11, R * 0.065)
    b.box(0, cy - R * 0.028, sz * apexZ, saddleW, saddleH, saddleD, COL_STEEL_DARK)
    b.box(0, cy - R * 0.11, sz * apexZ, saddleW * 1.18, R * 0.065, saddleD * 0.86, COL_WHITE_SUN)
  }

  const pierH = Math.max(0.24, H * 0.042)
  const pierW = Math.max(0.32, R * 0.155)
  const pierD = Math.max(0.28, Math.min(D * 0.12, R * 0.145))
  const legT = Math.max(0.13, R * 0.056)
  const apexOffX = R * 0.052
  const apexLegY = cy - R * 0.085

  const lerp3 = (p0, p1, t) => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, p0[2] + (p1[2] - p0[2]) * t]

  const legStarts = {}
  const legEnds = {}

  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const fx = sx * footX
      const fz = sz * footZ
      const p1H = pierH * 0.58
      const p2H = pierH * 0.34
      const plateH = pierH * 0.14

      b.box(fx, p1H * 0.5, fz, pierW, p1H, pierD, COL_CONCRETE_DK)
      b.box(fx, p1H + p2H * 0.5, fz, pierW * 0.84, p2H, pierD * 0.84, COL_CONCRETE_LT)
      b.box(fx, p1H + p2H + plateH * 0.5, fz, pierW * 0.68, plateH, pierD * 0.68, COL_STEEL_DARK)

      const p0 = [fx, pierH, fz]
      const p1 = [sx * apexOffX, apexLegY, sz * apexZ]
      const key = 2 * sx + sz
      legStarts[key] = p0
      legEnds[key] = p1

      b.beam(p0, p1, legT, COL_WHITE_SUN)
      b.beam(p0, lerp3(p0, p1, 0.27), legT * 1.26, COL_WHITE_SHADE)
      b.beam(lerp3(p0, p1, 0.52), lerp3(p0, p1, 0.565), legT * 1.32, COL_STEEL_MID)
    }
  }

  const gon6Bot = cy - R - hangDrop - gonH
  const deckY = Math.max(H * 0.044, Math.min(H * 0.068, gon6Bot - H * 0.006))
  const deckT = Math.max(0.09, H * 0.015)
  const deckBotY = deckY - deckT

  const portalT = Math.max(0.05, Math.min(0.14, (deckBotY * 0.65 - pierH) / Math.max(0.01, apexLegY - pierH)))
  for (const sz of [-1, 1]) {
    const pW = lerp3(legStarts[-2 + sz], legEnds[-2 + sz], portalT)
    const pE = lerp3(legStarts[2 + sz], legEnds[2 + sz], portalT)
    b.beam(pW, pE, legT * 0.52, COL_WHITE_SHADE)
  }
  for (const sx of [-1, 1]) {
    const yTie = pierH * 0.52
    b.beam([sx * footX, yTie, -footZ], [sx * footX, yTie, footZ], legT * 0.48, COL_STEEL_MID)
  }

  const deckW = Math.min(W * 0.56, footX * 1.18)
  const deckD = Math.min(D * 0.5, Math.max(apexZ * 1.62, gonD * 2.15))
  const fasciaH = deckT * 0.68

  b.box(0, deckY - deckT * 0.5, 0, deckW, deckT, deckD, COL_DECK)
  b.box(0, deckBotY - fasciaH * 0.5, 0, deckW * 1.015, fasciaH, deckD * 1.015, COL_STEEL_DARK)

  const curbH = Math.max(0.03, H * 0.005)
  const curbZ = Math.min(deckD * 0.36, gonD * 0.72)
  for (const sz of [-1, 1]) {
    b.box(0, deckY + curbH * 0.5, sz * curbZ, gonW * 2.1, curbH, Math.max(0.05, deckD * 0.045), COL_CURB)
  }

  const colH = deckBotY - fasciaH
  const colW = Math.max(0.09, legT * 0.62)
  const colZ = deckD * 0.42
  for (const sz of [-1, 1]) {
    for (const cxPos of [-deckW * 0.42, 0, deckW * 0.42]) {
      b.box(cxPos, colH * 0.5, sz * colZ, colW, colH, colW, COL_WHITE_SHADE)
    }
  }

  const railH = Math.max(0.14, H * 0.022)
  const railZ = deckD * 0.47
  const railCapH = railH * 0.22
  const stairW = Math.min(deckW * 0.38, footX * 0.52)
  const sideRailW = (deckW - stairW) * 0.48
  const sideRailX = (stairW + sideRailW) * 0.5
  for (const sz of [-1, 1]) {
    b.box(
      -sideRailX,
      deckY + railH * 0.42,
      sz * railZ,
      sideRailW,
      railH * 0.84,
      Math.max(0.03, deckD * 0.022),
      COL_GLASS_PAV
    )
    b.box(
      sideRailX,
      deckY + railH * 0.42,
      sz * railZ,
      sideRailW,
      railH * 0.84,
      Math.max(0.03, deckD * 0.022),
      COL_GLASS_PAV
    )
  }

  const wingSpan = Math.min(W * 0.2, footX * 0.5)
  const wingCenterX = Math.max(gonW * 1.15 + wingSpan * 0.5, deckW * 0.5 - wingSpan * 0.32)
  const canopyY = deckY + Math.max(0.32, H * 0.055)
  const canopyT = Math.max(0.05, H * 0.009)
  const canopyD = Math.min(deckD * 0.84, apexZ * 1.48)
  const canopyPostH = canopyY - deckY - canopyT

  for (const sx of [-1, 1]) {
    const wx = sx * wingCenterX
    const tilt = sx * 0.075
    b.box(wx, canopyY, 0, wingSpan, canopyT, canopyD, COL_CANOPY_TOP, 0, 0, tilt)
    b.box(wx, canopyY - canopyT * 0.95, 0, wingSpan * 0.96, canopyT * 0.72, canopyD * 0.96, COL_CANOPY_RIM, 0, 0, tilt)
    b.glow(wx, canopyY - canopyT * 1.55, 0, wingSpan * 0.72, canopyT * 0.42, canopyD * 0.22, COL_GLOW_WARM, 0, 0, tilt)

    const postW = Math.max(0.06, colW * 0.72)
    for (const pz of [-canopyD * 0.36, 0, canopyD * 0.36]) {
      b.box(wx + sx * wingSpan * 0.22, deckY + canopyPostH * 0.5, pz, postW, canopyPostH, postW, COL_WHITE_SUN)
    }
  }

  const pavW = Math.min(W * 0.16, footX * 0.46)
  const pavD = Math.min(D * 0.34, apexZ * 1.38)
  const pavPlinthH = Math.max(0.08, H * 0.012)
  const pavBodyH = Math.max(0.32, deckY + H * 0.022 - pavPlinthH)
  const pavRoofT = Math.max(0.055, H * 0.01)
  const pavX = Math.min(W * 0.46 - pavW * 0.5, Math.max(deckW * 0.5 + pavW * 0.52, footX * 0.74))

  const pavRoofY = pavPlinthH + pavBodyH + pavRoofT * 0.5
  b.box(-pavX, pavPlinthH * 0.5, 0, pavW * 1.06, pavPlinthH, pavD * 1.06, COL_CONCRETE_LT)
  b.box(-pavX, pavPlinthH + pavBodyH * 0.5, 0, pavW, pavBodyH, pavD, COL_GLASS_PAV)
  b.box(-pavX, pavRoofY, 0, pavW * 1.14, pavRoofT, pavD * 1.14, COL_WHITE_SUN)
  b.box(-pavX, pavRoofY - pavRoofT * 0.85, 0, pavW * 1.08, pavRoofT * 0.58, pavD * 1.08, COL_STEEL_DARK)
  b.glow(-pavX, pavPlinthH + pavBodyH * 0.86, 0, pavW * 0.86, pavBodyH * 0.12, pavD * 1.03, COL_GLOW_WARM)
  for (const mOff of [-0.3, 0, 0.3]) {
    b.box(-pavX + mOff * pavW, pavPlinthH + pavBodyH * 0.5, 0, pavW * 0.045, pavBodyH * 0.99, pavD * 1.045, COL_MULLION)
  }

  const kioskW = pavW * 0.82
  const kioskD = pavD * 0.86
  const kioskH = pavBodyH * 0.92
  const kioskRoofY = pavPlinthH + kioskH + pavRoofT * 0.5
  b.box(pavX, pavPlinthH * 0.5, 0, kioskW * 1.06, pavPlinthH, kioskD * 1.06, COL_CONCRETE_LT)
  b.box(pavX, pavPlinthH + kioskH * 0.5, 0, kioskW, kioskH, kioskD, COL_GLASS_PAV)
  b.box(pavX, kioskRoofY, 0, kioskW * 1.15, pavRoofT, kioskD * 1.15, COL_WHITE_SUN)
  b.box(pavX, kioskRoofY - pavRoofT * 0.85, 0, kioskW * 1.08, pavRoofT * 0.58, kioskD * 1.08, COL_STEEL_DARK)
  b.glow(pavX, pavPlinthH + kioskH * 0.85, 0, kioskW * 0.84, kioskH * 0.12, kioskD * 1.03, COL_GLOW_WARM)
  for (const mOff of [-0.24, 0.24]) {
    b.box(pavX + mOff * kioskW, pavPlinthH + kioskH * 0.5, 0, kioskW * 0.05, kioskH * 0.99, kioskD * 1.045, COL_MULLION)
  }

  const stairRun = Math.min(D * 0.475 - deckD * 0.5, Math.max(0.24, deckY * 1.85))
  const stepD = stairRun / 3
  const railStrT = Math.max(0.038, H * 0.007)

  for (const sz of [-1, 1]) {
    const startZ = sz * deckD * 0.5
    for (let k = 0; k < 3; k++) {
      const hStep = deckY * ((3 - k) / 3)
      const zStep = startZ + sz * (stepD * (k + 0.5))
      b.box(0, hStep * 0.5, zStep, stairW, hStep, stepD * 0.98, k % 2 === 0 ? COL_CONCRETE_LT : COL_CONCRETE_DK)
    }
    const endZ = startZ + sz * stairRun
    for (const sx of [-1, 1]) {
      const rx = sx * (stairW * 0.5 + railStrT * 0.6)
      b.beam([rx, deckY + railCapH * 2.2, startZ], [rx, railCapH * 2.2, endZ], railStrT, COL_STEEL_DEEP)
    }
  }
}

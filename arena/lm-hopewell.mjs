export function build(b) {
  const W = b.w
  const D = b.d
  const H = b.h
  const S = Math.min(W, D)
  const TAU = Math.PI * 2
  const SIDES = 20

  const rShaft = S * 0.425
  const rCrown = S * 0.478

  const C = {
    concreteBright: 0xf2ede2,
    concreteSun: 0xeae4d8,
    concreteMain: 0xe2dcd0,
    concreteWarm: 0xd8d0c2,
    concreteShade: 0xc5bfb4,
    concreteCool: 0xa9aeb6,
    travertine: 0xd4cab8,
    granite: 0x67696e,
    graniteDark: 0x4b4e54,
    bronze: 0x4a4642,
    steelDark: 0x353b42,
    louverDark: 0x262d35,
    glassDeep: 0x1e2b38,
    glassLower: 0x2a3c4e,
    glassUpper: 0x32475b,
    glassCrown: 0x243749,
    glassLift: 0x385167,
    glassSkyA: 0x46627a,
    glassSkyB: 0x3d576e,
    glassOfficeWarm: 0x5c6669,
    roofDeck: 0x565d66,
    glowDiningA: 0xf4d290,
    glowDiningB: 0xe8c17c,
    glowEave: 0xf6d99e,
    glowLift: 0xffe4ad,
    glowLobby: 0xffdeb0,
    glowBeacon: 0xff3b2f
  }

  const boxY = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    b.box(x, (y0 + y1) * 0.5, z, w, y1 - y0, d, col, ry, rx, rz)
  }

  const cylY = (x, y0, y1, z, rTop, rBot, col, sides = SIDES, ry = 0, rx = 0, rz = 0) => {
    b.cylinder(x, (y0 + y1) * 0.5, z, rTop, rBot, y1 - y0, col, sides, ry, rx, rz)
  }

  const glowY = (x, y0, y1, z, w, d, col, ry = 0, rx = 0, rz = 0) => {
    b.glow(x, (y0 + y1) * 0.5, z, w, y1 - y0, d, col, ry, rx, rz)
  }

  const yPlinth = H * 0.016
  const yArcadeTop = H * 0.068
  const yMezzTop = H * 0.078
  const yPodiumTop = H * 0.138
  const yTransferTop = H * 0.178
  const yMidBot = H * 0.494
  const yMidTop = H * 0.538
  const yShaftTop = H * 0.822
  const yNeckTop = H * 0.85
  const yFlareTop = H * 0.872
  const ySillTop = H * 0.878
  const yRestTop = H * 0.918
  const ySoffitTop = H * 0.923
  const yCrownBand1 = H * 0.941
  const yCrownGroove = H * 0.947
  const yCrownTop = H * 0.955
  const yPentTop = H * 0.974
  const yPentCap = H * 0.979
  const yMachTop = H * 0.987
  const yMastTop = H * 0.9985

  boxY(0, 0, yPlinth, 0, W * 0.98, D * 0.98, C.granite)
  boxY(0, yPlinth, yArcadeTop, 0, W * 0.86, D * 0.86, C.glassDeep)

  const pierW = S * 0.055
  const pierD = S * 0.068
  const xEdge = W * 0.455
  const zEdge = D * 0.455

  for (let i = 0; i < 5; i++) {
    const t = -0.44 + (i / 4) * 0.88
    boxY(W * t, yPlinth, yArcadeTop, -zEdge, pierW, pierD, C.concreteSun)
    boxY(W * t, yPlinth, yArcadeTop, zEdge, pierW, pierD, C.concreteMain)
  }
  for (let i = 1; i <= 3; i++) {
    const t = -0.44 + (i / 4) * 0.88
    boxY(-xEdge, yPlinth, yArcadeTop, D * t, pierD, pierW, C.concreteMain)
    boxY(xEdge, yPlinth, yArcadeTop, D * t, pierD, pierW, C.concreteSun)
  }

  boxY(0, yArcadeTop, yMezzTop, 0, W * 0.96, D * 0.96, C.concreteBright)
  boxY(0, yMezzTop, yPodiumTop, 0, W * 0.9, D * 0.9, C.louverDark)

  const podBands = [0.091, 0.111, 0.131]
  for (let i = 0; i < podBands.length; i++) {
    const y0 = H * podBands[i]
    const y1 = y0 + H * 0.0085
    boxY(0, y0, y1, 0, W * 0.955, D * 0.955, i === 2 ? C.concreteBright : C.travertine)
  }

  const cornerX = W * 0.445
  const cornerZ = D * 0.445
  const cornerSize = S * 0.077
  const corners = [
    [-cornerX, -cornerZ],
    [cornerX, -cornerZ],
    [-cornerX, cornerZ],
    [cornerX, cornerZ]
  ]
  for (let i = 0; i < corners.length; i++) {
    boxY(corners[i][0], yMezzTop, yPodiumTop, corners[i][1], cornerSize, cornerSize, C.concreteWarm, Math.PI * 0.25)
  }

  const podRibT = S * 0.048
  const podRibD = S * 0.065
  const ribOffsets = [-0.18, 0.18]
  for (let i = 0; i < ribOffsets.length; i++) {
    const o = ribOffsets[i]
    boxY(W * o, yMezzTop, yPodiumTop, -D * 0.465, podRibT, podRibD, C.concreteSun)
    boxY(W * o, yMezzTop, yPodiumTop, D * 0.465, podRibT, podRibD, C.concreteMain)
    boxY(-W * 0.465, yMezzTop, yPodiumTop, D * o, podRibD, podRibT, C.concreteMain)
    boxY(W * 0.465, yMezzTop, yPodiumTop, D * o, podRibD, podRibT, C.concreteSun)
  }

  const canopyY0 = H * 0.05
  const canopyY1 = H * 0.06
  boxY(0, canopyY0, canopyY1, -D * 0.465, W * 0.42, D * 0.072, C.bronze)
  boxY(0, canopyY1, canopyY1 + H * 0.004, -D * 0.468, W * 0.43, D * 0.076, C.concreteBright)
  glowY(0, canopyY0 - H * 0.003, canopyY0, -D * 0.455, W * 0.34, D * 0.045, C.glowLobby)
  boxY(-W * 0.17, yPlinth, canopyY0, -D * 0.485, S * 0.032, S * 0.032, C.graniteDark)
  boxY(W * 0.17, yPlinth, canopyY0, -D * 0.485, S * 0.032, S * 0.032, C.graniteDark)

  boxY(0, H * 0.106, H * 0.114, D * 0.472, W * 0.48, D * 0.052, C.concreteSun)
  boxY(0, H * 0.114, H * 0.123, D * 0.49, W * 0.46, D * 0.016, C.concreteBright)
  boxY(0, H * 0.129, H * 0.135, D * 0.47, W * 0.36, D * 0.05, C.bronze)

  const paraH = H * 0.009
  const paraT = S * 0.032
  boxY(0, yPodiumTop, yPodiumTop + paraH, -D * 0.465, W * 0.94, paraT, C.concreteBright)
  boxY(0, yPodiumTop, yPodiumTop + paraH, D * 0.465, W * 0.94, paraT, C.concreteMain)
  boxY(-W * 0.465, yPodiumTop, yPodiumTop + paraH, 0, paraT, D * 0.9, C.concreteMain)
  boxY(W * 0.465, yPodiumTop, yPodiumTop + paraH, 0, paraT, D * 0.9, C.concreteSun)

  cylY(0, yPodiumTop, H * 0.158, 0, rShaft * 0.92, rShaft * 0.92, C.louverDark, SIDES)
  cylY(0, H * 0.158, H * 0.169, 0, rShaft * 1.045, rShaft * 1.045, C.concreteBright, SIDES)
  cylY(0, H * 0.169, yTransferTop, 0, rShaft * 0.955, rShaft * 0.955, C.concreteCool, SIDES)

  cylY(0, yTransferTop, yMidBot, 0, rShaft * 0.945, rShaft * 0.945, C.glassLower, SIDES)
  cylY(0, yMidTop, yShaftTop, 0, rShaft * 0.945, rShaft * 0.945, C.glassUpper, SIDES)

  const spandrelH = H * 0.0135
  const lowerSpanCount = 7
  for (let i = 0; i < lowerSpanCount; i++) {
    const t = (i + 0.5) / lowerSpanCount
    const yc = yTransferTop + (yMidBot - yTransferTop) * t
    cylY(
      0,
      yc - spandrelH * 0.5,
      yc + spandrelH * 0.5,
      0,
      rShaft * 1.005,
      rShaft * 1.005,
      i % 2 === 0 ? C.concreteSun : C.concreteMain,
      SIDES
    )
  }
  const upperSpanCount = 7
  for (let i = 0; i < upperSpanCount; i++) {
    const t = (i + 0.5) / upperSpanCount
    const yc = yMidTop + (yShaftTop - yMidTop) * t
    cylY(
      0,
      yc - spandrelH * 0.5,
      yc + spandrelH * 0.5,
      0,
      rShaft * 1.005,
      rShaft * 1.005,
      i % 2 === 0 ? C.concreteBright : C.concreteSun,
      SIDES
    )
  }

  const glassPatches = [
    [1, 0.22, 0.29, C.glassSkyA],
    [4, 0.3, 0.38, C.glassSkyB],
    [7, 0.24, 0.32, C.glassOfficeWarm],
    [10, 0.35, 0.43, C.glassSkyA],
    [13, 0.27, 0.35, C.glassSkyB],
    [17, 0.38, 0.46, C.glassSkyA],
    [19, 0.21, 0.28, C.glassOfficeWarm],
    [2, 0.4, 0.47, C.glassSkyB],
    [0, 0.57, 0.65, C.glassSkyA],
    [3, 0.64, 0.72, C.glassSkyB],
    [6, 0.58, 0.66, C.glassSkyA],
    [9, 0.7, 0.79, C.glassSkyA],
    [12, 0.6, 0.69, C.glassOfficeWarm],
    [16, 0.67, 0.76, C.glassSkyA],
    [18, 0.56, 0.64, C.glassSkyB],
    [5, 0.72, 0.8, C.glassOfficeWarm]
  ]
  const patchChord = rShaft * 0.225
  const patchRadT = rShaft * 0.032
  const patchR = rShaft * 0.954
  for (let i = 0; i < glassPatches.length; i++) {
    const p = glassPatches[i]
    const a = ((p[0] + 0.5) / SIDES) * TAU
    boxY(Math.cos(a) * patchR, H * p[1], H * p[2], Math.sin(a) * patchR, patchRadT, patchChord, p[3], -a)
  }

  cylY(0, yMidBot, yMidBot + H * 0.009, 0, rShaft * 1.028, rShaft * 1.028, C.concreteBright, SIDES)
  cylY(0, yMidBot + H * 0.009, yMidTop - H * 0.009, 0, rShaft * 0.895, rShaft * 0.895, C.louverDark, SIDES)
  cylY(0, yMidTop - H * 0.009, yMidTop, 0, rShaft * 1.028, rShaft * 1.028, C.concreteBright, SIDES)

  const midStrutR = rShaft * 0.915
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + Math.PI / 10
    boxY(
      Math.cos(a) * midStrutR,
      yMidBot + H * 0.009,
      yMidTop - H * 0.009,
      Math.sin(a) * midStrutR,
      rShaft * 0.08,
      rShaft * 0.045,
      C.steelDark,
      -a
    )
  }

  const finRadLen = rShaft * 0.11
  const finCenterR = rShaft * 0.978
  const finTanW = rShaft * 0.068
  const shearTanW = rShaft * 0.095

  for (let i = 0; i < SIDES; i++) {
    if (i === 15) continue
    const a = (i / SIDES) * TAU
    const isFlank = i === 14 || i === 16
    const wTan = isFlank ? shearTanW : finTanW
    const colLower = isFlank ? C.concreteBright : i % 2 === 0 ? C.concreteSun : C.concreteMain
    const colUpper = isFlank ? C.concreteBright : i % 2 === 0 ? C.concreteBright : C.concreteSun
    const cx = Math.cos(a) * finCenterR
    const cz = Math.sin(a) * finCenterR
    boxY(cx, yTransferTop, yMidBot, cz, finRadLen, wTan, colLower, -a)
    boxY(cx, yMidTop, yShaftTop, cz, finRadLen, wTan, colUpper, -a)
  }

  const liftY0 = H * 0.158
  const liftY1 = H * 0.844
  boxY(0, liftY0, liftY1, -rShaft * 0.945, rShaft * 0.39, rShaft * 0.17, C.steelDark)
  boxY(
    -rShaft * 0.102,
    liftY0 + H * 0.008,
    liftY1 - H * 0.006,
    -rShaft * 1.045,
    rShaft * 0.145,
    rShaft * 0.11,
    C.glassLift
  )
  boxY(rShaft * 0.102, liftY0 + H * 0.008, liftY1 - H * 0.006, -rShaft * 1.045, rShaft * 0.145, rShaft * 0.11, C.glassLift)

  const railXs = [-rShaft * 0.192, 0, rShaft * 0.192]
  for (let i = 0; i < railXs.length; i++) {
    boxY(railXs[i], liftY0, liftY1, -rShaft * 1.055, rShaft * 0.036, rShaft * 0.12, i === 1 ? C.bronze : C.concreteBright)
  }

  for (let i = 0; i < 8; i++) {
    const yb = liftY0 + (liftY1 - liftY0) * ((i + 0.5) / 8)
    boxY(0, yb - H * 0.0035, yb + H * 0.0035, -rShaft * 1.112, rShaft * 0.42, rShaft * 0.022, C.bronze)
  }

  const cabs = [
    [-rShaft * 0.102, H * 0.355],
    [rShaft * 0.102, H * 0.695]
  ]
  const cabH = H * 0.026
  const cabCapH = H * 0.0055
  for (let i = 0; i < cabs.length; i++) {
    const cx = cabs[i][0]
    const cy = cabs[i][1]
    glowY(cx, cy - cabH * 0.5, cy + cabH * 0.5, -rShaft * 1.088, rShaft * 0.118, rShaft * 0.036, C.glowLift)
    boxY(cx, cy + cabH * 0.5, cy + cabH * 0.5 + cabCapH, -rShaft * 1.092, rShaft * 0.132, rShaft * 0.044, C.bronze)
    boxY(cx, cy - cabH * 0.5 - cabCapH, cy - cabH * 0.5, -rShaft * 1.092, rShaft * 0.132, rShaft * 0.044, C.bronze)
  }
  boxY(0, liftY1 - H * 0.014, yFlareTop, -rShaft * 0.99, rShaft * 0.43, rShaft * 0.19, C.concreteShade)

  cylY(0, yShaftTop, yNeckTop, 0, rShaft * 0.87, rShaft * 0.87, C.louverDark, SIDES)
  const neckStrutR = rShaft * 0.905
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU
    boxY(
      Math.cos(a) * neckStrutR,
      yShaftTop,
      yNeckTop,
      Math.sin(a) * neckStrutR,
      rShaft * 0.095,
      rShaft * 0.052,
      C.steelDark,
      -a
    )
  }

  cylY(0, yNeckTop, yFlareTop, 0, rCrown * 0.99, rShaft * 0.93, C.concreteShade, SIDES)
  cylY(0, yFlareTop, ySillTop, 0, rCrown * 1.008, rCrown * 1.008, C.concreteBright, SIDES)

  cylY(0, ySillTop, yRestTop, 0, rCrown * 0.952, rCrown * 0.952, C.glassCrown, SIDES)

  const litBays = [0, 1, 3, 5, 6, 8, 11, 13, 14, 15, 16, 18]
  const glowChord = rCrown * 0.27
  const glowRadT = rCrown * 0.022
  const glowR = rCrown * 0.957
  for (let i = 0; i < litBays.length; i++) {
    const bay = litBays[i]
    const a = ((bay + 0.5) / SIDES) * TAU
    glowY(
      Math.cos(a) * glowR,
      ySillTop + H * 0.005,
      ySillTop + H * 0.023,
      Math.sin(a) * glowR,
      glowRadT,
      glowChord,
      i % 2 === 0 ? C.glowDiningA : C.glowDiningB,
      -a
    )
  }

  cylY(0, ySillTop + H * 0.024, ySillTop + H * 0.029, 0, rCrown * 0.984, rCrown * 0.984, C.bronze, SIDES)

  const mulR = rCrown * 0.975
  const mulRadT = rCrown * 0.052
  const mulTanW = rCrown * 0.03
  for (let i = 0; i < SIDES; i++) {
    const a = (i / SIDES) * TAU
    boxY(
      Math.cos(a) * mulR,
      ySillTop,
      yRestTop,
      Math.sin(a) * mulR,
      mulRadT,
      mulTanW,
      i % 2 === 0 ? C.concreteSun : C.bronze,
      -a
    )
  }

  cylY(0, yRestTop, ySoffitTop, 0, rCrown * 1.018, rCrown * 1.018, C.concreteCool, SIDES)

  const eaveR = rCrown * 1.004
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8
    glowY(
      Math.cos(a) * eaveR,
      yRestTop - H * 0.0035,
      yRestTop,
      Math.sin(a) * eaveR,
      rCrown * 0.02,
      rCrown * 0.16,
      C.glowEave,
      -a
    )
  }

  cylY(0, ySoffitTop, yCrownBand1, 0, rCrown * 1.022, rCrown * 1.022, C.concreteBright, SIDES)
  cylY(0, yCrownBand1, yCrownGroove, 0, rCrown * 0.996, rCrown * 0.996, C.steelDark, SIDES)
  cylY(0, yCrownGroove, yCrownTop, 0, rCrown * 1.026, rCrown * 1.026, C.concreteBright, SIDES)

  cylY(0, yCrownGroove, yCrownTop - H * 0.002, 0, rCrown * 0.95, rCrown * 0.95, C.roofDeck, SIDES)
  cylY(0, yCrownTop - H * 0.002, yPentTop, 0, rCrown * 0.61, rCrown * 0.61, C.concreteSun, 16)
  cylY(0, yCrownTop + H * 0.006, yPentTop - H * 0.004, 0, rCrown * 0.625, rCrown * 0.625, C.steelDark, 16)
  cylY(0, yPentTop, yPentCap, 0, rCrown * 0.64, rCrown * 0.64, C.concreteBright, 16)
  cylY(0, yPentCap, yMachTop, 0, rCrown * 0.33, rCrown * 0.33, C.concreteWarm, 12)

  const hvacAngles = [0.4, 1.95, 3.55, 5.1]
  const hvacR = rCrown * 0.77
  for (let i = 0; i < hvacAngles.length; i++) {
    const a = hvacAngles[i]
    boxY(
      Math.cos(a) * hvacR,
      yCrownTop - H * 0.002,
      yCrownTop + H * 0.009,
      Math.sin(a) * hvacR,
      rCrown * 0.15,
      rCrown * 0.2,
      i % 2 === 0 ? C.concreteCool : C.granite,
      -a
    )
  }

  const walkY = yCrownTop + H * 0.004
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU
    b.beam(
      [Math.cos(a) * rCrown * 0.62, walkY, Math.sin(a) * rCrown * 0.62],
      [Math.cos(a) * rCrown * 0.94, walkY, Math.sin(a) * rCrown * 0.94],
      rCrown * 0.032,
      C.concreteCool
    )
  }

  cylY(0, yMachTop, yMastTop, 0, rCrown * 0.012, rCrown * 0.034, C.concreteCool, 8)
  b.beam(
    [-rCrown * 0.22, yPentCap, -rCrown * 0.16],
    [-rCrown * 0.22, H * 0.993, -rCrown * 0.16],
    rCrown * 0.016,
    C.steelDark
  )
  b.beam([rCrown * 0.24, yPentCap, rCrown * 0.14], [rCrown * 0.24, H * 0.992, rCrown * 0.14], rCrown * 0.016, C.steelDark)
  glowY(0, yMastTop - H * 0.0015, H, 0, rCrown * 0.042, rCrown * 0.042, C.glowBeacon)
}

// HKSAR LandsD 3D V Map 11-SW-13B I343071527002063A0 deck dimensions over adapted alignment
export function kennedyTruss(railPose, addV, quad) {
  const s0 = 239.44962, s1 = 242.96787, halfDeck = 0.54884, trussX = 0.53297;
  const yDeck = -0.078, yBot = -0.21235, yTop = yDeck + 0.34605;
  const yLo = yDeck + 0.0235, yHi = yTop - 0.024, hEnd = 0.014;
  const bay = (s1 - s0 - 2 * hEnd) / 8;
  const pose = (s) => railPose(0, s, {});
  const sc = (i) => s0 + hEnd + i * bay;
  const xr = (side, a, b) => (side > 0 ? [a, b] : [-b, -a]);
  const pt = (p, x, y) => [p.x + p.rx * x, p.y + y, p.z + p.rz * x];
  const f = (a, b, c, d, [r, g, bl], k) => quad(
    addV(a[0], a[1], a[2], r * k, g * k, bl * k),
    addV(b[0], b[1], b[2], r * k, g * k, bl * k),
    addV(c[0], c[1], c[2], r * k, g * k, bl * k),
    addV(d[0], d[1], d[2], r * k, g * k, bl * k)
  );
  const bar = (pA, pB, x0, x1, yA0, yA1, yB0, yB1, col, m = 63) => {
    const a00 = pt(pA, x0, yA0), a10 = pt(pA, x1, yA0);
    const a11 = pt(pA, x1, yA1), a01 = pt(pA, x0, yA1);
    const b00 = pt(pB, x0, yB0), b10 = pt(pB, x1, yB0);
    const b11 = pt(pB, x1, yB1), b01 = pt(pB, x0, yB1);
    if (m & 1) f(a01, a11, b11, b01, col, 1.24);
    if (m & 2) f(a00, b00, b10, a10, col, 0.55);
    if (m & 4) f(a10, b10, b11, a11, col, 1.06);
    if (m & 8) f(a00, a01, b01, b00, col, 0.84);
    if (m & 16) f(a00, a10, a11, a01, col, 0.94);
    if (m & 32) f(b00, b01, b11, b10, col, 0.76);
  };
  const box = (pA, pB, x0, x1, y0, y1, col, m = 63) => bar(pA, pB, x0, x1, y0, y1, y0, y1, col, m);
  const cDeck = [0.145, 0.195, 0.18], cFrame = [0.09, 0.18, 0.155];
  const cChord = [0.105, 0.225, 0.19], cPost = [0.115, 0.24, 0.205];
  const cDiag = [0.095, 0.205, 0.175], cRail = [0.125, 0.25, 0.21];
  const cPlate = [0.45, 0.42, 0.37], cSign = [0.78, 0.56, 0.23];
  const P = Array.from({ length: 9 }, (_, i) => pose(s0 + (i * (s1 - s0)) / 8));
  const U = Array.from({ length: 9 }, (_, i) => pose(sc(i)));
  const cap = (i) => (i === 0 ? 16 : 0) | (i === 7 ? 32 : 0);
  for (let i = 0; i < 8; i++) {
    box(P[i], P[i + 1], -halfDeck, halfDeck, yBot, yDeck, cDeck, 15 | cap(i));
    const dA = pose(sc(i) + 0.011), dB = pose(sc(i + 1) - 0.011);
    for (const side of [-1, 1]) {
      const cx = side * trussX, [r0, r1] = xr(side, 0.512, 0.52);
      box(P[i], P[i + 1], cx - 0.0148, cx + 0.0148, yHi, yTop, cChord, 15 | cap(i));
      box(P[i], P[i + 1], cx - 0.0148, cx + 0.0148, yDeck + 0.0005, yLo, cChord, 13 | cap(i));
      box(P[i], P[i + 1], r0, r1, 0.07, 0.082, cRail, 15 | cap(i));
      bar(dA, dB, cx - 0.0065, cx + 0.0065, yLo, yLo + 0.016, yHi - 0.016, yHi, cDiag, 15);
      if (i === 0 || i === 7)
        bar(dA, dB, cx - 0.005, cx + 0.005, yHi - 0.016, yHi, yLo, yLo + 0.016, cDiag, 15);
    }
  }
  for (let i = 0; i < 9; i++) {
    const s = sc(i), uA = pose(s - 0.013), uB = pose(s + 0.013);
    box(uA, uB, -0.546, 0.546, -0.258, -0.2135, cFrame, 62);
    if (i < 8 && i % 2 === 0)
      for (const side of [-1, 1]) {
        const [x0, x1] = xr(side, 0.435, 0.475);
        box(U[i], U[i + 2], x0, x1, -0.244, -0.2135, cFrame, 14);
      }
    const pA = i % 2 ? pose(s - 0.025) : null, pB = i % 2 ? pose(s + 0.025) : null;
    for (const side of [-1, 1]) {
      const cx = side * trussX;
      box(uA, uB, cx - 0.012, cx + 0.012, yLo - 0.0005, yHi + 0.0005, cPost, 60);
      if (pA) box(pA, pB, cx - 0.0158, cx + 0.0158, yDeck + 0.001, yDeck + 0.058, cPlate, 61);
    }
  }
  const nSide = P[4].rz <= 0 ? 1 : -1;
  const sSign = (sc(2) + sc(3)) / 2, [sx0, sx1] = xr(nSide, 0.5492, 0.554);
  box(pose(sSign - 0.085), pose(sSign + 0.085), sx0, sx1, 0.042, 0.142, cSign, 63);
}

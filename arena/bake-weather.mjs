// Periodic 48³ RG8 density volume. Bake on the build machine, never on
// a pilot's render thread. Red is ridged gradient noise plus low cloud
// masses. Green is independent three-octave Worley noise for erosion.
const N = 48;
const N2 = N * N;
const N3 = N2 * N;
const INV_R2 = 1.15;
const R2 = 1 / INV_R2;
const G = Math.SQRT1_2;

const GX = new Float64Array([G, -G, G, -G, G, -G, G, -G, 0, 0, 0, 0]);
const GY = new Float64Array([G, G, -G, -G, 0, 0, 0, 0, G, -G, G, -G]);
const GZ = new Float64Array([0, 0, 0, 0, G, G, -G, -G, G, G, -G, -G]);

function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildAxis(P, phase, c0, c1, f0, f1, s) {
  const scale = P / N;
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) * scale + phase;
    const fl = Math.floor(u);
    const t = u - fl;
    const idx = ((fl % P) + P) % P;
    c0[i] = idx;
    c1[i] = idx + 1 === P ? 0 : idx + 1;
    f0[i] = t;
    f1[i] = t - 1;
    s[i] = t * t * t * (t * (t * 6 - 15) + 10);
  }
}

function addWorley(P, weight, out, rng, sc) {
  const W = N / P;
  const P2 = P * P;
  const P3 = P2 * P;
  const ox = sc.gx;
  const oy = sc.gy;
  const oz = sc.gz;
  for (let i = 0; i < P3; i++) {
    ox[i] = 0.08 + rng() * 0.84;
    oy[i] = 0.08 + rng() * 0.84;
    oz[i] = 0.08 + rng() * 0.84;
  }

  const u = sc.u;
  const invW = 1 / W;
  for (let l = 0; l < W; l++) u[l] = (l + 0.5) * invW;
  const uMin = u[0];
  const uMax = u[W - 1];

  const { cPx, cPy, cPz, cMx, cMy, zPx, zPy, zDz, zMx, yPx, yDyz } = sc;

  for (let cz = 0; cz < P; cz++) {
    const zBase = cz * W;
    const nz0 = (cz === 0 ? P - 1 : cz - 1) * P2;
    const nz1 = cz * P2;
    const nz2 = (cz + 1 === P ? 0 : cz + 1) * P2;

    for (let cy = 0; cy < P; cy++) {
      const yBase = cy * W;
      const ny0 = (cy === 0 ? P - 1 : cy - 1) * P;
      const ny1 = cy * P;
      const ny2 = (cy + 1 === P ? 0 : cy + 1) * P;

      for (let cx = 0; cx < P; cx++) {
        const xBase = cx * W;
        const nx0 = cx === 0 ? P - 1 : cx - 1;
        const nx1 = cx;
        const nx2 = cx + 1 === P ? 0 : cx + 1;

        const cIdx = nz1 + ny1 + nx1;
        const px0 = ox[cIdx];
        const py0 = oy[cIdx];
        const pz0 = oz[cIdx];

        const dxA = uMin - px0;
        const dxB = uMax - px0;
        const maxDx0 = dxA * dxA > dxB * dxB ? dxA * dxA : dxB * dxB;
        const dyA = uMin - py0;
        const dyB = uMax - py0;
        const maxDy0 = dyA * dyA > dyB * dyB ? dyA * dyA : dyB * dyB;
        const dzA = uMin - pz0;
        const dzB = uMax - pz0;
        const maxDz0 = dzA * dzA > dzB * dzB ? dzA * dzA : dzB * dzB;

        const cSum = maxDx0 + maxDy0 + maxDz0;
        const cBound = cSum < R2 ? cSum : R2;

        let cLen = 0;
        for (let dz = -1; dz <= 1; dz++) {
          const zOff = dz < 0 ? nz0 : dz > 0 ? nz2 : nz1;
          for (let dy = -1; dy <= 1; dy++) {
            const zyOff = zOff + (dy < 0 ? ny0 : dy > 0 ? ny2 : ny1);
            for (let dx = -1; dx <= 1; dx++) {
              const idx = zyOff + (dx < 0 ? nx0 : dx > 0 ? nx2 : nx1);
              const px = dx + ox[idx];
              const py = dy + oy[idx];
              const pz = dz + oz[idx];
              const mx = dx < 0 ? (uMin - px) * (uMin - px) : dx > 0 ? (px - uMax) * (px - uMax) : 0;
              const my = dy < 0 ? (uMin - py) * (uMin - py) : dy > 0 ? (py - uMax) * (py - uMax) : 0;
              const mz = dz < 0 ? (uMin - pz) * (uMin - pz) : dz > 0 ? (pz - uMax) * (pz - uMax) : 0;
              if (mx + my + mz <= cBound) {
                cPx[cLen] = px;
                cPy[cLen] = py;
                cPz[cLen] = pz;
                cMx[cLen] = mx;
                cMy[cLen] = my;
                cLen++;
              }
            }
          }
        }

        for (let lz = 0; lz < W; lz++) {
          const uz = u[lz];
          const czD = uz - pz0;
          const czD2 = czD * czD;
          const zSum = czD2 + maxDy0 + maxDx0;
          const zBound = zSum < R2 ? zSum : R2;
          let zLen = 0;
          for (let i = 0; i < cLen; i++) {
            const dzv = uz - cPz[i];
            const dz2 = dzv * dzv;
            if (dz2 + cMy[i] + cMx[i] <= zBound) {
              zPx[zLen] = cPx[i];
              zPy[zLen] = cPy[i];
              zDz[zLen] = dz2;
              zMx[zLen] = cMx[i];
              zLen++;
            }
          }
          if (zLen === 0) continue;

          const sliceOff = (zBase + lz) * N2;
          for (let ly = 0; ly < W; ly++) {
            const uy = u[ly];
            const cyD = uy - py0;
            const ySum = czD2 + cyD * cyD + maxDx0;
            const yBound = ySum < R2 ? ySum : R2;
            let yLen = 0;
            for (let i = 0; i < zLen; i++) {
              const dyv = uy - zPy[i];
              const dyz = zDz[i] + dyv * dyv;
              if (dyz + zMx[i] <= yBound) {
                yPx[yLen] = zPx[i];
                yDyz[yLen] = dyz;
                yLen++;
              }
            }
            if (yLen === 0) continue;

            const rowOff = sliceOff + (yBase + ly) * N + xBase;
            for (let lx = 0; lx < W; lx++) {
              const ux = u[lx];
              let best = R2;
              for (let i = 0; i < yLen; i++) {
                const dxv = ux - yPx[i];
                const d2 = yDyz[i] + dxv * dxv;
                if (d2 < best) best = d2;
              }
              if (best < R2) {
                const s = 1 - best * INV_R2;
                out[rowOff + lx] += s * s * (3 - 2 * s) * weight;
              }
            }
          }
        }
      }
    }
  }
}

function addPerlin(P, amp, bAmp, fbm, billow, rng, sc) {
  const P2 = P * P;
  const P3 = P2 * P;
  const {
    gx, gy, gz, gxZ, gyZ, gzZ, rowA, rowB,
    xc0, xc1, xf0, xf1, xs,
    yc0, yc1, yf0, yf1, ys,
    zc0, zc1, zf0, zf1, zs,
  } = sc;

  for (let i = 0; i < P3; i++) {
    const g = (rng() * 12) | 0;
    gx[i] = GX[g];
    gy[i] = GY[g];
    gz[i] = GZ[g];
  }

  buildAxis(P, rng(), xc0, xc1, xf0, xf1, xs);
  buildAxis(P, rng(), yc0, yc1, yf0, yf1, ys);
  buildAxis(P, rng(), zc0, zc1, zf0, zf1, zs);

  for (let z = 0; z < N; z++) {
    const z0 = zc0[z] * P2;
    const z1 = zc1[z] * P2;
    const fz0 = zf0[z];
    const fz1 = zf1[z];
    const sz = zs[z];
    for (let k = 0; k < P2; k++) {
      const i0 = z0 + k;
      const i1 = z1 + k;
      gxZ[k] = gx[i0] + (gx[i1] - gx[i0]) * sz;
      gyZ[k] = gy[i0] + (gy[i1] - gy[i0]) * sz;
      const a = gz[i0] * fz0;
      gzZ[k] = a + (gz[i1] * fz1 - a) * sz;
    }

    const zSlice = z * N2;
    for (let y = 0; y < N; y++) {
      const y0 = yc0[y] * P;
      const y1 = yc1[y] * P;
      const fy0 = yf0[y];
      const fy1 = yf1[y];
      const sy = ys[y];
      for (let cx = 0; cx < P; cx++) {
        const j0 = y0 + cx;
        const j1 = y1 + cx;
        const ax0 = gxZ[j0];
        rowA[cx] = ax0 + (gxZ[j1] - ax0) * sy;
        const b0 = gyZ[j0] * fy0 + gzZ[j0];
        const b1 = gyZ[j1] * fy1 + gzZ[j1];
        rowB[cx] = b0 + (b1 - b0) * sy;
      }

      const base = zSlice + y * N;
      if (bAmp > 0) {
        for (let x = 0; x < N; x++) {
          const x0 = xc0[x];
          const x1 = xc1[x];
          const v0 = rowA[x0] * xf0[x] + rowB[x0];
          const v1 = rowA[x1] * xf1[x] + rowB[x1];
          const n = v0 + (v1 - v0) * xs[x];
          fbm[base + x] += n * amp;
          billow[base + x] += Math.sqrt(n * n + 0.02) * bAmp;
        }
      } else {
        for (let x = 0; x < N; x++) {
          const x0 = xc0[x];
          const x1 = xc1[x];
          const v0 = rowA[x0] * xf0[x] + rowB[x0];
          const v1 = rowA[x1] * xf1[x] + rowB[x1];
          fbm[base + x] += (v0 + (v1 - v0) * xs[x]) * amp;
        }
      }
    }
  }
}

export function vaporNoise(seed = 0x56415052) {
  const rng = createRng(seed);
  const worley = new Float32Array(N3);
  const fbm = new Float32Array(N3);
  const billow = new Float32Array(N3);

  const sc = {
    gx: new Float64Array(24 * 24 * 24),
    gy: new Float64Array(24 * 24 * 24),
    gz: new Float64Array(24 * 24 * 24),
    gxZ: new Float64Array(24 * 24),
    gyZ: new Float64Array(24 * 24),
    gzZ: new Float64Array(24 * 24),
    rowA: new Float64Array(24),
    rowB: new Float64Array(24),
    xc0: new Int32Array(N),
    xc1: new Int32Array(N),
    xf0: new Float64Array(N),
    xf1: new Float64Array(N),
    xs: new Float64Array(N),
    yc0: new Int32Array(N),
    yc1: new Int32Array(N),
    yf0: new Float64Array(N),
    yf1: new Float64Array(N),
    ys: new Float64Array(N),
    zc0: new Int32Array(N),
    zc1: new Int32Array(N),
    zf0: new Float64Array(N),
    zf1: new Float64Array(N),
    zs: new Float64Array(N),
    u: new Float64Array(12),
    cPx: new Float64Array(27),
    cPy: new Float64Array(27),
    cPz: new Float64Array(27),
    cMx: new Float64Array(27),
    cMy: new Float64Array(27),
    zPx: new Float64Array(27),
    zPy: new Float64Array(27),
    zDz: new Float64Array(27),
    zMx: new Float64Array(27),
    yPx: new Float64Array(27),
    yDyz: new Float64Array(27),
  };

  addWorley(4, 0.625, worley, rng, sc);
  addWorley(8, 0.25, worley, rng, sc);
  addWorley(16, 0.125, worley, rng, sc);

  addPerlin(3, 0.5, 0.55, fbm, billow, rng, sc);
  addPerlin(6, 0.27, 0.3, fbm, billow, rng, sc);
  addPerlin(12, 0.15, 0.15, fbm, billow, rng, sc);
  addPerlin(24, 0.08, 0, fbm, billow, rng, sc);

  let wMin = Infinity;
  let wMax = -Infinity;
  let pMin = Infinity;
  let pMax = -Infinity;
  let bMin = Infinity;
  let bMax = -Infinity;
  for (let i = 0; i < N3; i++) {
    const w = worley[i];
    const p = fbm[i];
    const b = billow[i];
    if (w < wMin) wMin = w;
    if (w > wMax) wMax = w;
    if (p < pMin) pMin = p;
    if (p > pMax) pMax = p;
    if (b < bMin) bMin = b;
    if (b > bMax) bMax = b;
  }

  const wInv = wMax > wMin ? 1 / (wMax - wMin) : 1;
  const pInv = pMax > pMin ? 1 / (pMax - pMin) : 1;
  const bInv = bMax > bMin ? 1 / (bMax - bMin) : 1;

  for (let i = 0; i < N3; i++) {
    worley[i] = (worley[i] - wMin) * wInv;
  }

  let sum = 0;
  let sumSq = 0;
  for (let z = 0; z < N; z++) {
    const zSlice = z * N2;
    const wzSlice = (z < 24 ? z + 24 : z - 24) * N2;
    for (let y = 0; y < N; y++) {
      const base = zSlice + y * N;
      const wRow = wzSlice + (y < 32 ? y + 16 : y - 32) * N;
      for (let x = 0; x < N; x++) {
        const idx = base + x;
        const p = (fbm[idx] - pMin) * pInv;
        const b = (billow[idx] - bMin) * bInv;
        const w = worley[wRow + (x <= 18 ? 18 - x : 66 - x)];
        const v = p * 0.5 + b * 0.22 + w * 0.28;
        fbm[idx] = v;
        sum += v;
        sumSq += v * v;
      }
    }
  }

  const mean = sum / N3;
  const variance = sumSq / N3 - mean * mean;
  const invStd = variance > 1e-10 ? 0.65 / Math.sqrt(variance) : 1;

  let rMin = Infinity;
  let rMax = -Infinity;
  for (let i = 0; i < N3; i++) {
    const t = (fbm[i] - mean) * invStd;
    const s = 0.5 + 0.5 * (t / Math.sqrt(1 + t * t));
    fbm[i] = s;
    if (s < rMin) rMin = s;
    if (s > rMax) rMax = s;
  }

  const rInv = rMax > rMin ? 1 / (rMax - rMin) : 1;
  const data = new Uint8Array(N3 * 2);
  for (let i = 0; i < N3; i++) {
    let r = (fbm[i] - rMin) * rInv;
    r = r * (1.2 - 0.2 * r);
    const g = worley[i];
    data[i * 2] = r <= 0 ? 0 : r >= 1 ? 255 : (r * 255 + 0.5) | 0;
    data[i * 2 + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
  }

  return data
}

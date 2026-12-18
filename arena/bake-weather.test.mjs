import test from 'node:test';
import assert from 'node:assert/strict';
import { vaporNoise } from './bake-weather.mjs';

const N = 48, VOXELS = N * N * N, CH = 2;
const at = (d, x, y, z, c) => d[((z * N + y) * N + x) * CH + c];

test('deterministic 48^3 RG8 Uint8Array', () => {
  const a = vaporNoise(), b = vaporNoise();
  assert.ok(a instanceof Uint8Array);
  assert.equal(a.length, VOXELS * CH);
  assert.deepEqual(a, b);
});

test('nonconstant planes across all axes', () => {
  const d = vaporNoise();
  for (let c = 0; c < CH; c++)
    for (let i = 0; i < N; i++) {
      let x0 = 255, x1 = 0, y0 = 255, y1 = 0, z0 = 255, z1 = 0;
      for (let j = 0; j < N; j++)
        for (let k = 0; k < N; k++) {
          const vx = at(d, i, j, k, c), vy = at(d, j, i, k, c), vz = at(d, j, k, i, c);
          if (vx < x0) x0 = vx; if (vx > x1) x1 = vx;
          if (vy < y0) y0 = vy; if (vy > y1) y1 = vy;
          if (vz < z0) z0 = vz; if (vz > z1) z1 = vz;
        }
      assert.ok(x0 < x1 && y0 < y1 && z0 < z1, `constant plane ${i} ch ${c}`);
    }
});

test('seam ratio and channel std dev within bounds', () => {
  const d = vaporNoise();
  let seam = 0, inner = 0;
  const sum = [0, 0], sumSq = [0, 0];
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++)
        for (let c = 0; c < CH; c++) {
          const v = at(d, x, y, z, c);
          sum[c] += v; sumSq[c] += v * v;
          const dx = Math.abs(v - at(d, (x + 1) % N, y, z, c));
          const dy = Math.abs(v - at(d, x, (y + 1) % N, z, c));
          const dz = Math.abs(v - at(d, x, y, (z + 1) % N, c));
          if (x === N - 1) seam += dx; else inner += dx;
          if (y === N - 1) seam += dy; else inner += dy;
          if (z === N - 1) seam += dz; else inner += dz;
        }
  const ratio = (seam * (N - 1)) / inner;
  assert.ok(ratio > 0.65 && ratio <= 1.25, `seam ratio ${ratio}`);
  for (let c = 0; c < CH; c++) {
    const mean = sum[c] / VOXELS;
    assert.ok(Math.sqrt(Math.max(0, sumSq[c] / VOXELS - mean * mean)) > 18, `ch ${c} std`);
  }
});

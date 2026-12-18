/*! © HKSAR Government, Lands Department and relevant organisations.
 * Adapted from CSDI 3D Visualisation Map, 11-SW-13C, T33000144000106E10.
 * https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1671676915450_88604
 * 種植道 Plantation Road alignment from OpenStreetMap way 864159549, ODbL 1.0.
 * © OpenStreetMap contributors, https://www.openstreetmap.org/copyright */
import {peakGrade} from './peak-grade.mjs'
export const plantationBend = [[-307.657,445.246],[-303.01,448.721],[-300.597,450.947],[-297.66,452.518]]
// 33 by 25 half-unit samples, signed 0.02u corrections. Outer row and column stay at the ordinary grade.
const delta = Int8Array.from(atob(
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+zv9Pj7AAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAADBQzW5uvv8/Ly8vP9BxEcAAAAAAAAAAAAAAAAAAAAAAAbHhsS/OHk5efn3uDr9QAIEBggFur4AAAAAAAA' +
  'AAAAAAAODxESEArY1dfZ28zP2uz0/AQMFB8j8usAAAAAAAAAAAD+AAEDAfz41cfJy83a28zV5/D4AAsTGyIbAgAA' +
  'AAAAAADu8PHz7url4dC5u73FzdfQ0tXg7PT8BAwUDwAAAAAAAAAJDwLm29fSzcnEq621vcfMzunR0dzr8/sDBwAA' +
  'AAAAAAAAAAEFCvzjxLaxrZ6lrbfAysDw9tfQ3efy/gAAAAAAAAAAAAAAAAAA/PHgxqianaewucO36gD94sj7/wAA' +
  'AAAAAAAAAAAAAAAAAAAAAPzGn5ihqrO9vNb9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAyZqSm6StuMPE3f8AAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAMycjJWeqrXBxbT9AAAAAAAAAAAAAAAAAAAAAAAAAAAAAADNmYSOmqWttb/c+gAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAzp2Ei5Obo6uz0/0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPjIsYWMlJykyPsA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9caphI2Vv/sAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADuq4nC8/8A' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAO36AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
), c => c.charCodeAt(0))

function junction(ground, delta) {
  const step = (ix, iz) => (delta && ix > 0 && ix < 32 && iz > 0 && iz < 24 ? delta[iz * 33 + ix] || 0 : 0);
  function grade(x, z) {
    const y = ground(x, z);
    if (!(x > -312 && x < -296 && z > 444 && z < 456)) return y;
    const fx = (x + 312) * 2, fz = (z - 444) * 2;
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz;
    const ne = step(ix + 1, iz), sw = step(ix, iz + 1);
    const d = u + v <= 1
      ? step(ix, iz) * (1 - u - v) + ne * u + sw * v
      : step(ix + 1, iz + 1) * (u + v - 1) + ne * (1 - v) + sw * (1 - u);
    return y + d * 0.02;
  }

  function near(p) {
    if (!p || typeof p !== "object") return false;
    const { x, y, z } = p;
    if (x < -314 || x > -294 || z < 442 || z > 458) return false;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
    const x0 = Math.max(1, Math.floor((x + 310.2) * 2)), x1 = Math.min(31, Math.ceil((x + 313.8) * 2));
    const z0 = Math.max(1, Math.floor((z - 445.8) * 2)), z1 = Math.min(23, Math.ceil((z - 442.2) * 2));
    for (let iz = z0; iz <= z1; iz++) {
      const dz = z - (444 + iz * 0.5);
      for (let ix = x0; ix <= x1; ix++) {
        if (!step(ix, iz)) continue;
        const dx = x - (-312 + ix * 0.5);
        if (dx * dx + dz * dz <= 3.24 + 1e-9) return Math.abs(y - grade(x, z)) <= 4;
      }
    }
    return false;
  }

  function append(positions, colors, headings, indices, tint, horizon) {
    const base = positions.length / 3;
    for (let iz = 0; iz < 25; iz++)
      for (let ix = 0; ix < 33; ix++) {
        const x = -312 + ix * 0.5, z = 444 + iz * 0.5, y = ground(x, z) + step(ix, iz) * 0.02;
        const i = base + iz * 33 + ix;
        positions.push(x, y, z);
        colors.push(...tint(x, z, y, 4));
        headings.push(horizon(x, z, y, 0.957, -0.289), horizon(x, z, y, -0.917, 0.399));
        if (iz < 24 && ix < 32) indices.push(i, i + 33, i + 1, i + 1, i + 33, i + 34);
      }
  }
  return { grade, append, near };
}

export const {grade: junctionGrade, append: appendJunction, near: nearJunction} = junction(peakGrade,delta)

// Identify only the trees intersecting the bend. Source buffers remain unchanged.
export function atPlantation(x,z,radius) {
  if (x < -311 || x > -295 || z < 443 || z > 455) return false
  for (let i=1;i<plantationBend.length;i++) {
    const [ax,az]=plantationBend[i-1], [bx,bz]=plantationBend[i]
    const dx=bx-ax,dz=bz-az
    const f=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)))
    const u=x-ax-dx*f,v=z-az-dz*f,r=.41+.41*radius
    if (u*u+v*v<=r*r) return true
  }
  return false
}

const shoulderTrees = [[-297.64,453.18],[-297.39,451.85],[-305.39,448.96],[-307.88,446.78]]
export function plantationShoulder(x) {
  // Reuse the displaced trees as canopy along the outside of the cut.
  // Their display positions and stems move together and reset on survey removal.
  if (x > -301.0) return shoulderTrees[0]
  if (x > -303.0) return shoulderTrees[1]
  if (x > -304.0) return shoulderTrees[2]
  return shoulderTrees[3]
}

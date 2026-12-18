import { coast } from './shore-data.mjs'

// The city, simulation and harbour mesh share exactly the same coastline.
// Each row bins only intersecting edges. No geometry library on the server.
const stride = 8
const rows = new Map()
for (const ring of coast) {
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const x = ring[j] / 10, z = ring[j + 1] / 10
    const x1 = ring[i] / 10, z1 = ring[i + 1] / 10
    if (z === z1) continue
    const low = Math.min(z, z1), high = Math.max(z, z1)
    const edge = { x, z, low, high, slope: (x1 - x) / (z1 - z) }
    for (let row = Math.floor(low / stride); row < high / stride; row++) {
      let bin = rows.get(row)
      if (!bin) {
        bin = []
        rows.set(row, bin)
      }
      bin.push(edge)
    }
  }
}

export function isLand(x, z) {
  const edges = rows.get(Math.floor(z / stride))
  if (!edges) return false
  let land = false
  for (const e of edges) {
    if (z >= e.low && z < e.high && x < e.x + (z - e.z) * e.slope) land = !land
  }
  return land
}

import { gardens } from './shore-parks.mjs'
import { roadLines } from './roads-data.mjs'
import { promenades } from './roads-promenades.mjs'
import { coveredRoutes } from './shore-walk.mjs'
import { isLand } from './shore.mjs'
import { nearBuildings } from './skyline-collision.mjs'
import { terrainHeight } from './terrain-height.mjs'

function pavementIndex() {
  const grid = new Map()
  const cell = v => Math.floor(v / 8)
  const key = (x, z) => x + z * 1024
  function segment(x, z, x1, z1, radius) {
    const dx = x1 - x, dz = z1 - z
    const edge = { x, z, dx, dz, inv: 1 / (dx * dx + dz * dz || 1), r2: radius * radius }
    for (let u = cell(Math.min(x, x1) - radius); u <= cell(Math.max(x, x1) + radius); u++) {
      for (let v = cell(Math.min(z, z1) - radius); v <= cell(Math.max(z, z1) + radius); v++) {
        const k = key(u, v)
        let list = grid.get(k)
        if (!list) {
          list = []
          grid.set(k, list)
        }
        list.push(edge)
      }
    }
  }
  for (const { points, width } of roadLines) {
    for (let i = 1; i < points.length; i++) {
      segment(...points[i - 1], ...points[i], width / 2 + .35)
    }
  }
  for (const path of coveredRoutes) segment(...path, 1.17)
  // Footpaths, tram tracks and service streets store metres.
  for (const path of promenades) {
    for (let i = 3; i < path.length; i += 2) {
      segment(path[i - 2] / 5, path[i - 1] / 5, path[i] / 5, path[i + 1] / 5, .84)
    }
  }
  return (x, z) => {
    const entries = grid.get(key(cell(x), cell(z)))
    if (!entries) return false
    for (const e of entries) {
      const u = x - e.x, v = z - e.z
      const t = Math.min(1, Math.max(0, (u * e.dx + v * e.dz) * e.inv))
      if ((u - t * e.dx) ** 2 + (v - t * e.dz) ** 2 < e.r2) return true
    }
    return false
  }
}

function gardenArea(ring, visit) {
  let left = Infinity, right = -Infinity, north = Infinity, south = -Infinity
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i], z = ring[i + 1]
    left = Math.min(left, x)
    right = Math.max(right, x)
    north = Math.min(north, z)
    south = Math.max(south, z)
  }
  for (let u = left + 12; u < right; u += 29) {
    for (let v = north + 12; v < south; v += 29) {
      let inside = false
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const a = ring[i + 1], b = ring[j + 1]
        if ((a > v) !== (b > v) && u < ring[i] + (v - a) * (ring[j] - ring[i]) / (b - a)) {
          inside = !inside
        }
      }
      if (inside) visit(u / 10, v / 10)
    }
  }
}

export function plantSites(random, foliage = []) {
  const inStreet = pavementIndex()
  const seen = new Set(), sites = []
  function place(x, z, size, bush = false) {
    // Wan Chai Sports Ground's mapped lawn includes the running track.
    const dx = x - 237.82, dz = z - 215.51
    const along = dx * .34 + dz * .94, across = dx * .94 - dz * .34
    if (Math.max(0, Math.abs(along) - 8.54) ** 2 + across ** 2 < 10.1 ** 2) return
    const gap = bush ? .82 : 2.6
    const key = Math.round(x / gap) + 2048 * Math.round(z / gap) + (bush ? 1e7 : 0)
    if (seen.has(key) || !isLand(x, z) || inStreet(x, z) || nearBuildings(x, z, .55).length) return
    const y = terrainHeight(x, z)
    if (y > 18) return
    seen.add(key)
    sites.push({ x, z, y, size, bush })
  }
  for (const ring of gardens) gardenArea(ring, (x, z) => {
    if (random() < .56 + Math.sin(x * .3 + z * .1) * .25) {
      place(x + random() * 2 - 1, z + random() * 2 - 1, 1.6 + random() * 1.4)
    }
  })
  // Pocket gardens on the Tsim Sha Tsui promenade. Find the first
  // landing behind each quay so the bays stay parallel to the water.
  for (let x = 57; x < 211; x += 3.45) {
    for (let z = -39; z > -105; z -= .5) {
      if (!isLand(x, z)) continue
      place(x, z - 3 - random(), 1.55 + random() * .78)
      break
    }
  }
  // Shelter belts between Central's passenger berths and promenade.
  for (let i = 0; i < 42; i++) {
    const x = -215 + i * 3.15
    place(x, 64 + .307 * (x + 215) + random() * 1.3, 1.9 + random() * .95)
    place(x + .65, 69 + .307 * (x + 215), 1.6 + random())
  }
  for (const { points, width, speed, elevated } of roadLines) {
    if (elevated || !speed) continue
    const sign = random() < .5 ? 1 : -1
    const inset = sign * (.7 + width * .5)
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1], [a, b] = points[i]
      const length = Math.hypot(a - x, b - z)
      const count = Math.floor(length / 6.5)
      if (count < 2) continue
      for (let j = 0; j < count; j++) {
        const u = (j + .5) / count
        place(x + (a - x) * u + inset * (b - z) / length,
          z + (b - z) * u - inset * (a - x) / length, 1.45 + .85 * random())
      }
    }
  }
  for (const { x,z,size,bush } of foliage) place(x,z,size * (.87 + random()*.27),bush)
  return sites
}

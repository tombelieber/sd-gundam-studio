import {foothills} from './terrain-foothills.mjs'
import {ridges} from './terrain-ridges.mjs'

// One sampler for the visible triangles, flight, hitscan and foundations.
// The fine grid nests in an opening in the coarser outer grid.
function unpack(encoded, width, depth, pitch) {
  const n = 2 * width / pitch + 1
  const values = new Float32Array(n * (2 * depth / pitch + 1)).fill(-1)
  const bytes = atob(encoded)
  let j = 0
  for (let i = 0; i < bytes.length; ++i) {
    const sample = bytes.charCodeAt(i)
    if (sample) values[j++] = sample * .5 - 1
    else j += bytes.charCodeAt(++i)
  }
  if (j !== values.length) throw Error('Incomplete terrain')
  return {width, depth, pitch, values, n}
}

function sample({width, depth, pitch, values, n}, x, z) {
  const u = (x + width) / pitch, v = (z + depth) / pitch
  const i = Math.min(n - 2, Math.floor(u))
  const j = Math.min(values.length / n - 2, Math.floor(v))
  const k = i + n * j, a = u - i, b = v - j
  const east = values[k + 1], south = values[k + n]
  // Same diagonal as the index buffer. Bilinear interpolation can put feet
  // below the mesh by more than a meter on steep ravines.
  if (a + b <= 1) return values[k] * (1 - a - b) + east * a + south * b
  return values[k + n + 1] * (a + b - 1) + east * (1 - b) + south * (1 - a)
}

const inner = unpack(foothills, 640, 480, 4)
const outer = unpack(ridges, 2112, 1728, 16)

// Snap the denser ring to the coarse edge, avoiding T-junction cracks.
for (const side of [-1,1]) {
  const {width,depth,pitch,n,values} = inner
  for (let x = -width; x <= width; x += pitch) {
    const k = (x + width) / pitch + (side > 0 ? values.length - n : 0)
    values[k] = sample(outer, x, side * depth)
  }
  for (let z = -depth; z <= depth; z += pitch) {
    const k = (z + depth) / pitch * n + (side > 0 ? n - 1 : 0)
    values[k] = sample(outer, side * width, z)
  }
}

export function terrainHeight(x,z) {
  const ax = Math.abs(x), az = Math.abs(z)
  if (ax <= inner.width && az <= inner.depth) return sample(inner, x, z)
  if (ax <= outer.width && az <= outer.depth) return sample(outer, x, z)
  return -1
}

export const relief = [
  {width: inner.width, depth: inner.depth, pitch: inner.pitch},
  {width: outer.width, depth: outer.depth, pitch: outer.pitch}
]

// Decorative layout on the surveyed summit. Use the same footprint for the
// chase camera and hitscan as for the transmission frames and top lights.
export const summitMasts = [[-436,332,14],[-429,330,9.5],[-441,328,8]].map(([x,z,shaft])=>({
  x,z,w:1.84,d:1.84,h:terrainHeight(x,z)+shaft+.96,shaft
}))

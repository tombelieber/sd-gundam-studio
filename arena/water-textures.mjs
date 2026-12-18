import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RedFormat, RGBAFormat,
} from 'three'
import {coast} from './shore-data.mjs'

function texture(data, width, height, format) {
  const map = new DataTexture(data, width, height, format)
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}

// A periodic slope field from integer spatial frequencies. Mip filtering removes
// sub-pixel waves progressively rather than aliasing into distant bright dots.
export function capillaries() {
  const n = 128, mask = n - 1
  const bytes = new Uint8ClampedArray(n * n * 4)
  const waves = new Float32Array(n * n * 3)
  const trig = Float32Array.from({length: n}, (_, i) => Math.cos(2 * Math.PI * i / n))
  let seed = 1711
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
  for (let i = 0; i < 64; i++) {
    const phase = Math.floor(rand() * n)
    const k = 2.4 * Math.pow(18, rand())
    const angle = Math.PI * rand()
    const u = Math.round(k * Math.cos(angle)), v = Math.round(k * Math.sin(angle))
    const xSlope = u / k, zSlope = v / k
    const height = 7 / k
    let j = 0
    for (let z = 0; z < n; z++) {
      for (let x = 0, a = phase + z * v; x < n; x++, a += u) {
        const c = trig[a & mask]
        waves[j++] += c * xSlope
        waves[j++] += c * zSlope
        waves[j++] += trig[(a - n / 4) & mask] * height
      }
    }
  }
  for (let i = 0; i < n * n; i++) {
    bytes[i * 4] = 127.5 + 11.3 * waves[i * 3]
    bytes[i * 4 + 1] = 127.5 + 11.3 * waves[i * 3 + 1]
    bytes[i * 4 + 2] = 255 * rand()
    bytes[i * 4 + 3] = 127.5 + 5.6 * waves[i * 3 + 2]
  }
  const tex = texture(new Uint8Array(bytes.buffer), n, n, RGBAFormat)
  tex.wrapS = tex.wrapT = RepeatWrapping
  return tex
}

export const shoreWidth = 1536
export const shoreDepth = 1280

export const shoreRadius = 9
export const seaWalls = [...coast, [-480,-640,-480,640,480,640,480,-640]]

// The nearest real segment gives a sub-texel distance. Rounding the coast into
// discrete dabs left stair-steps in the breakers, especially on slanted piers.
// Texel centres are offset by half a pixel. Keep the outer border empty so
// clamped samples beyond Hong Kong cannot repeat the very last shoreline.
export function edgeDistance() {
  const w = shoreWidth, h = shoreDepth, radius = shoreRadius
  const bytes = new Uint8Array(w*h)
  for (const ring of seaWalls) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const x = ring[j] * .1 + w / 2 - .5, z = ring[j + 1] * .1 + h / 2 - .5
      const u = (ring[i] - ring[j]) * .1, v = (ring[i+1] - ring[j+1]) * .1
      const inv = 1 / Math.max(.0001,u*u + v*v)
      const x0 = Math.max(1,Math.ceil(Math.min(x,x+u)-radius))
      const x1 = Math.min(w-2,Math.floor(Math.max(x,x+u)+radius))
      const z0 = Math.max(1,Math.ceil(Math.min(z,z+v)-radius))
      const z1 = Math.min(h-2,Math.floor(Math.max(z,z+v)+radius))
      for (let b=z0; b<=z1; b++) for (let a=x0; a<=x1; a++) {
        const t = Math.max(0, Math.min(1, ((a-x)*u + (b-z)*v)*inv))
        const dx = a-x-u*t, dz = b-z-v*t, d2 = dx*dx + dz*dz
        if (d2>=radius*radius) continue
        const index = b*w+a
        bytes[index] = Math.max(bytes[index], Math.round(255 * (1 - Math.sqrt(d2)/radius)))
      }
    }
  }
  return texture(bytes, w, h, RedFormat)
}

// The distance between the closest two bubble centres approaches zero along
// the separating film. Bake both the film and pore radius to a periodic tile
// so the dissolving edges can be sampled cheaply and filtered in the distance.
export function bubbles() {
  const size = 128, cells = 16, pitch = size / cells
  const pixels = new Uint8ClampedArray(size*size*4)
  let seed = 9143
  const centres = Float32Array.from({length:cells*cells*2}, () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    return .06 + .88*seed/4294967296
  })
  for (let i=0; i<size*size; i++) {
    const x = ((i%size)+.5)/pitch, z = (Math.floor(i/size)+.5)/pitch
    let nearest = Infinity, second = Infinity, id = 0
    for (let v=Math.floor(z)-1; v<=Math.floor(z)+1; v++) {
      for (let u=Math.floor(x)-1; u<=Math.floor(x)+1; u++) {
        const station = ((u & (cells-1)) + (v & (cells-1))*cells) * 2
        const dx = u+centres[station]-x, dz = v+centres[station+1]-z
        const d = dx*dx+dz*dz
        if (d<nearest) {
          second = nearest
          nearest = d
          id = station
        } else if (d<second) second = d
      }
    }
    const d = Math.sqrt(nearest), film = Math.sqrt(second)-d
    pixels[i*4] = 255-780*film
    pixels[i*4+1] = d*348
    pixels[i*4+2] = centres[id]*255
    pixels[i*4+3] = centres[id+1]*255
  }
  const tex = texture(new Uint8Array(pixels.buffer),size,size,RGBAFormat)
  tex.wrapS = tex.wrapT = RepeatWrapping
  return tex
}

import * as T from 'three'
import { plantSites } from './shore-planting.mjs'
import { closeTrees } from './shore-crown.mjs'

function seeded() {
  let value = 4131
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0
    return value / 4294967296
  }
}

function texture(pixels, size) {
  const tex = new T.DataTexture(pixels, size, size)
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.colorSpace = T.SRGBColorSpace
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

// Bake many overlapping leaf clusters into a small, alpha-tested crown.
// The plan card keeps treetops closed when the camera looks straight down.
function leafTexture() {
  const random = seeded(), size = 256
  const pixels = new Uint8ClampedArray(size * size * 4)
  function dab(cx, cy, w, h, r, g, b, roughness = 0) {
    for (let j = Math.max(0, Math.floor(cy - h)); j < Math.min(size, cy + h); j++) {
      const v = (j - cy) / h
      const half = Math.sqrt(Math.max(0, 1 - v * v)) * w
      for (let i = Math.max(0, Math.ceil(cx - half)); i <= Math.min(size - 1, cx + half); i++) {
        const k = (i + size * j) * 4
        const light = 1 - roughness * (random() + v)
        pixels[k] = r * light
        pixels[k + 1] = g * light
        pixels[k + 2] = b * light
        pixels[k + 3] = 255
      }
    }
  }
  for (let i = 0; i < 143; i++) {
    dab(128 + .00036 * i * i, i, 4.6 - i * .02, 1.8, 80, 74, 58, .26)
  }
  for (let arm = 0; arm < 15; arm++) {
    const reach = random() * 72 * (arm % 2 ? 1 : -1)
    const start = 36 + random() * 59
    for (let i = 0; i < 92; i++) {
      const u = i / 92
      dab(128 + reach * u, start + u * 88, 2.4 - u * 1.9, 1.4, 77, 76, 60)
    }
  }
  for (let i = 0; i < 172; i++) {
    const angle = i * 2.39996, radius = Math.sqrt(random())
    const cx = 128 + Math.cos(angle) * (94 + 11 * Math.sin(3.72*angle)) * radius
    const cy = 161 + Math.sin(angle) * (58 + 17 * Math.cos(2.5*angle)) * radius
    const tone = .56 + random() * .33 + (cy - 82) / 220
    dab(cx, cy, 15, 13, 46 * tone, 70 * tone, 45 * tone, .2)
    for (let k = 0; k < 48; k++) {
      const a = random() * 6.28, d = random() * 18
      const dx = Math.cos(a) * d, dy = Math.sin(a) * d
      const light = tone * (.69 + random() * .64 + dy * .021)
      dab(cx + dx, cy + dy, 1 + random() * 4, 1 + random() * 3.6,
        65 * light, 88 * light, 56 * light, .25)
    }
  }
  return texture(new Uint8Array(pixels.buffer), size)
}

function canopy() {
  const pos = [], uv = [], indices = []
  for (let i = 0; i < 3; i++) {
    const dx = Math.cos(i * Math.PI / 3) * .51, dz = Math.sin(i * Math.PI / 3) * .51
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, 1, dz, -dx, 1, -dz)
    uv.push(0, 0, 1, 0, 1, 1, 0, 1)
  }
  pos.push(-.5, .66, .5, .5, .66, .5, .5, .7, -.5, -.5, .7, -.5)
  uv.push(0, .34, 1, .34, 1, 1, 0, 1)
  for (let j = 0; j < 16; j += 4) indices.push(j, j + 1, j + 2, j, j + 2, j + 3)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function contact() {
  const pixels = new Uint8Array(32 * 32 * 4)
  for (let i = 0; i < 1024; i++) {
    const x = i % 32 - 15.5, z = Math.floor(i / 32) - 15.5
    pixels[4 * i + 3] = 124 * Math.max(0, 1 - (x * x + z * z) / 240) ** 2
  }
  return new T.MeshBasicMaterial({ map: texture(pixels, 32), transparent: true, depthWrite: false })
}

export function plantings(group, foliage) {
  const random = seeded()
  const sites = plantSites(random, foliage)
  // Deterministic thinning keeps all districts represented at lower quality.
  for (let i = sites.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const swap = sites[j]
    sites[j] = sites[i]
    sites[i] = swap
  }
  const mat = new T.MeshBasicMaterial({ map: leafTexture(), alphaTest: .45, side: T.DoubleSide })
  const wind = { value: new T.Vector3() }
  // The mirror pass omits the hero branches. Keep a lightweight card in
  // every reflection so trees at the water's edge retain their silhouette.
  const primary = {value:false}
  let activeCamera
  mat.onBeforeCompile = shader => {
    shader.uniforms.primaryView = primary
    shader.uniforms.gardenWind = wind
    shader.vertexShader = 'uniform bool primaryView;\nattribute float replaced;\nuniform vec3 gardenWind;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      // The clipped shrubs keep their canopy down to the planter bed.
      if (normal.y < .9 && instanceMatrix[1].y < .7 * length(instanceMatrix[0].xz)) {
        vMapUv.y = .35 + uv.y * .65;
      }
      // Keep the extra overhead card out of the silhouette at eye level.
      vec3 ray = cameraPosition - instanceMatrix[3].xyz;
      ray.y -= instanceMatrix[1].y * .68;
      float slope = ray.y / max(.001, length(ray));
      float overhead = smoothstep(.47, .95, slope);
      if (normal.y > .9) {
        transformed.xz *= smoothstep(.10, .41, slope);
        transformed.y += .175 * overhead;
      } else {
        transformed.y *= 1. - .28 * overhead;
        transformed.xz *= 1. - .42 * overhead;
      }
      float phase = dot(instanceMatrix[3].xz, vec2(.087,.137)) + gardenWind.z;
      vec2 shift = gardenWind.xy * (.76 + .35 * sin(phase) + .16 * sin(phase * 3.4));
      // Rotate the world breeze into the tree's local frame.
      transformed.xz += vec2(dot(normalize(instanceMatrix[0].xz),shift),
                             dot(normalize(instanceMatrix[2].xz),shift)) * position.y * position.y;
      if(primaryView && replaced>.5) transformed=vec3(0.);
    `)
  }
  const trees = new T.InstancedMesh(canopy(), mat, sites.length)
  const shade = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), contact(), sites.length)
  const shadowCounts = new Uint16Array(sites.length + 1)
  trees.onBeforeRender = (renderer, scene, camera) => {primary.value=camera===activeCamera}
  trees.name = 'Street and park canopies'
  shade.name = 'Tree contact shadows'
  const transform = new T.Object3D(), tint = new T.Color()
  let flat = 0
  for (const [i, { x, z, y, size, bush }] of sites.entries()) {
    transform.position.set(x, y, z)
    transform.rotation.y = random() * Math.PI
    transform.scale.set(size, size * (bush ? .42 + .21 * random() : .8 + .49 * random()), size * (.8 + .35 * random()))
    transform.updateMatrix()
    trees.setMatrixAt(i, transform.matrix)
    trees.setColorAt(i, tint.setRGB(.5 + random() * .36, .43 + random() * .34, .56 + random() * .31))
    shadowCounts[i + 1] = flat
    if (y !== -1) continue
    transform.position.set(x - size * .17, y + .02, z + size * .13)
    transform.scale.set(size * 1.44, 1, size * 1.44)
    transform.updateMatrix()
    shade.setMatrixAt(flat++, transform.matrix)
    shadowCounts[i + 1] = flat
  }
  shade.userData.noReflection = true
  shade.count = flat
  // Cache the full extent before a low quality startup can shorten the batch.
  trees.computeBoundingSphere()
  shade.computeBoundingSphere()
  group.add(trees, shade)
  const near = closeTrees(group,trees,sites,wind,random)
  return {
    setQuality(q) {
      near.setQuality(q)
      trees.count = Math.floor(sites.length * (q === 0 ? .45 : q === 1 ? .75 : 1))
      trees.userData.noReflection = q < 2
      shade.count = shadowCounts[trees.count]
      shade.visible = q !== 0
    },
    update(t, weather, camera) {
      activeCamera = camera
      near.update(camera)
      wind.value.set((weather?.windX ?? 0) * .004, (weather?.windZ ?? 0) * .004, t * 1.85)
      const daylight = 1 - (weather?.night ?? 0) * .78
      mat.color.setScalar(daylight * (1 - (weather?.cloud ?? 0) * .22) + (weather?.lightning ?? 0) * .8)
    },
  }
}

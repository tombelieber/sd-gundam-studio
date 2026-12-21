import * as T from 'three'
import { plantingLayout, seeded } from './shore-stems.mjs'
import { fallenTrees } from './shore-fall.mjs'
import { closeTrees } from './shore-crown.mjs'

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
  const {sites,seed}=plantingLayout(foliage)
  const random=seeded(seed)
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  const leafMap = leafTexture()
  const mat = rt
    ? new rt.WebGPU.MeshBasicNodeMaterial({ map: leafMap, alphaTest: .45, side: T.DoubleSide })
    : new T.MeshBasicMaterial({ map: leafMap, alphaTest: .45, side: T.DoubleSide })
  const wind = { value: new T.Vector3() }
  // The mirror pass omits the hero branches. Keep a lightweight card in
  // every reflection so trees at the water's edge retain their silhouette.
  const primary = {value:false}
  let activeCamera
  if (rt) {
    const { TSL } = rt
    const uPrimary = TSL.uniform(0)
    uPrimary.onUpdate(() => { uPrimary.value = primary.value ? 1 : 0; return uPrimary.value }, TSL.NodeUpdateType.OBJECT)
    const uWind = TSL.uniform(wind.value)
    uWind.onUpdate(() => { uWind.value = wind.value; return uWind.value }, TSL.NodeUpdateType.OBJECT)
    const replaced = TSL.attribute('replaced', 'float')
    const baseUV = TSL.uv()
    const vShrubUV = TSL.vec2(baseUV.x, baseUV.y).toVarying('vShrubUV')
    mat.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const p = TSL.positionGeometry.toVar()
      const nrm = TSL.normalGeometry
      const uvOut = TSL.vec2(baseUV.x, baseUV.y).toVar()
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new rt.WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const c0 = im.element(0).xyz, c1 = im.element(1).xyz, c2 = im.element(2).xyz, c3 = im.element(3).xyz
        const isShrub = nrm.y.lessThan(0.9).and(TSL.length(c1).lessThan(TSL.length(c0).mul(0.7)))
        TSL.If(isShrub, () => { uvOut.y.assign(TSL.float(0.35).add(baseUV.y.mul(0.65))) })
        vShrubUV.assign(uvOut)
        const ray = TSL.cameraPosition.sub(c3).toVar()
        ray.y.subAssign(c1.y.mul(0.68))
        const slope = ray.y.div(TSL.max(0.001, TSL.length(ray)))
        const overhead = TSL.smoothstep(0.47, 0.95, slope)
        TSL.If(nrm.y.greaterThan(0.9), () => {
          p.xz.mulAssign(TSL.smoothstep(0.10, 0.41, slope))
          p.y.addAssign(overhead.mul(0.175))
        }).Else(() => {
          p.y.mulAssign(TSL.float(1).sub(overhead.mul(0.28)))
          p.xz.mulAssign(TSL.float(1).sub(overhead.mul(0.42)))
        })
        const phase = TSL.dot(c3.xz, TSL.vec2(0.087, 0.137)).add(uWind.z)
        const shift = uWind.xy.mul(TSL.float(0.76).add(TSL.sin(phase).mul(0.35)).add(TSL.sin(phase.mul(3.4)).mul(0.16)))
        p.xz.addAssign(TSL.vec2(TSL.dot(TSL.normalize(c0.xz), shift), TSL.dot(TSL.normalize(c2.xz), shift)).mul(TSL.positionGeometry.y.mul(TSL.positionGeometry.y)))
        const out = im.mul(TSL.vec4(p, 1.0)).xyz.toVar()
        TSL.If(uPrimary.greaterThan(0.5).and(replaced.greaterThan(0.5)), () => {
          out.assign(TSL.vec3(0.0))
        })
        return out
      }
      vShrubUV.assign(uvOut)
      return p
    })()
    const samp = TSL.texture(leafMap, vShrubUV)
    const baseTint = mat.color ? TSL.color(mat.color) : TSL.vec3(1, 1, 1)
    mat.colorNode = TSL.vec4(samp.rgb.mul(baseTint).mul(TSL.vertexColor().rgb), samp.a)
    mat.userData.uniforms = { primaryView: primary, gardenWind: wind }
  } else {
    mat.onBeforeCompile = shader => {
      shader.uniforms.primaryView = primary
      shader.uniforms.gardenWind = wind
      shader.vertexShader = 'uniform bool primaryView;\nattribute float replaced;\nuniform vec3 gardenWind;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        // The clipped shrubs keep their canopy down to the planter bed.
        if (normal.y < .9 && length(instanceMatrix[1].xyz) < .7 * length(instanceMatrix[0].xyz)) {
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
  }
  const trees = new T.InstancedMesh(canopy(), mat, sites.length)
  const shade = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), contact(), sites.length)
  const shadowCounts = new Uint16Array(sites.length + 1)
  trees.onBeforeRender = (renderer, scene, camera) => {primary.value=camera===activeCamera}
  trees.name = 'Street and park canopies'
  shade.name = 'Tree contact shadows'
  const transform = new T.Object3D(), tint = new T.Color()
  let flat = 0
  for (const [i, { x, z, y, size, yaw, height, depth, r, g, b }] of sites.entries()) {
    transform.position.set(x, y, z)
    transform.rotation.y = yaw
    transform.scale.set(size, height, depth)
    transform.updateMatrix()
    trees.setMatrixAt(i, transform.matrix)
    trees.setColorAt(i, tint.setRGB(r,g,b))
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
  const fall = fallenTrees(trees,shade,shadowCounts,sites)
  return {
    setQuality(q) {
      near.setQuality(q)
      trees.count = Math.floor(sites.length * (q === 0 ? .45 : q === 1 ? .75 : 1))
      trees.userData.noReflection = q < 2
      shade.count = shadowCounts[trees.count]
      shade.visible = q !== 0
    },
    update(t, weather, camera, state) {
      activeCamera = camera
      near.update(camera,fall(state?.damageChunks,state?.time??t))
      wind.value.set((weather?.windX ?? 0) * .004, (weather?.windZ ?? 0) * .004, t * 1.85)
      const daylight = 1 - (weather?.night ?? 0) * .78
      mat.color.setScalar(daylight * (1 - (weather?.cloud ?? 0) * .22) + (weather?.lightning ?? 0) * .8)
    },
  }
}

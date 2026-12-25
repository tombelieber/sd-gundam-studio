import { nearTread } from './findlay-grade.mjs'
import { nearRailDeck } from './tram-plinth.mjs'
import { onOverpass } from './tram-decks.mjs'
import { Box3, BufferAttribute, BufferGeometry, DataTexture, Frustum, InterleavedBuffer, InterleavedBufferAttribute, LinearFilter, Matrix4, Mesh, PlaneGeometry, Scene, SRGBColorSpace, Vector3 } from 'three'
import { surveyRegistry } from './survey-registry.mjs'
import { fetchSurvey } from './survey-format.mjs'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { limitDistrictDraw } from './survey-range.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import { recordTextureVram } from './texture-memory.mjs'
import { HIZ_FLAG_LANDMARK, createHiZCuller } from './gpu-hiz-cull.mjs'

const REACH = [0, 42, 118]
const MOBILE_BASE_REACH = [55, 80, 140]
const WEBGPU_MOBILE_BASE_REACH = [60, 88, 150]
const WEBGPU_MOBILE_DETAIL_REACH = 54
const byDistance = (a, b) => a.distance - b.distance || a.score - b.score
const byScore = (a, b) => a.score - b.score

function disposeMeshResources(mesh) {
  if (!mesh) return
  mesh.geometry?.dispose?.()
  mesh.material?.map?.dispose?.()
  mesh.material?.dispose?.()
  mesh.customDepthMaterial?.dispose?.()
}

function destroy(mesh, pacer = null, regionId = 0) {
  if (!mesh) return
  mesh.visible = false
  mesh.removeFromParent()
  if (pacer?.enqueueDispose) {
    pacer.enqueueDispose(() => disposeMeshResources(mesh), 12, regionId)
    return
  }
  disposeMeshResources(mesh)
}

function release(item, onEvict, pacer = null) {
  if (item.base && item.baseReady !== false && (!item.region.flightOnly || item.owner)) {
    item.base.visible = true
  }
  if (item.detail) {
    if (item.detail.userData) item.detail.userData.reflectionGeometry = null
    onEvict?.(item.detail)
  }
  destroy(item.detail, pacer, item.region?.id ?? 0)
  item.detail = null
  item.detailReady = false
  item.detailResolution = 0
  item.hold = 0
}

// Order by the visible extent, not the centroid. At the edge of a district
// the pilot can be looking straight through a nearby apartment window.
function regionState(region,entry) {
  const [x0,z0,x1,z1] = region.bounds
  const box = new Box3(new Vector3(x0,-1,z0), new Vector3(x1,region.roof,z1))
  return {
    region, entry, box, distance: Infinity, score: Infinity, hold: 0,
    baseReady: false, detailReady: false, baseResolution: 0, detailResolution: 0
  }
}

// The fallback skyline remains in place until the entire replacement,
// including its decoded texture, is ready. This never holds up the match.
export function surveyDistricts(scene, paths, onReady, shared, load = fetchSurvey, pacer = null, options = null) {
  const coarseMobile = !!options?.coarseMobile
  const isWebGPU = !!options?.isWebGPU
  const webgpuMobile = coarseMobile && isWebGPU
  const light = districtWeather(shared, { coarseMobile })
  const districts = []
  const released=fallingSurvey(scene,light,id=>{
    const item=districts.find(entry=>entry.region.id===id)
    if(!item || (item.region.flightOnly && !item.owner)) return null
    if(item.detail && item.detailReady) return item.detail
    return item.base && item.baseReady ? item.base : null
  })
  const evict=item=>release(item,released.invalidate,pacer)
  const lifecycle = new AbortController()
  const view = new Frustum(), matrix = new Matrix4(), camFwd = new Vector3()
  const hiz = createHiZCuller({ maxInstances: 128, deviceOrRenderer: options?.renderer ?? null })
  const hizVis = new Uint8Array(64)
  const baseLoadOpts = isWebGPU ? { noMipmaps: true } : null
  let quality = 0, pending = null, inClash = false
  let protoMat = null, protoDepthMat = null, protoDummyMap = null, sharedShadowNodes = null, shadowCache = null
  for (const region of surveyRegistry) {
    const entry = paths?.survey?.find(asset => asset.id === region.id)
    if (entry?.base) districts.push(regionState(region,entry))
  }

  function seedShadowNodes(mat) {
    if (!shadowCache || !sharedShadowNodes || !mat) return
    shadowCache.set(mat, { version: mat.version, ...sharedShadowNodes })
  }

  function makeSurveyDummyMap() {
    const map = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    map.colorSpace = SRGBColorSpace
    map.minFilter = LinearFilter
    map.magFilter = LinearFilter
    map.generateMipmaps = false
    map.needsUpdate = true
    return map
  }

  function cloneSurveyMat(proto) {
    // Strip live Three.js refs from userData during clone() so Material/NodeMaterial.copy()
    // never runs JSON.stringify() over Textures/UniformNodes/DataTextures.
    // Explicitly copy TSL node hooks & Material.prototype flags that Three.js r185
    // NodeMaterial.prototype.copy() silently drops (emissiveNode on MeshLambertNodeMaterial,
    // _alphaTest via Material.prototype setter).
    const saved = proto.userData
    proto.userData = {}
    try {
      const mat = proto.clone()
      if (proto.emissiveNode !== undefined) mat.emissiveNode = proto.emissiveNode
      if (proto.colorNode !== undefined) mat.colorNode = proto.colorNode
      if (proto.opacityNode !== undefined) mat.opacityNode = proto.opacityNode
      if (proto.positionNode !== undefined) mat.positionNode = proto.positionNode
      if (proto.outputNode !== undefined) mat.outputNode = proto.outputNode
      if (proto.alphaTestNode !== undefined) mat.alphaTestNode = proto.alphaTestNode
      mat.alphaTest = proto.alphaTest
      mat.side = proto.side
      mat.fog = proto.fog
      mat.customProgramCacheKey = proto.customProgramCacheKey
      mat.userData = { ...saved }
      return mat
    } finally {
      proto.userData = saved
    }
  }

  function ensureWebGpuProtos() {
    if (protoMat) return
    protoDummyMap = makeSurveyDummyMap()
    const rawMat = light.material(protoDummyMap)
    const protoMesh = new Mesh(new BufferGeometry(), rawMat)
    scene.userData.breachField?.mesh(protoMesh, 'vPoint', true, 'survey')
    protoMat = protoMesh.material
    protoDepthMat = protoMesh.customDepthMaterial || null
    const TSL = globalThis.__ARENA_WEBGPU_RUNTIME__?.TSL
    if (TSL && protoMat?.isNodeMaterial) {
      // Upstream Three.js r185 `_getShadowNodes(material)` creates a per-material
      // `reference('map','texture',material).a.mul(material.colorNode.a)` which pulls
      // the entire 800-line `evalSurvey` shader into shadows with a unique cache key per
      // district (~980 ms compile stall each!). Seed ONE lightweight shared shadow node
      // reading `state.object.material.map` dynamically + breach cutout only.
      const shadowAlpha = TSL.reference('material.map', 'texture').a
      sharedShadowNodes = {
        colorNode: protoDepthMat?.colorNode
          ? TSL.vec4(protoDepthMat.colorNode, shadowAlpha)
          : TSL.vec4(0, 0, 0, shadowAlpha),
        depthNode: null,
        positionNode: protoDepthMat?.positionNode ?? protoMat?.positionNode ?? null
      }
    }
    protoMesh.geometry.dispose()
  }

  function currentDetailBudget(clash = inClash) {
    const baseBudget = webgpuMobile ? (quality >= 1 ? 2 : 0) : (coarseMobile && quality <= 1 ? 0 : quality)
    return clash ? Math.min(baseBudget, 1) : baseBudget
  }

  function shell(geometry, map) {
    upgradeGeometryForWebGPU(geometry)
    if (isWebGPU) {
      ensureWebGpuProtos()
      const mat = cloneSurveyMat(protoMat)
      mat.map = map
      seedShadowNodes(mat)
      const mesh = new Mesh(geometry, mat)
      if (protoDepthMat) {
        const depthMat = cloneSurveyMat(protoDepthMat)
        depthMat.map = map
        depthMat.side = mat.side
        depthMat.alphaTest = mat.alphaTest
        mesh.customDepthMaterial = depthMat
      }
      return mesh
    }
    const mesh = new Mesh(geometry, light.material(map))
    scene.userData.breachField?.mesh(mesh, 'vPoint', true,'survey')
    return mesh
  }

  // Streaming can finish after the hangar's compile pass. Prime both shader
  // variants without waiting for a district download or attaching dummy geometry.
  let prepared, preparedSample = null
  function ensurePreparedSample(dummyMap = null) {
    if (preparedSample) return preparedSample
    let geo
    if (globalThis.__ARENA_WEBGPU_RUNTIME__) {
      // Match the exact compact WebGPU streamed survey buffer layout (unorm16x4 pos +
      // unorm16x2 uv, snorm8x4 normal, f32x2 exposureSeed/surfaceClass) so compileAsync
      // prewarms the exact same GPURenderPipeline cache key as real districts.
      const vCount = 4
      const posUv = new InterleavedBuffer(new Uint16Array(vCount * 6), 6)
      const norm = new InterleavedBuffer(new Int8Array([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0]), 4)
      const meta = new InterleavedBuffer(new Float32Array(vCount * 2), 2)
      geo = new BufferGeometry()
      geo.setAttribute('position', new InterleavedBufferAttribute(posUv, 4, 0, true))
      geo.setAttribute('uv', new InterleavedBufferAttribute(posUv, 2, 4, true))
      geo.setAttribute('normal', new InterleavedBufferAttribute(norm, 4, 0, true))
      geo.setAttribute('exposureSeed', new InterleavedBufferAttribute(meta, 1, 0, false))
      geo.setAttribute('surfaceClass', new InterleavedBufferAttribute(meta, 1, 1, false))
      geo.setIndex(new BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1))
      geo.userData._wgUpgraded = true
      geo.userData._wgUpgradedSig = 'position,uv,normal,exposureSeed,surfaceClass:3'
    } else {
      geo = new PlaneGeometry()
      const vCount = geo.attributes.position.count
      geo.setAttribute('exposureSeed', new BufferAttribute(new Float32Array(vCount), 1))
      geo.setAttribute('surfaceClass', new BufferAttribute(new Float32Array(vCount), 1))
    }
    const sample = shell(geo, dummyMap || makeSurveyDummyMap())
    // Match install() receiveShadow=true so Three.js WebGPU RenderObject.getMaterialCacheKey()
    // (which hashes object.receiveShadow) hits the prewarmed pipeline on streamed districts & collapses.
    sample.receiveShadow = true
    sample.frustumCulled = false
    released.prepare(sample)
    preparedSample = sample
    return sample
  }

  function seedWebGpuShadowCache(renderer) {
    if (isWebGPU && renderer?._cacheShadowNodes) {
      shadowCache = renderer._cacheShadowNodes
      ensureWebGpuProtos()
      for (let i = 0; i < districts.length; i++) {
        const item = districts[i]
        if (item.base?.material) seedShadowNodes(item.base.material)
        if (item.detail?.material) seedShadowNodes(item.detail.material)
      }
    }
  }

  function getPreparedSample(renderer = null) {
    if (!districts.length || lifecycle.signal.aborted) return null
    if (renderer) seedWebGpuShadowCache(renderer)
    return ensurePreparedSample(preparedSample ? null : makeSurveyDummyMap())
  }

  function prepare(renderer, camera) {
    if (!districts.length || lifecycle.signal.aborted) return
    if (prepared) return prepared
    if (isWebGPU && renderer?._cacheShadowNodes) {
      shadowCache = renderer._cacheShadowNodes
      seedWebGpuShadowCache(renderer)
    }
    const sample = ensurePreparedSample(preparedSample ? null : makeSurveyDummyMap())
    const passes = [renderer.compileAsync(sample, camera, scene)]
    const depth = !isWebGPU ? sample.customDepthMaterial : null
    if (depth) {
      // Shadow draws share the view's lights, but have no scene fog. Match
      // their alpha-tested materials and the survey position, normal and UVs.
      const shadow = new Scene()
      scene.traverseVisible(o => { if (o.isLight) shadow.add(o.clone(false)) })
      const { map, side, alphaTest } = sample.material
      Object.assign(depth, { map, side, alphaTest })
      const depthMesh = new Mesh(sample.geometry, depth)
      depthMesh.frustumCulled = false
      passes.push(renderer.compileAsync(depthMesh, camera, shadow))
    }
    prepared = Promise.all(passes)
    // A pending compile still references its materials until the GPU signals.
    lifecycle.signal.addEventListener('abort', () => {
      Promise.allSettled(passes).finally(() => {
        if (preparedSample) {
          destroy(preparedSample)
          preparedSample = null
        }
      })
    }, { once: true })
    return prepared
  }

  async function preparePass(passRenderer, camera) {
    if (!districts.length || lifecycle.signal.aborted || typeof passRenderer?.compileAsync !== 'function') return
    const sample = ensurePreparedSample()
    await passRenderer.compileAsync(sample, camera, scene)
  }

  async function install(item, tier, signal) {
    const { region, entry } = item
    let mesh
    try {
      // Cap ALL WebGPU detail atlases at 2048 zero-mip (16 MB, <4 ms upload) — including Free Flight q=2 —
      // to eliminate 312–401 ms 64 MB 4K RGBA8 Metal queue stalls during open-world streaming.
      const detailMaxRes = isWebGPU ? 2048 : 4096
      const loadOpts = tier === 'detail'
        ? (isWebGPU ? { maxResolution: detailMaxRes, noMipmaps: true } : null)
        : baseLoadOpts
      const { geometry, map, scale, min, resolution } = loadOpts
        ? await load(entry[tier], region.id, tier, signal, loadOpts)
        : await load(entry[tier], region.id, tier, signal)
      const resolvedRes = Number(resolution || map?.image?.width || map?.source?.data?.width) ||
        (tier === 'detail' ? (isWebGPU ? detailMaxRes : 4096) : 512)
      if (map?.isTexture && (resolution > 0 || map?.image?.width > 0 || map?.source?.data?.width > 0)) {
        recordTextureVram(map, {
          label: `District ${region.id} · ${tier}`,
          category: tier === 'detail' ? 'surveyDetail' : 'surveyBase',
          compressed: false,
          width: resolvedRes,
          height: resolvedRes,
          mipmaps: loadOpts?.noMipmaps ? false : map.generateMipmaps !== false
        })
      }
      mesh = shell(geometry, map)
      mesh.name = 'District ' + region.id + ' · ' + tier
      mesh.position.fromArray(min)
      mesh.scale.setScalar(scale)
      // Draw opaque surveyed facades first. Their intact pixels reject
      // the neighbourhood behind them. Openings leave its depth untouched.
      mesh.renderOrder = -1
      mesh.receiveShadow = true
      mesh.castShadow = quality === 2
      if (mesh.castShadow) mesh.layers.enable(1)
      mesh.updateMatrix()
      mesh.matrixAutoUpdate = false
      mesh.userData.staticFrozen = true
      limitDistrictDraw(mesh)
      if (signal.aborted) {
        destroy(mesh)
        return
      }
      scene.add(mesh)
      mesh.updateMatrixWorld(true)
      if (tier === 'base') {
        item.base = mesh
        item.baseResolution = resolvedRes
        if (pacer) {
          mesh.visible = false
          item.baseReady = false
          pacer.enqueueTexture(map, 2, region.id, () => {
            if (signal.aborted || item.base !== mesh) return
            item.baseReady = true
            if (!item.region.flightOnly && !item.detailReady) {
              mesh.visible = true
              onReady?.(region.id)
            }
          })
        } else {
          item.baseReady = true
          if (item.region.flightOnly) {
            item.base.visible = false
          } else {
            onReady?.(region.id)
          }
        }
      } else {
        item.detail = mesh
        item.detailResolution = resolvedRes
        if (item.base?.geometry) {
          const baseIdx = item.base.geometry.index?.count ?? Infinity
          const detailIdx = mesh.geometry.index?.count ?? 0
          if (baseIdx < detailIdx) mesh.userData.reflectionGeometry = item.base.geometry
        }
        const precompile = isWebGPU && typeof options?.precompileMesh === 'function' ? options.precompileMesh : null
        const revealDetail = (notifyReady) => {
          if (signal.aborted || item.detail !== mesh) return
          item.detailReady = true
          if (!item.region.flightOnly || item.owner) {
            mesh.visible = true
            if (item.base) item.base.visible = false
            if (notifyReady && !item.region.flightOnly) onReady?.(region.id)
          }
        }
        const precompileAndReveal = async (notifyReady) => {
          if (precompile) {
            pacer?.noteEvent?.(13, region.id)
            try { await precompile(mesh, signal) } catch {}
          }
          revealDetail(notifyReady)
        }
        if (pacer) {
          mesh.visible = false
          item.detailReady = false
          pacer.enqueueTexture(map, 3, region.id, () => {
            if (signal.aborted || item.detail !== mesh) return
            if (precompile) void precompileAndReveal(true)
            else revealDetail(true)
          })
        } else if (precompile) {
          mesh.visible = false
          item.detailReady = false
          await precompileAndReveal(false)
        } else {
          item.detailReady = true
          item.base.visible = false
        }
      }
      return region.id
    } catch {
      destroy(mesh)
      if (tier === 'base') { item.base = null; item.baseReady = false; item.baseResolution = 0 }
      else {
        item.detailReady = false
        item.detailResolution = 0
        if (!signal.aborted) item.degraded = true
      }
      // An offline or missing package keeps the previous fully loaded layer.
    }
  }

  // On desktop, start two simultaneous base requests immediately. On coarseMobile,
  // defer base downloads until update() sees a district within mobile base reach
  // so small-map deck matches keep the lightweight skyline & save ~25 MB heap + ~470K tris.
  const startup = districts.filter((item) => !item.region.flightOnly)
  const queue = coarseMobile ? [] : startup.slice()
  const results = new Array(queue.length)
  async function populate() {
    while (queue.length && !lifecycle.signal.aborted) {
      queue.sort(byScore)
      const item = queue.shift()
      results[startup.indexOf(item)] = await install(item,'base',lifecycle.signal)
    }
  }
  const ready = coarseMobile
    ? Promise.resolve([])
    : Promise.all([populate(),populate()]).then(() => results)

  function flightDistrict(item, region, distance, pilot, eye) {
    // Clear stale peak marker before switching or leaving flight sessions
    if (item.owner && item.owner !== region) delete item.owner[item.region.flightFlag ?? 'peak']
    if (!region) {
      if (item.owner) {
        onReady?.(item.region.id, false)
        item.owner = null
      }
      if (item.pending) {
        item.pending.abort()
        item.pending = null
      }
      // Release detail before hiding base in case release unhides base
      if (item.detail) evict(item)
      if (item.base && item.base.visible) item.base.visible = false
      if (!item.base && item.fetching) {
        item.fetching.abort()
        item.fetching = null
      }
      if (item.failed) item.failed = false
      return false
    }
    if (!item.base) {
      if (distance < 265 && !item.fetching && !item.failed) {
        const controller = new AbortController()
        item.fetching = controller
        install(item, 'base', controller.signal)
          .then((id) => {
            if (!id && !controller.signal.aborted) item.failed = true
          })
          .finally(() => {
            if (item.fetching === controller) item.fetching = null
          })
      }
      return false
    }
    if (!item.baseReady) return false
    // Activate base and sync visibility only on ownership transitions
    if (item.owner !== region) {
      // Never raise solid roof through an approaching pilot or chase camera on first handoff.
      // Retained item.owner during direct session replacement is treated as a prior handoff.
      if (!item.owner && (distance < 12 || (pilot && item.box.distanceToPoint(pilot) < 12))) return false
      if (!item.owner && item.region.id === 17 && (onOverpass(pilot) || onOverpass(eye) || nearRailDeck(pilot) || nearRailDeck(eye) || nearTread(pilot) || nearTread(eye))) return false
      if (!item.owner) onReady?.(item.region.id, true)
      item.owner = region
      region[item.region.flightFlag ?? 'peak'] = true
      item.base.visible = !item.detailReady
    }
    return true
  }

  function setQuality(q) {
    q = Number.isFinite(q) ? Math.min(2,Math.max(0,Math.floor(q))) : 0
    quality = q
    light.setQuality?.(q)
    const maxResident = currentDetailBudget(inClash)
    const resident = districts.filter(item => item.detail).sort(byDistance)
    if (maxResident <= resident.length) pending?.abort()
    for (let i=maxResident; i<resident.length; ++i) evict(resident[i])
    for (const item of districts) {
      if (item.base) {
        item.base.castShadow = q === 2
        if (q === 2) item.base.layers.enable(1); else item.base.layers.disable(1)
      }
      if (item.detail) {
        item.detail.castShadow = q === 2
        if (q === 2) item.detail.layers.enable(1); else item.detail.layers.disable(1)
      }
    }
  }

  function update(t, dt, camera, weather, state, pilot) {
    if (!districts.length || lifecycle.signal.aborted) return
    // The mast and museum use the shared match clock, including late joins.
    light.update(scene, weather, state?.time ?? t)
    inClash = Boolean(state?.clash)
    // Skip mid-flight 4K detail atlas uploads on legacy WebGL2 coarse/mobile q<=1 to prevent >120ms mipmap stalls.
    // On 2027 WebGPU mobile (compact off-thread slab + <=2048 zero-mip atlases = 16MB each), allow 2 resident
    // detail districts in Free Flight so adjacent Central (District 2) & Sheung Wan UBS (District 16) stay crisp,
    // and cap to 1 during active Clash to keep 5v5 mobile tris <= 490k and 1440p VRAM tight.
    const reach = webgpuMobile
      ? (quality >= 2 ? REACH[2] : quality >= 1 ? WEBGPU_MOBILE_DETAIL_REACH : 0)
      : (coarseMobile && quality <= 1) ? 0 : REACH[quality]
    const detailBudget = currentDetailBudget(inClash)
    if (camera.isCamera) {
      matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      view.setFromProjectionMatrix(matrix, camera.coordinateSystem)
      camera.getWorldDirection(camFwd)
      hiz.beginFrame(matrix.elements, camFwd.x, camFwd.y, camFwd.z)
      // Rasterize conservative inner opaque cores of close non-peak districts as occluders.
      for (let i = 0; i < districts.length; ++i) {
        const it = districts[i]
        if (!it.base || !it.baseReady || (it.region.flightOnly && !it.owner)) continue
        const dOcc = it.box.distanceToPoint(camera.position)
        if (dOcc > 120 || dOcc < 8) continue
        const b = it.box
        const cx = (b.min.x + b.max.x) * 0.5
        const cz = (b.min.z + b.max.z) * 0.5
        const hx = (b.max.x - b.min.x) * 0.36
        const hz = (b.max.z - b.min.z) * 0.36
        const topY = b.min.y + (b.max.y - b.min.y) * 0.8
        if (hx > 1 && hz > 1 && topY > b.min.y + 4) {
          hiz.rasterizeOccluderBox(cx - hx, b.min.y, cz - hz, cx + hx, topY, cz + hz)
        }
      }
      hiz.buildPyramid()
    }
    const baseReachTable = webgpuMobile ? WEBGPU_MOBILE_BASE_REACH : MOBILE_BASE_REACH
    const baseReach = coarseMobile ? (baseReachTable[quality] ?? 0) : Infinity
    const baseEvictPad = webgpuMobile ? 115 : 75
    const baseHoldMax = webgpuMobile ? 15 : 5
    let next = null, worst = null, count = 0, nextBase = null
    for (let i = 0; i < districts.length; ++i) {
      const item = districts[i]
      const distance = item.box.distanceToPoint(camera.position)
      const shadowAnchor = pilot && Number.isFinite(pilot.x) ? pilot : camera.position
      const inShadowReach = quality === 2 && item.box.distanceToPoint(shadowAnchor) < 95
      const visible = !camera.isCamera || view.intersectsBox(item.box)
      // Evaluate conservative Hi-Z visibility for distant non-detail districts only,
      // keeping all near, active-detail, and flight-only peak districts always visible.
      if (camera.isCamera && item.base && item.baseReady && !item.detail && !item.region.flightOnly && distance > 140) {
        const b = item.box
        hiz.setInstance(i, b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z, HIZ_FLAG_LANDMARK, distance)
      } else if (camera.isCamera && i < 64) {
        // Near / detail / peak districts stay fail-open visible with reset hysteresis.
        hiz.setInstance(i, 0, -1000, 0, 0, -1000, 0, 0, distance)
      }
      item.distance = distance
      item.score = distance + (visible ? 0 : 180)
      if (item.region.flightOnly && !flightDistrict(item, state?.clash ? null : state?.airspace, distance, pilot, camera.position)) continue
      if (!item.base) {
        if (coarseMobile && !item.region.flightOnly && !item.fetching && !item.failed && distance < baseReach &&
            (!nextBase || item.score < nextBase.score)) nextBase = item
        continue
      }
      if (coarseMobile && !item.region.flightOnly && distance >= baseReach + baseEvictPad) {
        item.baseHold = (item.baseHold || 0) + dt
        if (item.baseHold > baseHoldMax) {
          if (item.detail) evict(item)
          released.invalidate(item.base)
          destroy(item.base, pacer, item.region.id)
          item.base = null
          item.baseReady = false
          item.baseResolution = 0
          item.baseHold = 0
          onReady?.(item.region.id, false)
          continue
        }
      } else {
        item.baseHold = 0
      }
      // The nearest surviving glass can reject far districts. Use the
      // distance to the lot, independent of the atlas download order.
      item.base.renderOrder=-1-1/(1+distance)
      const baseShadow = inShadowReach && item.base.visible
      if (item.base.castShadow !== baseShadow) {
        item.base.castShadow = baseShadow
        if (baseShadow) item.base.layers.enable(1); else item.base.layers.disable(1)
      }
      if (item.detail) {
        item.detail.renderOrder=item.base.renderOrder
        const detailShadow = inShadowReach && item.detail.visible
        if (item.detail.castShadow !== detailShadow) {
          item.detail.castShadow = detailShadow
          if (detailShadow) item.detail.layers.enable(1); else item.detail.layers.disable(1)
        }
        const near = detailBudget > 0 && distance < reach + 55
        item.hold = near ? 0 : item.hold + dt
        if (item.hold > 5) evict(item)
        else {
          ++count
          if (!worst || distance > worst.distance || (distance === worst.distance && item.score > worst.score)) worst = item
        }
      } else if (!item.degraded && item.entry.detail && detailBudget > 0 && item.score < reach &&
          (!next || item.score < next.score)) next = item
    }
    if (count > detailBudget) {
      const resident = districts.filter(item => item.detail).sort(byDistance)
      if (resident.length >= detailBudget) pending?.abort()
      for (let i = detailBudget; i < resident.length; ++i) {
        evict(resident[i])
        count--
      }
      worst = null
      for (let i = 0; i < Math.min(detailBudget, resident.length); ++i) {
        const item = resident[i]
        if (!worst || item.distance > worst.distance || (item.distance === worst.distance && item.score > worst.score)) worst = item
      }
    }
    if (camera.isCamera) {
      hiz.cullBatch(Math.min(districts.length, 64), hizVis)
      for (let i = 0; i < districts.length && i < 64; ++i) {
        const item = districts[i]
        if (!item.base || !item.baseReady || item.detail || item.region.flightOnly || item.distance <= 140) continue
        const wantVis = hizVis[i] !== 0
        if (item.base.visible !== wantVis) item.base.visible = wantVis
      }
    }
    if (nextBase && !nextBase.fetching) {
      const controller = new AbortController()
      nextBase.fetching = controller
      install(nextBase, 'base', controller.signal)
        .then(id => { if (!id && !controller.signal.aborted) nextBase.failed = true })
        .finally(() => { if (nextBase.fetching === controller) nextBase.fetching = null })
    }
    if (!next || pending) return
    if (count >= detailBudget) {
      // Lower swap hysteresis margin to 2u when inside an overlapping district (next.distance === 0)
      // and 8u when right beside a district (<20u) so overlapping TST (District 1 + 15 One Peking UBS)
      // and Central/Sheung Wan (District 2 + 16) upgrade immediately without thrashing mid-route streaming.
      const swapMargin = next.distance === 0 ? 2 : (next.distance < 20 ? 8 : 30)
      if (!worst || worst.distance < next.distance + swapMargin || (worst.hold > 0 && worst.hold < .45)) return
      evict(worst)
    }
    pending = new AbortController()
    if (next.region.flightOnly) next.pending = pending
    install(next, 'detail', pending.signal).finally(() => {
      if (next.pending) next.pending = null
      pending = null
    })
  }
  function inspect() {
    const detailBudget = currentDetailBudget(inClash)
    const items = districts.map(item => {
      const detailActive = Boolean(item.detail && item.detailReady && item.detail.visible)
      const baseActive = Boolean(item.base && item.baseReady && item.base.visible)
      return {
        id: item.region.id,
        distance: Number.isFinite(item.distance) ? +item.distance.toFixed(2) : null,
        hasBase: Boolean(item.base),
        baseReady: Boolean(item.baseReady),
        baseVisible: Boolean(item.base?.visible),
        baseResolution: item.baseResolution || 0,
        hasDetail: Boolean(item.detail),
        detailReady: Boolean(item.detailReady),
        detailVisible: Boolean(item.detail?.visible),
        detailResolution: item.detailResolution || 0,
        tier: detailActive ? 'detail' : (baseActive ? 'base' : 'none'),
        resolution: detailActive ? (item.detailResolution || 0) : (baseActive ? (item.baseResolution || 0) : 0),
        degraded: Boolean(item.degraded)
      }
    })
    return {
      quality,
      coarseMobile,
      webgpuMobile,
      inClash,
      detailBudget,
      pending: Boolean(pending),
      activeDetailIds: items.filter(d => d.tier === 'detail').map(d => d.id),
      hiz: hiz.inspect(),
      districts: items
    }
  }
  if (scene?.userData) {
    scene.userData.surveyDistricts = { inspect }
    scene.userData.hizCuller = hiz
  }
  function dispose() {
    if (scene?.userData?.surveyDistricts?.inspect === inspect) delete scene.userData.surveyDistricts
    if (scene?.userData?.hizCuller === hiz) delete scene.userData.hizCuller
    released.dispose()
    lifecycle.abort()
    pending?.abort()
    if (!prepared && preparedSample) {
      destroy(preparedSample)
      preparedSample = null
    }
    if (protoMat) { protoMat.dispose(); protoMat = null }
    if (protoDepthMat) { protoDepthMat.dispose(); protoDepthMat = null }
    if (protoDummyMap) { protoDummyMap.dispose(); protoDummyMap = null }
    sharedShadowNodes = null
    shadowCache = null
    for (const item of districts) {
      item.fetching?.abort()
      item.fetching = null
      if (item.owner) {
        delete item.owner[item.region.flightFlag ?? 'peak']
        item.owner = null
      }
      destroy(item.base)
      destroy(item.detail)
      item.base = item.detail = null
      item.baseReady = item.detailReady = false
      item.baseResolution = item.detailResolution = 0
    }
  }
  return { ready, prepare, preparePass, getPreparedSample, update, setQuality, dispose, released, inspect }
}

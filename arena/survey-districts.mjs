import { nearTread } from './findlay-grade.mjs'
import { nearRailDeck } from './tram-plinth.mjs'
import { onOverpass } from './tram-decks.mjs'
import { Box3, BufferAttribute, DataTexture, Frustum, Matrix4, Mesh, PlaneGeometry, Scene, Vector3 } from 'three'
import { surveyRegistry } from './survey-registry.mjs'
import { fetchSurvey } from './survey-format.mjs'
import { districtWeather } from './survey-light.mjs'
import { fallingSurvey } from './survey-fall.mjs'
import { limitDistrictDraw } from './survey-range.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'

const REACH = [0, 42, 118]
const MOBILE_BASE_REACH = [55, 80, 140]
const WEBGPU_MOBILE_BASE_REACH = [60, 88, 150]
const WEBGPU_MOBILE_DETAIL_REACH = 54
const byDistance = (a, b) => a.distance - b.distance || a.score - b.score
const byScore = (a, b) => a.score - b.score

function destroy(mesh) {
  if (!mesh) return
  mesh.removeFromParent()
  mesh.geometry.dispose()
  mesh.material.map.dispose()
  mesh.material.dispose()
  mesh.customDepthMaterial?.dispose()
}

function release(item, onEvict) {
  if (item.base && item.baseReady !== false && (!item.region.flightOnly || item.owner)) {
    item.base.visible = true
  }
  if (item.detail) {
    if (item.detail.userData) item.detail.userData.reflectionGeometry = null
    onEvict?.(item.detail)
  }
  destroy(item.detail)
  item.detail = null
  item.detailReady = false
  item.hold = 0
}

// Order by the visible extent, not the centroid. At the edge of a district
// the pilot can be looking straight through a nearby apartment window.
function regionState(region,entry) {
  const [x0,z0,x1,z1] = region.bounds
  const box = new Box3(new Vector3(x0,-1,z0), new Vector3(x1,region.roof,z1))
  return { region, entry, box, distance: Infinity, score: Infinity, hold: 0, baseReady: false, detailReady: false }
}

// The fallback skyline remains in place until the entire replacement,
// including its decoded texture, is ready. This never holds up the match.
export function surveyDistricts(scene, paths, onReady, shared, load = fetchSurvey, pacer = null, options = null) {
  const light = districtWeather(shared)
  const districts = []
  const released=fallingSurvey(scene,light,id=>{
    const item=districts.find(entry=>entry.region.id===id)
    if(!item || (item.region.flightOnly && !item.owner)) return null
    if(item.detail && item.detailReady) return item.detail
    return item.base && item.baseReady ? item.base : null
  })
  const evict=item=>release(item,released.invalidate)
  const lifecycle = new AbortController()
  const view = new Frustum(), matrix = new Matrix4()
  const coarseMobile = !!options?.coarseMobile
  const webgpuMobile = coarseMobile && !!options?.isWebGPU
  const detailLoadOpts = webgpuMobile ? { maxResolution: 2048, noMipmaps: true } : null
  const baseLoadOpts = webgpuMobile ? { noMipmaps: true } : null
  let quality = 0, pending = null
  for (const region of surveyRegistry) {
    const entry = paths?.survey?.find(asset => asset.id === region.id)
    if (entry?.base) districts.push(regionState(region,entry))
  }

  function shell(geometry, map) {
    upgradeGeometryForWebGPU(geometry)
    const mesh = new Mesh(geometry, light.material(map))
    scene.userData.breachField?.mesh(mesh, 'vPoint', true,'survey')
    return mesh
  }

  // Streaming can finish after the hangar's compile pass. Prime both shader
  // variants without waiting for a district download or attaching dummy geometry.
  let prepared
  function prepare(renderer, camera) {
    if (!districts.length || lifecycle.signal.aborted) return
    if (prepared) return prepared
    const geo = new PlaneGeometry()
    const vCount = geo.attributes.position.count
    geo.setAttribute('exposureSeed', new BufferAttribute(new Float32Array(vCount), 1))
    geo.setAttribute('surfaceClass', new BufferAttribute(new Float32Array(vCount), 1))
    const dummyMap = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    dummyMap.needsUpdate = true
    const sample = shell(geo, dummyMap)
    released.prepare(sample)
    const passes = [renderer.compileAsync(sample, camera, scene)]
    const depth = sample.customDepthMaterial
    if (depth) {
      // Shadow draws share the view's lights, but have no scene fog. Match
      // their alpha-tested materials and the survey position, normal and UVs.
      const shadow = new Scene()
      scene.traverseVisible(o => { if (o.isLight) shadow.add(o.clone(false)) })
      const { map, side, alphaTest } = sample.material
      Object.assign(depth, { map, side, alphaTest })
      passes.push(renderer.compileAsync(new Mesh(sample.geometry, depth), camera, shadow))
    }
    // A pending compile still references its materials until the GPU signals.
    lifecycle.signal.addEventListener('abort', () => {
      Promise.allSettled(passes).then(() => destroy(sample))
    }, { once: true })
    prepared = Promise.all(passes)
    return prepared
  }

  async function install(item, tier, signal) {
    const { region, entry } = item
    let mesh
    try {
      const loadOpts = tier === 'detail' ? detailLoadOpts : baseLoadOpts
      const { geometry, map, scale, min } = loadOpts
        ? await load(entry[tier], region.id, tier, signal, loadOpts)
        : await load(entry[tier], region.id, tier, signal)
      mesh = shell(geometry, map)
      mesh.name = 'District ' + region.id + ' · ' + tier
      mesh.position.fromArray(min)
      mesh.scale.setScalar(scale)
      // Draw opaque surveyed facades first. Their intact pixels reject
      // the neighbourhood behind them. Openings leave its depth untouched.
      mesh.renderOrder = -1
      mesh.receiveShadow = true
      mesh.castShadow = quality === 2
      mesh.updateMatrix()
      mesh.matrixAutoUpdate = false
      limitDistrictDraw(mesh)
      if (signal.aborted) {
        destroy(mesh)
        return
      }
      scene.add(mesh)
      if (tier === 'base') {
        item.base = mesh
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
        if (item.base?.geometry) {
          const baseIdx = item.base.geometry.index?.count ?? Infinity
          const detailIdx = mesh.geometry.index?.count ?? 0
          if (baseIdx < detailIdx) mesh.userData.reflectionGeometry = item.base.geometry
        }
        if (pacer) {
          mesh.visible = false
          item.detailReady = false
          pacer.enqueueTexture(map, 3, region.id, () => {
            if (signal.aborted || item.detail !== mesh) return
            item.detailReady = true
            if (!item.region.flightOnly || item.owner) {
              mesh.visible = true
              if (item.base) item.base.visible = false
              if (!item.region.flightOnly) onReady?.(region.id)
            }
          })
        } else {
          item.detailReady = true
          item.base.visible = false
        }
      }
      return region.id
    } catch {
      destroy(mesh)
      if (tier === 'base') { item.base = null; item.baseReady = false }
      else {
        item.detailReady = false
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
    const maxResident = webgpuMobile ? (q >= 1 ? 1 : 0) : (coarseMobile && q <= 1 ? 0 : q)
    const resident = districts.filter(item => item.detail).sort(byDistance)
    if (maxResident <= resident.length) pending?.abort()
    for (let i=maxResident; i<resident.length; ++i) evict(resident[i])
    for (const item of districts) {
      if (item.base) item.base.castShadow = q === 2
      if (item.detail) item.detail.castShadow = q === 2
    }
  }

  function update(t, dt, camera, weather, state, pilot) {
    if (!districts.length || lifecycle.signal.aborted) return
    // The mast and museum use the shared match clock, including late joins.
    light.update(scene, weather, state?.time ?? t)
    // Skip mid-flight 4K detail atlas uploads on legacy WebGL2 coarse/mobile q<=1 to prevent >120ms mipmap stalls.
    // On 2027 WebGPU mobile (off-thread Float32 slab + 2K downscaled zero-mip atlas = 16MB), keep the nearest 1 district razor-sharp!
    const reach = webgpuMobile
      ? (quality >= 2 ? REACH[2] : quality >= 1 ? WEBGPU_MOBILE_DETAIL_REACH : 0)
      : (coarseMobile && quality <= 1) ? 0 : REACH[quality]
    const detailBudget = webgpuMobile ? (quality >= 1 ? 1 : 0) : quality
    if (camera.isCamera) {
      matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      view.setFromProjectionMatrix(matrix, camera.coordinateSystem)
    }
    const baseReachTable = webgpuMobile ? WEBGPU_MOBILE_BASE_REACH : MOBILE_BASE_REACH
    const baseReach = coarseMobile ? (baseReachTable[quality] ?? 0) : Infinity
    const baseEvictPad = webgpuMobile ? 115 : 75
    const baseHoldMax = webgpuMobile ? 15 : 5
    let next = null, worst = null, count = 0, nextBase = null
    for (let i = 0; i < districts.length; ++i) {
      const item = districts[i]
      const distance = item.box.distanceToPoint(camera.position)
      const visible = !camera.isCamera || view.intersectsBox(item.box)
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
          destroy(item.base)
          item.base = null
          item.baseReady = false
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
      if (item.detail) {
        item.detail.renderOrder=item.base.renderOrder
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
    if (nextBase && !nextBase.fetching) {
      const controller = new AbortController()
      nextBase.fetching = controller
      install(nextBase, 'base', controller.signal)
        .then(id => { if (!id && !controller.signal.aborted) nextBase.failed = true })
        .finally(() => { if (nextBase.fetching === controller) nextBase.fetching = null })
    }
    if (!next || pending) return
    if (count >= detailBudget) {
      // Hysteresis at a shared street avoids cycling 4K atlases every frame.
      if (!worst || worst.distance < next.distance + 30 || (worst.hold > 0 && worst.hold < .45)) return
      evict(worst)
    }
    pending = new AbortController()
    if (next.region.flightOnly) next.pending = pending
    install(next, 'detail', pending.signal).finally(() => {
      if (next.pending) next.pending = null
      pending = null
    })
  }
  function dispose() {
    released.dispose()
    lifecycle.abort()
    pending?.abort()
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
    }
  }
  return { ready, prepare, update, setQuality, dispose, released }
}

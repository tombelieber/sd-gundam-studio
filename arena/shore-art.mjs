import { shadeAtGrade } from './roads-shadow.mjs'
import { cruiseTerminal } from './shore-kaitak.mjs'
import { wanChaiFenders, wanChaiPierEdge } from './shore-wanchai-pier.mjs'
import { promenade } from './shore-wanchai.mjs'
import * as T from 'three'
import { coast } from './shore-data.mjs'
import { pools } from './shore-pools.mjs'
import { quayDetails } from './shore-builder.mjs'
import { outerQuays } from './shore-outer.mjs'
import { central } from './shore-central.mjs'
import { isLand } from './shore.mjs'
import { fixtures, stonework } from './shore-mesh.mjs'
import { market } from './shore-plaza.mjs'
import { westernMarket } from './shore-western.mjs'
import { northPoint } from './shore-north-point.mjs'
import { avenue } from './shore-avenue.mjs'
import { landings, terminals } from './shore-piers.mjs'
import { gardens } from './shore-parks.mjs'
import { plantings } from './shore-trees.mjs'
import { nearBuildings } from './skyline-collision.mjs'

function waterfront(stone, box, edge, fittings) {
  if(wanChaiPierEdge(edge))return
  const { x, z, dx, dz, length } = edge
  const mx = x + dx * length / 2, mz = z + dz * length / 2
  // Rings run clockwise in Cartesian X/Z. Positive offsets go inland.
  function point(u, height, inset = 0) {
    return [x + dx * u + dz * inset, height, z + dz * u - dx * inset]
  }
  function course(base, top, a, b) {
    stone.strip(point(0, base), point(length, base), point(length, top), point(0, top),
      length / 4, (top - base) / 2, a, b, 3)
  }
  if (Math.abs(mx) > 650 || Math.abs(mz) > 520) {
    course(-4.25, -1, 0x213c3a, 0xb2afa2)
    return
  }
  // Banding is baked into the mesh so rolling waves reveal the tide mark.
  course(-4.25, -2.73, 0x1e302e, 0x233b34)
  course(-2.73, -2.52, 0x324238, 0x56605a)
  course(-2.52, -2.39, 0x666d68, 0x7a7e79)
  course(-2.39, -1.18, 0x7d7f79, 0x97958a)
  course(-1.18, -.975, 0xa6a294, 0xe3dccc)
  // The detached Causeway Bay typhoon shelter has its own breakwater and beacons.
  if (length < 1.5 || (mx > 338 && mx < 435 && mz > 87 && mz < 120)) return
  if (mx > -210 && mx < -85 && mz > 47 && mz < 67 + .342 * (mx + 200) && Math.abs(dz) > .82) return
  const heading = Math.atan2(-dz, dx)
  const quay=mx>44 && mx<307 && mz>119 && mz<190
  if(quay)promenade(stone,box,edge,point,heading)
  const occupied = nearBuildings(mx, mz, .65).length > 0
  const walk = length > 3 && isLand(mx + 3 * dz, mz - 3 * dx) && !occupied
  const onAvenue = walk && mx > 62 && mx < 201 && mz < -40 && mz > -86 && dx > .5
  const width = walk ? 2.35 : .25
  if (isLand(mx + width * dz, mz - width * dx)) {
    const tint = !walk ? 0xcfcbc0 : mz < 0 ? 0xcebba9 : mx < 75 ? 0xc59983 : 0xb1c2bd
    const inset = onAvenue ? 0 : Math.min(length * .42, width * .65)
    function end(u,adj,fall) {
      if(!quay)return point(u+fall,-.983,width)
      const [ax,az]=adj
      const k=width*(dx*az-dz*ax)/Math.max(.7,Math.hypot(ax,az)+dx*ax+dz*az)
      const v=Math.min(.35*length,Math.max(-.35*length,k))
      const p=point(u+v,-.983,width)
      return isLand(p[0],p[2]) ? p:point(u+fall,-.983,width)
    }
    stone.strip(point(0, -.974), point(length, -.974),
      end(length, edge.after, -inset), end(0, edge.before, inset),
      length / (onAvenue ? .95 : 1.6), width / 1.24, 0xb9b3a8, tint, 4)
  }
  if (onAvenue) {
    avenue(fittings, box, point, length, heading,
      ([u, , v], radius) => isLand(u, v) && !nearBuildings(u, v, radius).length)
    return
  }
  if (walk) {
    box(mx + dz * .12, -.867, mz - dx * .12, length, .247, .047, 0x788082, heading, 0, false, 6)
    box(mx + dz * .12, -.74, mz - dx * .12, length, .043, .084, 0x70422d, heading)
    if (mx > 195 && mx < 450 && mz > 0 && width > 1) {
      box(mx + dz * 1.18, -.977, mz - dx * 1.18, length - 1, .012, .34, 0x4cacc2, heading)
    }
  }
  const count = Math.floor(length / (walk ? 6.6 : 4))
  for (let i = 0; i < count; i++) {
    const u = (i + .5) * length / count
    if (walk) {
      const [lx, , lz] = point(u, -1, 1.72)
      if (!isLand(lx, lz) || nearBuildings(lx, lz, .48).length) continue
      box(lx, -.44, lz, .058, 1.13, .058, 0x354451, heading)
      box(lx, .135, lz, .104, .076, .27, 0xffdb93, heading, 0, true)
    } else if (length > 6) {
      box(...point(u, -2.05, -.055), .36, 1.85, .18, 0x222c2f, heading)
      box(...point(u, -1.31, -.075), .37, .17, .19, 0xdd943c, heading)
    }
  }
}

export function shores(scene, ortho) {
  const group = new T.Group()
  group.name = 'Victoria Harbour • waterfront'
  const field = scene.userData.breachField
  const stone = stonework(ortho, field)
  const detail = fixtures(field)
  const fittings = quayDetails(group, stone.texture, field)
  outerQuays(fittings)
  for (const ring of coast) {
    stone.surface(ring, -1, 0x999b96, 6, 2)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const x = ring[j] / 10, z = ring[j + 1] / 10
      const vx = ring[i] / 10 - x, vz = ring[i + 1] / 10 - z
      const length = Math.hypot(vx, vz)
      if (length===0) continue
      const prev=(j+ring.length-2)%ring.length, next=(i+2)%ring.length
      const before=[x-ring[prev]/10,z-ring[prev+1]/10]
      const after=[ring[next]/10-ring[i]/10,ring[next+1]/10-ring[i+1]/10]
      waterfront(stone, detail.box, { x, z, dx:vx/length, dz:vz/length, length, before, after }, fittings)
    }
  }
  for (const garden of gardens) stone.surface(garden, -.99, 0x688253, 43, true)
  wanChaiFenders(stone,detail.box)
  cruiseTerminal(stone,detail.box)
  market(stone, detail.box)
  const western = westernMarket(fittings)
  const updateNorthPoint = northPoint(fittings)
  terminals(detail.box, stone.gable, fittings)
  landings(detail.box)
  const foliage = central(stone, detail.box)
  const ground = stone.finish()
  shadeAtGrade(scene,ground.material,'quay.xyz')
  group.add(ground)
  const { lamps, weather: finish } = detail.finish(group, stone.texture)
  const trees = plantings(group, foliage)
  const accents = pools(group, detail.luminous, field)
  scene.add(group)
  return {
    setQuality(q) {
      trees.setQuality(q)
      fittings.setQuality(q)
      accents.setQuality(q)
    },
    update(t, dt, camera, weather, state) {
      const wet = weather?.wet ?? 0, night = weather?.night ?? 0
      ground.material.roughness = .82 - .49 * wet + .16 * night
      ground.material.color.setScalar((1 - .19 * wet) * (1 - .31 * night))
      finish.value.set(wet, night)
      lamps.color.setScalar(.48 + 4.3 * night + .52 * (weather?.cloud ?? 0))
      trees.update(t, weather, camera, state)
      fittings.update(camera, weather)
      if (!state?.airspace || state.clash) western.visible = false
      updateNorthPoint(state, camera, weather)
      accents.update(night,wet)
    },
    dispose() {
      scene.remove(group)
      const materials = new Set(), maps = new Set()
      group.traverse(o => {
        if (!o.isMesh) return
        o.geometry.dispose()
        if (o.isInstancedMesh) o.dispose()
        materials.add(o.material)
        if (o.customDepthMaterial) materials.add(o.customDepthMaterial)
      })
      for (const material of materials) {
        if (material.map) maps.add(material.map)
        material.dispose()
      }
      for (const map of maps) map.dispose()
    },
  }
}

import { appendJunction } from './findlay-junction.mjs'
import { summitCut } from './tram-recess.mjs'
import * as T from 'three'
import {relief, terrainHeight} from './terrain-height.mjs'
import {mountainMaterial} from './terrain-surface.mjs'
import {horizon,rimHeight} from './terrain-horizon.mjs'
import {port} from './terrain-port.mjs'
import {reliefShade} from './terrain-shade.mjs'
import {approaches} from './terrain-routes.mjs'
import {districts} from './terrain-districts.mjs'
import {outcrops} from './terrain-outcrop.mjs'
import {hillDetails} from './terrain-details.mjs'
import { peakWays } from './peak-ways.mjs'
import { peakGrade } from './peak-grade.mjs'
import { tramCars } from './tram-cars.mjs'
import { tramStops } from './tram-stops.mjs'

const clamp = T.MathUtils.clamp

// Bake relief-dependent occlusion. Low sun leaves wet gullies in blue shade
// and picks out the eastern ridges even when the shadow map follows a pilot.
function tint(x,z,y,p) {
  const k = Math.max(12,p)
  const cavity = (terrainHeight(x+k,z) + terrainHeight(x-k,z) +
    terrainHeight(x,z+k) + terrainHeight(x,z-k) - 4*y) / (4*k)
  const light=clamp(1-cavity*1.54,.48,1.32)
  const lush=clamp(.8-(y-39)*.004,.31,.92)
  return [
    (.036 + .021*lush)*light,
    (.055 + .068*lush)*light,
    (.045 + .016*lush)*(light*.78+.22)
  ]
}

function mountainMesh(level,material,shade,coarseMobile=false) {
  const {width,depth,pitch:basePitch} = relief[level]
  const pitch = level === 1 && coarseMobile ? basePitch * 2 : basePitch
  const columns = 1 + 2*width/pitch
  const ids = new Int32Array(columns*(1+2*depth/pitch)).fill(-1)
  const positions=[], colors=[], indices=[], headings=[], summit = []
  function vertex(x,z,y) {
    const k = ((x+width) + columns*(z+depth)) / pitch
    let id = ids[k]
    if (id < 0) {
      ids[k] = id = positions.length/3
      // Cliffs beyond the city coastline need a submerged apron.
      const rim = y === -1 && (Math.abs(x)>1200 || Math.abs(z)>910)
      positions.push(x,rim ? -3.4 : y,z)
      colors.push(...tint(x,z,y,pitch))
      headings.push(shade.horizon(x,z,y,.957,-.289),shade.horizon(x,z,y,-.917,.399))
    }
    return id
  }
  const core=relief[0]
  const elevation=level ? rimHeight : terrainHeight
  for (let z=-depth;z<depth;z+=pitch) {
    for (let x=-width;x<width;x+=pitch) {
      if (level && x>=-core.width && x<core.width && z>=-core.depth && z<core.depth) continue
      const x1=x+pitch, z1=z+pitch
      const a=elevation(x,z), b=elevation(x1,z)
      const c=elevation(x,z1), d=elevation(x1,z1)
      if (Math.max(a,b,c,d)<=-1) continue
      const east=vertex(x1,z,b), south=vertex(x,z1,c)
      const graded = x >= -360 && x < -320 && z >= 424 && z < 476
      const bend = x >= -312 && x < -296 && z >= 444 && z < 456
      const ring = !level && (graded || bend) ? summit : indices
      // Skip flat triangles: shore art already covers the flat city floor.
      if (Math.max(a,b,c)>-1) ring.push(vertex(x,z,a),south,east)
      if (Math.max(b,c,d)>-1) ring.push(east,south,vertex(x1,z1,d))
    }
  }
  const mainCount = indices.length
  if (!level) {
    // Keep the common mainland in both draw ranges so toggling swaps 4u and 1u summit grids in one draw call.
    indices.unshift(...summit)
    appendJunction(positions,colors,headings,indices,tint,shade.horizon)
    const first = positions.length / 3
    for (let z = 424; z <= 476; z += 1) {
      for (let x = -360; x <= -320; x += 1) {
        const y = peakGrade(x, z)
        positions.push(x, y, z)
        colors.push(...tint(x, z, y, 4))
        headings.push(
          shade.horizon(x, z, y, 0.957, -0.289),
          shade.horizon(x, z, y, -0.917, 0.399)
        )
      }
    }
    for (let rz = 0; rz < 52; rz += 1) {
      for (let rx = 0; rx < 40; rx += 1) {
        const nw = first + rz * 41 + rx
        summitCut(indices, positions, colors, headings, nw, nw + 41, nw + 1)
        summitCut(indices, positions, colors, headings, nw + 1, nw + 41, nw + 42)
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('skylineHorizon',new T.Float32BufferAttribute(headings,2))
  g.setIndex(indices)
  g.computeVertexNormals()
  const mesh=new T.Mesh(g,material)
  mesh.name=level ? 'Kowloon and outlying ridges' : 'Victoria Harbour foothills'
  mesh.receiveShadow=!level
  if (!level) {
    mesh.userData.summitOffset = summit.length
    mesh.userData.ordinaryCount = summit.length + mainCount
    g.setDrawRange(0, mesh.userData.ordinaryCount)
  }
  return mesh
}

export function terrain(scene, ortho, options = null) {
  const coarseMobile = !!options?.coarseMobile
  const shade = reliefShade()
  const {material, rain, sunlight, stone} = mountainMaterial(ortho,shade.canopy)
  const twilight = {value:0}
  const group = new T.Group()
  group.name = 'Hong Kong relief'
  const housing=districts(group,ortho,twilight,shade,scene.userData.breachField)
  const roads=approaches(twilight,shade)
  group.add(roads.mesh)
  let summitStreets, summitCars, summitStops, summitQuality=0
  const foothills = mountainMesh(0,material,shade,false)
  group.add(foothills, mountainMesh(1,material,shade,coarseMobile), horizon(material), port(twilight))
  const details = hillDetails(group,shade,sunlight)
  const cliffs = outcrops(shade,stone,sunlight,rain)
  group.add(cliffs)
  scene.add(group)
  return {
    // Hide coarse 4u terrain block while measured higher-resolution free-flight plateau replaces its grade
    surveyPeak(active, id = 17) {
      details.surveyPeak(active, id)
      if (id !== 17) return
      cliffs.userData.surveyPeak(active)
      if (active && !summitStreets) {
        summitStreets = peakWays()
        summitCars = tramCars(scene.userData.breachField)
        summitStops = tramStops()
        summitStreets.userData.setQuality(summitQuality)
        summitCars.userData.setQuality(summitQuality)
        summitStops.userData.setQuality(summitQuality)
        group.add(summitStreets, summitCars, summitStops)
      }
      if (summitStreets) summitStreets.visible = active
      if (summitCars) summitCars.visible = active
      if (summitStops) summitStops.visible = active && summitQuality >= 1
      const g = foothills.geometry
      const offset = active ? foothills.userData.summitOffset : 0
      g.setDrawRange(offset, active ? g.index.count - offset : foothills.userData.ordinaryCount)
    },
    prewarmSceneMeshes() {
      if (!summitStreets) {
        summitStreets = peakWays()
        summitCars = tramCars(scene.userData.breachField)
        summitStops = tramStops()
        summitStreets.userData.setQuality(summitQuality)
        summitCars.userData.setQuality(summitQuality)
        summitStops.userData.setQuality(summitQuality)
        summitStreets.visible = false
        summitCars.visible = false
        summitStops.visible = false
        group.add(summitStreets, summitCars, summitStops)
      }
      const trunks = group.getObjectByName('Hardwood trunks and forks')
      const leaves = trunks?.parent?.userData?.ensureUnderstorey?.() ?? null
      const boughsMesh = group.getObjectByName('Upland branches')
      return [...new Set([summitStreets, summitCars, summitStops, trunks, leaves, boughsMesh].filter(Boolean))]
    },
    async prepareFlightAsync(renderer,camera) {
      if (!summitStreets) {
        summitStreets = peakWays()
        summitCars = tramCars(scene.userData.breachField)
        summitStops = tramStops()
        summitStreets.userData.setQuality(summitQuality)
        summitCars.userData.setQuality(summitQuality)
        summitStops.userData.setQuality(summitQuality)
        summitStreets.visible = false
        summitCars.visible = false
        summitStops.visible = false
        group.add(summitStreets, summitCars, summitStops)
      }
      const compile = renderer?.compileAsync
      if (!compile) return
      const trunks = group.getObjectByName('Hardwood trunks and forks')
      const understoreyGroup = trunks?.parent || null
      understoreyGroup?.userData?.ensureUnderstorey?.()
      const boughsMesh = group.getObjectByName('Upland branches')
      const temp = new T.Group()
      const saved = []
      const savedCull = []
      const savedChildVis = []
      const items = [summitStreets, summitCars, summitStops, trunks, boughsMesh].filter(Boolean)
      for (const obj of items) {
        const hasCount = Boolean(obj.isInstancedMesh && typeof obj.count === 'number')
        saved.push([obj, obj.parent, obj.visible, hasCount, hasCount ? obj.count : 0])
        obj.visible = true
        if (hasCount && !(obj.count > 0)) obj.count = 1
        obj.traverse(o => {
          if (o !== obj && !o.visible) {
            savedChildVis.push(o)
            o.visible = true
          }
          if ((o.isMesh || o.isPoints || o.isLine) && o.frustumCulled) {
            savedCull.push(o)
            o.frustumCulled = false
          }
        })
        temp.add(obj)
      }
      const prevUnderstoreyVis = understoreyGroup ? understoreyGroup.visible : false
      if (understoreyGroup) understoreyGroup.visible = true
      try {
        await compile.call(renderer, temp, camera, scene)
      } finally {
        for (let i = savedCull.length - 1; i >= 0; i--) savedCull[i].frustumCulled = true
        for (let i = savedChildVis.length - 1; i >= 0; i--) savedChildVis[i].visible = false
        for (const [obj, parent, vis, hasCount, count] of saved) {
          obj.visible = vis
          if (hasCount) obj.count = count
          parent?.add(obj)
        }
        if (understoreyGroup) understoreyGroup.visible = prevUnderstoreyVis
      }
    },
    setQuality(q) {
      summitQuality=q
      summitStreets?.userData.setQuality(q)
      summitCars?.userData.setQuality(q)
      if (summitStops) {
        summitStops.userData.setQuality(q)
        if (!summitStreets?.visible) summitStops.visible = false
      }
      cliffs.visible=q!==0
      roads.mesh.visible=q!==0
      housing.setQuality(q)
      details.setQuality(q)
    },
    update(t,dt,camera,weather,state) {
      rain.value=weather?.wet ?? 0
      roads.clock.value=t
      if(weather?.sun) sunlight.value.set(weather.sun.x,weather.sun.y,weather.sun.z,1-(weather.cloud??0)*.74)
      twilight.value=T.MathUtils.smoothstep(weather?.night ?? 0,.46,.94)
      if (summitCars?.visible) {
        const simTime = Number.isFinite(state?.time) ? state.time : t
        summitCars.userData.update(simTime, weather, state?.damageChunks)
      }
      if (summitStops?.visible) {
        summitStops.userData.setNight(Math.max(weather?.night ?? 0, (weather?.rain ?? 0) * 0.48))
      }
      details.update(t,camera,weather)
    },
    dispose() {
      scene.remove(group)
      const materials=new Set()
      group.traverse(o=>{
        if (!o.isMesh) return
        if (o.isInstancedMesh) o.dispose()
        o.geometry.dispose()
        materials.add(o.material)
      })
      materials.forEach(m=>m.dispose())
    }
  }
}

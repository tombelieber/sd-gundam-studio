import { roadPasses } from './tram-overpass.mjs'
import { Group, RepeatWrapping } from 'three'
import { isLand } from './shore.mjs'
import { forkRoad } from './roads-fork.mjs'
import { fortressCover } from './roads-shelter-art.mjs'
import { eastCorridor } from './roads-east.mjs'
import { roadLines } from './roads-data.mjs'
import { streetNetwork } from './roads-paths.mjs'
import { roadSurface } from './roads-surface.mjs'
import { streetscape } from './roads-furniture.mjs'
import { roadTraffic } from './roads-vehicles.mjs'
import { streetMap } from './roads-reflection.mjs'
import { stopPlan } from './roads-stops.mjs'
import { roadLight } from './roads-lighting.mjs'
import { vehicleAtlas } from './roads-livery.mjs'
import { publicWays, tramRoutes } from './roads-rail.mjs'

export function roads(scene,pavement,options=null) {
  const coarseMobile = !!options?.coarseMobile
  const group = new Group()
  group.name = 'Victoria Harbour streets'
  group.userData.noReflection = true
  const network = streetNetwork(roadLines)
  const paths=publicWays()
  const trams=tramRoutes(paths)
  const grain=pavement?.clone()
  if (grain) {
    grain.wrapS=grain.wrapT=RepeatWrapping
    grain.anisotropy=4
    grain.needsUpdate=true
  }
  const wet = {value:0}
  const night = {value:0}
  const facades=streetMap()
  const quality={value:2}
  const lighting=roadLight(wet,night,quality,grain)
  const atlas=vehicleAtlas()
  const plan=stopPlan(network,trams)
  const extension=eastCorridor()
  const {raised,asphalt}=roadSurface(group,network.map(forkRoad).concat(extension),paths,lighting,facades,plan.crossings,scene)
  const lamps=[]
  const clock={value:0}
  const signs=streetscape(group,network,night,lamps,trams,plan,clock)
  if (asphalt?.geometry) asphalt.geometry.userData.keepCpuArray = true
  if (raised?.geometry) raised.geometry.userData.keepCpuArray = true
  if (signs?.geometry) signs.geometry.userData.keepCpuArray = true
  const move = roadTraffic(group,network,night,trams,lamps,plan,lighting,atlas,extension)
  let shelter, crossings, frameParity = 0, lastSimTime = NaN, lastDmgLen = 0, lastCamX = NaN, lastCamY = NaN, lastCamZ = NaN, lastWet = NaN, lastNight = NaN, lastQuality = -1
  function enclosure() {
    if(!shelter) {
      shelter=fortressCover()
      scene.userData.breachField?.patch(shelter.material,undefined,true,true)
      shelter.visible=false
      group.add(shelter)
    }
    return shelter
  }
  function withPreparedMeshes() {
    const mesh = enclosure()
    const glow = group.getObjectByName('Street light · contact, beams, rain reflections')
    const prevMeshVis = mesh.visible
    const prevGlowVis = glow?.visible
    const prevGlowCount = glow?.geometry?.instanceCount
    const savedCull = []
    const disableCull = root => {
      root?.traverse?.(o => {
        if ((o.isMesh || o.isPoints || o.isLine) && o.frustumCulled) {
          savedCull.push(o)
          o.frustumCulled = false
        }
      })
    }
    mesh.visible = true
    disableCull(mesh)
    if (glow) {
      glow.visible = true
      disableCull(glow)
      if (glow.geometry && 'instanceCount' in glow.geometry) {
        glow.geometry.instanceCount = Math.max(1, Number.isFinite(prevGlowCount) ? prevGlowCount : 0)
      }
    }
    const restore = () => {
      for (let i = savedCull.length - 1; i >= 0; i--) savedCull[i].frustumCulled = true
      mesh.visible = prevMeshVis
      if (glow) {
        glow.visible = prevGlowVis
        if (glow.geometry && 'instanceCount' in glow.geometry) {
          glow.geometry.instanceCount = prevGlowCount
        }
      }
    }
    return { mesh, glow, restore }
  }
  scene.add(group)
  return {
    surveyPeak(active) {
      if (active && !crossings) {
        if (signs?.geometry) signs.geometry.userData.keepCpuArray = true
        crossings=roadPasses(network,asphalt,raised,signs)
        group.add(crossings.mesh)
      }
      crossings?.switchTo(active)
    },
    prewarmSceneMeshes() {
      move.prepare?.()
      const enc = enclosure()
      if (!crossings) {
        if (signs?.geometry) signs.geometry.userData.keepCpuArray = true
        crossings=roadPasses(network,asphalt,raised,signs)
        group.add(crossings.mesh)
        crossings.switchTo(false)
      }
      const glow = group.getObjectByName('Street light · contact, beams, rain reflections')
      return [enc, crossings?.mesh, glow].filter(Boolean)
    },
    prepareFlight(renderer,camera) {
      move.prepare?.()
      renderer.compile(enclosure(),camera,scene)
    },
    async prepareFlightAsync(renderer,camera) {
      move.prepare?.()
      const { mesh, glow, restore } = withPreparedMeshes()
      try {
        if (renderer.compileAsync) {
          await renderer.compileAsync(mesh,camera,scene)
          if (glow) await renderer.compileAsync(glow,camera,scene)
        } else {
          renderer.compile(mesh,camera,scene)
          if (glow) renderer.compile(glow,camera,scene)
        }
      } finally {
        restore()
      }
    },
    setQuality(q) {
      quality.value = Math.max(0,Math.min(2,Math.round(q)))
      frameParity = 0
      signs.visible = quality.value > 0
    },
    update(t,dt,camera,weather,state) {
      // Near the streets, let the bridge beams occlude the live sun.
      // Skip this pass over the battle deck and at cruising altitude.
      const {x,y,z}=camera.position
      const castRaised = quality.value===2 && y<24 && isLand(x,z)
      if (raised.castShadow !== castRaised) {
        raised.castShadow = castRaised
        if (castRaised) {
          let cur = raised
          while (cur && !cur.isScene) { cur.layers?.enable?.(1); cur = cur.parent }
        } else raised.layers?.disable?.(1)
      }
      wet.value = weather?.wet ?? 0
      night.value = Math.max(weather?.night ?? 0,(weather?.rain ?? 0)*.48)
      clock.value=t%18
      lighting.update(scene,t,weather)
      const flight=!!state?.airspace&&!state.clash
      if(flight)enclosure().visible=true
      else if(shelter)shelter.visible=false
      const envChanged = Math.abs(wet.value - lastWet) > 0.001 || Math.abs(night.value - lastNight) > 0.001 || quality.value !== lastQuality
      const simTime = Number.isFinite(state?.time) ? state.time : t
      const dmgLen = state?.damageChunks?.length || 0
      const dmgChanged = dmgLen !== lastDmgLen
      const sameSimTime = simTime === lastSimTime
      const camStill = Math.abs(x - lastCamX) + Math.abs(y - lastCamY) + Math.abs(z - lastCamZ) < 1.8
      const continuous = simTime >= lastSimTime && simTime - lastSimTime < 0.05
      const parity = frameParity++
      const highHz = dt > 0 && dt < 0.0115
      const auxBusy = Boolean(highHz && (scene.userData?.shadowBusyFrame || scene.userData?.mirrorBusyFrame || scene.userData?.pacerBusyFrame))
      const crowdHeavy = (scene.userData?.crowdPilots ?? 0) > 18
      const throttle = quality.value === 0 || (coarseMobile && quality.value <= 1 && !flight) || (!flight && highHz) || (crowdHeavy && highHz)
      if (!dmgChanged && !envChanged && continuous && parity > 0 && ((sameSimTime && camStill) || auxBusy || (throttle && (parity & 1) === 1))) return
      lastSimTime = simTime
      lastDmgLen = dmgLen
      lastCamX = x; lastCamY = y; lastCamZ = z
      lastWet = wet.value; lastNight = night.value; lastQuality = quality.value
      move(simTime,camera,quality.value,flight,state?.damageChunks)
    },
    dispose() {
      scene.remove(group)
      lighting.dispose()
      grain?.dispose()
      facades.dispose()
      atlas?.dispose()
      for (const mesh of group.children) {
        mesh.geometry.dispose()
        mesh.material.dispose()
        if (mesh.isInstancedMesh) mesh.dispose()
      }
    }
  }
}

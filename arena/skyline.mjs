import { DoubleSide, Frustum, Group, Matrix4, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4 } from 'three'
import { reflectionAtlas } from './skyline-reflections.mjs'
import { tenantAtlas } from './skyline-panes.mjs'
import { roomAtlas } from './skyline-rooms.mjs'
import { bindOverlay, heightAtlas } from './skyline-lighting.mjs'
import { finishAtlas } from './skyline-materials.mjs'
import { streetShadows } from './skyline-shade.mjs'
import { districts, outerKowloon } from './skyline-mesh.mjs'
import { vertexShader, fragmentShader } from './skyline-glass.mjs'
import { setRoofRange } from './skyline-service.mjs'
import { closeStructures } from './skyline-structure.mjs'

export function skyline(scene) {
  const group = new Group()
  group.name = 'Victoria Harbour buildings'
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.fog),
    district: { value: reflectionAtlas() },
    tenants: { value: tenantAtlas() },
    rooms: { value: roomAtlas() },
    lots: { value: heightAtlas() },
    patina: { value: finishAtlas() },
    aerial: { value: null }, aerialArea: { value: new Vector4(0,0,0,0) },
    outskirts: { value: null }, outskirtsArea: { value: new Vector4(0,0,0,0) },
    neon: { value: null }, neonArea: { value: new Vector4(0,0,0,0) },
    drift: { value: 0 }, programmeTime: { value: 0 },
    detailLevel: { value: 2 },
    sun: { value: new Vector3(100,53,-130).normalize() },
    climate: { value: new Vector4(0,0,0,0) },
    sky: { value: null }, useSky: { value: false }
  }
  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, fog:true, side:DoubleSide })
  scene.userData.breachField?.patch(material,'vPoint','vFinish.x>5.5')
  const shadows = streetShadows(group)
  const plant = []
  const structures = closeStructures(group,material)
  const ready = new Set()
  for (const {shell, detail, district} of districts()) {
    const buildings = new Mesh(shell, material)
    buildings.userData.surveyDistrict = district
    group.add(buildings)
    if (detail) {
      const systems = new Mesh(detail, material)
      systems.userData.noReflection = true
      systems.userData.surveyDistrict = district
      plant.push(systems)
      group.add(systems)
    }
  }
  for (const geometry of outerKowloon()) {
    const mesh = new Mesh(geometry, material)
    mesh.userData.noReflection = true
    group.add(mesh)
  }
  const tiles=group.children.filter(mesh=>mesh.material===material && mesh.frustumCulled && !mesh.castShadow)
  for (const mesh of tiles) if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  const frustum=new Frustum(), view=new Matrix4(), hidden=[]
  scene.add(group)
  return {
    // Survey districts use the same environment probes and interior sheets.
    // The skyline owns the resources, including their eventual disposal.
    uniforms,
    // Long, low districts often pass the sphere test entirely outside the
    // frame. Cull their fixed world bounds for the main pass only. Restore
    // visibility before the next reflection or district swap.
    clip(camera) {
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      for (const mesh of tiles) {
        if (!mesh.visible || frustum.intersectsBox(mesh.geometry.boundingBox)) continue
        mesh.visible=false
        hidden.push(mesh)
      }
    },
    restore() {
      for (const mesh of hidden) mesh.visible=true
      hidden.length=0
    },
    onReady(id, visible = true) {
      // Restore skyline proxies when leaving a flight-only district
      if (!visible) {
        if (!ready.delete(id)) return
        for (const mesh of group.children) {
          if (mesh.userData.surveyDistrict === id) mesh.visible = true
        }
        structures.restore(id)
        return
      }
      if (!Number.isSafeInteger(id) || id<=0 || ready.has(id)) return
      ready.add(id)
      for (const mesh of group.children) {
        if (mesh.userData.surveyDistrict===id) mesh.visible=false
      }
      structures.onReady(id)
    },
    setQuality(q) { uniforms.detailLevel.value = q },
    update(t, dt, camera, weather, state) {
      if (weather) {
        if (weather.sun) uniforms.sun.value.copy(weather.sun)
        uniforms.climate.value.set(weather.cloud ?? 0, weather.night ?? 0,
          weather.lightning ?? 0, weather.wet ?? 0)
      }
      shadows.update(uniforms.climate.value.x, uniforms.climate.value.y)
      bindOverlay(uniforms.aerial,uniforms.aerialArea,scene.userData.aerialMap)
      bindOverlay(uniforms.outskirts,uniforms.outskirtsArea,scene.userData.aerialMap?.outer)
      bindOverlay(uniforms.neon,uniforms.neonArea,scene.userData.neonMap)
      uniforms.programmeTime.value = state?.time ?? t
      uniforms.drift.value += (weather?.windX ?? 0) * dt * .000073
      const env = scene.environment
      const usable = env?.isTexture && !env.isCubeTexture && !env.isRenderTargetTexture
      uniforms.sky.value = usable ? env : null
      uniforms.useSky.value = !!usable
      structures.update(camera,uniforms.detailLevel.value)
      for (const mesh of plant) {
        if (ready.has(mesh.userData.surveyDistrict)) continue
        setRoofRange(mesh,camera,uniforms.detailLevel.value)
      }
    },
    dispose() {
      structures.dispose()
      group.removeFromParent()
      for (const child of group.children) child.geometry.dispose()
      shadows.dispose()
      uniforms.district.value.dispose()
      uniforms.tenants.value?.dispose()
      uniforms.rooms.value?.dispose()
      uniforms.lots.value.dispose()
      uniforms.patina.value.dispose()
      material.dispose()
    }
  }
}

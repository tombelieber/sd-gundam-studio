import {
  Mesh, PlaneGeometry, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3, Vector4,
} from 'three'
import {surf} from './water-surf.mjs'
import {rippleField} from './water-ripples.mjs'
import {pilotPressure, seaLevel} from './water-height.mjs'
import {planarMirror} from './water-mirror.mjs'
import {vertexShader,fragmentShader} from './water-shader.mjs'
import {bubbles,capillaries,edgeDistance} from './water-textures.mjs'

// A single grid covering the horizon with vertex density concentrated where
// displacements, wakes and rain rings are visible from a low chase camera.
const spacing = 3/16
function seaGrid(coarseMobile = false) {
  const segs = coarseMobile ? 80 : 160
  const half = segs / 2
  const scale = coarseMobile ? 2 : 1
  const geometry = new PlaneGeometry(2, 2, segs, segs)
  const pos = geometry.attributes.position
  // Integer stations lock close vertices to the sea floor during a pan.
  // Beyond 34 units the surface continues in the fragment shader alone.
  const expand = x => {
    const i = Math.round(Math.abs(x) * half) * scale
    const d = i<=48 ? i*spacing : i<=64 ? 9+(i-48)*.375 : i<=76 ? 15+(i-64)*.75 :
      i<=79 ? 24+(i-76)*3.5 : 3650
    return Math.sign(x)*d
  }
  for (let i=0; i<pos.count; i++) pos.setXYZ(i, expand(pos.getX(i)), 0, -expand(pos.getY(i)))
  geometry.deleteAttribute('normal')
  geometry.deleteAttribute('uv')
  return geometry
}

export function water(scene,renderer,pacer=null,options=null) {
  const coarseMobile = !!options?.coarseMobile
  const reflection = planarMirror(scene,renderer,seaLevel,true,pacer,{coarseMobile,throttle:options?.mirrorThrottle??null})
  const field = rippleField()
  const drift = new Vector2(), wind = new Vector2()
  const uniforms = {
    ...UniformsUtils.clone(UniformsLib.fog),
    uSlopes:{value:capillaries()}, uBubbles:{value:bubbles()}, uEdge:{value:edgeDistance()},
    uMirror:{value:reflection.texture}, uMirrorMatrix:{value:reflection.matrix},
    uMirrorDepth:{value:reflection.depth}, uDepthRow:{value:reflection.depthRow},
    uDelta:{value:reflection.delta}, uReflected:{value:false}, uSky:{value:null}, uHasSky:{value:false},
    uField:{value:field.texture}, uPatch:{value:field.region},
    uJet:{value:new Vector4()}, uSun:{value:new Vector3()}, uTime:{value:0}, uRain:{value:0}, uCloud:{value:0},
    uStrike:{value:new Vector3()}, uFlash:{value:0}, uNight:{value:0}, uWind:{value:wind}, uDrift:{value:drift},
  }
  const breakers = surf(scene,renderer,uniforms)
  const material = new ShaderMaterial({uniforms,vertexShader,fragmentShader,fog:true})
  const mesh = new Mesh(seaGrid(coarseMobile),material)
  mesh.name = 'Victoria Harbour • wave field'
  mesh.frustumCulled = false
  mesh.userData.noReflection = true
  mesh.renderOrder = 5
  scene.add(mesh)
  let quality = 2, last
  const previous = new Vector2()
  const mirrorQuality = q => (coarseMobile && q <= 1 ? 0 : q)

  function update(t,dt,camera,weather,state,me,pressure) {
    if(pressure)uniforms.uJet.value.copy(pressure)
    else pilotPressure(uniforms.uJet.value, me)
    if (quality>0 && (!coarseMobile || quality>1 || camera.position.y<12)) field.update(t,dt,state,me,camera)
    else field.clear()
    const {sun,rain,windX,windZ,lightning,night,cloud} = weather
    uniforms.uSun.value.copy(sun)
    uniforms.uTime.value = t
    uniforms.uRain.value = rain
    uniforms.uCloud.value = cloud
    uniforms.uFlash.value = lightning
    if(weather.strike)uniforms.uStrike.value.copy(weather.strike)
    uniforms.uNight.value = night
    wind.set(windX, windZ)
    // Integrate in game time. Rendering the same instant twice for a replay
    // must not scroll the capillaries over a frozen wave or move a foam edge.
    if (last === undefined || t<last) drift.copy(wind).multiplyScalar(t*.109)
    else {
      const step = (t-last)*.109*.5
      drift.addScaledVector(previous,step).addScaledVector(wind,step)
    }
    previous.copy(wind)
    last = t
    const sky = scene.environment
    uniforms.uHasSky.value = !!sky && !sky.isCubeTexture && !sky.isRenderTargetTexture
    uniforms.uSky.value = uniforms.uHasSky.value ? sky : null

    const p = camera.position
    mesh.position.set(Math.round(p.x/spacing)*spacing,0,Math.round(p.z/spacing)*spacing)
    // In the centre of the deck the puddle pass is more useful than a second
    // scene pass for a strip of sea completely hidden behind platform walls.
    const onDeck = Math.abs(p.x)<32 && Math.abs(p.z)<48 && p.y<8
    breakers.update(camera,onDeck ? 0 : quality)
    // Gate full-scene planar mirror off on coarse/mobile q<=1 GPUs; sky/env fallback remains active.
    reflection.update(t,camera,onDeck ? 0 : mirrorQuality(quality))
    uniforms.uReflected.value = reflection.active
  }

  return {
    update, reflection, mirrorQuality, impacts:field.impacts, clear:field.clear,
    setQuality(q) { quality = q },
    dispose() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      material.dispose()
      uniforms.uEdge.value.dispose()
      uniforms.uBubbles.value.dispose()
      uniforms.uSlopes.value.dispose()
      breakers.dispose()
      field.dispose()
      reflection.dispose()
    },
  }
}

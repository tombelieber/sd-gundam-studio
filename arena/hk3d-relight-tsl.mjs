// Photogrammetry Relighting Material for Official Dec 2026 HKSAR LandsD 3D-PHOTO Tiles.
// Mirrors shaders/wgsl/hk3d_relight.wgsl 1:1 on WebGPU via TSL MeshBasicNodeMaterial
// using shared uniform nodes so ALL streamed tiles share ONE pre-compiled WGSL pipeline
// (programsDelta === 0) and update Day / Golden Sunset / Neon Night / Typhoon Rain in 0.001ms.

const _tmpSun = [0.48, 0.76, -0.44]

export function deriveHk3dRelightFactors(weather) {
  const rawNight = Math.max(0, Math.min(1, Number(weather?.night ?? 0)))
  const rawRain = Math.max(0, Math.min(1, Number(weather?.rain ?? 0)))
  const rawWet = Math.max(0, Math.min(1, Number(weather?.wet ?? 0)))
  // weather.mjs sets night=0.7 for 'sunset', night=1.0 for 'night', rain=1.0 for 'storm'.
  // Keep Golden Sunset genuinely golden (low nightFactor ~0.16) so facades glow warm amber!
  const goldenFactor = Math.max(0, Math.min(1, 1 - Math.abs(rawNight - 0.68) / 0.30))
  const nightFactor = Math.max(0, Math.min(1, (rawNight - 0.65) / 0.35))
  const wetness = Math.max(rawRain, Math.max(0, (rawWet - 0.78) / 0.22))
  return { goldenFactor, nightFactor, wetness }
}

export function createHk3dRelightState(THREE) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  const sunDir = new THREE.Vector3(_tmpSun[0], _tmpSun[1], _tmpSun[2]).normalize()
  const fogColor = new THREE.Color(0x9ec5e6)
  const webglTint = new THREE.Color(0xffffff)

  const state = {
    isWebGPU: Boolean(rt),
    night: 0,
    golden: 0,
    wetness: 0,
    clock: 0,
    fogDensity: 0.00052,
    sunDir,
    fogColor,
    webglTint,
    materials: new Set(),
    uNight: null,
    uGolden: null,
    uWet: null,
    uClock: null,
    uSunDir: null,
    uFogColor: null,
    uFogDensity: null
  }

  if (rt) {
    const { TSL } = rt
    state.uNight = TSL.uniform(0)
    state.uGolden = TSL.uniform(0)
    state.uWet = TSL.uniform(0)
    state.uClock = TSL.uniform(0)
    state.uSunDir = TSL.uniform(sunDir)
    state.uFogColor = TSL.uniform(fogColor)
    state.uFogDensity = TSL.uniform(state.fogDensity)
  }

  state.update = (weather, clockSec = 0, sceneFogColor = null) => {
    const { goldenFactor, nightFactor, wetness } = deriveHk3dRelightFactors(weather)
    state.golden = goldenFactor
    state.night = nightFactor
    state.wetness = wetness
    state.clock = Number.isFinite(clockSec) ? clockSec : 0

    if (weather?.sun && typeof weather.sun.x === 'number') {
      sunDir.set(weather.sun.x, weather.sun.y, weather.sun.z)
      if (sunDir.lengthSq() > 1e-6) sunDir.normalize()
      else sunDir.set(_tmpSun[0], _tmpSun[1], _tmpSun[2]).normalize()
    }

    if (sceneFogColor && typeof sceneFogColor.r === 'number') {
      fogColor.copy(sceneFogColor)
    } else if (nightFactor > 0.5) {
      fogColor.setRGB(0.035, 0.06, 0.12)
    } else if (goldenFactor > 0.35) {
      fogColor.setRGB(0.78, 0.46, 0.34)
    } else if (wetness > 0.4) {
      fogColor.setRGB(0.28, 0.34, 0.42)
    } else {
      fogColor.setRGB(0.56, 0.72, 0.88)
    }

    state.fogDensity = wetness > 0.4 ? 0.00095 : nightFactor > 0.5 ? 0.00062 : 0.00046

    if (state.isWebGPU) {
      state.uNight.value = state.night
      state.uGolden.value = state.golden
      state.uWet.value = state.wetness
      state.uClock.value = state.clock
      state.uFogDensity.value = state.fogDensity
    } else {
      // WebGL2 tint fallback keeps zero custom GLSL compile overhead.
      const r = (1 - 0.82 * nightFactor) * (1 + 0.16 * goldenFactor) * (1 - 0.16 * wetness)
      const g = (1 - 0.80 * nightFactor) * (1 - 0.06 * goldenFactor) * (1 - 0.14 * wetness)
      const b = (1 - 0.68 * nightFactor) * (1 - 0.18 * goldenFactor) * (1 - 0.06 * wetness)
      webglTint.setRGB(Math.max(0.12, r), Math.max(0.14, g), Math.max(0.22, b))
      for (const mat of state.materials) {
        mat.color?.copy(webglTint)
      }
    }
  }

  return state
}

function buildTslRelightColorNode(tex, state) {
  const { TSL } = globalThis.__ARENA_WEBGPU_RUNTIME__
  const uvNode = TSL.uv()
  const albedo = TSL.texture(tex, uvNode).rgb
  const wPos = TSL.positionWorld
  const n = TSL.normalize(TSL.normalWorld)
  const toCam = TSL.cameraPosition.sub(wPos)
  const dist = TSL.length(toCam)
  const viewDir = toCam.div(TSL.max(dist, 0.001))
  const sun = TSL.normalize(state.uSunDir)
  const ndl = TSL.max(TSL.dot(n, sun), 0.0)

  // 1. Crisp Daylight & Golden Sunset grazing relight
  const dayLift = TSL.float(0.90).add(ndl.mul(0.22))
  const goldenTint = TSL.mix(TSL.vec3(0.84, 0.70, 0.78), TSL.vec3(1.36, 0.84, 0.50), ndl)
  const dayLit = albedo.mul(TSL.mix(TSL.vec3(dayLift), goldenTint, state.uGolden.mul(0.90)))

  // 2. Neon Night: deep harbour midnight + clean vertical curtain-wall windows (zero ground confetti)
  const nightBase = albedo.mul(TSL.vec3(0.11, 0.14, 0.24))
  const isWall = TSL.float(1.0).sub(TSL.smoothstep(0.12, 0.26, TSL.abs(n.y)))
  const aboveGround = TSL.smoothstep(1.8, 4.5, wPos.y.add(1.0))
  const sideU = TSL.select(TSL.abs(n.x).greaterThan(TSL.abs(n.z)), wPos.z, wPos.x)
  const winUv = TSL.vec2(sideU.mul(1.15), wPos.y.add(1.0).mul(1.35))
  const cell = TSL.floor(winUv)
  const fuv = TSL.fract(winUv)
  const paneX = TSL.smoothstep(0.12, 0.22, fuv.x).mul(TSL.float(1.0).sub(TSL.smoothstep(0.78, 0.88, fuv.x)))
  const paneY = TSL.smoothstep(0.16, 0.28, fuv.y).mul(TSL.float(1.0).sub(TSL.smoothstep(0.72, 0.84, fuv.y)))
  const pane = paneX.mul(paneY)

  // Deterministic 2D hash matching shaders/wgsl/hk3d_relight.wgsl + distance anti-alias
  const hashIn = cell.add(TSL.vec2(TSL.floor(wPos.x.mul(0.04)), TSL.floor(wPos.z.mul(0.04))))
  const hq0 = TSL.fract(hashIn.mul(TSL.vec2(123.34, 456.21)))
  const hq1 = hq0.add(TSL.dot(hq0, hq0.add(45.32)))
  const rnd = TSL.fract(hq1.x.mul(hq1.y))
  const occupied = TSL.step(0.62, rnd)
  const winCol = TSL.mix(
    TSL.vec3(1.05, 0.74, 0.36),
    TSL.vec3(0.48, 0.84, 1.12),
    TSL.step(0.72, TSL.fract(rnd.mul(9.31)))
  )
  const distFade = TSL.float(1.0).sub(TSL.smoothstep(160.0, 520.0, dist))
  const winMask = TSL.mix(TSL.float(0.16), pane.mul(occupied), distFade)

  // Broad smooth street-corridor neon wash strictly on true vertical lower facades (no ground dots)
  const streetBand = TSL.smoothstep(0.8, 2.2, wPos.y.add(1.0))
    .mul(TSL.float(1.0).sub(TSL.smoothstep(3.0, 6.2, wPos.y.add(1.0))))
    .mul(isWall)
  const blockWave = TSL.sin(wPos.x.mul(0.08).add(wPos.z.mul(0.06))).mul(0.5).add(0.5)
  const neonHue = TSL.mix(TSL.vec3(0.95, 0.22, 0.56), TSL.vec3(0.14, 0.82, 1.05), blockWave)
  const neonSpill = neonHue.mul(streetBand).mul(0.20)

  // Subtle purple-pearl architectural floodlight on Kai Tak Stadium & bright landmarks
  const lum = TSL.dot(albedo, TSL.vec3(0.299, 0.587, 0.114))
  const landmarkFlood = TSL.vec3(0.32, 0.24, 0.58).mul(TSL.smoothstep(0.36, 0.78, lum)).mul(0.42)

  const nightCol = nightBase
    .add(winCol.mul(isWall).mul(aboveGround).mul(winMask).mul(0.78))
    .add(neonSpill)
    .add(landmarkFlood)

  const afterNight = TSL.mix(dayLit, nightCol, TSL.clamp(state.uNight, 0.0, 1.0))

  // 3. Typhoon Rain wet-asphalt & roof Fresnel sheen
  const isHoriz = TSL.smoothstep(0.60, 0.85, n.y)
  const ndv = TSL.max(TSL.dot(n, viewDir), 0.0)
  const fres = TSL.float(0.04).add(TSL.pow(TSL.float(1.0).sub(ndv), 4.0).mul(0.96))
  const ripple = TSL.sin(wPos.x.mul(3.1).add(state.uClock.mul(4.0)))
    .mul(TSL.cos(wPos.z.mul(2.9).sub(state.uClock.mul(3.6))))
    .mul(0.5)
    .add(0.5)
  const wetDark = TSL.mix(1.0, 0.72, state.uWet.mul(isHoriz))
  const specCol = TSL.mix(TSL.vec3(0.62, 0.74, 0.88), TSL.vec3(0.42, 0.64, 0.96), state.uNight)
  const afterWet = afterNight.mul(wetDark).add(
    specCol.mul(isHoriz).mul(fres).mul(state.uWet).mul(TSL.float(0.45).add(ripple.mul(0.25)))
  )

  // 4. Aerial perspective matching Victoria Harbour sky/fog
  const fogK = TSL.clamp(TSL.float(1.0).sub(TSL.exp(dist.negate().mul(state.uFogDensity))), 0.0, 0.78)
  return TSL.mix(afterWet, state.uFogColor, fogK)
}

export function createHk3dRelightMaterial(THREE, tex, state) {
  if (state?.isWebGPU && globalThis.__ARENA_WEBGPU_RUNTIME__?.WebGPU) {
    const { WebGPU } = globalThis.__ARENA_WEBGPU_RUNTIME__
    const mat = new WebGPU.MeshBasicNodeMaterial({
      side: THREE.DoubleSide,
      fog: false
    })
    mat.colorNode = buildTslRelightColorNode(tex, state)
    mat.userData._hk3dRelight = true
    return mat
  }
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: state?.webglTint ? state.webglTint.clone() : 0xffffff,
    side: THREE.DoubleSide,
    fog: true
  })
  mat.userData._hk3dRelight = true
  state?.materials?.add(mat)
  return mat
}

export function disposeHk3dRelightMaterial(mat, state) {
  if (!mat) return
  state?.materials?.delete(mat)
  mat.dispose?.()
}

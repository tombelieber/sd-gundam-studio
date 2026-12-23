import { isActiveWebGPU, isWebGPURenderer, requireTslRuntime } from './renderer-backend.mjs'

export const PARTICLE_KIND = {
  SPARK: 0,
  EMBER: 1,
  PLASMA: 2,
  DEBRIS: 3
}

const DEFAULT_COLORS = [
  [0.72, 0.92, 1.0],  // spark: thruster cyan-white
  [1.0, 0.56, 0.16],  // ember: beam residual amber
  [0.24, 0.96, 0.78], // plasma: jade/mint fleck
  [0.38, 0.28, 0.22]  // debris: warm charred ember/ash mote (never bright white square)
]

const DEFAULT_GRAVITY = [9.8, -1.6, -0.4, 24.0]
const DEFAULT_DRAG = [1.4, 2.2, 2.6, 0.45]

function makeNoopComputeFx() {
  return {
    active: false,
    backend: 'webgl2',
    capacity: 0,
    activeLimit: 0,
    isAlive: false,
    liveUntilTime: 0,
    mesh: null,
    computeNode: null,
    buffers: null,
    get pendingSpawns() { return 0 },
    spawnBurst() { return 0 },
    update() {},
    setQuality() {},
    clear() {},
    dispose() {}
  }
}

/**
 * WebGPU Compute Shader (`TSL.Fn(...).compute(count)`) GPU particle system.
 * Updates thruster sparks, beam residual embers, plasma flecks, and demolition
 * micro-debris 100% on GPU storage buffers with zero CPU per-particle loops.
 *
 * Returns a zero-overhead no-op stub when running on WebGL2 so existing WebGL2
 * visuals and frame pacing remain untouched.
 */
export function createComputeFx(scene, opts = {}) {
  const webgpu = opts.renderer ? isWebGPURenderer(opts.renderer) : isActiveWebGPU()
  if (!webgpu) return makeNoopComputeFx()

  const { WebGPU, TSL } = requireTslRuntime()
  const {
    Fn, If, float, vec2, vec3, vec4, uniform, instancedArray, instanceIndex,
    mix, clamp, smoothstep, max, exp, dot, length, select, uv,
    cameraProjectionMatrix, cameraViewMatrix
  } = TSL

  const coarseMobile = Boolean(opts.coarseMobile)
  const capacity = Math.max(256, Math.min(65536, Math.floor(opts.capacity || (coarseMobile ? 2048 : 8192))))
  let activeLimit = opts.quality === 0 ? Math.floor(capacity * 0.25) : coarseMobile ? Math.min(capacity, 2048) : capacity
  let cursor = 0
  let pendingSpawns = 0
  let dirtyStart = capacity
  let dirtyEnd = 0
  let simTime = 0
  let liveUntilTime = 0
  let disposed = false

  // Contiguous GPU storage buffers (zero CPU copy-back during simulation).
  const posLifeBuf = instancedArray(capacity, 'vec4')
  const velKindBuf = instancedArray(capacity, 'vec4')
  const colSizeBuf = instancedArray(capacity, 'vec4')
  const metaBuf = instancedArray(capacity, 'vec4')

  const posLifeArr = posLifeBuf.value.array
  const velKindArr = velKindBuf.value.array
  const colSizeArr = colSizeBuf.value.array
  const metaArr = metaBuf.value.array

  const uDt = uniform(1 / 60)
  const uTime = uniform(0)
  const uActiveLimit = uniform(activeLimit, 'uint')

  // True WebGPU compute kernel: integrates every live particle strictly on GPU.
  const computeNode = Fn(() => {
    const idx = instanceIndex
    If(idx.lessThan(uActiveLimit), () => {
      const pL = posLifeBuf.element(idx).toVar()
      const life = pL.w
      If(life.greaterThan(0), () => {
        const vK = velKindBuf.element(idx).toVar()
        const meta = metaBuf.element(idx).toVar()
        const dt = uDt
        const drag = exp(meta.z.negate().mul(dt))
        const grav = meta.w
        const nextVel = vK.xyz.mul(drag).add(vec3(0, grav.negate().mul(dt), 0)).toVar()
        const nextPos = pL.xyz.add(nextVel.mul(dt)).toVar()

        // Ground bounce for sparks & demolition micro-debris (kind 0 or 3).
        const isSolid = vK.w.lessThan(0.5).or(vK.w.greaterThan(2.5))
        If(nextPos.y.lessThan(0.05).and(isSolid), () => {
          nextPos.y.assign(0.05)
          nextVel.y.assign(max(0, nextVel.y.negate().mul(0.38)))
          nextVel.x.mulAssign(0.72)
          nextVel.z.mulAssign(0.72)
        })

        const nextLife = max(0, life.sub(dt))
        posLifeBuf.element(idx).assign(vec4(nextPos, nextLife))
        velKindBuf.element(idx).assign(vec4(nextVel, vK.w))
      })
    })
  })().compute(capacity)

  // Instanced billboard mesh reading directly from GPU storage buffers via `instanceIndex`.
  const geo = new WebGPU.PlaneGeometry(1, 1)
  const mat = new WebGPU.NodeMaterial()
  mat.setValues({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: WebGPU.DoubleSide,
    blending: WebGPU.AdditiveBlending,
    toneMapped: false
  })

  const vCol = TSL.varyingProperty('vec4', 'vComputeCol')
  const vUv = TSL.varyingProperty('vec2', 'vComputeUv')
  const vKind = TSL.varyingProperty('float', 'vComputeKind')

  mat.vertexNode = Fn(() => {
    const pL = posLifeBuf.element(instanceIndex)
    const vK = velKindBuf.element(instanceIndex)
    const cS = colSizeBuf.element(instanceIndex)
    const meta = metaBuf.element(instanceIndex)
    const lifeFrac = clamp(pL.w.div(max(meta.x, 1e-4)), 0, 1)
    const alive = smoothstep(0, 0.08, lifeFrac)
    const size = cS.w.mul(mix(0.25, 1.0, lifeFrac)).mul(alive)

    const viewPos = cameraViewMatrix.mul(vec4(pL.xyz, 1))
    const q = uv().sub(0.5)
    const speed = length(vK.xyz)
    const stretch = select(vK.w.lessThan(0.5), float(1).add(clamp(speed.mul(0.06), 0, 3.2)), float(1))
    const billboard = viewPos.xyz.add(vec3(q.x.mul(size), q.y.mul(size).mul(stretch), 0))

    vCol.assign(vec4(cS.rgb, lifeFrac.mul(alive)))
    vUv.assign(uv())
    vKind.assign(vK.w)

    const dead = pL.w.lessThanEqual(0.0001)
    return select(dead, vec4(2, 2, 2, 1), cameraProjectionMatrix.mul(vec4(billboard, 1)))
  })()

  mat.fragmentNode = Fn(() => {
    const q = vUv.mul(2).sub(1)
    const r2 = dot(q, q)
    const isDebris = vKind.greaterThan(2.5)
    const softDisc = exp(r2.mul(-6.5)).mul(float(1).sub(smoothstep(0.65, 1.0, r2)))
    // Soft circular ember/ash mote strictly inside unit disc — never an additive square box.
    const debrisMote = exp(r2.mul(-9.5)).mul(float(1).sub(smoothstep(0.42, 0.88, r2)))
    const core = exp(r2.mul(-18.0))
    const shape = select(isDebris, debrisMote, softDisc)
    const glow = mix(vCol.rgb, vec3(1, 1, 1), core.mul(select(isDebris, float(0.08), float(0.7))))
    const alpha = clamp(shape.mul(vCol.a), 0, 1)
    return vec4(glow.mul(alpha.mul(select(isDebris, float(0.32), float(1.45)))), alpha)
  })()

  const mesh = new WebGPU.InstancedMesh(geo, mat, capacity)
  mesh.name = 'WebGPU Compute FX'
  mesh.frustumCulled = false
  mesh.renderOrder = 44
  mesh.visible = false
  mesh.userData.noReflection = true
  scene?.add?.(mesh)

  let prng = 0x51a7b3c9
  const rand = () => {
    prng = (Math.imul(prng, 1664525) + 1013904223) >>> 0
    return prng / 4294967296
  }

  function markRange(start, end) {
    if (start < dirtyStart) dirtyStart = start
    if (end > dirtyEnd) dirtyEnd = end
  }

  function uploadDirtyBuffers() {
    if (dirtyEnd <= dirtyStart) return
    const offset = dirtyStart * 4
    const count = (dirtyEnd - dirtyStart) * 4
    for (const buf of [posLifeBuf, velKindBuf, colSizeBuf, metaBuf]) {
      const attr = buf.value
      if (typeof attr.clearUpdateRanges === 'function') {
        attr.clearUpdateRanges()
        attr.addUpdateRange(offset, count)
      }
      attr.needsUpdate = true
    }
    dirtyStart = capacity
    dirtyEnd = 0
  }

  /**
   * Queues a burst into the ring slice (O(count) spawn writes only; zero per-frame sim loop).
   */
  function spawnBurst(x, y, z, vx = 0, vy = 0, vz = 0, count = 16, kind = PARTICLE_KIND.SPARK, colorRgb = null, size = 0.22) {
    if (disposed || activeLimit <= 0) return 0
    const n = Math.min(activeLimit, Math.max(0, Math.floor(count)))
    if (!n) return 0
    const k = Math.max(0, Math.min(3, kind | 0))
    const col = colorRgb || DEFAULT_COLORS[k]
    const grav = DEFAULT_GRAVITY[k]
    const drag = DEFAULT_DRAG[k]
    const baseSpeed = k === PARTICLE_KIND.DEBRIS ? 9.5 : k === PARTICLE_KIND.SPARK ? 14.0 : 5.5

    const start = cursor
    let maxLife = 0
    for (let i = 0; i < n; i++) {
      const slot = cursor % activeLimit
      cursor = (cursor + 1) % activeLimit
      const o = slot * 4
      const life = (k === PARTICLE_KIND.DEBRIS ? 1.25 : k === PARTICLE_KIND.SPARK ? 0.55 : 0.78) * (0.65 + 0.7 * rand())
      if (life > maxLife) maxLife = life
      const jx = (rand() - 0.5) * baseSpeed
      const jy = (rand() - 0.3) * baseSpeed
      const jz = (rand() - 0.5) * baseSpeed
      posLifeArr[o] = x; posLifeArr[o + 1] = y; posLifeArr[o + 2] = z; posLifeArr[o + 3] = life
      velKindArr[o] = vx + jx; velKindArr[o + 1] = vy + jy; velKindArr[o + 2] = vz + jz; velKindArr[o + 3] = k
      colSizeArr[o] = col[0]; colSizeArr[o + 1] = col[1]; colSizeArr[o + 2] = col[2]; colSizeArr[o + 3] = size * (0.7 + 0.65 * rand())
      metaArr[o] = life; metaArr[o + 1] = rand(); metaArr[o + 2] = drag; metaArr[o + 3] = grav
      markRange(slot, slot + 1)
    }
    if (cursor < start) {
      markRange(0, activeLimit)
    }
    if (maxLife > 0) {
      const expireAt = simTime + maxLife + 0.05
      if (expireAt > liveUntilTime) liveUntilTime = expireAt
      mesh.visible = activeLimit > 0
    }
    pendingSpawns += n
    return n
  }

  function update(renderer, dt = 1 / 60) {
    if (disposed) return
    const clampedDt = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60))
    const hasPending = pendingSpawns > 0 || dirtyEnd > dirtyStart
    // Zero-particle TBDR short-circuit: skip empty compute passes & degenerate
    // instanced draw calls whenever every spawned burst has expired.
    if (!hasPending && (activeLimit <= 0 || simTime >= liveUntilTime)) {
      if (mesh.visible) mesh.visible = false
      return
    }
    uDt.value = clampedDt
    simTime += clampedDt
    uTime.value = simTime
    uploadDirtyBuffers()
    pendingSpawns = 0
    mesh.visible = activeLimit > 0
    if (renderer && typeof renderer.compute === 'function') {
      renderer.compute(computeNode)
    }
    if (simTime >= liveUntilTime) {
      mesh.visible = false
    }
  }

  function setQuality(q, mobile = coarseMobile) {
    const level = Math.max(0, Math.min(2, Math.round(Number(q) || 0)))
    const cap = mobile ? Math.min(capacity, 2048) : capacity
    activeLimit = level === 0 ? Math.floor(cap * 0.25) : level === 1 ? Math.floor(cap * 0.6) : cap
    uActiveLimit.value = activeLimit
    mesh.count = activeLimit
    mesh.visible = activeLimit > 0 && (pendingSpawns > 0 || simTime < liveUntilTime)
  }

  function clear() {
    posLifeArr.fill(0)
    markRange(0, capacity)
    uploadDirtyBuffers()
    cursor = 0
    pendingSpawns = 0
    liveUntilTime = simTime
    mesh.visible = false
  }

  function dispose() {
    if (disposed) return
    disposed = true
    mesh.removeFromParent()
    mesh.dispose?.()
    geo.dispose()
    mat.dispose()
  }

  mesh.count = activeLimit
  return {
    active: true,
    backend: 'webgpu',
    capacity,
    get activeLimit() { return activeLimit },
    get pendingSpawns() { return pendingSpawns },
    get isAlive() { return activeLimit > 0 && (pendingSpawns > 0 || simTime < liveUntilTime) },
    get liveUntilTime() { return liveUntilTime },
    mesh,
    computeNode,
    buffers: { posLife: posLifeBuf, velKind: velKindBuf, colSize: colSizeBuf, meta: metaBuf },
    spawnBurst,
    update,
    setQuality,
    clear,
    dispose
  }
}

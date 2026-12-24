import {
  DepthTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, Plane, RenderTarget, UnsignedByteType,
  Vector2, Vector3, Vector4, WebGLRenderTarget, WebGPUCoordinateSystem,
} from 'three'

// A budgeted planar pass shared by the sea and the smaller deck puddles.
// Exclude consumers of the target itself, including any nested effect groups.
export function planarMirror(scene, renderer, level, reproject = false, pacer = null, options = null) {
  const coarseMobile = !!options?.coarseMobile
  const throttle = options?.throttle ?? null
  const desktopMaxEdge = Number.isFinite(options?.maxEdge) ? options.maxEdge : 640
  const mobileMaxEdge = Number.isFinite(options?.mobileMaxEdge) ? options.mobileMaxEdge : 352
  const minEdge = Number.isFinite(options?.minEdge) ? options.minEdge : 192
  const useMipmaps = reproject && (options?.generateMipmaps ?? !coarseMobile)
  const isWebGPU = !!renderer.backend?.isWebGPUBackend || renderer.isWebGPURenderer === true
  const hdr = renderer.extensions?.has ? renderer.extensions.has('EXT_color_buffer_float') : isWebGPU
  const targetOpts = {
    type: hdr ? HalfFloatType : UnsignedByteType, depthBuffer: true,
  }
  const target = isWebGPU ? new RenderTarget(2, 2, targetOpts) : new WebGLRenderTarget(2, 2, targetOpts)
  // A depth sample during reuse lets nearby hulls and the skyline move at
  // different rates. The deck pass does not need these extra attachments.
  // Skip expensive HalfFloat mip generation on coarse mobile GPUs by default.
  if (reproject) {
    target.depthTexture = new DepthTexture(2, 2)
    target.texture.generateMipmaps = useMipmaps
    target.texture.minFilter = useMipmaps ? LinearMipmapLinearFilter : LinearFilter
  }
  const delta = new Vector4(0,0,0,0), depthRow = new Vector4()
  const inverse = new Matrix4()
  target.texture.name = 'Harbour reflection ' + level
  const mirrored = new PerspectiveCamera()
  const matrix = new Matrix4(), size = new Vector2()
  const direction = new Vector3(), up = new Vector3(0, 1, 0), aim = new Vector3()
  const plane = new Plane(), clip = new Vector4(), corner = new Vector4()
  const hidden = [], simplified = [], pausedShadows = []
  const lastPosition = new Vector3(), lastDirection = new Vector3()
  let last = -Infinity, active = false, waitingForShadows = false
  let emaFrameMs = 16.6, cooldownUntil = -Infinity, resScale = coarseMobile ? 0.75 : 1.0
  let lastResizeAt = -Infinity, smoothFrames = 0, pressureFrames = 0
  let passes = 0, skips = 0, lastMaxAge = 0.031

  function prepare(camera) {
    mirrored.position.setFromMatrixPosition(camera.matrixWorld)
    mirrored.position.y = 2 * level - mirrored.position.y
    mirrored.up.setFromMatrixColumn(camera.matrixWorld, 1).reflect(up)
    aim.copy(direction).reflect(up).add(mirrored.position)
    mirrored.lookAt(aim)
    mirrored.far = camera.far
    mirrored.near = camera.near
    mirrored.layers.mask = camera.layers.mask
    mirrored.coordinateSystem = camera.coordinateSystem
    mirrored.updateMatrixWorld(true)
    const projection = mirrored.projectionMatrix.copy(camera.projectionMatrix)
    // Overscan keeps displaced normals away from the screen border.
    const p = projection.elements
    p[0] *= .85
    p[5] *= .85

    // Lengyel's oblique near plane removes geometry between the virtual camera
    // and the reflecting plane, including the underside of the shoreline.
    plane.set(up, -level + .03).applyMatrix4(mirrored.matrixWorldInverse)
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    corner.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
    const distance = clip.dot(corner)
    if (distance < .001) return false
    const webgpuDepth = isWebGPU || mirrored.coordinateSystem === WebGPUCoordinateSystem
    clip.multiplyScalar((webgpuDepth ? 1 : 2) / distance)
    p[2] = clip.x
    p[6] = clip.y
    p[10] = webgpuDepth ? clip.z : clip.z + 1
    p[14] = clip.w
    mirrored.projectionMatrixInverse.copy(projection).invert()
    if (webgpuDepth) {
      // WebGPU clips z to [0, 1] and stores NDC y=+1 at RenderTarget v=0.
      matrix.set(.5, 0, 0, .5, 0, -.5, 0, .5, 0, 0, 1, 0, 0, 0, 0, 1)
        .multiply(projection).multiply(mirrored.matrixWorldInverse)
    } else {
      matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1)
        .multiply(projection).multiply(mirrored.matrixWorldInverse)
    }
    return true
  }

  function walkVisible(node) {
    if (!node.visible) return
    if (node.userData.noReflection) {
      node.visible = false
      hidden.push(node)
      return
    }
    const noReflChildren = node.userData.noReflectionChildren
    if (noReflChildren && noReflChildren.length) {
      for (let i = 0; i < noReflChildren.length; i++) {
        const c = noReflChildren[i]
        if (c && c.visible) {
          c.visible = false
          hidden.push(c)
        }
      }
    }
    if (node.isMesh && node.userData.reflectionGeometry &&
        (node.geometry.index?.count ?? Infinity) > (node.userData.reflectionGeometry.index?.count ?? 0)) {
      // The full pilot has hundreds of thousands of triangles. Reuse the
      // matching pose with the distant index buffer at reflection resolution.
      simplified.push(node, node.geometry)
      node.geometry = node.userData.reflectionGeometry
    } else if (node.isLight && node.castShadow && node.shadow) {
      if (!node.shadow.map) {
        // On a cold start a sampler2DShadow cannot read the default fallback
        // texture. Let the primary render allocate the first depth map.
        waitingForShadows = true
      } else if (node.shadow.autoUpdate || node.shadow.needsUpdate) {
        pausedShadows.push(node.shadow, node.shadow.autoUpdate, node.shadow.needsUpdate)
        node.shadow.autoUpdate = false
        node.shadow.needsUpdate = false
      }
    }
    const children = node.children
    if (!children) return
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (!child.isBone) walkVisible(child)
    }
  }

  function draw() {
    const previous = renderer.getRenderTarget()
    const face = renderer.getActiveCubeFace?.() ?? 0
    const mip = renderer.getActiveMipmapLevel?.() ?? 0
    const xr = renderer.xr?.enabled ?? false
    const shadows = renderer.shadowMap
    const autoUpdate = shadows.autoUpdate, needsUpdate = shadows.needsUpdate
    try {
      waitingForShadows = false
      walkVisible(scene)
      if (shadows.enabled && waitingForShadows) return false
      if (renderer.xr) renderer.xr.enabled = false
      shadows.autoUpdate = false
      shadows.needsUpdate = false
      if (reproject && useMipmaps) {
        // Avoid mip-pyramid blit cost on pressure frames (stale mips stay valid).
        target.texture.generateMipmaps = emaFrameMs < 26
      }
      renderer.setRenderTarget(target)
      renderer.state?.buffers?.depth?.setMask?.(true)
      if (!renderer.autoClear) renderer.clear()
      renderer.render(scene, mirrored)
      return true
    } finally {
      if (renderer.xr) renderer.xr.enabled = xr
      shadows.autoUpdate = autoUpdate
      shadows.needsUpdate = needsUpdate
      renderer.setRenderTarget(previous, face, mip)
      for (const node of hidden) node.visible = true
      hidden.length = 0
      for (let i=0; i<simplified.length; i+=2) simplified[i].geometry = simplified[i+1]
      simplified.length = 0
      for (let i=0; i<pausedShadows.length; i+=3) {
        pausedShadows[i].autoUpdate = pausedShadows[i+1]
        pausedShadows[i].needsUpdate = pausedShadows[i+2]
      }
      pausedShadows.length = 0
    }
  }

  function sampleBudget(frameMs, t) {
    const raw = Number.isFinite(frameMs) && frameMs > 0
      ? frameMs
      : (Number.isFinite(pacer?.prevFrameMs) && pacer.prevFrameMs > 0 ? pacer.prevFrameMs : 0)
    if (raw > 0) {
      const clamped = raw > 250 ? 250 : raw
      emaFrameMs += (clamped - emaFrameMs) * 0.16
      const spikeThreshold = coarseMobile ? 36 : 42
      const slowThreshold = coarseMobile ? 20 : 22
      const severeThreshold = coarseMobile ? 26 : 30
      if (raw >= spikeThreshold) {
        cooldownUntil = t + (coarseMobile ? 0.22 : 0.14)
        pressureFrames += 2
        smoothFrames = 0
      } else if (emaFrameMs >= severeThreshold) {
        pressureFrames++
        smoothFrames = 0
      } else if (emaFrameMs >= slowThreshold) {
        smoothFrames = 0
      } else {
        if (pressureFrames > 0) pressureFrames--
        smoothFrames++
      }
      const minScale = coarseMobile ? 0.5 : 0.65
      const ceiling = coarseMobile ? 0.85 : 1.0
      if (pressureFrames >= 4 && resScale > minScale && t - lastResizeAt >= 1.2) {
        resScale = Math.max(minScale, Math.round((resScale - 0.15) * 100) / 100)
        lastResizeAt = t
        pressureFrames = 0
      } else if (smoothFrames >= 90 && resScale < ceiling && t - lastResizeAt >= 2.5) {
        resScale = Math.min(ceiling, Math.round((resScale + 0.1) * 100) / 100)
        lastResizeAt = t
        smoothFrames = 0
      }
    }
  }

  function ensureSize(quality, maxEdgeOverride = 0) {
    renderer.getDrawingBufferSize(size)
    // Snap sizes so dynamic resolution does not thrash framebuffer allocations.
    const baseEdge = maxEdgeOverride > 0
      ? maxEdgeOverride
      : (quality > 1 ? (coarseMobile ? mobileMaxEdge : desktopMaxEdge) : mobileMaxEdge)
    const maxEdge = maxEdgeOverride > 0
      ? maxEdgeOverride
      : Math.max(minEdge, Math.round((baseEdge * resScale) / 16) * 16)
    const ratio = Math.max(.25, Math.min(4, size.x / Math.max(1, size.y)))
    const width = Math.max(16, Math.round(maxEdge * Math.min(1, ratio) / 16) * 16)
    const height = Math.max(16, Math.round(maxEdge * Math.min(1, 1 / ratio) / 16) * 16)
    if (target.width !== width || target.height !== height) target.setSize(width, height)
  }

  function warmSize(quality) {
    if (!quality) return
    ensureSize(quality)
    renderer.initRenderTarget?.(target)
  }

  function reprojectFromLast(camera) {
    if (active && reproject) {
      // Translation in the previous reflected camera's clip space.
      aim.setFromMatrixPosition(camera.matrixWorld)
      delta.set(lastPosition.x - aim.x, aim.y - lastPosition.y, lastPosition.z - aim.z, 0).applyMatrix4(matrix)
    }
  }

  function update(t, camera, quality, frameMs) {
    if (scene?.userData) scene.userData.mirrorBusyFrame = false
    delta.set(0, 0, 0, 0)
    if (!quality) {
      active = false
      return
    }
    sampleBudget(frameMs, t)
    camera.getWorldDirection(direction)
    if (camera.matrixWorld.elements[13] <= level + .05 ||
        direction.y > Math.sin((camera.fov * Math.PI / 360) + .12)) {
      active = false
      return
    }
    const ext = throttle?.decide?.(quality, t * 1000) ?? null
    const inCooldown = active && (t < cooldownUntil || (ext && !ext.allow))
    let maxAge = ext ? ext.maxAge : (quality > 1 ? .031 : .095)
    if (!ext) {
      if (emaFrameMs >= (coarseMobile ? 26 : 30)) maxAge = quality > 1 ? .115 : .165
      else if (emaFrameMs >= (coarseMobile ? 20 : 22) || coarseMobile) maxAge = quality > 1 ? .064 : .12
    }
    lastMaxAge = maxAge
    const distSq = aim.setFromMatrixPosition(camera.matrixWorld).distanceToSquared(lastPosition)
    const dirDot = lastDirection.dot(direction)
    const effectiveMaxAge = (!ext && distSq < 0.01 && dirDot > 0.9998) ? Math.max(maxAge, 0.25) : maxAge
    const crowdHeavy = !coarseMobile && (scene?.userData?.crowdPilots ?? 0) > 18
    const maxDistSq = crowdHeavy ? 625 : (quality > 1 ? 9 : 16)
    const sweepHold = crowdHeavy ? .45 : .026
    const shadowCollision = crowdHeavy && active && Boolean(scene?.userData?.shadowBusyFrame)
    // During continuous 120Hz camera sweeps over Victoria Harbour (dirDot in 0.96..0.992),
    // pace reflection refreshes and depth-reproject intermediate 8.33ms VSyncs while
    // still updating immediately on instant camera cuts (distSq >= maxDistSq or >16 deg).
    const recent = active && t >= last && distSq < maxDistSq && (
      (t - last < (crowdHeavy ? Math.max(effectiveMaxAge, .45) : effectiveMaxAge) && dirDot > .992) ||
      (reproject && t - last < sweepHold && dirDot > .90)
    )
    if (inCooldown || recent || shadowCollision || (pacer && !pacer.claimMirrorSlot())) {
      skips++
      reprojectFromLast(camera)
      return
    }
    active = false
    if (!prepare(camera)) return
    ensureSize(quality, ext?.maxEdge || 0)
    if (reproject) {
      const e = inverse.copy(matrix).invert().elements
      depthRow.set(e[3], e[7], e[11], e[15])
    }
    active = draw()
    if (active) {
      passes++
      if (scene?.userData) scene.userData.mirrorBusyFrame = true
    }
    lastPosition.setFromMatrixPosition(camera.matrixWorld)
    lastDirection.copy(direction)
    last = t
  }

  function recover() {
    active = false
    waitingForShadows = false
    last = -Infinity
    cooldownUntil = -Infinity
    emaFrameMs = 16.6
    resScale = coarseMobile ? 0.75 : 1.0
    lastResizeAt = -Infinity
    smoothFrames = 0
    pressureFrames = 0
    lastPosition.set(0, 0, 0)
    lastDirection.set(0, 0, 0)
    delta.set(0, 0, 0, 0)
    target.dispose()
  }

  return {
    matrix, delta, depthRow, depth: target.depthTexture, texture: target.texture, target, warmSize,
    get active() { return active },
    get stats() { return { level, width: target.width, height: target.height, resScale, emaFrameMs, maxAge: lastMaxAge, passes, skips } },
    update, recover,
    dispose() { active = false; target.dispose() },
  }
}

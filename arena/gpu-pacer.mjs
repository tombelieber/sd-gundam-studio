// Coordinates off-screen boot warmup, alternating planar reflections, and
// frame-paced texture uploads so big GPU work never bursts in a single frame.
import { Vector4 } from 'three'

const EVENT_NONE = 0

function collectTextures(value, out, seen) {
  if (!value || typeof value !== 'object' || seen.has(value)) return
  if (value.isTexture) {
    seen.add(value)
    if (value.image && !value.isRenderTargetTexture) out.add(value)
    return
  }
  seen.add(value)
  if (value.isMaterial) {
    for (const key in value) {
      const prop = value[key]
      if (prop?.isTexture && prop.image && !prop.isRenderTargetTexture) out.add(prop)
    }
    if (value.uniforms) collectTextures(value.uniforms, out, seen)
    return
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) collectTextures(value[i], out, seen)
    return
  }
  for (const key in value) {
    const entry = value[key]
    if (entry && typeof entry === 'object' && 'value' in entry && entry.value?.isTexture) {
      const tex = entry.value
      if (tex.image && !tex.isRenderTargetTexture) out.add(tex)
    }
  }
}

export function createGpuPacer(renderer, profiler = null) {
  const queue = []
  let frameIndex = 0
  let slotClaimedFrame = -1
  let lastUploadFrame = -10
  let prevFrameMs = 16.6
  let readyCallback = null
  let readyAtFrame = -1

  function beginFrame(frameMs = 16.6) {
    frameIndex++
    prevFrameMs = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : 16.6
    if (readyCallback && frameIndex >= readyAtFrame) {
      const fn = readyCallback
      readyCallback = null
      try { fn() } catch { /* Allow remaining uploads to continue. */ }
    }
  }

  function claimMirrorSlot() {
    if (slotClaimedFrame === frameIndex) return false
    if (prevFrameMs > 28 && frameIndex > 2) return false
    slotClaimedFrame = frameIndex
    return true
  }

  function enqueueTexture(texture, eventCode = EVENT_NONE, eventArg = 0, onUploaded = null) {
    if (!texture || !renderer?.initTexture) {
      onUploaded?.()
      return false
    }
    queue.push({ texture, eventCode, eventArg, onUploaded })
    return true
  }

  function noteEvent(code, arg = 0) {
    profiler?.noteEvent?.(code, arg)
  }

  function pumpUploads(isMenu = false) {
    if (!renderer?.initTexture || readyCallback) return false
    if (queue.length === 0) return false
    if (renderer.getContext?.().isContextLost?.()) return false
    if (slotClaimedFrame === frameIndex) return false
    const cooldown = isMenu ? 2 : 4
    if (frameIndex - lastUploadFrame < cooldown) return false
    if (!isMenu && prevFrameMs > 30 && frameIndex - lastUploadFrame < 12) return false
    if (!isMenu && prevFrameMs > 24 && frameIndex - lastUploadFrame < 8) return false

    while (queue.length) {
      const job = queue.shift()
      const tex = job.texture
      if (!tex || !tex.image) {
        job.onUploaded?.()
        continue
      }
      slotClaimedFrame = frameIndex
      lastUploadFrame = frameIndex
      if (job.eventCode) profiler?.noteEvent?.(job.eventCode, job.eventArg)
      renderer.initTexture(tex)
      if (job.onUploaded) {
        readyCallback = job.onUploaded
        readyAtFrame = frameIndex + 1
      }
      return true
    }
    return false
  }

  function renderScissorWarmup(scene, camera, frameBuffer, saved) {
    const prevTarget = renderer.getRenderTarget?.() ?? null
    const face = renderer.getActiveCubeFace?.() ?? 0
    const mip = renderer.getActiveMipmapLevel?.() ?? 0
    const clear = renderer.autoClear
    const scissorEnabled = renderer.getScissorTest?.() ?? false
    const scissor = scissorEnabled && renderer.getScissor ? renderer.getScissor(new Vector4()) : null
    const prevShadowNeedsUpdate = renderer.shadowMap ? renderer.shadowMap.needsUpdate : false
    try {
      renderer.autoClear = false
      renderer.setRenderTarget?.(frameBuffer ?? null)
      renderer.setScissor?.(0, 0, 0, 0)
      renderer.setScissorTest?.(true)
      if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true
      renderer.render(scene, camera)
    } finally {
      for (let i = 0; i < saved.length; i++) saved[i].frustumCulled = true
      if (renderer.shadowMap) renderer.shadowMap.needsUpdate = prevShadowNeedsUpdate
      renderer.setScissorTest?.(scissorEnabled)
      if (scissor) renderer.setScissor?.(scissor)
      renderer.setRenderTarget?.(prevTarget, face, mip)
      renderer.autoClear = clear
      renderer.info?.reset?.()
    }
  }

  function warmBoot(scene, camera, frameBuffer, mirrorTargets = []) {
    if (!renderer || !scene || !camera) return
    for (let i = 0; i < mirrorTargets.length; i++) {
      const target = mirrorTargets[i]
      if (target && renderer.initRenderTarget) {
        try { renderer.initRenderTarget(target) } catch {}
      }
    }
    const textures = new Set()
    const seen = new Set()
    const saved = []
    scene.traverse(node => {
      if (node.visible && node.material) collectTextures(node.material, textures, seen)
      if ((node.isMesh || node.isPoints || node.isLine) && node.frustumCulled) {
        saved.push(node)
        node.frustumCulled = false
      }
    })
    if (scene.environment?.isTexture && scene.environment.image && !scene.environment.isRenderTargetTexture) {
      textures.add(scene.environment)
    }
    if (renderer.initTexture) {
      for (const tex of textures) {
        try { renderer.initTexture(tex) } catch {}
      }
    }
    renderScissorWarmup(scene, camera, frameBuffer, saved)
  }

  async function warmBootAsync(scene, camera, frameBuffer, mirrorTargets = [], { yieldFn = null, batchSize = 3, isLost = null } = {}) {
    if (!renderer || !scene || !camera || isLost?.()) return
    let initializedTarget = false
    for (let i = 0; i < mirrorTargets.length; i++) {
      if (isLost?.()) return
      const target = mirrorTargets[i]
      if (target && renderer.initRenderTarget) {
        initializedTarget = true
        try { renderer.initRenderTarget(target) } catch {}
      }
    }
    if (initializedTarget && yieldFn) await yieldFn()
    if (isLost?.()) return
    const textures = new Set()
    const seen = new Set()
    const saved = []
    scene.traverse(node => {
      if (node.visible && node.material) collectTextures(node.material, textures, seen)
      if ((node.isMesh || node.isPoints || node.isLine) && node.frustumCulled) {
        saved.push(node)
        node.frustumCulled = false
      }
    })
    if (scene.environment?.isTexture && scene.environment.image && !scene.environment.isRenderTargetTexture) {
      textures.add(scene.environment)
    }
    const list = [...textures]
    const chunk = Math.max(1, Math.round(batchSize) || 3)
    if (renderer.initTexture) {
      for (let i = 0; i < list.length; i += chunk) {
        if (isLost?.()) {
          for (let j = 0; j < saved.length; j++) saved[j].frustumCulled = true
          return
        }
        const end = Math.min(list.length, i + chunk)
        for (let j = i; j < end; j++) {
          try { renderer.initTexture(list[j]) } catch {}
        }
        if (yieldFn) await yieldFn()
      }
    }
    if (isLost?.()) {
      for (let j = 0; j < saved.length; j++) saved[j].frustumCulled = true
      return
    }
    renderScissorWarmup(scene, camera, frameBuffer, saved)
  }

  return {
    beginFrame,
    claimMirrorSlot,
    enqueueTexture,
    noteEvent,
    pumpUploads,
    warmBoot,
    warmBootAsync,
    pendingCount: () => queue.length + (readyCallback ? 1 : 0)
  }
}

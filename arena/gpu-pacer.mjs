// Coordinates off-screen boot warmup, alternating planar reflections, and
// frame-paced texture uploads so big GPU work never bursts in a single frame.
import { Vector4 } from 'three'

const EVENT_NONE = 0
const DRS_RING_CAP = 32
const DRS_RING_MASK = DRS_RING_CAP - 1
const HZ_BUCKETS = [60, 90, 120, 144, 165, 240]

function clampBucketHz(maxHz) {
  let best = HZ_BUCKETS[0]
  for (let i = 0; i < HZ_BUCKETS.length; i++) {
    if (HZ_BUCKETS[i] <= maxHz) best = HZ_BUCKETS[i]
  }
  return maxHz < HZ_BUCKETS[0] ? maxHz : best
}

function stepDownBucketHz(currentHz) {
  let prev = HZ_BUCKETS[0]
  for (let i = 0; i < HZ_BUCKETS.length; i++) {
    if (HZ_BUCKETS[i] < currentHz) prev = HZ_BUCKETS[i]
    else break
  }
  return prev
}

function classifyRefreshBucket(frameMs, maxHz) {
  let candidate = 60
  if (frameMs < 5.1) candidate = 240
  else if (frameMs < 6.5) candidate = 165
  else if (frameMs < 7.6) candidate = 144
  else if (frameMs < 9.7) candidate = 120
  else if (frameMs < 13.8) candidate = 90
  return candidate > maxHz ? clampBucketHz(maxHz) : candidate
}

// Zero-allocation hysteresis-guarded dynamic resolution scaler.
// Uses a power-of-two Float32 ring + insertion-sorted P90 scratch buffer + EMA
// with separate downscale/upscale deadbands and cooldowns so frame targets
// (60/90/120/144/165/240Hz) stay smooth on desktop and flagship mobile without
// oscillating or reallocating render targets. Thermal step-downs always reduce
// renderScale to near minScale BEFORE stepping down the refresh-rate tier.
export function createDrsController({
  coarseMobile = false,
  minScale = coarseMobile ? 0.78 : 0.75,
  maxScale = 1.0,
  stepDown = 0.08,
  stepUp = 0.06,
  downCooldownMs = coarseMobile ? 2000 : 1000,
  upCooldownMs = coarseMobile ? 5500 : 3000,
  tierDownCooldownMs = 1500,
  tierUpCooldownMs = 4000,
  minDownSamples = coarseMobile ? 28 : 20,
  minUpSamples = 60,
  tierStreakSamples = 24,
  emaAlpha = 0.14,
  targetHz = 0,
  maxTargetHz = 240,
  minPixelRatio = coarseMobile ? 1.0 : 0.85,
  maxPixelRatio = coarseMobile ? 1.75 : 2.0,
} = {}) {
  const ring = new Float32Array(DRS_RING_CAP)
  const scratch = new Float32Array(DRS_RING_CAP)
  const fixedHz = targetHz > 0 ? targetHz : 0
  let hzCap = fixedHz || (maxTargetHz > 0 ? maxTargetHz : 240)
  let head = 0
  let count = 0
  let emaMs = 0
  let scale = maxScale
  let enabled = true
  let elapsedMs = 0
  let lastChangeMs = -Infinity
  let lastTierChangeMs = -Infinity
  let samplesSinceChange = 0
  let detectedHz = fixedHz || Math.min(60, hzCap)
  let targetMs = 1000 / detectedHz
  let upTierStreak = 0
  let upTierCandidate = 0
  let slowTierStreak = 0
  let vsync30Streak = 0
  let lastP90Ms = 0

  function reset(nextScale = maxScale) {
    head = 0
    count = 0
    emaMs = 0
    scale = nextScale < minScale ? minScale : nextScale > maxScale ? maxScale : nextScale
    elapsedMs = 0
    lastChangeMs = -Infinity
    lastTierChangeMs = -Infinity
    samplesSinceChange = 0
    upTierStreak = 0
    upTierCandidate = 0
    slowTierStreak = 0
    vsync30Streak = 0
    lastP90Ms = 0
    if (!fixedHz) {
      detectedHz = Math.min(60, hzCap)
      targetMs = 1000 / detectedHz
    }
  }

  function setMaxTargetHz(nextHz) {
    if (fixedHz) return false
    const cap = Number.isFinite(nextHz) && nextHz > 0 ? nextHz : 240
    const prevCap = hzCap
    hzCap = cap
    upTierStreak = 0
    upTierCandidate = 0
    slowTierStreak = 0
    lastTierChangeMs = -Infinity
    if (detectedHz > hzCap) {
      detectedHz = clampBucketHz(hzCap)
      targetMs = 1000 / detectedHz
      return true
    }
    return prevCap !== hzCap
  }

  function sortRing() {
    const n = count
    for (let i = 0; i < n; i++) scratch[i] = ring[i]
    for (let i = 1; i < n; i++) {
      const v = scratch[i]
      let j = i - 1
      while (j >= 0 && scratch[j] > v) {
        scratch[j + 1] = scratch[j]
        j--
      }
      scratch[j + 1] = v
    }
    return n
  }

  function sample(frameMs, hidden = false) {
    if (!enabled || hidden || !(frameMs > 0) || frameMs > 180) return false
    ring[head] = frameMs
    head = (head + 1) & DRS_RING_MASK
    if (count < DRS_RING_CAP) count++
    emaMs = emaMs === 0 ? frameMs : emaMs + (frameMs - emaMs) * emaAlpha
    elapsedMs += frameMs
    samplesSinceChange++

    if (!fixedHz) {
      const in30Band = frameMs >= 29.5 && frameMs <= 43.5
      vsync30Streak = in30Band ? Math.min(32, vsync30Streak + 1) : 0
      const canPromote = scale >= maxScale - 0.02
      const candidateHz = classifyRefreshBucket(frameMs, hzCap)
      const promoCooldown = detectedHz < HZ_BUCKETS[0] ? 1000 : tierUpCooldownMs
      if (canPromote && candidateHz > detectedHz && frameMs < 24) {
        if (lastTierChangeMs === -Infinity || elapsedMs - lastTierChangeMs >= promoCooldown) {
          if (upTierCandidate === 0 || candidateHz < upTierCandidate) upTierCandidate = candidateHz
          upTierStreak++
          if (upTierStreak >= tierStreakSamples) {
            detectedHz = upTierCandidate
            targetMs = 1000 / detectedHz
            lastTierChangeMs = elapsedMs
            upTierStreak = 0
            upTierCandidate = 0
            slowTierStreak = 0
          }
        }
      } else {
        upTierStreak = 0
        upTierCandidate = 0
      }

      // Thermal-aware tier step-down: ONLY drop Hz tier after renderScale has
      // already stepped down to near minScale and frame times stay over budget.
      if (detectedHz > HZ_BUCKETS[0] && scale <= minScale + 0.02 && frameMs > targetMs * 1.15) {
        slowTierStreak++
        if (
          slowTierStreak >= tierStreakSamples &&
          (lastTierChangeMs === -Infinity || elapsedMs - lastTierChangeMs >= tierDownCooldownMs)
        ) {
          const nextHz = stepDownBucketHz(detectedHz)
          if (nextHz < detectedHz) {
            detectedHz = nextHz
            targetMs = 1000 / detectedHz
            lastTierChangeMs = elapsedMs
            slowTierStreak = 0
            upTierStreak = 0
            upTierCandidate = 0
          }
        }
      } else {
        slowTierStreak = 0
      }
    }

    if (count < 16) return false
    const n = sortRing()
    const p10Ms = scratch[Math.min(n - 1, Math.floor((n - 1) * 0.1))]
    const p50Ms = scratch[Math.min(n - 1, Math.floor((n - 1) * 0.5))]
    const p90Ms = scratch[Math.min(n - 1, Math.floor((n - 1) * 0.9))]
    lastP90Ms = p90Ms

    // OS 30Hz VSync cap (iOS Low Power Mode on 60Hz or 120Hz ProMotion where occasional
    // 5x8.33ms = 41.7ms ticks occur): median ~33.3ms is a display cap, not fillrate pressure.
    if (!fixedHz && vsync30Streak >= 16 && p10Ms >= 29.5 && p50Ms >= 30.5 && p50Ms <= 37.5 && p90Ms <= 43.5) {
      if (detectedHz !== 30) {
        detectedHz = 30
        targetMs = 1000 / 30
        lastTierChangeMs = elapsedMs
        slowTierStreak = 0
        upTierStreak = 0
        upTierCandidate = 0
      }
      if (scale < maxScale) {
        scale = maxScale
        lastChangeMs = elapsedMs
        samplesSinceChange = 0
        return true
      }
      return false
    }

    const sinceChangeMs = elapsedMs - lastChangeMs

    if (
      scale > minScale &&
      samplesSinceChange >= minDownSamples &&
      sinceChangeMs >= downCooldownMs &&
      emaMs > targetMs * 1.18 &&
      p90Ms > targetMs * 1.25
    ) {
      const next = Math.max(minScale, Math.round((scale - stepDown) * 100) / 100)
      if (next !== scale) {
        scale = next
        lastChangeMs = elapsedMs
        samplesSinceChange = 0
        return true
      }
    }

    if (
      scale < maxScale &&
      samplesSinceChange >= minUpSamples &&
      sinceChangeMs >= upCooldownMs &&
      emaMs < targetMs * 0.90 &&
      p90Ms < targetMs * 0.98
    ) {
      const next = Math.min(maxScale, Math.round((scale + stepUp) * 100) / 100)
      if (next !== scale) {
        scale = next
        lastChangeMs = elapsedMs
        samplesSinceChange = 0
        return true
      }
    }
    return false
  }

  function applyBudget(basePixelRatio) {
    const capped = basePixelRatio > maxPixelRatio ? maxPixelRatio : basePixelRatio
    if (!enabled) return capped
    const floor = capped < minPixelRatio ? capped : minPixelRatio
    const scaled = capped * scale
    return scaled < floor ? floor : scaled
  }

  function setEnabled(next) {
    const flag = !!next
    if (flag === enabled) return
    enabled = flag
    reset(maxScale)
  }

  return {
    sample,
    reset,
    applyBudget,
    setEnabled,
    setMaxTargetHz,
    get scale() { return scale },
    get enabled() { return enabled },
    get targetHz() { return detectedHz },
    get maxTargetHz() { return hzCap },
    get targetMs() { return targetMs },
    get emaMs() { return emaMs },
    get p90Ms() { return lastP90Ms },
  }
}

function hasLiveImage(tex) {
  return Boolean(tex?.image && !tex.image._released) || Boolean(tex?.isCompressedTexture && tex.mipmaps?.length > 0)
}

function collectTextures(value, out, seen) {
  if (!value || typeof value !== 'object' || seen.has(value)) return
  if (value.isTexture) {
    seen.add(value)
    if (hasLiveImage(value) && !value.isRenderTargetTexture) out.add(value)
    return
  }
  seen.add(value)
  if (value.isMaterial) {
    for (const key in value) {
      const prop = value[key]
      if (prop?.isTexture && hasLiveImage(prop) && !prop.isRenderTargetTexture) out.add(prop)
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
      if (hasLiveImage(tex) && !tex.isRenderTargetTexture) out.add(tex)
    }
  }
}

export function createGpuPacer(renderer, profiler = null) {
  const queue = []
  const disposeQueue = []
  let frameIndex = 0
  let slotClaimedFrame = -1
  let shadowUpdatedFrame = -1
  let prevShadowFrame = -10
  let consecutiveShadows = 0
  let lastMirrorFrame = -10
  let lastUploadFrame = -10
  let prevFrameMs = 16.6
  let readyCallback = null
  let readyAtFrame = -1
  const savedScissor = new Vector4()

  function beginFrame(frameMs = 16.6) {
    frameIndex++
    prevFrameMs = Number.isFinite(frameMs) && frameMs > 0 ? frameMs : 16.6
    if (readyCallback && frameIndex >= readyAtFrame) {
      const fn = readyCallback
      readyCallback = null
      try { fn() } catch { /* Allow remaining uploads to continue. */ }
    }
  }

  function markShadowUpdate() {
    if (shadowUpdatedFrame !== frameIndex) {
      consecutiveShadows = (prevShadowFrame === frameIndex - 1) ? consecutiveShadows + 1 : 1
      prevShadowFrame = frameIndex
      shadowUpdatedFrame = frameIndex
    }
  }

  function claimMirrorSlot() {
    if (slotClaimedFrame === frameIndex) return false
    // Never stack planar-mirror onto an alternating directional shadow-map frame
    // (consecutiveShadows <= 1); when shadows update on consecutive frames, allow
    // 2 of every 3 frames so reflections never starve.
    if (shadowUpdatedFrame === frameIndex && frameIndex > 2) {
      if (consecutiveShadows <= 1) {
        if (frameIndex - lastMirrorFrame < 4) return false
      } else if (consecutiveShadows % 3 === 1) {
        return false
      }
    }
    if (prevFrameMs > 28 && frameIndex > 2) return false
    // Yield 1 mirror frame when a district/texture upload has been queued for >= 6
    // frames with no upload in >= 6 frames so continuous mirror rendering cannot starve uploads.
    if (
      queue.length > 0 &&
      frameIndex - lastUploadFrame >= 6 &&
      frameIndex - (queue[0]?.enqueuedFrame ?? frameIndex) >= 6
    ) {
      return false
    }
    slotClaimedFrame = frameIndex
    lastMirrorFrame = frameIndex
    return true
  }

  function enqueueDispose(disposeFn, eventCode = 12, eventArg = 0) {
    if (typeof disposeFn !== 'function') return false
    disposeQueue.push({ disposeFn, eventCode, eventArg })
    return true
  }

  function enqueueTexture(texture, eventCode = EVENT_NONE, eventArg = 0, onUploaded = null, onFailed = null) {
    if (!texture || !renderer?.initTexture) {
      onUploaded?.()
      return false
    }
    if (eventCode !== EVENT_NONE) {
      for (let i = queue.length - 1; i >= 0; i--) {
        const prev = queue[i]
        if (prev.eventCode === eventCode && prev.eventArg === eventArg) {
          queue.splice(i, 1)
          if (prev.texture && prev.texture !== texture) prev.texture.dispose?.()
        }
      }
    }
    queue.push({ texture, eventCode, eventArg, onUploaded, onFailed, enqueuedFrame: frameIndex })
    return true
  }

  function noteEvent(code, arg = 0) {
    profiler?.noteEvent?.(code, arg)
  }

  function pumpUploads(isMenu = false) {
    if (renderer.getContext?.()?.isContextLost?.()) return false
    if (slotClaimedFrame === frameIndex) return false
    const shadowBusy = shadowUpdatedFrame === frameIndex || (!renderer.isWebGPURenderer && renderer.shadowMap?.needsUpdate)
    // Drain at most 1 deferred GPU texture/geometry disposal on an unclaimed, non-shadow
    // frame when no texture upload is waiting so district eviction / quality step-down
    // never stalls the Dawn/Metal command queue synchronously.
    if ((queue.length === 0 || !renderer?.initTexture) && !readyCallback && disposeQueue.length > 0) {
      if (!isMenu && (shadowBusy || prevFrameMs >= 20)) return false
      const job = disposeQueue.shift()
      if (job) {
        slotClaimedFrame = frameIndex
        if (job.eventCode) profiler?.noteEvent?.(job.eventCode, job.eventArg)
        try { job.disposeFn() } catch {}
        return true
      }
    }
    if (!renderer?.initTexture || readyCallback) return false
    if (queue.length === 0) return false
    const oldest = queue[0]
    const waitedFrames = frameIndex - (oldest?.enqueuedFrame ?? frameIndex)
    const sinceLast = frameIndex - lastUploadFrame
    // Strictly gate mid-flight texture uploads: max 1 upload per 4 frames when
    // previous frame < 20ms, avoiding shadow & mirror collisions, with bounded
    // starvation escapes:
    //  1) Continuous q=2 moving shadows: after >=12 queued frames & >=8 frames since
    //     last upload at <24ms (WebGPU or non-shadowMap.needsUpdate), allow 1 upload
    //     so fast flight never deadlocks district streaming.
    //  2) Steady 40-50 FPS mobile (20-31ms): after >=12 queued & >=12 since last,
    //     allow 1 upload without ever piling onto >=32ms hitch frames.
    if (!isMenu && shadowBusy) {
      const canEscapeShadow = (renderer.isWebGPURenderer || !renderer.shadowMap?.needsUpdate) &&
        prevFrameMs < 24 &&
        waitedFrames >= 12 &&
        sinceLast >= 8
      if (!canEscapeShadow) return false
    }
    const cooldown = isMenu ? 2 : 4
    if (sinceLast < cooldown) return false
    if (!isMenu && prevFrameMs >= 20) {
      if (!(prevFrameMs < 32 && waitedFrames >= 12 && sinceLast >= 12)) return false
    }

    while (queue.length) {
      const job = queue.shift()
      const tex = job.texture
      if (!tex) continue
      if (!hasLiveImage(tex)) {
        if (tex.userData?._uploaded) job.onUploaded?.()
        continue
      }
      slotClaimedFrame = frameIndex
      lastUploadFrame = frameIndex
      if (job.eventCode) profiler?.noteEvent?.(job.eventCode, job.eventArg)
      try {
        renderer.initTexture(tex)
      } catch (err) {
        console.warn('gpu-pacer: texture upload failed; skipping onUploaded', err)
        try { job.onFailed?.() } catch {}
        return false
      }
      if (!tex.userData) tex.userData = {}
      tex.userData._uploaded = true
      if (job.onUploaded) {
        readyCallback = job.onUploaded
        readyAtFrame = frameIndex + 1
      }
      return true
    }
    return false
  }

  function renderScissorWarmup(scene, camera, frameBuffer, saved) {
    if (renderer.getContext?.().isContextLost?.()) {
      for (let i = 0; i < saved.length; i++) saved[i].frustumCulled = true
      return
    }
    const prevTarget = renderer.getRenderTarget?.() ?? null
    const face = renderer.getActiveCubeFace?.() ?? 0
    const mip = renderer.getActiveMipmapLevel?.() ?? 0
    const clear = renderer.autoClear
    const scissorEnabled = renderer.getScissorTest?.() ?? false
    const scissor = scissorEnabled && renderer.getScissor ? renderer.getScissor(savedScissor) : null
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
    if (chunk === 1 && yieldFn) {
      await yieldFn()
      if (isLost?.()) {
        for (let j = 0; j < saved.length; j++) saved[j].frustumCulled = true
        return
      }
    }
    renderScissorWarmup(scene, camera, frameBuffer, saved)
  }

  return {
    beginFrame,
    markShadowUpdate,
    claimMirrorSlot,
    enqueueTexture,
    enqueueDispose,
    noteEvent,
    pumpUploads,
    warmBoot,
    warmBootAsync,
    pendingCount: () => queue.length + disposeQueue.length + (readyCallback ? 1 : 0),
    get prevFrameMs() { return prevFrameMs }
  }
}

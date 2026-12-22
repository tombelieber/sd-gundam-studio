import { housing } from './audio-housing.mjs'
import { softStop } from './audio-headroom.mjs'
import { canopy, reflections, weapons } from './audio-reflections.mjs'
import { groundAt, nearby } from './map.mjs'
import { surfaceAt } from './destruction.mjs'
import { atmosphere } from './audio-wind.mjs'
import { patchNames, sampleRate, synthCached } from './audio-patches.mjs'
import { room } from './audio-room.mjs'
import { fadePreview } from './shot-sound.mjs'

const unit = x => Math.min(1, Math.max(0, x))
const follow = (param, target, now, tau = .054) => param.setTargetAtTime(target, now, tau)

function channel(context, destination, volume) {
  const gain = context.createGain()
  gain.gain.value = volume
  gain.connect(destination)
  return gain
}

// Reuse the physics grid. At roof height the wall returns fade away, and
// the open water bed only follows the player out over the harbour.
export function spaceAt(me, damageChunks) {
  if (!me) return {walls: .12, water: .46}
  let walls = 0
  for (const box of nearby(me.x, me.z, 17)) {
    const dx = Math.max(0, Math.abs(box.x - me.x) - box.w / 2)
    const dz = Math.max(0, Math.abs(box.z - me.z) - box.d / 2)
    const proximity = unit(1 - Math.hypot(dx, dz) / 17)
    if (!proximity || box.h <= me.y - 1) continue
    const x = me.x + Math.sign(box.x - me.x) * dx
    const z = me.z + Math.sign(box.z - me.z) * dz
    const roof = damageChunks?.length ? surfaceAt(box, x, z, .18, damageChunks, me.y, 3.2) : box.h
    walls += proximity * unit((roof - me.y + 1) / 7) * .54
    if (walls >= 1) break
  }
  const ground = groundAt(me.x, me.z)
  return {walls: unit(walls), water: ground < -2 ? 1 : ground === 0 ? .42 : 0}
}

// A fixed voice budget leaves space for HUD cues and the local pilot even
// when all other players trigger salvos during the same simulation step.
export function mixer(context) {
  const master = channel(context, context.destination, 0)
  const compressor = context.createDynamicsCompressor()
  compressor.threshold.value = -11
  compressor.knee.value = 9
  compressor.ratio.value = 4
  compressor.attack.value = .007
  compressor.release.value = .15
  const clip = softStop(context, master)
  compressor.connect(clip)
  const pilot = context.createGain()
  const world = context.createGain()
  const surface = context.createGain()
  const damp = canopy(context, world, pilot, surface, compressor)
  const returns = reflections(context, world)
  const dry = channel(context, clip, 1.12)
  const distant = context.createBiquadFilter()
  distant.frequency.value = 2650
  distant.connect(world)
  // A threat reaches the canopy even during our own confirmation. Keep
  // the direction of the arrival intact when focus() ducks the wider world.
  const near = context.createBiquadFilter()
  near.frequency.value = 4250
  near.Q.value = .64
  near.connect(surface)
  const diffuse = room(context, [pilot, surface], world)
  const air = atmosphere(context, world)
  let cabin = false, axis, idle = false
  let space = spaceAt(null), sampleSpaceAt = -1
  let scopeOsc = null, scopeFilter = null, scopeGain = null
  function ensureScopeHum() {
    if (scopeOsc) return true
    try {
      const osc = context.createOscillator()
      const filter = context.createBiquadFilter()
      const gain = context.createGain()
      osc.type = 'triangle'
      osc.frequency.value = 185
      filter.type = 'bandpass'
      filter.frequency.value = 620
      filter.Q.value = 2.4
      gain.gain.value = 0
      osc.connect(filter)
      filter.connect(gain)
      gain.connect(pilot)
      osc.start()
      scopeOsc = osc
      scopeFilter = filter
      scopeGain = gain
      return true
    } catch {
      return false
    }
  }
  function scopeHum(active, charge = 0) {
    const now = context.currentTime
    if (!active) {
      if (scopeGain) follow(scopeGain.gain, 0, now, .025)
      return
    }
    if (!ensureScopeHum()) return
    const c = unit(charge)
    // Smooth OW-style rising harmonic charge hum; settles softly once at 100%.
    const freq = 185 + c * 455
    const filterFreq = 520 + c * 1750
    const level = c >= 0.995 ? 0.036 : 0.028 + c * 0.068
    follow(scopeOsc.frequency, freq, now, .035)
    follow(scopeFilter.frequency, filterFreq, now, .04)
    follow(scopeGain.gain, level, now, .03)
  }

  // Dry contacts share only the final soft limiter, so distant explosions
  // cannot compress a hit. A finishing blow holds space across its two beats.
  let release = -1, focusLevel = 0
  function focus(at, level) {
    if (at < release && level <= focusLevel) return
    focusLevel = level
    const hold = level === 3 ? .21 : level === 2 ? .064 : .044
    release = Math.max(release, at + hold)
    for (const bus of [world, pilot]) {
      const floor = bus === world
        ? (level === 3 ? .16 : level === 2 ? .44 : .62)
        : (level === 3 ? .61 : level === 2 ? .89 : .94)
      bus.gain.cancelScheduledValues(at)
      follow(bus.gain, floor, at, .004)
      follow(bus.gain, 1, release, level === 3 ? .12 : level === 2 ? .068 : .048)
    }
  }
  const samples = new Map(), mounts = new Map()
  // Start warming the two large discharges during their charge window.
  // No synthesis on the hot path once a buffer is in the bank.
  function mounted(name, buffer) {
    if (!buffer) return null
    if (!mounts.has(name)) mounts.set(name, housing(context, name, buffer.getChannelData(0), sampleRate) || buffer)
    return mounts.get(name)
  }
  const validPatches = new Set(patchNames)
  function sample(name) {
    if (!validPatches.has(name)) return null
    if (!samples.has(name)) {
      const sound = synthCached(name)
      const buffer = context.createBuffer(1, sound.length, sampleRate)
      buffer.copyToChannel(sound, 0)
      samples.set(name, buffer)
    }
    return samples.get(name)
  }
  const mountedGuns = ['rails', 'linked']
  const early = ['shot', 'draw', 'rails', 'linked', 'sniperShot', 'core', 'burst', 'sniperCrit', 'hit', 'kill', 'down']
  const order = [...early, ...patchNames.filter(name => !early.includes(name))]
  let warm = 0
  function makePanner() {
    if (typeof context.createPanner === 'function') {
      const node = context.createPanner()
      node.panningModel = 'HRTF'
      node.distanceModel = 'linear'
      node.refDistance = 1
      node.maxDistance = 1000
      node.rolloffFactor = 0
      return { node, hrtf: true }
    }
    return { node: context.createStereoPanner(), hrtf: false }
  }
  function setSlotPan(slot, pan, onset, rampTo, rampEnd) {
    if (slot.hrtf) {
      const angle = Math.max(-1, Math.min(1, pan)) * (Math.PI / 2)
      const px = Math.sin(angle) * 3, pz = -Math.cos(angle) * 3
      const xParam = slot.pan.positionX, zParam = slot.pan.positionZ
      if (xParam && zParam) {
        xParam.cancelScheduledValues?.(onset)
        zParam.cancelScheduledValues?.(onset)
        xParam.setValueAtTime(px, onset)
        zParam.setValueAtTime(pz, onset)
        if (rampTo !== undefined && rampEnd !== undefined) {
          const endAngle = Math.max(-1, Math.min(1, rampTo)) * (Math.PI / 2)
          xParam.linearRampToValueAtTime(Math.sin(endAngle) * 3, rampEnd)
          zParam.linearRampToValueAtTime(-Math.cos(endAngle) * 3, rampEnd)
        }
        return
      }
      slot.pan.setPosition?.(px, 0, pz)
      return
    }
    slot.pan.pan.cancelScheduledValues?.(onset)
    slot.pan.pan.setValueAtTime(pan, onset)
    if (rampTo !== undefined && rampEnd !== undefined) {
      slot.pan.pan.linearRampToValueAtTime(rampTo, rampEnd)
    }
  }
  function pool(count, bus) {
    return Array.from({length:count}, () => {
      const { node: pan, hrtf } = makePanner()
      const gain = channel(context, bus, 0)
      pan.connect(gain)
      return {pan, hrtf, gain, end: -1, start: -1, level: 0}
    })
  }
  const field = pool(12, distant)
  const killBurst = pool(3, dry)
  const voices = {
    result: pool(1, compressor), ui: pool(4, compressor),
    pilot: pool(11, pilot), field, incoming: [...pool(5, near), ...field],
    charge: pool(1, pilot), collapse: pool(4, world),
    hurt: pool(5, dry),
    contact: pool(5, dry), finish: pool(3, dry), surface: pool(6, surface)
  }
  function play(name, gain, pan = 0, pitch = 1, lane = 'ui', delay = 0, hidden = false, preview) {
    const now = context.currentTime
    const volley = name === 'shot' || name === 'repeater' || name === 'repeatLeft'
    if (lane === 'pilot' && volley) {
      for (const prior of voices.pilot) {
        if (prior.volley && prior.end > now) follow(prior.gain.gain, gain * .28, now, .057)
      }
    }
    // Route local incoming damage crunch & shield clang to the uncompressed, un-ducked
    // dry bus so taking hits always cuts unmistakably above the pilot's own gunfire.
    const isHurtDry = lane === 'hurt' || (lane === 'pilot' && (name === 'hit' || name === 'coreHit' || name === 'deflect'))
    const effectiveLane = isHurtDry ? 'hurt' : lane
    const lanePool = voices[effectiveLane]
    let slot = lanePool.find(s => s.end <= now)
    // Preempt the quietest / oldest active voice when a louder sound arrives on a full pool.
    if (!slot && (effectiveLane === 'collapse' || effectiveLane === 'surface' || effectiveLane === 'field' || effectiveLane === 'pilot' || effectiveLane === 'hurt')) {
      let victim = null, victimScore = Infinity
      for (const candidate of lanePool) {
        if (candidate.preview != null) continue
        const remaining = Math.max(0, candidate.end - now)
        const score = (candidate.level || 0) * (1 + remaining)
        if (score < victimScore) { victimScore = score; victim = candidate }
      }
      if (victim && (effectiveLane === 'hurt' || gain > victim.level + .01 || (effectiveLane === 'collapse' && now - victim.start > .25))) {
        try { victim.source?.stop?.(now) } catch {}
        victim.source = null
        slot = victim
      }
    }
    if (!slot) return false
    {
      const src = context.createBufferSource()
      src.onended = () => src.disconnect()
      const buffer = sample(name)
      const localMount = lane === 'pilot' && mountedGuns.includes(name)
      src.buffer = localMount ? mounted(name, buffer) : buffer
      if (!src.buffer) return false
      src.playbackRate.value = pitch
      if (hidden && !slot.cover) {
        slot.cover = context.createBiquadFilter()
        slot.cover.frequency.value = 770
        slot.cover.Q.value = .56
        slot.cover.connect(slot.pan)
      }
      src.connect(hidden ? slot.cover : slot.pan)
      slot.preview = preview
      slot.source = preview || lane === 'charge' || lane === 'collapse' ? src : null
      slot.gain.gain.cancelScheduledValues(now)
      const gun = lane === 'pilot' && weapons.has(name)
      const swing = lane === 'pilot' && (name === 'slash' || name === 'backhand' || name === 'scythe')
      const onset = now + delay
      const approach = lane === 'incoming' && weapons.has(name)
      const attack = approach ? Math.min(gain * 2.32, .18 + gain * .64)
        : gun ? gain * 1.26 : swing ? gain * 1.16 : gain
      slot.gain.gain.setValueAtTime(attack, now)
      if (gun) follow(slot.gain.gain, gain, onset + .039, .024)
      else if (swing) follow(slot.gain.gain, gain, onset + .034, .022)
      if (approach) {
        // A single additional impulse for at most 160 ms per free voice.
        // Route through occlusion filter when the incoming shot is behind cover.
        const front = context.createBufferSource()
        front.onended = () => front.disconnect()
        front.buffer = sample('airfoil')
        front.connect(hidden && slot.cover ? slot.cover : slot.pan)
        front.start(onset)
        follow(slot.gain.gain, gain, onset + .084, .033)
      }
      slot.volley = volley
      slot.level = gain
      slot.start = onset
      if (lane === 'pilot' && (swing || name === 'remoteGun' || slot.volley)) {
        const angle = name === 'remoteGun' ? -.57 : -pan * (swing ? 1.6 : .43)
        setSlotPan(slot, pan, onset, angle, onset + .173)
        if (slot.hrtf) {
          const endAngle = (name === 'remoteGun' ? .49 : 0) * (Math.PI / 2)
          slot.pan.positionX?.linearRampToValueAtTime(Math.sin(endAngle) * 3, onset + .432)
          slot.pan.positionZ?.linearRampToValueAtTime(-Math.cos(endAngle) * 3, onset + .432)
        } else {
          slot.pan.pan.linearRampToValueAtTime(name === 'remoteGun' ? .49 : 0, onset + .432)
        }
      } else {
        setSlotPan(slot, pan, onset)
      }
      let duration = src.buffer.duration / pitch
      // Leave the full tails on incoming shots and cockpit events. A soft
      // release on incidental field sounds keeps successive attacks distinct.
      if (lane === 'field' && name !== 'thunder' && name !== 'sniperShot') {
        const tail = name === 'kill' || name === 'burst' || name === 'core' ? .56 : .235
        if (duration > tail) {
          duration = tail
          follow(slot.gain.gain, 0, onset + duration - .071, .012)
        }
      }
      slot.end = onset + duration + .004
      if (lane === 'contact' || lane === 'finish') {
        focus(onset, lane === 'finish' ? 3 : name === 'deflect' ? 1 : 2)
      } else if (isHurtDry && name !== 'deflect') {
        focus(onset, name === 'coreHit' ? 2 : 1)
      }
      src.start(onset, 0, duration * pitch)
      if (gun) returns.fire(name, buffer, onset, pitch, gain, preview)
      if (lane === 'charge' && (name === 'prime5' || name === 'prime7')) {
        const next = name === 'prime5' ? 'linked' : 'rails'
        if (!mounts.has(next)) queueMicrotask(() => {
          if (context.state !== 'closed') mounted(next, sample(next))
        })
      }
      return true
    }
  }
  // Layer prewarmed multi-stage sub-bass reactor detonation (`kill` patch) directly
  // onto the uncompressed dry bus for local player kills without consuming finish slots.
  function killDetonation(gain, pan = 0, pitch = 1, delay = 0) {
    const now = context.currentTime
    let slot = killBurst.find(s => s.end <= now)
    if (!slot) {
      let oldest = killBurst[0]
      for (let i = 1; i < killBurst.length; i++) {
        if (killBurst[i].start < oldest.start) oldest = killBurst[i]
      }
      try { oldest.source?.stop?.(now) } catch {}
      oldest.source = null
      slot = oldest
    }
    const buffer = sample('kill')
    if (!buffer) return false
    const src = context.createBufferSource()
    src.onended = () => src.disconnect()
    src.buffer = buffer
    src.playbackRate.value = pitch
    src.connect(slot.pan)
    slot.source = src
    const onset = now + delay
    slot.gain.gain.cancelScheduledValues(now)
    slot.gain.gain.setValueAtTime(gain, now)
    slot.level = gain
    slot.start = onset
    setSlotPan(slot, pan, onset)
    const duration = buffer.duration / pitch
    slot.end = onset + duration + .004
    src.start(onset, 0, duration * pitch)
    return true
  }
  return {
    play,
    killDetonation,
    listener(me, camera, damageChunks, inside) {
      cabin = !!inside && !!me?.hp
      axis = camera?.matrixWorld?.elements
      damp(cabin)
      returns.listen(me, camera, damageChunks)
    },
    stopPreview(seq) {
      const now = context.currentTime
      for (const voice of voices.pilot) fadePreview(voice, voice.gain.gain, now, seq)
      returns.stopPreview(now, seq)
    },
    stopCharge() {
      scopeHum(false, 0)
      const slot = voices.charge[0], now = context.currentTime
      if (slot.end <= now) return
      follow(slot.gain.gain, 0, now, .003)
      slot.end = now + .016
      slot.source.stop(slot.end)
    },
    scopeHum,
    setIdle(nextIdle) {
      const flag = !!nextIdle
      if (idle === flag) return
      idle = flag
      const at = context.currentTime
      if (idle) {
        scopeHum(false, 0)
        diffuse(at, 0)
        air(at, null, 0, null, space, null, false, axis)
      }
    },
    volume(level) { follow(master.gain, level, context.currentTime, .017) },
    ambience(me, t, weather, pass, damageChunks) {
      if (idle) return
      const at = context.currentTime
      if (at >= sampleSpaceAt) {
        sampleSpaceAt = at + .15
        space = spaceAt(me, damageChunks)
        diffuse(at, space.walls)
      }
      air(at, me, t, weather, space, pass, cabin, axis)
    },
    warmup() {
      if (warm < order.length) sample(order[warm++])
      else {
        for (const name of mountedGuns) {
          if (!mounts.has(name)) {
            mounted(name, sample(name))
            break
          }
        }
      }
      return warm < order.length || mounts.size < mountedGuns.length
    }
  }
}

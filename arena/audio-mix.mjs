import { softStop } from './audio-headroom.mjs'
import { canopy, reflections, weapons } from './audio-reflections.mjs'
import { groundAt, nearby } from './map.mjs'
import { surfaceAt } from './destruction.mjs'
import { airflow, patchNames, sampleRate, synth } from './audio-patches.mjs'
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

// One continuous wind field filtered into turbine, spray, surf and rain.
// The pressure wave follows acceleration; the engine pitch trails the jet.
function atmosphere(context, master) {
  const bed = channel(context, master, 0)
  const left = airflow(0)
  const data = context.createBuffer(2, left.length, sampleRate)
  data.copyToChannel(left, 0)
  data.copyToChannel(airflow(1), 1)
  const stream = context.createBufferSource()
  stream.buffer = data
  stream.loop = true
  stream.start()
  const azimuth = context.createStereoPanner()
  azimuth.connect(bed)
  function band(type, q, bus = bed) {
    const gain = channel(context, bus, 0)
    const filter = context.createBiquadFilter()
    filter.type = type
    filter.Q.value = q
    stream.connect(filter).connect(gain)
    return (at, hz, volume) => {
      follow(filter.frequency, hz, at)
      follow(gain.gain, volume, at)
    }
  }
  const wind = band('bandpass', .6, azimuth)
  const rain = band('bandpass', .85)
  const sea = band('lowpass', .64)
  const jet = band('bandpass', .89)
  const traffic = context.createStereoPanner()
  traffic.connect(bed)
  const wake = band('bandpass', 1.4, traffic)
  function turbine(bus = bed) {
    const gain = channel(context, bus, 0)
    const oscillator = context.createOscillator()
    oscillator.connect(gain)
    oscillator.start()
    return (at, hz, volume) => {
      follow(oscillator.frequency, hz, at, .105)
      follow(gain.gain, volume, at, .08)
    }
  }
  const rotor = turbine(), coil = turbine(), stator = turbine(), passing = turbine(traffic)
  let previous = 0
  return (at, me, t, weather, space, pass) => {
    const living = !!me?.hp
    const speed = living ? Math.hypot(me.vx, me.vy, me.vz) : 0
    const motion = unit(speed / 66)
    const pressure = unit(Math.max(0, speed - previous) / 23)
    previous = speed
    const wet = weather?.rain ?? 0
    const breeze = unit(Math.hypot(weather?.windX ?? 0, weather?.windZ ?? 0) / 16)
    const rush = unit(breeze * .5 + motion)
    const cross = Math.cos(me?.yaw ?? 0) * ((weather?.windX ?? 0) - (me?.vx ?? 0)) +
      Math.sin(me?.yaw ?? 0) * ((weather?.windZ ?? 0) - (me?.vz ?? 0))
    const boost = living && me.dashing ? 1 : 0
    const lift = living ? unit(Math.abs(me.vy) / 17) : 0
    const power = unit(.58 * motion + .41 * boost + .5 * lift)
    const wave = .61 + .24 * Math.sin(t * .8) + .13 * Math.sin(t * 1.39)
    const drift = .9 + .085 * Math.sin(t * 2.22) + .08 * Math.sin(t * 4.01)
    const shore = unit(1 - ((me?.y ?? 1) + 3) / 36) * space.water
    const spray = me && me.y < -1.05 ? motion * space.water : 0
    follow(bed.gain, living ? 1 : .42, at, .145)
    follow(azimuth.pan, Math.tanh(cross / 21) * .6, at, .1)
    follow(stream.playbackRate, .76 + rush * .33 + .06 * wave, at, .21)
    rotor(at, 51 + 37 * power + 3 * drift, living ? (.009 + .05 * power) * drift : 0)
    coil(at, 135 + 233 * power + 9 * drift, living ? (.004 + .018 * power) * drift : 0)
    stator(at, 414 + 490 * power + 18 * drift, living ? .008 * power * drift : 0)
    wind(at, 290 + 910 * rush, (.012 + .081 * rush + .108 * pressure) * drift * (1 - .34 * space.walls))
    rain(at, 4060 - 1370 * wet, (.044 * wet + .034 * spray) * (.81 + .29 * wave))
    sea(at, 240 + 300 * wave, .108 * shore * wave + .093 * spray)
    jet(at, 115 + 175 * power, living ? (.028 + .262 * power + .102 * pressure) * drift : 0)
    follow(traffic.pan, (pass?.pan ?? 0) * .74, at, .036)
    wake(at, 790 * (pass?.pitch ?? 1), (pass?.gain ?? 0) * .23)
    passing(at, 361 * (pass?.pitch ?? 1), (pass?.gain ?? 0) * .051)
  }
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
  let space = spaceAt(null), sampleSpaceAt = -1

  // Dry contacts share only the final soft limiter, so distant explosions
  // cannot compress a hit. A finishing blow holds space across its two beats.
  let release = -1
  function focus(at, final) {
    if (at < release && !final) return
    release = at + (final ? .21 : .064)
    for (const bus of [world, pilot]) {
      const floor = bus === world ? (final ? .16 : .44) : (final ? .61 : .89)
      bus.gain.cancelScheduledValues(at)
      follow(bus.gain, floor, at, .004)
      follow(bus.gain, 1, release, final ? .12 : .068)
    }
  }
  const samples = new Map()
  function sample(name) {
    if (!samples.has(name)) {
      const sound = synth(name)
      const buffer = context.createBuffer(1, sound.length, sampleRate)
      buffer.copyToChannel(sound, 0)
      samples.set(name, buffer)
    }
    return samples.get(name)
  }
  let warm = 0
  function pool(count, bus) {
    return Array.from({length:count}, () => {
      const pan = context.createStereoPanner()
      const gain = channel(context, bus, 0)
      pan.connect(gain)
      return {pan, gain, end: -1}
    })
  }
  const field = pool(12, distant)
  const voices = {
    result: pool(1, compressor), ui: pool(4, compressor),
    pilot: pool(11, pilot), field, incoming: [...pool(5, near), ...field],
    charge: pool(1, pilot),
    contact: pool(5, dry), finish: pool(3, dry), surface: pool(6, surface)
  }
  function play(name, gain, pan = 0, pitch = 1, lane = 'ui', delay = 0, hidden = false, preview) {
    const now = context.currentTime
    const continuing = name === 'repeater' || name === 'repeatLeft'
    if (lane === 'pilot' && continuing) {
      for (const prior of voices.pilot) {
        if (prior.volley && prior.end > now) follow(prior.gain.gain, gain * .28, now, .057)
      }
    }
    for (const slot of voices[lane]) {
      if (slot.end > now) continue
      const src = context.createBufferSource()
      src.buffer = sample(name)
      src.playbackRate.value = pitch
      if (hidden && !slot.cover) {
        slot.cover = context.createBiquadFilter()
        slot.cover.frequency.value = 770
        slot.cover.Q.value = .56
        slot.cover.connect(slot.pan)
      }
      src.connect(hidden ? slot.cover : slot.pan)
      slot.preview = preview
      slot.source = preview || lane === 'charge' ? src : null
      slot.gain.gain.cancelScheduledValues(now)
      const gun = lane === 'pilot' && weapons.has(name)
      const onset = context.currentTime + delay
      const approach = lane === 'incoming' && weapons.has(name)
      const attack = approach ? Math.min(gain * 2.32, .18 + gain * .64) : gun ? gain * 1.26 : gain
      slot.gain.gain.setValueAtTime(attack, now)
      if (gun) follow(slot.gain.gain, gain, now + .039, .024)
      if (approach) {
        // A single additional impulse for at most 160 ms per free voice.
        const front = context.createBufferSource()
        front.buffer = sample('airfoil')
        front.connect(slot.pan)
        front.start(onset)
        follow(slot.gain.gain, gain, onset + .084, .033)
      }
      slot.volley = name === 'shot' || continuing
      slot.pan.pan.cancelScheduledValues(now)
      slot.pan.pan.setValueAtTime(pan, onset)
      if (lane === 'pilot' && (name === 'slash' || name === 'remoteGun' || slot.volley)) {
        const angle = name === 'remoteGun' ? -.57 : -pan * (name === 'slash' ? 1.6 : .43)
        slot.pan.pan.linearRampToValueAtTime(angle, onset + .173)
        slot.pan.pan.linearRampToValueAtTime(name === 'remoteGun' ? .49 : 0, onset + .432)
      }
      let duration = src.buffer.duration / pitch
      // Leave the full tails on incoming shots and cockpit events. A soft
      // release on incidental field sounds keeps successive attacks distinct.
      if (lane === 'field' && name !== 'thunder') {
        const tail = name === 'kill' || name === 'burst' ? .56 : .235
        if (duration > tail) {
          duration = tail
          follow(slot.gain.gain, 0, onset + duration - .071, .012)
        }
      }
      slot.end = onset + duration + .004
      if (lane === 'contact' || lane === 'finish') focus(now, lane === 'finish')
      src.start(onset, 0, duration * pitch)
      if (gun) returns.fire(name, src.buffer, onset, pitch, gain, preview)
      return true
    }
    return false
  }
  return {
    play,
    listener(me, camera, damageChunks, inside) {
      damp(!!inside && !!me?.hp)
      returns.listen(me, camera, damageChunks)
    },
    stopPreview(seq) {
      const now = context.currentTime
      for (const voice of voices.pilot) fadePreview(voice, voice.gain.gain, now, seq)
      returns.stopPreview(now, seq)
    },
    stopCharge() {
      const slot = voices.charge[0], now = context.currentTime
      if (slot.end <= now) return
      follow(slot.gain.gain, 0, now, .003)
      slot.end = now + .016
      slot.source.stop(slot.end)
    },
    volume(level) { follow(master.gain, level, context.currentTime, .017) },
    ambience(me, t, weather, pass, damageChunks) {
      const at = context.currentTime
      if (at >= sampleSpaceAt) {
        sampleSpaceAt = at + .15
        space = spaceAt(me, damageChunks)
        diffuse(at, space.walls)
      }
      air(at, me, t, weather, space, pass)
    },
    warmup() {
      if (warm < patchNames.length) sample(patchNames[warm++])
      return warm < patchNames.length
    }
  }
}

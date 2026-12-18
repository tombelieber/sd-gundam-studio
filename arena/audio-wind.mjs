import { airflow, sampleRate } from './audio-patches.mjs'
import { seaLevel, waveHeight } from './water-height.mjs'
import { groundAt } from './map.mjs'

const unit = x => Math.min(1, Math.max(0, x))
const follow = (param, target, now, tau = .054) => param.setTargetAtTime(target, now, tau)

// Project the change in world velocity onto the listener's right axis.
// A camera pan or a nose tracking a stationary target is silent. A sustained
// curve has load even when the speed and heading-relative slip are constant.
export function airLoad() {
  let id, last, vx, vz, speed
  const state = {bank:0, brake:0, thrust:0}
  return (me, t, rightX, rightZ) => {
    const dt = t - last
    const v = me?.hp ? Math.hypot(me.vx, me.vy, me.vz) : 0
    const dv = v - speed
    if (!me?.hp || me.id !== id || !(dt > .001 && dt < .15)) {
      state.bank = state.brake = state.thrust = 0
    } else {
      const alpha = 1 - Math.exp(-dt * 19)
      const across = (me.vx - vx) * rightX + (me.vz - vz) * rightZ
      const bank = Math.tanh(across / (.001 + 72 * dt)) * unit(v / 24)
      state.bank += alpha * (bank - state.bank)
      state.brake += alpha * (unit(-dv / (dt * 112)) * unit(speed / 24) - state.brake)
      state.thrust += alpha * (unit(dv / (dt * 121)) - state.thrust)
    }
    id = me?.hp ? me.id : undefined
    last = t
    vx = me?.vx ?? 0
    vz = me?.vz ?? 0
    speed = v
    return state
  }
}

// Wake height follows the actual surface including the wind-driven crests.
// The wider rotor wash precedes droplet impacts on very low runs.
export function surfaceWash(me, t, weather, motion) {
  if (!me?.hp || !motion || me.y >= seaLevel + 10 || groundAt(me.x, me.z) >= -2) return 0
  const surface = Number.isFinite(weather?.windX + weather?.windZ + weather?.rain)
    ? waveHeight(me.x, me.z, t, weather) : seaLevel
  const contact = unit(1 - (me.y - surface) / 10)
  return contact * contact * motion
}

export function atmosphere(context, master) {
  function gain(bus) {
    const node = context.createGain()
    node.gain.value = 0
    node.connect(bus)
    return node
  }
  const bed = gain(master)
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
    const level = gain(bus)
    const filter = context.createBiquadFilter()
    filter.type = type
    filter.Q.value = q
    stream.connect(filter).connect(level)
    return (at, hz, volume) => {
      follow(filter.frequency, hz, at)
      follow(level.gain, volume, at)
    }
  }
  const wind = band('bandpass', .79, azimuth)
  const rain = band('bandpass', .85)
  const sea = band('lowpass', .64)
  const jet = band('bandpass', 1.12)
  const traffic = context.createStereoPanner()
  traffic.connect(bed)
  const wake = band('bandpass', 1.4, traffic)
  function turbine(bus = bed) {
    const level = gain(bus)
    const oscillator = context.createOscillator()
    oscillator.connect(level)
    oscillator.start()
    return (at, hz, volume) => {
      follow(oscillator.frequency, hz, at, .105)
      follow(level.gain, volume, at, .08)
    }
  }
  const rotor = turbine(), coil = turbine(), stator = turbine(), passing = turbine(traffic)
  const crest = band('bandpass', .9)
  const load = airLoad()
  function update(at, me, t, weather, space, pass, inside, axis) {
    const living = !!me?.hp
    const speed = living ? Math.hypot(me.vx, me.vy, me.vz) : 0
    const motion = unit(speed / 66)
    const ax = axis?.[0] ?? Math.cos(me?.yaw ?? 0)
    const az = axis?.[2] ?? Math.sin(me?.yaw ?? 0)
    const {bank, brake, thrust} = load(me, t, ax, az)
    const cant = Math.abs(bank)
    const wet = weather?.rain ?? 0
    const breeze = unit(Math.hypot(weather?.windX ?? 0, weather?.windZ ?? 0) / 16)
    const rush = unit(breeze * .5 + motion)
    const cross = ax * ((me?.vx ?? 0) - (weather?.windX ?? 0)) +
      az * ((me?.vz ?? 0) - (weather?.windZ ?? 0))
    const boost = living && me.dashing ? unit(speed / 17) : 0
    const lift = living ? unit(Math.abs(me.vy) / 17) : 0
    const power = unit(.58 * motion + .41 * boost + .5 * lift)
    const wave = .61 + .24 * Math.sin(t * .8) + .13 * Math.sin(t * 1.39)
    const drift = .9 + .085 * Math.sin(t * 2.22) + .08 * Math.sin(t * 4.01)
    const shore = unit(1 - ((me?.y ?? 1) - seaLevel) / 36) * space.water
    const skim = surfaceWash(me, t, weather, motion)
    const foam = skim * (.90 + .108 * Math.sin((me?.z ?? 0) * .137 + 2.2 * t) +
      .074 * Math.sin((me?.x ?? 0) * .33 - 1.4 * t))
    const strain = Math.sin(17.3 * t) * .039 + Math.cos(27.3 * t) * .056
    const force = cant * (.84 + strain) + .5 * brake + .42 * thrust
    follow(bed.gain, living ? 1 : .42, at, .145)
    follow(azimuth.pan, Math.tanh(.46 * cross / 21 + 1.25 * bank) * .81, at, .042)
    follow(stream.playbackRate, .76 + rush * .33 + .06 * wave + .07 * force, at, .21)
    const shaft = 51 + 38 * power + 3 * drift + force * 5
    rotor(at, shaft, living ? (.009 + .049 * power) * (.6 + .4 * drift) : 0)
    coil(at, 135 + 69 * power + 9 * drift + 23 * force, living ? (.004 + .016 * power) * drift : 0)
    stator(at, 414 + 251 * power + 18 * drift + 170 * force, living ? .005 * power * drift : 0)
    wind(at, 290 + 655 * rush + 193 * force,
      (.012 + .063 * rush + .062 * force + .043 * brake) * drift * (1 - .34 * space.walls))
    rain(at, 4060 - 1370 * wet, (.044 * wet + .019 * foam) * (.81 + .29 * wave))
    sea(at, 240 + 300 * wave, .108 * shore * wave + .05 * skim)
    jet(at, 115 + 109 * power + 34 * thrust + 92 * brake, living ?
      (.028 + .267 * power + (.069 + (inside ? .055 : .015)) * force) * (.64 + .36 * drift) : 0)
    crest(at, 578 + 512 * foam, .066 * foam)
    follow(traffic.pan, (pass?.pan ?? 0) * .74, at, .036)
    wake(at, 790 * (pass?.pitch ?? 1), (pass?.gain ?? 0) * .23)
    passing(at, 361 * (pass?.pitch ?? 1), (pass?.gain ?? 0) * .051)
  }
  return update
}

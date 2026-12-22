import { canopySeal, rupturePlate } from './audio-defense.mjs'
import { dash, lift, splash } from './audio-propulsion.mjs'
import { airfoil, inertial } from './audio-front.mjs'
import { swings } from './audio-saber.mjs'
import { resonance } from './audio-resonance.mjs'
import { impacts } from './audio-impacts.mjs'
import { collapsePatches } from './audio-collapse.mjs'
import { emitters, winding, shot, burst, missile } from './audio-armament.mjs'

// One-shot voices are synthesized once and cached per AudioContext. Keeping
// their transients on the same sample clock makes even a six-jet salvo cheap.
export const sampleRate = 24000
const tau = 2 * Math.PI
const n = seconds => Math.round(sampleRate * seconds)

function random(seed) {
  return () => {
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    return seed / 2147483648
  }
}

// Independent channels decorrelate the wash without an external recording.
export function airflow(channel) {
  const data = new Float32Array(n(2.37))
  const noise = random(3861 + channel)
  for (let i = 0; i < data.length; i++) data[i] = noise()
  return data
}

function instrument(samples, noise) {
  // FM partials disappear slightly ahead of the fundamental.
  function bell(at, length, gain, start, end = start, attack = .002, bite = 0) {
    const first = n(at), count = n(length), rise = n(attack)
    const fall = Math.exp(-5.6 / count)
    const glide = Math.exp(-8 / count)
    let sweep = (start - end) * tau / sampleRate
    const step = end * tau / sampleRate
    let phase = 0, env = 1
    for (let i = 0; i < count; i++) {
      phase += step + sweep
      sweep *= glide
      const tone = Math.sin(phase + bite * env * env * Math.sin(phase * 1.413))
      samples[first + i] += tone * gain * env * (i < rise ? i / rise : 1)
      if (i >= rise) env *= fall
    }
  }
  // A broad sliding passband gives debris, air and static different masses.
  function wash(at, length, gain, from, to, attack = .002) {
    const first = n(at), count = n(length), rise = n(attack)
    let high = 0, low = 0, env = 1
    let cutoff = 1 - Math.exp(-tau * from / sampleRate)
    const slide = Math.pow((1 - Math.exp(-tau * to / sampleRate)) / cutoff, 1 / count)
    const fall = Math.exp(-4.8 / count)
    for (let i = 0; i < count; i++) {
      high += (noise() - high) * cutoff
      low += (high - low) * cutoff * .21
      samples[first + i] += (high - low) * gain * env * (i < rise ? i / rise : 1)
      cutoff *= slide
      if (i >= rise) env *= fall
    }
  }
  function notes(frequencies, spacing, length, gain) {
    frequencies.forEach((hz, i) => {
      const at = i * spacing
      bell(at, length, gain, hz * 1.012, hz, .008, .26)
      bell(at + .008, length * .72, gain * .39, hz * 2.003)
    })
  }
  // Shape a strike on the existing sample clock, before soft saturation.
  function contour(points) {
    let at = 0, level = 1
    for (const [seconds, target] of points) {
      const end = n(seconds)
      const step = (target - level) / (end - at)
      for (; at < end; at++, level += step) samples[at] *= level
    }
  }
  return { bell, wash, notes, contour, ...resonance(samples, sampleRate, noise) }
}

const patches = {
  shot,
  flyby({ bell, wash }) {
    wash(0, .19, .71, 8900, 1600, .024)
    bell(.006, .15, .26, 2390, 820, .021, .48)
    bell(.016, .148, .52, 786, 165, .007, .73)
    wash(.054, .2, .84, 1620, 260)
  },
  ...swings,
  missile,
  burst,
  dash, lift, splash,
  hit: rupturePlate,
  kill({ bell, wash }) {
    wash(.001, .23, 1.4, 8120, 710)
    bell(.002, .89, .92, 187, 38, .004, 1.6)
    wash(.016, 1.23, 2.42, 1140, 105)
    bell(.043, .55, .49, 121, 50, .02, 2.4)
    wash(.085, .84, 1.07, 4100, 540)
    for (const at of [.1, .158, .201, .337, .452, .63]) {
      wash(at, .11, .61 * (1 - at), 4600, 650)
      bell(at, .18, .27 * (1 - at), 385 * (1 - at), 112, .001, 2.2)
    }
  },
  thunder({ wash, bell }) {
    wash(0, .42, .78, 2700, 115)
    for (const at of [.02, .11, .32, .47, .72, 1.33, 1.55]) {
      wash(at, 1.23, 2.55 / (1 + at), 360 / (1 + at), 78, .03)
      bell(at, 1.22, .33 / (1 + at), 82 + at * 10, 44, .024, 1.8)
    }
  },
  shield: canopySeal,
  heal({ notes, wash }) {
    wash(0, .64, .66, 280, 4800, .032)
    notes([392, 587, 784, 987], .063, .54, .39)
  },
  spawn({ notes, wash }) {
    wash(0, .65, .91, 980, 5480, .089)
    notes([165, 330, 440, 660], .068, .61, .47)
  },
  land({ bell, wash }) {
    wash(.001, .18, .7, 3700, 360)
    bell(.002, .32, .91, 168, 52, .002, 2.8)
    wash(.026, .38, 1.7, 930, 114)
    bell(.044, .22, .41, 315, 169, .002, 3.5)
  },
  step({ bell, wash }) {
    wash(0, .093, .52, 2400, 550)
    bell(0, .16, .93, 135, 76, .003, 1.47)
    bell(.023, .11, .32, 302, 119, .002, 2.63)
  },
  gate({ notes, wash }) {
    wash(0, .29, .58, 460, 5400, .024)
    notes([392, 587, 784], .042, .41, .55)
  },
  ping({ notes }) { notes([932, 698], .085, .235, .5) },
  lock({ notes }) { notes([1396, 1864], .052, .095, .34) },
  // Overwatch Widowmaker-inspired optical scope shutter, magnification click,
  // phased charge ticks, 100% harmonic chime, and metallic crit "dink".
  scopeIn({ bell, wash }) {
    wash(0, .11, .42, 4200, 1450, .004)
    bell(.004, .11, .28, 520, 920, .005, .35)
    bell(.032, .12, .22, 1180, 1480, .006, .18)
  },
  scopeOut({ bell, wash }) {
    wash(0, .08, .34, 2400, 760, .003)
    bell(.002, .085, .24, 980, 480, .003, .28)
  },
  scopeZoom({ bell, wash }) {
    wash(0, .036, .36, 5800, 2200, .001)
    bell(0, .048, .34, 1520, 1280, .001, .42)
  },
  scopeTick({ bell }) {
    bell(0, .072, .26, 1240, 1320, .002, .12)
    bell(.004, .055, .14, 2480, 2640, .002, .05)
  },
  scopeReady({ bell, wash }) {
    wash(0, .1, .22, 1800, 5600, .01)
    bell(0, .22, .42, 880, 880, .004, .16)
    bell(.012, .2, .36, 1320, 1320, .005, .12)
    bell(.024, .18, .28, 1760, 1760, .006, .08)
  },
  sniperCrit({ bell, wash }) {
    wash(0, .055, .48, 7200, 2400, .001)
    bell(0, .18, .56, 2160, 2080, .001, .35)
    bell(.008, .16, .42, 3240, 3160, .001, .22)
    bell(.014, .12, .26, 4320, 4200, .001, .1)
  },
  // Overcharged sniper bore punch layered onto Strike Freedom's real `linked` voice:
  // instant supersonic barrel crack + deep sub-bass recoil thump (zero tonal clash).
  sniperShot({ bell, wash, grit }) {
    grit(0, .048, 10, 1.05, .82)
    wash(0, .095, 1.45, 9200, 1650, .0006)
    bell(0, .28, 1.25, 142, 38, .0008, 2.3)
    bell(.003, .16, .68, 420, 118, .001, 1.55)
    wash(.018, .22, .85, 2200, 210, .004)
  },
  equip({ bell, wash }) {
    wash(0, .094, .84, 4600, 760)
    bell(.003, .089, .39, 760, 327, .001, 2.77)
    bell(.038, .118, .48, 370, 202, .002, 1.96)
  },
  ...impacts,
  ...collapsePatches,
  ...emitters,
  charged({ notes }) { notes([440, 660, 988, 1320], .084, .41, .41) },
  critical({ bell }) {
    bell(0, .21, .72, 119, 73, .013, .88)
    bell(.13, .22, .56, 117, 67, .014, .84)
  },
  capture({ notes }) { notes([440, 554, 740], .093, .52, .53) },
  lost({ notes }) { notes([392, 330, 247], .083, .42, .46) },
  overtime({ notes }) { notes([330, 349, 330, 349], .164, .29, .44) },
  won({ notes, wash }) {
    notes([165, 330, 494, 660, 740, 988], .112, 1.35, .52)
    notes([220, 330, 440], .28, 1.63, .45)
    wash(.36, 1.62, .84, 236, 4880, .31)
  },
  draw({ notes }) { notes([330, 392, 330], .22, .92, .56) },
  defeated({ notes, wash }) {
    notes([294, 247, 220, 165, 110], .154, 1.27, .63)
    wash(.1, 1.37, 1.01, 1660, 127)
  },
  airfoil, inertial,
  ...winding
}

export const patchNames = Object.keys(patches)

const synthScratch = new Float32Array(n(3))
let synthScratchDirty = 0

export function synth(name) {
  if (synthScratchDirty > 0) synthScratch.fill(0, 0, synthScratchDirty)
  const samples = synthScratch
  let seed = 71
  for (const ch of name) seed = Math.imul(seed, 16777619) ^ ch.charCodeAt(0)
  const duration = patches[name](instrument(samples, random(seed)))
  let end = duration ? n(duration) : samples.length
  while (end && !samples[end - 1]) end--
  const release = n(.016)
  const out = new Float32Array(end)
  for (let i = 0; i < end; i++) {
    out[i] = Math.tanh(samples[i]) * Math.min(1, (end - i - 1) / release)
  }
  synthScratchDirty = samples.length
  return out
}

const synthCache = new Map()
const COMBAT_PRIORITY_PATCHES = [
  'shot', 'repeater', 'repeatLeft', 'linked', 'rails', 'core', 'burst', 'remoteGun', 'sidearm',
  'slash', 'backhand', 'scythe', 'missile', 'sniperShot', 'sniperCrit', 'draw', 'equip',
  'dash', 'lift', 'airfoil', 'inertial', 'spawn', 'land', 'step', 'lock', 'heal', 'ping',
  'hit', 'confirm', 'deflect', 'guard', 'shield', 'charged', 'critical',
  'cleave', 'glance', 'rupture', 'concuss', 'collapse', 'punchThrough', 'arcHit', 'railHit', 'coreHit', 'sideHit',
  'flyby', 'kill', 'down', 'chip', 'breach', 'spall', 'shear', 'wreck',
  'collapseStrain', 'collapseYield', 'collapseImpact', 'capture', 'lost', 'overtime',
  'prime1', 'prime4', 'prime5', 'prime6', 'prime7', 'prime8'
]
const PREWARM_ORDER = [
  ...COMBAT_PRIORITY_PATCHES.filter(name => Object.hasOwn(patches, name)),
  ...patchNames.filter(name => !COMBAT_PRIORITY_PATCHES.includes(name))
]
let prewarmCursor = 0

export function synthCached(name) {
  let buf = synthCache.get(name)
  if (!buf) {
    buf = synth(name)
    synthCache.set(name, buf)
  }
  return buf
}

export function prewarmAudioPatches(budgetMs = 6, maxCount = PREWARM_ORDER.length) {
  const start = performance.now()
  let done = 0
  while (prewarmCursor < PREWARM_ORDER.length && done < maxCount) {
    const name = PREWARM_ORDER[prewarmCursor++]
    if (!synthCache.has(name)) {
      synthCache.set(name, synth(name))
      done++
      if (budgetMs > 0 && performance.now() - start >= budgetMs) break
    }
  }
  return prewarmCursor < PREWARM_ORDER.length
}

export function prewarmCombatAudioPatches() {
  for (let i = 0; i < COMBAT_PRIORITY_PATCHES.length; i++) {
    const name = COMBAT_PRIORITY_PATCHES[i]
    if (Object.hasOwn(patches, name) && !synthCache.has(name)) {
      synthCache.set(name, synth(name))
    }
  }
}

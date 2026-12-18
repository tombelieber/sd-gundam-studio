import { ignition, conduit } from './audio-induction.mjs'
import { linkPressure, wingPressure, fanPressure } from './audio-front.mjs'
import { arsenal } from './arsenal.mjs'

// Coordinated sources in different registers. The rising formant belongs to
// the beam in flight, while the initial mechanical fracture stays at the hand.
function breach(s, at, power = 1) {
  s.wash(at, .092, 1.36 * power, 7370, 1140, .0005)
  s.wash(at + .01, .152, 1.3 * power, 2840, 315, .003)
  s.bell(at + .002, .197, .53 * power, 293, 77, .001, 2.89)
  s.grit(at + .003, .173, 11, .65 * power, .74)
}

// The opening impulse gives way to air streaming through a narrowing throat.
// The main lobe stays alive beyond the visible muzzle flash.
function jet(s, at, span, power) {
  s.flow(at, 1.27, 1.05 * power, [
    [0, 302, 0], [span*.027, 228, .95], [span*.17, 192, .78], [span*.32, 134, 1],
    [span*.48, 84, .83], [span*.73, 64, .51], [span, 48, 0]
  ], .36)
  s.flow(at, 1.5, 1.25 * power, [
    [0, 730, 0], [span*.038, 565, .84], [span*.22, 636, .63], [span*.46, 456, .91],
    [span*.7, 336, .41], [span, 160, 0]
  ], .31)
  s.flow(at, 3.4, .92 * power, [
    [0, 4110, 0], [span*.029, 3540, .84], [span*.16, 2960, 1], [span*.31, 3710, .62],
    [span*.48, 2920, .69], [span*.66, 2460, .4], [span*.92, 1310, 0]
  ], .26)
}

// A grazing plasma arc has several moving bands. Their peaks separate
// gradually. No single stable tone should cut through the rest of the mix.
function arc(s, at, duration, power, pitch = 1) {
  s.flow(at, 8.5, power * 1.36, [
    [0, 412*pitch, 0], [duration*.09, 440*pitch, .59], [duration*.24, 529*pitch, 1],
    [duration*.33, 874*pitch, .94], [duration*.52, 1360*pitch, .69],
    [duration*.72, 1520*pitch, .41], [duration, 1780*pitch, 0]
  ])
  s.flow(at, 19, power, [
    [0, 1060*pitch, 0], [duration*.12, 915*pitch, .42], [duration*.26, 1420*pitch, .7],
    [duration*.44, 1720*pitch, 1], [duration*.58, 2460*pitch, .79],
    [duration*.83, 2850*pitch, .4], [duration, 3000*pitch, 0]
  ], .103)
  s.flow(at, 13, .59 * power, [
    [0, 2020*pitch, 0], [duration*.23, 2280*pitch, .5], [duration*.38, 2970*pitch, .65],
    [duration*.52, 3840*pitch, 1], [duration*.77, 4880*pitch, .39], [duration, 5240*pitch, 0]
  ], .091)
}

// A solitary rifle opens low in the barrel, splits into two bright bands
// and pushes a delayed, slower pressure front through the air behind it.
export function shot(s) {
  s.grit(0, .039, 6, .54, .58)
  s.wash(.004, .083, .72, 3250, 619, .001)
  s.flow(0, 3.9, 1.54, [
    [0, 448, 0], [.011, 337, 1], [.062, 246, .93], [.147, 274, .81],
    [.211, 238, .68], [.323, 175, .49], [.468, 144, 0]
  ])
  s.motor(.004, .43, [
    [0, 398, 0], [.013, 302, 1], [.046, 239, .74], [.162, 176, .45], [.319, 100, 0]
  ])
  s.flow(.041, 4.5, 1.16, [
    [0, 1570, 0], [.037, 2790, .86], [.084, 3410, 1], [.17, 2320, .74],
    [.273, 3710, .76], [.379, 3220, .67], [.62, 2760, .69], [.846, 1740, 0]
  ])
  s.flow(.074, 9.2, .77, [
    [0, 572, 0], [.048, 659, .64], [.125, 880, 1], [.214, 1670, .78], [.338, 2130, .51], [.55, 1560, 0]
  ])
  s.flow(.06, 1.5, 1.78, [
    [0, 378, 0], [.134, 267, .49], [.253, 124, .78], [.398, 92, 1],
    [.55, 112, .84], [.716, 78, .56], [.969, 44, 0]
  ])
  s.grit(.157, .563, 23, .38, .47)
  s.flow(.003, 3.5, .58, [
    [0, 1890, 0], [.012, 2190, .86], [.024, 2530, 1], [.061, 3150, .5], [.088, 2260, 0]
  ])
  ignition(s, false)
}

function repeat(s, left) {
  const pitch = left ? 342 : 292
  s.grit(0, .064, 13, .93, left ? .51 : .7)
  s.flow(0, 2.8, 1.61, [
    [0, pitch*1.62, 0], [.009, pitch, 1], [.077, 214, .82], [.141, 176, .5], [.253, 122, 0]
  ])
  s.motor(.002, .49, [
    [0, pitch, 0], [.012, pitch*.78, .86], [.062, 143, 1], [.151, 78, .39], [.306, 55, 0]
  ])
  s.flow(.014, 2.36, 1.32, [
    [0, 1980, 0], [.041, left ? 1870 : 2710, 1], [.096, 1420, .92], [.168, 950, .44],
    [.326, 783, .28], [.45, 1320, .24], [.681, 652, 0]
  ])
  s.flow(.069, 1.5, 1.06, [
    [0, 310, 0], [.051, 277, .75], [.196, 177, .29], [.367, 101, .55], [.659, 70, 0]
  ])
  s.grit(.061, .328, 19, .47, .69)
  s.flow(.043, 3.11, .93, [
    [0, 1820, 0], [.019, left ? 2290 : 2790, .87], [.061, left ? 3180 : 3450, 1],
    [.091, 2350, .61], [.136, 1470, 0]
  ], .34)
  ignition(s, true, left ? -1 : 1)
}

export function missile(s) {
  for (const at of [0, .051, .109]) {
    breach(s, at, .69)
    s.flow(at, 2.4, 1.29, [
      [0, 240, 0], [.057, 475, .9], [.092, 817, 1], [.211, 373, .61], [.409, 188, 0]
    ])
  }
  jet(s, .06, .75, .81)
}

export function burst(s) {
  // The first ring opens onto the bright secondary fan. Later, separate
  // pressure fronts roll through the exhaust and break into a long hiss.
  s.flow(0, 1.48, 1.55, [
    [0, 1920, 0], [.016, 3380, .83], [.068, 2660, 1], [.156, 1640, .89], [.33, 1460, .55], [.65, 2700, 0]
  ])
  s.grit(.006, .357, 26, .72, .75)
  s.motor(.009, .47, [
    [0, 248, 0], [.055, 192, .83], [.183, 152, .47], [.349, 107, .89],
    [.515, 81, .57], [.766, 74, .81], [1.126, 60, .4], [1.74, 44, 0]
  ])
  jet(s, .038, 1.68, .89)
  arc(s, .156, .741, 1.04, 1.09)
  s.flow(.118, 1.05, 1.32, [
    [0, 1740, 0], [.079, 2040, .81], [.284, 1680, .66], [.46, 1490, 1],
    [.71, 1120, .61], [1.02, 731, .5], [1.52, 437, .17], [2.01, 204, 0]
  ])
  s.flow(.15, 1.49, 1.47, [
    [0, 195, 0], [.117, 129, 1], [.32, 107, .69], [.71, 75, .88],
    [1.12, 99, .46], [1.46, 64, .37], [2.26, 43, 0]
  ])
  for (const at of [.25, .566, .911, 1.164]) {
    s.grit(at, .23, 13, .61 - at * .18, .54)
    s.wash(at, .589, 1.57 - at * .6, 2630, 346, .034)
    s.bell(at, .543, .43 - .16 * at, 129, 59, .027, 1.68)
  }
  s.flow(.46, 2.34, .73, [
    [0, 3220, 0], [.33, 3470, 1], [.59, 2560, .74], [.88, 1530, .86],
    [1.23, 2010, .54], [1.6, 1370, .25], [2, 930, 0]
  ])
  fanPressure(s)
}

export const emitters = {
  // Continued automatic fire is rougher and lower than an isolated round.
  repeater(s) { repeat(s, false) },
  repeatLeft(s) { repeat(s, true) },
  linked(s) {
    s.wash(0, .152, 1.04, 8110, 3270, .011)
    s.flow(.005, 7.3, .94, [
      [0, 2810, 0], [.044, 2320, .81], [.089, 1490, 1], [.211, 737, .64], [.48, 408, 0]
    ])
    jet(s, .021, 1.178, 1.07)
    arc(s, .068, .796, .85, 1.07)
    s.flow(.182, 1.67, 1.21, [
      [0, 508, 0], [.076, 302, .78], [.207, 178, 1], [.58, 102, .67], [1.02, 78, 0]
    ])
    s.grit(.263, .48, 24, .48, .39)
    linkPressure(s)
    conduit(s)
  },
  remoteGun(s) {
    // Four pairs release into an airy cone, which narrows to a hot,
    // accelerating tip before the deflected gust folds back underneath.
    for (let row = 0; row < 4; row++) {
      const at = row * .019
      s.grit(at, .074, 4, .29, .66)
      s.wash(at, .167, .31, 4120, 643, .002)
    }
    const flight = arsenal[6].flight
    s.flow(0, 6.6, 1.32, [
      [0, 631, 0], [.011, 454, .86], [.058, 412, 1], [.137, 858, .67], [.192, 756, .5], [.39, 1160, 0]
    ])
    s.flow(.023, 9.6, 1.13, [
      [0, 1780, 0], [.072, 2640, .94], [.135, 1970, 1], [.239, 1490, .72],
      [.39, 1130, .65], [.53, 804, .59], [.88, 540, 0]
    ], .146)
    s.flow(.003, 3.72, .87, [
      [0, 910, 0], [.012, 1590, .86], [.048, 2630, 1], [.109, 2740, 0]
    ])
    s.flow(.112, 25.8, .91, [
      [0, 840, 0], [.044, 1570, .8], [.086, 1360, 1], [.184, 2240, .9],
      [.234, 2670, .72], [.363, 3020, .54], [.57, 3540, 0]
    ], .069)
    s.flow(.13, 16.4, .64, [
      [0, 1670, 0], [.132, 2910, .92], [.202, 3990, 1], [.38, 5230, .53], [.5, 5710, 0]
    ], .072)
    s.flow(flight * .45, 2.69, 1.21, [
      [0, 1103, 0], [.205, 961, .9], [.338, 726, 1], [.513, 511, .49], [.854, 320, 0]
    ])
    wingPressure(s)
  },
  rails(s) {
    // The second piston lands before the first housing stops vibrating.
    for (const at of [0, .057]) {
      s.grit(at, .119, 14, 1.11, .92)
      s.wash(at, .069, 1.5, 8800, 1280, .0005)
      s.bell(at + .003, .193, .64, 292, 74, .001, 2.33)
      s.flow(at, 1.54, 1.59, [
        [0, 1120, 0], [.004, 781, 1], [.027, 543, .87], [.04, 308, .34], [.119, 227, 0]
      ])
      s.wash(at + .043, .389, .89, 1880, 191, .006)
    }
    for (const hz of [614, 936, 2680]) {
      s.flow(.055, 16.74, .56, [
        [0, hz*1.04, 0], [.016, hz, 1], [.118, hz*.97, .45], [.39, hz*.96, 0]
      ], .123)
    }
    s.flow(.093, 1.42, 1.63, [
      [0, 231, 0], [.061, 157, 1], [.149, 116, .91], [.329, 86, .64], [.74, 66, 0]
    ])
    s.grit(.198, .461, 20, .53, .58)
  },
  core(s) {
    // A pressurised chamber vents from centre. The growl turns down as
    // the upper harmonics tear free, leaving only the low reactor wake.
    s.grit(0, .239, 18, .56, .43)
    s.motor(0, .54, [
      [0, 221, 0], [.024, 153, .88], [.071, 121, 1], [.224, 84, .86],
      [.344, 72, .93], [.57, 81, .62], [.884, 57, .45], [1.398, 41, 0]
    ])
    s.flow(0, 2.15, 1.32, [
      [0, 379, 0], [.013, 305, .89], [.096, 219, 1], [.253, 123, .68], [.425, 76, .67], [.848, 56, 0]
    ])
    s.flow(.007, 4.75, 1.3, [
      [0, 1620, 0], [.04, 1320, 1], [.177, 610, .84], [.25, 501, .72],
      [.353, 670, .76], [.581, 366, .36], [.77, 183, 0]
    ])
    s.flow(.061, 12, .82, [
      [0, 447, 0], [.055, 522, .72], [.124, 989, 1], [.197, 1591, .83],
      [.275, 1770, .65], [.454, 1220, .48], [.83, 630, 0]
    ])
    s.flow(.213, 1.63, 1.28, [
      [0, 3940, 0], [.104, 2890, .92], [.305, 1670, 1], [.596, 1040, .63],
      [.713, 611, .56], [.819, 318, .8], [1.287, 194, 0]
    ])
    s.flow(.384, 1.33, 1.51, [
      [0, 315, 0], [.127, 179, .74], [.355, 128, 1], [.726, 93, .56], [1.228, 54, 0]
    ])
    s.grit(.264, .632, 29, .53, .64)
    s.flow(.017, 2.45, .9, [
      [0, 2410, 0], [.032, 2130, 1], [.14, 1820, .82], [.246, 1280, .49], [.414, 780, 0]
    ], .33)
  },
  sidearm(s) {
    s.motor(0, .58, [
      [0, 440, 0], [.003, 365, 1], [.014, 218, .62], [.032, 132, 0]
    ])
    breach(s, 0, .92)
    jet(s, 0, .68, .84)
    arc(s, .048, .38, .38, 1.19)
    s.contour([[.002, 1.24], [.012, 1.12], [.032, .86], [.068, 1]])
  }
}

const coils = {1: 826, 4: 2280, 5: 1239, 6: 1490, 7: 587, 8: 412}
export const winding = Object.fromEntries(Object.entries(coils).map(([slot, hz]) => {
  const d = arsenal[slot].windup
  return ['prime' + slot, s => {
    s.grit(.001, d * .44, 6, .52, .61)
    s.flow(0, 1.72, 1.65, [
      [0, 854, 0], [d*.11, 589, .64], [d*.44, 441, .54], [d*.82, 251, .94], [d, 132, 1]
    ])
    s.flow(0, 4.2, 1.25, [
      [0, hz*.53, 0], [d*.18, hz*.42, .41], [d*.72, hz*.94, .81], [d, hz, 1]
    ])
    if (slot === '4') {
      s.flow(0, 26, .55, [
        [0, 2530, 0], [d*.23, 3270, .76], [d*.64, 3890, 1], [d, 4290, .65]
      ], .084)
    }
    if (slot === '5') {
      s.wash(d*.14, d*.64, 1.02, 4950, 1800, .002)
      s.grit(d*.4, d*.17, 6, .71)
      s.bell(d*.46, d*.48, .57, 286, 102, .001, 2.2)
    }
    return d
  }]
}))

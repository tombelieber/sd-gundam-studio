import { clasp, rebound, contactScuff } from './audio-defense.mjs'

// Two separate perspectives. The short, tactile layer is reserved for
// confirmed contact. The target's structure can be heard across the arena
// slightly later, after the initial crack and before the pressure subsides.
function punch(s, root, power = 1) {
  s.wash(0, .044, 1.18, 6100, 1480, .0005)
  // Crisp downward armour-plate fracture before the low hull thump settles.
  s.bell(.0006, .046, .52 * Math.min(1.12, power), 710, 186, .0006, 3.1)
  s.bell(.001, .113, .6 * Math.min(1.12, power), Math.max(240, root * 2.65), Math.max(62, root * .86), .001, 2.28)
  s.flow(.002, 1.18, 2.12 * power, [
    [0, 240, 0], [.009, root*1.55, 1], [.045, root, .92],
    [.091, root*.83, .57], [.186, root*.61, 0]
  ])
  s.flow(.011, 3.76, 1.44, [
    [0, 1520, 0], [.019, 1780, 1], [.047, 1180, .66], [.093, 740, .34], [.179, 460, 0]
  ])
  s.grit(.012, .172, 14, .92, .74)
}

// A bent sheet excites many nearby modes rather than a stable musical note.
function plate(s, at, span, pitch, gain) {
  for (const [ratio, q, weight] of [[1, 5.6, 1], [1.61, 11.2, .78], [2.74, 8.3, .56], [4.14, 14, .42]]) {
    const hz = pitch * ratio
    s.flow(at + .004*ratio, q, weight * gain, [
      [0, hz*1.17, 0], [.038*span, hz, 1], [.19*span, hz*.92, .76],
      [.39*span, hz*.86, .52], [.82*span, hz*.64, .21], [span, hz*.57, 0]
    ], .26)
  }
}

function spall(s, force) {
  s.flow(0, 1.38, force * 1.38, [
    [0, 228, 0], [.019, 174, .96], [.088, 124, 1], [.207, 83, .6], [.51, 57, 0]
  ])
  s.grit(.009, .533, 36, .91 * force, .78)
  s.flow(.017, 2.45, force * 1.46, [
    [0, 490, 0], [.042, 620, .76], [.167, 1050, 1], [.225, 1520, .73],
    [.419, 2380, .41], [.732, 1650, 0]
  ], .36)
  s.flow(.085, 1.93, 1.18 * force, [
    [0, 3820, 0], [.096, 3080, 1], [.23, 3620, .78],
    [.44, 4310, .67], [.578, 5230, .41], [.811, 2840, 0]
  ])
  for (const at of [.117, .328, .442]) s.wash(at, .216, force * .94, 5450, 892, .007)
}

function implosion(s, root) {
  punch(s, root, 1.23)
  s.wash(.017, .31, 1.72, 3310, 215)
  s.flow(.03, 1.33, 1.29, [
    [0, 760, 0], [.046, 507, .86], [.103, 259, 1], [.29, 198, .71], [.479, 125, 0]
  ])
}

// Thin pieces release in groups as the plate bends. Keep each cluster
// too brief to settle into a note. A rising edge and a torn rail leave
// different patterns even when several strikes overlap.
function splinters(s, at, span, count, gain, root) {
  const modes = [[1, 1], [1.37, -.76], [1.94, .58], [2.68, -.4]]
  for (let i = 0; i < count; i++) {
    const scatter = ((i*719 + root) % 113) / 113
    const t = ((i + .15 + .7*scatter) / count) ** 1.12
    const energy = gain * 3.14 * t**.55 * (1-t)**1.35 * (.24 + .76 * scatter)
    const hz = root * (.73 + .16 * t + .46 * ((i*47 + root) % 53) / 53)
    for (const [ratio, force] of modes) {
      const f = hz * ratio
      const length = .021 * 2200 / f
      s.bell(at + t*span, length, energy*force, f*1.035, f, .0003, .18)
    }
  }
}

export const impacts = {
  confirm(s) {
    punch(s, 116)
    s.flow(.021, 7.2, 1.16, [
      [0, 948, 0], [.012, 787, 1], [.047, 698, .63], [.17, 567, 0]
    ])
    contactScuff(s)
  },
  cleave(s) {
    punch(s, 94, 1.17)
    plate(s, .013, .344, 610, .91)
    s.grit(.049, .31, 16, .69)
  },
  glance(s) {
    punch(s, 155, .74)
    plate(s, .015, .29, 831, .96)
    s.flow(.051, 8.42, 1.09, [
      [0, 1640, 0], [.014, 2220, .98], [.089, 3670, 1], [.168, 3150, .54], [.277, 2490, 0]
    ])
    s.grit(.08, .15, 11, .82, .95)
  },
  rupture(s) {
    implosion(s, 77)
    plate(s, .01, .561, 443, 1.08)
    s.grit(.084, .42, 28, 1.07)
    s.wash(.078, .314, 1.61, 1450, 218)
    // The third stroke pulls the seam apart. Each failing brace throws
    // a different shower of shards along the cut after the opening blow.
    for (const [at, hz, force] of [[.236, 663, 1], [.347, 892, .84], [.531, 547, .71]]) {
      s.grit(at, .279, 19, force, .77)
      s.wash(at, .162, force * 1.68, 5740, 1650, .004)
      s.flow(at + .008, 7.16, 1.17 * force, [
        [0, hz, 0], [.029, hz*.88, 1], [.108, hz*.47, .76], [.237, hz*.33, 0]
      ], .38)
    }
  },
  concuss(s) {
    implosion(s, 85)
    s.grit(.028, .22, 15, .82, .62)
  },
  collapse(s) {
    implosion(s, 71)
    s.grit(.088, .42, 23, .97, .72)
    s.flow(.104, 2.27, 1.23, [
      [0, 1490, 0], [.039, 1560, 1], [.153, 960, .78], [.309, 527, .55], [.6, 188, 0]
    ])
  },
  punchThrough(s) {
    punch(s, 83, 1.12)
    s.grit(.036, .273, 19, .87, .63)
    plate(s, .041, .35, 354, .81)
    // A single continuous burn. The metal yields after the contact front.
    splinters(s, .056, .168, 22, .31, 2250)
    s.flow(.022, 2.91, 1.08, [
      [0, 644, 0], [.024, 406, .68], [.082, 318, .93], [.118, 238, 1],
      [.176, 167, .67], [.291, 143, 0]
    ], .32)
    s.motor(.031, .56, [
      [0, 196, 0], [.044, 184, .72], [.104, 187, .92],
      [.171, 148, .85], [.244, 110, .45], [.344, 98, 0]
    ])
    s.contour([[.004, 1.14], [.021, 1.02], [.047, .74], [.094, .93], [.166, 1.02], [.247, .86], [.311, 1]])
  },
  arcHit(s) {
    punch(s, 152, .91)
    s.bell(.014, .072, .34, 520, 210, .001, 2.6)
    s.grit(.039, .231, 17, .64, .89)
    s.wash(.081, .216, 1.01, 3400, 611)
  },
  railHit(s) {
    punch(s, 91, 1.12)
    plate(s, .017, .424, 386, 1.08)
    s.wash(.042, .131, 1.68, 5670, 719, .001)
    s.grit(.047, .31, 11, .91)
    // Two pistons, two cuts. Keep the split just ahead of the recoil.
    s.wash(.054, .049, 1.31, 3600, 900, .0006)
    s.grit(.056, .047, 7, .7, .58)
    s.bell(.056, .114, .51, 386, 167, .0022, .73)
    splinters(s, .066, .142, 14, .53, 1447)
    s.flow(.072, 12.4, .91, [
      [0, 962, 0], [.018, 937, .93], [.062, 893, 1],
      [.119, 878, .86], [.171, 847, .47], [.237, 788, 0]
    ], .128)
    s.contour([[.004, 1.21], [.011, 1], [.021, .29], [.042, .32], [.052, .68], [.057, 1.21],
      [.072, 1.12], [.095, .87], [.162, .78], [.231, 1]])
  },
  coreHit(s) {
    implosion(s, 75)
    s.wash(.065, .46, 1.9, 1160, 181)
  },
  sideHit(s) {
    punch(s, 149, .9)
    s.grit(.008, .095, 8, .58, .72)
    plate(s, .024, .269, 746, .51)
  },
  deflect(s) {
    // A glancing flare off the shield field. Bright upward harmonics and
    // scatter with no downward armour fracture or low hull thump.
    s.wash(0, .084, 1.12, 9400, 3200, .0005)
    s.grit(.004, .175, 18, .74, .95)
    s.flow(.006, 9.6, 1.16, [
      [0, 1680, 0], [.018, 2460, .96], [.066, 3680, 1], [.162, 4460, .52], [.315, 2940, 0]
    ], .18)
    s.flow(.022, 13.8, .92, [
      [0, 2980, 0], [.03, 3920, .92], [.1, 5260, 1], [.205, 4640, .4], [.34, 3380, 0]
    ], .14)
    s.flow(.008, 5.2, .64, [
      [0, 1220, 0], [.024, 980, .84], [.088, 860, .48], [.215, 680, 0]
    ], .2)
    rebound(s)
  },
  guard(s) {
    s.grit(0, .217, 13, .8, .55)
    plate(s, .017, .38, 366, .76)
    s.flow(0, 1.46, 1.59, [
      [0, 674, 0], [.031, 364, 1], [.119, 149, .8], [.231, 112, .55], [.444, 84, 0]
    ])
    s.flow(.021, 2.92, 1.33, [
      [0, 644, 0], [.058, 1041, 1], [.167, 2310, .97], [.305, 3380, .52], [.604, 2500, 0]
    ])
    s.wash(.09, .411, 1.32, 3970, 893, .045)
    clasp(s)
  },
  down(s) {
    // Immediate t=0 crystalline kill chime, sub-bass pressure drop & tearing metal,
    // followed by a celebratory rising harmonic chord that dissolves into the debris.
    s.bell(.0005, .26, .48, 1012, 988, .001, .22)
    s.bell(.001, .22, .34, 1510, 1480, .001, .16)
    s.bell(.002, .16, .22, 2010, 1976, .001, .10)
    s.wash(0, .20, 1.72, 7830, 820, .001)
    s.bell(.002, .64, .92, 156, 42, .004, 1.65)
    s.flow(.014, 1.24, 1.98, [
      [0, 348, 0], [.048, 191, 1], [.13, 142, .78], [.293, 89, .96], [.76, 42, 0]
    ])
    s.grit(.018, .56, 31, .95)
    plate(s, .031, .46, 649, .86)
    s.bell(.145, .68, .34, 488, 494, .006, .30)
    s.bell(.245, .74, .32, 732, 740, .008, .24)
    s.bell(.355, .94, .40, 976, 988, .012, .20)
    s.bell(.362, .76, .24, 1236, 1245, .010, .18)
    s.bell(.368, .72, .20, 1495, 1480, .009, .18)
    s.flow(.142, 8.7, 1.24, [
      [0, 485, 0], [.072, 523, .86], [.14, 987, 1], [.33, 1080, .68], [.74, 925, 0]
    ])
  },
  chip(s) {
    s.wash(0, .152, 1.43, 3810, 342)
    s.bell(.003, .171, .61, 237, 116, .001, 2.51)
    s.wash(.046, .23, 1.29, 1050, 180)
    s.grit(.026, .353, 16, .74, .69)
  },
  breach(s) {
    s.wash(0, .203, 1.48, 3560, 210)
    s.bell(.003, .586, .91, 193, 43, .001, .87)
    s.wash(.043, .702, 2.1, 954, 118, .051)
    s.grit(.028, .826, 33, .81, .63)
    s.flow(.046, 1.36, 1.45, [
      [0, 510, 0], [.071, 306, .93], [.233, 160, 1], [.495, 109, .61], [1.145, 66, 0]
    ])
  },
  spall(s) { spall(s, .94) },
  shear(s) {
    spall(s, 1)
    plate(s, .073, .707, 511, .91)
  },
  wreck(s) {
    spall(s, 1.09)
    s.flow(.012, .94, 1.95, [
      [0, 217, 0], [.142, 133, .91], [.265, 101, 1], [.512, 71, .63],
      [.864, 92, .47], [1.341, 44, 0]
    ], .37)
    s.grit(.184, .724, 31, .82, .66)
    for (const at of [.237, .419, .668]) s.wash(at, .48, 1.39, 2440, 219, .04)
  }
}
